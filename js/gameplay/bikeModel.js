// [Dev A] Bicicleta Bicing mecánica y eléctrica. Frente = +X, origen en el suelo bajo el centro.
// API para Dev B: bikeInstanceGeometry('mechanical'|'electric') para aparcarlas en los anclajes.
import * as THREE from 'three';
import { paint, merge, box, tube, pipe, ball } from '../world/geometry.js';
import { BIKE } from '../core/config.js';

const RED = 0xd0121b, WHITE = 0xf1f1ee, BLACK = 0x141517, GREY = 0x8c9196, R = BIKE.wheelRadius;
export const AXLE = { rear: [-0.53, R, 0], front: [0.59, R, 0], bb: [-0.08, 0.285, 0] };
const HEAD_LOW = [0.405, 0.70, 0], HEAD_TOP = [0.325, 0.985, 0], CRANK = 0.165, PZ = 0.135;

function wheel(electric, rear, lod) {
  const g = [paint(new THREE.TorusGeometry(R - 0.022, 0.024, lod ? 6 : 10, lod ? 20 : 44), BLACK), paint(new THREE.TorusGeometry(R - 0.052, 0.012, lod ? 4 : 8, lod ? 18 : 40), GREY)];
  const hub = electric && !rear ? 0.082 : 0.034;
  g.push(paint(new THREE.CylinderGeometry(hub, hub, 0.085, lod ? 10 : 18).rotateX(Math.PI / 2), electric && !rear ? 0x2a2c30 : GREY));
  const n = lod ? 8 : 28;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, b = a + (i % 2 ? 0.28 : -0.28), s = i % 4 < 2 ? 0.03 : -0.03;
    g.push(tube([Math.cos(b) * hub, Math.sin(b) * hub, s], [Math.cos(a) * (R - 0.055), Math.sin(a) * (R - 0.055), 0], lod ? 0.0022 : 0.0013, 0xc9ccd0, 3));
  }
  return merge(g);
}
function fender(cx, a0, a1, color) {
  const s = [], r = R + 0.024, n = 18, pos = [], add = (...p) => pos.push(...p);
  for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; s.push([cx + Math.cos(a) * r, R + Math.sin(a) * r, Math.cos(a), Math.sin(a)]); }
  const prof = [[-0.034, -0.012], [-0.02, 0.006], [0.02, 0.006], [0.034, -0.012]];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
    const P = (q, m) => [s[q][0] + s[q][2] * prof[m][1], s[q][1] + s[q][3] * prof[m][1], prof[m][0]], a = P(i, k), b = P(i, k + 1), c = P(i + 1, k + 1), d = P(i + 1, k);
    add(...a, ...b, ...c, ...a, ...c, ...d, ...a, ...c, ...b, ...a, ...d, ...c);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2)); g.computeVertexNormals();
  return paint(g, color);
}

