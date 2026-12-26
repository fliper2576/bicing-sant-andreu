// [Dev B] Audio procedural con Web Audio API: sin archivos. Se crea tras el primer gesto del usuario.
import { bus, state, EV } from '../core/eventBus.js';
import { clamp } from '../core/config.js';

export class SoundEngine {
  constructor() {
    this.volume = 0.8; this.ctx = null; this.click = 0; this.bird = 2; this.dist = 6;
    bus.on(EV.NFC, () => this.nfc()); bus.on(EV.BIKE_UNLOCKED, () => this.clack(1)); bus.on(EV.BIKE_DOCKED, () => { this.clack(0.8); setTimeout(() => this.nfc(true), 260); });
    bus.on(EV.BELL, () => this.bell()); bus.on(EV.HORN, (d) => this.horn(d)); bus.on(EV.STEP, ({ run }) => this.step(run)); bus.on(EV.INFRACTION, ({ stream, points, mult }) => { if (points) stream ? this.tone([520], 0.03, 'sine', 0.025) : this.tone([440 + mult * 90, 660 + mult * 135], 0.07, 'triangle', 0.10); });
    bus.on(EV.POINTS_BANKED, ({ rider, points }) => { if (rider.me && points) this.tone([784, 988, 1175, 1568], 0.09, 'triangle', 0.13); }); bus.on(EV.BUSTED, ({ rider }) => { if (rider.me) this.tone([330, 262, 196, 147], 0.17, 'sawtooth', 0.09); }); bus.on(EV.TICK, ({ go }) => this.tone(go ? [1320] : [660], go ? 0.35 : 0.09, 'square', 0.05)); bus.on(EV.MATCH_ENDED, () => this.tone([523, 659, 784, 1047], 0.14, 'triangle', 0.13));
    bus.on(EV.VEHICLE_PASSED, (d) => this.whoosh(d)); bus.on(EV.BUMP, ({ strength }) => this.thud(strength)); bus.on(EV.RIDE_REJECTED, () => this.tone([220, 175], 0.12, 'square', 0.05));
    bus.on(EV.PHONE_TOGGLED, ({ open }) => this.tone(open ? [660, 990] : [880, 590], 0.05, 'sine', 0.05));
  }
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    const c = this.ctx = new C(); this.master = c.createGain(); this.master.gain.value = this.volume; const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 5; this.master.connect(comp).connect(c.destination);
    const n = c.sampleRate * 3, white = c.createBuffer(1, n, c.sampleRate), brown = c.createBuffer(1, n, c.sampleRate), w = white.getChannelData(0), b = brown.getChannelData(0); let l = 0; for (let i = 0; i < n; i++) { w[i] = Math.random() * 2 - 1; l = (l + 0.02 * w[i]) / 1.02; b[i] = l * 3.4; }
    this.white = white; const loop = (buf, type, f, q) => { const s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(); s.buffer = buf; s.loop = true; fl.type = type; fl.frequency.value = f; fl.Q.value = q; g.gain.value = 0; s.connect(fl).connect(g).connect(this.master); s.start(0, Math.random() * 2); return { fl, g }; };
    this.roll = loop(white, 'bandpass', 500, 0.6); this.wind = loop(brown, 'highpass', 220, 0.3); this.skid = loop(white, 'bandpass', 1500, 2.5); this.city = loop(brown, 'lowpass', 420, 0.3); this.murmur = loop(white, 'bandpass', 480, 1.1);
    this.siren = (() => { const o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain(); o.type = 'sawtooth'; o.frequency.value = 600; f.type = 'lowpass'; f.frequency.value = 1500; g.gain.value = 0; o.connect(f).connect(g).connect(this.master); o.start(); return { o, g }; })();
    this.motor = [1, 2.01, 3.02].map((k, i) => { const o = c.createOscillator(), g = c.createGain(); o.type = i ? 'sine' : 'triangle'; o.frequency.value = 120 * k; g.gain.value = 0; o.connect(g).connect(this.master); o.start(); return { o, g, k, a: [0.030, 0.016, 0.008][i] }; });
  }
  setVolume(v) { this.volume = v; if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  setPaused(p) { if (this.ctx) p ? this.ctx.suspend() : this.ctx.resume(); }

  #env(g, a, peak, d) { const t = this.ctx.currentTime; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
  #osc(f, type, peak, a, d, delay = 0, end = null) { const c = this.ctx, t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (end) o.frequency.exponentialRampToValueAtTime(end, t + a + d); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); o.connect(g).connect(this.master); o.start(t); o.stop(t + a + d + 0.05); }
  #burst(f, q, peak, d, type = 'bandpass') { const c = this.ctx, s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.white; fl.type = type; fl.frequency.value = f; fl.Q.value = q; s.connect(fl).connect(g).connect(this.master); this.#env(g, 0.002, peak, d); s.start(0, Math.random() * 2, d + 0.1); }
  tone(fs, d, type, v) { if (this.ctx) fs.forEach((f, i) => this.#osc(f, type, v, 0.006, d, i * d)); }

  nfc(end = false) { if (!this.ctx) return; (end ? [1568, 1175] : [1175, 1568, 2093]).forEach((f, i) => this.#osc(f, 'sine', 0.13, 0.005, 0.10, i * 0.085)); }
  clack(k = 1) { if (!this.ctx) return; this.#burst(2600, 3, 0.55 * k, 0.05); this.#osc(190, 'triangle', 0.4 * k, 0.002, 0.13, 0.01, 70); this.#osc(1240, 'square', 0.05 * k, 0.001, 0.05); setTimeout(() => { this.#burst(3600, 5, 0.32 * k, 0.04); this.#osc(820, 'triangle', 0.10 * k, 0.001, 0.09); }, 95); }
  bell() { if (!this.ctx) return; for (const [t, k] of [[0, 1], [0.15, 0.8]]) for (const [f, a, d] of [[2093, 0.15, 1.3], [3322, 0.09, 0.9], [5240, 0.05, 0.5], [6790, 0.025, 0.3]]) this.#osc(f * (1 + Math.random() * 0.002), 'sine', a * k, 0.002, d, t); }
  horn({ x, z, kind }) { if (!this.ctx) return; const d = Math.hypot(x - state.player.x, z - state.player.z), v = clamp(0.20 * (1 - d / 90), 0, 0.2); if (v <= 0) return; for (const f of kind === 'bus' ? [185, 233, 311] : [392, 494]) this.#osc(f, 'sawtooth', v * 0.5, 0.012, kind === 'bus' ? 0.65 : 0.34); }
  step(run) { if (!this.ctx) return; this.#burst(run ? 420 : 300, 0.9, run ? 0.13 : 0.07, 0.055, 'lowpass'); this.#burst(2400, 1.2, 0.012, 0.03); }
  /** Aire desplazado al rebasar un coche o cruzarse con él, en el oído de ese lado. */
  whoosh({ gap, side, rel, kind }) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime, k = clamp(1.3 - gap * 0.45, 0.25, 1) * (kind === 'bus' ? 1.3 : 1), d = clamp(2.6 / Math.max(rel, 2), 0.22, 0.8), s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(), pan = c.createStereoPanner?.();
    s.buffer = this.white; fl.type = 'bandpass'; fl.Q.value = 0.7; fl.frequency.setValueAtTime(500 + rel * 90, t); fl.frequency.exponentialRampToValueAtTime(240, t + d); s.connect(fl).connect(g); if (pan) { pan.pan.value = side * 0.7; g.connect(pan).connect(this.master); } else g.connect(this.master);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.32 * k, t + d * 0.25); g.gain.exponentialRampToValueAtTime(0.0001, t + d); s.start(0, Math.random() * 2, d + 0.1);
  }
  thud(k) { if (!this.ctx) return; this.#osc(110, 'sine', 0.35 * k, 0.002, 0.14, 0, 48); this.#burst(900, 0.8, 0.16 * k, 0.07); }
  #chirp() { const base = 2700 + Math.random() * 1900, n = 2 + ((Math.random() * 4) | 0); for (let i = 0; i < n; i++) this.#osc(base * (1 + Math.random() * 0.12), 'sine', 0.010 + Math.random() * 0.010, 0.012, 0.055, i * 0.11, base * (0.8 + Math.random() * 0.5)); }

  update(dt, a) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime, set = (p, v) => p.setTargetAtTime(v, t, 0.06), v = a.riding ? a.speed : 0, k = clamp(v / 7, 0, 1.2), rough = a.surface === 0 ? 1 : a.surface === 3 || a.surface === 4 ? 0.7 : 1.5;
    set(this.roll.g.gain, k * 0.075 * rough); set(this.roll.fl.frequency, 260 + v * 95 * rough); const w = clamp(a.rush || 0, 0, 1.6); set(this.wind.g.gain, k * k * 0.10 + w * w * 0.26); set(this.wind.fl.frequency, 220 + w * 520 + Math.sin(t * 1.9) * 90 * w); set(this.skid.g.gain, a.skid * 0.13); set(this.skid.fl.frequency, 1100 + v * 120);
    const night = state.night, st = state.started ? 1 : 0.35; set(this.city.g.gain, (0.15 - night * 0.05) * st); set(this.murmur.g.gain, (0.006 + 0.004 * Math.sin(t * 0.7) + 0.003 * Math.sin(t * 2.3)) * st * (1 - night * 0.5));
    for (const m of this.motor) { set(m.g.gain, a.riding && a.electric ? a.assist * m.a * clamp(v / 2, 0.2, 1) : 0); set(m.o.frequency, (70 + v * 42) * m.k); }
    if (a.riding && a.freewheel && v > 0.8) { this.click -= dt; let guard = 0; while (this.click <= 0 && guard++ < 4) { this.click += 1 / (v * 5.2); this.#burst(4300 + Math.random() * 500, 7, 0.055, 0.010); } }
    const sr = state.match?.siren || 0; set(this.siren.g.gain, sr * sr * 0.085); set(this.siren.o.frequency, 640 + 330 * Math.sin(t * 3.1));
    this.bird -= dt; if (this.bird <= 0 && night < 0.6) { this.bird = 1.8 + Math.random() * 6; this.#chirp(); } this.dist -= dt; if (this.dist <= 0) { this.dist = 14 + Math.random() * 26; this.#osc(Math.random() < 0.5 ? 392 : 440, 'sawtooth', 0.006, 0.02, 0.3); }
  }
}
