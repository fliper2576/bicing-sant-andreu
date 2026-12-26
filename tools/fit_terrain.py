#!/usr/bin/env python3
"""Ajusta el relieve de Sant Andreu a un polinomio de grado 5 e imprime los coeficientes de js/world/terrain.js.

Fuente: cotas de altura del Referencial Topogràfic Territorial del ICGC (tools/icgc.py las deja en la caché). Solo se usan las
que caen en calles: las de cubiertas, taludes y vías deformarían las pendientes.
Uso: pip install numpy shapely && python3 tools/icgc.py && python3 tools/fit_terrain.py
"""
import json
import os
import sys

import numpy as np
from shapely import contains_xy, prepare
from shapely.geometry import LineString
from shapely.ops import unary_union

HERE = os.path.dirname(os.path.abspath(__file__))
CX, CZ, K, DEGREE = 100.0, -233.0, 1000.0, 5
spots = np.array(json.load(open(sys.argv[1] if len(sys.argv) > 1 else "/tmp/data/icgc_spots.json")))
data = json.load(open(os.path.join(HERE, "..", "data", "sant-andreu.json")))
lines = [np.cumsum(np.array(e[6]).reshape(-1, 2), 0) / 10 for e in data["edges"] if e[2] or data["classes"][e[3]] == "pedestrian"]
streets = unary_union([LineString(p).buffer(6) for p in lines if len(p) > 1])
prepare(streets)
x, y, h = spots[contains_xy(streets, spots[:, 0], spots[:, 1])].T
u, v = (x - CX) / K, (-y - CZ) / K
terms = [(i, j) for i in range(DEGREE + 1) for j in range(DEGREE + 1 - i)]
A = np.stack([u ** i * v ** j for i, j in terms], 1)
w = np.ones(len(h))
for _ in range(12):  # mínimos cuadrados robustos: puentes y pasos inferiores no cuentan
    c = np.linalg.lstsq(A * w[:, None], h * w, rcond=None)[0]
    w = 1 / np.sqrt(1 + (h - A @ c) ** 2)
err = np.abs(h - A @ c)
print(f"{len(h)} cotas, error mediano {np.median(err):.2f} m, p75 {np.percentile(err, 75):.2f} m")
for i in range(DEGREE + 1):
    print("  [" + ", ".join(str(round(float(k), 4)) for k, (a, _) in zip(c, terms) if a == i) + "],")
