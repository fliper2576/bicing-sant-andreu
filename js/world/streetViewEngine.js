// [Dev A] StreetViewWorldEngine: render, cielo, sol, hora del día, postproceso y las dos fuentes de realismo.
//   Modo A: Google Street View Static + Photorealistic 3D Tiles con la clave del usuario.
//   Modo B: geometría OSM + texturas PBR + fotos reales de Wikimedia Commons (por defecto, sin clave).
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { API, TIME_PRESETS, clamp, fetchTimeout, worldToWgs84, wgs84ToWorld } from '../core/config.js';
import { bus, state, EV } from '../core/eventBus.js';
import { skyMaterial, StreetViewMatchShader, worldUniforms, PANO_PITCH } from './shaders.js';
import { GeoBuffer, box, tube, merge } from './geometry.js';
import { GoogleTiles } from './googleTiles.js';

const PANO_STEP = 26;      // cada cuántos metros se busca una panorámica nueva
const HEADINGS = [0, 90, 180, 270];

const loadImage = (url, ms = 12000) => new Promise((res, rej) => {
  const im = new Image(), t = setTimeout(() => { im.src = ''; rej(new Error('timeout')); }, ms);
  im.crossOrigin = 'anonymous';
  im.onload = () => { clearTimeout(t); res(im); };
  im.onerror = () => { clearTimeout(t); rej(new Error('imagen no disponible')); };
  im.src = url;
});

export class StreetViewWorldEngine {
  constructor(container, quality) {
    this.q = quality;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.id = 'game-canvas';
    container.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(58, 1, 0.12, 6000);
    this.scene.fog = new THREE.FogExp2(0xffffff, 0.0008);

    this.sky = new THREE.Mesh(new THREE.SphereGeometry(100, 48, 32), skyMaterial());
    this.sky.frustumCulled = false; this.sky.renderOrder = -10;
    this.scene.add(this.sky);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 0.5);
    this.sun = new THREE.DirectionalLight(0xffffff, 4);
    this.sun.castShadow = true; this.sun.shadow.bias = -0.00025; this.sun.shadow.normalBias = 0.045;
    this.scene.add(this.hemi, this.sun, this.sun.target);
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envScene = new THREE.Scene();
    this.night = []; // objetos con setNight(n)
    this.scale = 1; this.frameMs = 16; this.sampleT = 0;

    this.composer = null;
    this.applyQuality(quality);
    addEventListener('resize', () => this.resize());

