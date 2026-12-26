// [Dev A] Utilidades de geometría compartidas: acumulador de quads, primitivas coloreadas e instanciado por celdas.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Acumulador de triángulos con atributos arbitrarios. */
export class GeoBuffer {
  constructor(extra = {}) { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; this.extra = Object.fromEntries(Object.keys(extra).map((k) => [k, []])); this.sizes = extra; this.count = 0; }
  /** Quad en orden: abajo-izq, abajo-der, arriba-der, arriba-izq visto desde la normal. uv = [u0,v0,u1,v1]. */
  quad(a, b, c, d, n, uv, color, extra) {
    const o = this.count;
    this.p.push(...a, ...b, ...c, ...d); this.n.push(...n, ...n, ...n, ...n);
    this.u.push(uv[0], uv[1], uv[2], uv[1], uv[2], uv[3], uv[0], uv[3]);
    if (color) this.c.push(...color, ...color, ...color, ...color);
    if (extra) for (const k in extra) this.extra[k].push(...extra[k], ...extra[k], ...extra[k], ...extra[k]);
    this.i.push(o, o + 1, o + 2, o, o + 2, o + 3); this.count += 4;
  }
  vertex(p, n, uv, color) { this.p.push(...p); this.n.push(...n); this.u.push(...uv); if (color) this.c.push(...color); return this.count++; }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(Int8Array.from(this.n, (v) => Math.round(v * 127)), 3, true));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    if (this.c.length) g.setAttribute('color', new THREE.BufferAttribute(Uint8Array.from(this.c, (v) => Math.round(Math.min(1, v) * 255)), 3, true));
    for (const k in this.extra) if (this.extra[k].length) g.setAttribute(k, new THREE.Float32BufferAttribute(this.extra[k], this.sizes[k]));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere();
    return g;
  }
}

const col = new THREE.Color();
/** Pinta una geometría con color de vértice uniforme (o función de la posición) y la normaliza para poder fusionarla. */
export function paint(geo, color) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    col.set(typeof color === 'function' ? color(g.attributes.position.getX(i), g.attributes.position.getY(i), g.attributes.position.getZ(i)) : color);
    a[i * 3] = col.r; a[i * 3 + 1] = col.g; a[i * 3 + 2] = col.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
export const merge = (list) => mergeGeometries(list, false);

export function box(w, h, d, x, y, z, color, rot) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rot) g.rotateX(rot[0] || 0).rotateY(rot[1] || 0).rotateZ(rot[2] || 0);
  return paint(g.translate(x, y, z), color);
}
const up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), va = new THREE.Vector3(), vb = new THREE.Vector3(), vd = new THREE.Vector3();
/** Tubo recto entre dos puntos. */
export function tube(a, b, r, color, seg = 10, r2 = r) {
  va.set(...a); vb.set(...b); vd.subVectors(vb, va);
  const L = vd.length(), g = new THREE.CylinderGeometry(r2, r, L, seg, 1);
  q.setFromUnitVectors(up, vd.normalize());
  return paint(g.applyQuaternion(q).translate((va.x + vb.x) / 2, (va.y + vb.y) / 2, (va.z + vb.z) / 2), color);
}
/** Tubo curvo que pasa por varios puntos. */
export function pipe(points, r, color, seg = 24, rad = 8) {
  return paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), seg, r, rad), color);
}
export function ball(r, x, y, z, color, sx = 1, sy = 1, sz = 1, seg = 12) {
  return paint(new THREE.SphereGeometry(r, seg, Math.max(6, seg * 0.7 | 0)).scale(sx, sy, sz).translate(x, y, z), color);
}

const M = new THREE.Matrix4(), P = new THREE.Vector3(), S = new THREE.Vector3();
/** InstancedMesh repartido en celdas para poder ocultar las lejanas y descartar por frustum. */
export class CellInstances {
  constructor(size, range) { this.size = size; this.range = range; this.cells = new Map(); this.meshes = []; }
  add(x, y, z, rotY = 0, scale = 1, color = null) {
    const k = `${Math.floor(x / this.size)},${Math.floor(z / this.size)}`;
    if (!this.cells.has(k)) this.cells.set(k, []);
    this.cells.get(k).push([x, y, z, rotY, scale, color]);
  }
  /** parts: [{ geometry, material, cast, receive, range?, min? }]. min = distancia desde la que se muestra (LOD lejano). */
  build(parent, parts) {
    for (const list of this.cells.values()) {
      let cx = 0, cz = 0;
      for (const o of list) { cx += o[0] / list.length; cz += o[2] / list.length; }
      for (const part of parts) {
        const m = new THREE.InstancedMesh(part.geometry, part.material, list.length);
        list.forEach(([x, y, z, r, s, c], i) => {
          q.setFromAxisAngle(up, r);
          if (Array.isArray(s)) S.set(...s); else S.setScalar(s);
          m.setMatrixAt(i, M.compose(P.set(x, y, z), q, S));
          if (c !== null) m.setColorAt(i, col.set(c));
        });
        m.castShadow = !!part.cast; m.receiveShadow = part.receive !== false;
        m.matrixAutoUpdate = false; m.computeBoundingSphere();
        m.userData = { cx, cz, range: part.range || this.range, min: part.min || 0 };
        m.visible = false;
        parent.add(m); this.meshes.push(m);
      }
    }
    this.cells.clear();
    return this;
  }
  update(x, z, scale = 1) {
    const half = this.size * 0.7;
    for (const m of this.meshes) {
      const u = m.userData, d = Math.hypot(u.cx - x, u.cz - z);
      m.visible = d < u.range * scale + half && d >= u.min * scale;
    }
  }
}
