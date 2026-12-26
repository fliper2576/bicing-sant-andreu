// [Dev A] Controlador dual a pie / Bicing: entrada, físicas, animación y cámaras en 3ª y 1ª persona.
// Rumbo: ángulo ENU (0 = este, antihorario). Dirección en mundo = (cos h, -sin h).
import * as THREE from 'three';
import { BIKE, PLAYER, clamp, damp, lerp, wrapAngle } from '../core/config.js';
import { bus, state, EV } from '../core/eventBus.js';
import { buildHumanBase, dress, Human, humanMaterial } from './humanRig.js';
import { Bike } from './bikeModel.js';
import { grade } from '../world/terrain.js';

const dir = (h) => ({ x: Math.cos(h), z: -Math.sin(h) });

export class PlayerAndBike {
  constructor(scene, camera, city, canvas) {
    this.scene = scene; this.camera = camera; this.city = city; this.canvas = canvas;
    this.pos = { x: 84, y: 0, z: -34 }; this.heading = 0.42; this.vel = { x: 0, z: 0 }; this.speed = 0;
    this.yaw = 0.42; this.pitch = -0.10; this.view = 'third'; this.dist = 3.4;
    this.keys = new Set(); this.stamina = 100; this.mouseIdle = 9; this.bump = 0; this.y = 0; this.vy = 0; this.t = 0; this.steer = 0; this.lean = 0; this.drift = 0; this.cadence = 0; this.stand = 0;
    this.rush = 0; this.punch = 0; this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches; this.locked = false; this.mount = null; this.vehicles = null; this.camPos = new THREE.Vector3(); this.camInit = false; this.emitT = 0; this.streetT = 0; this.stepPhase = 0;
    this.contact = { saddle: new THREE.Vector3(), handR: new THREE.Vector3(), handL: new THREE.Vector3(), pedalR: new THREE.Vector3(), pedalL: new THREE.Vector3() };
    this.#avatar(); this.#input();
    bus.on(EV.BIKE_UNLOCKED, (d) => this.#mountBike(d));
    bus.on(EV.BIKE_DOCKED, (d) => this.#leaveBike(d));
    bus.on(EV.VEHICLE_PASSED, ({ gap, oncoming, side }) => { const k = clamp(1.25 - gap * 0.6, 0.2, 1); this.gust = side * k; if (!oncoming) { this.punch = Math.max(this.punch, 0.45 + k * 0.4); this.stamina = Math.min(100, this.stamina + 5); } });
    bus.on(EV.PHONE_TOGGLED, ({ open }) => { if (open) { this.keys.clear(); document.exitPointerLock?.(); } });
  }

  #avatar() {
    const opt = { coat: true, hood: true, pack: true };
    const g = dress(buildHumanBase(0.0145, opt), { seed: 5, skin: 0xd6a27e, hair: 0x241812, top: 0x2c4a63, legs: 0x20222a, shoes: 0xe9e6df, pack: 0x1d1f24, zip: true });
    this.human = new Human(g, humanMaterial(), { eyes: true }); this.scene.add(this.human.root);
  }

  // ------------------------------------------------------------ Entrada
  #input() {
    const block = new Set(['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
    addEventListener('keydown', (e) => {
      if (!state.started || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (block.has(e.code)) e.preventDefault();
      if (state.phoneOpen) return;
      if (!e.repeat) {
        if (e.code === 'KeyV') this.toggleView();
        if (e.code === 'KeyT') bus.emit(EV.TIME_NEXT, {});
        if ((e.code === 'KeyH' || e.code === 'KeyB') && this.bike) bus.emit(EV.BELL, { x: this.pos.x, z: this.pos.z });
      }
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    this.canvas.addEventListener('click', () => { if (!state.touch && state.started && !state.phoneOpen) this.lock(); });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === this.canvas; });
    const drag = new Map(); // dedos o ratón arrastrando sobre el juego: táctil, o sin Pointer Lock
    this.canvas.addEventListener('pointerdown', (e) => drag.set(e.pointerId, { x: e.clientX, y: e.clientY })); for (const t of ['pointerup', 'pointercancel']) addEventListener(t, (e) => drag.delete(e.pointerId));
    addEventListener('pointermove', (e) => {
      if (!state.started || state.phoneOpen || !(this.locked || drag.has(e.pointerId))) return;
      const from = drag.get(e.pointerId), k = e.pointerType === 'touch' ? 0.0062 : 0.0023, dx = clamp(this.locked ? e.movementX : e.clientX - from.x, -160, 160), dy = clamp(this.locked ? e.movementY : e.clientY - from.y, -160, 160); if (from) { from.x = e.clientX; from.y = e.clientY; }
      this.yaw = wrapAngle(this.yaw - dx * k); this.pitch = clamp(this.pitch - dy * k, -1.15, 0.85); this.mouseIdle = 0;
    });
    addEventListener('wheel', (e) => { if (state.started && !state.phoneOpen) this.dist = clamp(this.dist + e.deltaY * 0.002, 2.2, 7); }, { passive: true });
  }
  lock() { try { const p = this.canvas.requestPointerLock?.(); p?.catch?.(() => {}); } catch { /* sin Pointer Lock queda el arrastre y las flechas */ } }
  toggleView() { this.view = this.view === 'third' ? 'first' : 'third'; state.player.view = this.view; this.camInit = false; if (this.view === 'first') this.yaw = this.heading; bus.emit(EV.CAMERA_CHANGED, { view: this.view }); }
  #touch() { return state.touch && !state.phoneOpen && !state.match?.frozen ? state.touch : { x: 0, y: 0, run: false, brake: false, skid: false }; }
  #k(...c) { return state.phoneOpen || state.match?.frozen ? 0 : c.some((q) => this.keys.has(q)) ? 1 : 0; }

  // ------------------------------------------------------------ Montar y desmontar
  #mountBike({ bike, position, heading }) {
    this.bike = new Bike(bike.type); this.bikeData = bike; state.bike = bike; this.scene.add(this.bike.root);
    this.mount = { t: 0, from: { ...this.pos }, to: position, h0: this.heading, h1: heading };
    this.speed = 0; this.steer = this.lean = this.drift = 0; state.player.mode = 'bike'; this.dist = 4.4;
  }
  /** Recoloca al jugador (salida de una partida). */
  place(x, z, h) { Object.assign(this.pos, { x, z }); this.heading = this.yaw = h; this.pitch = -0.1; this.speed = this.steer = this.lean = this.drift = 0; this.vel = { x: 0, z: 0 }; this.mount = null; this.stamina = 100; this.exhausted = false; this.camInit = false; if (this.bikeData?.type === 'electric') this.bikeData.battery = 100; }
  #leaveBike({ position }) {
    if (!this.bike) return;
    this.bike.dispose(); this.bike = null; this.bikeData = null; state.bike = null; state.player.mode = 'walk'; this.speed = 0; this.vel = { x: 0, z: 0 }; this.dist = 3.4; this.mount = null;
    if (position) { this.pos.x = position.x; this.pos.z = position.z; this.city.collide(this.pos, PLAYER.radius); }
    this.human.b.hips.rotation.set(0, 0, 0); this.human.root.rotation.set(0, this.heading, 0); this.human.b.hips.position.set(0, 0.96, 0);
  }

  // ------------------------------------------------------------ Bucle
  update(dt) {
    this.t += dt; this.mouseIdle += dt;
    const lx = this.#k('ArrowLeft') - this.#k('ArrowRight'), ly = this.#k('ArrowUp') - this.#k('ArrowDown');
    if (lx || ly) { this.yaw = wrapAngle(this.yaw + lx * 2.1 * dt); this.pitch = clamp(this.pitch + ly * 1.3 * dt, -1.15, 0.85); this.mouseIdle = 0; }
    if (this.mount) this.#mounting(dt); else if (this.bike) this.#ride(dt); else this.#walk(dt);
    this.#height(dt); this.#pose(dt); this.#camera(dt); this.#publish(dt);
  }

  #walk(dt) {
    const T = this.#touch(), f = this.#k('KeyW') - this.#k('KeyS') + T.y, s = this.#k('KeyD') - this.#k('KeyA') + T.x, move = f || s, amount = Math.min(1, Math.hypot(f, s)), wantRun = (this.#k('ShiftLeft', 'ShiftRight') || T.run) && move && !this.exhausted;
    if (this.stamina <= 0.5) this.exhausted = true; if (this.stamina > 22) this.exhausted = false;
    const v = move ? (wantRun ? PLAYER.run : PLAYER.walk * (this.exhausted ? 0.9 : 1)) * (amount > 0.85 ? 1 : 0.35 + amount * 0.65) : 0;
    let tx = 0, tz = 0;
    if (move) { const a = dir(this.yaw), l = Math.hypot(f, s); tx = ((a.x * f - a.z * s) / l) * v; tz = ((a.z * f + a.x * s) / l) * v; }
    this.vel.x = damp(this.vel.x, tx, PLAYER.accel, dt); this.vel.z = damp(this.vel.z, tz, PLAYER.accel, dt);
    this.stamina = clamp(this.stamina + (wantRun ? -PLAYER.staminaDrain : PLAYER.staminaRegen * (move ? 0.55 : 1)) * dt, 0, 100);
    const ox = this.pos.x, oz = this.pos.z;
    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt;
    const hit = this.city.collide(this.pos, PLAYER.radius); this.vehicles?.collide(this.pos, PLAYER.radius);
    if (hit?.limit && this.t - (this.limitT || -9) > 6) { this.limitT = this.t; bus.emit(EV.TOAST, { text: 'Límite del barrio: Sant Andreu termina aquí', kind: 'info' }); }
    this.speed = Math.min(v || 99, Math.hypot(this.pos.x - ox, this.pos.z - oz) / Math.max(dt, 1e-4));
    if (this.view === 'first') this.heading = this.yaw;
    else if (Math.hypot(this.vel.x, this.vel.z) > 0.25) this.heading = wrapAngle(this.heading + wrapAngle(Math.atan2(-this.vel.z, this.vel.x) - this.heading) * (1 - Math.exp(-11 * dt)));
    const ph = Math.floor(this.human.phase * 2); if (ph !== this.stepPhase && this.speed > 0.6) { this.stepPhase = ph; bus.emit(EV.STEP, { run: this.speed > 3 }); }
  }

