// [Dev A] Modelos 3D de vehículos: turismos, taxi de Barcelona y autobús TMB. Frente = +X.
import * as THREE from 'three';
import { paint, merge, box, tube, ball } from '../world/geometry.js';

const DARK = 0x14161a, GLASS = 0x0c1014, CHROME = 0xb9bdc2;

function wheel(x, z, r, w) {
  const s = Math.sign(z), g = [];
  g.push(paint(new THREE.CylinderGeometry(r, r, w, 22).rotateX(Math.PI / 2).translate(x, r, z), 0x111113));
  g.push(paint(new THREE.CylinderGeometry(r * 0.66, r * 0.66, 0.02, 20).rotateX(Math.PI / 2).translate(x, r, z + s * (w / 2 + 0.002)), 0x8f9499));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    g.push(box(r * 0.62, 0.045, 0.02, x + Math.cos(a) * r * 0.33, r + Math.sin(a) * r * 0.33, z + s * (w / 2 + 0.014), 0xc7cbcf, [0, 0, a]));
  }
  return g;
}

/** Superficie lofteada: secciones [x, yBajo, yCintura, yTecho, semiancho, semianchoTecho]. */
function loft(sections, colorAt) {
  const ring = (s) => {
    const [x, y0, y1, y2, w, wt] = s, r = 0.07;
    return [[x, y0, -w * 0.93], [x, y0 + 0.10, -w], [x, (y0 + y1) / 2 + 0.05, -w * 1.015], [x, y1, -w * 0.985], [x, y2 - r, -wt], [x, y2, -wt * 0.88], [x, y2 + 0.02, 0],
      [x, y2, wt * 0.88], [x, y2 - r, wt], [x, y1, w * 0.985], [x, (y0 + y1) / 2 + 0.05, w * 1.015], [x, y0 + 0.10, w], [x, y0, w * 0.93]];
  };
  const pos = [], cl = [], c = new THREE.Color(), R = sections.map(ring), n = R[0].length;
  const tri = (a, b, d, color) => { pos.push(...a, ...b, ...d); c.set(color); for (let i = 0; i < 3; i++) cl.push(c.r, c.g, c.b); };
  for (let i = 0; i < R.length - 1; i++) for (let k = 0; k < n; k++) {
    const k2 = (k + 1) % n, color = colorAt(i, k);
    tri(R[i][k], R[i + 1][k2], R[i + 1][k], color); tri(R[i][k], R[i][k2], R[i + 1][k2], color);
  }
  for (const [r, flip] of [[R[0], 0], [R[R.length - 1], 1]]) for (let k = 1; k < n - 1; k++) flip ? tri(r[0], r[k], r[k + 1], colorAt(-1, k)) : tri(r[0], r[k + 1], r[k], colorAt(-1, k));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  // normales suaves por posición con umbral para conservar aristas
  g.computeVertexNormals();
  const nr = g.attributes.normal, map = new Map(), key = (i) => `${pos[i * 3].toFixed(3)},${pos[i * 3 + 1].toFixed(3)},${pos[i * 3 + 2].toFixed(3)}`;
  for (let i = 0; i < nr.count; i++) { const k = key(i); if (!map.has(k)) map.set(k, []); map.get(k).push([nr.getX(i), nr.getY(i), nr.getZ(i)]); }
  const out = new Float32Array(nr.count * 3);
  for (let i = 0; i < nr.count; i++) {
    const a = [nr.getX(i), nr.getY(i), nr.getZ(i)], s = [0, 0, 0];
    for (const b of map.get(key(i))) if (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] > 0.62) { s[0] += b[0]; s[1] += b[1]; s[2] += b[2]; }
    const l = Math.hypot(...s) || 1; out.set([s[0] / l, s[1] / l, s[2] / l], i * 3);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3));
  return g;
}

