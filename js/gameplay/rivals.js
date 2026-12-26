// [Dev A] Cuerpos y movimiento de los demás ciclistas (bots hoy, amigos en línea después) y de la policía en moto.
// Un Rival solo sabe seguir una línea de puntos y dibujarse: quién manda sobre él (bot, red o policía) lo decide match.js.
import * as THREE from 'three';
import { BIKE, clamp, damp, wrapAngle } from '../core/config.js';
import { state } from '../core/eventBus.js';
import { ball, box, merge, paint, pipe, tube } from '../world/geometry.js';
import { buildHumanBase, dress, Human, humanMaterial, SKINS, HAIRS } from './humanRig.js';
import { Bike } from './bikeModel.js';

let base = null, mat = null;
const body = (look) => { base ||= buildHumanBase(0.027, { coat: true, pack: false }); mat ||= humanMaterial(); return new Human(dress(base, look), mat); };

/** Moto de la policía. Frente = +X, origen en el suelo. */
function motoGeometry() {
  const W = 0xf2f4f6, B = 0x16367c, D = 0x15171b, Y = 0xd7e021, g = [], wheel = (x) => [paint(new THREE.TorusGeometry(0.255, 0.065, 8, 22).translate(x, 0.32, 0), D), paint(new THREE.CylinderGeometry(0.17, 0.17, 0.05, 16).rotateX(Math.PI / 2).translate(x, 0.32, 0), 0x9aa0a6)];
  g.push(...wheel(-0.70), ...wheel(0.76), box(0.62, 0.34, 0.30, 0.02, 0.50, 0, D), box(0.52, 0.24, 0.34, 0.18, 0.80, 0, W), box(0.70, 0.10, 0.30, -0.36, 0.79, 0, D), box(0.46, 0.16, 0.26, -0.62, 0.68, 0, W));
  g.push(box(0.26, 0.40, 0.42, 0.60, 0.86, 0, W, [0, 0, 0.35]), box(0.03, 0.40, 0.36, 0.55, 1.20, 0, 0x8fb4c8, [0, 0, 0.45]), ball(0.085, 0.735, 0.86, 0, 0xf6f8ff, 0.5, 0.9, 1.3, 10));
  for (const s of [-1, 1]) g.push(tube([0.76, 0.32, s * 0.09], [0.52, 0.98, s * 0.10], 0.026, 0x9aa0a6, 8), box(0.42, 0.30, 0.17, -0.70, 0.64, s * 0.27, W), box(0.36, 0.07, 0.012, -0.70, 0.66, s * 0.361, B), box(0.36, 0.05, 0.012, -0.70, 0.59, s * 0.361, Y), box(0.40, 0.07, 0.012, 0.18, 0.80, s * 0.176, B), pipe([[0.50, 1.02, s * 0.06], [0.46, 1.08, s * 0.20], [0.38, 1.06, s * 0.36]], 0.017, D, 8, 6));
  g.push(box(0.30, 0.26, 0.36, -0.92, 0.95, 0, W), box(0.012, 0.07, 0.30, -1.076, 0.95, 0, B), box(0.03, 0.08, 0.16, -1.02, 0.72, 0, 0x8a0f14), tube([-0.95, 1.0, 0.16], [-0.95, 1.32, 0.16], 0.012, D, 6));
  return merge(g);
}
let motoGeo = null, motoMat = null;
const REST = { saddle: [-0.30, 0.80, 0], handR: [0.40, 1.07, 0.33], handL: [0.40, 1.07, -0.33], pedalR: [0.02, 0.34, 0.20], pedalL: [0.02, 0.34, -0.20] };

/** Cartel con el nombre sobre la cabeza. Es una malla (no un Sprite) para que siga el relieve del terreno. */
function nameTag(name, color) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d'); g.font = '800 38px "Avenir Next", "Segoe UI", Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 9; g.lineJoin = 'round'; g.strokeStyle = 'rgba(12,10,20,.85)'; g.strokeText(name, 128, 33); g.fillStyle = color; g.fillText(name, 128, 33);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const m = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.375), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false })); m.renderOrder = 5; return m;
}

