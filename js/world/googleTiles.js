// [Dev A] Cargador mínimo de Google Photorealistic 3D Tiles (OGC 3D Tiles 1.1) alineado al plano ENU del juego.
// Requiere clave propia con Map Tiles API. Google no sirve estos tiles a proyectos con facturación en el EEE (HTTP 403).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { API, ecefToWorldElements, fetchTimeout } from '../core/config.js';

const MAX_LOADS = 8, MAX_ERROR = 14, MAX_TILES = 260;

export class GoogleTiles {
  constructor({ rootUrl = API.tiles3d } = {}) {
    this.rootUrl = rootUrl;
    this.group = new THREE.Group(); this.group.name = 'google-3d-tiles';
    this.group.matrixAutoUpdate = false;
    this.group.matrix.fromArray(ecefToWorldElements());
    this.group.matrixWorldNeedsUpdate = true;
    this.baseMatrix = this.group.matrix.clone(); // sin la calibración de altura
    this.loads = 0; this.tiles = new Set(); this.active = false; this.offset = null; this.copyright = '';
    this.draco = new DRACOLoader().setDecoderPath(API.dracoDecoder);
    this.loader = new GLTFLoader().setDRACOLoader(this.draco);
    this.ray = new THREE.Raycaster(); this.cache = new Map();
  }

  async start(key) {
    this.key = key;
    const r = await fetchTimeout(`${this.rootUrl}?key=${encodeURIComponent(key)}`, 9000);
    const json = await r.json();
    this.base = this.rootUrl;
    this.root = this.#node(json.root, new THREE.Matrix4(), this.rootUrl, null);
    this.active = true;
  }

