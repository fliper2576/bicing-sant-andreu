// [Dev B] Red Bicing: estaciones reales, BicingLiveSync (CityBikes), ocupación realista, flujo vivo, alquiler y anclajes 3D.
import * as THREE from 'three';
import { API, BICING_AREA, MATCH, CO2_KG_PER_KM, FLEET, STORAGE, TARIFF, clamp, fetchTimeout, rng, wgs84ToWorld, worldToWgs84, store } from '../core/config.js';
import { bus, state, EV } from '../core/eventBus.js';
import { box, merge, tube } from '../world/geometry.js';
import { bikeInstanceGeometry, bikeMaterial } from '../gameplay/bikeModel.js';

const GAP = 0.72, REACH = 7, HIDE = new THREE.Matrix4().makeTranslation(0, -500, 0);
/** Tendencia de demanda por estación oficial: >0 tiende a llenarse, <0 a vaciarse. El resto usa ruido estable. */
const DEMAND = { 273: -0.78, 274: 0.80, 255: -0.55, 252: 0.62, 254: 0.35, 285: 0.05, 256: 0.10, 257: -0.05, 260: 0.0, 263: -0.35, 267: 0.25, 258: -0.2, 344: 0.4 };

export const availability = (s) => { const free = s.capacity - s.bikes; return s.bikes === 0 || free === 0 ? 'critical' : s.bikes <= 4 || free <= 3 ? 'low' : 'good'; };

function dockGeometry() { // poste de anclaje; la bici entra desde -X
  const G = 0x43474c;
  return merge([box(0.44, 0.05, 0.62, 0.02, 0.025, 0, 0x2c2f33), box(0.13, 0.74, 0.17, 0.12, 0.40, 0, G), box(0.17, 0.10, 0.21, 0.11, 0.80, 0, 0xd0121b), box(0.10, 0.07, 0.06, 0.0, 0.70, 0, 0x1a1b1e), box(0.02, 0.05, 0.05, 0.02, 0.82, 0, 0x3bff7a)]);
}
function totemTexture(name) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 768; const g = c.getContext('2d');
  g.fillStyle = '#d0121b'; g.fillRect(0, 0, 256, 768); g.fillStyle = '#fff'; g.font = '900 58px Arial'; g.textAlign = 'center'; g.fillText('bicing', 128, 84);
  g.strokeStyle = '#fff'; g.lineWidth = 9; for (const x of [80, 176]) { g.beginPath(); g.arc(x, 178, 34, 0, 7); g.stroke(); } g.beginPath(); g.moveTo(80, 178); g.lineTo(112, 128); g.lineTo(158, 128); g.lineTo(130, 178); g.lineTo(80, 178); g.moveTo(176, 178); g.lineTo(154, 112); g.lineTo(178, 106); g.stroke();
  g.fillStyle = '#0d1420'; g.fillRect(26, 250, 204, 250); g.fillStyle = '#58ffb0'; g.font = '700 28px Arial'; g.fillText('Movi · NFC', 128, 296); g.strokeStyle = '#58ffb0'; g.lineWidth = 8; for (let i = 1; i < 4; i++) { g.beginPath(); g.arc(98, 390, 22 * i, -0.8, 0.8); g.stroke(); }
  g.fillStyle = '#fff'; g.font = '700 25px Arial'; const words = name.split(' '); let line = '', y = 560; for (const w of words) { if (g.measureText(`${line} ${w}`).width > 226) { g.fillText(line, 128, y); y += 34; line = w; } else line = line ? `${line} ${w}` : w; } g.fillText(line, 128, y);
  g.font = '18px Arial'; g.fillText('08030 Barcelona', 128, 728); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

