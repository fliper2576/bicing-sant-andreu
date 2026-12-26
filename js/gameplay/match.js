// [Dev A] Partida rápida: puntos por infracciones, policía, rivales y clasificación.
// Todos los participantes (tú, bots y, más adelante, amigos en línea) son un `rider` con los mismos campos y las mismas reglas.
import { MATCH, clamp, rng, store, STORAGE } from '../core/config.js';
import { bus, state, EV } from '../core/eventBus.js';
import { Rival } from './rivals.js';

const BOTS = [{ name: 'Nil', color: '#5bc8ff' }, { name: 'Laia', color: '#ffd24d' }, { name: 'Pau', color: '#8dff8a' }, { name: 'Aina', color: '#d79bff' }];
const AIMS = [1.35, 1.15, 0.95, 0.75]; // a cuántos puntos aspira cada bot respecto a ti; se reparten al azar en cada partida
const LEVELS = [18, 60, 110]; // calor que hace falta para cada nivel de búsqueda

export class Match {
  /** net (red Bicing) lo inyecta main.js: lend, matchMode, botDock, stations. */
  constructor(scene, city, life, me, net) {
    Object.assign(this, { scene, city, life, me, net }); this.R = rng(Date.now() & 0xffff); this.riders = []; this.cops = []; this.pool = [];
    this.M = state.match = { on: false, phase: 'off', t: 0, frozen: false, riders: [], cops: [], me: null, best: Number(store.getItem(STORAGE.best)) || 0, level: clamp(Number(store.getItem(STORAGE.level) ?? MATCH.level), 0, 1) };
    bus.on(EV.MATCH_START, () => this.start()); bus.on(EV.MATCH_LEAVE, () => this.leave());
    bus.on(EV.VEHICLE_PASSED, ({ gap, oncoming }) => { const r = this.M.me; if (r && this.M.phase === 'play') this.#pass(r, gap, oncoming); });
    bus.on(EV.BUMP, ({ strength, kerb }) => { const r = this.M.me; if (this.M.phase === 'play' && r && !kerb && strength > 0.35 && r.mult > 1) { r.mult = 1; bus.emit(EV.INFRACTION, { kind: 'crash', label: 'Golpe: multiplicador perdido', points: 0, mult: 1 }); } });
    bus.on(EV.BIKE_DOCKED, ({ stationId }) => { if (this.M.phase === 'play') this.#bank(this.M.me, this.net.get(stationId)); });
  }

  // ------------------------------------------------------------ Inicio y final
  #rider(o) { return { id: '', name: '', color: '#fff', bot: null, me: false, x: 0, z: 0, h: 0, v: 0, riding: true, carry: 0, banked: 0, mult: 1, chainT: 0, heat: 0, level: 0, grab: 0, freeze: 0, trail: [], dist: 0, stats: { reds: 0, passes: 0, wrong: 0, close: 0, banks: 0, busts: 0, best: 0 }, ...o }; }
  /** Tramo de salida: la calle con tráfico y sin obstáculos en la calzada que quede más cerca de ti. */
  #startLine() {
    const C = this.city, P = this.me.pos, far = (e) => { const p = C.along(e, e.len / 2); return Math.hypot(p.x - P.x, p.z - P.z); };
    const L = C.edges.filter((e) => e.drive && ['secondary', 'tertiary'].includes(e.cls) && e.len > 70 && e.hw > 2.6).map((e) => [far(e), e]).sort((a, b) => a[0] - b[0]);
    for (const [, e] of L.slice(0, 80)) { const rev = e.drive === 2, s = 14, at = (d) => { const p = C.along(e, rev ? e.len - s - d : s + d), m = rev ? -1 : 1; return { x: p.x, z: p.z, tx: p.tx * m, tz: p.tz * m }; }; let ok = true; for (const d of [0, 5, 10, 20]) for (const o of [-1.1, 0, 1.1]) { const q = at(d); if (C.collide({ x: q.x - q.tz * o, z: q.z + q.tx * o }, 0.4)) ok = false; } if (ok) return at; }
    const p = { ...P }; return (d) => ({ x: p.x + d, z: p.z, tx: 1, tz: 0 });
  }
  start() {
    const M = this.M, at = this.#startLine(); this.#clearCops(); bus.emit(EV.GPS_ROUTE_SET, null); const aims = [...AIMS].sort(() => this.R() - 0.5);
    this.riders = [this.#rider({ id: 'me', name: 'Tú', color: '#ff7a9c', me: true }), ...BOTS.map((b, i) => { this.bodies ||= []; const body = this.bodies[i] ||= new Rival(this.scene, this.city, { name: b.name, color: b.color, seed: i + 2 }); return this.#rider({ id: `bot${i}`, name: b.name, color: b.color, body, bot: { aim: aims[i], skill: M.level, nerve: 400, pace: 6.4, lane: 0.7, path: null, wait: 0 } }); })];
    this.riders.forEach((r, i) => { const q = at(i ? 1.2 + ((i - 1) >> 1) * 3 : 0), o = i ? (i % 2 ? 1.15 : -1.15) : 0, x = q.x - q.tz * o, z = q.z + q.tx * o, h = Math.atan2(-q.tz, q.tx); if (r.me) { this.me.place(x, z, h); this.net.lend({ x, z }, h); } else r.body.put(x, z, h); Object.assign(r, { x, z, h }); });
    const c = at(6); this.life.clear(c.x, c.z, 34); this.life.riders = this.riders.filter((r) => r.bot); this.net.matchMode(true);
    Object.assign(M, { on: true, phase: 'count', t: MATCH.seconds, count: 3.4, frozen: true, riders: this.riders, cops: this.cops, me: this.riders[0], ranking: null, siren: 0 }); bus.emit(EV.MATCH_STARTED, { riders: this.riders });
  }
  #finish() {
    const M = this.M, me = M.me; this.#clearCops(); const ranking = this.#ranking(); M.phase = 'end'; M.frozen = true; M.siren = 0; M.lost = me.carry; M.record = me.banked > M.best; const place = ranking.indexOf(me); M.level = clamp(M.level + (place === 0 ? 0.16 : place === 1 ? -0.04 : -0.1), 0, 1); store.setItem(STORAGE.level, M.level.toFixed(2)); if (M.record) { M.best = me.banked; store.setItem(STORAGE.best, String(me.banked)); }
    bus.emit(EV.GPS_ROUTE_SET, null); bus.emit(EV.MATCH_ENDED, { ranking, me, record: M.record, best: M.best });
  }
  leave() { const M = this.M; if (!M.on) return; this.#clearCops(); for (const r of this.riders) r.body?.show(false); this.life.riders = []; Object.assign(M, { on: false, phase: 'off', frozen: false, riders: [], me: null, siren: 0 }); this.riders = []; this.net.matchMode(false); bus.emit(EV.GPS_ROUTE_SET, null); }
  #ranking() { return [...this.riders].sort((a, b) => b.banked - a.banked || b.carry - a.carry); }

  // ------------------------------------------------------------ Puntos
  #award(r, kind, label, pts, heat, stream = false) {
    if (!r.riding || r.freeze > 0) return; const got = Math.round(pts * r.mult); r.carry += got; r.heat = Math.min(140, r.heat + heat); r.chainT = Math.max(r.chainT, stream ? 3 : MATCH.chain); if (!stream) r.mult = Math.min(MATCH.maxMult, r.mult + 0.5); r.stats.best = Math.max(r.stats.best, r.mult);
    r.trail.at(-1) && (r.trail.at(-1).risk = !stream); if (r.me) bus.emit(EV.INFRACTION, { kind, label, points: got, mult: r.mult, stream });
  }
  #pass(r, gap, oncoming) {
    if (oncoming) { if (gap < 0.9) { r.stats.close++; this.#award(r, 'oncoming', 'De cara y rozando', 50, 9); } return; }
    r.stats.passes++; if (gap < 0.55) { r.stats.close++; this.#award(r, 'close', 'Por los pelos', 60, 9); } else this.#award(r, 'pass', 'Adelantado', 20, 3);
  }
  /** Semáforos, sentido contrario y acera: la misma comprobación para todos. */
  #rules(r, dt) {
    r.ruleT = (r.ruleT || 0) - dt; if (r.ruleT > 0 || r.v < 2) return; r.ruleT = 0.1; const C = this.city, n = C.nearestEdge(r.x, r.z, (e) => e.drive); if (!n || n.d > n.e.hw + 7) { r.lineE = null; return; }
    const a = C.along(n.e, n.s), dot = a.tx * Math.cos(r.h) - a.tz * Math.sin(r.h), rev = dot < 0, s = rev ? n.e.len - n.s : n.s, rest = n.e.len - Math.min(n.e.len * 0.5, 7) - s, key = n.e.id * 2 + (rev ? 1 : 0);
    if (r.lineE === key && r.rest > 0 && rest <= 0 && Math.abs(dot) > 0.6 && this.life.lightFor(n.e, rev) === 2 && !(r.redT > this.time)) { r.redT = this.time + 4; r.stats.reds++; this.#award(r, 'red', 'Semáforo en rojo', 150, 18); } if (r.lineE !== key) { r.redden = this.R() < 0.75; } if (r.redden && rest > 12 && rest < 42 && Math.abs(dot) > 0.6) { r.redden = false; if (this.life.lightFor(n.e, rev) === 0) this.life.redden(n.e, rev); } r.lineE = key; r.rest = rest;
    const surf = C.surfaceAt(r.x, r.z), onRoad = surf === 0 && n.d < n.e.hw + 0.5, lat = ((r.x - n.x) * -a.tz + (r.z - n.z) * a.tx) * (rev ? -1 : 1), oneWay = n.e.drive !== 3;
    const wrong = onRoad && Math.abs(dot) > 0.7 && (oneWay ? !(n.e.drive & (rev ? 2 : 1)) : lat < -0.8 && n.e.hw > 2.4), walk = !onRoad && (surf === 1) && n.d > n.e.hw;
    r.wrongT = wrong ? (r.wrongT || 0) + 0.1 : 0; r.walkT = walk ? (r.walkT || 0) + 0.1 : 0;
    if (r.wrongT > 1 && Math.round(r.wrongT * 10) % 5 === 0) { r.stats.wrong += 0.5; this.#award(r, 'wrong', 'Dirección contraria', 7, 1.6, true); }
    if (r.walkT > 1 && Math.round(r.walkT * 10) % 5 === 0) this.#award(r, 'walk', 'Por la acera', 3, 1.2, true);
  }
  #bank(r, s) {
    const got = r.carry; r.banked += got; r.carry = 0; r.mult = 1; r.heat = r.level = r.grab = 0; r.riding = !r.me; r.trail.length = 0; if (got) r.stats.banks++; for (const c of this.cops) if (c.target === r) c.leaving = 1.6;
    if (r.me) bus.emit(EV.GPS_ROUTE_SET, null); bus.emit(EV.POINTS_BANKED, { rider: r, points: got, station: s?.name || '' });
  }
  #bust(r) {
    const lost = r.carry; r.carry = 0; r.mult = 1; r.heat = r.level = r.grab = 0; r.freeze = MATCH.bustPause; r.stats.busts++; r.trail.length = 0; for (const c of this.cops) if (c.target === r) c.leaving = MATCH.bustPause;
    bus.emit(EV.BUSTED, { rider: r, lost });
  }

  // ------------------------------------------------------------ Policía
  #clearCops() { for (const c of this.cops) { c.body.show(false); this.pool.push(c.body); } this.cops.length = 0; }
  #police(dt) {
    const me = this.M.me, limit = state.touch ? 3 : 4; let siren = 0, close = 1e9, grabbed = false;
    for (const r of this.riders) {
      r.level = r.heat >= LEVELS[2] ? 3 : r.heat >= LEVELS[1] ? 2 : r.heat >= LEVELS[0] ? 1 : 0; const mine = this.cops.filter((c) => c.target === r && !c.leaving).length, want = r.me ? r.level : Math.min(1, r.level) * (Math.hypot(r.x - me.x, r.z - me.z) < 160 ? 1 : 0); r.spawnT = (r.spawnT ?? 1.5) - dt; if (mine >= want || r.spawnT > 0 || !r.riding || r.freeze > 0 || this.cops.length >= limit - (r.me ? 0 : 1)) continue;
      const T = r.trail; if (T.length < 2 || T.at(-1).s - T[0].s < 45) continue; r.spawnT = 5; const back = Math.max(T[0].s + 1, T.at(-1).s - MATCH.copGap - mine * 12), k = Math.max(1, T.findIndex((p) => p.s >= back)), p = T[k], q = T[k - 1];
      const body = this.pool.pop() || new Rival(this.scene, this.city, { kind: 'police', seed: 3 + this.cops.length }); body.put(p.x, p.z, Math.atan2(-(p.z - q.z), p.x - q.x)); body.s = p.s; body.v = 6; body.siren = true; this.cops.push({ body, target: r, leaving: 0, slow: 0, seen: p.s, swap: this.time + 5 }); if (r.me && !mine) bus.emit(EV.POLICE, { level: r.level });
    }
    for (let i = this.cops.length - 1; i >= 0; i--) {
      const c = this.cops[i], B = c.body, r = c.target, d = Math.hypot(B.x - r.x, B.z - r.z);
      if (c.leaving) { c.leaving -= dt; B.siren = false; B.stop(dt); if (c.leaving <= 0) { B.show(false); this.pool.push(B); this.cops.splice(i, 1); } continue; }
      const T = r.trail; if (!T.length) { c.leaving = 1; continue; } if (B.s < T[0].s) B.s = T[0].s;
      // en los sitios donde el ciclista se la ha jugado, la policía tiene que frenar
      for (const p of T) if (p.risk && p.s > c.seen && p.s <= B.s + 1) { c.slow = Math.max(c.slow, 1.5); } c.seen = Math.max(c.seen, B.s); c.slow -= dt;
      const gap = T.at(-1).s - B.s, speed = c.slow > 0 ? 4.6 : (MATCH.copSpeed + r.level * 0.22) * (r.bot ? 1 - 0.16 * r.bot.skill : 1) + clamp((gap - 90) * 0.05, 0, 3); // un bot bueno se escapa mejor
      B.follow(dt, d < 9 && T.length > 1 ? [{ x: B.x, z: B.z, s: B.s }, { x: r.x + Math.cos(r.h) * r.v * 0.3, z: r.z - Math.sin(r.h) * r.v * 0.3, s: B.s + Math.max(d, 0.5) }] : T, d < 2 ? Math.min(speed, r.v + 0.4) : speed, this.life.cars, 0);
      if (d < 9) B.s = Math.min(Math.max(B.s, T.at(-1).s - d), T.at(-1).s);
      const other = this.riders.find((o) => o !== r && o.riding && o.freeze <= 0 && o.carry > 0 && o.trail.length > 4 && Math.hypot(B.x - o.x, B.z - o.z) < Math.min(8, d - 1.5) && !(c.swap > this.time) && !(this.handT > this.time));
      if (other) { c.target = other; c.swap = this.time + 9; this.handT = this.time + 4; other.heat = Math.max(other.heat, LEVELS[0]); B.s = other.trail.reduce((m, p) => (Math.hypot(p.x - B.x, p.z - B.z) < m[0] ? [Math.hypot(p.x - B.x, p.z - B.z), p.s] : m), [1e9, 0])[1]; c.seen = B.s; if (r.me || other.me) bus.emit(EV.POLICE, { level: other.level || 1, from: r, to: other }); continue; }
      if (d < MATCH.reach && r.freeze <= 0) { r.touchT = this.time; r.grab += dt / MATCH.grab; }
      if (r.me) { close = Math.min(close, d); grabbed ||= d < MATCH.reach; } siren = Math.max(siren, clamp(1 - Math.hypot(B.x - me.x, B.z - me.z) / 110, 0, 1));
    }
    for (const r of this.riders) { if (r.touchT !== this.time) r.grab = Math.max(0, r.grab - dt * 0.7); if (r.grab >= 1) this.#bust(r); const near = this.cops.some((c) => c.target === r && !c.leaving && Math.hypot(c.body.x - r.x, c.body.z - r.z) < 60); if (!near) r.heat = Math.max(0, r.heat - 0.8 * dt); }
    this.M.siren = siren; this.M.copDistance = close < 1e9 ? close : null;
  }

  // ------------------------------------------------------------ Bots
  /** Cada bot aspira a unos puntos según los tuyos: si va por detrás corre y arriesga más; si va muy por delante, afloja. */
  #adapt(r) {
    const b = r.bot, me = this.M.me, have = (q) => q.banked + q.carry * 0.7, goal = Math.max(have(me), (MATCH.seconds - this.M.t) * (1.5 + 3 * this.M.level)) * b.aim * (0.7 + 0.6 * this.M.level) + 80;
    b.skill = clamp(0.25 + this.M.level * 0.45 + (goal - have(r)) / 900, 0.05, 1); b.pace = 5.7 + 1.2 * b.skill; b.nerve = 260 + 620 * b.skill * (0.7 + 0.6 * this.R()) + clamp((goal - have(r)) * 0.3, 0, 800);
    if ((b.laneT = (b.laneT || 0) - 2) <= 0) { b.laneT = 4 + this.R() * 6; b.lane = this.R() < b.skill * 0.9 ? -1.35 : 0.7; }
  }
  #hunted(r) { return this.cops.some((c) => c.target === r && !c.leaving && Math.hypot(c.body.x - r.x, c.body.z - r.z) < 45); }
  #plan(r) {
    const b = r.bot, C = this.city, left = this.M.t; let to = null; b.station = null;
    if (r.carry > b.nerve || (r.carry > 40 && left < 45) || (r.carry > 200 && this.#hunted(r))) { const s = this.net.stations.filter((q) => q.free > 0 && q.out).sort((p, q) => Math.hypot(p.x - r.x, p.z - r.z) - Math.hypot(q.x - r.x, q.z - r.z))[0]; if (s) { b.station = s; to = { x: s.x - s.out.x * 1.8, z: s.z - s.out.z * 1.8 }; } }
    if (!to && this.R() < 0.3 + b.skill * 0.6) { // los que van en serio buscan cruces con semáforo
      this.lit ||= this.city.edges.filter((e) => e.drive).flatMap((e) => [false, true].filter((v) => (e.drive & (v ? 2 : 1)) && this.life.lightFor(e, v) !== null).map((v) => C.nodes[v ? e.a : e.b]));
      const P = this.M.me; for (let k = 0; k < 14 && !to; k++) { const n = this.lit[(this.R() * this.lit.length) | 0], m = Math.hypot(n.x - r.x, n.z - r.z); if (m > 80 && m < 380 && Math.hypot(n.x - P.x, n.z - P.z) < 330) to = n; }
    }
    if (!to) { const P = this.M.me; for (let k = 0; k < 12 && !to; k++) { const n = C.nodes[(this.R() * C.nodes.length) | 0], d = Math.hypot(n.x - P.x, n.z - P.z), m = Math.hypot(n.x - r.x, n.z - r.z); if (d < 260 && m > 90 && m < 420) to = n; } to ||= C.nodes[(this.R() * C.nodes.length) | 0]; }
    const q = C.route({ x: r.x, z: r.z }, to); let s = 0; b.path = q ? q.points.map((p, i, a) => { if (i) s += Math.hypot(p.x - a[i - 1].x, p.z - a[i - 1].z); return { x: p.x, z: p.z, s }; }) : null; r.body.s = 0; r.body.i = 1; b.wait = q ? 0 : 1;
  }
  #bot(r, dt) {
    const b = r.bot, B = r.body; if (b.wait > 0) { b.wait -= dt; B.stop(dt); return; }
    // si se le pone interesante guardar, cambia de planes
    b.think = (b.think ?? 2) - dt; if (b.think <= 0) { b.think = 2; this.#adapt(r); if (!b.station && b.path && (r.carry > b.nerve || (r.carry > 200 && this.#hunted(r)) || (this.M.t < 45 && r.carry > 40))) b.path = null; if (b.station && !b.station.free) b.path = null; }
    if (!b.path) { if (this.planned) return; this.planned = true; this.#plan(r); return; } // como mucho una ruta por cuadro
    const rest = B.follow(dt, b.path, b.station && b.path.at(-1).s - B.s < 9 ? 3 : b.pace, this.life.cars, b.lane);
    if (rest < (b.station ? 2.2 : 6)) { const s = b.station; b.path = null; b.station = null; if (s && this.net.botDock(s)) { this.#bank(r, s); b.wait = 3.5 - 1.5 * b.skill; } }
    // adelantamientos del bot
    const hx = Math.cos(B.h), hz = -Math.sin(B.h); b.seen ||= new Map(); for (const c of this.life.cars) { if (!c.on || Math.abs(c.x - B.x) > 14 || Math.abs(c.z - B.z) > 14) continue; const f = (c.x - B.x) * hx + (c.z - B.z) * hz, l = Math.abs(-(c.x - B.x) * hz + (c.z - B.z) * hx), was = b.seen.get(c); b.seen.set(c, f); if (was > 0 && f <= 0 && l < 3.4 && !((c.passT ||= {})[r.id] > this.time)) { c.passT[r.id] = this.time + 6; this.#pass(r, l - c.kind.w - 0.34, Math.cos(c.h - B.h) < 0); } }
  }

  /** Sin ruta elegida, el GPS lleva solo a la estación con huecos más a mano. */
  #guide(dt) {
    const r = this.M.me; this.guideT = (this.guideT || 0) - dt; if (this.guideT > 0) return; this.guideT = 1; const cur = state.route && this.net.get(state.route.target.stationId);
    if (!r.riding || (cur && cur.free > 0) || r.carry < 1) return; const hx = Math.cos(r.h), hz = -Math.sin(r.h); let best = null, bd = 1e9;
    for (const s of this.net.stations) { if (!s.free || !s.out) continue; const dx = s.x - r.x, dz = s.z - r.z, d = Math.hypot(dx, dz), k = d * (dx * hx + dz * hz < 0 ? 1.6 : 1); if (d > 35 && k < bd) { bd = k; best = s; } }
    if (best) { if (cur) bus.emit(EV.TOAST, { text: `${cur.name} se ha llenado`, kind: 'warn', ms: 2200 }); bus.emit(EV.GPS_ROUTE_SET, { stationId: best.id, label: best.name, x: best.x - best.out.x * 1.6, z: best.z - best.out.z * 1.6, quiet: true }); }
  }

  update(dt, camera) {
    const M = this.M; if (!M.on) return; this.time = (this.time || 0) + dt; this.planned = false;
    if (M.phase === 'count') { M.count -= dt; if (M.count <= 0) { M.phase = 'play'; M.frozen = false; } }
    if (M.phase === 'play') {
      M.t -= dt; const P = state.player, me = M.me; Object.assign(me, { x: P.x, z: P.z, h: P.heading, v: P.speed, riding: !!state.bike });
      for (const r of this.riders) {
        if (r.freeze > 0) r.freeze -= dt; if (r.bot) { if (r.freeze > 0) r.body.stop(dt); else this.#bot(r, dt); Object.assign(r, { x: r.body.x, z: r.body.z, h: r.body.h, v: r.body.v }); }
        if (r.chainT > 0 && (r.chainT -= dt) <= 0) r.mult = 1;
        if (r.riding && r.freeze <= 0) { const T = r.trail, l = T.at(-1), d = l ? Math.hypot(l.x - r.x, l.z - r.z) : 9; if (d > 25) T.length = 0; if (d > 1.8) { T.push({ x: r.x, z: r.z, s: T.length ? l.s + d : 0 }); if (T.length > 90) T.shift(); } this.#rules(r, dt); }
      }
      M.frozen = me.freeze > 0; this.#police(dt); this.#guide(dt); M.rank = this.#ranking().indexOf(me) + 1; if (M.t <= 0) { M.t = 0; this.#finish(); }
    }
    for (const r of this.riders) r.body?.draw(dt, camera); for (const c of this.cops) c.body.draw(dt, camera);
  }
}
