// [Dev A] Persona articulada: malla orgánica generada desde un campo de distancias, con esqueleto, ropa y animación procedural.
// Convención: frente = +X, derecha = +Z, origen en el suelo entre los pies.
import * as THREE from 'three';
import { clamp, lerp, rng } from '../core/config.js';

const J = { // articulaciones en pose de reposo
  hips: [0, 0.96, 0], spine: [0, 1.10, 0], chest: [0, 1.28, 0], neck: [0, 1.50, 0], head: [0.01, 1.57, 0],
  armR: [0, 1.43, 0.185], foreR: [0, 1.201, 0.346], handR: [0, 0.992, 0.492], armL: [0, 1.43, -0.185], foreL: [0, 1.201, -0.346], handL: [0, 0.992, -0.492],
  thighR: [0, 0.92, 0.095], shinR: [0.012, 0.50, 0.103], footR: [0, 0.085, 0.108], thighL: [0, 0.92, -0.095], shinL: [0.012, 0.50, -0.103], footL: [0, 0.085, -0.108],
};
const PARENT = { spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck', armR: 'chest', foreR: 'armR', handR: 'foreR', armL: 'chest', foreL: 'armL', handL: 'foreL', thighR: 'hips', shinR: 'thighR', footR: 'shinR', thighL: 'hips', shinL: 'thighL', footL: 'shinL' };
const NAMES = Object.keys(J);
const END = { hips: [0, 1.08, 0], spine: [0, 1.26, 0], chest: [0, 1.46, 0], neck: [0.01, 1.57, 0], head: [0.02, 1.74, 0], handR: [0.01, 0.86, 0.58], handL: [0.01, 0.86, -0.58], footR: [0.15, 0.035, 0.115], footL: [0.15, 0.035, -0.115] };
const boneEnd = (n) => END[n] || J[NAMES.find((k) => PARENT[k] === n)];

// ---------------------------------------------------------------- Campo de distancias
const cone = (px, py, pz, a, b, ra, rb, sx = 1) => {
  const bx = (b[0] - a[0]) * sx, by = b[1] - a[1], bz = b[2] - a[2], qx = (px - a[0]) * sx, qy = py - a[1], qz = pz - a[2];
  const t = clamp((qx * bx + qy * by + qz * bz) / (bx * bx + by * by + bz * bz), 0, 1);
  return Math.hypot(qx - bx * t, qy - by * t, qz - bz * t) - (ra + (rb - ra) * t);
};
const ell = (px, py, pz, c, r) => { const x = (px - c[0]) / r[0], y = (py - c[1]) / r[1], z = (pz - c[2]) / r[2], k = Math.hypot(x, y, z); return (k - 1) * Math.min(...r); };
const smin = (a, b, k) => { const h = Math.max(0, k - Math.abs(a - b)) / k; return Math.min(a, b) - h * h * k * 0.25; };

function body(x, y, z, opt) {
  let t = cone(x, y, z, [0, 0.96, -0.062], [0, 0.96, 0.062], 0.118, 0.118, 1.02);
  t = smin(t, cone(x, y, z, [0.004, 1.12, -0.055], [0.004, 1.12, 0.055], 0.112, 0.112, 1.12), 0.10);
  t = smin(t, cone(x, y, z, [0, 1.30, -0.082], [0, 1.30, 0.082], 0.126, 0.126, 1.14), 0.10);
  t = smin(t, cone(x, y, z, [-0.006, 1.42, -0.135], [-0.006, 1.42, 0.135], 0.068, 0.068), 0.09);
  if (opt.coat) t = smin(t, cone(x, y, z, [0, 0.99, -0.07], [0, 0.99, 0.07], 0.128, 0.128, 0.98), 0.05); // bajo de la sudadera
  if (opt.hood) t = smin(t, ell(x, y, z, [-0.095, 1.485, 0], [0.062, 0.062, 0.098]), 0.035);
  if (opt.pack) t = Math.min(t, Math.hypot(Math.max(0, Math.abs(x + 0.19) - 0.055), Math.max(0, Math.abs(y - 1.27) - 0.165), Math.max(0, Math.abs(z) - 0.105)) - 0.035);
  t = smin(t, cone(x, y, z, [-0.012, 1.45, 0], [0.004, 1.56, 0], 0.056, 0.05), 0.045);
  let h = ell(x, y, z, [0.012, 1.665, 0], [0.098, 0.118, 0.077]);
  h = smin(h, ell(x, y, z, [0.036, 1.60, 0], [0.066, 0.064, 0.054]), 0.05);
  h = smin(h, ell(x, y, z, [0.107, 1.642, 0], [0.018, 0.024, 0.0125]), 0.018); // nariz
  h = smin(h, ell(x, y, z, [0.092, 1.603, 0], [0.012, 0.010, 0.022]), 0.012); // boca
  h = smin(h, ell(x, y, z, [0.004, 1.648, Math.sign(z) * 0.079], [0.020, 0.030, 0.010]), 0.010); // orejas
  h = smin(h, ell(x, y, z, [-0.016, 1.690, 0], [0.104 + (opt.bun ? 0.014 : 0), 0.110, 0.084]), 0.012); // pelo
  if (opt.bun) h = smin(h, ell(x, y, z, [-0.125, 1.70, 0], [0.045, 0.05, 0.045]), 0.02);
  t = smin(t, h, 0.028);
  const s = z >= 0 ? 'R' : 'L', zz = Math.abs(z), k = opt.slim ? 0.92 : 1;
  const A = [0, 1.425, 0.178], E = [0, 1.201, 0.346], W = [0, 0.992, 0.492];
  let a = cone(x, y, zz, A, E, 0.059 * k, 0.047 * k); a = smin(a, cone(x, y, zz, E, W, 0.046 * k, opt.coat ? 0.040 : 0.029), 0.02);
  if (opt.coat) a = Math.min(a, cone(x, y, zz, [0, 1.012, 0.478], [0, 0.985, 0.497], 0.036, 0.036)); // puño
  let m = cone(x, y, zz, [0.002, 0.968, 0.508], [0.004, 0.900, 0.555], 0.028, 0.030, 0.86); m = smin(m, cone(x, y, zz, [0.006, 0.900, 0.556], [0.022, 0.836, 0.588], 0.0235, 0.0165, 0.9), 0.012); m = smin(m, cone(x, y, zz, [0.018, 0.938, 0.528], [0.052, 0.888, 0.545], 0.014, 0.011), 0.012);
  a = smin(a, m, 0.012); t = smin(t, a, 0.035);
  let l = cone(x, y, zz, [-0.004, 0.915, 0.088], [0.012, 0.50, 0.103], 0.086 * k, 0.059); l = smin(l, cone(x, y, zz, [0.008, 0.50, 0.103], [-0.004, 0.13, 0.108], 0.058, opt.flare ? 0.056 : 0.043), 0.03);
  l = smin(l, ell(x, y, zz, [-0.022, 0.385, 0.105], [0.05, 0.10, 0.048]), 0.03);
  let f = cone(x, y, zz, [-0.045, 0.048, 0.108], [0.135, 0.040, 0.117], 0.045, 0.040); f = Math.max(f, -(y - 0.004)); f = smin(f, cone(x, y, zz, [-0.012, 0.06, 0.108], [0, 0.12, 0.108], 0.046, 0.043), 0.03);
  l = smin(l, f, 0.014); void s;
  return smin(t, l, 0.03);
}

/** Surface nets sobre la rejilla del campo. */
function polygonize(fn, lo, hi, r) {
  const n = lo.map((v, i) => Math.ceil((hi[i] - v) / r) + 1), [nx, ny, nz] = n, F = new Float32Array(nx * ny * nz), id = (i, j, k) => (k * ny + j) * nx + i;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) F[id(i, j, k)] = fn(lo[0] + i * r, lo[1] + j * r, lo[2] + k * r);
  const V = new Int32Array(F.length).fill(-1), pos = [], idx = [];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const c = []; for (let q = 0; q < 8; q++) c.push(F[id(i + (q & 1), j + ((q >> 1) & 1), k + (q >> 2))]);
    const neg = c.filter((v) => v < 0).length; if (!neg || neg === 8) continue;
    let sx = 0, sy = 0, sz = 0, m = 0;
    for (const [a, b] of E) if ((c[a] < 0) !== (c[b] < 0)) { const t = c[a] / (c[a] - c[b]); sx += lerp(a & 1, b & 1, t); sy += lerp((a >> 1) & 1, (b >> 1) & 1, t); sz += lerp(a >> 2, b >> 2, t); m++; }
    V[id(i, j, k)] = pos.length / 3; pos.push(lo[0] + (i + sx / m) * r, lo[1] + (j + sy / m) * r, lo[2] + (k + sz / m) * r);
  }
  const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; flip ? idx.push(a, c, b, a, d, c) : idx.push(a, b, c, a, c, d); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const o = F[id(i, j, k)] < 0;
    if (o !== F[id(i + 1, j, k)] < 0) quad(V[id(i, j - 1, k - 1)], V[id(i, j, k - 1)], V[id(i, j, k)], V[id(i, j - 1, k)], !o);
    if (o !== F[id(i, j + 1, k)] < 0) quad(V[id(i - 1, j, k - 1)], V[id(i - 1, j, k)], V[id(i, j, k)], V[id(i, j, k - 1)], !o);
    if (o !== F[id(i, j, k + 1)] < 0) quad(V[id(i - 1, j - 1, k)], V[id(i, j - 1, k)], V[id(i, j, k)], V[id(i - 1, j, k)], !o);
  }
  return { pos, idx };
}

