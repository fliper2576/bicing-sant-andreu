// [Dev A] Datos geoespaciales: dataset embebido de OpenStreetMap, refresco opcional por Overpass,
// colisiones, tipo de suelo, callejero, rutas GPS y plano vectorial para minimapa y Movi.
import { API, OSM_BBOX, wgs84ToWorld, worldToWgs84, fetchTimeout, clamp } from '../core/config.js';

export const SURFACE = Object.freeze({ road: 0, panot: 1, paved: 2, grass: 3, sand: 4, pitch: 5, building: 255 });
const KERB = 0.13;
const CELL = 8;

/** Deshace la codificación delta en decímetros. Devuelve [x0, z0, x1, z1, ...] en metros de mundo. */
function decode(a) {
  const out = new Float32Array(a.length);
  let x = 0, y = 0;
  for (let i = 0; i < a.length; i += 2) {
    x += a[i]; y += a[i + 1];
    out[i] = x / 10; out[i + 1] = -y / 10;
  }
  return out;
}

function pointInRing(x, z, p) {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    if ((p[i + 1] > z) !== (p[j + 1] > z) && x < ((p[j] - p[i]) * (z - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) inside = !inside;
  }
  return inside;
}

/** Descarga con progreso real de bytes. */
async function fetchJsonProgress(url, onProgress) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`No se pudo leer ${url} (HTTP ${r.status}). Arranca el juego con un servidor local, no con file://`);
  if (!r.body) return r.json();
  // Con gzip, Content-Length es el tamaño comprimido: se usa como referencia el tamaño descomprimido típico.
  const expected = Math.max(Number(r.headers.get('content-length')) || 0, 2.05e6);
  const reader = r.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); got += value.length;
    onProgress(clamp(got / expected, 0, 1));
  }
  const all = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) { all.set(c, o); o += c.length; }
  return JSON.parse(new TextDecoder().decode(all));
}

/** Edificios vivos de Overpass: alturas/plantas actuales y edificios nuevos que no estén en el dataset. */
async function fetchOverpass() {
  const [s, w, n, e] = OSM_BBOX;
  const q = `[out:json][timeout:20];way["building"](${s},${w},${n},${e});out tags geom;`;
  const r = await fetchTimeout(API.overpass, 9000, {
    method: 'POST', body: `data=${encodeURIComponent(q)}`, headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  });
  return (await r.json()).elements || [];
}

export class GeoEngine {
  constructor() {
    this.source = 'embebido';
    this.dynamicHeight = null; // lo rellena el motor de 3D Tiles cuando la malla real está activa
  }

  async load(onProgress) {
    const live = fetchOverpass().catch(() => null);
    const raw = await fetchJsonProgress(API.city, (p) => onProgress(p * 0.8, 'Descargando la trama real de Sant Andreu'));
    onProgress(0.85, 'Consultando OpenStreetMap en vivo');
    this.#decode(raw);
    // No se bloquea el arranque: solo se espera un margen corto por si Overpass responde rápido.
    const elements = await Promise.race([live, new Promise((res) => setTimeout(() => res(null), 2500))]);
    if (elements?.length) this.#mergeOverpass(elements);
    onProgress(0.92, 'Calculando colisiones y rutas');
    this.#buildCollision();
    this.#buildSurface();
    this.#buildGraph();
    onProgress(1, 'Trama urbana lista');
    return this;
  }