export class Rival {
  /** kind: 'bike' (ciclista) o 'police'. */
  constructor(scene, city, { kind = 'bike', name = '', color = '#fff', seed = 1 } = {}) {
    Object.assign(this, { scene, city, kind, name, color, x: 0, z: 0, y: 0, h: 0, v: 0, s: 0, side: 0, lean: 0, cadence: 0, stuck: 0, t: seed * 3.7, on: false, frame: seed });
    this.contact = {}; for (const k in REST) this.contact[k] = new THREE.Vector3();
    if (kind === 'police') {
      motoGeo ||= motoGeometry(); motoMat ||= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.2 });
      this.root = new THREE.Group(); this.tilt = new THREE.Group(); this.root.add(this.tilt); const m = new THREE.Mesh(motoGeo, motoMat); m.castShadow = m.receiveShadow = true; this.tilt.add(m);
      this.lamps = [[-0.95, 1.36, 0.16], [0.62, 1.10, 0.20], [0.62, 1.10, -0.20]].map((p) => { const l = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), new THREE.MeshBasicMaterial({ color: 0x2244ff })); l.position.set(...p); this.tilt.add(l); return l; });
      this.human = body({ seed, skin: SKINS[seed % SKINS.length], hair: 0x1b1512, top: 0x1a2c5c, stripe: 0xd7e021, legs: 0x141c33, shoes: 0x111216 });
      const helmet = new THREE.Mesh(merge([ball(0.135, 0.015, 0.075, 0, 0xf2f4f6, 1.05, 1.05, 0.95, 14), box(0.05, 0.08, 0.19, 0.125, 0.07, 0, 0x10131a)]), motoMat); helmet.castShadow = true; this.human.b.head.add(helmet);
    } else {
      this.bike = new Bike(seed % 2 ? 'electric' : 'mechanical', { light: false }); this.root = this.bike.root;
      this.human = body({ seed, skin: SKINS[seed % SKINS.length], hair: HAIRS[seed % HAIRS.length], top: new THREE.Color(color).getHex(), legs: 0x24304a, shoes: 0xe6e3dc, shortSleeves: seed % 3 === 0 });
      this.tag = nameTag(name, color); scene.add(this.tag);
    }
    scene.add(this.root, this.human.root); this.show(false);
  }
  show(on) { this.on = on; this.root.visible = this.human.root.visible = on; if (this.tag) this.tag.visible = on; }
  put(x, z, h) { Object.assign(this, { x, z, h, v: 0, s: 0, side: 0, stuck: 0 }); this.y = this.city.heightAt(x, z); this.show(true); }

  /** Avanza por `path` ([{x,z,s}], s creciente en metros) a la velocidad pedida, sorteando coches. Devuelve los metros que quedan. */
  follow(dt, path, want, cars, lane = 0.7) {
    const n = path.length; if (n < 2) { this.v = damp(this.v, 0, 3, dt); return 0; }
    let i = this.i || 1; if (i >= n || path[i - 1].s > this.s) i = 1; while (i < n - 1 && path[i].s < this.s) i++; this.i = i;
    // proyección sobre el tramo actual y el siguiente para no perder la línea
    for (let k = i; k < Math.min(n, i + 3); k++) { const a = path[k - 1], b = path[k], L = b.s - a.s || 1, t = clamp(((this.x - a.x) * (b.x - a.x) + (this.z - a.z) * (b.z - a.z)) / (L * L), 0, 1), s = a.s + t * L; if (s > this.s && s < this.s + 6 && Math.hypot(a.x + (b.x - a.x) * t - this.x, a.z + (b.z - a.z) * t - this.z) < 4) this.s = s; }
    const look = 2.6 + this.v * 0.55, at = (d) => { const s = Math.min(this.s + d, path[n - 1].s); let k = i; while (k < n - 1 && path[k].s < s) k++; const a = path[k - 1], b = path[k], L = b.s - a.s || 1, t = clamp((s - a.s) / L, 0, 1); return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, tx: (b.x - a.x) / L, tz: (b.z - a.z) / L }; };
    const hx = Math.cos(this.h), hz = -Math.sin(this.h); let dodge = 0, near = 12;
    for (const c of cars) if (c.on && Math.abs(c.x - this.x) < 20 && Math.abs(c.z - this.z) < 20) { const dx = c.x - this.x, dz = c.z - this.z, f = dx * hx + dz * hz - c.kind.half, l = -dx * hz + dz * hx; if (f > -2 * c.kind.half - 1 && f < near && Math.abs(l) < c.kind.w + 0.95) { near = f; dodge = (l >= 0 ? -1 : 1) * (c.kind.w + 1.05 - Math.abs(l)); } }
    this.side = damp(this.side, clamp((dodge ? this.side + dodge : lane), -3.2, 3.2), dodge ? 2.6 : 1.1, dt);
    const p = at(look), far = at(look + 5), gx = p.x - p.tz * this.side, gz = p.z + p.tx * this.side, turn = wrapAngle(Math.atan2(-(gz - this.z), gx - this.x) - this.h), bend = 1 - clamp(far.tx * hx + far.tz * hz, 0, 1);
    const v = want * (1 - clamp(bend * 0.62 + Math.abs(turn) * 0.28, 0, 0.62)); this.v += clamp(v - this.v, -5.5 * dt, (this.kind === 'police' ? 3.4 : 1.7) * dt);
    const rate = clamp(turn * 3.4, -2.4, 2.4) * clamp(this.v / 3, 0.25, 1); this.h = wrapAngle(this.h + rate * dt); this.lean = damp(this.lean, clamp(-Math.atan((this.v * rate) / BIKE.gravity), -0.55, 0.55), 6, dt);
    const ox = this.x, oz = this.z; this.x += Math.cos(this.h) * this.v * dt; this.z -= Math.sin(this.h) * this.v * dt; const q = { x: this.x, z: this.z }; this.city.collide(q, 0.32); this.x = q.x; this.z = q.z;
    for (const c of cars) if (c.on && Math.abs(c.x - this.x) < 8 && Math.abs(c.z - this.z) < 8) { const cx = Math.cos(c.h), cz = -Math.sin(c.h), dx = this.x - c.x, dz = this.z - c.z, f = dx * cx + dz * cz, l = -dx * cz + dz * cx, a = c.kind.half + 0.3, b = c.kind.w + 0.3; if (Math.abs(f) < a && Math.abs(l) < b) { if (b - Math.abs(l) < a - Math.abs(f)) { const d = (b - Math.abs(l)) * Math.sign(l || 1); this.x -= cz * d; this.z += cx * d; } else { const d = (a - Math.abs(f)) * Math.sign(f || 1); this.x += cx * d; this.z += cz * d; } this.v = Math.min(this.v, 2.5); } }
    // atascado: se recoloca sobre la línea, un poco más adelante
    this.stuck = Math.hypot(this.x - ox, this.z - oz) < want * dt * 0.18 && want > 1 ? this.stuck + dt : Math.max(0, this.stuck - dt * 2); if (this.stuck > 1.6) { const k = at(5); this.x = k.x; this.z = k.z; this.h = Math.atan2(-k.tz, k.tx); this.s = Math.min(this.s + 5, path[n - 1].s); this.stuck = 0; this.side = 0; }
    return path[n - 1].s - this.s;
  }
  stop(dt) { this.v = damp(this.v, 0, 4, dt); this.lean = damp(this.lean, 0, 4, dt); }

  draw(dt, camera) {
    if (!this.on) return; this.t += dt; this.frame++; const d = Math.hypot(this.x - state.player.x, this.z - state.player.z), vis = d < 170; this.root.visible = this.human.root.visible = vis; if (this.tag) this.tag.visible = vis && d < 90; if (!vis) return;
    this.y = damp(this.y, this.city.heightAt(this.x, this.z), 14, dt); this.root.position.set(this.x, this.y, this.z); this.root.rotation.y = this.h;
    if (this.kind === 'police') { this.tilt.rotation.x = this.lean; const f = Math.floor(this.t * 9) % 4; this.lamps.forEach((l, i) => l.material.color.setRGB(...((f < 2) === !!(i % 2) && this.siren !== false ? [0.6, 1.8, 14] : [0.02, 0.05, 0.4]))); }
    else { this.cadence = damp(this.cadence, this.v > 0.8 ? clamp(2.4 + this.v * 0.92, 2.4, 9.8) : 0, 5, dt); this.bike.animate(dt, this.v, this.cadence, this.lean * -0.4, this.lean, state.night, false); }
    const H = this.human; H.root.position.copy(this.root.position); H.root.rotation.set(0, this.h, 0); H.root.rotateX(this.lean); H.mesh.castShadow = d < 45;
    if (d < 45 || this.frame % 3 === 0) { H.root.updateMatrixWorld(true); if (this.bike) this.bike.contacts(H.mesh, this.contact); else for (const k in REST) this.contact[k].set(...REST[k]); H.ride(this.contact, this.lean, 0, 0); }
    if (this.tag) { this.tag.position.set(this.x, this.y + 2.15 + d * 0.012, this.z); this.tag.quaternion.copy(camera.quaternion); this.tag.scale.setScalar(clamp(d / 14, 0.75, 4)); }
  }
}