const segDist = (p, a, b) => { const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], q = [p[0] - a[0], p[1] - a[1], p[2] - a[2]], t = clamp((q[0] * d[0] + q[1] * d[1] + q[2] * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2), 0, 1); return Math.hypot(q[0] - d[0] * t, q[1] - d[1] * t, q[2] - d[2] * t); };

/** Geometría base con pesos de piel y zona de cada vértice (0 piel, 1 pelo, 2 arriba, 3 pantalón, 4 zapatilla, 5 mochila, 6 suela). */
export function buildHumanBase(res = 0.016, opt = {}) {
  const fn = (x, y, z) => body(x, y, z, opt), { pos, idx } = polygonize(fn, [-0.32, -0.03, -0.66], [0.24, 1.86, 0.66], res);
  const n = pos.length / 3, nor = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), zone = new Uint8Array(n), e = 0.004;
  for (let i = 0; i < n; i++) {
    const p = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], [x, y, z] = p;
    const ds = NAMES.map((b, k) => [segDist(p, J[b], boneEnd(b)) - ({ hips: 0.10, spine: 0.10, chest: 0.12, head: 0.09, thighR: 0.07, thighL: 0.07, shinR: 0.05, shinL: 0.05 }[b] || 0.04), k])
      .filter(([, k]) => !(/R$/.test(NAMES[k]) && z < -0.01) && !(/L$/.test(NAMES[k]) && z > 0.01)).sort((a, b) => a[0] - b[0]);
    const near = NAMES[ds[0][1]]; let s = 0; const w = ds.slice(0, 4).map(([d]) => Math.exp(-(d - ds[0][0]) / 0.017)); w.forEach((v) => { s += v; });
    const packed = opt.pack && x < -0.128 && y > 1.06 && y < 1.48 && Math.abs(z) < 0.15;
    if (packed || (y > 1.50 && near === 'head')) { si[i * 4] = NAMES.indexOf(packed ? 'chest' : 'head'); sw[i * 4] = 1; } else w.forEach((v, q) => { si[i * 4 + q] = ds[q][1]; sw[i * 4 + q] = v / s; });
    const hair = near === 'head' && y > 1.585 && (x < -0.012 + (y - 1.62) * 0.35 || y > 1.728 - Math.max(0, x) * 0.12) && !(Math.abs(z) > 0.076 && x > -0.012 && y < 1.68);
    zone[i] = packed ? 5 : hair ? 1 : near === 'head' || (near === 'neck' && y > (opt.hood ? 1.515 : 1.495)) || near.startsWith('hand') ? 0 : near.startsWith('foot') && y < 0.125 ? (y < 0.022 ? 6 : 4) : near.startsWith('thigh') || near.startsWith('shin') || near.startsWith('foot') || (near === 'hips' && y < (opt.coat ? 0.885 : 0.985)) ? 3 : 2;
    let gx = fn(x + e, y, z) - fn(x - e, y, z), gy = fn(x, y + e, z) - fn(x, y - e, z), gz = fn(x, y, z + e) - fn(x, y, z - e);
    if (zone[i] === 2 || zone[i] === 3) { // arrugas de tejido
      const l = Math.hypot(gx, gy, gz) || 1, fold = zone[i] === 3 ? 0.20 : 0.17, bend = Math.exp(-(((y - 0.5) / 0.09) ** 2)) + Math.exp(-(((y - 0.15) / 0.07) ** 2)) + Math.exp(-(((y - 1.2) / 0.06) ** 2)) + 0.35;
      gy += l * fold * bend * Math.sin(y * 118 + Math.sin(z * 23 + x * 31) * 2.4 + x * 26); gx += l * fold * 0.5 * Math.sin(y * 47 + z * 61);
    }
    const l = Math.hypot(gx, gy, gz) || 1; nor[i * 3] = gx / l; nor[i * 3 + 1] = gy / l; nor[i * 3 + 2] = gz / l;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.6);
  g.userData.zone = zone;
  return g;
}