function frameParts(electric, lod) {
  const seg = lod ? 6 : 14, g = [], A = electric ? WHITE : RED;
  // cuadro monotubo abierto, característico del Bicing
  g.push(pipe([[0.385, 0.80, 0], [0.27, 0.62, 0], [0.09, 0.42, 0], AXLE.bb, [-0.17, 0.30, 0]], electric ? 0.047 : 0.041, RED, lod ? 10 : 30, seg));
  if (electric) g.push(pipe([[0.32, 0.735, 0], [0.20, 0.565, 0], [0.05, 0.40, 0]], 0.0515, 0x202226, lod ? 6 : 18, seg)); // batería integrada
  g.push(tube(AXLE.bb, [-0.205, 0.70, 0], 0.028, RED, seg), tube([-0.205, 0.70, 0], [-0.262, 0.905, 0], 0.0165, 0xb9bdc2, seg), tube([-0.196, 0.665, 0], [-0.208, 0.715, 0], 0.034, BLACK, seg));
  for (const s of [-1, 1]) g.push(tube([-0.13, 0.30, s * 0.035], [-0.53, R, s * 0.062], 0.0165, RED, seg), tube([-0.19, 0.61, s * 0.026], [-0.53, R, s * 0.062], 0.0125, RED, seg));
  g.push(tube(HEAD_LOW, HEAD_TOP, 0.033, RED, seg));
  g.push(box(0.36, 0.115, 0.035, -0.30, 0.325, 0.062, BLACK, [0, 0, -0.08]), paint(new THREE.CylinderGeometry(0.088, 0.088, 0.03, lod ? 10 : 24).rotateX(Math.PI / 2).translate(-0.08, 0.285, 0.062), BLACK)); // cubrecadena
  g.push(ball(0.125, -0.295, 0.945, 0, BLACK, 1.0, 0.36, 0.86, lod ? 8 : 16), ball(0.075, -0.175, 0.952, 0, BLACK, 1.35, 0.42, 0.52, lod ? 8 : 14)); // sillín
  g.push(fender(-0.53, 0.35, 3.05, A), box(0.015, 0.05, 0.075, -0.905, 0.50, 0, 0x5c0a0d), box(0.02, 0.15, 0.13, -0.87, 0.60, 0, A));
  for (const s of [-1, 1]) g.push(tube([-0.53, R, s * 0.07], [-0.84, 0.545, s * 0.03], 0.006, GREY, 5));
  g.push(tube([-0.40, 0.29, -0.07], [-0.52, 0.03, -0.17], 0.011, BLACK, 6)); // pata de cabra
  return g;
}
function steerParts(electric, lod) { // coordenadas globales; se recolocan sobre el eje de dirección
  const seg = lod ? 6 : 12, g = [], A = electric ? WHITE : RED;
  for (const s of [-1, 1]) g.push(pipe([[0.415, 0.665, s * 0.052], [0.47, 0.54, s * 0.055], [0.59, R, s * 0.057]], 0.0165, electric ? 0x2a2c30 : RED, lod ? 5 : 12, seg));
  g.push(box(0.05, 0.035, 0.13, 0.412, 0.675, 0, electric ? 0x2a2c30 : RED), tube(HEAD_TOP, [0.297, 1.085, 0], 0.017, 0xb9bdc2, seg));
  g.push(pipe([[0.19, 1.115, -0.315], [0.235, 1.12, -0.21], [0.297, 1.088, -0.07], [0.297, 1.088, 0.07], [0.235, 1.12, 0.21], [0.19, 1.115, 0.315]], 0.0125, BLACK, lod ? 10 : 26, seg));
  for (const s of [-1, 1]) g.push(tube([0.188, 1.115, s * 0.335], [0.226, 1.12, s * 0.225], 0.0185, 0x232427, seg), pipe([[0.262, 1.108, s * 0.18], [0.305, 1.085, s * 0.22], [0.27, 1.082, s * 0.31]], 0.005, GREY, 8, 5));
  g.push(ball(0.026, 0.262, 1.137, -0.15, 0xc9ccd0, 1, 0.7, 1, 10));
  // cesta delantera con logotipo y tubo de anclaje
  const bx = 0.545, by = 0.885, W = 0.36, D = 0.27, H = 0.21, BC = electric ? 0x2a2c30 : 0x35383d;
  g.push(box(D, 0.018, W, bx, by - H / 2, 0, BC));
  for (const s of [-1, 1]) {
    g.push(box(D + 0.03, 0.022, 0.022, bx, by + H / 2, s * W / 2, BC), box(0.022, 0.022, W, bx + s * D / 2, by + H / 2, 0, BC));
    for (let i = 0; i < (lod ? 4 : 9); i++) g.push(box(0.008, H, 0.008, bx - D / 2 + (D * i) / (lod ? 3 : 8), by, s * W / 2, BC));
    for (let i = 0; i < (lod ? 5 : 12); i++) g.push(box(0.008, H, 0.008, bx + s * D / 2, by, -W / 2 + (W * i) / (lod ? 4 : 11), BC));
    if (!lod) for (const y of [-0.05, 0.03]) g.push(box(D, 0.007, 0.007, bx, by + y, s * W / 2, BC), box(0.007, 0.007, W, bx + s * D / 2, by + y, 0, BC));
  }
  g.push(box(0.012, 0.115, 0.25, bx + D / 2 + 0.012, by + 0.005, 0, electric ? WHITE : RED), box(0.014, 0.03, 0.15, bx + D / 2 + 0.013, by + 0.01, 0, electric ? RED : WHITE));
  g.push(tube([0.385, 0.80, 0], [bx - D / 2, by - 0.06, 0], 0.013, BC, 6), box(0.07, 0.055, 0.075, 0.50, 0.735, 0, BLACK), fender(0.59, 0.15, 2.45, A));
  return g;
}
const crankParts = () => {
  const g = [paint(new THREE.CylinderGeometry(0.072, 0.072, 0.006, 24).rotateX(Math.PI / 2).translate(0, 0, 0.045), GREY), tube([0, 0, -0.08], [0, 0, 0.08], 0.014, GREY, 10)];
  for (const s of [-1, 1]) g.push(tube([0, 0, s * 0.075], [s * CRANK, 0, s * 0.09], 0.0105, GREY, 8));
  return g;
};
const pedal = () => merge([box(0.095, 0.022, 0.085, 0, 0, 0, 0x1d1e21), box(0.012, 0.024, 0.02, 0.046, 0, 0, 0xffa31a)]);

const matBike = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.18, clearcoat: 0.55, clearcoatRoughness: 0.2 });
/** Material compartido por todas las bicis aparcadas y en uso. */
export const bikeMaterial = () => matBike;

