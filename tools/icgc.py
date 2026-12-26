#!/usr/bin/env python3
"""Fotos aéreas y cotas del ICGC (Institut Cartogràfic i Geològic de Catalunya) para el barrio.

Deja en la caché, ya en metros ENU del juego:
  icgc_color.npy   ortofoto en color (uint8 RGB, PX m por píxel, fila 0 = norte)
  icgc_ndvi.npy    vegetación: (infrarrojo - rojo) / (infrarrojo + rojo), escalada a 0-255
  icgc_spots.json  cotas de altura [x, y, metros] del Referencial Topogràfic Territorial
Uso: pip install numpy pillow requests pyproj scipy && python3 tools/icgc.py [--cache /tmp/data]
"""
import argparse, io, json, math, os, re, time
from concurrent.futures import ThreadPoolExecutor
import xml.etree.ElementTree as ET
import numpy as np
import requests
from PIL import Image
from pyproj import Transformer
from scipy.ndimage import map_coordinates

WMS = 'https://geoserveis.icgc.cat/servei/catalunya/'
LAT0, LON0 = 41.4357, 2.1899
BOX = (-690.0, -1022.0, 858.0, 1378.0)  # ENU: x0, y0, x1, y1
PX, TILE = 0.25, 300

a_, f_ = 6378137.0, 1/298.257223563; e2 = f_*(2-f_)
def ecef(lat, lon):
    p, l = math.radians(lat), math.radians(lon); N = a_/math.sqrt(1-e2*math.sin(p)**2)
    return N*math.cos(p)*math.cos(l), N*math.cos(p)*math.sin(l), N*(1-e2)*math.sin(p)
O = ecef(LAT0, LON0)
sp, cp, sl, cl = (f(math.radians(v)) for v in (LAT0, LON0) for f in (math.sin, math.cos))
def enu(lon, lat):
    x, y, z = (q-o for q, o in zip(ecef(lat, lon), O))
    return -sl*x+cl*y, -sp*cl*x-sp*sl*y+cp*z
UTM = Transformer.from_crs(4326, 25831, always_xy=True); GEO = Transformer.from_crs(25831, 4326, always_xy=True)
def affine():
    """ENU -> UTM 31N. En 2,5 km la relación es afín con error de milímetros."""
    pts = [(LON0+i*.004, LAT0+j*.004) for i in range(-3, 4) for j in range(-3, 4)]
    A = np.array([(*enu(*p), 1) for p in pts]); B = np.array([UTM.transform(*p) for p in pts])
    return np.linalg.lstsq(A, B, rcond=None)[0].T

def get(svc, **q):
    for k in range(5):
        try:
            r = requests.get(WMS+svc+'/wms', params=dict(service='WMS', version='1.3.0', request='GetMap', styles='', crs='EPSG:25831', **q), timeout=60)
            if r.ok and r.headers['Content-Type'].startswith('image'): return r.content
        except requests.RequestException: pass
        time.sleep(1+2*k)
    raise SystemExit(f'El ICGC no responde: {q["layers"]}')

