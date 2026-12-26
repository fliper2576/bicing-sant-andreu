// [Dev B] Smartphone Movi: mapa interactivo, fichas de estación, alquiler NFC/QR, trayecto en curso, resumen y ajustes.
import { FLEET, QUALITY, STORAGE, TIME_PRESETS, clamp, formatEuro, formatTime, store } from '../core/config.js';
import { bus, state, EV } from '../core/eventBus.js';
import { availability } from '../bicing/bicingNetwork.js';
import { h, PIN, savedKey, saveKey, strokeRoute } from './hud.js';

const km = (m) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(2).replace('.', ',')} km`);

export class MoviApp {
  /** media.mediaFor(lat, lon) -> { kind, src, credit, link? } lo aporta StreetViewWorldEngine. */
  constructor(root, { city, network, media, sound }) {
    Object.assign(this, { city, net: network, media, sound }); this.tab = 'map'; this.sel = null; this.summary = null; this.view = { x: 60, z: 40, s: 0.55 };
    this.clock = h('span'); this.cv = h('canvas'); this.map = h('div', { class: 'pmap' }, this.cv); this.badge = h('span', { class: 'badge' }, 'SIM REALISTA'); this.global = h('p'); this.head = h('div', { class: 'phead glass' }, h('h2', {}, 'Movi', this.badge), this.global); this.sheet = h('div', { class: 'sheet glass' });
    this.tabs = h('div', { class: 'tabs' }, [['map', 'Mapa'], ['list', 'Estaciones'], ['ride', 'Trayecto'], ['settings', 'Ajustes']].map(([k, t]) => h('button', { 'data-t': k, onclick: () => this.go(k) }, t)));
    this.screen = h('div', { class: 'screen' }, h('div', { class: 'sbar' }, this.clock, h('button', { class: 'close', 'aria-label': 'Cerrar Movi', onclick: () => this.toggle(false) }, 'Cerrar')), this.map, this.head, this.sheet, this.tabs); this.phone = h('div', { class: 'phone', role: 'dialog', 'aria-label': 'Movi' }, this.screen);
    this.btn = h('button', { class: 'phonebtn live', 'aria-label': 'Abrir Movi', onclick: () => this.toggle() }, h('span', {}, 'Movi', h('small', {}, 'M'))); root.append(this.btn, this.phone);
    addEventListener('keydown', (e) => { if (!state.started || /INPUT/.test(e.target.tagName)) return; if (e.code === 'KeyM' || e.code === 'Tab') { e.preventDefault(); if (!e.repeat) this.toggle(); } if (e.code === 'Escape' && state.phoneOpen) this.toggle(false); });
    this.#pan(); this.#stats({ live: state.live, city: network.cityStats });
    bus.on(EV.LIVE_STATUS, (d) => this.#stats(d)); bus.on(EV.STATION_UPDATED, ({ station }) => { if (!state.phoneOpen) return; if (this.tab === 'map' && this.sel === station.id) this.render(); });
    bus.on(EV.BIKE_UNLOCKED, () => { this.summary = null; this.sel = null; setTimeout(() => this.toggle(false), 350); }); bus.on(EV.BIKE_DOCKED, ({ summary }) => { if (state.match?.on) return; this.summary = summary; this.tab = 'ride'; setTimeout(() => this.toggle(true), 500); });
    bus.on(EV.NFC, () => { if (!state.phoneOpen) return; const n = h('div', { class: 'nfc' }, h('i'), 'Conectando con el anclaje'); this.screen.append(n); setTimeout(() => n.remove(), 720); }); bus.on(EV.VISUAL_MODE, () => { if (state.phoneOpen && this.tab === 'map' && this.sel) this.render(); });
  }

  toggle(open = !state.phoneOpen) {
    if (open === state.phoneOpen) return; state.phoneOpen = open; this.phone.classList.toggle('on', open); bus.emit(EV.PHONE_TOGGLED, { open });
    if (open) { if (this.tab === 'map' && !this.sel) { const s = state.nearStation; this.view.x = state.player.x; this.view.z = state.player.z; if (s && !state.bike) this.sel = s.id; } this.render(); } else document.activeElement?.blur?.();
  }
  go(t) { this.tab = t; this.sel = null; if (t !== 'ride') this.summary = null; this.render(); }
  #stats({ live, city }) { this.badge.textContent = live ? 'LIVE BCN' : 'SIM REALISTA'; this.badge.classList.toggle('live-on', live); const n = (v) => v.toLocaleString('es-ES', { useGrouping: 'always' }), e = city.bikes ? Math.round((city.electric / city.bikes) * 1000) / 10 : 62.5; this.global.textContent = live ? `Barcelona ahora: ${n(city.stations)} estaciones, ${n(city.bikes)} bicis ancladas, ${String(e).replace('.', ',')} % eléctricas` : `Barcelona: ${FLEET.stations} estaciones, ${n(FLEET.bikes)} bicis, 62,5 % eléctricas`; if (state.phoneOpen && this.tab !== 'settings') this.render(); }
  #dist(s) { return Math.hypot(s.x - state.player.x, s.z - state.player.z); }

  // ------------------------------------------------------------ Vistas
  render() {
    for (const b of this.tabs.children) b.setAttribute('aria-pressed', String(b.dataset.t === this.tab)); const y = this.sheet.scrollTop, key = `${this.tab}${this.sel || ''}`; this.sheet.classList.toggle('full', this.tab === 'list' || this.tab === 'settings'); this.head.style.display = this.tab === 'list' || this.tab === 'settings' ? 'none' : '';
    this.sheet.replaceChildren(...{ map: () => this.#mapSheet(), list: () => this.#list(), ride: () => this.#ride(), settings: () => this.#settings() }[this.tab]()); this.sheet.scrollTop = key === this.key ? y : 0; this.key = key;
  }
  #row(s) { return h('button', { onclick: () => { this.tab = 'map'; this.sel = s.id; this.view.x = s.x; this.view.z = s.z + 130; this.view.s = 1.1; this.render(); } }, h('i', { class: `st ${availability(s)}` }), h('span', {}, h('b', {}, s.name), h('small', {}, `A ${km(this.#dist(s))} · ${s.electric} eléctricas, ${s.mechanical} mecánicas`)), h('em', { title: state.bike ? 'Huecos libres' : 'Bicis disponibles' }, state.bike ? s.free : s.bikes)); }
  #mapSheet() {
    const s = this.sel && this.net.get(this.sel); if (s) return this.#station(s);
    const near = [...this.net.stations].sort((a, b) => this.#dist(a) - this.#dist(b)).filter((q) => (state.bike ? q.free > 0 : q.bikes > 0)).slice(0, 3); return [h('h3', {}, state.bike ? 'Dónde devolverla' : 'Bicis cerca de ti'), h('div', { class: 'list' }, near.map((q) => this.#row(q)))];
  }
  #list() { const L = [...this.net.stations].sort((a, b) => this.#dist(a) - this.#dist(b)); return [h('h3', {}, `${L.length} estaciones en Sant Andreu`), h('p', { class: 'sub' }, state.bike ? 'El número indica huecos libres.' : 'El número indica bicis disponibles.'), h('div', { class: 'list' }, L.map((s) => this.#row(s)))]; }

  #station(s) {
    const d = this.net.distance(s, state.player.x, state.player.z), close = d < 10, img = h('img', { alt: `Entorno de ${s.name}`, crossorigin: 'anonymous' }), cap = h('span', {}, 'Buscando imagen del entorno'), box = h('div', { class: 'photo' }, img, cap);
    if (this.mediaCache?.id === s.id && this.mediaCache.mode === state.visualMode) this.#photo(img, cap, this.mediaCache.m); else this.media.mediaFor(s.lat, s.lon).then((m) => { this.mediaCache = { id: s.id, mode: state.visualMode, m }; this.#photo(img, cap, m); }).catch(() => this.#photo(img, cap, null));
    const bats = s.docks.filter((b) => b?.type === 'electric').sort((a, b) => b.battery - a.battery), ask = (type) => bus.emit(EV.BIKE_UNLOCK_REQUEST, { stationId: s.id, type, method: 'NFC' });
    const actions = state.bike ? [h('button', { class: 'cta main', disabled: !close || !s.free, onclick: () => bus.emit(EV.BIKE_DOCK_REQUEST, { stationId: s.id }) }, close ? (s.free ? 'Devolver la bici aquí' : 'Sin huecos libres') : `Acércate para devolverla (${km(d)})`)]
      : close ? [h('div', { class: 'row2' }, h('button', { class: 'cta main', disabled: !s.electric, onclick: () => ask('electric') }, 'Eléctrica'), h('button', { class: 'cta main', disabled: !s.mechanical, onclick: () => ask('mechanical') }, 'Mecánica')), h('p', { class: 'sub' }, 'Desbloquear con Movi (QR/NFC)')] : [h('button', { class: 'cta main', disabled: true }, `Acércate para desbloquear (${km(d)})`)];
    const on = state.route?.target.stationId === s.id;
    return [h('h3', {}, s.name), h('p', { class: 'sub' }, `08030 Barcelona, a ${km(d)}${s.live ? ' · datos en vivo' : ''}`), h('button', { class: 'x', 'aria-label': 'Cerrar ficha', onclick: () => { this.sel = null; this.render(); } }, '✕'), box,
      h('div', { class: 'nums' }, h('div', {}, h('b', {}, s.electric), h('span', {}, 'eléctricas')), h('div', {}, h('b', {}, s.mechanical), h('span', {}, 'mecánicas')), h('div', {}, h('b', {}, s.free), h('span', {}, 'huecos'))),
      bats.length ? h('div', { class: 'bats', 'aria-label': 'Batería de cada eléctrica' }, bats.map((b) => h('i', { class: b.battery < 20 ? 'lo' : b.battery < 50 ? 'mid' : 'hi' }, `${Math.round(b.battery)} %`))) : null,
      ...actions, h('button', { class: 'cta', style: 'margin-top:8px', onclick: () => { bus.emit(EV.GPS_ROUTE_SET, on ? null : { stationId: s.id, label: s.name, x: s.x - (s.out?.x || 0) * 1.6, z: s.z - (s.out?.z || 0) * 1.6 }); this.render(); } }, on ? 'Quitar ruta GPS' : 'Ruta GPS')].filter(Boolean);
  }
  #photo(img, cap, m) { if (!m) { cap.textContent = 'Sin foto disponible de esta calle'; return; } img.onload = () => img.classList.add('ok'); img.onerror = () => { cap.textContent = 'No se ha podido cargar la imagen'; }; img.src = m.src; cap.textContent = m.kind === 'google' ? `Street View · ${m.credit}` : `${m.credit}${m.distance > 350 ? ' (Sant Andreu)' : ''}`; }

  #ride() {
    const S = this.summary; if (S) return [h('h3', {}, 'Trayecto terminado'), h('p', { class: 'sub' }, `De ${S.from} a ${S.to}`), h('div', { class: 'big' }, formatEuro(S.cost)), h('dl', { class: 'kv' }, ...[['Duración', formatTime(S.seconds)], ['Distancia', km(S.distance)], ['Velocidad media', `${S.avg.toFixed(1).replace('.', ',')} km/h`], ['CO₂ ahorrado', S.co2 < 1 ? `${Math.round(S.co2 * 1000)} g` : `${S.co2.toFixed(2).replace('.', ',')} kg`], ['Energía', `${Math.round(S.kcal)} kcal`], ['Bici', `${S.type === 'electric' ? `Eléctrica, ${S.battery} %` : 'Mecánica'}`], ['Saldo Movi', formatEuro(S.balance)]].flatMap(([a, b]) => [h('dt', {}, a), h('dd', {}, b)])), h('button', { class: 'cta main', onclick: () => { this.summary = null; this.toggle(false); this.tab = 'map'; } }, 'Seguir explorando')];
    const r = state.ride; if (r) { this.rideT = h('div', { class: 'big' }, formatTime(r.seconds)); this.rideD = h('dd'); this.rideC = h('dd'); this.rideE = h('dd'); this.#rideTick(); return [h('h3', {}, state.bike?.type === 'electric' ? 'En una Bicing eléctrica' : 'En una Bicing mecánica'), this.rideT, h('dl', { class: 'kv' }, h('dt', {}, 'Distancia'), this.rideD, h('dt', {}, 'Coste actual'), this.rideC, h('dt', {}, 'CO₂ ahorrado'), this.rideE), h('button', { class: 'cta main', onclick: () => { const s = [...this.net.stations].filter((q) => q.free).sort((a, b) => this.#dist(a) - this.#dist(b))[0]; if (s) { this.go('map'); this.sel = s.id; this.render(); } } }, 'Buscar dónde devolverla')]; }
    let st = {}; try { st = JSON.parse(store.getItem(STORAGE.stats)) || {}; } catch { st = {}; } return [h('h3', {}, 'Sin trayecto en curso'), h('dl', { class: 'kv' }, h('dt', {}, 'Trayectos hechos'), h('dd', {}, st.rides || 0), h('dt', {}, 'Distancia total'), h('dd', {}, km((st.km || 0) * 1000)), h('dt', {}, 'CO₂ ahorrado'), h('dd', {}, `${(st.co2 || 0).toFixed(2).replace('.', ',')} kg`), h('dt', {}, 'Saldo Movi'), h('dd', {}, formatEuro(state.balance))), h('button', { class: 'cta', onclick: () => { this.net.topUp(10); this.render(); } }, 'Recargar 10 € de juego')];
  }
  #rideTick() { const r = state.ride; if (!r || !this.rideT) return; this.rideT.textContent = formatTime(r.seconds); this.rideD.textContent = km(r.distance); this.rideC.textContent = formatEuro(this.net.fare(r.type, r.seconds)); this.rideE.textContent = `${Math.round((r.distance / 1000) * 120)} g`; }

  #settings() {
    const inp = h('input', { id: 'gkey2', type: 'password', autocomplete: 'off', placeholder: 'AIza…', value: savedKey() }), seg = (items, cur, fn, two) => h('div', { class: `seg${two ? ' two' : ''}` }, items.map(([k, t]) => h('button', { 'aria-pressed': String(k === cur), onclick: () => { fn(k); this.render(); } }, t)));
    return [h('h3', {}, 'Ajustes'), h('h4', {}, 'Hora del día'), seg(TIME_PRESETS.map((p, i) => [i, p.label]), state.timeIndex, (i) => bus.emit(EV.TIME_NEXT, { index: i }), true), h('h4', {}, 'Rendimiento'), seg(Object.entries(QUALITY).map(([k, q]) => [k, q.label]), state.quality, (k) => bus.emit(EV.QUALITY_CHANGED, { quality: k })), h('p', { class: 'sub' }, 'La resolución y las sombras cambian al momento. Las texturas y el tráfico, al recargar la página.'),
      h('div', { class: 'field', style: 'margin-top:18px' }, h('label', { for: 'vol' }, 'Volumen'), h('input', { id: 'vol', type: 'range', min: 0, max: 1, step: 0.05, value: this.sound.volume, oninput: (e) => this.sound.setVolume(+e.target.value) })), h('div', { class: 'field' }, h('label', { for: 'gkey2' }, 'Google Maps API Key'), inp, h('small', {}, 'Solo se guarda en este navegador.')), h('button', { class: 'cta', onclick: () => { saveKey(inp.value); bus.emit(EV.TOAST, { text: inp.value.trim() ? 'Clave guardada. Verificando con Google.' : 'Clave borrada', kind: 'info' }); } }, 'Guardar clave'),
      state.touch ? null : h('h4', {}, 'Controles'), state.touch ? null : h('div', { class: 'help' }, ...[['WASD', 'Moverse o pedalear'], ['Ratón', 'Mirar (clic para capturar). También flechas'], ['Shift', 'Correr, esprintar o turbo eléctrico'], ['Espacio', 'Freno trasero y derrape'], ['1 / 2', 'Coger una eléctrica o una mecánica'], ['E', 'Coger la última elegida o anclar la bici'], ['H / B', 'Timbre'], ['V', 'Primera o tercera persona'], ['T', 'Hora del día'], ['M / Tab', 'Abrir o cerrar Movi']].flatMap(([k, t]) => [h('kbd', {}, k), h('span', {}, t)]))].filter(Boolean);
  }

  // ------------------------------------------------------------ Mapa
  #pan() {
    let d = null; const pts = new Map(), m = this.map;
    m.addEventListener('pointerdown', (e) => { m.setPointerCapture(e.pointerId); pts.set(e.pointerId, e); d = { x: e.clientX, y: e.clientY, moved: 0 }; });
    m.addEventListener('pointermove', (e) => { if (!pts.has(e.pointerId) || !d) return; if (pts.size === 2) { const o = [...pts.entries()].find(([i]) => i !== e.pointerId)[1], p = pts.get(e.pointerId), a = Math.hypot(p.clientX - o.clientX, p.clientY - o.clientY), b = Math.hypot(e.clientX - o.clientX, e.clientY - o.clientY); this.view.s = clamp((this.view.s * b) / Math.max(a, 1), 0.2, 4); d.moved = 99; } else { const dx = e.clientX - d.x, dy = e.clientY - d.y; this.view.x -= dx / this.view.s; this.view.z -= dy / this.view.s; d.moved += Math.abs(dx) + Math.abs(dy); d.x = e.clientX; d.y = e.clientY; } pts.set(e.pointerId, e); });
    const up = (e) => { if (pts.delete(e.pointerId) && d && d.moved < 6 && e.type === 'pointerup') this.#pick(e); if (!pts.size) d = null; }; m.addEventListener('pointerup', up); m.addEventListener('pointercancel', up);
    m.addEventListener('wheel', (e) => { e.preventDefault(); this.view.s = clamp(this.view.s * Math.exp(-e.deltaY * 0.0014), 0.2, 4); }, { passive: false });
  }
  #pick(e) { const r = this.cv.getBoundingClientRect(), x = (e.clientX - r.left - r.width / 2) / this.view.s + this.view.x, z = (e.clientY - r.top - r.height / 2) / this.view.s + this.view.z; let b = null, bd = 24 / this.view.s; for (const s of this.net.stations) { const d = Math.hypot(s.x - x, s.z - z); if (d < bd) { bd = d; b = s; } } this.sel = b ? b.id : null; this.render(); }
  #draw() {
    const w = this.map.clientWidth, H = this.map.clientHeight, k = Math.min(2, devicePixelRatio || 1); if (!w) return; if (this.cv.width !== Math.round(w * k)) { this.cv.width = Math.round(w * k); this.cv.height = Math.round(H * k); } const g = this.cv.getContext('2d'), v = this.view, b = this.city.bounds, m = this.city.mapCanvas; v.x = clamp(v.x, b.minX, b.maxX); v.z = clamp(v.z, b.minZ, b.maxZ);
    g.setTransform(k, 0, 0, k, 0, 0); g.fillStyle = '#14161e'; g.fillRect(0, 0, w, H); g.translate(w / 2, H / 2); g.scale(v.s, v.s); g.translate(-v.x, -v.z); g.imageSmoothingQuality = 'high'; g.drawImage(m, b.minX, b.minZ, m.width / m.mapScale, m.height / m.mapScale); if (state.route) strokeRoute(g, state.route.points, 4.5 / v.s);
    const at = (x, z) => { g.setTransform(k, 0, 0, k, ((x - v.x) * v.s + w / 2) * k, ((z - v.z) * v.s + H / 2) * k); };
    for (const s of this.net.stations) { at(s.x, s.z); const on = s.id === this.sel, r = on ? 17 : s.main ? 13 : 10; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fillStyle = PIN[availability(s)]; g.fill(); g.lineWidth = on ? 4 : 2.5; g.strokeStyle = on ? '#fff' : '#14101f'; g.stroke(); g.fillStyle = '#14101f'; g.font = `800 ${on ? 16 : s.main ? 13 : 11}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(state.bike ? s.free : s.bikes, 0, 0.5); }
    const p = state.player; at(p.x, p.z); g.rotate(-p.heading); g.beginPath(); g.moveTo(12, 0); g.lineTo(-8, 8); g.lineTo(-4, 0); g.lineTo(-8, -8); g.closePath(); g.fillStyle = '#5bb8ff'; g.fill(); g.lineWidth = 2.5; g.strokeStyle = '#fff'; g.stroke();
  }
  update() { if (!state.phoneOpen) return; const m = Math.floor(state.clock); this.clock.textContent = `${String((m / 60) | 0).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; if (this.tab === 'map' || this.tab === 'ride') this.#draw(); if (this.tab === 'ride') this.#rideTick(); }
}