  #decode(d) {
    const [x0, y0, x1, y1] = d.bounds;
    this.bounds = { minX: x0, maxX: x1, minZ: -y1, maxZ: -y0 };
    this.names = d.names;
    this.classes = d.classes;
    this.attribution = d.meta.attribution;
    this.buildings = d.buildings.map((b) => ({
      osm: b[0], h: b[1] / 10, minH: b[2] / 10, floors: b[3], style: b[4], name: d.names[b[5]] || '', kinds: b[6], pts: decode(b[7]),
      holes: (b[8] || []).map(decode),
    }));
    this.church = decode(d.church);
    this.ground = {};
    for (const k of Object.keys(d.ground)) this.ground[k] = d.ground[k].map((rings) => rings.map(decode));
    this.kerbs = d.kerb.map(decode);
    this.roads = d.roads.map((r) => ({ cls: d.classes[r[0]], hw: r[1] / 10, oneway: !!r[2], name: d.names[r[3]] || '', pts: decode(r[4]) }));
    const pt = (a) => ({ x: a[0] / 10, z: -a[1] / 10 });
    this.nodes = d.nodes.map(pt);
    this.edges = d.edges.map((e) => ({ a: e[0], b: e[1], drive: e[2], cls: d.classes[e[3]], kl: e[4][0] / 10, kr: e[4][1] / 10, hw: Math.min(e[4][0], e[4][1]) / 10, name: d.names[e[5]] || '', pts: decode(e[6]) }));
    this.signals = d.signals;
    this.crosswalks = d.crosswalks.map((c) => ({ x0: c[0] / 10, z0: -c[1] / 10, x1: c[2] / 10, z1: -c[3] / 10 }));
    this.dashes = d.dash.map(decode);
    this.solids = d.solid.map(decode);
    this.cycleways = d.cycle.map(decode);
    // Ángulos ENU (antihorario desde el este) -> rotación Y de Three.js: coinciden numéricamente.
    const pose = (a) => ({ x: a[0] / 10, z: -a[1] / 10, a: a[2] / 100 });
    this.stationsOSM = d.stations.map((s) => ({ ...s, z: -s.y }));
    this.parked = d.parked.map(pose);
    this.trees = d.trees.map((t) => ({ x: t[0] / 10, z: -t[1] / 10, kind: t[2], crown: (t[3] ?? 26) / 10 }));
    for (const k of ['lamps', 'benches', 'bollards', 'fountains', 'bins', 'racks', 'hydrants', 'postboxes', 'planters', 'chargers', 'toilets', 'busLanes']) this[k] = d[k].map(pose);
    this.rails = d.rails.map(decode);
    this.barriers = d.barriers.map((b) => ({ kind: b[0], h: b[1] / 10, pts: decode(b[2]) })); // 0 muro, 1 valla, 2 seto, 3 barrera de hormigón
    this.numbers = d.numbers.map((n) => ({ x: n[0] / 10, z: -n[1] / 10, a: n[2] / 100, n: n[3] }));
    this.busStops = d.busStops.map((b) => ({ x: b.x / 10, z: -b.y / 10, a: b.a / 100, name: b.n }));
    this.metros = d.metros.map((m) => ({ x: m.x / 10, z: -m.y / 10, name: m.n }));
    this.shops = d.shops.map((s) => ({ x: s[0] / 100, z: -s[1] / 100, nx: s[2] / 1000, nz: -s[3] / 1000, w: s[4] / 10, name: s[5], cat: s[6] }));
  }

  #mergeOverpass(elements) {
    const byId = new Map();
    for (const b of this.buildings) {
      if (!byId.has(b.osm)) byId.set(b.osm, []);
      byId.get(b.osm).push(b);
    }
    let updated = 0, added = 0;
    for (const el of elements) {
      const t = el.tags || {};
      const levels = parseFloat(t['building:levels']);
      const height = parseFloat(t.height);
      const known = byId.get(`w${el.id}`);
      if (known) {
        if (known.length === 1 && levels > 0 && Math.round(levels) !== known[0].floors) {
          known[0].floors = Math.round(levels);
          known[0].h = height > 2 ? height : levels * 3.05 + 1.1;
          updated++;
        }
        continue;
      }
      if (!el.geometry || el.geometry.length < 4 || t['building:part'] || t.building === 'roof') continue;
      const pts = [];
      for (const g of el.geometry.slice(0, -1)) { const p = wgs84ToWorld(g.lat, g.lon); pts.push(p.x, p.z); }
      const cx = pts.filter((_, i) => i % 2 === 0).reduce((s, v) => s + v, 0) / (pts.length / 2);
      const cz = pts.filter((_, i) => i % 2 === 1).reduce((s, v) => s + v, 0) / (pts.length / 2);
      // Un id nuevo sobre una huella ya conocida es el mismo edificio reeditado: se conserva el embebido.
      if (this.buildings.some((b) => Math.abs(b.pts[0] - cx) < 120 && pointInRing(cx, cz, b.pts)) || pointInRing(cx, cz, this.church)) continue;
      let area = 0;
      for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) area += pts[j] * pts[i + 1] - pts[i] * pts[j + 1];
      if (Math.abs(area) < 16) continue;
      if (area > 0) { // en mundo (z = -norte) el exterior debe quedar igual que en el dataset
        const r = [];
        for (let i = pts.length - 2; i >= 0; i -= 2) r.push(pts[i], pts[i + 1]);
        pts.splice(0, pts.length, ...r);
      }
      const floors = levels > 0 ? Math.round(levels) : 2;
      this.buildings.push({
        osm: `w${el.id}`, h: height > 2 ? height : floors * 3.05 + 1.1, minH: 0, floors, style: 'r', name: t.name || '',
        kinds: '1'.repeat(pts.length / 2), pts: Float32Array.from(pts), holes: [],
      });
      added++;
    }
    this.source = `Overpass en vivo (${updated} alturas al día, ${added} edificios nuevos)`;
  }

  // ------------------------------------------------------------ Colisiones
  #buildCollision() {
    this.grid = new Map();
    this.circles = new Map();
    for (const b of this.buildings) {
      if (b.minH > 2.2) continue;
      const p = b.pts, n = p.length / 2;
      for (let i = 0; i < n; i++) {
        if (b.kinds[i] === '0') continue;
        const j = (i + 1) % n;
        this.addSegment(p[i * 2], p[i * 2 + 1], p[j * 2], p[j * 2 + 1], b.h);
      }
    }
    const c = this.church;
    for (let i = 0; i < c.length; i += 2) { const j = (i + 2) % c.length; this.addSegment(c[i], c[i + 1], c[j], c[j + 1], 20); }
    for (const v of this.parked) this.addBox(v.x, v.z, v.a, 2.1, 0.86, 1.5);
    for (const t of this.trees) this.addCircle(t.x, t.z, t.kind === 1 ? 0.28 : 0.2);
    for (const l of this.lamps) this.addCircle(l.x, l.z, 0.12);
    for (const b of this.bollards) this.addCircle(b.x, b.z, 0.12);
    for (const b of this.benches) this.addCircle(b.x, b.z, 0.5);
    for (const b of this.bins) this.addCircle(b.x, b.z, 0.8);
    for (const b of this.barriers) for (let i = 2; i < b.pts.length; i += 2) this.addSegment(b.pts[i - 2], b.pts[i - 1], b.pts[i], b.pts[i + 1], b.h);
    for (const [k, r] of [['racks', 0.7], ['hydrants', 0.2], ['postboxes', 0.35], ['planters', 0.6], ['chargers', 0.35], ['toilets', 1.1]]) for (const b of this[k]) this.addCircle(b.x, b.z, r);
  }

  addSegment(x0, z0, x1, z1, h) {
    const s = { x0, z0, x1, z1, h };
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / (CELL * 0.45)));
    let last = null;
    for (let i = 0; i <= n; i++) {
      const cx = Math.floor((x0 + ((x1 - x0) * i) / n) / CELL), cz = Math.floor((z0 + ((z1 - z0) * i) / n) / CELL);
      const k = cx * 100003 + cz;
      if (k === last) continue;
      last = k;
      if (!this.grid.has(k)) this.grid.set(k, []);
      const cell = this.grid.get(k);
      if (!cell.includes(s)) cell.push(s);
    }
  }

  addBox(x, z, a, hl, hw, h) {
    const c = Math.cos(a), s = Math.sin(a);
    const p = [[hl, hw], [hl, -hw], [-hl, -hw], [-hl, hw]].map(([u, v]) => [x + u * c + v * s, z - u * s + v * c]);
    for (let i = 0; i < 4; i++) this.addSegment(...p[i], ...p[(i + 1) % 4], h);
  }

  addCircle(x, z, r) {
    const k = Math.floor(x / CELL) * 100003 + Math.floor(z / CELL);
    if (!this.circles.has(k)) this.circles.set(k, []);
    this.circles.get(k).push({ x, z, r });
  }

  /** Saca un círculo de cualquier obstáculo. Modifica pos {x,z} y devuelve la normal del choque o null. */
  collide(pos, r) {
    let hit = null;
    for (let iter = 0; iter < 3; iter++) {
      let moved = false;
      const cx = Math.floor(pos.x / CELL), cz = Math.floor(pos.z / CELL);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const k = (cx + i) * 100003 + cz + j;
        for (const s of this.grid.get(k) || []) {
          const dx = s.x1 - s.x0, dz = s.z1 - s.z0;
          const t = clamp(((pos.x - s.x0) * dx + (pos.z - s.z0) * dz) / (dx * dx + dz * dz || 1), 0, 1);
          const px = pos.x - (s.x0 + dx * t), pz = pos.z - (s.z0 + dz * t);
          const d2 = px * px + pz * pz;
          if (d2 < r * r && d2 > 1e-9) {
            const d = Math.sqrt(d2);
            pos.x += (px / d) * (r - d + 1e-3); pos.z += (pz / d) * (r - d + 1e-3);
            hit = { nx: px / d, nz: pz / d }; moved = true;
          }
        }
        for (const c of this.circles.get(k) || []) {
          const px = pos.x - c.x, pz = pos.z - c.z, rr = r + c.r, d2 = px * px + pz * pz;
          if (d2 < rr * rr && d2 > 1e-9) {
            const d = Math.sqrt(d2);
            pos.x += (px / d) * (rr - d + 1e-3); pos.z += (pz / d) * (rr - d + 1e-3);
            hit = { nx: px / d, nz: pz / d }; moved = true;
          }
        }
      }
      if (!moved) break;
    }
    const b = this.bounds, m = 6;
    const ox = pos.x, oz = pos.z;
    pos.x = clamp(pos.x, b.minX + m, b.maxX - m); pos.z = clamp(pos.z, b.minZ + m, b.maxZ - m);
    if (pos.x !== ox || pos.z !== oz) hit = { nx: Math.sign(pos.x - ox), nz: Math.sign(pos.z - oz), limit: true };
    return hit;
  }

  /** Fracción libre [0..1] del segmento desde (x0,z0) hasta (x1,z1) contra muros más altos que `y`. */
  raycast(x0, z0, x1, z1, y = 1.5) {
    let best = 1;
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / (CELL * 0.5)));
    const seen = new Set();
    for (let q = 0; q <= n; q++) {
      const cx = Math.floor((x0 + ((x1 - x0) * q) / n) / CELL), cz = Math.floor((z0 + ((z1 - z0) * q) / n) / CELL);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const k = (cx + i) * 100003 + cz + j;
        if (seen.has(k)) continue;
        seen.add(k);
        for (const s of this.grid.get(k) || []) {
          if (s.h < y) continue;
          const rx = x1 - x0, rz = z1 - z0, sx = s.x1 - s.x0, sz = s.z1 - s.z0;
          const den = rx * sz - rz * sx;
          if (Math.abs(den) < 1e-9) continue;
          const t = ((s.x0 - x0) * sz - (s.z0 - z0) * sx) / den, u = ((s.x0 - x0) * rz - (s.z0 - z0) * rx) / den;
          if (t >= 0 && t < best && u >= 0 && u <= 1) best = t;
        }
      }
      if (best < q / n) break;
    }
    return best;
  }

  // ------------------------------------------------------------ Suelo y plano
  #buildSurface() {
    const b = this.bounds, S = 2;
    const w = Math.ceil((b.maxX - b.minX) * S), h = Math.ceil((b.maxZ - b.minZ) * S);
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const g = cv.getContext('2d', { willReadFrequently: true });
    const path = (rings) => {
      g.beginPath();
      for (const p of rings) {
        for (let i = 0; i < p.length; i += 2) {
          const x = (p[i] - b.minX) * S, y = (p[i + 1] - b.minZ) * S;
          if (i) g.lineTo(x, y); else g.moveTo(x, y);
        }
        g.closePath();
      }
      g.fill('evenodd');
    };
    const code = { road: 0, panot: 40, paved: 80, grass: 120, sand: 160, pitch: 200 };
    g.fillStyle = 'rgb(40,0,0)'; g.fillRect(0, 0, w, h);
    for (const k of ['panot', 'paved', 'sand', 'grass', 'pitch', 'road']) {
      g.fillStyle = `rgb(${code[k]},0,0)`;
      for (const r of this.ground[k]) path(r);
    }
    g.fillStyle = 'rgb(255,0,0)';
    for (const o of this.buildings) if (o.minH < 2.4) path([o.pts, ...o.holes]);
    path([this.church]);
    const px = g.getImageData(0, 0, w, h).data;
    this.surf = new Uint8Array(w * h);
    for (let i = 0; i < this.surf.length; i++) { const v = px[i * 4]; this.surf[i] = v > 228 ? 255 : Math.round(v / 40); }
    this.surfW = w; this.surfH = h; this.surfS = S;
    cv.width = cv.height = 0;
    this.mapCanvas = this.#drawMap(1.6);
  }

  surfaceAt(x, z) {
    const i = Math.floor((x - this.bounds.minX) * this.surfS), j = Math.floor((z - this.bounds.minZ) * this.surfS);
    if (i < 0 || j < 0 || i >= this.surfW || j >= this.surfH) return SURFACE.panot;
    return this.surf[j * this.surfW + i];
  }

  /** Altura del suelo jugable, con rampa de ~40 cm en los bordillos. */
  heightAt(x, z) {
    if (this.dynamicHeight) { const y = this.dynamicHeight(x, z); if (y !== null) return y; }
    let s = 0;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) s += this.surfaceAt(x + i * 0.2, z + j * 0.2) === 0 ? 0 : 1;
    return (s / 9) * KERB;
  }

  #drawMap(S) {
    const b = this.bounds, cv = document.createElement('canvas');
    cv.width = Math.ceil((b.maxX - b.minX) * S); cv.height = Math.ceil((b.maxZ - b.minZ) * S);
    const g = cv.getContext('2d');
    g.scale(S, S); g.translate(-b.minX, -b.minZ);
    const fill = (rings) => {
      g.beginPath();
      for (const p of rings) { for (let i = 0; i < p.length; i += 2) i ? g.lineTo(p[i], p[i + 1]) : g.moveTo(p[i], p[i + 1]); g.closePath(); }
      g.fill('evenodd');
    };
    const line = (p) => { g.beginPath(); for (let i = 0; i < p.length; i += 2) i ? g.lineTo(p[i], p[i + 1]) : g.moveTo(p[i], p[i + 1]); g.stroke(); };
    g.fillStyle = '#20242e'; g.fillRect(b.minX, b.minZ, b.maxX - b.minX, b.maxZ - b.minZ);
    for (const [k, c] of [['paved', '#2c3240'], ['sand', '#2b3a33'], ['grass', '#28483a'], ['pitch', '#4a3a3a']]) { g.fillStyle = c; for (const r of this.ground[k]) fill(r); }
    g.fillStyle = '#353b4b';
    for (const o of this.buildings) fill([o.pts, ...o.holes]);
    g.fillStyle = '#8a5a86'; fill([this.church]);
    g.lineCap = g.lineJoin = 'round';
    const col = { primary: '#d9b36c', secondary: '#b9bfd0', tertiary: '#a7aec2', residential: '#8189a0', living_street: '#69718a', pedestrian: '#69718a', service: '#555c70', cycleway: '#d8475f' };
    for (const c of ['service', 'pedestrian', 'living_street', 'residential', 'tertiary', 'secondary', 'primary', 'cycleway']) {
      g.strokeStyle = col[c];
      for (const r of this.roads) if (r.cls === c) { g.lineWidth = c === 'cycleway' ? 1.2 : Math.max(2.4, r.hw * 1.7); line(r.pts); }
    }
    cv.mapScale = S;
    return cv;
  }

  // ------------------------------------------------------------ Grafo: rutas, nombres y tráfico
  #buildGraph() {
    this.adj = this.nodes.map(() => []);
    this.edgeGrid = new Map();
    this.edges.forEach((e, i) => {
      const p = e.pts;
      e.id = i; e.cum = [0];
      for (let k = 2; k < p.length; k += 2) e.cum.push(e.cum[e.cum.length - 1] + Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]));
      e.len = e.cum[e.cum.length - 1];
      this.adj[e.a].push({ e, to: e.b, rev: false });
      this.adj[e.b].push({ e, to: e.a, rev: true });
      const seen = new Set();
      for (let s = 0; s <= e.len + 10; s += 10) {
        const q = this.along(e, Math.min(s, e.len));
        const k = Math.floor(q.x / 40) * 100003 + Math.floor(q.z / 40);
        if (seen.has(k)) continue;
        seen.add(k);
        if (!this.edgeGrid.has(k)) this.edgeGrid.set(k, []);
        this.edgeGrid.get(k).push(e);
      }
    });
  }

  /** Punto y tangente a distancia s sobre una arista. */
  along(e, s) {
    const c = e.cum, p = e.pts;
    let i = 1;
    while (i < c.length - 1 && c[i] < s) i++;
    const L = c[i] - c[i - 1] || 1, t = clamp((s - c[i - 1]) / L, 0, 1), a = (i - 1) * 2;
    const dx = p[a + 2] - p[a], dz = p[a + 3] - p[a + 1], l = Math.hypot(dx, dz) || 1;
    return { x: p[a] + dx * t, z: p[a + 1] + dz * t, tx: dx / l, tz: dz / l };
  }

  nearestEdge(x, z, filter = null, rings = 1) {
    let best = null;
    const cx = Math.floor(x / 40), cz = Math.floor(z / 40);
    for (let r = rings; r <= 6 && !best; r += 2) {
      for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
        for (const e of this.edgeGrid.get((cx + i) * 100003 + cz + j) || []) {
          if (filter && !filter(e)) continue;
          const p = e.pts;
          for (let k = 2; k < p.length; k += 2) {
            const dx = p[k] - p[k - 2], dz = p[k + 1] - p[k - 1], L2 = dx * dx + dz * dz || 1;
            const t = clamp(((x - p[k - 2]) * dx + (z - p[k - 1]) * dz) / L2, 0, 1);
            const px = p[k - 2] + dx * t, pz = p[k - 1] + dz * t, d = Math.hypot(x - px, z - pz);
            if (!best || d < best.d) best = { e, d, x: px, z: pz, s: e.cum[k / 2 - 1] + Math.sqrt(L2) * t };
          }
        }
      }
    }
    return best;
  }

  streetNameAt(x, z) {
    const n = this.nearestEdge(x, z, (e) => e.name);
    return n && n.d < 45 ? n.e.name : 'Sant Andreu del Palomar';
  }

  /** Ruta más corta (A*) por calles y pasos reales. Devuelve { points:[{x,z}], length }. */
  route(from, to) {
    const A = this.nearestEdge(from.x, from.z), B = this.nearestEdge(to.x, to.z);
    if (!A || !B) return null;
    const N = this.nodes, goal = { x: B.x, z: B.z };
    const pen = { primary: 1.5, secondary: 1.15, tertiary: 1.05, footway: 1.12, service: 1.3, other: 1.3, cycleway: 0.85 };
    const cost = (e) => pen[e.cls] || 1;
    const slice = (e, s0, s1) => {
      const out = [this.along(e, s0)], up = s1 > s0;
      const ids = e.cum.map((c, i) => i).filter((i) => (up ? e.cum[i] > s0 && e.cum[i] < s1 : e.cum[i] < s0 && e.cum[i] > s1));
      if (!up) ids.reverse();
      for (const i of ids) out.push({ x: e.pts[i * 2], z: e.pts[i * 2 + 1] });
      out.push(this.along(e, s1));
      return out;
    };
    const measure = (pts) => pts.reduce((s, p, i) => (i ? s + Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z) : 0), 0);
    if (A.e === B.e) { const points = [from, ...slice(A.e, A.s, B.s), to].map(({ x, z }) => ({ x, z })); return { points, length: measure(points) }; }
    const g = new Float64Array(N.length).fill(Infinity), prev = new Array(N.length), heap = [];
    const push = (f, n) => { let i = heap.push([f, n]) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= f) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ;) {
          let m = i; const l = 2 * i + 1, r = l + 1;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]]; i = m;
        }
      }
      return top;
    };
    const H = (n) => Math.hypot(N[n].x - goal.x, N[n].z - goal.z) * 0.85;
    const start = (n, d) => { if (d < g[n]) { g[n] = d; prev[n] = null; push(d + H(n), n); } };
    start(A.e.a, A.s * cost(A.e)); start(A.e.b, (A.e.len - A.s) * cost(A.e));
    let best = Infinity, end = -1;
    while (heap.length) {
      const [f, n] = pop();
      if (f >= best) break;
      if (n === B.e.a && g[n] + B.s * cost(B.e) < best) { best = g[n] + B.s * cost(B.e); end = n; }
      if (n === B.e.b && g[n] + (B.e.len - B.s) * cost(B.e) < best) { best = g[n] + (B.e.len - B.s) * cost(B.e); end = n; }
      for (const l of this.adj[n]) {
        const d = g[n] + l.e.len * cost(l.e);
        if (d < g[l.to] - 1e-9) { g[l.to] = d; prev[l.to] = { n, l }; push(d + H(l.to), l.to); }
      }
    }
    if (end < 0) return null;
    const legs = [];
    let n = end;
    while (prev[n]) { legs.push(prev[n].l); n = prev[n].n; }
    legs.reverse();
    const points = [{ x: from.x, z: from.z }, ...slice(A.e, A.s, n === A.e.a ? 0 : A.e.len)];
    for (const l of legs) points.push(...slice(l.e, l.rev ? l.e.len : 0, l.rev ? 0 : l.e.len));
    points.push(...slice(B.e, end === B.e.a ? 0 : B.e.len, B.s), { x: to.x, z: to.z });
    const clean = points.filter((p, i) => !i || Math.hypot(p.x - points[i - 1].x, p.z - points[i - 1].z) > 0.05).map(({ x, z }) => ({ x, z }));
    return { points: clean, length: measure(clean) };
  }

  toWgs84(x, z) { return worldToWgs84(x, z); }
}