def mosaic(layer, M):
    c = M @ np.array([[BOX[i], BOX[j], 1] for i in (0, 2) for j in (1, 3)]).T
    X0, Y0 = (math.floor(v/TILE)*TILE for v in c.min(1)); X1, Y1 = (math.ceil(v/TILE)*TILE for v in c.max(1)); n = int(TILE/PX)
    big = np.zeros((int((Y1-Y0)/PX), int((X1-X0)/PX), 3), 'uint8')
    def one(p):
        x, y = p; im = Image.open(io.BytesIO(get('orto-territorial', layers=layer, bbox=f'{x},{y},{x+TILE},{y+TILE}', width=n, height=n, format='image/jpeg'))).convert('RGB')
        i, j = int((Y1-y-TILE)/PX), int((x-X0)/PX); big[i:i+n, j:j+n] = np.asarray(im)
    with ThreadPoolExecutor(6) as ex: list(ex.map(one, [(x, y) for x in range(int(X0), int(X1), TILE) for y in range(int(Y0), int(Y1), TILE)]))
    W, H = int((BOX[2]-BOX[0])/PX), int((BOX[3]-BOX[1])/PX); out = np.zeros((H, W, 3), 'uint8'); xs = BOX[0]+(np.arange(W)+.5)*PX
    for r0 in range(0, H, 800):
        ys = BOX[3]-(np.arange(r0, min(H, r0+800))+.5)*PX; gx, gy = np.meshgrid(xs, ys)
        U, V = M[0, 0]*gx+M[0, 1]*gy+M[0, 2], M[1, 0]*gx+M[1, 1]*gy+M[1, 2]
        for b in range(3): out[r0:r0+len(ys), :, b] = map_coordinates(big[..., b], [(Y1-V)/PX-.5, (U-X0)/PX-.5], order=1, mode='nearest')
    return out

def spots(M):
    """Las cotas vienen como texto en el SVG de la capa de relieve; el punto exacto es la marca que acompaña a cada número."""
    ns = '{http://www.w3.org/2000/svg}'; S = 400; out = {}
    c = M @ np.array([[BOX[i], BOX[j], 1] for i in (0, 2) for j in (1, 3)]).T; (X0, Y0), (X1, Y1) = c.min(1)//50*50, c.max(1)
    for x in np.arange(X0, X1, S):
        for y in np.arange(Y0, Y1, S):
            t = ET.fromstring(get('topografia-territorial', layers='200_relleu_n', bbox=f'{x},{y},{x+S},{y+S}', width=2000, height=2000, format='image/svg+xml')); marks, texts = [], []
            def walk(n, m):
                q = re.search(r'matrix\(([^)]*)\)', n.get('transform') or '')
                if q: m = [float(v) for v in re.split(r'[ ,]+', q[1].strip())]
                P = lambda a, b: (x+(m[0]*a+m[2]*b+m[4])*S/2000, y+S-(m[1]*a+m[3]*b+m[5])*S/2000)
                if n.tag == ns+'path' and n.get('stroke') != 'none':
                    v = [float(k) for k in re.findall(r'-?\d+\.?\d*', n.get('d'))]; marks.append(P(sum(v[::2])/len(v[::2]), sum(v[1::2])/len(v[1::2])))
                elif n.tag == ns+'text':
                    s = ''.join(n.itertext()).strip().replace(',', '.')
                    if re.fullmatch(r'\d+(\.\d+)?', s): texts.append((P(float(n.get('x') or 0), float(n.get('y') or 0)), float(s)))
                for k in n: walk(k, m)
            walk(t, [1, 0, 0, 1, 0, 0])
            for p, h in texts:
                m = min(marks, key=lambda q: math.dist(p, q), default=None)
                if m and math.dist(p, m) < 5: out[(round(m[0], 1), round(m[1], 1))] = h
    return [[*(round(v, 2) for v in enu(*GEO.transform(X, Y))), h] for (X, Y), h in out.items()]

if __name__ == '__main__':
    ap = argparse.ArgumentParser(); ap.add_argument('--cache', default='/tmp/data'); A = ap.parse_args(); os.makedirs(A.cache, exist_ok=True); M = affine()
    s = spots(M); json.dump(s, open(f'{A.cache}/icgc_spots.json', 'w')); print('cotas', len(s))
    np.save(f'{A.cache}/icgc_color.npy', mosaic('ortofoto_25cm_color_2025', M)); print('color')
    ir = mosaic('ortofoto_25cm_infraroig_2025', M).astype('float32'); nd = (ir[..., 0]-ir[..., 1])/(ir[..., 0]+ir[..., 1]+1)
    np.save(f'{A.cache}/icgc_ndvi.npy', np.clip(nd*255, 0, 255).astype('uint8')); print('vegetación')
