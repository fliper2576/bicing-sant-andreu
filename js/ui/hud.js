// [Dev B] HUD: minimapa vectorial, ruta GPS, velocímetro, barras, avisos y pantalla de inicio.
import { QUALITY, STORAGE, TIME_PRESETS, formatEuro, formatTime, store } from '../core/config.js';
import { bus, state, EV } from '../core/eventBus.js';
import { availability } from '../bicing/bicingNetwork.js';

export const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v === true) e.setAttribute(k, ''); else if (v !== false && v !== null && v !== undefined) e.setAttribute(k, v); }
  e.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false)); return e;
};
export const PIN = { good: '#4ef0a8', low: '#ffc04d', critical: '#ff5468' };
export const savedKey = () => { const u = new URLSearchParams(location.search).get('gmaps_key'); if (u) { store.setItem(STORAGE.key, u.trim()); return u.trim(); } return store.getItem(STORAGE.key) || ''; };
export const saveKey = (k) => { k = k.trim(); if (k) store.setItem(STORAGE.key, k); else store.removeItem(STORAGE.key); bus.emit(EV.API_KEY_UPDATED, { key: k }); };

export function strokeRoute(g, pts, w) {
  g.lineCap = g.lineJoin = 'round'; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p.x, p.z) : g.moveTo(p.x, p.z)));
  g.strokeStyle = 'rgba(255,60,140,.30)'; g.lineWidth = w * 2.4; g.stroke(); g.strokeStyle = '#ff4d9a'; g.lineWidth = w; g.stroke(); g.strokeStyle = '#ffd3e5'; g.lineWidth = w * 0.28; g.stroke();
}