  #mounting(dt) {
    const m = this.mount; m.t = Math.min(1, m.t + dt / 0.85); const e = m.t * m.t * (3 - 2 * m.t);
    this.pos.x = lerp(m.from.x, m.to.x, e); this.pos.z = lerp(m.from.z, m.to.z, e); this.heading = wrapAngle(m.h0 + wrapAngle(m.h1 - m.h0) * e);
    this.yaw = wrapAngle(this.yaw + wrapAngle(m.h1 - this.yaw) * (1 - Math.exp(-3 * dt))); this.speed = 0;
    if (m.t >= 1) this.mount = null;
  }

  #ride(dt) {
    const e = this.bikeData.type === 'electric', S = e ? BIKE.electric : BIKE.mechanical, T = this.#touch(), brake = this.#k('KeyS') || T.brake || T.y < -0.55 ? 1 : 0, skid = this.#k('Space') || T.skid ? 1 : 0, wantBoost = this.#k('ShiftLeft', 'ShiftRight') || T.run;
    // con la palanca se pedalea en cuanto se empuja, también al girar
    const throttle = !brake && (this.#k('KeyW') || T.run || (T.y > -0.35 && Math.hypot(T.x, T.y) > 0.3)) ? 1 : 0, boost = wantBoost && throttle ? 1 : 0, slope = this.grade = damp(this.grade || 0, grade(this.pos.x, this.pos.z, this.heading), 4, dt);
    const flat = e && this.bikeData.battery <= 0; if (this.stamina <= 0.5) this.exhausted = true; if (this.stamina > 20) this.exhausted = false;
    // potencia -> fuerza, con límite legal de asistencia a 25 km/h
    let P = 0;
    if (throttle) { P = boost && !this.exhausted && !flat ? S.sprintPower : S.power; if (flat) P = 120; if (!e && this.exhausted) P *= 0.6; }
    // tope duro: 25 km/h en llano o subida; en bajada crece con la pendiente hasta 30
    const bonus = BIKE.downhill * clamp(-slope / BIKE.downhillGrade, 0, 1), cap = BIKE.limit + bonus;
    const max = Math.min(cap, (flat ? 4.4 : S.maxSpeed) * (boost ? 1 : S.cruise) + bonus), taper = clamp((max - this.speed) / 0.9, 0, 1);
    const surf = this.city.surfaceAt(this.pos.x, this.pos.z), soft = surf === 3 ? 4.5 : surf === 4 ? 3 : surf === 1 ? 1.5 : 1;
    let F = (P * taper) / Math.max(this.speed, 1.15) - BIKE.drag * this.speed * this.speed - BIKE.rolling * soft * BIKE.mass * BIKE.gravity * Math.sign(this.speed) - BIKE.mass * BIKE.gravity * slope;
    this.brakeRamp = damp(this.brakeRamp || 0, brake || skid ? 1 : 0, 7, dt);
    if (this.speed > 0) F -= BIKE.mass * (skid ? BIKE.skidBrake : BIKE.brake) * this.brakeRamp * (brake || skid);
    if (state.match?.frozen) F -= BIKE.mass * 6;
    if (!throttle && this.speed < 0.4 && Math.abs(slope) < 0.12) F = Math.min(F, 0); // parado no rueda solo
    this.speed = clamp(this.speed + (F / BIKE.mass) * dt, 0, Math.max(cap, this.speed - 4 * dt));
    if (boost && !this.wasBoost && this.speed > 1) this.punch = 1; this.wasBoost = boost;
    if (brake && this.speed < 0.15 && !throttle) this.speed = -0.9; // recular a pie
    const v = this.speed, av = Math.abs(v);
    // dirección: el ángulo máximo se estrecha con la velocidad para limitar la inclinación a ~32°
    const input = clamp(this.#k('KeyA') - this.#k('KeyD') - Math.sign(T.x) * Math.abs(T.x) ** 1.4, -1, 1), maxLat = Math.tan(0.56) * BIKE.gravity, dMax = Math.min(0.62, Math.atan((maxLat * BIKE.wheelbase) / Math.max(av * av, 0.8)));
    this.steer = damp(this.steer, input * dMax, S.steer * (input ? 3.6 : 4.6), dt);
    // sin tocar la dirección, la bici se endereza sola con la calle: así basta un toque para adelantar y volver
    this.laneT = (this.laneT || 0) - dt; if (this.laneT <= 0) { this.laneT = 0.12; const n = this.city.nearestEdge(this.pos.x, this.pos.z, (q) => q.drive || q.cls === 'cycleway' || q.cls === 'living_street'); this.laneA = null; if (n && n.d < n.e.hw + 4) { const a = this.city.along(n.e, n.s), f = Math.cos(this.heading) * a.tx - Math.sin(this.heading) * a.tz < 0 ? -1 : 1, b = this.city.along(n.e, clamp(n.s + f * v * 0.6, 0, n.e.len)); this.laneA = Math.atan2(-b.tz * f, b.tx * f); } }
    if (this.laneA !== null && v > 2 && !skid) { const off = wrapAngle(this.laneA - this.heading); this.laneK = damp(this.laneK || 0, Math.abs(input) < 0.08 && Math.abs(off) < 0.55 ? 1 : 0, Math.abs(input) < 0.08 ? 3 : 20, dt); this.heading = wrapAngle(this.heading + off * this.laneK * (1 - Math.exp(-2.4 * dt))); }
    let yawRate = (v * Math.tan(this.steer)) / BIKE.wheelbase;
    // derrape: la rueda trasera bloqueada pierde agarre lateral
    const slide = skid && av > 2.2; this.drift = damp(this.drift, slide ? clamp(yawRate * 0.42, -0.62, 0.62) : 0, slide ? 4.5 : 5.5, dt); if (slide) yawRate *= 1.4;
    this.skidding = slide ? clamp(av / 6, 0, 1) : 0;
    this.heading = wrapAngle(this.heading + yawRate * dt);
    const wob = av > 0.3 && av < 2 ? Math.sin(this.t * 5.2) * 0.035 * (1 - av / 2) : 0;
    this.lean = damp(this.lean, clamp(-Math.atan((v * yawRate) / BIKE.gravity), -0.62, 0.62) + wob, 7.5, dt);
    const d = dir(this.heading - this.drift), ox = this.pos.x, oz = this.pos.z; this.pos.x += d.x * v * dt; this.pos.z += d.z * v * dt;
    // colisión con dos círculos: rueda delantera y trasera
    const h = dir(this.heading); let hit = null;
    for (const o of [0.5, -0.45]) { const p = { x: this.pos.x + h.x * o, z: this.pos.z + h.z * o }, q = { ...p }, a = this.city.collide(q, BIKE.radius * 0.8), b = this.vehicles?.collide(q, BIKE.radius * 0.8); if (a || b) { hit = a || b; this.pos.x += q.x - p.x; this.pos.z += q.z - p.z; } }
    if (hit) {
      const into = -(h.x * hit.nx + h.z * hit.nz) * Math.sign(v || 1), k = clamp(into, 0, 1);
      if (k * av > 1.6 && this.t - (this.bumpT || -9) > 0.4) { this.bumpT = this.t; this.bump = Math.min(1, av / 6); bus.emit(EV.BUMP, { strength: this.bump }); }
      const tang = h.x * -hit.nz + h.z * hit.nx; if (k < 0.85 && av > 0.5) this.heading = wrapAngle(this.heading + wrapAngle(Math.atan2(-(hit.nx * Math.sign(tang)), -hit.nz * Math.sign(tang)) - this.heading) * Math.min(1, 5 * dt));
      const push = hit.vx === undefined ? 0 : Math.max(0, h.x * hit.vx + h.z * hit.vz); // contra un coche en marcha se pierde ventaja, no todo el impulso
      this.speed = Math.max(Math.min(this.speed, push), this.speed * (1 - Math.min(1, k * k * 14 * dt + (k > 0.8 ? 0.35 : 0))));
    }
    const run = Math.hypot(this.pos.x - ox, this.pos.z - oz);
    if (state.ride) state.ride.distance += run;
    if (e) this.bikeData.battery = clamp(this.bikeData.battery - (run / 1000) * (boost ? S.turboKm : throttle ? S.drainKm : 0.3), 0, 100);
    this.stamina = clamp(this.stamina + (throttle ? (e ? (boost ? -0.8 : 3.5) : boost ? -S.drain * 2.3 : -S.drain * 0.16) : PLAYER.staminaRegen * 0.8) * dt, 0, 100);
    this.cadence = damp(this.cadence, throttle && v >= 0 ? clamp(2.4 + av * 0.92, 2.4, 9.8) : 0, throttle ? 6 : 9, dt); this.freewheel = !throttle && av > 0.8; this.assist = e && throttle && !flat ? (boost ? 1 : 0.55) * taper : 0; this.brakingNow = !!(brake || skid);
    this.stand = damp(this.stand, !e && boost && av > 1 ? 1 : 0, 4, dt);
  }

  #height(dt) { // muelle que amortigua bordillos y adoquín
    const g = this.city.heightAt(this.pos.x, this.pos.z), k = this.bike ? 190 : 420, c = this.bike ? 17 : 40;
    if (Math.abs(g - this.y) > 1.5) { this.y = g; this.vy = 0; }
    if (this.bike && this.lastG !== undefined && Math.abs(g - this.lastG) > 0.04 && Math.abs(this.speed) > 2 && this.t - (this.kerbT || -9) > 0.35) { this.kerbT = this.t; bus.emit(EV.BUMP, { strength: 0.25 + Math.abs(this.speed) / 24, kerb: true }); }
    this.lastG = g;
    const n = Math.ceil(dt / 0.008), h = dt / n; for (let i = 0; i < n; i++) { this.vy += ((g - this.y) * k - this.vy * c) * h; this.y += this.vy * h; }
    let rough = 0; if (this.bike) { const s = this.city.surfaceAt(this.pos.x, this.pos.z); rough = (s === 0 ? 0.0012 : s === 1 ? 0.0032 : s === 2 ? 0.0036 : 0.006) * clamp(Math.abs(this.speed) / 6, 0, 1); }
    this.pos.y = this.y + Math.sin(this.t * 71) * rough + Math.sin(this.t * 43.7) * rough;
  }

  #pose(dt) {
    const H = this.human;
    if (!this.bike || (this.mount && this.mount.t < 0.45)) { H.root.position.set(this.pos.x, this.pos.y, this.pos.z); H.root.rotation.set(0, this.heading, 0); H.walk(dt, this.mount ? 1.4 : this.speed, this.t); if (this.bike) this.#placeBike(dt, this.mount.to, this.mount.h1); return; }
    this.#placeBike(dt, this.pos, this.heading); // la persona se inclina con la bici
    const gx = this.bike.root; H.root.position.copy(gx.position); H.root.quaternion.copy(gx.quaternion); H.root.rotateX(this.lean);
    H.root.updateMatrixWorld(true); H.ride(this.bike.contacts(H.mesh, this.contact), this.lean, clamp(this.steer * 0.8, -0.5, 0.5), this.stand);
  }
  #placeBike(dt, p, h) {
    const B = this.bike, d = dir(h), a = this.city.heightAt(p.x + d.x * 0.59, p.z + d.z * 0.59), b = this.city.heightAt(p.x - d.x * 0.53, p.z - d.z * 0.53); this.slope = damp(this.slope || 0, Math.atan2(a - b, 1.12), 14, dt);
    B.root.position.set(p.x, p === this.pos ? this.pos.y : this.city.heightAt(p.x, p.z), p.z); B.root.rotation.set(0, h, this.slope, 'YXZ');
    B.animate(dt, this.speed, this.cadence, this.steer * 0.9, this.lean, state.night, this.brakingNow);
  }

  // ------------------------------------------------------------ Cámaras
  #camera(dt) {
    const c = this.camera, first = this.view === 'first', riding = !!this.bike, v = Math.abs(this.speed);
    if (riding && this.mouseIdle > 1.1) this.yaw = wrapAngle(this.yaw + wrapAngle(this.heading - this.yaw) * (1 - Math.exp(-(1.2 + v * 0.28) * dt)));
    if (riding && this.mouseIdle > 2.2 && v > 1) this.pitch = damp(this.pitch, -0.10, 0.8, dt);
    this.bump = damp(this.bump, 0, 6, dt);
    const d = dir(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch - (riding && !first ? this.rush * 0.03 : 0)) + clamp(grade(this.pos.x, this.pos.z, this.yaw), -0.12, 0.12) * 0.9; let shake = this.bump * 0.05 * Math.sin(this.t * 60) + (this.skidding || 0) * 0.006 * Math.sin(this.t * 90);
    // Sensación de velocidad: la velocidad es la real; lo que cambia es la óptica (campo de visión, cámara baja, temblor y estelas)
    const kph = v * 3.6; this.rush = damp(this.rush, riding ? clamp((kph - 5) / 17, 0, 1.25) : 0, 3.2, dt); this.punch = damp(this.punch, 0, 2.2, dt); this.gust = damp(this.gust || 0, 0, 3.2, dt); const sway = this.calm ? 0 : this.gust * Math.sin(this.t * 13) * 0.022; // golpe de aire del coche rebasado
    const R = this.rush, tall = c.aspect < 1 ? 14 : 0; shake += this.calm ? 0 : R * R * 0.011 * (Math.sin(this.t * 47) + Math.sin(this.t * 71.3) * 0.7);
    this.fov = damp(this.fov || 58, (first ? 70 + R * 21 : riding ? 58 + R * 28 : 56 + v) + tall + this.punch * 9, 4.5, dt); if (Math.abs(c.fov - this.fov) > 0.01) { c.fov = this.fov; c.updateProjectionMatrix(); }
    this.human.mesh.visible = !first || riding;
    if (first) {
      const h = dir(this.heading), bob = riding ? 0 : Math.sin(this.human.phase * Math.PI * 4) * 0.022 * clamp(this.speed / 1.6, 0, 1.4), f = riding ? 0.17 : 0.09, ey = riding ? BIKE.eye : PLAYER.eye;
      c.position.set(this.pos.x + h.x * f - Math.sin(this.heading) * Math.sin(this.lean) * -1.2, this.pos.y + ey * (riding ? Math.cos(this.lean) : 1) + bob + shake, this.pos.z + h.z * f - Math.cos(this.heading) * Math.sin(this.lean) * -1.2);
      c.up.set(0, 1, 0); c.lookAt(c.position.x + d.x * cp, c.position.y + sp, c.position.z + d.z * cp); if (riding) c.rotateZ(-this.lean * 0.45 + sway);
      this.camInit = false; return;
    }
    const side = riding ? 0.24 : 0.46, hgt = riding ? 1.46 - this.rush * 0.42 : 1.52, D = this.dist * (riding ? 1 - this.rush * 0.30 + this.punch * 0.12 : 1 + v * 0.01);
    const px = this.pos.x - d.z * side, pz = this.pos.z + d.x * side, py = this.pos.y + hgt;
    const tx = px - d.x * cp * D, tz = pz - d.z * cp * D, ty = py - sp * D + 0.12;
    const free = Math.min(this.city.raycast(this.pos.x, this.pos.z, px, pz, py), 1), k = this.city.raycast(this.pos.x + (px - this.pos.x) * free * 0.8, this.pos.z + (pz - this.pos.z) * free * 0.8, tx, tz, Math.min(py, ty));
    const want = Math.max(0.12, k * 0.94); this.camK = this.camK === undefined || want < this.camK ? want : damp(this.camK, want, 3.5, dt);
    const ax = this.pos.x + (px - this.pos.x) * free * 0.8, az = this.pos.z + (pz - this.pos.z) * free * 0.8;
    const goal = { x: ax + (tx - ax) * this.camK, y: Math.max(this.pos.y + 0.32, py + (ty - py) * this.camK), z: az + (tz - az) * this.camK };
    if (!this.camInit) { this.camPos.set(goal.x, goal.y, goal.z); this.camInit = true; }
    const q = 1 - Math.exp(-(this.camK < 0.9 ? 30 : 17) * dt); this.camPos.x += (goal.x - this.camPos.x) * q; this.camPos.y += (goal.y - this.camPos.y) * q; this.camPos.z += (goal.z - this.camPos.z) * q;
    c.position.copy(this.camPos); c.position.y += shake; c.up.set(0, 1, 0);
    c.lookAt(px + d.x * cp * 6, py + sp * 6, pz + d.z * cp * 6); if (riding) c.rotateZ(-this.lean * (0.12 + this.rush * 0.20) + sway);
    this.human.mesh.visible = this.camPos.distanceTo(new THREE.Vector3(this.pos.x, py, this.pos.z)) > 0.62;
  }

  #publish(dt) {
    const p = state.player; p.x = this.pos.x; p.y = this.pos.y; p.z = this.pos.z; p.heading = this.heading; p.yaw = this.yaw; p.speed = Math.abs(this.speed); p.stamina = this.stamina; p.grade = this.bike ? this.grade || 0 : 0; p.rush = this.calm ? this.rush * 0.35 : this.rush;
    this.streetT -= dt; if (this.streetT <= 0) { this.streetT = 0.7; p.street = this.city.streetNameAt(p.x, p.z); }
    this.emitT -= dt; if (this.emitT <= 0) { this.emitT = 0.1; bus.emit(EV.PLAYER_MOVED, { x: p.x, y: p.y, z: p.z, heading: p.heading, speed: p.speed, mode: p.mode, street: p.street }); }
  }

  /** Datos continuos para el motor de audio. */
  audioState() { return { riding: !!this.bike && !this.mount, speed: Math.abs(this.speed), cadence: this.cadence, freewheel: !!this.freewheel, assist: this.assist || 0, skid: this.skidding || 0, rush: this.rush + this.punch * 0.5, surface: this.city.surfaceAt(this.pos.x, this.pos.z), electric: this.bikeData?.type === 'electric' }; }
}