    this.key = ''; this.pano = { busy: false, last: null, cache: new Map(), fade: 0, target: 0 }; this.metaCache = new Map();
    this.photos = [];
    this.tiles = null;
    bus.on(EV.API_KEY_UPDATED, ({ key }) => this.setApiKey(key));
    bus.on(EV.TIME_NEXT, (d) => this.setTime(d?.index ?? (this.timeIndex + 1) % TIME_PRESETS.length));
  }

  // ------------------------------------------------------------ Render
  applyQuality(q) {
    this.q = q; this.scale = 1;
    this.sun.shadow.mapSize.set(q.shadowMap, q.shadowMap);
    this.sun.shadow.map?.dispose(); this.sun.shadow.map = null;
    const r = q.shadowRange, c = this.sun.shadow.camera;
    Object.assign(c, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 420 }); c.updateProjectionMatrix();
    this.composer?.renderTarget1.dispose(); this.composer?.renderTarget2.dispose(); this.bloom?.dispose();
    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: q.msaa });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.2, 0.55, 0.92);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.match = new ShaderPass(StreetViewMatchShader);
    this.composer.addPass(this.match);
    if (this.timeIndex !== undefined) this.setTime(this.timeIndex);
    this.resize();
  }

  resize() {
    const w = innerWidth, h = innerHeight, pr = Math.min(devicePixelRatio || 1, this.q.pixelRatio) * this.scale;
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(pr); this.renderer.setSize(w, h);
    this.composer.setPixelRatio(pr); this.composer.setSize(w, h);
    this.match.uniforms.uRes.value.set(w * pr, h * pr);
  }

  /** Resolución adaptativa: baja o sube la escala interna según el tiempo medio de cuadro. */
  #adapt(dt) {
    this.frameMs += (Math.min(dt * 1000, 120) - this.frameMs) * 0.05; this.sampleT += dt;
    if (this.sampleT < 2.5) return;
    this.sampleT = 0;
    const s = this.frameMs > 24 ? Math.max(this.q.minScale, this.scale - 0.1) : this.frameMs < 17.5 ? Math.min(1, this.scale + 0.05) : this.scale;
    if (Math.abs(s - this.scale) > 0.001) { this.scale = s; this.resize(); }
  }

  addNight(o) { this.night.push(o); if (this.preset) o.setNight(this.preset.night); }

  setTime(i) {
    const p = TIME_PRESETS[i], u = this.sky.material.uniforms, az = (p.sun[0] * Math.PI) / 180, el = (p.sun[1] * Math.PI) / 180;
    this.timeIndex = i; this.preset = p;
    this.sunDir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    u.uZenith.value.set(p.zenith); u.uHorizon.value.set(p.horizon); u.uGlow.value.set(p.glow); u.uGroundC.value.set(p.ground); u.uCloudC.value.set(p.cloudColor);
    u.uSun.value.copy(this.sunDir); u.uClouds.value = p.clouds; u.uSunPower.value = p.id === 'night' ? 0.12 : p.id === 'blue' ? 0.4 : 1;
    this.sun.color.set(p.sunColor); this.sun.intensity = p.sunIntensity;
    if (p.hemiColor) this.hemi.color.set(p.hemiColor); else this.hemi.color.set(p.zenith).lerp(new THREE.Color(p.horizon), 0.45); this.hemi.groundColor.set(p.ground); this.hemi.intensity = p.hemi;
    this.scene.fog.color.set(p.fog); this.scene.fog.density = p.fogDensity;
    this.renderer.toneMappingExposure = p.exposure;
    this.bloom.strength = this.q.bloom ? p.bloom : 0; this.bloom.threshold = p.night > 0.5 ? 0.82 : 0.95;
    const m = this.match.uniforms; m.uLift.value.set(...p.lift); m.uGain.value.set(...p.gain); m.uSat.value = p.saturation; m.uContrast.value = p.contrast; m.uGrain.value = 0.012 + p.night * 0.02;
    worldUniforms.uNight.value = p.night; worldUniforms.uWet.value = p.wet;
    const mix = worldUniforms.uPanoMix.value; worldUniforms.uPanoMix.value = 0;
    this.envScene.add(this.sky); const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 200); this.scene.add(this.sky);
    this.scene.environment = rt.texture; this.scene.environmentIntensity = p.env; this.envRT?.dispose(); this.envRT = rt;
    worldUniforms.uPanoMix.value = mix;
    for (const o of this.night) o.setNight(p.night);
    state.timeIndex = i; state.night = p.night; state.clock = p.clock;
    bus.emit(EV.TIME_OF_DAY_CHANGED, { index: i, preset: p });
  }

  // ------------------------------------------------------------ Modo A: Google
  setApiKey(key) {
    key = (key || '').trim();
    if (key === this.key) return;
    this.key = key; this.pano.cache.clear(); this.metaCache.clear(); this.pano.last = null; this.pano.target = 0; this.googleOk = false;
    this.tiles?.stop(); this.tiles = null; this.onTiles?.(null);
    if (!key) { this.#mode('osm', 'Geometría OSM y texturas PBR'); return; }
    this.#mode('osm', 'Verificando clave de Google');
    this.#startTiles(key);
  }

  async #startTiles(key) {
    const t = new GoogleTiles();
    try {
      await t.start(key);
      if (this.key !== key) { t.stop(); return; }
      this.scene.add(t.group); t.group.updateMatrixWorld(true); this.tiles = t; this.tilesReady = false;
    } catch (err) {
      const eea = /403/.test(err.message);
      bus.emit(EV.TOAST, { kind: 'warn', ms: 7000, text: eea ? 'Google no sirve los 3D Tiles con esta clave (403: API no activada o cuenta del EEE). Se usa Street View sobre la geometría real.' : 'No se han podido cargar los 3D Tiles de Google. Se usa la geometría real de OpenStreetMap.' });
    }
  }

  #mode(mode, detail) {
    state.visualMode = mode;
    bus.emit(EV.VISUAL_MODE, { mode, label: mode === 'google' ? 'STREET VIEW 1:1' : 'PHOTOREAL OSM', detail });
  }

  /** Street View Metadata: gratuita. Evita gastar cuota o recibir la imagen de "no imagery". */
  async streetViewMeta(lat, lon, radius = 30) {
    const id = `${lat.toFixed(5)},${lon.toFixed(5)}`;
    if (this.metaCache.has(id)) return this.metaCache.get(id);
    const p = fetchTimeout(`${API.streetView}/metadata?location=${lat},${lon}&radius=${radius}&source=outdoor&key=${encodeURIComponent(this.key)}`, 7000)
      .then((r) => r.json()).then((j) => (j.status === 'OK' ? { id: j.pano_id, lat: j.location.lat, lon: j.location.lng, date: j.date, copyright: j.copyright } : { error: j.status })).catch((e) => ({ error: e.message }));
    this.metaCache.set(id, p);
    return p;
  }

  streetViewUrl({ pano, lat, lon, heading = 0, pitch = PANO_PITCH, fov = 90, size = '640x640' }) {
    const where = pano ? `pano=${encodeURIComponent(pano)}` : `location=${lat},${lon}`;
    return `${API.streetView}?size=${size}&${where}&heading=${heading}&pitch=${pitch}&fov=${fov}&source=outdoor&return_error_code=true&key=${encodeURIComponent(this.key)}`;
  }

  async #updatePano(x, z) {
    const P = this.pano;
    if (!this.key || P.busy || (P.last && Math.hypot(P.last.x - x, P.last.z - z) < PANO_STEP)) return;
    P.busy = true; P.last = { x, z };
    const key = this.key;
    try {
      const g = worldToWgs84(x, z), meta = await this.streetViewMeta(+g.lat.toFixed(5), +g.lon.toFixed(5));
      if (meta.error) {
        if (/DENIED|OVER_QUERY|INVALID/.test(meta.error) && !this.googleOk) { bus.emit(EV.TOAST, { kind: 'warn', ms: 7000, text: `Google rechaza la clave (${meta.error}). Revisa que Street View Static API esté activa y el dominio autorizado.` }); this.key = ''; this.#mode('osm', 'Clave rechazada'); }
        P.target = 0; return;
      }
      let entry = P.cache.get(meta.id);
      if (!entry) {
        const imgs = await Promise.all(HEADINGS.map((h) => loadImage(this.streetViewUrl({ pano: meta.id, heading: h }))));
        if (key !== this.key) return;
        const c = document.createElement('canvas'); c.width = c.height = 1280; const k = c.getContext('2d');
        imgs.forEach((im, i) => k.drawImage(im, (i % 2) * 640, ((i / 2) | 0) * 640, 640, 640));
        const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter;
        entry = { tex, pos: wgs84ToWorld(meta.lat, meta.lon) }; P.cache.set(meta.id, entry);
        if (P.cache.size > 10) { const [id, old] = P.cache.entries().next().value; if (old !== P.current) { old.tex.dispose(); P.cache.delete(id); } }
      }
      P.next = entry; P.target = 0; // se funde a negro, cambia y vuelve
      if (!this.googleOk) { this.googleOk = true; this.#mode('google', 'Google Street View proyectado'); }
    } catch (err) {
      P.target = 0;
      if (!this.googleOk) bus.emit(EV.TOAST, { kind: 'warn', text: 'Street View no responde. Sigues con el motor fotorrealista sin clave.' });
    } finally { P.busy = false; }
  }

  // ------------------------------------------------------------ Modo B: Wikimedia Commons
  /** Fotos reales geolocalizadas del barrio. Sin clave y con CORS (origin=*). */
  async loadCommons() {
    const base = `${API.commons}?action=query&format=json&origin=*&prop=imageinfo|coordinates&iiprop=url|extmetadata|mime|size&iiurlwidth=1024&iiextmetadatafilter=Artist|LicenseShortName&`;
    const parse = (j) => Object.values(j?.query?.pages || {}).map((p) => {
      const i = p.imageinfo?.[0]; if (!i || !/jpeg|png/.test(i.mime) || i.width < 700) return null;
      const strip = (h) => { const d = new DOMParser().parseFromString(h || '', 'text/html'); return (d.body.textContent || '').trim().slice(0, 60); };
      return { title: p.title.replace(/^File:/, '').replace(/\.\w+$/, '').replace(/_/g, ' '), url: i.thumburl || i.url, page: i.descriptionurl, w: i.width, h: i.height, lat: p.coordinates?.[0]?.lat, lon: p.coordinates?.[0]?.lon, author: strip(i.extmetadata?.Artist?.value) || 'Wikimedia Commons', license: strip(i.extmetadata?.LicenseShortName?.value) };
    }).filter(Boolean);
    const near = (lat, lon, r, n) => `generator=geosearch&ggscoord=${lat}|${lon}&ggsradius=${r}&ggslimit=${n}&ggsnamespace=6`;
    const find = (t, n) => `generator=search&gsrsearch=${encodeURIComponent(t)}&gsrnamespace=6&gsrlimit=${n}`;
    const queries = [
      near(41.4360, 2.1910, 350, 30), near(41.4333, 2.1908, 260, 20), near(41.4303, 2.1865, 400, 20), near(41.4385, 2.1905, 420, 20),
      find("Plaça d'Orfila Barcelona", 5), find('Església de Sant Andreu de Palomar', 6), find('Fabra i Coats Barcelona', 6), find('Carrer Gran de Sant Andreu', 6), find('Rambla de Fabra i Puig', 4),
    ];
    // Wikimedia pide consultas en serie: de una en una, parando al primer fallo y con caché de la sesión.
    const CACHE = 'bsa.commons'; let lists = [];
    try { lists = JSON.parse(sessionStorage.getItem(CACHE)) || []; } catch { lists = []; }
    if (!lists.length) {
      for (const q of queries) {
        try { const r = await fetchTimeout(base + q, 9000); if (!r.ok) break; lists.push(parse(await r.json())); } catch { break; }
      }
      if (lists.length === queries.length) try { sessionStorage.setItem(CACHE, JSON.stringify(lists)); } catch { /* sin espacio: no pasa nada */ }
    }
    const seen = new Set();
    this.photos = lists.flat().filter((p) => !seen.has(p.url) && seen.add(p.url));
    if (this.photos.length) { bus.emit(EV.PHOTOS_READY, { photos: this.photos }); await this.#hangPhotos(); }
    return this.photos;
  }

  /** Foto de Commons más cercana a un punto. */
  photoNear(lat, lon) {
    let best = null, bd = Infinity;
    for (const p of this.photos) { if (p.lat === undefined || p.w < p.h * 0.9) continue; const d = Math.hypot((p.lat - lat) * 111060, (p.lon - lon) * 83470); if (d < bd) { bd = d; best = p; } }
    if (best && bd < 650) return { ...best, distance: bd };
    const any = this.photos.filter((p) => p.w > p.h); return any.length ? { ...any[Math.abs(Math.round(lat * 1e5 + lon * 1e5)) % any.length], distance: Infinity } : null;
  }

  /** Imagen para la ficha de una estación: Street View real si hay clave, foto de Commons si no. Contrato con moviApp.js. */
  async mediaFor(lat, lon) {
    if (this.key) {
      const m = await this.streetViewMeta(lat, lon, 45);
      if (!m.error) {
        const heading = Math.round((Math.atan2((lon - m.lon) * 83470, (lat - m.lat) * 111060) * 180) / Math.PI + 360) % 360;
        return { kind: 'google', src: this.streetViewUrl({ pano: m.id, heading, pitch: 0, fov: 85, size: '640x360' }), credit: `${m.copyright || '© Google'} · ${m.date || ''}` };
      }
    }
    const p = this.photoNear(lat, lon);
    return p ? { kind: 'commons', src: p.url, link: p.page, credit: `${p.title.slice(0, 44)} · ${p.author} · ${p.license}`, distance: p.distance } : null;
  }

  /** Mupis de la calle con fotos reales del barrio: color, relieve y rugosidad derivados de la propia imagen. */
  async #hangPhotos() {
    const C = this.city; if (!C) return;
    const cand = this.photos.filter((p) => p.w > p.h * 1.05).slice(0, 8), spots = this.#mupiSpots(cand.length);
    const mean = [0, 0, 0]; let n = 0;
    await Promise.all(cand.map(async (p, i) => {
      if (!spots[i]) return;
      try {
        const im = await loadImage(p.url), W = 512, H = 768, c = document.createElement('canvas'); c.width = W; c.height = H;
        const g = c.getContext('2d', { willReadFrequently: true }), k = Math.max(W / im.width, (H - 110) / im.height);
        g.drawImage(im, (W - im.width * k) / 2, (H - 110 - im.height * k) / 2, im.width * k, im.height * k);
        const d = g.getImageData(0, 0, W, H - 110), hc = document.createElement('canvas'), rc = document.createElement('canvas'); hc.width = rc.width = W; hc.height = rc.height = H;
        const hd = g.createImageData(W, H), rd = g.createImageData(W, H), s = [0, 0, 0];
        for (let q = 0; q < d.data.length; q += 4) { const l = d.data[q] * 0.299 + d.data[q + 1] * 0.587 + d.data[q + 2] * 0.114; hd.data[q] = hd.data[q + 1] = hd.data[q + 2] = l; rd.data[q + 1] = 235 - l * 0.45; hd.data[q + 3] = rd.data[q + 3] = 255; s[0] += d.data[q]; s[1] += d.data[q + 1]; s[2] += d.data[q + 2]; }
        s.forEach((v, j) => { mean[j] += v / (d.data.length / 4); }); n++;
        hc.getContext('2d').putImageData(hd, 0, 0); rc.getContext('2d').putImageData(rd, 0, 0);
        g.fillStyle = '#f4f1ea'; g.fillRect(0, H - 110, W, 110); g.fillStyle = '#c8102e'; g.fillRect(0, H - 110, W, 7);
        g.fillStyle = '#1b1c20'; g.font = '700 26px Arial'; g.fillText(p.title.slice(0, 34), 18, H - 66); g.font = '16px Arial'; g.fillText(`${p.author} · ${p.license} · Wikimedia Commons`.slice(0, 60), 18, H - 32);
        const tx = (cv, srgb) => { const t = new THREE.CanvasTexture(cv); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; return t; };
        const map = tx(c, true), mat = new THREE.MeshStandardMaterial({ map, bumpMap: tx(hc), bumpScale: 0.6, roughnessMap: tx(rc), emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.12 + state.night * 0.7 });
        this.addNight({ setNight: (v) => { mat.emissiveIntensity = 0.12 + v * 0.7; } });
        this.#mupi(spots[i], mat);
      } catch { /* una foto que falla no afecta al resto */ }
    }));
    if (n) { // ajuste fotométrico suave: acerca la dominante de las fachadas a la de las fotos reales
      const m = mean.map((v) => v / n), avg = (m[0] + m[1] + m[2]) / 3;
      worldUniforms.uPhotoTint.value.setRGB(...m.map((v) => clamp(1 + (v / avg - 1) * 0.35, 0.93, 1.07)));
    }
  }

  #mupiSpots(n) {
    const C = this.city, out = [];
    for (const [ex, ez] of [[92, -30], [60, -48], [-6, 60], [-6, 160], [120, 175], [-60, -40], [-330, 590], [60, 640]]) {
      const e = C.nearestEdge(ex, ez, (q) => ['living_street', 'pedestrian', 'tertiary', 'residential', 'secondary'].includes(q.cls)); if (!e) continue;
      for (let i = 0; i < 26; i++) {
        const s = clamp(e.s + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 2.2, 0, e.e.len), a = C.along(e.e, s), sd = i % 4 < 2 ? 1 : -1, o = (sd > 0 ? e.e.kr : e.e.kl) + 0.95, p = { x: a.x - a.tz * o * sd, z: a.z + a.tx * o * sd }, t = { ...p };
        if (C.surfaceAt(p.x, p.z) % 255 === 0 || C.collide(t, 0.85)) continue;
        out.push({ ...p, a: Math.atan2(-a.tz, a.tx) }); break;
      }
      if (out.length >= n) break;
    }
    return out;
  }

  #mupi(s, mat) {
    const g = new THREE.Group(), body = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.5 });
    g.add(new THREE.Mesh(merge([box(0.16, 2.0, 1.32, 0, 1.55, 0, 0x2b2e32), tube([0, 0, 0], [0, 0.6, 0], 0.16, 0x2b2e32, 14), box(0.3, 0.05, 1.4, 0, 2.58, 0, 0x2b2e32)]), body));
    const f = new GeoBuffer(); f.quad([0.085, 0.62, 0.6], [0.085, 0.62, -0.6], [0.085, 2.48, -0.6], [0.085, 2.48, 0.6], [1, 0, 0], [0, 0, 1, 1]); f.quad([-0.085, 0.62, -0.6], [-0.085, 0.62, 0.6], [-0.085, 2.48, 0.6], [-0.085, 2.48, -0.6], [-1, 0, 0], [0, 0, 1, 1]);
    g.add(new THREE.Mesh(f.build(), mat));
    g.position.set(s.x, this.city.heightAt(s.x, s.z), s.z); g.rotation.y = s.a; g.traverse((o) => { o.castShadow = o.receiveShadow = true; });
    this.scene.add(g); this.city.addBox(s.x, s.z, s.a, 0.12, 0.68, 2.5);
  }

  // ------------------------------------------------------------ Bucle
  update(dt, focus) {
    worldUniforms.uTime.value += dt;
    this.sky.position.copy(this.camera.position);
    // el mapa de sombras avanza a saltos de texel para que los bordes no tiemblen
    const r = this.q.shadowRange, step = (2 * r) / this.q.shadowMap, d = this.sunDir, t = this.sun.target.position, y = focus.y || 0;
    this._right ||= new THREE.Vector3(); this._up ||= new THREE.Vector3();
    this._right.crossVectors(new THREE.Vector3(0, 1, 0), d).normalize(); this._up.crossVectors(d, this._right);
    const p = new THREE.Vector3(focus.x, y, focus.z), a = Math.round(p.dot(this._right) / step) * step, b = Math.round(p.dot(this._up) / step) * step, c = p.dot(d);
    t.set(0, 0, 0).addScaledVector(this._right, a).addScaledVector(this._up, b).addScaledVector(d, c);
    this.sun.position.copy(t).addScaledVector(d, 210);
    this.sun.updateMatrixWorld(); this.sun.target.updateMatrixWorld();

    const P = this.pano, U = worldUniforms;
    if (state.started) this.#updatePano(focus.x, focus.z);
    if (P.next && U.uPanoMix.value < 0.02) { U.uPano.value = P.next.tex; U.uPanoPos.value.set(P.next.pos.x, 2.5, P.next.pos.z); P.current = P.next; P.next = null; P.target = 0.94; }
    U.uPanoMix.value += (P.target - U.uPanoMix.value) * (1 - Math.exp(-6 * dt)); if (U.uPanoMix.value < 0.021 && P.target === 0) U.uPanoMix.value = P.next ? 0.01 : 0;

    if (this.tiles) {
      this.tiles.update(this.camera, innerHeight);
      if (!this.tilesReady && this.tiles.loads === 0 && this.tiles.tiles.size > 3 && this.tiles.calibrate(focus.x, focus.z)) { this.tilesReady = true; this.googleOk = true; this.#mode('google', 'Google 3D Tiles'); this.onTiles?.(this.tiles); }
    }
    this.#adapt(dt);
  }

  render(dt) {
    this.match.uniforms.uSpeed.value = state.started ? state.player.rush || 0 : 0; this.composer.render(dt); }
}
