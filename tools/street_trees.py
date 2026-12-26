"""Árboles vistos en la ortofoto infrarroja del ICGC (tools/icgc.py): posición y radio de copa.

La vegetación destaca en el infrarrojo, así que cada copa es una mancha clara del índice NDVI. Las hileras continuas se
reparten según el ancho de la copa, y los árboles de calle se llevan al borde de la acera, donde están los alcorques:
desde el aire se ve la copa, no el tronco.
"""
import math, os
import numpy as np
from scipy.ndimage import binary_opening, distance_transform_edt, gaussian_filter, maximum_filter
from shapely import STRtree, contains_xy, prepare
from shapely.geometry import Point

X0, Y1, PX, GREEN = -690.0, 1378.0, 0.25, 38

def detect(cache, blocked, near, known):
    """blocked: edificios. near: zona donde interesan. known: puntos de OSM que se respetan. Devuelve [(x, y, radio)]."""
    fn = f'{cache}/icgc_ndvi.npy'
    if not os.path.exists(fn): return []
    # cresta de cada mancha: puntos casi tan centrados como el mejor de su entorno
    nd = np.load(fn).astype('float32'); H, W = nd.shape
    m = binary_opening(gaussian_filter(nd, .8) > GREEN-6, iterations=1); X = X0+(np.arange(W)+.5)*PX; Y = Y1-(np.arange(H)+.5)*PX
    keep = np.zeros_like(m); prepare(blocked); prepare(near)
    ys, xs = np.nonzero(m); ok = contains_xy(near, X[xs], Y[ys]) & ~contains_xy(blocked, X[xs], Y[ys]); keep[ys[ok], xs[ok]] = True
    d = gaussian_filter(distance_transform_edt(keep)*PX, 1.0); peak = (d >= .72*maximum_filter(d, 13)) & (d > .42)
    ys, xs = np.nonzero(peak); order = np.argsort(-(d[ys, xs]+np.random.default_rng(7).random(len(ys))*.02)); cell, out = {}, []
    for p in known: cell.setdefault((int(p.x//8), int(p.y//8)), []).append((p.x, p.y, 3.2))
    for k in order:
        x, y, r = float(X[xs[k]]), float(Y[ys[k]]), float(d[ys[k], xs[k]]); r = min(r+.35, 4.2); gap = min(8.0, max(3.6, 1.85*r)); i, j = int(x//8), int(y//8)
        if any(math.hypot(x-a, y-b) < max(gap, g) for u in (-1, 0, 1) for v in (-1, 0, 1) for a, b, g in cell.get((i+u, j+v), ())): continue
        cell.setdefault((i, j), []).append((x, y, gap)); out.append((x, y, r))
    return out

def to_kerb(found, streets, road, blocked):
    """Lleva cada árbol de calle al borde de la acera de su lado; en plataforma única lo aparta del eje por donde se circula."""
    t = STRtree([s['g'] for s in streets]); prepare(road); out = []
    for x, y, r in found:
        p = Point(x, y); best = None
        for i in t.query(p.buffer(14)):
            s = streets[i]; dist = s['g'].distance(p); half = max(s['kl'], s['kr'])
            if s['c'] != 'service' and dist < half+3.2 and (best is None or dist-half < best[0]): best = (dist-half, s)
        if best:
            s = best[1]; g = s['g']; a = g.project(p); m, u, v = g.interpolate(a), g.interpolate(max(0, a-1)), g.interpolate(min(g.length, a+1))
            l = math.hypot(v.x-u.x, v.y-u.y) or 1; nx, ny = -(v.y-u.y)/l, (v.x-u.x)/l; side = 1 if (x-m.x)*nx+(y-m.y)*ny > 0 else -1; far = abs((x-m.x)*nx+(y-m.y)*ny)
            wall = s['f'].get(side, 99) if 'f' in s else 99; kerb = s['kl'] if side > 0 else s['kr']
            off = min(max(far, 2.0), max(1.9, wall-1.0)) if s['shared'] else kerb+.75
            if not s['shared'] and wall-off < .7: off = kerb+.45
            if far < kerb+3.2 or s['shared']: x, y = m.x+nx*side*off, m.y+ny*side*off
        q = Point(x, y)
        if blocked.distance(q) < .45 or contains_xy(road, x, y): continue
        out.append((x, y, r))
    out.sort(key=lambda t: -t[2]); cell, res = {}, []
    for x, y, r in out:
        i, j = int(x//6), int(y//6)
        if any(math.hypot(x-a, y-b) < 3.0 for u in (-1, 0, 1) for v in (-1, 0, 1) for a, b in cell.get((i+u, j+v), ())): continue
        cell.setdefault((i, j), []).append((x, y)); res.append((x, y, r))
    return res