const c1 = new THREE.Color();
/** Comparte posición y pesos; solo cambia el color por zona. */
export function dress(base, look) {
  const g = new THREE.BufferGeometry(), z = base.userData.zone, p = base.attributes.position, a = new Float32Array(z.length * 3), R = rng(look.seed || 1);
  for (const k of ['position', 'normal', 'skinIndex', 'skinWeight']) g.setAttribute(k, base.attributes[k]);
  g.setIndex(base.index); g.boundingSphere = base.boundingSphere;
  const C = [look.skin, look.hair, look.top, look.legs, look.shoes, look.pack ?? 0x23262b, 0xe9e7e0];
  for (let i = 0; i < z.length; i++) {
    let k = z[i]; const x = p.getX(i), y = p.getY(i), zz = Math.abs(p.getZ(i));
    if (k === 2 && look.shortSleeves && zz > 0.30) k = 0;
    if (k === 3 && look.shorts && y < 0.56) k = 0;
    c1.set(C[k]); let v = 0.94 + R() * 0.12;
    if (k === 2 && look.stripe && y > 1.24 && y < 1.33 && zz < 0.2) c1.set(look.stripe);
    if (k === 2 && look.zip && x > 0.08 && zz < 0.009) v *= 0.4;
    if (k === 0 && y > 1.5) { if (y > 1.665 && y < 1.676 && zz > 0.016 && zz < 0.05 && x > 0.07) c1.set(look.hair); if (y > 1.596 && y < 1.608 && x > 0.085) c1.setRGB(c1.r * 0.82, c1.g * 0.55, c1.b * 0.55); }
    if (k === 3 && !look.shorts) v *= 1 + 0.12 * Math.max(0, x * 8);
    a[i * 3] = c1.r * v; a[i * 3 + 1] = c1.g * v; a[i * 3 + 2] = c1.b * v;
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

export const humanMaterial = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, envMapIntensity: 0.8 });

