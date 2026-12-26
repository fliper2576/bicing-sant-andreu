#!/usr/bin/env python3
"""Genera data/sant-andreu.json (dataset urbano embebido del juego).

NO es un paso de build: el JSON ya esta en el repositorio y el juego funciona sin
ejecutar esto. Solo sirve para refrescar los datos cuando OpenStreetMap cambie.

Fuente: Overture Maps (edificios, calles, arbolado y mobiliario proceden de
OpenStreetMap, licencia ODbL; comercios de Overture Places, CDLA-Permissive 2.0).
ICGC (árboles de la ortofoto infrarroja y secciones de calle de tools/medidas.json).

Uso:  pip install pyarrow shapely requests
      python3 tools/osm_tags.py    --cache /tmp/data   # etiquetas completas de OSM (carriles, anchos, aceras...)
      python3 tools/icgc.py       --cache /tmp/data   # ortofoto y cotas del ICGC (árboles y relieve)
      python3 tools/build_data.py --release 2026-12-16.0 --cache /tmp/data
"""
import argparse, collections, json, math, os, random, re, sys, unicodedata
import pyarrow.parquet as pq
from shapely import wkb, STRtree
from shapely.geometry import Point, LineString, Polygon, box
from shapely.ops import transform, unary_union, substring
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from street_profile import profile, LANE, PARK
from street_trees import detect, to_kerb
import medidas

LAT0, LON0 = 41.4357, 2.1899               # origen ENU (config.js)
LON = (2.1818, 2.2000); LAT = (41.4266, 41.4480)  # barrio completo: de la Sagrera a la Trinitat
TILE = 120.0
ap = argparse.ArgumentParser()
ap.add_argument('--release', default='2026-12-16.0')
ap.add_argument('--cache', default='/tmp/data')
ap.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '..', 'data', 'sant-andreu.json'))
A = ap.parse_args()
random.seed(8030)

def fetch():
    import pyarrow.dataset as ds, pyarrow.fs as fs
    s3 = fs.S3FileSystem(anonymous=True, region='us-west-2', proxy_options=os.environ.get('HTTPS_PROXY') or None)
    f = ds.field
    m = .002
    flt = (f('bbox','xmin') < LON[1]+m) & (f('bbox','xmax') > LON[0]-m) & (f('bbox','ymin') < LAT[1]+m) & (f('bbox','ymax') > LAT[0]-m)
    os.makedirs(A.cache, exist_ok=True)
    for t in ('addresses/type=address','buildings/type=building','buildings/type=building_part','transportation/type=segment','base/type=infrastructure','base/type=land_use','base/type=land','places/type=place'):
        n = t.split('type=')[1]; p = f'{A.cache}/{n}.parquet'
        if not os.path.exists(p):
            print('descargando', n, flush=True)
            pq.write_table(ds.dataset(f'overturemaps-us-west-2/release/{A.release}/theme={t}', filesystem=s3, format='parquet').to_table(filter=flt), p)
fetch()
load = lambda n: pq.read_table(f'{A.cache}/{n}.parquet').to_pylist()
TAGS = json.load(open(f'{A.cache}/osm_ways.json')) if os.path.exists(f'{A.cache}/osm_ways.json') else {}
wtags = lambda r: TAGS.get(((r['sources'][0]['record_id'] or '')[1:]).split('@')[0], {}).get('tags', {})

# ---------- WGS84 -> ENU exacto (misma formula que js/core/config.js) ----------
a_, f_ = 6378137.0, 1/298.257223563; e2 = f_*(2-f_)
def ecef(lat, lon):
    p, l = math.radians(lat), math.radians(lon); N = a_/math.sqrt(1-e2*math.sin(p)**2)
    return N*math.cos(p)*math.cos(l), N*math.cos(p)*math.sin(l), N*(1-e2)*math.sin(p)
O = ecef(LAT0, LON0); sp, cp, sl, cl = math.sin(math.radians(LAT0)), math.cos(math.radians(LAT0)), math.sin(math.radians(LON0)), math.cos(math.radians(LON0))
def enu(lon, lat, z=None):
    x, y, z = (q-o for q, o in zip(ecef(lat, lon), O))
    return -sl*x+cl*y, -sp*cl*x-sp*sl*y+cp*z
def tr(lons, lats, z=None):
    try: r = [enu(o, a) for o, a in zip(lons, lats)]; return [q[0] for q in r], [q[1] for q in r]
    except TypeError: return enu(lons, lats)
G = lambda r: transform(tr, wkb.loads(r['geometry']))
name = lambda r: (r['names'] or {}).get('primary')
(x0, y0), (x1, y1) = enu(LON[0], LAT[0]), enu(LON[1], LAT[1])
BB = box(x0, y0, x1, y1); BIG = BB.buffer(60, join_style=2)
polys = lambda g: [] if g.is_empty else [g] if g.geom_type == 'Polygon' else [p for q in getattr(g, 'geoms', []) for p in polys(q)]
lines = lambda g: [] if g.is_empty else [g] if g.geom_type == 'LineString' else [p for q in getattr(g, 'geoms', []) for p in lines(q)]
def flat(cs):  # decimetros, x=este y=norte, delta-encoding
    out, px, py = [], 0, 0
    for x, y in cs:
        X, Y = round(x*10), round(y*10)
        if out and X == px and Y == py: continue
        out += [X-px, Y-py]; px, py = X, Y
    return out
osmid = lambda r: next((s['record_id'].split('@')[0] for s in r['sources'] if s['record_id'] and s['dataset'] == 'OpenStreetMap'), '')

