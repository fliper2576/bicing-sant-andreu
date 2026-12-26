// [Dev A] Ciudad viva: tráfico IA sobre el grafo real de calles, semáforos sincronizados y peatones.
import * as THREE from 'three';
import { TRAFFIC, clamp, damp, rng, wrapAngle } from '../core/config.js';
import { bus, state, EV } from '../core/eventBus.js';
import { buildCar, buildBus, buildLights, carMaterial, CAR_COLORS } from './vehicleModels.js';
import { buildHumanBase, dress, Human, humanMaterial, randomLook } from './humanRig.js';
import { box, tube, merge, CellInstances } from '../world/geometry.js';

const CYCLE = 38, SPEED = { primary: 13, secondary: 10.5, tertiary: 9, residential: 6.8, living_street: 3.2, unclassified: 7 };
const WEIGHT = { primary: 7, secondary: 6, tertiary: 5, residential: 1 };
const KINDS = [{ id: 'hatch', half: 2.1, w: 0.9, share: 0.40 }, { id: 'suv', half: 2.15, w: 0.92, share: 0.24 }, { id: 'taxi', half: 2.25, w: 0.9, share: 0.24 }, { id: 'bus', half: 6.0, w: 1.28, share: 0.12 }];
const HIDE = new THREE.Matrix4().makeTranslation(0, -500, 0);