/** kind: 'hatch' | 'sedan' | 'suv' | 'van' | 'taxi'. La pintura es blanca para multiplicarla por instanceColor. */
export function buildCar(kind = 'hatch') {
  const taxi = kind === 'taxi', paintC = taxi ? 0x101114 : 0xffffff, door = taxi ? 0xf7c100 : paintC;
  const T = kind === 'suv' ? 0.16 : kind === 'van' ? 0.42 : 0, L = kind === 'hatch' ? 0 : 0.18;
  const S = [ // de atrás (-x) hacia delante (+x)
    [-2.06 - L, 0.42, 0.74, 0.86, 0.70, 0.62], [-1.98 - L, 0.26, 0.86, 0.98, 0.83, 0.70], [-1.80 - L, 0.22, 0.92, kind === 'sedan' || taxi ? 1.02 : 1.30 + T, 0.87, 0.64],
    [-1.12, 0.20, 0.93, 1.43 + T, 0.885, 0.62], [-0.18, 0.20, 0.92, 1.47 + T, 0.89, 0.62], [0.42, 0.20, 0.91, 1.42 + T, 0.89, 0.60],
    [1.12 + T * 0.4, 0.20, 0.90, 0.955, 0.88, 0.74], [1.72, 0.22, 0.82, 0.86, 0.86, 0.72], [2.00, 0.28, 0.70, 0.74, 0.79, 0.66], [2.10, 0.40, 0.60, 0.62, 0.66, 0.56],
  ];
  const glassSide = kind === 'van' ? [4] : [2, 3, 4];
  const g = [loft(S, (i, k) => {
    const side = k === 3 || k === 8, top = k >= 4 && k <= 7, low = k === 12 || k === 0 || k === 11;
    if (i === -1) return paintC;
    if (side && glassSide.includes(i)) return GLASS;
    if (top && (i === 5 || (i === 1 && kind !== 'van') || (i === 2 && (kind === 'sedan' || taxi)))) return GLASS;
    if ((k === 3 || k === 8) && i === 5) return GLASS;
    if (low) return DARK;
    if ((k === 1 || k === 2 || k === 9 || k === 10) && (i === 3 || i === 4)) return door;
    return paintC;
  })];
  for (const s of [-1, 1]) {
    g.push(tube([-0.18, 0.92, s * 0.885], [-0.18, 1.45 + T, s * 0.625], 0.026, DARK, 6));
    for (const x of [-1.28, 1.30]) {
      g.push(paint(new THREE.CylinderGeometry(0.375, 0.375, 0.05, 22).rotateX(Math.PI / 2).translate(x, 0.33, s * 0.872), 0x08090a));
      g.push(...wheel(x, s * 0.80, 0.315, 0.2));
    }
    g.push(box(0.16, 0.12, 0.18, 0.72, 0.99, s * 0.99, paintC));
    for (const x of [-0.72, 0.18]) g.push(box(0.16, 0.022, 0.02, x, 0.80, s * 0.912, taxi ? DARK : CHROME));
    g.push(box(0.008, 0.6, 0.012, -0.24, 0.6, s * 0.905, DARK), box(0.008, 0.6, 0.012, 0.52, 0.6, s * 0.9, DARK));
    g.push(box(0.05, 0.13, 0.3, 1.99, 0.655, s * 0.58, 0xdfe6ea, [0, -s * 0.35, 0]));
    g.push(box(0.05, 0.15, 0.24, -2.02 - L, 0.80, s * 0.66, 0x7d0f12, [0, s * 0.25, 0]));
  }
  g.push(box(0.05, 0.16, 0.9, 2.075, 0.45, 0, DARK), box(0.03, 0.11, 0.5, 2.10, 0.40, 0, 0xeeeeea), box(0.03, 0.11, 0.5, -2.07 - L, 0.56, 0, 0xeeeeea));
  if (taxi) g.push(box(0.16, 0.12, 0.52, -0.1, 1.56, 0, 0x2bff6a), box(0.22, 0.03, 0.58, -0.1, 1.49, 0, DARK));
  return merge(g);
}

