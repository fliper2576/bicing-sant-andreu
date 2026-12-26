// [Dev A] Mobiliario urbano y arbolado instanciado: plátanos, palmeras, farolas, bancos, pilonas, fuentes, paradas y coches aparcados.
import * as THREE from 'three';
import { rng } from '../core/config.js';
import { CellInstances, GeoBuffer, box, tube, pipe, ball, paint, merge } from './geometry.js';
import { addWind, worldUniforms } from './shaders.js';
import { buildLeafTexture, buildGlowTexture } from './textures.js';
import { buildCar, carMaterial, CAR_COLORS } from '../gameplay/vehicleModels.js';

function crown(cards, size, seed, cy, rx, ry) {
  const g = new GeoBuffer(), R = rng(seed), e = new THREE.Euler(), a = new THREE.Vector3(), b = new THREE.Vector3(), m = new THREE.Matrix4();
  for (let i = 0; i < cards; i++) {
    const t = R() * Math.PI * 2, u = R() * 2 - 1, r = Math.cbrt(0.25 + R() * 0.75), s = Math.sqrt(1 - u * u);
    const c = [Math.cos(t) * s * r * rx, cy + u * r * ry, Math.sin(t) * s * r * rx], z = size * (0.75 + R() * 0.5);
    m.makeRotationFromEuler(e.set((R() - 0.5) * 2.2, R() * 7, (R() - 0.5) * 1.6));
    a.set(z / 2, 0, 0).applyMatrix4(m); b.set(0, z / 2, 0).applyMatrix4(m);
    const L = Math.hypot(c[0], (c[1] - cy) * 1.2 + 0.8, c[2]) || 1, n = [c[0] / L, ((c[1] - cy) * 1.2 + 0.8) / L, c[2] / L], k = 0.55 + 0.45 * Math.min(1, r * 0.55 + (u + 1) * 0.32), w = 0.9 + R() * 0.2;
    g.quad([c[0] - a.x - b.x, c[1] - a.y - b.y, c[2] - a.z - b.z], [c[0] + a.x - b.x, c[1] + a.y - b.y, c[2] + a.z - b.z], [c[0] + a.x + b.x, c[1] + a.y + b.y, c[2] + a.z + b.z], [c[0] - a.x + b.x, c[1] - a.y + b.y, c[2] - a.z + b.z], n, [0, 0, 1, 1], [k * w, k, k * 0.92]);
  }
  return g.build();
}