/** Pantalla de inicio. No depende del mundo: aparece antes de cargar nada. */
export class StartScreen {
  constructor(root, onStart) {
    this.input = h('input', { id: 'gkey', type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'Pega aquí tu clave (AIza…)', value: savedKey() });
    this.seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Rendimiento' }, Object.entries(QUALITY).map(([k, q]) => h('button', { type: 'button', 'aria-pressed': String(k === state.quality), onclick: () => this.#quality(k) }, q.label)));
    this.bar = h('i'); this.text = h('div', { class: 'load__t', role: 'status' }, 'Preparando el barrio'); this.go = h('button', { class: 'go', disabled: true, onclick: () => { saveKey(this.input.value); onStart('match'); } }, 'Cargando Sant Andreu'); this.free = h('button', { class: 'cta free', disabled: true, onclick: () => { saveKey(this.input.value); onStart('free'); } }, 'Pasear sin partida');
    this.box = h('div', { class: 'start__in' },
      h('h1', {}, h('span', {}, 'Bicing'), h('span', { class: 'hot' }, 'Sant Andreu')),
      h('p', { class: 'lead' }, 'Cinco minutos para saltarte todas las normas en bici. Ancla en una estación para guardar los puntos antes de que te pille la policía.'),
      h('details', { open: !!this.input.value }, h('summary', {}, 'Street View con tu clave de Google (opcional)'), h('div', { class: 'field' }, h('label', { for: 'gkey' }, 'Google Maps API Key (Opcional — Activa Street View 1:1)'), this.input, h('small', {}, 'Se guarda solo en este navegador y proyecta Street View real sobre las fachadas. Sin clave, el juego funciona completo.'))),
      h('div', { class: 'field' }, h('label', {}, 'Rendimiento'), this.seg),
      h('div', { class: 'load', 'aria-hidden': 'true' }, this.bar), this.text, this.go, this.free,
      h('p', { class: 'credits' }, 'Mapa © ', h('a', { href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener' }, 'OpenStreetMap contributors'), ' (ODbL), Overture Maps. Aceras, aparcamiento, árboles y cotas: ICGC (ortofoto 2025). Bicis: CityBikes. Fotos: Wikimedia Commons. Proyecto no oficial, sin relación con Bicing, B:SM ni Rockstar Games.'));
    this.el = h('section', { class: 'start' }, this.box); root.append(this.el);
  }
  #quality(k) { if (k === state.quality) return; store.setItem(STORAGE.quality, k); saveKey(this.input.value); location.reload(); }
  progress(p, text) { this.bar.style.width = `${Math.round(p * 100)}%`; this.text.textContent = `${text} · ${Math.round(p * 100)} %`; }
  ready(text) { this.bar.style.width = '100%'; this.text.textContent = text; this.go.disabled = this.free.disabled = false; this.go.textContent = 'JUGAR CONTRA BOTS'; }
  fail(msg) { this.text.textContent = ''; this.go.textContent = 'No se ha podido cargar'; this.box.append(h('p', { class: 'fatal', role: 'alert' }, msg)); }
  hide() { this.el.classList.add('off'); }
}

export class Hud {
  constructor(root, city, network) {
    this.city = city; this.net = network; this.t = 0; this.clockShown = state.clock; this.last = {};
    this.cv = h('canvas', { width: 528, height: 372, 'aria-label': 'Minimapa' }); this.g = this.cv.getContext('2d');
    this.sta = h('i'); this.bat = h('i'); this.batBox = h('div', { class: 'bar bat', title: 'Batería e-Bicing' }, this.bat); this.staBox = h('div', { class: 'bar', title: 'Stamina' }, this.sta); this.bars = h('div', { class: 'bars solo' }, this.staBox, this.batBox); this.batBox.style.display = 'none';
    this.street = h('b', {}, 'Sant Andreu'); this.sub = h('span', {}); this.clock = h('div', { class: 'clock' }); this.bal = h('div', { class: 'bal' }); this.mode = h('div', { class: 'mode' }, 'PHOTOREAL OSM'); this.timeName = h('span', {}); this.viewName = h('span', {}, 'Cámara');
    this.kmh = h('b', {}, '0'); this.ride = h('small'); this.pass = h('div', { class: 'pass', role: 'status' }); this.chain = 0; this.chainT = 0; this.speed = h('div', { class: 'speed' }, this.pass, this.kmh, h('em', {}, 'km/h'), this.ride); this.prompt = h('div', { class: 'prompt glass live' }); this.toasts = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }); this.dot = h('div', { class: 'dot' });
    this.el = h('div', { class: 'hud' }, h('div', { class: 'map' }, this.cv, this.bars), h('div', { class: 'street' }, this.street, this.sub),
      h('div', { class: 'top' }, this.clock, this.bal, this.mode, h('div', { class: 'keys' }, h('kbd', {}, 'T'), this.timeName, h('kbd', {}, 'V'), this.viewName, h('kbd', {}, 'M'), 'Movi')), this.speed, this.prompt, this.toasts, this.dot, this.attrib = h('div', { class: 'attrib' }, '© OpenStreetMap contributors'));
    root.append(this.el);
    bus.on(EV.VEHICLE_PASSED, (d) => this.#overtake(d)); bus.on(EV.BUMP, ({ kerb }) => { if (!kerb) this.chain = 0; }); bus.on(EV.TOAST, (d) => this.toast(d)); bus.on(EV.VISUAL_MODE, ({ mode, label }) => { this.mode.textContent = label; this.attrib.textContent = `${mode === 'osm' ? '' : 'Imágenes © Google, '}© OpenStreetMap contributors · ICGC`; }); bus.on(EV.GPS_ROUTE_SET, (d) => this.#route(d));
    bus.on(EV.TIME_OF_DAY_CHANGED, ({ preset }) => { this.timeName.textContent = preset.label; this.clockShown = preset.clock; }); bus.on(EV.CAMERA_CHANGED, ({ view }) => { this.viewName.textContent = view === 'first' ? 'Primera persona' : 'Tercera persona'; this.dot.classList.toggle('on', view === 'first'); });
    this.timeName.textContent = TIME_PRESETS[state.timeIndex].label; this.viewName.textContent = 'Tercera persona'; this.clockShown = TIME_PRESETS[state.timeIndex].clock;
  }
  /** Adelantamientos encadenados: se pierden al chocar o tras 12 s sin adelantar. */
  #overtake({ oncoming, gap }) { if (oncoming || state.match?.on) return; this.chain++; this.chainT = 12; this.pass.textContent = `${gap < 0.55 ? 'Por los pelos' : 'Adelantado'}${this.chain > 1 ? ` ×${this.chain}` : ''}`; this.pass.classList.remove('on'); void this.pass.offsetWidth; this.pass.classList.add('on'); }
  show() { this.el.classList.add('on'); }
  toast({ text, kind = 'info', ms = 3600 }) { const t = h('div', { class: `toast glass ${kind}` }, text); this.toasts.append(t); while (this.toasts.children.length > 4) this.toasts.firstChild.remove(); setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 380); }, ms); }

