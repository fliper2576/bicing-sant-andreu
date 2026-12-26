// [Dev A] Levanta la malla de la ciudad a partir de GeoEngine: edificios, balcones, comercios, suelos y señalización horizontal.
import * as THREE from 'three';
import { rng, hashString } from '../core/config.js';
import { GeoBuffer, CellInstances, box, merge, paint } from './geometry.js';
import { facadeMaterial, groundMaterial, worldUniforms } from './shaders.js';
import { buildFacadeArrays, buildGroundTextures, buildDecalAtlas, buildShopfronts, buildSigns, buildPlaques, buildRailingTexture, buildHouseNumbers, buildBusDecal, LAYER, FACADE_W, GROUND_H, DECAL } from './textures.js';

const CHUNK = 120, KERB = 0.13;
const PALETTE = [0xe9dcc0, 0xe3c9a0, 0xdcb98a, 0xd9a784, 0xcf9a7c, 0xe6e0d2, 0xd8d4c8, 0xc9c2b2, 0xe8d2b8, 0xc7b38f, 0xb9c0ae, 0xd3b7a2, 0xeee9dd, 0xc98f6e, 0xbfae98].map((c) => { const k = new THREE.Color(c); return [k.r, k.g, k.b]; });
const PARTY = [0xc9b79c, 0xb98f6f, 0xa8765a, 0xc7c1b4, 0xaaa294].map((c) => { const k = new THREE.Color(c); return [k.r, k.g, k.b]; });
const WHITE = [1, 1, 1];
const AWNINGS = [0x1f6b45, 0x1f6b45, 0x2b7a50, 0xd9cfae, 0xb5532f, 0x7a2f2c];

const nextFrame = () => new Promise((r) => setTimeout(r, 0));

/** Elige estilo de fachada según uso, plantas y semilla estable del edificio. */
function facadeStyle(b, r) {
  if (b.style === 'm') return { up: LAYER.shed, low: LAYER.shed, balcony: 0 };
  if (b.style === 'b') return { up: LAYER.factory, low: LAYER.factoryBase, balcony: 0 };
  if (b.style === 'i') return b.floors > 2 ? { up: LAYER.brick70, low: LAYER.garage, balcony: 0 } : { up: LAYER.shed, low: LAYER.garage, balcony: 0 };
  if (b.style === 'o') return { up: LAYER.office, low: LAYER.shops, balcony: 0 };
  if (b.style === 'c') return { up: b.floors > 3 ? LAYER.office : LAYER.modern, low: LAYER.shops, balcony: 0 };
  if (b.style === 'e') return { up: LAYER.school, low: LAYER.lowhouse, balcony: 0 };
  if (b.floors <= 2) return { up: r < 0.5 ? LAYER.eixample : LAYER.plain, low: r < 0.62 ? LAYER.lowhouse : LAYER.portal, balcony: r < 0.4 ? 0.8 : 0.3 };
  if (b.floors <= 5) {
    const low = r * 7 % 1 < 0.55 ? LAYER.shops : LAYER.portal;
    if (r < 0.38) return { up: LAYER.eixample, low, balcony: 0.92 };
    if (r < 0.55) return { up: LAYER.modernist, low, balcony: 0.95 };
    if (r < 0.80) return { up: LAYER.plain, low, balcony: 0.6 };
    if (r < 0.92) return { up: LAYER.brick70, low, balcony: 0.85 };
    return { up: LAYER.modern, low, balcony: 0.4 };
  }
  const low = r * 5 % 1 < 0.6 ? LAYER.shops : LAYER.garage;
  if (r < 0.5) return { up: LAYER.brick70, low, balcony: 0.9 };
  if (r < 0.72) return { up: LAYER.plain, low, balcony: 0.7 };
  return { up: LAYER.modern, low, balcony: 0.5 };
}

function balconyGeometries() {
  // ancho 1 (se escala), vuelo hacia +Z, origen en la fachada a ras de forjado
  const slab = merge([box(1.04, 0.1, 0.62, 0, -0.05, 0.31, 0xb9b2a4), box(0.98, 0.05, 0.56, 0, -0.125, 0.28, 0x9d9689), box(0.07, 0.24, 0.4, -0.42, -0.2, 0.2, 0xa8a193), box(0.07, 0.24, 0.4, 0.42, -0.2, 0.2, 0xa8a193), box(1.0, 0.045, 0.05, 0, 1.0, 0.585, 0x17181a), box(0.04, 0.045, 0.6, -0.49, 1.0, 0.3, 0x17181a), box(0.04, 0.045, 0.6, 0.49, 1.0, 0.3, 0x17181a)]);
  const rail = new GeoBuffer();
  rail.quad([-0.5, 0, 0.59], [0.5, 0, 0.59], [0.5, 1, 0.59], [-0.5, 1, 0.59], [0, 0, 1], [0, 0, 1.6, 1]);
  rail.quad([0.5, 0, 0.59], [0.5, 0, 0], [0.5, 1, 0], [0.5, 1, 0.59], [1, 0, 0], [0, 0, 0.55, 1]);
  rail.quad([-0.5, 0, 0], [-0.5, 0, 0.59], [-0.5, 1, 0.59], [-0.5, 1, 0], [-1, 0, 0], [0, 0, 0.55, 1]);
  const solid = merge([box(1.02, 0.14, 1.05, 0, -0.07, 0.52, 0xcfc8ba), box(1.02, 0.86, 0.09, 0, 0.42, 1.01, 0xffffff), box(0.09, 0.86, 1.0, -0.465, 0.42, 0.5, 0xffffff), box(0.09, 0.86, 1.0, 0.465, 0.42, 0.5, 0xffffff), box(1.04, 0.05, 0.13, 0, 0.88, 1.01, 0xd8d3c8)]);
  const awning = new GeoBuffer(), n = [0, 0.55, 0.83];
  awning.quad([-0.5, 1.15, 0.72], [0.5, 1.15, 0.72], [0.5, 2.35, 0.03], [-0.5, 2.35, 0.03], n, [0, 0, 1, 1], WHITE);
  awning.quad([-0.5, 1.0, 0.73], [0.5, 1.0, 0.73], [0.5, 1.15, 0.72], [-0.5, 1.15, 0.72], [0, 0, 1], [0, 0, 1, 1], WHITE);
  return { slab, rail: rail.build(), solid, awning: awning.build() };
}