const bark = (x, y, z) => { const n = Math.sin(x * 61 + y * 9.7) * Math.sin(z * 57 - y * 13.1); return n > 0.35 ? 0xc9c2a4 : n > -0.1 ? 0x9c9278 : 0x7d745f; };
/** Tronco con tres ramas y alcorque. lite: menos de una tercera parte de triángulos, para el móvil y la distancia. */
function trunk(lite = false) {
  const [rad, rows, seg, sides] = lite ? [8, 4, 3, 4] : [12, 14, 8, 6], limb = (points, r) => pipe(points, r, 0xa9a088, seg, sides);
  return merge([
    paint(new THREE.CylinderGeometry(0.13, 0.21, 3.6, rad, rows).translate(0, 1.8, 0), bark), limb([[0, 3.4, 0], [0.35, 4.6, 0.2], [0.7, 5.4, 0.4]], 0.085),
    limb([[0, 3.4, 0], [-0.45, 4.7, 0.1], [-0.75, 5.5, -0.2]], 0.08), limb([[0, 3.4, 0], [0.05, 4.8, -0.4], [0.15, 5.8, -0.7]], 0.075), box(1.15, 0.03, 1.15, 0, 0.012, 0, 0x5d4a38),
  ]);
}
function palm() {
  const g = [paint(new THREE.CylinderGeometry(0.15, 0.24, 7.2, 10, 18).translate(0, 3.6, 0), (x, y) => (Math.sin(y * 24) > 0 ? 0x8b765c : 0x6f5c46))], fr = new GeoBuffer();
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * 6.283 * 2.4, droop = 0.35 + (i / 22) * 1.35, c = Math.cos(a), s = Math.sin(a);
    let px = 0, py = 7.2;
    for (let k = 0; k < 7; k++) {
      const an = 0.95 - droop * (k / 4.5), nx = px + Math.cos(an) * 0.42, ny = py + Math.sin(an) * 0.42, w = 0.30 * Math.sin(((k + 1) / 8) * Math.PI) + 0.05, v = 0.5 + (k / 7) * 0.5, col = [0.16 * v, 0.27 * v, 0.09 * v];
      for (const sd of [-1, 1]) fr.quad([px * c, py, px * s], [nx * c, ny, nx * s], [nx * c - s * w * sd * 1.6, ny - 0.13, nx * s + c * w * sd * 1.6], [px * c - s * w * sd * 1.2, py - 0.08, px * s + c * w * sd * 1.2], [0, 1, 0], [0, 0, 1, 1], col);
      px = nx; py = ny;
    }
  }
  return { trunk: merge(g), fronds: fr.build() };
}
/** Farola negra de brazo curvo con luminaria LED. El brazo apunta a +X. */
function lamp() {
  const K = 0x1c1e20;
  return {
    pole: merge([tube([0, 0, 0], [0, 0.9, 0], 0.095, K, 12), tube([0, 0.9, 0], [0, 4.7, 0], 0.052, K, 10, 0.042), pipe([[0, 4.6, 0], [0.12, 5.1, 0], [0.5, 5.35, 0], [1.0, 5.36, 0]], 0.032, K, 14, 8), box(0.62, 0.075, 0.24, 1.2, 5.36, 0, K), ball(0.06, 0, 4.72, 0, K)]),
    head: box(0.5, 0.02, 0.18, 1.2, 5.315, 0, 0xffffff),
  };
}
function bench() {
  const g = [], W = 0x8a5a34, K = 0x232527;
  for (let i = 0; i < 4; i++) g.push(box(1.75, 0.035, 0.09, 0, 0.44, -0.17 + i * 0.115, W));
  for (let i = 0; i < 3; i++) g.push(box(1.75, 0.09, 0.032, 0, 0.58 + i * 0.125, -0.27 - i * 0.035, W));
  for (const x of [-0.72, 0.72]) g.push(tube([x, 0, 0.18], [x, 0.43, 0.14], 0.026, K, 8), tube([x, 0, -0.26], [x, 0.44, -0.2], 0.026, K, 8), tube([x, 0.42, -0.2], [x, 0.9, -0.37], 0.024, K, 8), box(0.05, 0.04, 0.44, x, 0.42, -0.01, K));
  return merge(g).rotateY(Math.PI / 2); // respaldo hacia -X, asiento mirando a +X
}
const bollard = () => merge([tube([0, 0, 0], [0, 0.82, 0], 0.052, 0x26292c, 12), ball(0.058, 0, 0.84, 0, 0x26292c), tube([0, 0.66, 0], [0, 0.72, 0], 0.055, 0xd9d9d4, 12)]);
const fountain = () => merge([box(0.34, 1.0, 0.34, 0, 0.5, 0, 0x2b4a38), box(0.42, 0.07, 0.42, 0, 1.03, 0, 0x2b4a38), ball(0.16, 0, 1.08, 0, 0x2b4a38, 1, 0.8, 1), box(0.46, 0.08, 0.4, 0.3, 0.34, 0, 0x55585a), tube([0.17, 0.78, 0], [0.3, 0.74, 0], 0.024, 0xb99a4c, 8)]);
function bins() { // batería de contenedores de Barcelona
  const g = []; [0x6b6f73, 0x2f6b3d, 0xe0b81f, 0x2a62a8, 0x7a4a2a].forEach((c, i) => { const x = -3.2 + i * 1.6; g.push(box(1.4, 1.2, 1.1, x, 0.78, 0, 0x8c9094), box(1.42, 0.26, 1.14, x, 1.5, 0, c), box(1.2, 0.5, 0.02, x, 0.95, 0.565, c), box(1.1, 0.16, 0.9, x, 0.1, 0, 0x1a1b1d)); }); return merge(g).rotateY(Math.PI / 2);
}
function rack() { // horquillas en U para bicicletas, como las del Ajuntament
  const K = 0xa9adb0, g = []; for (let i = -2; i <= 2; i++) g.push(pipe([[-0.38, 0, i * 0.85], [-0.38, 0.62, i * 0.85], [-0.24, 0.8, i * 0.85], [0.24, 0.8, i * 0.85], [0.38, 0.62, i * 0.85], [0.38, 0, i * 0.85]], 0.026, K, 14, 8)); return merge(g);
}
const hydrant = () => merge([tube([0, 0, 0], [0, 0.62, 0], 0.11, 0xb3202a, 12), ball(0.12, 0, 0.64, 0, 0xb3202a), tube([-0.17, 0.45, 0], [0.17, 0.45, 0], 0.055, 0xd8d8d2, 10)]);
const postbox = () => merge([tube([0, 0, 0], [0, 1.25, 0], 0.24, 0xf2c200, 18), ball(0.24, 0, 1.25, 0, 0xf2c200, 1, 0.5, 1), box(0.03, 0.05, 0.26, 0.235, 1.06, 0, 0x1b1b1b), box(0.02, 0.18, 0.2, 0.235, 0.8, 0, 0x16407a)]);
const planter = () => merge([box(1.1, 0.5, 1.1, 0, 0.25, 0, 0x8c8a85), box(0.98, 0.04, 0.98, 0, 0.5, 0, 0x4a3828), ball(0.42, 0.1, 0.78, 0.1, 0x35571f), ball(0.33, -0.22, 0.72, -0.2, 0x43682a)]);
const charger = () => merge([box(0.34, 1.6, 0.26, 0, 0.8, 0, 0xe9ecee), box(0.02, 0.24, 0.18, 0.175, 1.25, 0, 0x15181b), box(0.35, 0.1, 0.27, 0, 1.52, 0, 0x2f9b57)]);
const toilet = () => merge([box(2.2, 2.6, 1.7, 0, 1.3, 0, 0x5c666b), box(0.03, 2.05, 0.85, 1.105, 1.05, 0, 0xc3cacd), box(2.35, 0.08, 1.85, 0, 2.64, 0, 0x2e3437)]);
function busStop() {
  const K = 0x3a3d40, g = [box(3.4, 0.08, 1.4, 0, 2.5, 0, K), box(3.4, 2.0, 0.03, 0, 1.35, -0.64, 0x5f7480), box(1.9, 0.06, 0.4, -0.2, 0.46, -0.4, 0xb9bcc0)];
  for (const x of [-1.6, 1.6]) g.push(tube([x, 0, -0.62], [x, 2.5, -0.62], 0.04, K, 8));
  g.push(box(0.12, 2.2, 1.25, 1.68, 1.2, 0, K)); // mupi
  g.push(tube([-2.6, 0, 0.2], [-2.6, 2.7, 0.2], 0.035, 0xb9bcc0, 8), box(0.5, 0.62, 0.05, -2.6, 2.5, 0.2, 0xc8102e), box(0.38, 0.14, 0.055, -2.6, 2.62, 0.2, 0xf4f4f0));
  return merge(g).rotateY(Math.PI / 2);
}

