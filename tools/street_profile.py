"""Seccion transversal de cada tramo de calle: bordillo izquierdo y derecho, carriles y filas de aparcamiento.

Cada lado se deduce de la mejor evidencia abierta disponible, por este orden:
  K nodos de bordillo de OSM · T hileras de arboles · S eje de acera dibujado en OSM · W ancho etiquetado · F distancia entre fachadas
La letra queda en `ev` para poder decir que calles estan medidas y cuales estimadas.
"""
import collections, math, statistics as st
from shapely import STRtree
from shapely.geometry import LineString, Point

LANE, PARK, BIKE = 3.0, 2.1, 1.7
num = lambda v: float(str(v).replace(',', '.').split()[0].split(';')[0]) if v and str(v)[0].isdigit() else None

def pctl(a, q):
    a = sorted(a); return a[min(len(a)-1, int(q*len(a)))]

def side_ray(p, nx, ny, reach): return LineString([(p[0], p[1]), (p[0]+nx*reach, p[1]+ny*reach)])

def pavement(F):
    """Acera habitual (m) segun la distancia entre fachadas."""
    return 1.0 if F < 7.5 else 1.5 if F < 9 else 2.0 if F < 11.5 else 2.5 if F < 14 else 3.2 if F < 17 else 4.2 if F < 22 else 5.0

