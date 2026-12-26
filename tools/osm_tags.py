#!/usr/bin/env python3
"""Descarga las etiquetas completas de OpenStreetMap de las vias que usa el juego (carriles, anchos, aceras, sentidos...).

Overture resume las etiquetas; para la seccion de cada calle hacen falta todas. Se leen del planeta oficial de OSM en
AWS (s3://osm-pds) sin bajarlo entero: esta ordenado por id, asi que se busca por biseccion el bloque de cada via.

Uso: python3 tools/osm_tags.py --cache /tmp/data      (primero build_data.py, que descarga los .parquet de Overture)
"""
import argparse, json, os, struct, threading, time, zlib
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
import pyarrow.parquet as pq
import requests

URL = 'https://osm-pds.s3.amazonaws.com/planet-latest.osm.pbf'
local = threading.local()

def get(a, b):
    if not hasattr(local, 's'): local.s = requests.Session()
    for k in range(5):
        try:
            r = local.s.get(URL, headers={'Range': f'bytes={a}-{b-1}'}, timeout=40)
            if r.status_code == 206: return r.content
        except requests.RequestException: pass
        time.sleep(.5*(k+1))
    raise IOError(f'sin respuesta para los bytes {a}-{b}')

# ---------- lector minimo de Protocol Buffers ----------
def varint(b, i):
    s = v = 0
    while True:
        c = b[i]; i += 1; v |= (c & 127) << s; s += 7
        if c < 128: return v, i
def fields(b):
    i = 0
    while i < len(b):
        k, i = varint(b, i); w = k & 7
        if w == 0: v, i = varint(b, i)
        elif w == 2: n, i = varint(b, i); v = b[i:i+n]; i += n
        else: n = 4 if w == 5 else 8; v = b[i:i+n]; i += n
        yield k >> 3, v
def packed(b):
    i, o = 0, []
    while i < len(b): v, i = varint(b, i); o.append(v)
    return o
unzig = lambda n: (n >> 1) ^ -(n & 1)

def inflate(a, b): return zlib.decompress(dict(fields(get(a, b)))[3])
def header(pos):
    d = get(pos, pos+128); n = struct.unpack('>I', d[:4])[0]
    return pos+4+n, pos+4+n+dict(fields(d[4:4+n]))[3]
def next_block(pos):
    d = get(pos, pos+6_000_000); i = d.find(b'\x0a\x07OSMData')
    while i >= 0:
        if i >= 4 and struct.unpack('>I', d[i-4:i])[0] < 200:
            try: a, b = header(pos+i-4); inflate(a, b); return pos+i-4
            except Exception: pass
        i = d.find(b'\x0a\x07OSMData', i+1)
def first_id(raw):   # (0 nodo, 1 via, 2 relacion), id
    for f, g in fields(raw):
        if f != 2: continue
        for k, v in fields(g):
            i = next((x for a, x in fields(v) if a == 1), None)
            return (0, unzig(varint(i, 0)[0]) if isinstance(i, bytes) else unzig(i)) if k < 3 else (k-2, i)
def ways(raw, want):
    text, out = [], {}
    for f, g in fields(raw):
        if f == 1: text = [x for _, x in fields(g)]
        elif f == 2:
            for k, v in fields(g):
                if k != 3: continue
                d = dict(fields(v))
                if d[1] in want: out[d[1]] = dict(tags={text[a].decode(): text[b].decode() for a, b in zip(packed(d.get(2, b'')), packed(d.get(3, b'')))})
    return out

def search(job):
    index, lo, hi, ids = job; seen, out, todo = {}, {}, list(ids)
    def first(i):
        if i not in seen: seen[i] = first_id(inflate(*index[i]))
        return seen[i]
    while todo:
        l, h = lo, hi
        while h-l > 1:
            m = (l+h)//2; a, b = seen.get(l), seen.get(h)
            if a and b and a[0] == b[0] == 1: m = min(h-1, max(l+1, l+round((h-l)*(todo[0]-a[1])/max(1, b[1]-a[1]))))
            if first(m) <= (1, todo[0]): l = m
            else: h = m
        r = ways(inflate(*index[l]), {i for i in todo if i-todo[0] < 400000}); out.update(r); lo = l
        top = max(r) if r else todo[0]; todo = [i for i in todo if i > top]
    return out

if __name__ == '__main__':
    ap = argparse.ArgumentParser(); ap.add_argument('--cache', default='/tmp/data'); A = ap.parse_args()
    ids = set()
    for n in ('segment', 'building'):
        for r in pq.read_table(f'{A.cache}/{n}.parquet', columns=['sources']).to_pylist():
            q = (r['sources'][0]['record_id'] or '').split('@')[0]
            if q[:1] == 'w': ids.add(int(q[1:]))
    ids = sorted(ids); size = int(requests.head(URL, timeout=30).headers['Content-Length'])
    with ThreadPoolExecutor(24) as ex: anchors = [p for p in ex.map(next_block, (int(size*(.42+.58*k/64)) for k in range(64))) if p]
    def walk(k):
        p, end, o = anchors[k], anchors[k+1] if k+1 < len(anchors) else size, []
        while p < end: a, b = header(p); o.append((a, b)); p = b
        return o
    with ThreadPoolExecutor(64) as ex: index = sorted({x for o in ex.map(walk, range(len(anchors))) for x in o})
    marks = [(first_id(inflate(*index[i])), i) for i in range(0, len(index), max(1, len(index)//64))]+[((9, 0), len(index)-1)]
    jobs = []
    for (a, lo), (b, hi) in zip(marks, marks[1:]):
        g = [i for i in ids if a <= (1, i) < b]; jobs += [(index, lo, hi, g[q:q+60]) for q in range(0, len(g), 60)]
    out = {}
    with ProcessPoolExecutor(8) as ex:
        for r in ex.map(search, jobs): out.update(r)
    json.dump(out, open(os.path.join(A.cache, 'osm_ways.json'), 'w')); print(len(ids), 'vias pedidas,', len(out), 'con etiquetas')