export class Props {
  constructor(city, quality) { this.city = city; this.q = quality; this.root = new THREE.Group(); this.root.name = 'props'; this.sets = []; }

  build() {
    const C = this.city, q = this.q, R = rng(29), add = (size, range, list, parts, each) => { const s = new CellInstances(size, range); list.forEach((o) => each(s, o)); this.sets.push(s.build(this.root, parts)); };
    const Y = (o) => C.heightAt(o.x, o.z);
    const std = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.05 });
    const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.5 });
    const leaf = addWind(new THREE.MeshStandardMaterial({ map: buildLeafTexture(), vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.82, envMapIntensity: 0.5 }));
    leaf.color.setRGB(1.25, 1.25, 1.1);
    const near = q.propRange;
    add(90, near, C.trees.filter((t) => t.kind !== 1), [
      { geometry: trunk(!!q.treeFar), material: std, cast: true, range: near * (q.treeFar ? 0.8 : 1) },
      { geometry: trunk(true), material: std, min: near * (q.treeFar ? 0.8 : 1), range: near * 1.8 },
      { geometry: crown(q.treeCards, 1.75, 3, 6.4, 2.35, 2.3), material: leaf, cast: true, range: near * 0.8 },
      { geometry: crown(q.treeFar ? 14 : 26, 3.0, 5, 6.4, 2.1, 2.0), material: leaf, min: near * 0.8, range: q.treeFar || 1600 },
    ], (s, t) => { const k = Math.min(1.35, Math.max(0.5, 0.34 + t.crown * 0.26)) * (0.92 + R() * 0.16); s.add(t.x, Y(t), t.z, R() * 7, k); });
    const p = palm(), frond = addWind(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.7 }), 0.03);
    add(90, near * 3, C.trees.filter((t) => t.kind === 1), [{ geometry: p.trunk, material: std, cast: true }, { geometry: p.fronds, material: frond, cast: true }], (s, t) => s.add(t.x, Y(t), t.z, R() * 7, 0.8 + R() * 0.45));

    const l = lamp(), glow = buildGlowTexture();
    this.lampHead = new THREE.MeshStandardMaterial({ color: 0xfff1d8, emissive: 0xffd9a0, emissiveIntensity: 0 });
    this.pool = new THREE.MeshBasicMaterial({ map: glow, color: 0xffb765, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, fog: false });
    this.halo = this.pool.clone(); this.halo.polygonOffset = false;
    const poolG = new THREE.PlaneGeometry(13, 13).rotateX(-Math.PI / 2).translate(1.2, 0.04, 0);
    const cross = new THREE.PlaneGeometry(0.95, 0.95).translate(1.2, 5.3, 0), cross2 = new THREE.PlaneGeometry(0.95, 0.95).rotateY(Math.PI / 2).translate(1.2, 5.3, 0);
    add(80, near * 1.3, C.lamps, [
      { geometry: l.pole, material: metal, cast: true }, { geometry: l.head, material: this.lampHead, receive: false, range: near * 2 },
      { geometry: poolG, material: this.pool, receive: false, range: near * 2 }, { geometry: cross, material: this.halo, receive: false, range: near * 2 }, { geometry: cross2, material: this.halo, receive: false, range: near * 2 },
    ], (s, o) => s.add(o.x, Y(o), o.z, o.a));
    add(120, near * 0.7, C.benches, [{ geometry: bench(), material: std, cast: true }], (s, o) => s.add(o.x, Y(o), o.z, o.a));
    add(120, near * 0.6, C.bollards, [{ geometry: bollard(), material: metal, cast: true }], (s, o) => s.add(o.x, Y(o), o.z));
    add(200, near * 0.7, C.fountains, [{ geometry: fountain(), material: metal, cast: true }], (s, o) => s.add(o.x, Y(o), o.z, o.a));
    add(200, near, C.bins, [{ geometry: bins(), material: std, cast: true }], (s, o) => s.add(o.x, Y(o), o.z, o.a));
    add(200, near, C.busStops.filter((b) => this.#clear(b, 2.2)), [{ geometry: busStop(), material: metal, cast: true }], (s, o) => s.add(o.x, Y(o), o.z, o.a));
    for (const [k, geo, m, r] of [['racks', rack, metal, 0.6], ['hydrants', hydrant, metal, 0.5], ['postboxes', postbox, metal, 0.8], ['planters', planter, std, 0.7], ['chargers', charger, metal, 0.8], ['toilets', toilet, metal, 1]]) add(220, near * r, C[k], [{ geometry: geo(), material: m, cast: true }], (s, o) => s.add(o.x, Y(o), o.z, o.a));
    this.#metros(metal);

    // coches aparcados: tres carrocerías instanciadas
    const paintMat = carMaterial(), kinds = ['hatch', 'suv', 'sedan', 'van'], by = kinds.map(() => []);
    for (const v of C.parked) { const r = R(); by[r < 0.46 ? 0 : r < 0.72 ? 1 : r < 0.90 ? 2 : 3].push(v); }
    by.forEach((list, i) => add(80, near * 0.95, list, [{ geometry: buildCar(kinds[i]), material: paintMat, cast: true }], (s, v) => s.add(v.x, 0, v.z, v.a + (R() - 0.5) * 0.03, 0.97 + R() * 0.05, i === 3 && R() < 0.6 ? 0xe8e9ea : CAR_COLORS[(R() * CAR_COLORS.length) | 0])));

    // luces puntuales reales que saltan a las farolas más próximas
    this.points = [];
    for (let i = 0; i < q.pointLights; i++) { const p = new THREE.PointLight(0xffc27a, 0, 19, 1.7); this.points.push(p); this.root.add(p); }
    return this;
  }

  #clear(o, r) { const p = { x: o.x, z: o.z }; const h = this.city.collide(p, r); return !h; }

  #metros(mat) {
    const g = merge([box(0.12, 2.6, 0.12, 0, 1.3, 0, 0x3b3e42), box(3.2, 1.0, 0.12, 0, 0.5, 1.3, 0x5b6a70), box(3.2, 1.0, 0.12, 0, 0.5, -1.3, 0x5b6a70), box(3.0, 0.02, 2.4, 0.1, 0.02, 0, 0x101114), box(0.12, 1.0, 2.6, -1.6, 0.5, 0, 0x5b6a70)]);
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
    x.translate(64, 64); x.rotate(Math.PI / 4); x.fillStyle = '#d6001c'; x.fillRect(-44, -44, 88, 88); x.rotate(-Math.PI / 4); x.fillStyle = '#fff'; x.font = '800 66px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('M', 0, 4);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const sm = new THREE.MeshBasicMaterial({ map: t, alphaTest: 0.5, side: THREE.DoubleSide });
    for (const m of this.city.metros) {
      const p = { x: m.x, z: m.z };
      for (let i = 0; i < 24 && (this.city.surfaceAt(p.x, p.z) === 0 || !this.#clear(p, 2.4)); i++) { const a = i * 2.4, r = 2 + i * 0.8; p.x = m.x + Math.cos(a) * r; p.z = m.z + Math.sin(a) * r; }
      const o = new THREE.Mesh(g, mat); o.position.set(p.x, this.city.heightAt(p.x, p.z), p.z); o.castShadow = o.receiveShadow = true;
      const s = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), sm); s.position.y = 3.05; o.add(s);
      this.root.add(o); this.city.addBox(p.x, p.z, 0, 1.65, 1.35, 1);
    }
  }

  setNight(n) { this.night = n; this.lampHead.emissiveIntensity = n * 7; this.pool.opacity = n * 0.20; this.halo.opacity = n * 0.55; }

  update(x, z, range = 1) {
    for (const s of this.sets) s.update(x, z, range);
    const n = this.night || 0;
    if (!this.points.length) return;
    if (n < 0.05) { for (const p of this.points) p.intensity = 0; return; }
    const near = [];
    for (const l of this.city.lamps) { const d = (l.x - x) ** 2 + (l.z - z) ** 2; if (d < 2500) near.push([d, l]); }
    near.sort((a, b) => a[0] - b[0]);
    this.points.forEach((p, i) => {
      const l = near[i]?.[1]; p.intensity = l ? 34 * n : 0;
      if (l) p.position.set(l.x + Math.cos(l.a) * 1.2, 5.1, l.z - Math.sin(l.a) * 1.2);
    });
  }
}
void worldUniforms;