  // ------------------------------------------------------------ GPS
  #route(d) { if (d?.quiet) { const r = this.city.route(state.player, d); state.route = r ? { ...r, target: d } : null; return; } if (!d) { state.route = null; return; } const r = this.city.route(state.player, d); if (!r) { this.toast({ text: 'No hay ruta hasta ese punto', kind: 'warn' }); return; } state.route = { ...r, target: d }; this.toast({ text: `Ruta a ${d.label} · ${Math.round(r.length)} m`, kind: 'info' }); }
  #trackRoute() {
    const r = state.route; if (!r) return; const p = state.player, q = r.points; let best = 1e9, bi = 0, bx = 0, bz = 0;
    for (let i = 1; i < Math.min(q.length, 60); i++) { const dx = q[i].x - q[i - 1].x, dz = q[i].z - q[i - 1].z, t = Math.max(0, Math.min(1, ((p.x - q[i - 1].x) * dx + (p.z - q[i - 1].z) * dz) / (dx * dx + dz * dz || 1))), x = q[i - 1].x + dx * t, z = q[i - 1].z + dz * t, d = Math.hypot(p.x - x, p.z - z); if (d < best) { best = d; bi = i; bx = x; bz = z; } }
    if (best > 26) { const n = this.city.route(p, r.target); if (n) state.route = { ...n, target: r.target }; return; }
    const rest = [{ x: bx, z: bz }, ...q.slice(bi)]; r.points = rest; r.length = rest.reduce((s, v, i) => (i ? s + Math.hypot(v.x - rest[i - 1].x, v.z - rest[i - 1].z) : 0), 0);
    if (!state.match?.on && Math.hypot(p.x - r.target.x, p.z - r.target.z) < 9) { this.toast({ text: `Has llegado a ${r.target.label}`, kind: 'ok' }); bus.emit(EV.GPS_ROUTE_SET, null); }
  }

  // ------------------------------------------------------------ Minimapa
  #minimap() {
    const g = this.g, W = 528, H = 372, p = state.player, m = this.city.mapCanvas, z = p.mode === 'bike' ? 2.5 - Math.min(0.8, p.speed * 0.11) : 3.3, a = p.yaw ?? p.heading; this.zoom = (this.zoom || z) + (z - (this.zoom || z)) * 0.06;
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#171a22'; g.fillRect(0, 0, W, H); g.translate(W / 2, H * 0.62); g.rotate(a - Math.PI / 2); g.scale(this.zoom, this.zoom); g.translate(-p.x, -p.z);
    const b = this.city.bounds, s = m.mapScale, R = 150 / Math.min(this.zoom, 2) * 1.5, sx = Math.max(0, (p.x - R - b.minX) * s), sy = Math.max(0, (p.z - R - b.minZ) * s), ex = Math.min(m.width, (p.x + R - b.minX) * s), ey = Math.min(m.height, (p.z + R - b.minZ) * s); if (ex > sx && ey > sy) g.drawImage(m, sx, sy, ex - sx, ey - sy, b.minX + sx / s, b.minZ + sy / s, (ex - sx) / s, (ey - sy) / s);
    if (state.route) strokeRoute(g, state.route.points, 4.2 / this.zoom * 2);
    const M = g.getTransform(), pin = (x, y, color, label, big) => { const q = M.transformPoint({ x, y }); const ox = q.x, oy = q.y; q.x = Math.max(20, Math.min(W - 20, q.x)); q.y = Math.max(20, Math.min(H - 20, q.y)); if (!big && (ox !== q.x || oy !== q.y)) return; g.setTransform(1, 0, 0, 1, q.x, q.y); g.beginPath(); g.arc(0, 0, big ? 17 : 13, 0, 7); g.fillStyle = color; g.fill(); g.lineWidth = 3; g.strokeStyle = '#14101f'; g.stroke(); g.fillStyle = '#14101f'; g.font = `800 ${big ? 19 : 15}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, 0, 1); };
    if (state.match?.on) { const blink = Math.floor(performance.now() / 220) % 2; for (const r of state.match.riders) if (!r.me) pin(r.x, r.z, r.color, r.name[0], false); for (const c of state.match.cops) if (!c.leaving) pin(c.body.x, c.body.z, blink ? '#3d6bff' : '#ffffff', '!', c.target.me); }
    const T = state.route?.target.stationId; for (const q of this.net.stations) if (q.id !== T) pin(q.x, q.z, PIN[availability(q)], state.bike ? q.free : q.bikes, false); const tg = this.net.get(T); if (tg) pin(tg.x, tg.z, '#ff5fa2', state.bike ? tg.free : tg.bikes, true);
    g.setTransform(1, 0, 0, 1, W / 2, H * 0.62); g.rotate(a - p.heading); g.beginPath(); g.moveTo(0, -17); g.lineTo(12, 13); g.lineTo(0, 6); g.lineTo(-12, 13); g.closePath(); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 3; g.strokeStyle = '#14101f'; g.stroke();
   const na = a - Math.PI / 2, nx = W / 2 + Math.sin(na) * 400, ny = H * 0.62 - Math.cos(na) * 400, k = Math.min(1, ...[[nx, W / 2, W], [ny, H * 0.62, H]].map(([v, c, L]) => (v < 18 ? (c - 18) / (c - v) : v > L - 18 ? (L - 18 - c) / (v - c) : 1))); g.setTransform(1, 0, 0, 1, W / 2 + (nx - W / 2) * k, H * 0.62 + (ny - H * 0.62) * k); g.fillStyle = 'rgba(20,16,31,.8)'; g.beginPath(); g.arc(0, 0, 14, 0, 7); g.fill(); g.fillStyle = '#fff'; g.font = '800 16px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('N', 0, 1);
  }

  /** Junto a una estación: elegir eléctrica o mecánica, o anclar la bici que se lleva. */
  #prompt(s) {
    const best = Math.max(0, ...s.docks.map((b) => (b?.type === 'electric' ? b.battery : 0))), pref = this.net.preferred(s), k = [s.id, !!state.bike, s.free, s.electric, s.mechanical, best, pref, state.match?.on ? state.match.me.carry : '', state.player.speed > 3.2].join(); if (this.last.prompt === k) return; this.last.prompt = k;
    if (state.bike) { this.prompt.replaceChildren(h('button', { class: 'pick', disabled: !s.free, onclick: () => bus.emit(EV.BIKE_DOCK_REQUEST, { stationId: s.id }) }, h('kbd', {}, 'E'), h('span', {}, h('b', {}, !s.free ? 'Estación llena' : !state.match?.on ? 'Anclar la bici aquí' : state.player.speed > 3.2 ? 'Frena para guardar' : `Guardar ${state.match.me.carry.toLocaleString('es-ES')} puntos`), h('small', {}, s.free === 1 ? 'Queda 1 hueco' : `${s.free} huecos libres`)))); return; }
    if (!s.bikes) { this.prompt.replaceChildren(h('span', { class: 'none' }, 'Estación vacía. Busca otra en Movi')); return; }
    const pick = (type, n, name, info, key) => h('button', { class: `pick${pref === type ? ' pref' : ''}`, disabled: !n, onclick: () => bus.emit(EV.BIKE_UNLOCK_REQUEST, { stationId: s.id, type, method: 'QR' }) }, h('kbd', {}, key), h('span', {}, h('b', {}, name), h('small', {}, n ? info : 'No quedan')));
    this.prompt.replaceChildren(pick('electric', s.electric, 'Eléctrica', `${s.electric} libres, hasta ${Math.round(best)} %`, '1'), pick('mechanical', s.mechanical, 'Mecánica', `${s.mechanical} libres, sin batería`, '2'));
  }

  #set(k, el, v) { if (this.last[k] !== v) { this.last[k] = v; el.textContent = v; } }
  update(dt) {
    const p = state.player; this.clockShown = (this.clockShown + dt / 2) % 1440; state.clock = this.clockShown; this.t -= dt; if (this.t > 0) return; this.t = 1 / 30; if (this.chainT > 0 && (this.chainT -= 1 / 30) <= 0) this.chain = 0; this.frame = (this.frame || 0) + 1;
    if (this.frame % 6 === 0) this.#trackRoute(); this.#minimap();
    const m = Math.floor(this.clockShown); this.#set('clock', this.clock, `${String((m / 60) | 0).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`); this.#set('bal', this.bal, formatEuro(state.balance)); this.#set('street', this.street, p.street || 'Sant Andreu'); const r = state.route; this.sub.className = r ? 'gps' : ''; this.#set('sub', this.sub, r ? `${r.target.label} a ${Math.round(r.length)} m` : 'Sant Andreu del Palomar, 08030');
    this.sta.style.width = `${p.stamina}%`; this.staBox.classList.toggle('warn', p.stamina < 20); const e = state.bike?.type === 'electric'; this.batBox.style.display = e ? '' : 'none'; this.bars.classList.toggle('solo', !e); if (e) { this.bat.style.width = `${state.bike.battery}%`; this.batBox.classList.toggle('warn', state.bike.battery < 15); }
    this.speed.classList.toggle('on', p.mode === 'bike'); this.#set('kmh', this.kmh, String(Math.round(p.speed * 3.6))); if (state.ride) this.#set('ride', this.ride, `${formatTime(state.ride.seconds)}   ${(state.ride.distance / 1000).toFixed(2).replace('.', ',')} km${e ? `   ${Math.round(state.bike.battery)} %` : ''}${Math.abs(p.grade) > 0.012 ? `   ${p.grade < 0 ? 'Bajada' : 'Subida'} ${Math.round(Math.abs(p.grade) * 100)} %` : ''}`); this.speed.classList.toggle('fast', p.speed * 3.6 > 24.4);
    const s = state.nearStation, on = !!s && !state.phoneOpen && state.started; this.prompt.classList.toggle('on', on); if (on) this.#prompt(s);
  }
}