/** Autobús TMB: rojo con frontal oscuro, ventanas corridas y puertas. 12 m. */
export function buildBus() {
  const RED = 0xc8102e, g = [], hw = 1.25, L = 5.95;
  g.push(box(L * 2, 1.02, hw * 2, 0, 0.83, 0, RED), box(L * 2 - 0.06, 1.26, hw * 2 - 0.06, 0, 1.97, 0, GLASS), box(L * 2, 0.5, hw * 2, 0, 2.83, 0, RED), box(L * 1.5, 0.22, 1.7, -0.6, 3.16, 0, 0xe9e9e6));
  g.push(box(0.05, 1.5, hw * 2 - 0.12, L + 0.02, 1.95, 0, GLASS), box(0.06, 0.55, hw * 2 - 0.04, L + 0.02, 0.62, 0, 0x26282c), box(0.05, 0.34, 1.9, L + 0.035, 2.84, 0, 0xffa31a), box(0.05, 0.9, 1.9, -L - 0.02, 2.1, 0, GLASS));
  for (const s of [-1, 1]) {
    for (let x = -L + 1.3; x < L - 0.5; x += 1.42) g.push(box(0.09, 1.28, 0.03, x, 1.97, s * hw, DARK));
    g.push(box(L * 2, 0.05, 0.02, 0, 1.33, s * (hw + 0.005), 0xf3f3f0), box(2.2, 0.36, 0.02, -2.6, 0.92, s * (hw + 0.008), 0xf3f3f0));
    for (const x of [-3.35, 3.35]) { g.push(paint(new THREE.CylinderGeometry(0.58, 0.58, 0.04, 22).rotateX(Math.PI / 2).translate(x, 0.5, s * (hw + 0.004)), 0x0a0b0c)); g.push(...wheel(x, s * (hw - 0.12), 0.48, 0.28)); }
    g.push(box(0.05, 0.16, 0.34, L + 0.05, 0.72, s * 0.94, 0xe8eef2), box(0.05, 0.42, 0.16, -L - 0.03, 0.95, s * 1.06, 0x7d0f12), tube([L - 0.1, 2.75, s * hw], [L + 0.32, 2.3, s * (hw + 0.2)], 0.03, DARK, 6), box(0.12, 0.36, 0.2, L + 0.32, 2.12, s * (hw + 0.2), DARK));
  }
  for (const x of [4.75, 0.35, -3.9 + 6.9 - 4.9]) g.push(box(1.18, 2.12, 0.03, x, 1.42, hw + 0.012, 0x1a1d22), box(0.04, 2.1, 0.02, x, 1.42, hw + 0.03, CHROME));
  return merge(g);
}

export const carMaterial = () => new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.25, clearcoat: 0.7, clearcoatRoughness: 0.12, envMapIntensity: 1.1 });
/** Faros y pilotos encendidos: se añaden sobre la carrocería. type 'front' | 'rear' | 'brake'. */
export function buildLights(kind = 'hatch') {
  const bus = kind === 'bus';
  const front = [], rear = [], x = bus ? 6.0 : 2.03, z = bus ? 0.94 : 0.58, y = bus ? 0.72 : 0.655, rx = bus ? -5.99 : kind === 'hatch' ? -2.035 : -2.215;
  for (const s of [-1, 1]) { front.push(ball(0.085, x + 0.03, y, s * z, 0xffffff, 0.4, 0.7, 1.4, 8)); rear.push(box(0.055, bus ? 0.4 : 0.1, bus ? 0.14 : 0.19, rx, bus ? 0.95 : 0.80, s * (bus ? 1.06 : 0.655), 0xffffff, [0, bus ? 0 : s * 0.25, 0])); }
  return { front: merge(front), rear: merge(rear) };
}
export const CAR_COLORS = [0xe8e9ea, 0xe8e9ea, 0xc3c7ca, 0x8e9398, 0x55595e, 0x1b1d20, 0x1b1d20, 0x24344f, 0x7a1c1f, 0x39506b, 0xa39c8d, 0x2f4a3b];
