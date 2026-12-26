"""Medidas tomadas a mano, calle por calle, sobre la ortofoto de 25 cm del ICGC (tools/medidas.json).

Cada entrada cubre un tramo: `linea` es el eje en metros ENU, `izq` y `der` la distancia del eje a cada bordillo y `aparca` el
aparcamiento de cada lado (0 no hay, 1 en línea, 2 en batería), siempre mirando en el sentido de `linea`. Precisión: medio metro.
"""
import collections, json, math, os
from shapely.geometry import LineString
from shapely.ops import substring

STALL = {0: 0.0, 1: 2.1, 2: 4.7}  # fondo de la banda de aparcamiento, en metros

def apply(S, path=os.path.join(os.path.dirname(__file__), 'medidas.json')):
    """Aplica las medidas a los tramos de S (ya perfilados) y parte los que cambian de sección a mitad. Devuelve la lista nueva."""
    by = collections.defaultdict(list)
    for m in json.load(open(path)): by[m['calle']].append((LineString(m['linea']), m))
    out = []
    for s in S:
        ms = by.get(s['n']) if 'kl' in s and not s['shared'] and s['c'] != 'service' else None
        if not ms: out.append(s); continue
        g, L = s['g'], s['g'].length; n = max(1, round(L/2)); tag = []
        for i in range(n):
            p = g.interpolate((i+.5)*L/n); c = min(((l.distance(p), j) for j, (l, _) in enumerate(ms))); tag.append(c[1] if c[0] < 1.6 else -1)
        runs = [];
        for i, t in enumerate(tag):
            if runs and runs[-1][0] == t: runs[-1][2] = i+1
            else: runs.append([t, i, i+1])
        i = 0
        while len(runs) > 1 and i < len(runs):  # los trozos de menos de 10 m se quedan con la sección vecina
            if (runs[i][2]-runs[i][1])*L/n >= 10: i += 1; continue
            k = i-1 if i else 1; runs[k][1], runs[k][2] = min(runs[k][1], runs[i][1]), max(runs[k][2], runs[i][2]); runs.pop(i); i = 0
        for t, i0, i1 in runs:
            a, b = i0/n, i1/n; q = dict(s)
            if len(runs) > 1:
                q['g'] = substring(g, a, b, normalized=True); cut = lambda at: f'corte:{id(s)}:{at:.4f}'
                q['con'] = ([dict(connector_id=cut(a), at=0.0)] if a > 0 else [])+[dict(c, at=(c['at']-a)/(b-a)) for c in s['con'] if (a < c['at'] or a == 0) and (c['at'] < b or b == 1)]+([dict(connector_id=cut(b), at=1.0)] if b < 1 else [])
            if t >= 0:
                l, m = ms[t]; g2 = q['g']; p, r = g2.interpolate(.4, normalized=True), g2.interpolate(.6, normalized=True); x, y = l.project(p), l.project(r)
                k = (m['izq'], m['der'], *m['aparca']) if y >= x else (m['der'], m['izq'], m['aparca'][1], m['aparca'][0])
                q['kl'], q['kr'], q['pl'], q['pr'] = max(1.1, min(k[0], s['f'][1]-.8)), max(1.1, min(k[1], s['f'][-1]-.8)), k[2], k[3]; q['ev'] = {1: 'O', -1: 'O'}
            out.append(q)
    return out