export class CityBuilder {
  constructor(city, quality) {
    this.city = city; this.q = quality;
    this.root = new THREE.Group(); this.root.name = 'city';
    this.buildings = new THREE.Group(); this.groundGroup = new THREE.Group();
    this.root.add(this.buildings, this.groundGroup);
    this.cells = [];
    this.nightMaterials = [];
  }

  async build(onProgress) {
    const a = this.q.anisotropy;
    onProgress(0.02, 'Pintando fachadas del barrio');
    const [col, surf] = await buildFacadeArrays(this.q.facadeRes, a, async (p) => { onProgress(0.02 + p * 0.33, 'Pintando fachadas del barrio'); await nextFrame(); });
    this.facadeMat = facadeMaterial(col, surf);
    this.tex = buildGroundTextures(a);
    onProgress(0.42, 'Colocando panot y asfalto'); await nextFrame();
    this.#ground(); this.#markings(a);
    onProgress(0.55, `Levantando ${this.city.buildings.length.toLocaleString('es')} volúmenes reales`); await nextFrame();
    this.#prepareBalconies();
    const chunks = new Map();
    for (const b of this.city.buildings) {
      let x = 0, z = 0; for (let i = 0; i < b.pts.length; i += 2) { x += b.pts[i]; z += b.pts[i + 1]; }
      const k = `${Math.floor((x * 2) / b.pts.length / CHUNK)},${Math.floor((z * 2) / b.pts.length / CHUNK)}`;
      if (!chunks.has(k)) chunks.set(k, []);
      chunks.get(k).push(b);
    }
    let i = 0;
    for (const list of chunks.values()) {
      this.#chunk(list);
      if (++i % 12 === 0) { onProgress(0.55 + (i / chunks.size) * 0.32, 'Extruyendo edificios y balcones'); await nextFrame(); }
    }
    this.#finishBalconies();
    onProgress(0.90, 'Abriendo comercios y colocando placas'); await nextFrame();
    this.#shops(a); this.#plaques(a); this.#numbers(a); this.#barriers();
    onProgress(1, 'Ciudad construida');
    return this;
  }