const V = () => new THREE.Vector3(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), v1 = V(), v2 = V(), v3 = V(), v4 = V();
export class Human {
  constructor(geometry, material, { eyes = false, scale = 1 } = {}) {
    this.root = new THREE.Group(); this.b = {};
    for (const n of NAMES) { const b = new THREE.Bone(); b.name = n; const p = PARENT[n]; b.position.set(...J[n]); if (p) { b.position.sub(v1.set(...J[p])); this.b[p].add(b); } this.b[n] = b; }
    this.mesh = new THREE.SkinnedMesh(geometry, material); this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.mesh.add(this.b.hips); this.mesh.bind(new THREE.Skeleton(NAMES.map((n) => this.b[n])));
    this.root.add(this.mesh); this.root.scale.setScalar(scale);
    if (eyes) for (const s of [-1, 1]) {
      const w = new THREE.Mesh(new THREE.SphereGeometry(0.0125, 12, 8), new THREE.MeshStandardMaterial({ color: 0xf4f1ec, roughness: 0.2 })), i = new THREE.Mesh(new THREE.SphereGeometry(0.0068, 10, 8), new THREE.MeshStandardMaterial({ color: 0x2a1a10, roughness: 0.1 }));
      w.position.set(0.079, 1.652 - J.head[1], s * 0.031); i.position.set(0.0072, 0, 0); w.add(i); this.b.head.add(w);
    }
    this.phase = 0; this.blend = 0;
  }