/** Bici fusionada y ligera para InstancedMesh (~2.000 triángulos). */
export function bikeInstanceGeometry(type) {
  const e = type === 'electric', w = (p, rear) => wheel(e, rear, true).translate(...p), g = [...frameParts(e, true), ...steerParts(e, true), w(AXLE.rear, true), w(AXLE.front, false)];
  for (const c of crankParts()) g.push(c.translate(...AXLE.bb));
  for (const s of [-1, 1]) g.push(box(0.095, 0.022, 0.085, AXLE.bb[0] + s * CRANK, AXLE.bb[1], s * PZ, 0x1d1e21));
  return merge(g);
}

export class Bike {
  constructor(type, { light = true } = {}) { // light: foco real del faro, solo en la bici del jugador
    this.type = type; const e = type === 'electric', M = matBike, mk = (g, p) => { const m = new THREE.Mesh(g, M); m.castShadow = m.receiveShadow = true; p.add(m); return m; };
    this.root = new THREE.Group(); this.lean = new THREE.Group(); this.root.add(this.lean);
    mk(merge(frameParts(e, false)), this.lean);
    // eje de dirección inclinado según el tubo de dirección
    const axis = new THREE.Vector3(HEAD_TOP[0] - HEAD_LOW[0], HEAD_TOP[1] - HEAD_LOW[1], 0).normalize(), pivot = new THREE.Group();
    pivot.position.set(...HEAD_LOW); pivot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis); this.lean.add(pivot);
    this.steer = new THREE.Group(); pivot.add(this.steer);
    const local = new THREE.Group(); local.quaternion.copy(pivot.quaternion).invert(); local.position.set(...HEAD_LOW).negate().applyQuaternion(local.quaternion); this.steer.add(local); this.steerLocal = local;
    mk(merge(steerParts(e, false)), local);
    this.wheelF = mk(wheel(e, false, false), local); this.wheelF.position.set(...AXLE.front);
    this.wheelR = mk(wheel(e, true, false), this.lean); this.wheelR.position.set(...AXLE.rear);
    this.crank = new THREE.Group(); this.crank.position.set(...AXLE.bb); this.lean.add(this.crank); mk(merge(crankParts()), this.crank);
    this.pedals = [1, -1].map((s) => { const p = mk(pedal(), this.crank); p.position.set(s * CRANK, 0, s * PZ); return p; });
    this.grips = [1, -1].map((s) => { const o = new THREE.Object3D(); o.position.set(0.205, 1.118, s * 0.28); local.add(o); return o; });
    this.saddle = new THREE.Vector3(-0.27, 0.975, 0);
    this.front = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4dc, emissiveIntensity: 1.5 }); this.rear = new THREE.MeshStandardMaterial({ color: 0x7a0b10, emissive: 0xff1418, emissiveIntensity: 1.5 });
    const lf = new THREE.Mesh(new THREE.SphereGeometry(0.024, 12, 8), this.front); lf.position.set(0.54, 0.735, 0); local.add(lf);
    const lr = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.04, 0.066), this.rear); lr.position.set(-0.914, 0.50, 0); this.lean.add(lr);
    this.beam = new THREE.SpotLight(0xfff1d6, 0, 26, 0.42, 0.6, 1.3); this.beam.position.set(0.56, 0.735, 0); this.beam.target.position.set(7, 0, 0); if (light) local.add(this.beam, this.beam.target);
    this.angle = 0; this.spin = 0;
  }
  /** Avanza las piezas móviles. cadence en rad/s; steer y lean en radianes. */
  animate(dt, speed, cadence, steer, lean, night, braking) {
    this.spin -= (speed * dt) / R; this.angle -= cadence * dt;
    this.wheelF.rotation.z = this.wheelR.rotation.z = this.spin;
    this.crank.rotation.z = this.angle; for (const p of this.pedals) p.rotation.z = -this.angle;
    this.steer.rotation.y = steer; this.lean.rotation.x = lean;
    this.front.emissiveIntensity = 1.5 + night * 8; this.rear.emissiveIntensity = braking ? 9 : 1.6 + night * 3; this.beam.intensity = night * 60;
  }
  /** Puntos de contacto en coordenadas del espacio `space` (Object3D). */
  contacts(space, out) {
    this.root.updateMatrixWorld(true);
    const L = (o, v) => space.worldToLocal(o.getWorldPosition(v));
    L(this.pedals[0], out.pedalR); L(this.pedals[1], out.pedalL); L(this.grips[0], out.handR); L(this.grips[1], out.handL);
    space.worldToLocal(this.lean.localToWorld(out.saddle.copy(this.saddle)));
    return out;
  }
  dispose() { this.root.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); this.front.dispose(); this.rear.dispose(); this.beam.dispose(); this.root.removeFromParent(); }
}
