// [Dev B] Controles táctiles: palanca flotante a la izquierda y botones a la derecha. Escribe en state.touch, que lee playerAndBike.js.
import { state } from '../core/eventBus.js';
import { h } from './hud.js';

export const isTouch = () => matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('touch');
const key = (code) => { for (const t of ['keydown', 'keyup']) dispatchEvent(new KeyboardEvent(t, { code, bubbles: true })); };

export class TouchControls {
  constructor(root) {
    this.T = state.touch = { on: true, x: 0, y: 0, run: false, brake: false, skid: false }; document.documentElement.classList.add('touch');
    this.knob = h('i'); this.ring = h('div', { class: 'stick' }, this.knob); this.zone = h('div', { class: 'zone live', 'aria-label': 'Palanca de movimiento' }, this.ring);
    const hold = (cls, text, field) => { const b = h('button', { class: `tb live ${cls}`, 'aria-label': text }, text), set = (v) => (e) => { e.preventDefault(); this.T[field] = v; b.classList.toggle('on', v); if (v) navigator.vibrate?.(8); }; b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); set(true)(e); }); for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, set(false)); return b; };
    const tap = (cls, text, code) => h('button', { class: `tb live ${cls}`, onpointerdown: (e) => { e.preventDefault(); key(code); } }, text);
    this.run = hold('run', 'Correr', 'run'); this.brake = hold('brake', 'Freno', 'brake'); this.skid = hold('skid', 'Derrape', 'skid'); this.bell = tap('bell', 'Timbre', 'KeyH');
    this.el = h('div', { class: 'touchpad' }, this.zone, this.run, this.brake, this.skid, this.bell, tap('mini view', 'Cámara', 'KeyV'), tap('mini time', 'Hora', 'KeyT')); root.prepend(this.el); // debajo del HUD: la zona de la palanca no debe tapar los botones de la estación
    const z = this.zone; let id = null, ox = 0, oy = 0; const R = 54;
    z.addEventListener('pointerdown', (e) => { if (id !== null) return; e.preventDefault(); id = e.pointerId; z.setPointerCapture(id); const b = z.getBoundingClientRect(); ox = e.clientX; oy = e.clientY; this.ring.style.cssText = `left:${ox - b.left}px;top:${oy - b.top}px;bottom:auto`; this.ring.classList.add('on'); });
    z.addEventListener('pointermove', (e) => { if (e.pointerId !== id) return; const dx = e.clientX - ox, dy = e.clientY - oy, l = Math.hypot(dx, dy), k = l > R ? R / l : 1; this.knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`; const q = l < 7 ? 0 : 1; this.T.x = (q * dx * k) / R; this.T.y = (-q * dy * k) / R; });
    const end = (e) => { if (e.pointerId !== id) return; id = null; this.T.x = this.T.y = 0; this.knob.style.transform = ''; this.ring.style.cssText = ''; this.ring.classList.remove('on'); }; for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) z.addEventListener(t, end);
    for (const t of ['gesturestart', 'contextmenu', 'dblclick']) document.addEventListener(t, (e) => e.preventDefault());
  }
  update() {
    const bike = !!state.bike, on = state.started && !state.phoneOpen; if (this.was === `${bike}${on}`) return; this.was = `${bike}${on}`;
    this.el.classList.toggle('on', on); this.el.classList.toggle('bike', bike); this.run.textContent = !bike ? 'Correr' : state.bike.type === 'electric' ? 'Turbo' : 'Esprint';
    if (!on) Object.assign(this.T, { x: 0, y: 0, run: false, brake: false, skid: false });
  }
}