def profile(S, walls, sidewalks, trees, kerbs, car):
    """S: tramos (dict g, c, one, t=etiquetas OSM, n). Anota kl, kr, lanes, pl, pr, ev, F, shared."""
    wt, swt, tt, kt = STRtree(walls), STRtree(sidewalks), STRtree(trees), STRtree(kerbs)
    roads = [s for s in S if s['c'] in car]; rt = STRtree([s['g'] for s in roads])
    for s in roads:
        g, t = s['g'], s['t']; L = g.length
        lanes = int(num(t.get('lanes')) or (1 if s['one'] or s['c'] in ('living_street', 'service', 'pedestrian') else 2))
        s['lanes'] = lanes
        end = min(9, L*.3); ds = [end+(L-2*end)*k/max(1, int((L-2*end)/3)) for k in range(int((L-2*end)/3)+1)]
        F = {1: [], -1: []}; W = {1: [], -1: []}; T = {1: [], -1: []}; K = {1: [], -1: []}; R = {1: [], -1: []}
        for d in ds:
            m, u, v = g.interpolate(d), g.interpolate(max(0, d-1)), g.interpolate(min(L, d+1))
            l = math.hypot(v.x-u.x, v.y-u.y) or 1; tx, ty = (v.x-u.x)/l, (v.y-u.y)/l
            for sd in (1, -1):
                ray = side_ray((m.x, m.y), -ty*sd, tx*sd, 32)
                hit = [walls[i].intersection(ray).distance(m) for i in wt.query(ray, predicate='intersects')]
                f = min(hit) if hit else 99; F[sd].append(f)
                for i in swt.query(ray, predicate='intersects'):
                    q = sidewalks[i].intersection(ray); q = q if q.geom_type == 'Point' else q.centroid; x = q.distance(m); r0 = sidewalks[i].project(q)
                    a, b = sidewalks[i].interpolate(max(0, r0-1)), sidewalks[i].interpolate(r0+1); ll = math.hypot(b.x-a.x, b.y-a.y) or 1
                    if abs(((b.x-a.x)*tx+(b.y-a.y)*ty)/ll) > .9 and x < f and 1.5 < x < 16: W[sd].append((x, f))
                for i in rt.query(ray, predicate='intersects'):
                    if roads[i] is s: continue
                    x = roads[i]['g'].distance(m); q = roads[i]['g'].interpolate(roads[i]['g'].project(m))
                    if x > .5 and abs((q.x-m.x)*tx+(q.y-m.y)*ty) < .35*x: R[sd].append(x)
        for src, tree, out, reach in ((trees, tt, T, 9), (kerbs, kt, K, 11)):
            for i in tree.query(g.buffer(reach), predicate='intersects'):
                q = src[i]; d = g.project(q)
                if not 2 < d < L-2: continue
                m, v = g.interpolate(d), g.interpolate(min(L, d+.5)); cr = (v.x-m.x)*(q.y-m.y)-(v.y-m.y)*(q.x-m.x); out[1 if cr > 0 else -1].append(q.distance(m))
        f = {sd: pctl(F[sd], .35) for sd in F}; tot = f[1]+f[-1]; s['F'] = tot; s['f'] = f
        width = num(t.get('width')); base = lanes*LANE+(.2 if lanes == 1 else 0)
        s['shared'] = s['c'] in ('living_street', 'pedestrian') or (tot < 6.2 and s['c'] != 'service')
        k, ev = {}, {}
        for sd in (1, -1):
            near = [x for x in T[sd] if x > base/2+.3]
            if len(K[sd]) >= 1: k[sd], ev[sd] = st.median(K[sd]), 'K'
            elif len(near) >= 3 and pctl(near, .8)-pctl(near, .2) < 1.6: k[sd], ev[sd] = st.median(near)-.85, 'T'
            elif len(W[sd]) >= max(2, len(ds)*.4):
                x = st.median(a for a, _ in W[sd]); y = st.median(b for _, b in W[sd])
                k[sd], ev[sd] = (max(x-3.2, 2*x-y) if y < 40 else x-1.6), 'S'
            elif width: k[sd], ev[sd] = width/2, 'W'
        if s['c'] == 'service' or tot > 60 and not k:
            for sd in (1, -1): k.setdefault(sd, base/2+.3); ev.setdefault(sd, '-')
        if s['shared']: k = {1: 1.7, -1: 1.7}; ev = {1: 'F', -1: 'F'}
        for sd in (1, -1):
            if sd in k: continue
            if tot < 45: car_w = tot-2*pavement(tot); n = max(0, min(2, math.floor((car_w-base+.7)/PARK))); k[sd] = min((base+n*PARK+.2)/2, max(1.6, f[sd]-1.1)); ev[sd] = 'F'
            else: k[sd] = min(max(base/2+.3, 0), max(1.6, f[sd]-1.2)); ev[sd] = '-'
        for sd in (1, -1):
            if R[sd]: k[sd] = min(k[sd], max(1.7, pctl(R[sd], .3)*.5+.1 if s['c'] not in ('service',) else 2))
            k[sd] = max(1.5, min(k[sd], max(1.6, f[sd]-1.0)))
        if width and 'W' not in ev.values() and abs(k[1]+k[-1]-width) > 2.5: c = width/(k[1]+k[-1]); k = {a: b*c for a, b in k.items()}
        s['k'], s['ev'] = k, ev
    # misma calle, misma seccion: suaviza saltos entre cruces consecutivos
    G = collections.defaultdict(list)
    for s in roads:
        if s['n'] and not s['shared']: G[(s['n'], s['lanes'], s['one'], s['c'])].append(s)
    rank = dict(K=5, T=4, S=3, W=3, F=2); rank['-'] = 0
    for grp in G.values():
        for sd in (1, -1):
            if len(grp) < 2: continue
            good = [x for x in grp if rank[x['ev'][sd]] >= 3] or grp; flat = sorted((x['k'][sd], x['g'].length) for x in good); half = sum(w for _, w in flat)/2; a = 0
            for med, w in flat:
                a += w
                if a >= half: break
            for x in grp:
                if abs(x['k'][sd]-med) < 1.3 or rank[x['ev'][sd]] < 2 and med < x['f'][sd]-1.0: x['k'][sd] = min(med, max(1.6, x['f'][sd]-1.0))
    for s in roads:
        k = s['k']; base = s['lanes']*LANE+(.2 if s['lanes'] == 1 else 0); w = k[1]+k[-1]
        if not s['shared'] and s['c'] != 'service':
            top = base+2*PARK+(BIKE if 'lane' in (s['t'].get('cycleway'), s['t'].get('cycleway:right')) else 0)+.9
            if w > top: k[1] *= top/w; k[-1] *= top/w; w = top
            if w < base-.6 and s['lanes'] > 1: s['lanes'] = max(1, round(w/LANE)); base = s['lanes']*LANE
        room = 0 if s['shared'] or s['c'] in ('service', 'primary', 'trunk') else w-base
        a, b = (1, 1) if room > 3.8 else ((1, 0) if k[1] > k[-1]+.8 else (0, 1)) if room > 1.75 else (0, 0)
        for key, v in (('parking:left', 0), ('parking:right', 1), ('parking:both', 2)):
            if s['t'].get(key) in ('no', 'separate'): a, b = (a if v == 1 else 0), (b if v == 0 else 0)
        s['pl'], s['pr'], s['kl'], s['kr'] = a, b, k[1], k[-1]
    return roads