  /** Marcha: 0 quieto, 1 andar, 2 correr. dt avanza la fase según la velocidad real para que los pies no patinen. */
  walk(dt, speed, t) {
    const b = this.b, run = clamp((speed - 2.2) / 2.4, 0, 1), k = clamp(speed / 1.2, 0, 1), stride = lerp(1.42, 2.55, run); // metros por ciclo
    this.phase = (this.phase + (dt * speed) / stride) % 1;
    const a = this.phase * Math.PI * 2, leg = (o) => {
      const p = a + o, sw = Math.sin(p), lift = Math.max(0, Math.sin(p + 1.25));
      return { hip: (sw * lerp(0.42, 0.78, run) + lerp(0.02, 0.22, run)) * k, knee: -(0.08 + lift * lerp(0.95, 1.75, run)) * k, foot: (Math.max(0, -Math.sin(p + 0.5)) * -0.35 + 0.12 * lift) * k };
    };
    for (const [s, o] of [['R', 0], ['L', Math.PI]]) {
      const l = leg(o), sd = s === 'R' ? 1 : -1, sw = Math.sin(a + o + Math.PI) * lerp(0.42, 0.85, run) * k;
      b[`thigh${s}`].rotation.set(0, 0, l.hip); b[`shin${s}`].rotation.set(0, 0, l.knee); b[`foot${s}`].rotation.set(0, 0, l.foot - (l.hip + l.knee) * 0.35);
      b[`arm${s}`].rotation.set(sd * (0.50 - 0.02 * Math.sin(t * 1.6)), 0, sw); b[`fore${s}`].rotation.set(0, 0, lerp(0.22, 1.45, run) + Math.max(0, sw) * 0.35); b[`hand${s}`].rotation.set(0, 0, 0.1);
    }
    const br = Math.sin(t * 1.7) * 0.008;
    b.hips.position.y = J.hips[1] - k * lerp(0.018, 0.05, run) + Math.abs(Math.sin(a + 0.6)) * lerp(0.022, 0.065, run) * k;
    b.hips.position.x = 0; b.hips.rotation.set(Math.sin(a) * 0.035 * k, Math.sin(a) * 0.10 * k, -lerp(0.02, 0.10, run) * k);
    b.spine.rotation.set(-Math.sin(a) * 0.03 * k, -Math.sin(a) * 0.10 * k, -lerp(0, 0.09, run) + br); b.chest.rotation.set(0, -Math.sin(a) * 0.12 * k, br); b.neck.rotation.set(0, 0, lerp(0, 0.1, run)); b.head.rotation.set(0, Math.sin(a) * 0.09 * k + Math.sin(t * 0.37) * 0.12 * (1 - k), 0.02);
  }