# ---------- edificios ----------
B = [r for r in load('building')]; parts = collections.defaultdict(list)
for r in load('building_part'): parts[r['building_id']].append(r)
def dims(r, dflt):
    f, h = r['num_floors'], r['height']
    if h and f and not (2.2 <= h/f <= 6.5): f = max(1, round(h/3.1))
    if h and not f: f = max(1, round(h/3.2))
    if not f: f = dflt
    return f, (h if h else f*3.05+1.1)
known = [(G(r).centroid, dims(r, 3)[0]) for r in B if r['num_floors'] or r['height']]
ktree = STRtree([k[0] for k in known])
solids = []; church = None; seen = 0
for r in B:
    g = G(r)
    if not g.is_valid: g = g.buffer(0)
    if not g.intersects(BIG): continue
    if r['is_underground']: continue
    nm, cls = name(r), r['class'] or ''
    if nm and nm.startswith('Parròquia de Sant Andreu de Palomar'): church = polys(g)[0]; continue
    near = sorted(known[i][1] for i in ktree.query(g.centroid.buffer(35)))
    dfl = 1 if cls in ('garage','roof','shed','kiosk','service') or g.area < 25 else (near[len(near)//2] if near else 3)
    f, h = dims(r, dfl)
    if cls == 'roof':   # marquesinas y cubiertas: losa sobre pilares, se pasa por debajo
        h = r['height'] or 4.6
        for p in polys(g.simplify(.18)):
            if p.area > 12: solids.append(dict(id=osmid(r), g=p, f=1, h=h, m=h-.45, s='m', n=nm))
        continue
    c = g.centroid
    lat, lon = LAT0+c.y/111060, LON0+c.x/83400
    st = 'r' if cls in ('apartments','residential','house','') else {'industrial':'i','warehouse':'i','retail':'c','supermarket':'c','office':'o','school':'e','kindergarten':'e','public':'e','civic':'e','library':'e'}.get(cls, 'r')
    if 41.4326 < lat < 41.4344 and 2.1900 < lon < 2.1926 and (st in 'ie' or g.area > 300) and cls != 'apartments': st = 'b'   # Fabra i Coats: ladrillo
    if nm and 'Can Fabra' in nm: st = 'b'
    ps = parts.get(r['id'], []) if r['has_parts'] else []
    items = []
    if ps:
        by = collections.defaultdict(list)
        for q in ps:
            if q['is_underground'] or (q['num_floors'] or q['height']) is None and q['min_height']: continue
            if not (q['num_floors'] or q['height']): continue
            qf, qh = dims(q, f); by[(qf, round(qh, 1), q['min_height'] or (q['min_floor'] or 0)*3.05)].append(G(q).buffer(0))
        cov = 0
        for (qf, qh, mh), gs in by.items():
            u = unary_union([z.buffer(.02, join_style=2) for z in gs]); cov += u.area
            items += [(p, qf, qh, mh) for p in polys(u)]
        if cov < .55*g.area: items.append((g, f if r['num_floors'] or r['height'] else 1, h if r['num_floors'] or r['height'] else 4.0, 0))
    else: items = [(p, f, h, r['min_height'] or 0) for p in polys(g)]
    for p, qf, qh, mh in items:
        for p in polys(p):
            p = p.simplify(.18)
            if p.area < 5 or p.geom_type != 'Polygon': continue
            solids.append(dict(id=osmid(r), g=p, f=qf, h=qh, m=mh, s=st, n=nm))
print('solidos', len(solids))
stree = STRtree([s['g'] for s in solids]); allb = unary_union([s['g'] for s in solids if s['m'] < 2.5]+[church])

# ---------- calles ----------
W = dict(primary=1, secondary=1, tertiary=1, residential=1, unclassified=1, living_street=1, service=1, pedestrian=1, unknown=1, trunk=1, track=1)
CAR = {'primary','secondary','tertiary','residential','unclassified','living_street','service','trunk'}
PAVED = {'living_street','pedestrian'}
infra = [(r['class'], G(r), dict(r['source_tags'] or []), name(r)) for r in load('infrastructure')]
trees = [(G(r).centroid, dict(r['source_tags'] or [])) for r in load('land') if r['class'] == 'tree']
trees = [t for t in trees if BB.contains(t[0]) and not allb.contains(t[0])]
obs = STRtree([t[0] for t in trees]); btree = STRtree([s['g'] for s in solids]+[church]); bgeo = [s['g'] for s in solids]+[church]
S = []
for r in load('segment'):
    if r['subtype'] != 'road' or r['class'] in ('steps',): continue
    lv = min([v['value'] for v in (r['level_rules'] or [])] or [0])
    if lv < 0: continue
    if r['subclass'] in ('parking_aisle','driveway'): continue
    g = G(r)
    if not g.intersects(BIG): continue
    t = wtags(r); one = t.get('oneway') in ('yes', '-1') or t.get('junction') in ('roundabout', 'circular') or any(a['access_type'] == 'denied' and a['when'] and a['when']['heading'] == 'backward' and not a['when']['mode'] for a in (r['access_restrictions'] or []))
    S.append(dict(g=g, c=r['class'], sub=r['subclass'], n=name(r), hw=1.1, one=one, con=r['connectors'], lv=lv, t=t))
walks = [s['g'] for s in S if s['sub'] == 'sidewalk' or s['t'].get('footway') == 'sidewalk']
measured = profile(S, bgeo, walks, [t[0] for t in trees], [g.centroid for c, g, t, n in infra if c == 'kerb'], CAR | {'pedestrian'})
S = medidas.apply(S); measured = [s for s in S if 'kl' in s]   # manda lo medido sobre la ortofoto
for s in measured: s['hw'] = min(s['kl'], s['kr'])
def corridor(s, l, r):   # banda con distinto ancho a cada lado del eje
    g = s['g']; o = [g.buffer(d*sd, single_sided=True, join_style=1) for d, sd in ((l, 1), (r, -1)) if d > .05]
    return unary_union(o+[Point(c).buffer(min(l, r)) for c in (g.coords[0], g.coords[-1])])
print('segmentos', len(S))
flush = [s for s in measured if s['shared'] and s['c'] in CAR | {'pedestrian'}]   # plataforma unica: sin bordillo, de fachada a fachada
road = unary_union([corridor(s, s['kl'], s['kr']) for s in measured if not s['shared']]).difference(allb.buffer(1.0)).buffer(-.6).buffer(.6).intersection(BIG)
ends = collections.Counter(c for s in measured if not s['shared'] for c in (s['g'].coords[0], s['g'].coords[-1]))
corner = unary_union([Point(c).buffer(11) for c, k in ends.items() if k >= 2])
road = unary_union([road, road.buffer(2.6).buffer(-2.6).intersection(corner)]).difference(allb.buffer(1.0))   # radio de giro en las esquinas
paved = unary_union([corridor(s, min(s['f'][1], 6.5), min(s['f'][-1], 6.5)) for s in flush]+[G(r) for r in load('land_use') if r['class'] in ('pedestrian','plaza')]).intersection(BIG).difference(road)
LU = [(r['class'], r['subtype'], G(r).buffer(0)) for r in load('land_use')]
grass = unary_union([g for c, s, g in LU if c in ('grass','garden','flowerbed','allotments')]).intersection(BIG).difference(road)
pitch = unary_union([g for c, s, g in LU if c in ('pitch','track')]).intersection(BIG).difference(road)
sand = unary_union([g for c, s, g in LU if c in ('park','playground','dog_park','brownfield','greenfield','construction')]).intersection(BIG).difference(road)
paved = paved.difference(grass); sand = sand.difference(unary_union([grass, pitch, paved])); grass = grass.difference(pitch); paved = paved.difference(pitch)
panot = BIG.difference(unary_union([road, paved, grass, pitch, sand]))
near = unary_union([road.buffer(9)]+[s['g'].buffer(3.5) for s in S if s['c'] not in CAR])   # la acera de panot acompana a las calles
yard = unary_union([g for c, s, g in LU if c in ('railway', 'industrial')]); rest = panot.difference(near).buffer(-.5).buffer(.5); panot = panot.difference(rest)
sand = unary_union([sand, rest.intersection(yard)]); paved = unary_union([paved, rest.difference(yard)])   # terrenos de la via y patios de manzana
inner = allb.buffer(-1.0)
layers = {}
for k, g in dict(road=road, paved=paved, grass=grass, pitch=pitch, sand=sand, panot=panot).items():
    g = g.difference(inner).simplify(.12); out = []
    X = math.floor(x0/TILE)-1
    while X*TILE < x1+60:
        Y = math.floor(y0/TILE)-1
        while Y*TILE < y1+60:
            for p in polys(g.intersection(box(X*TILE, Y*TILE, (X+1)*TILE, (Y+1)*TILE))):
                if p.area > .4: out.append([flat(p.exterior.coords[:-1])]+[flat(h.coords[:-1]) for h in p.interiors if Polygon(h).area > .15])
            Y += 1
        X += 1
    layers[k] = out
kerb = [flat(l.coords) for l in lines(road.simplify(.12).boundary.intersection(BB.buffer(40))) if l.length > 1]

# ---------- grafo de navegacion ----------
nodes, nid, edges = [], {}, []
def node(cid, p):
    if cid not in nid: nid[cid] = len(nodes); nodes.append((p.x, p.y))
    return nid[cid]
for s in S:
    con = sorted(s['con'], key=lambda c: c['at'])
    for a, b in zip(con, con[1:]):
        if b['at']-a['at'] < 1e-7: continue
        g = substring(s['g'], a['at'], b['at'], normalized=True)
        if g.length < .2 or g.geom_type != 'LineString' or not g.intersects(BB): continue
        g = g.simplify(.15); A_, B_ = node(a['connector_id'], Point(g.coords[0])), node(b['connector_id'], Point(g.coords[-1]))
        car = s['c'] in CAR and s['c'] != 'service'
        edges.append(dict(a=A_, b=B_, g=g, s=s, f=(0 if not car else 1 if s['one'] else 3)))
par = list(range(len(nodes)))
def find(i):
    while par[i] != i: par[i] = par[par[i]]; i = par[i]
    return i
for e in edges: par[find(e['a'])] = find(e['b'])
main = collections.Counter(find(i) for i in range(len(nodes))).most_common(1)[0][0]
keep = {}; 
for i in range(len(nodes)):
    if find(i) == main: keep[i] = len(keep)
edges = [e for e in edges if e['a'] in keep]
deg = collections.Counter(); 
for e in edges:
    if e['f']: deg[e['a']] += 1; deg[e['b']] += 1
sigp = [g.centroid for c, g, t, n in infra if c == 'traffic_signals']; sigt = STRtree(sigp)
jun = [i for i in deg if deg[i] >= 3]
sig = [i for i in jun if len(sigt.query(Point(nodes[i]).buffer(16), predicate='intersects'))]
jpts = unary_union([Point(nodes[i]).buffer(7.5) for i in jun])
CLS = ['primary','secondary','tertiary','residential','living_street','pedestrian','service','cycleway','footway','other']
cidx = lambda c: CLS.index(c) if c in CLS else (0 if c == 'trunk' else 9)
names = {}; nix = lambda n: names.setdefault(n, len(names)) if n else -1

# ---------- pasos de peatones, marcas y carril bici ----------
xw = []
for s in S:
    if s['sub'] == 'crosswalk' and s['t'].get('crossing') != 'unmarked' and s['t'].get('crossing:markings') != 'no':
        for l in lines(s['g'].intersection(road)):
            if 2.4 < l.length < 26 and BB.contains(l.centroid): xw.append(LineString([l.coords[0], l.coords[-1]]))
kept = []
for l in sorted(xw, key=lambda l: -l.length):
    if all(l.distance(m) > 2.6 for m in kept): kept.append(l)
drv = [s for s in measured if s['c'] in CAR-{'service'}]; dtx = STRtree([s['g'] for s in drv])
for c, g, t, n in infra:   # pasos que en OSM son solo un nodo sobre la calzada
    if c != 'crossing' or t.get('crossing') in ('unmarked', 'no') or t.get('crossing:markings') == 'no' or not (t.get('crossing') or t.get('crossing:markings')): continue
    p = g.centroid
    if not BB.contains(p) or not road.contains(p) or any(l.distance(p) < 4 for l in kept): continue
    i = dtx.nearest(p); s = drv[i]
    if s['g'].distance(p) > .6: continue
    d = s['g'].project(p); u, v = s['g'].interpolate(max(0, d-1)), s['g'].interpolate(d+1); l = math.hypot(v.x-u.x, v.y-u.y) or 1; nx, ny = -(v.y-u.y)/l, (v.x-u.x)/l
    for q in lines(LineString([(p.x-nx*14, p.y-ny*14), (p.x+nx*14, p.y+ny*14)]).intersection(road)):
        if q.distance(p) < .3 and 2.4 < q.length < 26: kept.append(q)
xw = kept; xu = unary_union([l.buffer(3.4, cap_style=2) for l in xw])
dash, solid, buslane = [], [], []
clear = unary_union([jpts, xu])
for s in S:
    if s['c'] not in ('primary','secondary','tertiary','residential') or s['g'].length < 14: continue
    if s['shared']: continue
    lo, hi = -(s['kr']-medidas.STALL[s['pr']]), s['kl']-medidas.STALL[s['pl']]; n = s['lanes']; t = s['t']
    tl = (t.get('psv:lanes') or t.get('bus:lanes') or '').split('|'); w = (hi-lo)/n
    for k in range(1, n):   # k separa el carril k (desde la izquierda en el sentido de avance) del k+1
        off = hi-k*w
        mid = not s['one'] and k*2 == n; res = len(tl) == n and ('designated' in tl[k-1]) != ('designated' in tl[k])
        if s['c'] == 'residential' and mid and n == 2 and s['kl']+s['kr'] < 6.4: continue
        l = s['g'].offset_curve(off) if abs(off) > .05 else s['g']
        for q in lines(l.difference(clear).intersection(BB)):
            if q.length > 5: (solid if mid and n > 2 or res else dash).append(flat(q.simplify(.1).coords))
    for k, v in enumerate(tl if len(tl) == n else []):
        if 'designated' not in v: continue
        l = s['g'].offset_curve(hi-(k+.5)*w) if abs(hi-(k+.5)*w) > .05 else s['g']; d = 8
        while l.geom_type == 'LineString' and d < l.length-6:
            p, q = l.interpolate(d), l.interpolate(d+1)
            if BB.contains(p) and not clear.contains(p): buslane.append([round(p.x*10), round(p.y*10), round(math.atan2(q.y-p.y, q.x-p.x)*100)])
            d += 32
cyc = [flat(q.simplify(.1).coords) for s in S if s['c'] == 'cycleway' for q in lines(s['g'].difference(allb).intersection(BB)) if q.length > 3]

# ---------- estaciones Bicing reales (OSM, con ref = id oficial) ----------
driv = [s for s in S if s['c'] in CAR]; dt = STRtree([s['g'] for s in driv])
# Direccion oficial y coordenadas de api.citybik.es (23-12-2026); OSM conserva nombres antiguos en algunas.
OFFICIAL = {285: ('C/ Malats, 98-100', 41.4366708, 2.186105), 256: ('C/ Malats, 28-30', 41.4361251, 2.1894423), 257: ('C/ Sant Adrià, 28', 41.4341351, 2.1927169),
    260: ('Carrer del Cinca, 7', 41.4356895, 2.1920873), 263: ('Pg. Torras i Bages, 29', 41.4378773, 2.1910691), 267: ('Pg. Torras i Bages, 129', 0, 0),
    258: ('C/ Fernando Pessoa, 41', 0, 0), 344: ("C/ Ciutat d'Asunción, 73 / Potosí", 41.4431441, 2.1996045), 274: ('Rambla Fabra i Puig, 67', 0, 0),
    273: ('Av. Meridiana, 404', 41.4304126, 2.1834174), 254: ("Rambla de l'Onze de Setembre, 69", 41.4299999, 2.190246), 252: ("Rambla de l'Onze de Setembre, 31", 41.4298991, 2.1932159),
    255: ('C/ Irlanda, 34', 41.4315, 2.18579)}
st = []
for c, g, t, n in infra:
    if c != 'bicycle_rental' or t.get('network') != 'bicing': continue
    p = g.centroid; off = OFFICIAL.get(int(t['ref']))
    if off:
        n = off[0]
        if off[1]: p = Point(enu(off[2], off[1]))
    if not BB.buffer(-12).contains(p): continue
    cap = int(t.get('capacity', 24)); L = cap*.72
    i = min(dt.query(p.buffer(60)), key=lambda i: driv[i]['g'].distance(p)); s = driv[i]; best = None
    q0 = s['g'].project(p); mid = s['g'].interpolate(q0)
    for ds_ in (0, 3, -3, 6, -6, 9, -9, 13, -13, 18, -18):
        q = max(1, min(s['g'].length-1, q0+ds_)); m = s['g'].interpolate(q); u, v = s['g'].interpolate(q-1), s['g'].interpolate(q+1)
        tx, ty = v.x-u.x, v.y-u.y; l = math.hypot(tx, ty) or 1; tx /= l; ty /= l; nx, ny = -ty, tx
        side = 1 if (p.x-mid.x)*nx+(p.y-mid.y)*ny >= 0 else -1; d0 = abs((p.x-mid.x)*nx+(p.y-mid.y)*ny)
        for sd in (side, -side):
            for d in (max(d0, s['hw']+.2), s['hw']+1.2, s['hw']+.2, s['hw']-.9):
                px, py = m.x+nx*sd*d, m.y+ny*sd*d
                foot = LineString([(px-tx*L/2, py-ty*L/2), (px+tx*L/2, py+ty*L/2)]).buffer(1.15, cap_style=2)
                cost = foot.intersection(allb).area*20+foot.intersection(xu).area*3+foot.intersection(road).area*.8+abs(ds_)*.4+(sd != side)*6+sum(4 for i_ in obs.query(foot, predicate='intersects'))
                if best is None or cost < best[0]: best = (cost, px, py, math.atan2(ty, tx), sd, foot)
    st.append(dict(ref=int(t['ref']), n=n if off else n.split(' - ')[-1], cap=cap, lat=round(LAT0+0, 6), p=p, x=best[1], y=best[2], a=best[3], sd=best[4], foot=best[5], cost=best[0]))
ll = {}
for r in load('infrastructure'):
    t = dict(r['source_tags'] or [])
    if r['class'] == 'bicycle_rental' and t.get('ref'): q = wkb.loads(r['geometry']).centroid; o_ = OFFICIAL.get(int(t['ref'])); ll[int(t['ref'])] = (o_[1], o_[2]) if o_ and o_[1] else (round(q.y, 6), round(q.x, 6))
su = unary_union([s['foot'].buffer(1.6) for s in st])
print('estaciones', [(s['ref'], s['n'], s['cap'], round(s['cost'], 1)) for s in st])

# ---------- coches aparcados ----------
busp = [g.centroid for c, g, t, n in infra if c in ('bus_stop',)]
noP = unary_union([Point(nodes[i]).buffer(10) for i in jun]+[l.buffer(5.5) for l in xw]+[su.buffer(5)]+[b.buffer(13) for b in busp]+[allb.buffer(.9)]+[s['g'].buffer(.9) for s in S if s['c'] == 'cycleway']); from shapely.prepared import prep
nop = prep(noP); parked = []; sides = {}
narrow = unary_union([s['g'].buffer(1.5) for s in S if s['c'] in CAR-{'service'}]); npz = prep(narrow)
for s in S:
    if s['c'] not in ('residential','tertiary','secondary') or s['g'].length < 18: continue
    if s['shared']: continue
    for sd, row in ((1, s['pl']), (-1, s['pr'])):
        if not row: continue
        slant, step, deep = (1.12, 2.95, 2.4) if row == 2 else (0, 5.35, 1.05)   # en batería o en línea
        d = 7+random.random()*3
        while d < s['g'].length-7:
            m = s['g'].interpolate(d); u, v = s['g'].interpolate(d-.8), s['g'].interpolate(d+.8); an = math.atan2(v.y-u.y, v.x-u.x)
            q = Point(m.x-math.sin(an)*sd*((s['kl'] if sd > 0 else s['kr'])-deep), m.y+math.cos(an)*sd*((s['kl'] if sd > 0 else s['kr'])-deep))
            if random.random() < .8 and BB.contains(q) and not nop.intersects(q.buffer(1.0 if row == 1 else 1.7)): parked.append((q.x, q.y, an+slant*sd+(0 if sd < 0 or s['one'] else math.pi), row))
            d += step
pt = STRtree([Point(p[0], p[1]) for p in parked]); drop = set()
for i, p in enumerate(parked):
    if i in drop: continue
    for j in pt.query(Point(p[0], p[1]).buffer(4.9 if p[3] == 1 else 2.7), predicate='intersects'):
        if j != i: drop.add(j)
parked = [p for i, p in enumerate(parked) if i not in drop]

# ---------- mobiliario ----------
rp = prep(road.buffer(-.15)); ok = lambda p: BB.contains(p) and not rp.contains(p) and not allb.intersects(p) and not su.intersects(p)
def kind(t):
    if t.get('taxon:family') == 'Arecaceae' or 'ashingtonia' in str(t) or 'hoenix' in str(t): return 1
    if 'inus' in t.get('species', '') or t.get('leaf_type') == 'needleleaved': return 2
    return 0
TR = [(p.x, p.y, kind(t), 2.6) for p, t in trees if ok(p)]
veg = detect(A.cache, allb.buffer(.3), unary_union([s['g'].buffer(20) for s in S]+[g for c, s, g in LU if c in ('park', 'playground', 'dog_park', 'garden', 'plaza')]).intersection(box(x0, y0, x1, y1)), [Point(t[0], t[1]) for t in TR])
seen = [(x, y, 0, r) for x, y, r in to_kerb(veg, measured, road, allb) if ok(Point(x, y))]
print('árboles', len(TR), 'de OSM +', len(seen), 'de la foto aérea'); TR += seen
gp = lambda k: [g.centroid for c, g, t, n in infra if c == k and BB.contains(g.centroid)]
lamps = [p for p in gp('street_lamp') if ok(p)]
lt = [*lamps]
for s in sorted(S, key=lambda s: -s['g'].length):
    if s['c'] not in ('primary','secondary','tertiary','residential','living_street','pedestrian') or s['g'].length < 16: continue
    d, sd = 8, 1
    while d < s['g'].length-4:
        m = s['g'].interpolate(d); u, v = s['g'].interpolate(d-.5), s['g'].interpolate(d+.5); an = math.atan2(v.y-u.y, v.x-u.x)
        q = Point(m.x-math.sin(an)*sd*((s.get('kl', 1.1) if sd > 0 else s.get('kr', 1.1))+.55), m.y+math.cos(an)*sd*((s.get('kl', 1.1) if sd > 0 else s.get('kr', 1.1))+.55))
        if ok(q) and not any(abs(q.x-o.x) < 17 and abs(q.y-o.y) < 17 and q.distance(o) < 17 for o in lt): lt.append(q)
        d += 13; sd = -sd
def face(p):  # orientacion hacia la calle mas cercana
    c = dt.query(p.buffer(30))
    if not len(c): return 0
    g = min((driv[i]['g'] for i in c), key=lambda g: g.distance(p)); m = g.interpolate(g.project(p)); return math.atan2(m.y-p.y, m.x-p.x)
pk = lambda ps: [[round(p.x*10), round(p.y*10), round(face(p)*100)] for p in ps]
bollard = [p for p in gp('bollard') if ok(p)]
for i in jun:   # pilonas de proteccion en esquinas de calles de plataforma unica
    es = [e for e in edges if i in (e['a'], e['b']) and e['s']['c'] == 'living_street']
    for e in es[:1]:
        g = e['g'] if e['a'] == i else LineString(e['g'].coords[::-1])
        if g.length < 15: continue
        m, v = g.interpolate(8.2), g.interpolate(9.2); an = math.atan2(v.y-m.y, v.x-m.x)
        for o in (-2.3, 2.3, -3.6, 3.6):
            q = Point(m.x-math.sin(an)*o, m.y+math.cos(an)*o)
            if ok(q): bollard.append(q)

# ---------- fachadas: clasificacion de aristas y comercios ----------
zone = prep(unary_union([road, paved.intersection(unary_union([s['g'].buffer(9) for s in S if s['c'] in PAVED]))]+[s['g'].buffer(1.5) for s in S if s['c'] in ('pedestrian','living_street','footway','cycleway')]))
hts = [s['h'] for s in solids]; front = []; out_b = []
def solid_at(p, me):
    h = 0
    for i in stree.query(p, predicate='intersects'):
        if i != me and solids[i]['m'] < 1: h = max(h, hts[i])
    return h
for si, s in enumerate(solids):
    if not s['g'].intersects(BIG): continue
    g = s['g']; cs = list(g.exterior.coords)
    if not g.exterior.is_ccw: cs = cs[::-1]
    pts = flat(cs[:-1])
    abs_, px, py = [], 0, 0
    for i in range(0, len(pts), 2): px += pts[i]; py += pts[i+1]; abs_.append((px/10, py/10))
    if len(abs_) < 3: continue
    ks = ''
    for i, (ax, ay) in enumerate(abs_):
        bx, by = abs_[(i+1) % len(abs_)]; L = math.hypot(bx-ax, by-ay)
        if L < .05: ks += '0'; continue
        nx, ny = (by-ay)/L, -(bx-ax)/L; hs = [solid_at(Point(ax+(bx-ax)*t+nx*.35, ay+(by-ay)*t+ny*.35), si) for t in (.12, .5, .88)]
        if min(hs) >= s['h']-.4: ks += '0'; continue
        if min(hs) > 0: ks += '3'; continue
        k, mx, my = '2', (ax+bx)/2, (ay+by)/2
        for d in (1.2, 2.5, 4, 6, 8.5, 11, 14):
            q = Point(mx+nx*d, my+ny*d)
            if zone.contains(q): k = '1'; break
            if solid_at(q, si) > 2: break
        ks += k
        if k == '1' and L > 1.2 and s['m'] < .5 and s['h'] > 2.6 and s['s'] != 'b': front.append(dict(a=(ax, ay), b=(bx, by), L=L, n=(nx, ny), g=LineString([(ax, ay), (bx, by)]), used=[]))
    rec = [s['id'], round(s['h']*10), round(s['m']*10), s['f'], s['s'], nix(s['n']), ks, pts]
    hol = [flat(h.coords[:-1]) for h in g.interiors if Polygon(h).area > 4]
    if hol: rec.append(hol)
    out_b.append(rec)
GRP = dict(food=('restaurant','casual_eatery','bar','coffee_shop','cafe','bakery','fast_food_restaurant','ice_cream_shop','dessert_shop'), grocery=('food_and_beverage_store','grocery_store','convenience_store','supermarket'), pharmacy=('pharmacy_and_drug_store','dental_clinic','physical_medicine_and_rehabilitation','eye_care','optometrist'), fashion=('fashion_and_apparel_store','sporting_goods_store','flowers_and_gifts_store','shopping','toys_and_games_store','books_music_and_video_store','arts_crafts_and_hobby_store','jewelry_store'), beauty=('personal_or_beauty_service','personal_care_and_beauty_store','wellness_service','fitness_studio','gym'), bank=('bank_or_credit_union','financial_service','real_estate_service','travel_service','professional_service'), service=('hardware_home_and_garden_store','electronics_store','laundry_service','animal_or_pet_service','specialty_store','second_hand_store','automotive_service','vehicle_parts_store','printing_service','shipping_or_delivery_service','telecommunications_service','specialty_school'))
gix = {c: i for i, k in enumerate(GRP) for c in GRP[k]}
plain = lambda v: ''.join(c for c in unicodedata.normalize('NFD', (v or '').lower()) if unicodedata.category(c) != 'Mn')
VIA = {'calle','carrer','carre','c','cl','c/','avenida','avinguda','av','avda','avd','paseo','passeig','pg','ps','pso','pso.','pl','plaza','placa','pasaje','passatge','ptge','rambla','rbla','riera','ronda','rda','via','ctra','carretera','torrent','cami','camino','de','del','d','la','les','el','els','l','los','las','dels','i','y','en'}
def street_key(v): return ' '.join(w for w in re.split(r"[^a-z0-9ñ·]+", plain(v)) if w and w not in VIA)
door = collections.defaultdict(dict); numbers = []
for r in load('address'):
    m = re.match(r'\d+', r['number'] or '')
    if m and r['street']: door[street_key(r['street'])].setdefault(int(m[0]), G(r))
ft = STRtree([f['g'] for f in front]); shops = []; used = set(); stats = collections.Counter()
def by_door(r):   # coordenada del portal segun la direccion postal del negocio
    for a in r['addresses'] or []:
        m = re.match(r'^\s*([^,\d]+(?:\d+ de [^,\d]+)?)[,\s]+(?:n[ºo.]*\s*)?(\d+)', a['freeform'] or '')
        if m: q = door.get(street_key(m[1]), {}).get(int(m[2])); 
        else: q = None
        if q is not None: return q
for key, ns in door.items():   # chapa con el numero en la fachada, junto al portal
    for n_, p in ns.items():
        if not BB.contains(p): continue
        c = [i for i in ft.query(p.buffer(9)) if front[i]['L'] > 1.2]
        if not c: continue
        f = front[min(c, key=lambda i: front[i]['g'].distance(p))]
        if f['g'].distance(p) > 8: continue
        q = f['g'].interpolate(min(max(f['g'].project(p), .5), f['L']-.5)); numbers.append([round(q.x*10), round(q.y*10), round(math.atan2(f['n'][1], f['n'][0])*100), n_])
for r in sorted(load('place'), key=lambda r: -r['confidence']):
    n = name(r); c = r['basic_category']
    if r['confidence'] < .5 or c not in gix or not n or len(n) > 34 or r['operating_status'] not in (None, 'open'): continue
    g0 = G(r); p = by_door(r)
    if p is not None and p.distance(g0) > 160: p = None
    kind_ = 'portal' if p is not None else 'punto'
    if p is None:
        if r['confidence'] < .55: continue
        p = g0
    if not BB.contains(p) or (n.lower(), round(p.x/40), round(p.y/40)) in used: continue
    for i in sorted(ft.query(p.buffer(16)), key=lambda i: front[i]['g'].distance(p)):
        f = front[i]
        if f['g'].distance(p) > 15: break
        if f['L'] < 3.4: continue
        w = min(5.2, f['L']-.6); t0 = min(max(f['g'].project(p), w/2+.2), f['L']-w/2-.2); pos = None
        for d in (0, 1, -1, 2.5, -2.5, 4, -4, 5.6, -5.6):
            t = t0+d
            if w/2+.1 <= t <= f['L']-w/2-.1 and all(abs(t-u) >= (w+v)/2+.25 for u, v in f['used']): pos = t; break
        if pos is None: continue
        f['used'].append((pos, w)); used.add((n.lower(), round(p.x/40), round(p.y/40))); q = f['g'].interpolate(pos); stats[kind_] += 1
        shops.append([round(q.x*100), round(q.y*100), round(f['n'][0]*1000), round(f['n'][1]*1000), round(w*10), n, gix[c]]); break
print('comercios', dict(stats), 'numeros', len(numbers))

# ---------- salida ----------
R = []
for s in S:
    if s['c'] == 'footway' and s['sub']: continue
    for l in lines(s['g'].intersection(BIG)):
        R.append([cidx(s['c']), round(s['hw']*10), int(s['one']), nix(s['n']), flat(l.simplify(.15).coords)])
E_ = [[keep[e['a']], keep[e['b']], e['f'], cidx(e['s']['c']), [round(e['s'].get('kl', 1.1)*10), round(e['s'].get('kr', 1.1)*10)], nix(e['s']['n']), flat(e['g'].coords)] for e in edges]
ch = church if church.exterior.is_ccw else Polygon(church.exterior.coords[::-1])
barrier = []   # muros, vallas y setos reales
gaps = unary_union([g.centroid.buffer(1.7) for c, g, t, n in infra if c in ('gate', 'lift_gate', 'entrance')]+[s['g'].buffer(1.3) for s in S])   # puertas y caminos que cruzan el muro
KIND = dict(wall=0, retaining_wall=0, fence=1, handrail=1, hedge=2, jersey_barrier=3)
for c, g, t, n in infra:
    if c not in KIND: continue
    g = g.boundary if 'Polygon' in g.geom_type else g
    h = float(t['height']) if re.fullmatch(r'[0-9.]+', t.get('height', '')) else (1.1 if c == 'handrail' or t.get('fence_type') == 'railing' else .85 if c == 'jersey_barrier' else 1.3 if c == 'hedge' else 2.1)
    for l in lines(g.difference(allb.buffer(.3)).difference(road.buffer(-.4)).difference(gaps).intersection(BIG)):
        if l.length > 1: barrier.append([KIND[c], round(h*10), flat(l.simplify(.12).coords)])
rails = []   # vias en superficie (base de mantenimiento y linea de Portbou); lo que va en tunel no se ve
for r in load('segment'):
    if r['subtype'] != 'rail': continue
    g = G(r); hide = [(v['between'] or [0, 1]) for v in (r['level_rules'] or []) if v['value'] < 0]+[(v['between'] or [0, 1]) for v in (r['rail_flags'] or []) if {'is_tunnel', 'is_covered', 'is_bridge', 'is_under_construction', 'is_disused'} & set(v['values'])]
    cut = sorted({0, 1, *(q for h in hide for q in h)})
    for a, b in zip(cut, cut[1:]):
        if b-a < 1e-7 or any(h[0] <= (a+b)/2 <= h[1] for h in hide): continue
        rails += [flat(l.simplify(.1).coords) for l in lines(substring(g, a, b, normalized=True).intersection(BIG).difference(allb).difference(road)) if l.length > 3]
extra = {k: pk([p for p in gp(c) if ok(p)]) for k, c in dict(racks='bicycle_parking', hydrants='fire_hydrant', postboxes='post_box', planters='planter', chargers='charging_station', toilets='toilets').items()}
out = dict(meta=dict(origin=[LAT0, LON0], release=A.release, attribution='© OpenStreetMap contributors (ODbL) · Overture Maps Foundation', units='dm ENU delta'),
    bounds=[round(v, 1) for v in (x0, y0, x1, y1)], names=list(names), classes=CLS, buildings=out_b, church=flat(ch.exterior.coords[:-1]),
    roads=R, ground=layers, kerb=kerb, nodes=[[round(nodes[i][0]*10), round(nodes[i][1]*10)] for i in keep], edges=E_, signals=[keep[i] for i in sig if i in keep],
    crosswalks=[[round(v*10) for v in (*l.coords[0], *l.coords[1])] for l in xw], dash=dash, solid=solid, cycle=cyc, busLanes=buslane, barriers=barrier, numbers=numbers, rails=rails, **extra,
    stations=[dict(ref=s['ref'], name=s['n'], main=s['ref'] in OFFICIAL, cap=s['cap'], lat=ll[s['ref']][0], lon=ll[s['ref']][1], x=round(s['x'], 2), y=round(s['y'], 2), a=round(s['a'], 4), side=int(s['sd'])) for s in st],
    parked=[[round(p[0]*10), round(p[1]*10), round((p[2] % (2*math.pi))*100)] for p in parked], trees=[[round(t[0]*10), round(t[1]*10), t[2], round(t[3]*10)] for t in TR],
    lamps=pk(lt), benches=pk([p for p in gp('bench') if ok(p)]), bollards=pk(bollard), fountains=pk([p for p in gp('drinking_water') if ok(p)]), bins=pk([p for p in gp('recycling') if ok(p)]),
    busStops=[dict(zip('xya', q), n=n or '') for q, n in ((pk([g.centroid])[0], n) for c, g, t, n in infra if c == 'bus_stop' and BB.contains(g.centroid))],
    metros=[dict(x=round(g.centroid.x*10), y=round(g.centroid.y*10), n=n) for c, g, t, n in infra if c == 'subway_station' and BB.contains(g.centroid)], shops=shops)
json.dump(out, open(A.out, 'w'), ensure_ascii=False, separators=(',', ':'))
print({k: len(v) for k, v in out.items() if hasattr(v, '__len__')}, os.path.getsize(A.out)//1024, 'KB')

# ---------- informe calle por calle ----------
SRC = dict(K='bordillo cartografiado', T='alineación de árboles', S='eje de acera cartografiado', W='ancho etiquetado', F='distancia entre fachadas', O='medido sobre la foto aérea')
by = collections.defaultdict(list)
for s in measured:
    if s['n'] and s['c'] != 'service' and s['g'].intersects(BB): by[s['n']].append(s)
rows = []; tot = collections.Counter()
for n in sorted(by, key=plain):
    v = by[n]; L = sum(s['g'].length for s in v); big = max(v, key=lambda s: s['g'].length); ev = collections.Counter()
    for s in v:
        for e in s['ev'].values(): ev['P' if s['shared'] else e] += s['g'].length/2
    top = ev.most_common(1)[0][0]; est = ev['-']/L; tot['est'] += ev['-']; tot['deduc'] += ev['F']; tot['foto'] += ev['O']; tot['plat'] += ev['P']; tot['med'] += L-ev['-']-ev['F']-ev['O']-ev['P']
    w = 'de fachada a fachada' if big['shared'] else f"{big['kl']+big['kr']:.1f} m".replace('.', ',')
    how = 'plataforma única' if top == 'P' else 'estimado por el tipo de vía' if top == '-' else SRC[top]
    rows.append(f"| {n} | {L:.0f} m | {w} | {big['lanes']}{' (sentido único)' if big['one'] else ''} | {how}{' (parte estimada)' if top != '-' and est > .25 else ''} |")
L = sum(tot.values()); os.makedirs(os.path.join(os.path.dirname(A.out), '..', 'docs'), exist_ok=True)
open(os.path.join(os.path.dirname(A.out), '..', 'docs', 'calles.md'), 'w').write(f"""# Las {len(rows)} calles del juego, una a una

Generado por `tools/build_data.py`. El trazado, el nombre, el sentido y las fachadas son los de OpenStreetMap en todas. Lo que cambia de una calle a otra es de dónde sale el **ancho de la calzada**:

- {tot['foto']/L*100:.0f} % de la longitud: medido tramo a tramo sobre la ortofoto de 2025 del ICGC (25 cm por píxel), con el aparcamiento de cada lado. Error esperable: medio metro.
- {tot['plat']/L*100:.0f} %: plataforma única, de fachada a fachada.
- {tot['med']/L*100:.0f} %: calculado a partir de bordillos, árboles, aceras o anchos cartografiados en OpenStreetMap (sobre todo donde los árboles tapan la calzada en la foto).
- {tot['deduc']/L*100:.0f} %: deducido de la distancia real entre fachadas.
- {tot['est']/L*100:.0f} %: estimado por el tipo de vía (sobre todo rondas, accesos y tramos sin edificios).

La columna «calzada» es la del tramo más largo. Los lados con aparcamiento son los que se ven en la foto; los coches concretos son inventados.

| Calle | Longitud | Calzada | Carriles | Cómo se sabe el ancho |
|---|---|---|---|---|
"""+'\n'.join(rows)+'\n')
print('informe', len(rows), {k: round(v/L*100) for k, v in tot.items()})