export class LivingCity {
  constructor(scene, city, quality) {
    this.scene = scene; this.city = city; this.q = quality; this.root = new THREE.Group(); this.root.name = 'living-city'; scene.add(this.root);
    this.R = rng(77); this.t = 0; this.cars = []; this.peds = []; this.hornT = 0;
    bus.on(EV.BELL, ({ x, z }) => this.#bell(x, z));
  }

  build() {
    this.#signals(); this.#lanes(); this.#traffic(); this.#people();
    return this;
  }

  // ------------------------------------------------------------ Semáforos
  #signals() {
    const C = this.city, N = C.nodes, groups = [];
    for (const i of C.signals) { const g = groups.find((q) => q.some((j) => Math.hypot(N[i].x - N[j].x, N[i].z - N[j].z) < 21)); if (g) g.push(i); else groups.push([i]); }
    this.sig = new Map(); this.poles = []; this.offs = []; // offs: desfase de cada cruce
    const rank = { primary: 4, secondary: 3, tertiary: 2, residential: 1 };
    groups.forEach((g, gi) => {
      const inc = [];
      for (const n of g) for (const l of C.adj[n]) { // aristas que llegan al cruce desde fuera
        const inbound = l.rev ? l.e.drive & 1 : l.e.drive & 2; if (!inbound || g.includes(l.to)) continue;
        const a = C.along(l.e, l.rev ? Math.max(0, l.e.len - 6) : Math.min(6, l.e.len)), s = l.rev ? 1 : -1; inc.push({ n, l, ang: Math.atan2(-a.tz * s, a.tx * s), k: rank[l.e.cls] || 0 });
      }
      if (inc.length < 2) return;
      inc.sort((a, b) => b.k - a.k); const base = inc[0].ang;
      for (const q of inc) {
        const phase = Math.abs(Math.sin(q.ang - base)) < 0.70 ? 0 : 1, off = gi; this.offs[gi] = (gi * 11) % CYCLE; this.sig.set(`${q.l.e.id}:${q.l.rev ? 1 : 0}`, { phase, off });
        const s = Math.min(q.l.e.len * 0.5, 7), p = C.along(q.l.e, q.l.rev ? q.l.e.len - s : s), k = q.l.rev ? 1 : -1, tx = p.tx * k, tz = p.tz * k, o = (k > 0 ? q.l.e.kr : q.l.e.kl) + 0.6;
        const P = { x: p.x - tz * o, z: p.z + tx * o }; if (C.collide({ ...P }, 0.3)) { P.x = p.x - tz * (o - 0.7); P.z = p.z + tx * (o - 0.7); }
        this.poles.push({ ...P, a: Math.atan2(tz, -tx), phase, off }); C.addCircle(P.x, P.z, 0.13);
      }
    });
    // poste con caja de tres luces mirando a +X
    const G = 0x1d3a2c, pole = merge([tube([0, 0, 0], [0, 3.3, 0], 0.055, G, 10), box(0.2, 0.86, 0.27, 0.02, 2.85, 0, 0x16181a), box(0.16, 0.5, 0.2, 0.02, 1.95, 0, 0x16181a), ...[3.13, 2.85, 2.57].map((y) => box(0.13, 0.02, 0.24, 0.17, y + 0.125, 0, 0x16181a))]);
    this.poleSet = new CellInstances(100, this.q.propRange * 1.1); this.poles.forEach((p) => { p.y = C.heightAt(p.x, p.z); this.poleSet.add(p.x, p.y, p.z, p.a); });
    this.poleSet.build(this.root, [{ geometry: pole, material: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.3 }), cast: true }]);
    const lens = new THREE.CircleGeometry(0.098, 18).rotateY(Math.PI / 2), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    this.lens = [3.13, 2.85, 2.57].map((y) => { const o = new THREE.InstancedMesh(lens, new THREE.MeshBasicMaterial({ toneMapped: true }), Math.max(1, this.poles.length)); this.poles.forEach((p, i) => { q.setFromAxisAngle(up, p.a); o.setMatrixAt(i, m.compose(new THREE.Vector3(p.x + Math.cos(p.a) * 0.128, p.y + y, p.z - Math.sin(p.a) * 0.128), q, one)); o.setColorAt(i, new THREE.Color(0)); }); o.computeBoundingSphere(); this.root.add(o); return o; });
  }
  /** 0 verde, 1 ámbar, 2 rojo. */
  #light(phase, off) { const c = (this.t + this.offs[off]) % CYCLE; if (phase === 0) return c < 17 ? 0 : c < 20 ? 1 : 2; return c >= 22 && c < 33 ? 0 : c >= 33 && c < 36 ? 1 : 2; }
  /** Luz que ve quien recorre la arista `e` (rev = de b a a), o null si ahí no hay semáforo. */
  lightFor(e, rev) { const s = this.sig.get(`${e.id}:${rev ? 0 : 1}`); return s ? this.#light(s.phase, s.off) : null; }
  /** Adelanta el ciclo del cruce para que este sentido esté en rojo un buen rato: en la partida los semáforos se ponen en contra. */
  redden(e, rev) { const s = this.sig.get(`${e.id}:${rev ? 0 : 1}`); if (s) this.offs[s.off] = ((s.phase === 0 ? 20 : 36) - this.t % CYCLE + CYCLE) % CYCLE; }
  /** Vacía de coches un círculo (salida de la partida). */
  clear(x, z, r) { for (const c of this.cars) if (c.on && Math.hypot(c.x - x, c.z - z) < r) { c.on = false; c.wait = 3; this.#hide(c); } }
  #updateSignals() {
    const on = [new THREE.Color(9, 0.35, 0.2), new THREE.Color(9, 3.6, 0.25), new THREE.Color(0.3, 7, 2.0)], off = [new THREE.Color(0.10, 0.01, 0.01), new THREE.Color(0.10, 0.05, 0.01), new THREE.Color(0.01, 0.08, 0.03)];
    let dirty = false; this.poles.forEach((p, i) => { const l = this.#light(p.phase, p.off); if (l === p.last) return; p.last = l; dirty = true; [2, 1, 0].forEach((w, k) => this.lens[k].setColorAt(i, (w === l ? on : off)[k])); });
    if (dirty) for (const o of this.lens) o.instanceColor.needsUpdate = true;
  }

  // ------------------------------------------------------------ Carriles libres de coches aparcados
  #lanes() {
    const C = this.city, grid = new Map(), key = (x, z) => Math.floor(x / 10) * 100003 + Math.floor(z / 10);
    for (const p of [...C.parked, ...(C.stationObstacles || [])]) { const k = key(p.x, p.z); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(p); }
    const hits = (x, z) => { let n = 0; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of grid.get(key(x + i * 10, z + j * 10)) || []) if (Math.hypot(p.x - x, p.z - z) < 2.35) n++; return n; };
    const offs = new Map();
    for (const e of C.edges) if (e.drive) for (const rev of [0, 1]) {
      if (!(e.drive & (rev ? 2 : 1))) continue;
      const h = e.hw, opts = e.drive === 3 ? [h * 0.42, h * 0.3, h * 0.55, h * 0.15, 0] : e.cls === 'primary' ? [0, h * 0.62, -h * 0.62] : [0, h * 0.2, -h * 0.2, h * 0.42, -h * 0.42]; let best = [1e9, 0]; const ok = [];
      for (const o of opts) { let c = 0; for (let s = 2; s < e.len; s += 4) { const p = C.along(e, s), k = rev ? -1 : 1; c += hits(p.x - p.tz * k * o, p.z + p.tx * k * o); } if (!c && e.cls === 'primary') ok.push(o); if (c < best[0]) best = [c, o]; if (!c && e.cls !== 'primary') break; }
      offs.set(e.id * 2 + rev, ok.length ? ok : [best[1]]);
    }
    this.offs = offs; this.drive = C.edges.filter((e) => e.drive && WEIGHT[e.cls] && e.len > 14);
  }

  // ------------------------------------------------------------ Vehículos
  #traffic() {
    const mat = carMaterial(), lf = new THREE.MeshBasicMaterial({ color: 0xffffff }), lr = new THREE.MeshBasicMaterial({ color: 0xffffff }); this.lightMats = [lf, lr];
    this.kinds = KINDS.map((k) => {
      const n = Math.max(1, Math.round(this.q.cars * k.share)), L = buildLights(k.id), mk = (g, m, cast) => { const o = new THREE.InstancedMesh(g, m, n); o.frustumCulled = false; o.castShadow = cast; o.receiveShadow = cast; this.root.add(o); return o; };
      const s = { ...k, n, body: mk(k.id === 'bus' ? buildBus() : buildCar(k.id), mat, true), front: mk(L.front, lf, false), rear: mk(L.rear, lr, false) };
      for (let i = 0; i < n; i++) { s.body.setColorAt(i, new THREE.Color(k.id === 'taxi' || k.id === 'bus' ? 0xffffff : CAR_COLORS[(this.R() * CAR_COLORS.length) | 0])); s.rear.setColorAt(i, new THREE.Color(1, 0, 0)); this.cars.push({ kind: s, i, on: false, v: 0, wait: this.R() * 3 }); for (const o of [s.body, s.front, s.rear]) o.setMatrixAt(i, HIDE); }
      return s;
    });
  }

  /** Calles que el ciclista tiene por delante: [{ e, rev, from, s0 }], siguiendo siempre lo más recto. */
  #scanRoad(px, pz) {
    const C = this.city, P = state.player, n = C.nearestEdge(px, pz, (e) => e.drive && WEIGHT[e.cls]); this.road = []; if (!n || n.d > 14) return;
    let e = n.e, a = C.along(e, n.s), rev = a.tx * Math.cos(P.heading) - a.tz * Math.sin(P.heading) < 0, dist = -(rev ? e.len - n.s : n.s);
    for (let i = 0; i < 14 && dist < TRAFFIC.far; i++) {
      this.road.push({ e, rev, from: dist }); dist += e.len; const k = rev ? -1 : 1, q = C.along(e, rev ? 0 : e.len); let best = 0.35, nx = null;
      for (const l of C.adj[rev ? e.a : e.b]) { if (l.e === e || !l.e.drive || !WEIGHT[l.e.cls]) continue; const b = C.along(l.e, l.rev ? l.e.len : 0), m = l.rev ? -1 : 1, dot = (b.tx * q.tx + b.tz * q.tz) * m * k; if (dot > best) { best = dot; nx = l; } }
      if (!nx) break; e = nx.e; rev = !!nx.rev;
    }
  }
  #place2(c, e, rev, s, off, v) {
    const p = this.city.along(e, rev ? e.len - s : s), k = rev ? -1 : 1, hx = p.tx * k, hz = p.tz * k, x = p.x - hz * off, z = p.z + hx * off;
    Object.assign(c, { on: true, e, rev, s, off, v, x, z, h: Math.atan2(-hz, hx), next: null, stuck: 0, lane: this.R(), side: 0, behind: false, front: false }); c.next = this.#pick(c); return true;
  }
  /** En bici, los coches reciclados aparecen lejos y por delante, para que siempre haya a quién adelantar. */
  #spawnAhead(c, px, pz) {
    for (let t = 0; t < 8; t++) {
      const D = TRAFFIC.near + this.R() * (TRAFFIC.far - TRAFFIC.near), r = this.road.find((q) => D >= q.from && D < q.from + q.e.len); if (!r || (c.kind.id === 'bus' && WEIGHT[r.e.cls] < 5)) continue;
      const against = r.e.drive === 3 ? this.R() < TRAFFIC.against : !(r.e.drive & (r.rev ? 2 : 1)), rev = against ? !r.rev : r.rev, s = against ? r.e.len - (D - r.from) : D - r.from, p = this.city.along(r.e, rev ? r.e.len - s : s);
      if (Math.hypot(p.x - px, p.z - pz) < TRAFFIC.near * 0.8 || this.cars.some((o) => o.on && Math.hypot(o.x - p.x, o.z - p.z) < TRAFFIC.spacing)) continue;
      return this.#place2(c, r.e, rev, s, this.#off(r.e, rev), 3.5);
    }
    return false;
  }

  #spawn(c, px, pz, first) {
    const C = this.city; if (this.riding && this.road?.length && this.R() < 0.8 && this.#spawnAhead(c, px, pz)) return true;
    for (let tries = 0; tries < 26; tries++) {
      const e = this.drive[(this.R() * this.drive.length) | 0]; if (this.R() * 7 > WEIGHT[e.cls] || (c.kind.id === 'bus' && WEIGHT[e.cls] < 5)) continue;
      const s = this.R() * (e.len - 8) + 4, p = C.along(e, s), d = Math.hypot(p.x - px, p.z - pz); if (d > 240 || d < (first ? 22 : 95)) continue;
      const rev = e.drive === 3 ? this.R() < 0.5 : false; if (this.cars.some((o) => o.on && Math.hypot(o.x - p.x, o.z - p.z) < 13)) continue;
      return this.#place2(c, e, rev, rev ? e.len - s : s, this.#off(e, rev), 4);
    }
    return false;
  }
  #off(e, rev, lane = this.R()) { const o = this.offs.get(e.id * 2 + (rev ? 1 : 0)) || [0]; return o[(lane * o.length) | 0]; }
  #pick(c) {
    const C = this.city, n = c.rev ? c.e.a : c.e.b, q = C.along(c.e, c.rev ? 0 : c.e.len), k = c.rev ? -1 : 1, opts = [];
    for (const l of C.adj[n]) {
      if (l.e === c.e || !(l.e.drive & (l.rev ? 2 : 1))) continue; if (c.kind.id === 'bus' && !WEIGHT[l.e.cls]) continue;
      const a = C.along(l.e, l.rev ? l.e.len : 0), m = l.rev ? -1 : 1, dot = a.tx * m * q.tx * k + a.tz * m * q.tz * k; if (dot < -0.75) continue; opts.push([(0.25 + (dot + 1) ** 2) * (WEIGHT[l.e.cls] || 0.08), l]);
    }
    let r = this.R() * opts.reduce((s, o) => s + o[0], 0); for (const [w, l] of opts) if ((r -= w) <= 0) return l; return null;
  }
  /** Punto del recorrido a una distancia por delante, encadenando con la arista siguiente. */
  #ahead(c, d) {
    let s = c.s + d, e = c.e, rev = c.rev, off = c.off; if (s > e.len && c.next) { s -= e.len; e = c.next.e; rev = c.next.rev; off = this.#off(e, rev, c.lane); s = Math.min(s, e.len); }
    off += c.side || 0; const p = this.city.along(e, rev ? e.len - s : s), k = rev ? -1 : 1; return { x: p.x - p.tz * k * off, z: p.z + p.tx * k * off, tx: p.tx * k, tz: p.tz * k };
  }

  /** Hueco (m) que el coche puede apartarse hacia un lado sin tocar bordillo ni coches aparcados. */
  #room(c, sg, hx, hz) {
    const e = c.e, kerb = (sg > 0) !== !!c.rev ? e.kr : e.kl, free = (kerb ?? e.hw) - sg * c.off - c.kind.w - 0.1;
    for (const g of [TRAFFIC.giveWay, 0.45, 0.22]) { if (g > free) continue; const o = sg * (g + c.kind.w - 0.3) - (c.side || 0); let ok = true; for (const f of [-c.kind.half, 0, c.kind.half, c.kind.half + 4]) if (this.city.collide({ x: c.x + hx * f - hz * o, z: c.z + hz * f + hx * o }, 0.3)) { ok = false; break; } if (ok) return g; }
    return 0;
  }
  /** Relación con el ciclista: ceder paso al que viene por detrás y avisar cuando se cruzan o lo adelantan. */
  #rider(c, dt, P, hx, hz, same) {
    const dx = P.x - c.x, dz = P.z - c.z, f = dx * hx + dz * hz, l = -dx * hz + dz * hx, H = c.kind.half; let want = 0;
    if (Math.abs(f) < 32 && Math.abs(l) < 5) {
      if (f > (same ? -20 : -H) && f < (same ? H + 2 : 24) && P.speed > 1.5) { const sg = Math.abs(l) < 0.3 ? 1 : -Math.sign(l); c.roomT = (c.roomT || 0) - dt; if (c.roomT <= 0 || c.roomS !== sg) { c.roomT = 0.25; c.roomS = sg; c.room = this.#room(c, sg, hx, hz); } want = sg * c.room; }
      if (Math.abs(f) < H + 0.4) c.gap = Math.min(c.gap ?? 9, Math.abs(l) - c.kind.w - 0.34);
      const done = same ? c.behind && f > H + 0.4 : c.front && f < -H; if (done && P.speed > 1.5) bus.emit(EV.VEHICLE_PASSED, { x: c.x, z: c.z, kind: c.kind.id, gap: Math.max(0, c.gap ?? 3), side: Math.sign(l) * (same ? -1 : 1), oncoming: !same, rel: same ? P.speed - c.v : P.speed + c.v });
      if (same) { if (f < -H - 0.2) { c.behind = true; c.gap = 9; } else if (f > H + 0.4) c.behind = false; c.front = false; } else { if (f > H + 0.2) { c.front = true; c.gap = 9; } else if (f < -H) c.front = false; c.behind = false; }
    } else c.behind = c.front = false;
    c.side = damp(c.side || 0, want, want ? 2.4 : 0.9, dt); return { f, l };
  }

  #drive(dt, px, pz) {
    this.riding = state.player.mode === 'bike'; this.flow = damp(this.flow || 0, this.riding ? 1 : 0, 1.2, dt); this.roadT = (this.roadT || 0) - dt; if (this.riding && this.roadT <= 0) { this.roadT = 0.5; this.#scanRoad(px, pz); this.nAhead = this.cars.filter((c) => c.on && this.road.some((r) => r.e === c.e && r.rev === c.rev)).length; }
    const Fx = Math.cos(state.player.heading), Fz = -Math.sin(state.player.heading);
    const P = state.player, m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3(), col = new THREE.Color();
    for (const c of this.cars) {
      const S = c.kind; if (!c.on) { c.wait -= dt; if (c.wait <= 0) { if (!this.#spawn(c, px, pz, this.t < 2)) c.wait = 0.6; } if (!c.on) continue; }
      let target = SPEED[c.e.cls] || 6; if (S.id === 'bus') target *= 0.82;
      const a = this.#ahead(c, 5 + c.v * 0.9), hx = Math.cos(c.h), hz = -Math.sin(c.h), turn = 1 - Math.max(0, a.tx * hx + a.tz * hz), along = hx * Fx + hz * Fz, same = along > 0.4;
      if (this.flow > 0.02) { const cap = along > -0.4 ? (S.id === 'bus' ? TRAFFIC.bus : TRAFFIC.slowest + c.lane * (TRAFFIC.fastest - TRAFFIC.slowest)) : TRAFFIC.oncoming; target += (Math.min(target, cap) - target) * this.flow; }
      const rider = this.riding && Math.abs(along) > 0.4 ? this.#rider(c, dt, P, hx, hz, same) : null; if (!rider) c.side = damp(c.side || 0, 0, 0.9, dt); target = Math.min(target, 11 / (1 + turn * 7));
      let gap = 99, who = null; const see = 7 + c.v * 1.9;
      const check = (x, z, r, tag) => { const dx = x - c.x, dz = z - c.z, f = dx * hx + dz * hz, l = Math.abs(-dx * hz + dz * hx); if (f > 0 && f < see + S.half + r && l < S.w + r + 0.28 + f * 0.012) { const g = f - S.half - r; if (g < gap) { gap = g; who = tag; } } };
      for (const o of this.cars) if (o !== c && o.on && Math.abs(o.x - c.x) < 34 && Math.abs(o.z - c.z) < 34) { const u = o.kind.half - o.kind.w; for (const w of [-u, 0, u]) check(o.x + Math.cos(o.h) * w, o.z - Math.sin(o.h) * w, o.kind.w, 'car'); }
      // al ciclista que va al lado no se le frena encima: solo cuenta si está de verdad en la trayectoria
      if (!rider || Math.abs(rider.l) < S.w + (rider.f < S.half + 3 ? 0.3 : 0.55)) check(P.x, P.z, P.mode === 'bike' ? 0.5 : 0.42, 'player'); for (const r of this.riders || []) if (Math.abs(r.x - c.x) < 24 && Math.abs(r.z - c.z) < 24) check(r.x, r.z, 0.3, 'rider'); for (const h of this.peds) if (h.on && Math.abs(h.x - c.x) < 24 && Math.abs(h.z - c.z) < 24) check(h.x, h.z, 0.35, 'ped');
      const sg = this.sig.get(`${c.e.id}:${c.rev ? 0 : 1}`) || this.sig.get(`${c.e.id}:${c.rev ? 1 : 0}`), node = c.rev ? c.e.a : c.e.b;
      if (sg && this.#inbound(c, node)) { const l = this.#light(sg.phase, sg.off), rest = c.e.len - Math.min(c.e.len * 0.5, 7) - c.s - S.half; if (rest > -1.5 && (l === 2 || (l === 1 && rest > c.v * 0.8)) && rest < gap) { gap = Math.max(0, rest); who = 'light'; } }
      const safe = Math.sqrt(Math.max(0, 2 * 3.6 * (gap - (who === 'light' ? 0.3 : 1.5)))); target = Math.min(target, safe);
      const hard = who === 'player' && gap < 1.5 + c.v * 0.85 && c.v > 1.6, dv = target - c.v; c.v = Math.max(0, c.v + clamp(dv * 2.2, hard ? -9.5 : -5.5, 2.3) * dt); c.brake = dv < -0.4 || c.v < 0.2;
      if (who === 'player' && gap < 7 && (hard || c.v < 0.4) && !(same && P.speed > c.v + 0.5)) { c.honk = (c.honk || 0) - dt; if (c.honk <= 0 && this.hornT <= 0) { bus.emit(EV.HORN, { x: c.x, z: c.z, kind: S.id }); c.honk = hard ? 2.5 : 5 + this.R() * 4; this.hornT = 0.8; } } else c.honk = Math.max(0.15, (c.honk || 0) - dt * 0.2);
      c.stuck = c.v < 0.15 && who !== 'light' && who !== 'player' && who !== 'rider' ? c.stuck + dt : 0;
      c.s += c.v * dt;
      if (c.s >= c.e.len) { if (!c.next) { c.on = false; c.wait = 1; this.#hide(c); continue; } c.s -= c.e.len; c.e = c.next.e; c.rev = c.next.rev; c.off = this.#off(c.e, c.rev, c.lane); c.next = this.#pick(c); }
      // el morro persigue el carril y el eje trasero lo sigue: giros naturales sin atajar
      const t = this.#ahead(c, S.half * 0.7 + c.v * 0.32), fx = c.x + hx * S.half * 0.6, fz = c.z + hz * S.half * 0.6, want = Math.atan2(-(t.z - (c.z - hz * S.half * 0.4)), t.x - (c.x - hx * S.half * 0.4)), r = clamp(wrapAngle(want - c.h), -1, 1);
      void fx; void fz; c.h = wrapAngle(c.h + r * Math.min(1, dt * (0.5 + c.v * 0.55)));
      const w = this.#ahead(c, 0), pull = 1 - Math.exp(-(0.6 + c.v * 0.28) * dt); c.x += Math.cos(c.h) * c.v * dt; c.z -= Math.sin(c.h) * c.v * dt; c.x += (w.x - c.x) * pull; c.z += (w.z - c.z) * pull;
      const d = Math.hypot(c.x - px, c.z - pz); if (d > 285 || (this.riding && d > 75 && P.speed > 3 && ((c.x - px) * Fx + (c.z - pz) * Fz < -40 || (this.road.length && this.nAhead < TRAFFIC.ahead && !this.road.some((r) => r.e === c.e)))) || c.stuck > 14 && d > 45) { c.on = false; c.wait = this.R(); this.#hide(c); continue; }
      const y = this.city.dynamicHeight ? this.city.heightAt(c.x, c.z) : this.city.surfaceAt(c.x, c.z) === 0 ? 0 : 0.13; c.y = damp(c.y ?? y, y, 9, dt); c.pitch = damp(c.pitch || 0, clamp(-dv * 0.004, -0.012, 0.02), 5, dt);
      q.setFromEuler(new THREE.Euler(0, c.h, c.pitch * (dv < 0 ? -1 : 0.6), 'YXZ')); m.compose(v.set(c.x, c.y, c.z), q, one); for (const o of [S.body, S.front, S.rear]) o.setMatrixAt(c.i, m);
      S.rear.setColorAt(c.i, c.brake ? col.setRGB(5, 0.10, 0.06) : col.setRGB(0.35 + state.night * 1.5, 0.015, 0.01));
    }
    void up; const f = 0.9 + state.night * 5; this.lightMats[0].color.setRGB(f, f * 0.97, f * 0.9);
    for (const S of this.kinds) { for (const o of [S.body, S.front, S.rear]) o.instanceMatrix.needsUpdate = true; S.rear.instanceColor.needsUpdate = true; }
  }
  #inbound(c, node) { return this.sig.has(`${c.e.id}:${node === c.e.b ? 1 : 0}`); }
  #hide(c) { for (const o of [c.kind.body, c.kind.front, c.kind.rear]) o.setMatrixAt(c.i, HIDE); }

  /** Expulsa al jugador de las carrocerías. Devuelve la normal o null. */
  collide(p, r) {
    let hit = null;
    for (const c of this.cars) {
      if (!c.on || Math.abs(c.x - p.x) > 8 || Math.abs(c.z - p.z) > 8) continue;
      const hx = Math.cos(c.h), hz = -Math.sin(c.h), dx = p.x - c.x, dz = p.z - c.z, f = dx * hx + dz * hz, l = -dx * hz + dz * hx, a = c.kind.half + r, b = c.kind.w + r; if (Math.abs(f) >= a || Math.abs(l) >= b) continue;
      const lat = b - Math.abs(l) < a - Math.abs(f), nx = lat ? -hz * Math.sign(l || 1) : hx * Math.sign(f || 1), nz = lat ? hx * Math.sign(l || 1) : hz * Math.sign(f || 1), d = lat ? b - Math.abs(l) : a - Math.abs(f); p.x += nx * d; p.z += nz * d; hit = { nx, nz, vx: hx * c.v, vz: hz * c.v };
    }
    for (const h of this.peds) { const dx = p.x - h.x, dz = p.z - h.z, d = Math.hypot(dx, dz), m = r + 0.24; if (h.on && d < m && d > 1e-4) { p.x += (dx / d) * (m - d) * 0.6; p.z += (dz / d) * (m - d) * 0.6; h.dodge = { x: -dx / d, z: -dz / d, t: 0.7 }; } }
    return hit;
  }

  // ------------------------------------------------------------ Peatones
  #people() {
    const mat = humanMaterial(), low = this.q.pedestrians < 20 ? 0.034 : 0.027, bases = [{ coat: true }, { slim: true, bun: true }, { slim: true }, { coat: true, hood: true, pack: true }].map((o) => buildHumanBase(low, o));
    const W = { living_street: 8, pedestrian: 8, residential: 3, tertiary: 3, footway: 1.4, secondary: 1.4 }; this.walkable = this.city.edges.filter((e) => W[e.cls] && e.len > 6); this.walkW = W;
    for (let i = 0; i < this.q.pedestrians; i++) { const l = randomLook(900 + i * 7), h = new Human(dress(bases[i % 4], l), mat, { scale: 0.92 + this.R() * 0.12 }); h.root.visible = false; this.root.add(h.root); this.peds.push({ h, on: false, x: 0, z: 0, a: 0, v: 0, base: 1.0 + this.R() * 0.5, wait: this.R() * 0.5, t: this.R() * 50 }); }
  }
  #place(p, px, pz, first) {
    for (let k = 0; k < 30; k++) {
      const e = this.walkable[(this.R() * this.walkable.length) | 0]; if (this.R() * 8 > this.walkW[e.cls]) continue; const s = this.R() * e.len, q = this.city.along(e, s), d = Math.hypot(q.x - px, q.z - pz); if (d > 105 || d < (first ? 6 : 48)) continue;
      Object.assign(p, { on: true, e, rev: this.R() < 0.5, s, side: this.R() < 0.5 ? 1 : -1, j: this.R(), idle: 0, dodge: null }); const g = this.#walkPoint(p, 0); p.x = g.x; p.z = g.z; if (this.city.collide(p, 0.25) && this.city.surfaceAt(p.x, p.z) === 255) { p.on = false; continue; } p.a = Math.atan2(-g.tz, g.tx); return;
    }
  }
  #walkPoint(p, ahead) {
    const s = clamp(p.s + (p.rev ? -ahead : ahead), 0, p.e.len), q = this.city.along(p.e, s), k = p.rev ? -1 : 1, open = ['living_street', 'pedestrian', 'footway'].includes(p.e.cls), o = p.side * (open ? 0.3 + p.j * Math.max(0.3, p.e.hw - 0.9) : (p.side > 0 ? p.e.kr : p.e.kl) + 0.75 + p.j * 0.7); return { x: q.x - q.tz * o, z: q.z + q.tx * o, tx: q.tx * k, tz: q.tz * k };
  }
  #walkers(dt, px, pz) {
    for (const p of this.peds) {
      if (!p.on) { p.wait -= dt; if (p.wait <= 0) { this.#place(p, px, pz, this.t < 2); p.wait = 0.5; } p.h.root.visible = p.on; if (!p.on) continue; }
      p.t += dt; let want = p.base;
      if (p.idle > 0) { p.idle -= dt; want = 0; } else if (this.R() < dt * 0.012) p.idle = 2 + this.R() * 6;
      p.s += (p.rev ? -1 : 1) * Math.max(0.2, p.v) * dt * (want ? 1 : 0);
      if (p.s <= 0 || p.s >= p.e.len) {
        const n = p.s <= 0 ? p.e.a : p.e.b, o = this.city.adj[n].filter((l) => l.e !== p.e && this.walkW[l.e.cls]); if (!o.length) { p.rev = !p.rev; p.s = clamp(p.s, 0.01, p.e.len - 0.01); }
        else { let r = this.R() * o.reduce((s, l) => s + this.walkW[l.e.cls], 0), l = o[0]; for (const q of o) if ((r -= this.walkW[q.e.cls]) <= 0) { l = q; break; } p.e = l.e; p.rev = l.rev; p.s = l.rev ? l.e.len : 0; const q = this.city.along(p.e, p.s); p.side = -(p.x - q.x) * q.tz + (p.z - q.z) * q.tx >= 0 ? 1 : -1; }
      }
      const g = this.#walkPoint(p, 1.6); let dx = g.x - p.x, dz = g.z - p.z; const lag = Math.hypot(dx, dz); if (lag > 14) { p.on = false; continue; } if (want) want *= clamp(lag / 1.6, 0.6, 1.5);
      if (p.dodge) { p.dodge.t -= dt; dx = p.dodge.x * 2.5 + dx * 0.2; dz = p.dodge.z * 2.5 + dz * 0.2; want = 2.6; if (p.dodge.t <= 0) p.dodge = null; }
      // nadie se tira a la calzada delante de un coche
      for (const c of this.cars) if (c.on && c.v > 1.2) { const rx = p.x - c.x, rz = p.z - c.z, f = rx * Math.cos(c.h) - rz * Math.sin(c.h), l = Math.abs(rx * Math.sin(c.h) + rz * Math.cos(c.h)); if (f > 0 && f < 6 + c.v * 1.8 && l < 3.6 && l > c.kind.w + 0.35) { want = 0; break; } }
      p.v = damp(p.v, want, 5, dt); const a = Math.atan2(-dz, dx); if (want || p.dodge) p.a = wrapAngle(p.a + wrapAngle(a - p.a) * (1 - Math.exp(-5 * dt)));
      p.x += Math.cos(p.a) * p.v * dt; p.z -= Math.sin(p.a) * p.v * dt; this.city.collide(p, 0.26);
      const d = Math.hypot(p.x - px, p.z - pz); if (d > 125) { p.on = false; continue; }
      p.y = damp(p.y ?? 0, this.city.heightAt(p.x, p.z), 14, dt); p.h.root.position.set(p.x, p.y, p.z); p.h.root.rotation.y = p.a; p.h.root.visible = true; p.h.mesh.castShadow = d < 45; if (d < 70 || (this.frame + this.peds.indexOf(p)) % 3 === 0) p.h.walk(d < 70 ? dt : dt * 3, p.v, p.t);
    }
  }
  #bell(x, z) { for (const p of this.peds) { const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz); if (p.on && d < 15) { const h = state.player.heading, fx = Math.cos(h), fz = -Math.sin(h), s = Math.sign(-dx * fz + dz * fx) || 1; p.idle = 0; p.dodge = { x: -fz * s, z: fx * s, t: 0.9 + (15 - d) * 0.04 }; } } }

  update(dt, x, z) { this.t += dt; this.frame = (this.frame || 0) + 1; this.hornT -= dt; this.#updateSignals(); this.#drive(dt, x, z); this.#walkers(dt, x, z); this.poleSet.update(x, z); }
}