  #aim(bone, rest, dir, parentQ, out) { qa.setFromUnitVectors(v3.copy(rest).normalize(), v4.copy(dir).normalize()); bone.quaternion.copy(qb.copy(parentQ).invert()).multiply(qa); return out.copy(qa); }
  /** IK de dos huesos en el espacio del personaje. */
  #ik(up, low, end, target, pole) {
    const b = this.b, root = this.mesh; b[up].parent.updateWorldMatrix(true, false);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), pm = new THREE.Matrix4().multiplyMatrices(inv, b[up].parent.matrixWorld), pq = new THREE.Quaternion().setFromRotationMatrix(pm);
    const p0 = v1.copy(b[up].position).applyMatrix4(pm).clone(), l1 = b[low].position.length(), l2 = b[end].position.length(), d = target.clone().sub(p0), D = clamp(d.length(), 0.05, (l1 + l2) * 0.9995);
    d.normalize(); const x = (l1 * l1 - l2 * l2 + D * D) / (2 * D), h = Math.sqrt(Math.max(0, l1 * l1 - x * x)), side = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
    const mid = p0.clone().addScaledVector(d, x).addScaledVector(side, h), tip = p0.clone().addScaledVector(d, D), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion();
    this.#aim(b[up], b[low].position, v2.copy(mid).sub(p0), pq, q1); this.#aim(b[low], b[end].position, v2.copy(tip).sub(mid), q1, q2);
    return q2;
  }

  /** Postura de ciclista. t: { saddle, handR, handL, pedalR, pedalL } en el espacio del personaje; stand 0..1 = de pie sobre pedales. */
  ride(t, lean, look, stand = 0) {
    const b = this.b;
    b.hips.position.set(t.saddle.x + stand * 0.16, t.saddle.y + 0.085 + stand * 0.13, 0); b.hips.rotation.set(0, 0, -0.30 - stand * 0.2);
    b.spine.rotation.set(0, 0, -0.16 - stand * 0.08); b.chest.rotation.set(lean * 0.15, 0, -0.04); b.neck.rotation.set(0, look * 0.4, 0.22 + stand * 0.12); b.head.rotation.set(-lean * 0.35, look * 0.6, 0.26 + stand * 0.12);
    this.root.updateWorldMatrix(true, false); b.hips.updateMatrixWorld(true);
    for (const s of ['R', 'L']) {
      const sd = s === 'R' ? 1 : -1;
      const qf = this.#ik(`thigh${s}`, `shin${s}`, `foot${s}`, t[`pedal${s}`].clone().add(v1.set(-0.075, 0.092, 0)), new THREE.Vector3(1, 0.25, sd * 0.10));
      b[`foot${s}`].quaternion.copy(qf).invert(); b[`foot${s}`].rotateZ(-0.12);
      this.#ik(`arm${s}`, `fore${s}`, `hand${s}`, t[`hand${s}`].clone().add(v1.set(-0.055, 0.045, sd * 0.01)), new THREE.Vector3(-0.35, -0.7, sd * 0.75));
      b[`hand${s}`].rotation.set(sd * 0.25, 0, 0.35);
    }
  }
}

export const SKINS = [0xe3b28f, 0xd49c78, 0xb87b55, 0x8c5a3c, 0xefc6a6, 0x6d432b];
export const HAIRS = [0x1b1512, 0x2e2018, 0x4a3222, 0x7d5a35, 0x9b9b98, 0xb98d4f, 0x5a2b1a];
export function randomLook(seed) {
  const R = rng(seed), pick = (a) => a[(R() * a.length) | 0];
  return { seed, skin: pick(SKINS), hair: pick(HAIRS), top: pick([0x23314a, 0x8c2f2b, 0x2b2c30, 0xd8d3c6, 0x4a5a40, 0x7c6a52, 0xb98a2f, 0x35606e, 0x5b3a5e, 0xc8c9cc, 0x9c4a2a]), legs: pick([0x24304a, 0x2c3a58, 0x1d1e21, 0x5a5448, 0x3a3d42, 0x8a7a5f]), shoes: pick([0xe6e3dc, 0x1c1c1f, 0x6a4a30, 0xb23a34]), shortSleeves: R() < 0.35, shorts: R() < 0.14, zip: R() < 0.4, stripe: R() < 0.15 ? 0xe9e5da : null };
}