/** Sincroniza con la red real de Barcelona. */
export class BicingLiveSync {
  async fetch(ms = 9000) {
    const r = await fetchTimeout(API.citybikes, ms), j = await r.json(), all = j.network?.stations || [], A = BICING_AREA;
    if (!all.length) throw new Error('respuesta vacía');
    const read = (s) => { const e = s.extra?.ebikes ?? 0, total = s.free_bikes ?? 0; return { name: s.name, lat: s.latitude, lon: s.longitude, bikes: total, electric: clamp(e, 0, total), free: s.empty_slots ?? 0, uid: s.extra?.uid, online: s.extra?.online !== false }; };
    const city = all.reduce((o, s) => { const v = read(s); o.bikes += v.bikes; o.electric += v.electric; return o; }, { stations: all.length, bikes: 0, electric: 0 });
    // margen de 400 m sobre el área pedida: tres estaciones oficiales de la lista quedan al norte de 41.4425
    return { city, at: new Date(), stations: all.map(read).filter((s) => s.lat > A.latMin && s.lat < A.latMax + 0.004 && s.lon > A.lonMin && s.lon < A.lonMax + 0.0008) };
  }
}

export class BicingNetwork {
  constructor(scene, city) {
    this.scene = scene; this.city = city; this.root = new THREE.Group(); this.root.name = 'bicing'; scene.add(this.root);
    this.sync = new BicingLiveSync(); this.stations = []; this.R = rng(Math.floor(Date.now() / 6e4)); this.nextFlow = 42; this.nextPoll = 60; this.bikeSeq = 1000; this.busy = false;
    state.balance = Number(store.getItem(STORAGE.balance)) || TARIFF.startBalance; this.cityStats = { stations: FLEET.stations, bikes: FLEET.bikes, electric: Math.round(FLEET.bikes * FLEET.electricRatio) };
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.45 });
    for (const s of city.stationsOSM) this.stations.push(this.#station({ id: s.ref, name: s.name, main: s.main, lat: s.lat, lon: s.lon, x: s.x, z: s.z, a: s.a, side: s.side, capacity: s.cap }));
    this.#simulate(new Date().getHours() + new Date().getMinutes() / 60);
    bus.on(EV.BIKE_UNLOCK_REQUEST, (d) => this.unlock(d)); bus.on(EV.BIKE_DOCK_REQUEST, (d) => this.dock(d)); bus.on(EV.GPS_ROUTE_SET, (d) => this.#beacon(d));
    addEventListener('keydown', (e) => { const pick = { KeyE: null, Digit1: 'electric', Digit2: 'mechanical', Numpad1: 'electric', Numpad2: 'mechanical' }[e.code]; if (pick === undefined || state.phoneOpen || (pick && state.bike) || e.repeat || !state.started || /INPUT/.test(e.target.tagName)) return; const s = state.nearStation; if (!s) { if (state.bike) bus.emit(EV.TOAST, { text: 'Acércate a una estación Bicing para devolver la bici', kind: 'info' }); return; } bus.emit(state.bike ? EV.BIKE_DOCK_REQUEST : EV.BIKE_UNLOCK_REQUEST, { stationId: s.id, type: pick || this.preferred(s), method: 'E' }); });
  }

  /** Tipo que se coge con E: el último elegido, o el otro si no queda ninguno. */
  preferred(s) { const p = store.getItem(STORAGE.bikeType) === 'mechanical' ? 'mechanical' : 'electric', other = p === 'electric' ? 'mechanical' : 'electric'; return s[p] || !s[other] ? p : other; }

  #station(o) { return { ...o, docks: new Array(o.capacity).fill(null), bikes: 0, electric: 0, mechanical: 0, free: o.capacity, touched: 0, live: false }; }
  #bike(type) { return { id: `${type === 'electric' ? 'E' : 'M'}${this.bikeSeq++}`, type, battery: type === 'electric' ? Math.round(clamp(28 + this.R() * 72, 12, 100)) : null }; }
  #recount(s) { s.electric = s.docks.filter((b) => b?.type === 'electric').length; s.mechanical = s.docks.filter((b) => b?.type === 'mechanical').length; s.bikes = s.electric + s.mechanical; s.free = s.capacity - s.bikes; s.dirty = true; bus.emit(EV.STATION_UPDATED, { station: s }); }

  // ------------------------------------------------------------ Ocupación
  /** Reparte la flota con media ~14,3 bicis, heterogénea por ubicación y hora. */
  #simulate(hour) {
    const morning = Math.exp(-(((hour - 8.5) / 1.8) ** 2)), evening = Math.exp(-(((hour - 18.8) / 2.2) ** 2)), flow = evening - morning;
    const raw = this.stations.map((s) => { const n = rng(s.id * 97), base = DEMAND[s.id] ?? (n() - 0.5) * 1.1; return clamp(0.55 + base * 0.47 + flow * 0.12 * (n() - 0.35) + (this.R() - 0.5) * 0.08, 0.04, 0.97); });
    const mean = raw.reduce((q, f, i) => q + f * this.stations[i].capacity, 0) / raw.length, k = FLEET.meanBikes / mean;
    this.stations.forEach((s, i) => { let n = Math.round(raw[i] * s.capacity * (Math.abs(raw[i] - 0.5) > 0.36 ? 1 : k)); n = clamp(n, 2, s.capacity - 1); this.#fill(s, n, Math.round(n * clamp(FLEET.electricRatio + (this.R() - 0.5) * 0.24, 0, 1))); });
  }
  /** Ajusta los anclajes a un número de bicis conservando las que ya estaban. */
  #fill(s, total, electric) {
    total = clamp(total, 0, s.capacity); electric = clamp(electric, 0, total); const want = { electric, mechanical: total - electric };
    for (const t of ['electric', 'mechanical']) { let have = s.docks.filter((b) => b?.type === t).length; for (let i = s.docks.length - 1; i >= 0 && have > want[t]; i--) if (s.docks[i]?.type === t) { s.docks[i] = null; have--; } s[`_${t}`] = want[t] - have; }
    for (const t of ['electric', 'mechanical']) for (let q = s[`_${t}`]; q > 0; q--) { const free = s.docks.map((b, i) => (b ? -1 : i)).filter((i) => i >= 0); if (!free.length) break; s.docks[free[(this.R() * free.length) | 0]] = this.#bike(t); }
    this.#recount(s);
  }

  async startLive() { await this.#poll(); bus.emit(EV.STATIONS_READY, { stations: this.stations }); }
  async #poll() {
    try {
      const d = await this.sync.fetch(); this.cityStats = d.city; state.live = true; const used = new Set();
      for (const s of this.stations) {
        let best = null, bd = 125; d.stations.forEach((l, i) => { if (used.has(i)) return; const k = Math.hypot((l.lat - s.lat) * 111060, (l.lon - s.lon) * 83470); if (k < bd) { bd = k; best = i; } }); if (best === null) continue;
        used.add(best); const l = d.stations[best]; s.live = true; s.lat = l.lat; s.lon = l.lon;
        if (performance.now() - s.touched < 180000 && s.touched) continue; // no se deshace lo que acaba de hacer el jugador
        const cap = clamp(l.bikes + l.free, s.capacity, 60); if (cap > s.capacity && !s.group) { s.docks.push(...new Array(cap - s.capacity).fill(null)); s.capacity = cap; } this.#fill(s, l.bikes, l.electric);
      }
      d.stations.forEach((l, i) => { if (!used.has(i)) this.#addLive(l); });
      bus.emit(EV.LIVE_STATUS, { live: true, city: d.city, at: d.at });
    } catch { state.live = false; bus.emit(EV.LIVE_STATUS, { live: false, city: this.cityStats, at: new Date() }); }
  }
  /** Estación real que no estaba embebida: se coloca junto a la acera de la calle más cercana. */
  #addLive(l) {
    const p = wgs84ToWorld(l.lat, l.lon), b = this.city.bounds; if (p.x < b.minX + 20 || p.x > b.maxX - 20 || p.z < b.minZ + 20 || p.z > b.maxZ - 20 || this.stations.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < 45)) return;
    const e = this.city.nearestEdge(p.x, p.z, (q) => q.drive); if (!e || e.d > 40) return; const t = this.city.along(e.e, clamp(e.s, 1, e.e.len - 1)), sd = -(p.x - t.x) * t.tz + (p.z - t.z) * t.tx >= 0 ? -1 : 1, o = (sd > 0 ? e.e.kl : e.e.kr) + 0.4, a = Math.atan2(-t.tz, t.tx), cap = clamp(l.bikes + l.free, 15, 36);
    const s = this.#station({ id: l.uid || 9000 + this.stations.length, name: l.name.replace(/\s+/g, ' '), main: false, lat: l.lat, lon: l.lon, x: t.x + t.tz * o * sd, z: t.z - t.tx * o * sd, a, side: sd, capacity: cap }); if (this.stations.some((q) => q.id === s.id)) s.id += 5000;
    s.live = true; this.stations.push(s); this.#fill(s, l.bikes, l.electric); if (this.built) this.#model(s);
  }

  // ------------------------------------------------------------ Modelos 3D
  build() {
    this.geo = { dock: dockGeometry(), mechanical: bikeInstanceGeometry('mechanical'), electric: bikeInstanceGeometry('electric'), totem: merge([box(0.16, 2.3, 0.62, 0, 1.15, 0, 0x2a2d31), box(0.4, 0.06, 0.8, 0, 0.03, 0, 0x2a2d31), box(0.9, 0.05, 0.6, 0.0, 2.36, 0, 0x14181f)]) };
    this.built = true; for (const s of this.stations) this.#model(s);
    const g = new THREE.CylinderGeometry(1.5, 1.5, 60, 28, 1, true).translate(0, 30, 0);
    this.beam = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 } }, vertexShader: '#include <common>\nvarying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * viewMatrix * bsaLift(modelMatrix * vec4(position,1.0)); }', fragmentShader: 'varying vec2 v; uniform float t; void main(){ float a = pow(1.0 - v.y, 2.2) * (0.42 + 0.16 * sin(v.y * 60.0 - t * 5.0)); gl_FragColor = vec4(vec3(1.0, 0.18, 0.52) * a * 1.6, a); }' }));
    this.beam.visible = false; this.beam.frustumCulled = false; this.root.add(this.beam);
    return this;
  }
  #model(s) {
    s.tan = { x: Math.cos(s.a), z: -Math.sin(s.a) }; s.away = s.a + (s.side * Math.PI) / 2; s.out = { x: Math.cos(s.away), z: -Math.sin(s.away) }; s.half = (s.capacity * GAP) / 2;
    const g = new THREE.Group(), mk = (geo, mat, n, cast) => { const m = new THREE.InstancedMesh(geo, mat, n); m.castShadow = cast; m.receiveShadow = true; m.frustumCulled = false; g.add(m); return m; };
    s.meshDock = mk(this.geo.dock, this.mat, s.capacity, true); s.meshM = mk(this.geo.mechanical, bikeMaterial(), s.capacity, true); s.meshE = mk(this.geo.electric, bikeMaterial(), s.capacity, true);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.away), one = new THREE.Vector3(1, 1, 1);
    s.slots = s.docks.map((_, i) => { const u = (i + 0.5) * GAP - s.half, x = s.x + s.tan.x * u, z = s.z + s.tan.z * u, dx = x + s.out.x * 0.86, dz = z + s.out.z * 0.86; s.meshDock.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(dx, this.city.heightAt(dx, dz), dz), q, one)); return { x, z, m: new THREE.Matrix4().compose(new THREE.Vector3(x + s.out.x * 0.02, this.city.heightAt(x, z), z + s.out.z * 0.02), q, one) }; });
    const tx = s.x - s.tan.x * (s.half + 0.7) + s.out.x * 0.7, tz = s.z - s.tan.z * (s.half + 0.7) + s.out.z * 0.7, totem = new THREE.Group(), body = new THREE.Mesh(this.geo.totem, this.mat); body.castShadow = body.receiveShadow = true; totem.add(body);
    const tex = totemTexture(s.name); s.totemMat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.12 + state.night * 0.8, roughness: 0.35 });
    for (const k of [1, -1]) { const f = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 1.74), s.totemMat); f.position.set(k * 0.083, 1.36, 0); f.rotation.y = (k * Math.PI) / 2; totem.add(f); }
    totem.position.set(tx, this.city.heightAt(tx, tz), tz); totem.rotation.y = s.away + Math.PI / 2; g.add(totem); this.city.addCircle(tx, tz, 0.35);
    // la fila de anclajes es sólida por la parte de los postes
    const e = (u, v) => [s.x + s.tan.x * u + s.out.x * v, s.z + s.tan.z * u + s.out.z * v]; this.city.addSegment(...e(-s.half, 0.86), ...e(s.half, 0.86), 1);
    g.visible = false; s.group = g; this.root.add(g); s.dirty = true; this.#refresh(s);
  }
  #refresh(s) {
    if (!s.meshM) return; s.dirty = false;
    s.docks.forEach((b, i) => { s.meshM.setMatrixAt(i, b?.type === 'mechanical' ? s.slots[i].m : HIDE); s.meshE.setMatrixAt(i, b?.type === 'electric' ? s.slots[i].m : HIDE); });
    s.meshM.instanceMatrix.needsUpdate = s.meshE.instanceMatrix.needsUpdate = true;
  }
  setNight(n) { for (const s of this.stations) if (s.totemMat) s.totemMat.emissiveIntensity = 0.12 + n * 0.8; }
  #beacon(d) { if (!this.beam) return; this.beam.visible = !!d; if (d) this.beam.position.set(d.x, 0, d.z); }

  // ------------------------------------------------------------ Alquiler
  get(id) { return this.stations.find((s) => s.id === id); }
  distance(s, x, z) { const dx = x - s.x, dz = z - s.z, u = clamp(dx * Math.cos(s.a) - dz * Math.sin(s.a), -(s.half || 8), s.half || 8); return Math.hypot(dx - Math.cos(s.a) * u, dz + Math.sin(s.a) * u); }
  #reject(reason) { bus.emit(EV.RIDE_REJECTED, { reason }); bus.emit(EV.TOAST, { text: reason, kind: 'warn' }); }

  unlock({ stationId, type }) {
    const s = this.get(stationId), P = state.player; if (!s || this.busy) return; if (state.bike) return this.#reject('Ya tienes una bici en uso. Devuélvela antes de coger otra.');
    if (this.distance(s, P.x, P.z) > REACH + 3) return this.#reject(`Acércate a ${s.name} para desbloquear.`); if (state.balance <= 0 && !state.match?.on) return this.#reject('Saldo Movi insuficiente. Recárgalo en la app.');
    const pool = s.docks.map((b, i) => ({ b, i })).filter((o) => o.b && (!type || o.b.type === type) && (o.b.type === 'mechanical' || o.b.battery > 8)); if (!pool.length) return this.#reject(type === 'electric' ? 'No quedan eléctricas en esta estación.' : type === 'mechanical' ? 'No quedan mecánicas en esta estación.' : 'Estación vacía. Prueba la siguiente en Movi.');
    // la mejor batería o, en mecánicas, la más cercana al jugador
    const near = (o) => Math.hypot(s.slots[o.i].x - P.x, s.slots[o.i].z - P.z); pool.sort((a, b) => (type === 'electric' ? b.b.battery - a.b.battery : near(a) - near(b))); const { b, i } = pool[0];
    if (type) store.setItem(STORAGE.bikeType, type); this.busy = true; bus.emit(EV.NFC, {});
    setTimeout(() => {
      this.busy = false; if (state.bike || s.docks[i] !== b) return; s.docks[i] = state.match?.on ? this.#bike(b.type) : null; s.touched = performance.now(); this.#recount(s); this.#refresh(s);
      const slot = s.slots[i], back = 2.1, p = { x: slot.x - s.out.x * back, z: slot.z - s.out.z * back }, yaw = P.yaw ?? P.heading, h = Math.cos(yaw - s.a) >= 0 ? s.a : s.a + Math.PI; this.city.collide(p, 0.5);
      state.ride = { startedAt: Date.now(), seconds: 0, distance: 0, fromId: s.id, type: b.type }; const bike = { ...b, battery: b.battery ?? 0 }; this.active = bike;
      bus.emit(EV.BIKE_UNLOCKED, { stationId: s.id, bike, position: { x: p.x, y: 0, z: p.z }, heading: h }); bus.emit(EV.TOAST, { text: `${b.type === 'electric' ? `Bicing eléctrica ${b.id} · ${Math.round(b.battery)} %` : `Bicing mecánica ${b.id}`} desbloqueada`, kind: 'ok' });
    }, 650);
  }

  // ------------------------------------------------------------ Partida
  /** Bici prestada en la salida de una partida, sin pasar por una estación. */
  lend(p, h) {
    if (state.bike) { if (state.bike.type === 'electric') state.bike.battery = this.active.battery = 100; return; } const type = store.getItem(STORAGE.bikeType) === 'mechanical' ? 'mechanical' : 'electric', bike = { ...this.#bike(type), battery: type === 'electric' ? 100 : 0 }; this.active = bike;
    state.ride = { startedAt: Date.now(), seconds: 0, distance: 0, fromId: null, type }; bus.emit(EV.BIKE_UNLOCKED, { stationId: null, bike, position: { x: p.x, y: 0, z: p.z }, heading: h });
  }
  /** En partida cada estación tiene muy pocos huecos y no vuelven a quedar libres: quien llega antes, guarda. */
  matchMode(on) {
    if (on) { for (const s of this.stations) { const n = Math.min(s.capacity - 1, MATCH.slots[0] + ((this.R() * (MATCH.slots[1] - MATCH.slots[0] + 1)) | 0)); this.#fill(s, s.capacity - n, Math.round((s.capacity - n) * FLEET.electricRatio)); this.#refresh(s); } } else if (this.wasMatch) { this.#simulate(new Date().getHours()); if (state.live) this.nextPoll = 1; }
    this.wasMatch = on;
  }
  botDock(s) { const i = s.docks.indexOf(null); if (i < 0) return false; s.docks[i] = this.#bike(this.R() < 0.6 ? 'electric' : 'mechanical'); this.#recount(s); return true; }

  fare(type, seconds) { if (state.match?.on) return 0; const half = Math.max(1, Math.ceil(seconds / 1800)), e = type === 'electric'; return half <= 1 ? (e ? TARIFF.elecFirst : TARIFF.mechFirst) : (e ? TARIFF.elecFirst : TARIFF.mechFirst) + (half - 1) * (e ? TARIFF.elecExtra : TARIFF.mechExtra); }

  dock({ stationId }) {
    const s = this.get(stationId), P = state.player, ride = state.ride; if (!s || !state.bike || !ride) return; if (this.distance(s, P.x, P.z) > REACH) return this.#reject('Acércate más a los anclajes.'); if (P.speed > 3.2) return this.#reject('Frena para poder anclar la bici.');
    const free = s.docks.map((b, i) => (b ? -1 : i)).filter((i) => i >= 0); if (!free.length) return this.#reject(`${s.name} está llena. Busca huecos libres en Movi.`);
    free.sort((a, b) => Math.hypot(s.slots[a].x - P.x, s.slots[a].z - P.z) - Math.hypot(s.slots[b].x - P.x, s.slots[b].z - P.z)); const i = free[0], b = { id: this.active.id, type: this.active.type, battery: this.active.type === 'electric' ? Math.round(this.active.battery) : null };
    s.docks[i] = b; s.touched = performance.now(); this.#recount(s); this.#refresh(s); const cost = this.fare(b.type, ride.seconds), km = ride.distance / 1000, from = this.get(ride.fromId); state.balance = Math.max(0, state.balance - cost); store.setItem(STORAGE.balance, state.balance.toFixed(2));
    const summary = { from: from?.name || '', to: s.name, seconds: ride.seconds, distance: ride.distance, cost, co2: km * CO2_KG_PER_KM, kcal: km * (b.type === 'electric' ? 14 : 27), avg: ride.seconds > 1 ? (km / ride.seconds) * 3600 : 0, type: b.type, battery: b.battery, bikeId: b.id, balance: state.balance };
    let st = {}; try { st = JSON.parse(store.getItem(STORAGE.stats)) || {}; } catch { st = {}; } store.setItem(STORAGE.stats, JSON.stringify({ rides: (st.rides || 0) + 1, km: (st.km || 0) + km, co2: (st.co2 || 0) + summary.co2 }));
    state.ride = null; this.active = null; const q = s.slots[i];
    bus.emit(EV.BIKE_DOCKED, { stationId: s.id, bike: b, summary, position: { x: q.x - s.out.x * 1.5, z: q.z - s.out.z * 1.5 } }); if (state.route?.target.stationId === s.id) bus.emit(EV.GPS_ROUTE_SET, null);
  }
  topUp(v = 10) { state.balance += v; store.setItem(STORAGE.balance, state.balance.toFixed(2)); bus.emit(EV.TOAST, { text: `Saldo de juego recargado: +${v} €`, kind: 'ok' }); }

  // ------------------------------------------------------------ Bucle
  /** Usuarios virtuales: mueven bicis entre estaciones que el jugador no está mirando. */
  #flow(camera) {
    const P = state.player, dir = new THREE.Vector3(); camera.getWorldDirection(dir);
    const hidden = this.stations.filter((s) => { const dx = s.x - P.x, dz = s.z - P.z, d = Math.hypot(dx, dz); return d > 130 || (d > 25 && (dx * dir.x + dz * dir.z) / d < -0.1); }), n = 2 + ((this.R() * 3) | 0);
    for (let k = 0; k < n; k++) {
      const from = hidden.filter((s) => s.bikes > 1), to = hidden.filter((s) => s.free > 1); if (!from.length || !to.length) return; const a = from[(this.R() * from.length) | 0], b = to[(this.R() * to.length) | 0]; if (a === b) continue;
      const i = a.docks.findIndex((q) => q && (q.type !== 'electric' || q.battery > 20) && this.R() < 0.5), j = b.docks.findIndex((q) => !q); if (i < 0 || j < 0) continue; const bike = a.docks[i]; a.docks[i] = null; if (bike.type === 'electric') bike.battery = Math.max(6, bike.battery - 4 - Math.round(this.R() * 6)); b.docks[j] = bike; this.#recount(a); this.#recount(b);
    }
  }
  update(dt, camera) {
    const P = state.player; if (state.ride) state.ride.seconds += dt;
    let near = null, nd = REACH; for (const s of this.stations) { const d = Math.hypot(s.x - P.x, s.z - P.z); if (s.group) { s.group.visible = d < 210; s.meshM.visible = s.meshE.visible = d < 170; if (s.dirty) this.#refresh(s); } if (d < 40) { const k = this.distance(s, P.x, P.z); if (k < nd) { nd = k; near = s; } } }
    state.nearStation = near; if (this.beam?.visible) this.beam.material.uniforms.t.value += dt;
    if (state.match?.on) return; this.nextFlow -= dt; if (this.nextFlow <= 0) { this.nextFlow = 40 + this.R() * 20; if (!state.live) this.#flow(camera); }
    this.nextPoll -= dt; if (this.nextPoll <= 0) { this.nextPoll = state.live ? 60 : 180; this.#poll(); }
  }
}
void worldToWgs84; void tube;