  #node(t, parentM, base, parent) {
    const m = parentM.clone();
    if (t.transform) m.multiply(new THREE.Matrix4().fromArray(t.transform));
    const n = { error: t.geometricError ?? 0, refine: t.refine || parent?.refine || 'REPLACE', m, base, parent, content: t.content?.uri || t.content?.url || null, raw: t, kids: null, state: 0, scene: null };
    const toWorld = new THREE.Matrix4().multiplyMatrices(this.baseMatrix, m), b = t.boundingVolume || {};
    if (b.box) {
      const [x, y, z, ...a] = b.box, r = Math.hypot(...a);
      n.sphere = new THREE.Sphere(new THREE.Vector3(x, y, z).applyMatrix4(toWorld), r);
    } else if (b.sphere) n.sphere = new THREE.Sphere(new THREE.Vector3(...b.sphere.slice(0, 3)).applyMatrix4(toWorld), b.sphere[3]);
    else n.sphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
    return n;
  }
  #children(n) { if (!n.kids) n.kids = (n.raw.children || []).map((c) => this.#node(c, n.m, n.base, n)); return n.kids; }

  #resolve(uri, base) {
    const u = new URL(uri, base), b = new URL(base);
    // Google añade ?session=... en los tilesets hijos: hay que propagarlo junto con la clave.
    if (!u.searchParams.has('session')) { const s = b.searchParams.get('session') || this.session; if (s) u.searchParams.set('session', s); }
    if (u.searchParams.get('session')) this.session = u.searchParams.get('session');
    u.searchParams.set('key', this.key);
    return u.toString();
  }

  async #load(n) {
    n.state = 1; this.loads++;
    try {
      const url = this.#resolve(n.content, n.base);
      if (/\.json(\?|$)/.test(url)) {
        const j = await (await fetchTimeout(url, 12000)).json();
        n.kids = [this.#node(j.root, n.m, url, n)]; n.external = true;
      } else {
        const buf = await (await fetchTimeout(url, 20000)).arrayBuffer();
        const gltf = await this.loader.parseAsync(buf, '');
        const c = gltf.asset?.copyright; if (c) this.copyright = [...new Set(c.split(';').map((s) => s.trim()))].slice(0, 4).join('; ');
        gltf.scene.updateMatrixWorld(true);
        const yUp = new THREE.Matrix4().makeRotationX(Math.PI / 2); // glTF Y-up -> Z-up del tileset
        const w = new THREE.Group(); w.matrixAutoUpdate = false; w.matrix.multiplyMatrices(n.m, yUp); w.add(gltf.scene); w.visible = false;
        w.traverse((o) => { if (o.isMesh) { o.receiveShadow = false; const mp = o.material.map; o.material = new THREE.MeshBasicMaterial({ map: mp, fog: true }); } });
        this.group.add(w); n.scene = w; this.tiles.add(n);
        w.updateMatrixWorld(true);
      }
      n.state = 2;
    } catch (err) { n.state = 3; this.lastError = err.message; } finally { this.loads--; }
  }

  #dispose(n) {
    n.scene.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.map?.dispose(); o.material.dispose(); } });
    this.group.remove(n.scene); n.scene = null; n.state = 0; this.tiles.delete(n);
  }

  update(camera, height) {
    if (!this.active) return;
    const f = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const k = height / (2 * Math.tan((camera.fov * Math.PI) / 360)), queue = [], now = performance.now(), dy = this.offset || 0;
    for (const t of this.tiles) t.scene.visible = false;
    const s = new THREE.Sphere();
    const visit = (n) => { // devuelve true si la zona ha quedado cubierta
      s.copy(n.sphere); s.center.y += dy;
      const d = Math.max(1, camera.position.distanceTo(s.center) - s.radius), sse = (n.error * k) / d;
      const seen = f.intersectsSphere(s) || d < 60;
      if (n.content && n.state === 0) queue.push([d, n]);
      const kids = n.external ? n.kids : this.#children(n), refine = kids.length && seen && (n.external || sse > MAX_ERROR || !n.content);
      if (refine) {
        let all = true; for (const c of kids) if (!visit(c)) all = false;
        if (all || !n.scene) return all;
        for (const c of kids) hide(c);
      }
      if (n.scene) { n.scene.visible = true; n.used = now; return true; }
      return !n.content || n.state === 3 || !seen;
    };
    const hide = (n) => { if (n.scene) n.scene.visible = false; for (const c of n.kids || []) hide(c); };
    visit(this.root);
    queue.sort((a, b) => a[0] - b[0]);
    for (const [, n] of queue) { if (this.loads >= MAX_LOADS) break; this.#load(n); }
    if (this.tiles.size > MAX_TILES) { const old = [...this.tiles].filter((t) => !t.scene.visible).sort((a, b) => (a.used || 0) - (b.used || 0)); for (const n of old.slice(0, this.tiles.size - MAX_TILES)) this.#dispose(n); }
  }

  /** Altura real de la malla en (x, z). Calibra el desfase elipsoidal con la primera muestra. */
  heightAt(x, z, near = null) {
    const key = `${Math.round(x * 2)},${Math.round(z * 2)}`, c = this.cache.get(key), t = performance.now();
    if (c && t - c.t < 1500) return c.y;
    this.ray.set(new THREE.Vector3(x, near === null ? 400 : near + 2.2, z), new THREE.Vector3(0, -1, 0));
    const vis = [...this.tiles].filter((n) => n.scene.visible).map((n) => n.scene), hit = this.ray.intersectObjects(vis, true)[0];
    if (!hit) return null;
    if (this.cache.size > 4000) this.cache.clear();
    this.cache.set(key, { y: hit.point.y, t });
    return hit.point.y;
  }

  /** Baja la malla para que el suelo en (x, z) quede a cota 0. */
  calibrate(x, z) {
    const y = this.heightAt(x, z); if (y === null) return false;
    this.offset = (this.offset || 0) - y;
    this.group.matrix.elements[13] -= y; this.group.matrixWorldNeedsUpdate = true; this.group.updateMatrixWorld(true); this.cache.clear();
    return true;
  }

  stop() { this.active = false; for (const n of [...this.tiles]) this.#dispose(n); this.root = null; this.offset = null; this.cache.clear(); this.group.matrix.copy(this.baseMatrix); this.group.removeFromParent(); }
}