  // ------------------------------------------------------------ Edificios
  #chunk(list) {
    const wall = new GeoBuffer({ aData: 2, aUv: 2 }), roof = new GeoBuffer();
    for (const b of list) this.#building(b, wall, roof);
    const cx = [], add = (geo, mat) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false;
      this.buildings.add(m); this.cells.push({ m, x: geo.boundingSphere.center.x, z: geo.boundingSphere.center.z });
    };
    void cx;
    if (wall.count) { const g = wall.build(); g.deleteAttribute('uv'); add(g, this.facadeMat); }
    if (roof.count) add(roof.build(), this.roofMat);
  }

  #building(b, wall, roof) {
    const R = rng(hashString(b.osm || String(b.pts[0]))), r = R(), st = facadeStyle(b, r), tint = PALETTE[(R() * PALETTE.length) | 0], ptint = PARTY[(R() * PARTY.length) | 0];
    const seed = Math.round(R() * 97), p = b.pts, n = p.length / 2, h = b.h, y0 = b.minH > 0.5 ? b.minH : -0.05;
    const parapet = h > 4 ? 0.95 : 0.25, top = h - parapet, hasBalcony = R() < st.balcony, wideBalcony = st.up === LAYER.brick70, awn = R() < 0.35 ? AWNINGS[(R() * AWNINGS.length) | 0] : null;
    const low = b.minH < 1 && b.floors >= 1, gh = b.floors === 1 ? top : Math.min(GROUND_H, top);
    const upFloors = Math.max(1, b.floors - 1);
    for (let i = 0; i < n; i++) {
      const k = b.kinds[i];
      if (k === '0' || b.style === 'm') continue;
      const j = (i + 1) % n, ax = p[i * 2], az = p[i * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1], L = Math.hypot(bx - ax, bz - az);
      if (L < 0.05) continue;
      const nx = -(bz - az) / L, nz = (bx - ax) / L, nn = [nx, 0, nz];
      const q = (lo, hi, layer, u0, u1, v0, v1, c) => wall.quad([ax, lo, az], [bx, lo, bz], [bx, hi, bz], [ax, hi, az], nn, [0, 0, 1, 1], c, { aData: [layer, seed] }) || this.#uv(wall, u0, u1, v0, v1);
      const flat = L < 1.9 || k === '3';
      const bays = Math.max(1, Math.round(L / 3.2)), u0 = (seed % 4) * 0.25, u1 = u0 + bays * 0.25;
      if (flat) {
        const c = k === '3' ? ptint : tint;
        q(y0, h, st.up === LAYER.factory || st.up === LAYER.brick70 && k !== '3' ? (k === '3' ? LAYER.party : LAYER.party) : LAYER.party, seed * 0.13, seed * 0.13 + L / FACADE_W, 0, h / 6.1, st.up === LAYER.factory ? [0.62, 0.30, 0.21] : c);
        continue;
      }
      const upper = k === '2' && 'rco'.includes(b.style) ? LAYER.patio : st.up;
      if (low) {
        const gl = k === '2' && b.style !== 'b' ? LAYER.patio : st.low;
        if (gl === LAYER.patio) q(y0, gh, gl, u0, u1, 0, 0.5, tint); else q(y0, gh, gl, u0, u1, 0, 1, tint);
        if (top - gh > 1.2) q(gh, top, upper, u0, u1, 0, upFloors / 2, tint);
      } else q(y0, top, upper, u0, u1, 0, Math.max(1, Math.round((top - y0) / 3.05)) / 2, tint);
      q(top, h, LAYER.party, u0, u0 + L / FACADE_W, 0.2, 0.2 + parapet / 6.1, tint);
      if (k === '1' && h > 4) { // cornisa volada
        const o = 0.22, y = top - 0.02, t = 0.16, A = [ax + nx * o, az + nz * o], B = [bx + nx * o, bz + nz * o], c = tint.map((v) => Math.min(1, v * 1.08)), e = { aData: [LAYER.party, seed] };
        wall.quad([A[0], y, A[1]], [B[0], y, B[1]], [B[0], y + t, B[1]], [A[0], y + t, A[1]], nn, [0, 0, 1, 1], c, e); this.#uv(wall, 0, L / FACADE_W, 0.4, 0.42);
        wall.quad([ax, y, az], [bx, y, bz], [B[0], y, B[1]], [A[0], y, A[1]], [0, -1, 0], [0, 0, 1, 1], c.map((v) => v * 0.6), e); this.#uv(wall, 0, L / FACADE_W, 0.4, 0.43);
        wall.quad([A[0], y + t, A[1]], [B[0], y + t, B[1]], [bx, y + t, bz], [ax, y + t, az], [0, 1, 0], [0, 0, 1, 1], c, e); this.#uv(wall, 0, L / FACADE_W, 0.4, 0.43);
      }
      if (k === '1' && low && hasBalcony && b.floors > 1) {
        const fh = (top - gh) / upFloors, bw = L / bays, tx = (bx - ax) / L, tz = (bz - az) / L, ry = Math.atan2(nx, nz);
        for (let f = 0; f < upFloors; f++) for (let v = 0; v < bays; v++) {
          const layerBay = (v + (seed % 4)) % 4;
          if (wideBalcony && layerBay % 2) continue;
          if (!wideBalcony && R() < 0.12) continue;
          const s = (v + 0.5) * bw, x = ax + tx * s, z = az + tz * s, y = gh + f * fh + (wideBalcony ? 0.02 : 0.06);
          const w = wideBalcony ? Math.min(3.0, bw * 0.95) : Math.min(1.75, bw * 0.62);
          (wideBalcony ? this.balB : this.balA).add(x, y, z, ry, [w, 1, 1], wideBalcony ? (r < 0.25 ? 0xb06a48 : 0xd9d2c2) : 0xffffff);
          if (awn !== null && R() < 0.5) this.awnings.add(x, y, z, ry, [w * 1.08, 1, wideBalcony ? 1.5 : 1], awn);
        }
      }
    }
    if (b.style === 'm') this.#canopy(b, wall, seed);
    // cubierta
    const contour = []; for (let i = 0; i < n; i++) contour.push(new THREE.Vector2(p[i * 2], -p[i * 2 + 1]));
    const holes = b.holes.map((hh) => { const o = []; for (let i = 0; i < hh.length; i += 2) o.push(new THREE.Vector2(hh[i], -hh[i + 1])); return o; });
    const v = 0.72 + R() * 0.42, rc = b.style === 'i' ? [v * 0.72, v * 0.74, v * 0.76] : [v, v * 0.97, v * 0.93];
    const all = [...contour, ...holes.flat()], o = roof.count;
    const faces = THREE.ShapeUtils.triangulateShape(contour, holes);
    for (const s of all) roof.vertex([s.x, top, -s.y], [0, 1, 0], [s.x / 2.2, s.y / 2.2], rc);
    for (const f of faces) roof.i.push(o + f[0], o + f[1], o + f[2]);
    for (const hh of b.holes) for (let i = 0; i < hh.length; i += 2) { // patios de luces
      const j = (i + 2) % hh.length, L = Math.hypot(hh[j] - hh[i], hh[j + 1] - hh[i + 1]); if (L < 0.05) continue;
      wall.quad([hh[i], 0, hh[i + 1]], [hh[j], 0, hh[j + 1]], [hh[j], h, hh[j + 1]], [hh[i], h, hh[i + 1]], [-(hh[j + 1] - hh[i + 1]) / L, 0, (hh[j] - hh[i]) / L], [0, 0, 1, 1], ptint, { aData: [LAYER.party, seed] });
      this.#uv(wall, 0, L / FACADE_W, 0, h / 6.1);
    }
  }
  #uv(w, u0, u1, v0, v1) { w.extra.aUv.push(u0, v0, u1, v0, u1, v1, u0, v1); }

  #prepareBalconies() {
    this.roofMat = groundMaterial(this.tex.roof, { wet: 0.3 }); this.roofMat.vertexColors = true;
    const d = this.q.detailRange;
    this.balA = new CellInstances(60, d); this.balB = new CellInstances(60, d * 1.5); this.awnings = new CellInstances(60, d);
  }
  #finishBalconies() {
    const g = balconyGeometries();
    const solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
    const iron = new THREE.MeshStandardMaterial({ map: buildRailingTexture(), alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.4 });
    const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.95 });
    this.balA.build(this.buildings, [{ geometry: g.slab, material: solid, cast: true }, { geometry: g.rail, material: iron, cast: false }]);
    this.balB.build(this.buildings, [{ geometry: g.solid, material: solid, cast: true }]);
    this.awnings.build(this.buildings, [{ geometry: g.awning, material: cloth, cast: true }]);
  }

  // ------------------------------------------------------------ Suelo
  #ground() {
    const conf = { road: [0, 0.95], panot: [KERB, 0.35], paved: [KERB, 0.55], grass: [KERB + 0.02, 0.1], sand: [KERB, 0.2], pitch: [KERB + 0.01, 0.2] };
    for (const [k, polys] of Object.entries(this.city.ground)) {
      const [y, wet] = conf[k], size = this.tex[k].size, cells = new Map(), mat = groundMaterial(this.tex[k], { wet });
      for (const rings of polys) {
        const key = `${Math.floor(rings[0][0] / 240)},${Math.floor(rings[0][1] / 240)}`;
        if (!cells.has(key)) cells.set(key, new GeoBuffer());
        const g = cells.get(key), vs = rings.map((r) => { const o = []; for (let i = 0; i < r.length; i += 2) o.push(new THREE.Vector2(r[i], -r[i + 1])); return o; });
        if (vs[0].length < 3) continue;
        if (THREE.ShapeUtils.isClockWise(vs[0])) vs[0].reverse();
        const holes = vs.slice(1).filter((h) => h.length > 2); holes.forEach((h) => { if (!THREE.ShapeUtils.isClockWise(h)) h.reverse(); });
        const faces = THREE.ShapeUtils.triangulateShape(vs[0], holes), o = g.count;
        for (const s of [vs[0], ...holes].flat()) g.vertex([s.x, y, -s.y], [0, 1, 0], [s.x / size, s.y / size]);
        for (const f of faces) this.#split(g, o + f[0], o + f[1], o + f[2], y, size);
      }
      for (const g of cells.values()) if (g.count) this.#addGround(g.build(), mat);
    }
    // bordillos de granito: cara vertical + coronación
    const kb = new GeoBuffer();
    for (const p of this.city.kerbs) {
      let vote = 0;
      for (let i = 2; i < p.length; i += 2) {
        const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1], L = Math.hypot(dx, dz); if (L < 0.6) continue;
        const mx = (p[i] + p[i - 2]) / 2, mz = (p[i + 1] + p[i - 1]) / 2;
        vote += this.city.surfaceAt(mx - (dz / L) * 0.8, mz + (dx / L) * 0.8) === 0 ? 1 : -1;
      }
      const s = vote >= 0 ? 1 : -1; // +1: la calzada queda en (-dz, dx)
      let run = 0;
      for (let i = 2; i < p.length; i += 2) {
        const ax = p[i - 2], az = p[i - 1], bx = p[i], bz = p[i + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.02) continue;
        const nx = (-(bz - az) / L) * s, nz = ((bx - ax) / L) * s, y = KERB + 0.012, w = 0.2, c = [0.62, 0.60, 0.57];
        const A = [ax, az], B = [bx, bz], a = s > 0 ? A : B, b = s > 0 ? B : A, u = [run, 0, run + L, 0.14];
        kb.quad([a[0], -0.02, a[1]], [b[0], -0.02, b[1]], [b[0], y, b[1]], [a[0], y, a[1]], [nx, 0, nz], u, c.map((v) => v * 0.78));
        kb.quad([a[0], y, a[1]], [b[0], y, b[1]], [b[0] - nx * w, y, b[1] - nz * w], [a[0] - nx * w, y, a[1] - nz * w], [0, 1, 0], [run, 0, run + L, w], c);
        run += L;
      }
    }
    const km = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, normalMap: this.tex.paved.normalMap, normalScale: new THREE.Vector2(0.4, 0.4) });
    this.#addGround(kb.build(), km);
    // plano exterior hasta el horizonte
    const b = this.city.bounds, axis = (a, z) => { const o = [a - 5000, a - 1500, a - 400]; for (let v = a; v < z; v += 40) o.push(v); return [...o, z, z + 400, z + 1500, z + 5000]; };
    const xs = axis(b.minX, b.maxX), zs = axis(b.minZ, b.maxZ), fg = new THREE.PlaneGeometry(1, 1, xs.length - 1, zs.length - 1).rotateX(-Math.PI / 2), fp = fg.attributes.position;
    for (let k = 0; k < fp.count; k++) fp.setXYZ(k, xs[k % xs.length], -0.35, zs[(k / xs.length) | 0]);
    const far = new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ color: 0x8b8478, roughness: 1 })); far.frustumCulled = false;
    this.groundGroup.add(far);
  }
  /** Parte los triángulos grandes: el relieve se aplica por vértice y uno de 100 m se separaría del suelo real. */
  #split(g, a, b, c, y, size) {
    const P = (i) => [g.p[i * 3], g.p[i * 3 + 2]], len = (i, j) => { const p = P(i), q = P(j); return Math.hypot(p[0] - q[0], p[1] - q[1]); }, ab = len(a, b), bc = len(b, c), ca = len(c, a), m = Math.max(ab, bc, ca);
    if (m < 26) { g.i.push(a, b, c); return; }
    const [i, j, k] = m === ab ? [a, b, c] : m === bc ? [b, c, a] : [c, a, b], p = P(i), q = P(j), x = (p[0] + q[0]) / 2, z = (p[1] + q[1]) / 2, n = g.count;
    g.vertex([x, y, z], [0, 1, 0], [x / size, -z / size]); this.#split(g, i, n, k, y, size); this.#split(g, n, j, k, y, size);
  }
  #addGround(geo, mat) {
    const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; m.matrixAutoUpdate = false; this.groundGroup.add(m); return m;
  }

  #markings(aniso) {
    const atlas = buildDecalAtlas(aniso), d = new GeoBuffer(), pt = new GeoBuffer(), red = new GeoBuffer(), ao = new GeoBuffer(), U = [0, 1, 0], C = this.city, R = rng(5);
    const uv = (k) => { const e = 0.003, q = DECAL[k]; return [q[0] + e, q[1] + e, q[2] - e, q[3] - e]; };
    const decal = (x, z, ang, l, w, k, y = 0.022) => { const c = Math.cos(ang), s = -Math.sin(ang), hx = c * l / 2, hz = s * l / 2, wx = -s * w / 2, wz = c * w / 2; d.quad([x - hx + wx, y, z - hz + wz], [x + hx + wx, y, z + hz + wz], [x + hx - wx, y, z + hz - wz], [x - hx - wx, y, z - hz - wz], U, uv(k)); };
    for (const c of C.crosswalks) { // tramos de 2 m con dos franjas
      const L = Math.hypot(c.x1 - c.x0, c.z1 - c.z0), a = Math.atan2(-(c.z1 - c.z0), c.x1 - c.x0), n = Math.max(1, Math.round((L - 0.4) / 2));
      for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; decal(c.x0 + (c.x1 - c.x0) * t, c.z0 + (c.z1 - c.z0) * t, a, (L - 0.4) / n, 3.6, 'zebra'); }
    }
    const strip = (buf, p, w, y, dash, gap, c) => {
      for (let i = 2; i < p.length; i += 2) {
        const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az, L = Math.hypot(dx, dz); if (L < 0.05) continue;
        const tx = dx / L, tz = dz / L, wx = -tz * w / 2, wz = tx * w / 2;
        for (let s = 0; s < L; s += dash + gap) {
          const e = Math.min(L, s + dash), ya = typeof y === 'function' ? y(ax + tx * s, az + tz * s) : y, yb = typeof y === 'function' ? y(ax + tx * e, az + tz * e) : y;
          buf.quad([ax + tx * s + wx, ya, az + tz * s + wz], [ax + tx * e + wx, yb, az + tz * e + wz], [ax + tx * e - wx, yb, az + tz * e - wz], [ax + tx * s - wx, ya, az + tz * s - wz], U, [s / 6, 0, e / 6, w / 6], c);
        }
      }
    };
    for (const p of C.dashes) strip(pt, p, 0.12, 0.02, 2.4, 3.2);
    for (const p of C.solids) strip(pt, p, 0.12, 0.02, 1e9, 0);
    const side = (p, o) => p.map((v, i) => { const k = i & ~1, a = k ? k - 2 : 0, b = k + 2 < p.length ? k + 2 : k, dx = p[b] - p[a], dz = p[b + 1] - p[a + 1], L = Math.hypot(dx, dz) || 1; return i % 2 ? v + (dx / L) * o : v - (dz / L) * o; });
    for (const p of C.rails) { strip(red, p, 2.5, KERB + 0.03, 0.26, 0.36, [0.30, 0.27, 0.24]); for (const o of [-0.8, 0.8]) strip(red, side(p, o), 0.09, KERB + 0.09, 12, 0, [0.52, 0.45, 0.40]); }
    const lift = (x, z) => C.heightAt(x, z) + 0.026;
    for (const p of C.cycleways) {
      strip(red, p, 2.0, lift, 1.5, 0, [0.62, 0.20, 0.16]);
      for (let i = 2, acc = 12; i < p.length; i += 2) {
        const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1], L = Math.hypot(dx, dz);
        for (; acc < L; acc += 34) { const x = p[i - 2] + (dx * acc) / L, z = p[i - 1] + (dz * acc) / L; decal(x, z, Math.atan2(-dz, dx) - Math.PI / 2, 1.3, 1.3, 'bike', lift(x, z) + 0.012); }
        acc -= L;
      }
    }
    const bus = new GeoBuffer();
    for (const o of C.busLanes) { const c = Math.cos(o.a), s = -Math.sin(o.a), P = (u, v) => [o.x + c * u - s * v, 0.022, o.z + s * u + c * v]; bus.quad(P(-2.6, -1), P(-2.6, 1), P(2.6, 1), P(2.6, -1), U, [0, 0, 1, 1]); }
    for (const e of C.edges) { // alcantarillas y parches
      if (!e.drive || e.cls === 'living_street') continue;
      for (let s = 9 + R() * 20; s < e.len - 6; s += 26 + R() * 40) {
        const p = C.along(e, s), o = (R() - 0.5) * e.hw, x = p.x - p.tz * o, z = p.z + p.tx * o;
        if (C.surfaceAt(x, z) !== 0) continue;
        if (R() < 0.55) decal(x, z, R() * 6, 0.68, 0.68, 'manhole', 0.018); else decal(x, z, Math.atan2(-p.tz, p.tx), 2 + R() * 4, 0.9 + R() * 0.9, 'patch', 0.014);
      }
    }
    // oclusión ambiental pegada a las fachadas
    for (const b of C.buildings) {
      if (b.minH > 0.5) continue;
      const p = b.pts, n = p.length / 2;
      for (let i = 0; i < n; i++) {
        if (b.kinds[i] !== '1') continue;
        const j = (i + 1) % n, ax = p[i * 2], az = p[i * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.4) continue;
        const nx = -(bz - az) / L * 1.1, nz = (bx - ax) / L * 1.1, y = KERB + 0.016;
        ao.quad([ax + nx, y, az + nz], [bx + nx, y, bz + nz], [bx, y, bz], [ax, y, az], U, [0, 0, 1, 1]);
      }
    }
    const common = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
    const dm = this.#addGround(d.build(), new THREE.MeshStandardMaterial({ map: atlas, roughness: 0.7, ...common })); dm.renderOrder = 2;
    if (bus.count) this.#addGround(bus.build(), new THREE.MeshStandardMaterial({ map: buildBusDecal(aniso), roughness: 0.7, ...common })).renderOrder = 2;
    const pm = this.#addGround(pt.build(), new THREE.MeshStandardMaterial({ color: 0xdcdad2, roughness: 0.65, opacity: 0.86, ...common })); pm.renderOrder = 2;
    const rm = this.#addGround(red.build(), new THREE.MeshStandardMaterial({ vertexColors: true, normalMap: this.tex.road.normalMap, roughness: 0.85, opacity: 0.86, ...common })); rm.renderOrder = 1;
    const am = this.#addGround(ao.build(), new THREE.ShaderMaterial({ ...common, vertexShader: '#include <common>\nvarying float a; void main(){ a = uv.y; gl_Position = projectionMatrix * viewMatrix * bsaLift(modelMatrix * vec4(position,1.0)); }', fragmentShader: 'varying float a; void main(){ gl_FragColor = vec4(0.03,0.028,0.03, a*a*0.50); }' })); am.renderOrder = 1; am.receiveShadow = false;
  }

  // ------------------------------------------------------------ Comercios y placas
  #shops(aniso) {
    const C = this.city, front = new GeoBuffer(), sign = new GeoBuffer(), { map, emissive } = buildShopfronts(aniso), signs = buildSigns(C.shops, this.q.signRes, aniso), R = rng(13);
    const variant = [[0, 7, 6], [1], [2], [3, 4], [4, 6], [5], [6, 4]];
    this.shopAwnings = new CellInstances(90, this.q.detailRange * 1.2);
    C.shops.forEach((s, i) => {
      const tx = s.nz, tz = -s.nx, hw = s.w / 2, vs = variant[s.cat], v = vs[(R() * vs.length) | 0], cu = (v % 4) * 0.25, cv = v < 4 ? 0.5 : 0, n = [s.nx, 0, s.nz];
      const P = (u, y, o) => [s.x + tx * u + s.nx * o, y, s.z + tz * u + s.nz * o];
      front.quad(P(-hw, 0.12, 0.07), P(hw, 0.12, 0.07), P(hw, 3.18, 0.07), P(-hw, 3.18, 0.07), n, [cu + 0.001, cv + 0.002, cu + 0.249, cv + 0.498]);
      const u = signs.uv[i], sw = Math.min(hw, 2.45);
      sign.quad(P(-sw, 3.18, 0.2), P(sw, 3.18, 0.2), P(sw, 3.88, 0.2), P(-sw, 3.88, 0.2), n, u);
      sign.quad(P(-sw, 3.18, 0.05), P(sw, 3.18, 0.05), P(sw, 3.18, 0.2), P(-sw, 3.18, 0.2), [0, -1, 0], [u[0], u[1], u[0] + 0.001, u[1] + 0.001]);
      sign.quad(P(sw, 3.18, 0.2), P(sw, 3.18, 0.05), P(sw, 3.88, 0.05), P(sw, 3.88, 0.2), [tx, 0, tz], [u[0], u[1], u[0] + 0.001, u[1] + 0.001]);
      sign.quad(P(-sw, 3.18, 0.05), P(-sw, 3.18, 0.2), P(-sw, 3.88, 0.2), P(-sw, 3.88, 0.05), [-tx, 0, -tz], [u[0], u[1], u[0] + 0.001, u[1] + 0.001]);
      if (s.cat < 2 && R() < 0.65) this.shopAwnings.add(s.x, 3.12, s.z, Math.atan2(s.nx, s.nz), [s.w * 0.96, 1, 1], AWNINGS[(R() * AWNINGS.length) | 0]);
    });
    const aw = new GeoBuffer();
    aw.quad([-0.5, -0.62, 1.3], [0.5, -0.62, 1.3], [0.5, 0, 0.08], [-0.5, 0, 0.08], [0, 0.89, 0.45], [0, 0, 1, 1], WHITE);
    aw.quad([-0.5, -0.86, 1.31], [0.5, -0.86, 1.31], [0.5, -0.62, 1.3], [-0.5, -0.62, 1.3], [0, 0, 1], [0, 0, 1, 1], [0.86, 0.86, 0.86]);
    this.shopAwnings.build(this.buildings, [{ geometry: aw.build(), material: new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.95 }), cast: true }]);
    const fm = new THREE.MeshStandardMaterial({ map, emissiveMap: emissive, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.22 });
    const sm = new THREE.MeshStandardMaterial({ map: signs.texture, emissiveMap: signs.texture, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.55 });
    this.nightMaterials.push([fm, 0.05, 1.15], [sm, 0, 0.95]);
    for (const [g, m] of [[front, fm], [sign, sm]]) if (g.count) { const o = new THREE.Mesh(g.build(), m); o.receiveShadow = true; this.buildings.add(o); }
  }

  #plaques(aniso) {
    const C = this.city, jun = new Set(); C.adj.forEach((a, i) => { if (a.length >= 3) jun.add(i); });
    const spots = [], used = new Set(), near = new Map();
    for (const i of jun) { const p = C.nodes[i], k = `${Math.floor(p.x / 20)},${Math.floor(p.z / 20)}`; if (!near.has(k)) near.set(k, []); near.get(k).push(p); }
    for (const b of C.buildings) {
      if (b.minH > 1 || b.h < 4.5) continue;
      const p = b.pts, n = p.length / 2;
      for (let i = 0; i < n; i++) {
        if (b.kinds[i] !== '1') continue;
        const j = (i + 1) % n, L = Math.hypot(p[j * 2] - p[i * 2], p[j * 2 + 1] - p[i * 2 + 1]); if (L < 2.4) continue;
        const tx = (p[j * 2] - p[i * 2]) / L, tz = (p[j * 2 + 1] - p[i * 2 + 1]) / L, nx = -tz, nz = tx;
        for (const s of [0.75, L - 0.75]) {
          const x = p[i * 2] + tx * s, z = p[i * 2 + 1] + tz * s, gx = Math.floor(x / 20), gz = Math.floor(z / 20);
          let ok = false; for (let a = -1; a <= 1 && !ok; a++) for (let c = -1; c <= 1 && !ok; c++) ok = (near.get(`${gx + a},${gz + c}`) || []).some((q) => Math.hypot(q.x - x, q.z - z) < 13);
          if (!ok) continue;
          const e = C.nearestEdge(x + nx * 4, z + nz * 4, (q) => q.name && !['footway', 'cycleway'].includes(q.cls)); if (!e || e.d > 9) continue;
          const t = C.along(e.e, e.s); if (Math.abs(t.tx * tx + t.tz * tz) < 0.86) continue;
          const key = `${e.e.name}|${Math.round(x / 14)}|${Math.round(z / 14)}`; if (used.has(key)) continue;
          used.add(key); spots.push({ x, z, nx, nz, tx, tz, name: e.e.name });
        }
      }
    }
    const names = [...new Set(spots.map((s) => s.name))]; if (!names.length) return;
    const { texture, uv } = buildPlaques(names, aniso), g = new GeoBuffer();
    for (const s of spots) { const P = (u, y) => [s.x + s.tx * u + s.nx * 0.05, y, s.z + s.tz * u + s.nz * 0.05]; g.quad(P(-0.36, 4.12), P(0.36, 4.12), P(0.36, 4.5), P(-0.36, 4.5), [s.nx, 0, s.nz], uv.get(s.name)); }
    this.buildings.add(new THREE.Mesh(g.build(), new THREE.MeshStandardMaterial({ map: texture, roughness: 0.4 })));
  }

  /** Marquesina: canto metálico, cara inferior y pilares en las esquinas. */
  #canopy(b, wall, seed) {
    const p = b.pts, n = p.length / 2, e = { aData: [LAYER.party, seed] }, c = [0.86, 0.87, 0.88], d = 0.16;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, ax = p[i * 2], az = p[i * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.05) continue;
      const nn = [-(bz - az) / L, 0, (bx - ax) / L];
      wall.quad([ax, b.minH, az], [bx, b.minH, bz], [bx, b.h, bz], [ax, b.h, az], nn, [0, 0, 1, 1], c, e); this.#uv(wall, 0, L / FACADE_W, 0.4, 0.45);
      if (L < 2.5) continue;
      const x = ax - nn[0] * 0.5 + ((bx - ax) / L) * 0.5, z = az - nn[2] * 0.5 + ((bz - az) / L) * 0.5;
      for (const [ux, uz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) { const q = (s, y) => [x + ux * d - uz * d * s, y, z + uz * d + ux * d * s]; wall.quad(q(1, 0), q(-1, 0), q(-1, b.minH), q(1, b.minH), [ux, 0, uz], [0, 0, 1, 1], c.map((v) => v * 0.6), e); this.#uv(wall, 0, 0.03, 0, 0.6); }
    }
  }

  /** Números de portal reales: una malla por celda, visible solo de cerca. */
  #numbers(aniso) {
    const list = this.city.numbers; if (!list.length) return;
    const { texture, uv } = buildHouseNumbers([...new Set(list.map((n) => n.n))].sort((a, b) => a - b), aniso), mat = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.35 }), cells = new Map();
    for (const o of list) {
      const k = `${Math.floor(o.x / 90)},${Math.floor(o.z / 90)}`; if (!cells.has(k)) cells.set(k, new GeoBuffer());
      const nx = Math.cos(o.a), nz = -Math.sin(o.a), tx = nz, tz = -nx, P = (u, y) => [o.x + tx * u + nx * 0.1, y, o.z + tz * u + nz * 0.1];
      cells.get(k).quad(P(-0.15, 2.3), P(0.15, 2.3), P(0.15, 2.51), P(-0.15, 2.51), [nx, 0, nz], uv.get(o.n));
    }
    for (const g of cells.values()) { const m = new THREE.Mesh(g.build(), mat); m.matrixAutoUpdate = false; this.buildings.add(m); const s = m.geometry.boundingSphere.center; this.cells.push({ m, x: s.x, z: s.z, r: 45 }); }
  }

  /** Muros, vallas, setos y barreras tal como están trazados en OpenStreetMap. */
  #barriers() {
    const solid = new Map(), mesh = new Map(), get = (m, x, z) => { const k = `${Math.floor(x / 160)},${Math.floor(z / 160)}`; if (!m.has(k)) m.set(k, new GeoBuffer()); return m.get(k); };
    const tone = [[0.70, 0.64, 0.55], null, [0.16, 0.27, 0.10], [0.62, 0.62, 0.60]], half = [0.11, 0, 0.32, 0.22];
    for (const b of this.city.barriers) for (let i = 2; i < b.pts.length; i += 2) {
      const ax = b.pts[i - 2], az = b.pts[i - 1], bx = b.pts[i], bz = b.pts[i + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.05) continue;
      const n = Math.max(1, Math.ceil(L / 20)), nx = -(bz - az) / L, nz = (bx - ax) / L;
      for (let k = 0; k < n; k++) { // tramos cortos: el relieve se aplica por vértice
        const f = (t) => [ax + (bx - ax) * t, az + (bz - az) * t], A = f(k / n), B = f((k + 1) / n), l = L / n;
        if (b.kind === 1) { get(mesh, A[0], A[1]).quad([A[0], 0.05, A[1]], [B[0], 0.05, B[1]], [B[0], b.h, B[1]], [A[0], b.h, A[1]], [nx, 0, nz], [0, 0, l / 1.2, 1]); continue; }
        const w = half[b.kind], c = tone[b.kind], g = get(solid, A[0], A[1]), top = c.map((v) => Math.min(1, v * 1.15));
        for (const s of [1, -1]) { const P = s > 0 ? A : B, Q = s > 0 ? B : A, o = [nx * w * s, nz * w * s]; g.quad([P[0] + o[0], 0, P[1] + o[1]], [Q[0] + o[0], 0, Q[1] + o[1]], [Q[0] + o[0], b.h, Q[1] + o[1]], [P[0] + o[0], b.h, P[1] + o[1]], [nx * s, 0, nz * s], [0, 0, l / 2, b.h / 2], c); }
        g.quad([A[0] + nx * w, b.h, A[1] + nz * w], [B[0] + nx * w, b.h, B[1] + nz * w], [B[0] - nx * w, b.h, B[1] - nz * w], [A[0] - nx * w, b.h, A[1] - nz * w], [0, 1, 0], [0, 0, l / 2, 0.2], top);
      }
    }
    const add = (cells, mat) => { for (const g of cells.values()) { const m = new THREE.Mesh(g.build(), mat); m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; this.buildings.add(m); const s = m.geometry.boundingSphere.center; this.cells.push({ m, x: s.x, z: s.z, r: 330 }); } };
    add(solid, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, normalMap: this.tex.panot.normalMap, normalScale: new THREE.Vector2(0.25, 0.25) }));
    const rail = buildRailingTexture(); rail.wrapS = THREE.RepeatWrapping; add(mesh, new THREE.MeshStandardMaterial({ map: rail, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.4 }));
  }

  setNight(n) { for (const [m, day, night] of this.nightMaterials) m.emissiveIntensity = day + (night - day) * n; }
  setBuildingsVisible(v) { this.buildings.visible = v; this.groundGroup.visible = v; }

  update(x, z, range = 1) {
    const r = this.q.buildingRange * range;
    for (const c of this.cells) c.m.visible = Math.hypot(c.x - x, c.z - z) < (c.r ? Math.min(c.r * range, r) : r) + 90;
    for (const i of [this.balA, this.balB, this.awnings, this.shopAwnings]) i.update(x, z, range > 1 ? 3 : 1);
  }
}
void worldUniforms; void paint;
