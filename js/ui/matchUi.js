// [Dev B] Interfaz de la partida rápida: cuenta atrás, marcador, clasificación, aviso de policía y resultado.
import { formatTime } from '../core/config.js';
import { bus, state, EV } from '../core/eventBus.js';
import { h } from './hud.js';

const n = (v) => Math.round(v).toLocaleString('es-ES', { useGrouping: 'always' }), ord = (v) => `${v}.º`;

export class MatchUi {
  constructor(root, hud) {
    this.hud = hud; this.t = 0; this.last = {}; this.html = document.documentElement;
    this.time = h('b', { class: 'mtime' }, '5:00'); this.pos = h('span', { class: 'mpos' }); this.pips = h('div', { class: 'mpips', 'aria-label': 'Nivel de búsqueda' }, [0, 1, 2].map(() => h('i'))); this.near = h('span', { class: 'mnear' });
    this.top = h('div', { class: 'mtop' }, this.time, this.pos, this.pips, this.near); this.rank = h('ol', { class: 'mrank' });
    this.carry = h('div', { class: 'mcarry' }, this.pts = h('b', {}, '0'), h('small', {}, 'en juego'), this.mult = h('em')); hud.speed.insertBefore(this.carry, hud.kmh);
    this.grab = h('div', { class: 'mgrab', role: 'status' }, h('span', {}, '¡Te pillan! Acelera'), h('div', {}, this.grabBar = h('i'))); this.big = h('div', { class: 'mbig', role: 'status' }); this.flash = h('div', { class: 'mflash' });
    this.btn = h('button', { class: 'mbtn live', onclick: () => this.#button() }, 'Reto'); this.offer = h('div', { class: 'moffer glass live', role: 'dialog', 'aria-label': 'Reto' }); this.end = h('section', { class: 'mend', role: 'dialog', 'aria-label': 'Resultado de la partida' });
    this.el = h('div', { class: 'match' }, this.flash, this.top, this.rank, this.grab, this.big, this.btn, this.offer, this.end); root.append(this.el);
    bus.on(EV.BIKE_UNLOCKED, () => { if (!state.match.on) this.offerT = setTimeout(() => { if (state.bike && !state.match.on) this.#ask(); }, 1100); }); bus.on(EV.BIKE_DOCKED, () => this.#close()); bus.on(EV.PHONE_TOGGLED, ({ open }) => { if (open) this.#close(); });
    addEventListener('keydown', (e) => { if (e.repeat || !state.started || !state.bike || state.match.on || state.phoneOpen || /INPUT/.test(e.target.tagName)) return; if (e.code === 'KeyR') this.#choose(); else if (e.code === 'Digit1' && this.choosing) this.#bots(); else if (e.code === 'Escape') this.#close(); });
    bus.on(EV.MATCH_STARTED, () => { this.#close(); this.html.classList.add('in-match'); this.end.classList.remove('on'); this.last = {}; this.said = null; }); bus.on(EV.MATCH_ENDED, (d) => this.#result(d)); bus.on(EV.INFRACTION, (d) => this.#infraction(d));
    bus.on(EV.POINTS_BANKED, ({ rider, points }) => { if (!rider.me) return; this.#say(points ? `+${n(points)}` : 'Bici anclada', points ? 'Puntos guardados. Coge otra bici' : 'Coge otra bici para seguir', 'ok'); });
    bus.on(EV.BUSTED, ({ rider, lost }) => { if (rider.me) this.#say('Multa', lost ? `Pierdes ${n(lost)} puntos` : 'No llevabas puntos', 'bad'); else if (lost > 150) bus.emit(EV.TOAST, { text: `La policía ha multado a ${rider.name}: pierde ${n(lost)}`, kind: 'info', ms: 2400 }); });
    bus.on(EV.POLICE, ({ from, to }) => { if (from && from.me) this.#say('¡Te libras!', `La policía va ahora a por ${to.name}`, 'ok'); else if (from && to?.me) this.#say('¡Policía!', `${from.name} te la ha pasado`, 'blue'); else this.#say('¡Policía!', 'Escapa o ancla la bici', 'blue'); });
  }
  // ------------------------------------------------------------ Ofrecer el reto al coger una bici
  #show(...nodes) { clearTimeout(this.offerT); this.offer.replaceChildren(...nodes); this.offer.classList.add('on'); this.html.classList.add('asking'); }
  #close() { clearTimeout(this.offerT); this.choosing = false; this.offer.classList.remove('on'); this.html.classList.remove('asking'); }
  #ask() {
    this.#show(h('b', {}, '¿Iniciar un reto?'), h('p', {}, 'Cinco minutos. Gana quien guarde más puntos.'), h('div', { class: 'row' }, h('button', { class: 'cta main', onclick: () => this.#choose() }, h('kbd', {}, 'R'), 'Iniciar reto'), h('button', { class: 'cta', onclick: () => this.#close() }, 'Ahora no')));
    this.offerT = setTimeout(() => this.#close(), 12000);
  }
  #choose() {
    document.exitPointerLock?.(); const opt = (title, text, o) => h('button', { class: 'pick', ...o }, h('span', {}, h('b', {}, title), h('small', {}, text)));
    this.#show(h('b', {}, '¿Contra quién?'), opt('Contra bots', `4 rivales que se adaptan a ti. Nivel ${1 + Math.round(state.match.level * 9)} de 10`, { onclick: () => this.#bots() }), opt('Con amigos', 'Todavía no está disponible', { disabled: true }), h('button', { class: 'cta', onclick: () => this.#close() }, 'Seguir en modo libre')); this.choosing = true;
  }
  #bots() { this.#close(); bus.emit(EV.MATCH_START, {}); }
  #button() { if (!state.match.on) { this.#choose(); return; } if (this.sure) { this.#leave(); return; } this.sure = true; this.btn.textContent = '¿Seguro?'; setTimeout(() => { this.sure = false; this.last.btn = null; }, 2600); }
  #leave() { this.sure = false; bus.emit(EV.MATCH_LEAVE, {}); this.html.classList.remove('in-match'); this.end.classList.remove('on'); this.big.className = 'mbig'; this.last = {}; }
  #say(title, text, kind) { this.big.className = 'mbig'; void this.big.offsetWidth; this.big.replaceChildren(h('b', {}, title), h('span', {}, text)); this.big.className = `mbig on ${kind}`; }
  #infraction({ label, points, stream, kind }) {
    const p = this.hud.pass, now = performance.now(); if (stream) { if (this.said && now - this.said.at < 900 && this.said.kind !== kind) return; const same = this.said?.kind === kind && now - this.said.at < 1200; const sum = (same ? this.said.sum : 0) + points; this.said = { kind, at: now, sum }; p.textContent = `+${n(sum)} ${label}`; if (!same) { p.classList.remove('on'); p.classList.add('hold'); } clearTimeout(this.hold); this.hold = setTimeout(() => p.classList.remove('hold'), 1100); return; }
    this.said = { kind, at: now, sum: points }; p.textContent = points ? `+${n(points)} ${label}` : label; p.classList.remove('hold', 'on'); void p.offsetWidth; p.classList.add('on');
  }
  #result({ ranking, me, record, best }) {
    const place = ranking.indexOf(me) + 1, S = me.stats, row = (k, v) => [h('dt', {}, k), h('dd', {}, v)];
    this.end.replaceChildren(h('div', { class: 'mend__in' }, h('h2', {}, place === 1 ? '¡Ganas tú!' : `Quedas ${ord(place)}`), h('p', {}, record && me.banked ? `Nuevo récord: ${n(me.banked)} puntos` : `Tu récord: ${n(best)} puntos`),
      h('p', {}, `Próximo reto: bots de nivel ${1 + Math.round(state.match.level * 9)} de 10`), h('ol', { class: 'mlist' }, ranking.map((r, i) => h('li', { class: r.me ? 'me' : '' }, h('i', {}, i + 1), h('span', { style: `color:${r.color}` }, r.name), h('b', {}, n(r.banked))))),
      me.carry > 0 ? h('p', { class: 'mlost' }, `Te has quedado con ${n(me.carry)} puntos sin guardar`) : null,
      h('dl', { class: 'kv' }, ...row('Semáforos en rojo', S.reds), ...row('Adelantamientos', S.passes), ...row('Por los pelos', S.close), ...row('Multas', S.busts), ...row('Mejor multiplicador', `×${String(S.best || 1).replace('.', ',')}`)),
      h('button', { class: 'go', onclick: () => bus.emit(EV.MATCH_START, {}) }, 'OTRO RETO'), h('button', { class: 'cta', onclick: () => this.#leave() }, 'Volver al modo libre')));
    this.end.classList.add('on'); this.end.scrollTop = 0;
  }
  #set(k, el, v) { if (this.last[k] !== v) { this.last[k] = v; el.textContent = v; } }
  update(dt) {
    const M = state.match; this.t -= dt; if (this.t > 0) return; this.t = 1 / 15; if (!this.sure) this.#set('btn', this.btn, M.on ? 'Salir' : 'Reto'); this.btn.style.display = state.phoneOpen || M.phase === 'end' || (!M.on && !state.bike) ? 'none' : ''; if (!M.on) return; const me = M.me;
    if (M.phase === 'count') { const c = Math.ceil(M.count - 0.4), k = c > 0 ? String(c) : '¡Ya!'; if (this.last.count !== k) { this.last.count = k; this.#say(k, c === 3 ? 'Sáltate las normas y ancla la bici para guardar los puntos' : '', 'count'); bus.emit(EV.TICK, { go: c <= 0 }); } }
    const left = Math.ceil(M.t); this.#set('time', this.time, formatTime(left)); this.time.classList.toggle('low', left <= 30); if (M.phase !== 'play') return; if (left <= 10 && left > 0 && this.last.tick !== left) { this.last.tick = left; bus.emit(EV.TICK, { go: false }); }
    this.#set('pos', this.pos, `${ord(M.rank || 1)} de ${M.riders.length}`); this.#set('pts', this.pts, n(me.carry)); this.#set('mult', this.mult, me.mult > 1 ? `×${String(me.mult).replace('.', ',')}` : ''); this.carry.classList.toggle('rich', me.carry >= 500);
    [...this.pips.children].forEach((e, i) => e.classList.toggle('on', i < me.level)); this.#set('near', this.near, M.copDistance !== null && M.copDistance < 90 ? `a ${Math.round(M.copDistance)} m` : ''); this.grab.classList.toggle('on', me.grab > 0.02 && me.freeze <= 0); this.grabBar.style.width = `${Math.min(100, me.grab * 100)}%`; this.flash.style.opacity = M.copDistance !== null ? Math.max(0, 1 - M.copDistance / 30).toFixed(2) : 0;
    const key = M.riders.map((r) => r.banked + r.id + (r.level > 0)).join(); if (key !== this.last.rank) { this.last.rank = key; this.rank.replaceChildren(...[...M.riders].sort((a, b) => b.banked - a.banked).map((r) => h('li', { class: r.me ? 'me' : '' }, h('span', { style: `color:${r.color}` }, r.name), h('b', {}, n(r.banked))))); }
  }
}
