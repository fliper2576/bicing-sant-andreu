// [Dev A] Texturas PBR procedurales dibujadas en canvas: fachadas de Barcelona, panot, asfalto, comercios y rótulos.
import * as THREE from 'three';
import { rng } from '../core/config.js';

export const FACADE_W = 12.8;   // metros que cubre una capa de fachada en horizontal (4 vanos de 3,2 m)
export const GROUND_H = 4.0;    // altura de la planta baja
/** Índices de capa del array de fachadas. */
export const LAYER = Object.freeze({
  eixample: 0, plain: 1, brick70: 2, modernist: 3, modern: 4, office: 5, factory: 6, shed: 7, patio: 8, party: 9, school: 10,
  portal: 11, shops: 12, garage: 13, lowhouse: 14, factoryBase: 15,
});
const LAYERS = 16;

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const ctx = (c) => c.getContext('2d', { willReadFrequently: true });
const rgb = (r, g, b) => `rgb(${r | 0},${g | 0},${b | 0})`;
const grey = (v) => rgb(v, v, v);

/** Ruido aditivo de grano fino y manchas suaves sobre todo el canvas. */
function grain(g, w, h, amount, R) {
  const im = g.getImageData(0, 0, w, h), d = im.data;
  for (let i = 0; i < d.length; i += 4) { const n = (R() - 0.5) * amount; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(im, 0, 0);
}
function stains(g, w, h, n, R, color, max = 0.1, size = 0.2) {
  for (let i = 0; i < n; i++) {
    const x = R() * w, y = R() * h, r = (0.2 + R()) * size * h;
    const q = g.createRadialGradient(x, y, 0, x, y, r);
    q.addColorStop(0, `rgba(${color},${R() * max})`); q.addColorStop(1, `rgba(${color},0)`);
    g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

/** Mapa de normales (RG) desde un canvas de alturas, repetible en ambos ejes. */
function normalsFrom(hc, strength) {
  const w = hc.width, h = hc.height, s = ctx(hc).getImageData(0, 0, w, h).data, out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const l = s[(y * w + ((x + w - 1) % w)) * 4], r = s[(y * w + ((x + 1) % w)) * 4];
    const u = s[(((y + h - 1) % h) * w + x) * 4], d = s[(((y + 1) % h) * w + x) * 4];
    const nx = ((l - r) / 255) * strength, ny = ((d - u) / 255) * strength, k = 1 / Math.sqrt(nx * nx + ny * ny + 1), i = (y * w + x) * 4;
    out[i] = (nx * k * 0.5 + 0.5) * 255; out[i + 1] = (ny * k * 0.5 + 0.5) * 255; out[i + 2] = (k * 0.5 + 0.5) * 255; out[i + 3] = 255;
  }
  return out;
}

// ====================================================================== Fachadas
// Cada capa se pinta en 4 canvas: color, altura, material (R = rugosidad, G = vidrio) y tinte (blanco = el revoco toma el color del edificio).
class Facade {
  constructor(W, H, seed) {
    this.W = W; this.H = H; this.k = W / 1024; this.R = rng(seed);
    [this.c, this.h, this.m, this.t] = [0, 0, 0, 0].map(() => ctx(canvas(W, H)));
    this.all((g) => { g.setTransform(this.k, 0, 0, this.k, 0, 0); });
    this.w = 1024; this.hh = H / this.k;
  }
  all(f) { f(this.c); f(this.h); f(this.m); f(this.t); }
  /** Rectángulo en los 4 canales. rough 0..1, tint 0..1, height 0..255. */
  rect(x, y, w, h, color, { height = 128, rough = 0.9, glass = 0, tint = 0 } = {}) {
    this.c.fillStyle = color; this.c.fillRect(x, y, w, h);
    this.h.fillStyle = grey(height); this.h.fillRect(x, y, w, h);
    this.m.fillStyle = rgb(rough * 255, glass * 255, 0); this.m.fillRect(x, y, w, h);
    this.t.fillStyle = grey(tint * 255); this.t.fillRect(x, y, w, h);
  }
  shade(x, y, w, h, a, dir = 'v') {
    const q = dir === 'v' ? this.c.createLinearGradient(0, y, 0, y + h) : this.c.createLinearGradient(x, 0, x + w, 0);
    q.addColorStop(0, `rgba(0,0,0,${a})`); q.addColorStop(1, 'rgba(0,0,0,0)');
    this.c.fillStyle = q; this.c.fillRect(x, y, w, h);
  }
  plaster(tone = 232, tint = 1, rough = 0.93) {
    this.rect(0, 0, this.w, this.hh, rgb(tone, tone - 3, tone - 9), { height: 150, rough, tint });
    stains(this.c, this.w, this.hh, 46, this.R, '70,55,40', 0.10, 0.3);
    stains(this.c, this.w, this.hh, 26, this.R, '255,250,240', 0.13, 0.25);
    stains(this.h, this.w, this.hh, 60, this.R, '110,110,110', 0.22, 0.08);
  }
  bricks(base, bw, bh, x = 0, y = 0, w = this.w, h = this.hh, tint = 0.25) {
    this.rect(x, y, w, h, rgb(base[0] * 0.72 + 40, base[1] * 0.8 + 40, base[2] * 0.8 + 38), { height: 110, rough: 0.95, tint });
    for (let r = 0, j = y; j < y + h; j += bh, r++) for (let i = x - (r % 2 ? bw / 2 : 0); i < x + w; i += bw) {
      const v = 0.82 + this.R() * 0.34, a = Math.max(i, x) + 0.6, b = Math.min(i + bw, x + w) - 0.8;
      if (b <= a) continue;
      this.c.fillStyle = rgb(base[0] * v, base[1] * v, base[2] * v); this.c.fillRect(a, j + 0.6, b - a, bh - 1.4);
      this.h.fillStyle = grey(150 + this.R() * 30); this.h.fillRect(a, j + 0.6, b - a, bh - 1.4);
    }
  }
  /** Ventana con marco, vidrio, cortina, persiana enrollable o de librillo. */
  window(x, y, w, h, o = {}) {
    const R = this.R, frame = o.frame || '#e9e6df', d = o.depth ?? 60;
    this.rect(x - 1, y - 1, w + 2, h + 2, '#3a332c', { height: d + 20, rough: 0.8 });
    this.rect(x, y, w, h, frame, { height: d + 30, rough: 0.5 });
    const f = o.fw || 5, n = o.leaves || 2, gw = (w - f * (n + 1)) / n;
    for (let i = 0; i < n; i++) {
      const gx = x + f + i * (gw + f), gy = y + f, gh = h - 2 * f;
      const t = 26 + R() * 26;
      this.rect(gx, gy, gw, gh, rgb(t, t * 1.12, t * 1.25), { height: d, rough: 0.07, glass: 1 });
      if (R() < 0.6) { // visillo
        const cw = gw * (0.35 + R() * 0.65), v = 150 + R() * 70;
        this.c.fillStyle = `rgba(${v},${v * 0.97},${v * 0.9},0.62)`; this.c.fillRect(i ? gx + gw - cw : gx, gy, cw, gh);
        for (let q = 0; q < cw; q += 5) { this.c.fillStyle = `rgba(0,0,0,${R() * 0.16})`; this.c.fillRect((i ? gx + gw - cw : gx) + q, gy, 2, gh); }
      }
      const q = this.c.createLinearGradient(gx, gy, gx + gw, gy + gh);
      q.addColorStop(0, 'rgba(190,215,240,0.22)'); q.addColorStop(0.5, 'rgba(160,190,220,0.02)'); q.addColorStop(1, 'rgba(200,220,240,0.10)');
      this.c.fillStyle = q; this.c.fillRect(gx, gy, gw, gh);
    }
    if (o.mid) this.rect(x, y + h * o.mid, w, f, frame, { height: d + 30, rough: 0.5 });
    const drop = o.blind ?? 0;
    if (drop > 0.02) { // persiana enrollable
      const bh = h * drop, c = o.blindColor || [92, 116, 84];
      for (let j = 0; j < bh; j += 4.2) {
        const v = 0.88 + R() * 0.2;
        this.rect(x + 2, y + j, w - 4, 3.3, rgb(c[0] * v, c[1] * v, c[2] * v), { height: d + 55, rough: 0.62 });
        this.rect(x + 2, y + j + 3.3, w - 4, 0.9, rgb(c[0] * 0.45, c[1] * 0.45, c[2] * 0.45), { height: d + 25, rough: 0.8 });
      }
    }
    if (o.shutters) { // porticones de librillo
      const c = o.shutterColor || [58, 88, 66], open = o.shutters === 'open', sw = open ? w * 0.42 : w / 2;
      for (const sx of open ? [x - sw - 2, x + w + 2] : [x, x + w / 2]) {
        this.rect(sx, y, sw, h, rgb(c[0] * 0.8, c[1] * 0.8, c[2] * 0.8), { height: 185, rough: 0.6 });
        for (let j = 4; j < h - 5; j += 4.4) {
          const v = 0.9 + R() * 0.25;
          this.rect(sx + 3.5, y + j, sw - 7, 3, rgb(c[0] * v, c[1] * v, c[2] * v), { height: 200, rough: 0.6 });
          this.rect(sx + 3.5, y + j + 3, sw - 7, 1.4, rgb(c[0] * 0.4, c[1] * 0.4, c[2] * 0.4), { height: 150, rough: 0.8 });
        }
      }
    }
    this.shade(x, y, w, Math.min(16, h * 0.18), 0.5); this.shade(x, y, 7, h, 0.35, 'h');
  }
  lintel(x, y, w, h, tone = 214, height = 200) {
    this.rect(x, y, w, h, rgb(tone, tone - 6, tone - 18), { height, rough: 0.9, tint: 0.35 });
    this.c.fillStyle = 'rgba(0,0,0,0.28)'; this.c.fillRect(x, y + h, w, 2.5);
    this.c.fillStyle = 'rgba(255,255,255,0.22)'; this.c.fillRect(x, y, w, 1.5);
  }
  drips(y, n) {
    for (let i = 0; i < n; i++) {
      const x = this.R() * this.w, l = 20 + this.R() * 110;
      const q = this.c.createLinearGradient(0, y, 0, y + l);
      q.addColorStop(0, `rgba(60,48,38,${0.1 + this.R() * 0.2})`); q.addColorStop(1, 'rgba(60,48,38,0)');
      this.c.fillStyle = q; this.c.fillRect(x, y, 1 + this.R() * 4, l);
    }
  }
}

const BLINDS = [[88, 112, 82], [104, 78, 56], [150, 134, 106], [196, 192, 180], [70, 92, 74]];

function paintUpper(f, kind) {
  const R = f.R, B = 256, FH = f.hh / 2; // vano 3,2 m; planta 3,05 m
  const each = (fn) => { for (let r = 0; r < 2; r++) for (let i = 0; i < 4; i++) fn(i * B, r * FH, i, r); };
  if (kind === 'eixample') {
    f.plaster(236);
    each((x, y) => {
      f.lintel(x + 72, y + 26, 112, 12, 222, 215);
      f.lintel(x + 76, y + 38, 9, 192, 216, 180); f.lintel(x + 171, y + 38, 9, 192, 216, 180);
      const s = R();
      f.window(x + 85, y + 38, 86, 192, { mid: 0.2, frame: R() < 0.5 ? '#efece4' : '#6d5139', shutters: s < 0.25 ? 'closed' : s < 0.5 ? 'open' : null, blind: s >= 0.5 ? R() * 0.8 : 0, blindColor: BLINDS[(R() * 5) | 0] });
    });
    for (let r = 0; r < 2; r++) { f.lintel(0, r * FH + FH - 9, f.w, 7, 224, 205); f.drips(r * FH + FH, 34); }
  } else if (kind === 'plain') {
    f.plaster(230);
    each((x, y) => {
      const door = R() < 0.55;
      f.lintel(x + 70, y + (door ? 230 : 172), 116, 6, 205, 190);
      f.window(x + 78, y + 44, 100, door ? 186 : 126, { frame: ['#f1efe9', '#8a6a4a', '#c9c9c6'][(R() * 3) | 0], blind: R() < 0.75 ? R() : 0, blindColor: BLINDS[(R() * 5) | 0] });
    });
    f.drips(FH, 26); f.drips(4, 26);
  } else if (kind === 'brick70') {
    f.bricks([168, 98, 66], 23, 6.4);
    for (let r = 0; r < 2; r++) { f.rect(0, r * FH + FH - 17, f.w, 15, '#cfc8ba', { height: 200, rough: 0.9, tint: 0.4 }); f.drips(r * FH + FH, 40); }
    each((x, y, i) => {
      if (i % 2) f.window(x + 66, y + 66, 124, 108, { frame: '#d5d5d2', leaves: 2, blind: R() < 0.8 ? R() * 0.95 : 0, blindColor: BLINDS[(R() * 5) | 0] });
      else f.window(x + 40, y + 34, 176, 194, { frame: '#c8c8c4', leaves: 3, blind: R() < 0.6 ? R() * 0.7 : 0, blindColor: BLINDS[(R() * 5) | 0] });
    });
  } else if (kind === 'modernist') {
    f.plaster(238);
    // esgrafiado: trama floral en dos tonos
    for (let y = 0; y < f.hh; y += 40.5) for (let x = 0; x < f.w; x += 42.67) {
      f.c.strokeStyle = 'rgba(150,96,64,0.30)'; f.c.lineWidth = 2;
      f.c.beginPath(); f.c.arc(x + 21, y + 20, 13, 0, 7); f.c.moveTo(x + 21, y); f.c.lineTo(x + 21, y + 40); f.c.moveTo(x, y + 20); f.c.lineTo(x + 42, y + 20); f.c.stroke();
      for (let q = 0; q < 4; q++) { f.c.beginPath(); f.c.ellipse(x + 21 + Math.cos(q * 1.571) * 6, y + 20 + Math.sin(q * 1.571) * 6, 5, 2.6, q * 1.571, 0, 7); f.c.fillStyle = 'rgba(160,104,70,0.28)'; f.c.fill(); }
    }
    each((x, y) => {
      f.lintel(x + 62, y + 18, 132, 20, 226, 225); f.lintel(x + 68, y + 38, 16, 194, 222, 200); f.lintel(x + 172, y + 38, 16, 194, 222, 200);
      f.lintel(x + 108, y + 10, 40, 20, 232, 240);
      f.window(x + 84, y + 38, 88, 192, { mid: 0.22, frame: '#5d4430', shutters: R() < 0.4 ? 'closed' : null, blind: R() * 0.5, blindColor: BLINDS[(R() * 2) | 0] });
    });
    for (let r = 0; r < 2; r++) f.lintel(0, r * FH + FH - 12, f.w, 10, 228, 220);
  } else if (kind === 'modern') {
    f.plaster(226, 1, 0.8);
    for (let x = 0; x < f.w; x += 128) for (let y = 0; y < f.hh; y += FH / 2) { f.c.strokeStyle = 'rgba(40,40,40,0.35)'; f.c.lineWidth = 1.6; f.c.strokeRect(x, y, 128, FH / 2); f.h.strokeStyle = grey(80); f.h.lineWidth = 2; f.h.strokeRect(x, y, 128, FH / 2); }
    each((x, y) => {
      const o = 30 + ((R() * 3) | 0) * 30;
      f.window(x + o, y + 30, 96, 200, { frame: '#3b3d40', leaves: 2, fw: 4, blind: R() < 0.5 ? R() : 0, blindColor: [186, 184, 178] });
      if (R() < 0.5) f.rect(x + o + 100, y + 30, 46, 200, '#8d8a83', { height: 170, rough: 0.6 });
    });
  } else if (kind === 'office') {
    f.rect(0, 0, f.w, f.hh, '#5c6063', { height: 150, rough: 0.45, tint: 0.2 });
    each((x, y) => {
      for (let q = 0; q < 2; q++) f.window(x + 4 + q * 126, y + 58, 122, 176, { frame: '#43474a', leaves: 1, fw: 3, depth: 90, blind: R() < 0.3 ? R() * 0.6 : 0, blindColor: [200, 200, 196] });
      f.rect(x, y, B, 54, '#9ca1a3', { height: 165, rough: 0.35, tint: 0.5 });
      f.c.fillStyle = 'rgba(0,0,0,0.25)'; f.c.fillRect(x, y + 54, B, 3);
    });
  } else if (kind === 'factory' || kind === 'factoryBase') {
    f.bricks([158, 74, 50], 23, 6.4);
    for (let i = 0; i < 4; i++) {
      const x = i * B;
      f.rect(x, 0, 26, f.hh, '#8c4631', { height: 205, rough: 0.95, tint: 0.2 });
      for (let j = 0; j < f.hh; j += 6.4) { f.c.fillStyle = `rgba(${R() < 0.5 ? '30,10,5' : '230,150,110'},${R() * 0.18})`; f.c.fillRect(x, j, 26, 5.2); }
      f.shade(x + 26, 0, 12, f.hh, 0.4, 'h');
      for (let r = 0; r < (kind === 'factory' ? 2 : 1); r++) {
        const y = r * FH, top = kind === 'factory' ? 52 : 110, hh = (kind === 'factory' ? 166 : f.hh - 200);
        f.rect(x + 50, y + top - 16, 180, 16, '#b8674a', { height: 215, rough: 0.92, tint: 0.1 });
        for (let q = 0; q < 180; q += 7) { f.c.fillStyle = 'rgba(40,15,8,0.35)'; f.c.fillRect(x + 50 + q, y + top - 16, 1.3, 16); }
        f.window(x + 56, y + top, 168, hh, { frame: '#2f4a43', leaves: 6, fw: 3 });
        for (let q = 1; q < 6; q++) f.rect(x + 56, y + top + (hh * q) / 6, 168, 3, '#2f4a43', { height: 95, rough: 0.5 });
        f.lintel(x + 48, y + top + hh, 184, 8, 188, 215);
      }
    }
    if (kind === 'factory') for (let r = 0; r < 2; r++) f.rect(0, r * FH + FH - 14, f.w, 9, '#c27352', { height: 220, rough: 0.92, tint: 0.1 });
    else f.rect(0, f.hh - 48, f.w, 48, '#8f8578', { height: 190, rough: 0.95, tint: 0.1 });
    stains(f.c, f.w, f.hh, 40, R, '20,10,8', 0.16, 0.3);
  } else if (kind === 'shed') {
    f.rect(0, 0, f.w, f.hh, '#b9bcba', { height: 128, rough: 0.55, tint: 0.8 });
    for (let x = 0; x < f.w; x += 16) { f.c.fillStyle = 'rgba(0,0,0,0.16)'; f.c.fillRect(x, 0, 6, f.hh); f.c.fillStyle = 'rgba(255,255,255,0.13)'; f.c.fillRect(x + 8, 0, 4, f.hh); f.h.fillStyle = grey(60); f.h.fillRect(x, 0, 6, f.hh); f.h.fillStyle = grey(210); f.h.fillRect(x + 8, 0, 5, f.hh); }
    for (let i = 0; i < 4; i++) f.window(i * B + 24, 24, 208, 62, { frame: '#777', leaves: 4, fw: 3 });
    stains(f.c, f.w, f.hh, 30, R, '110,66,40', 0.16, 0.25);
  } else if (kind === 'patio') {
    f.plaster(214, 1);
    each((x, y, i) => {
      if (i % 2) f.window(x + 88, y + 62, 80, 116, { frame: '#dcdad4', blind: R() < 0.5 ? R() : 0, blindColor: BLINDS[(R() * 5) | 0] });
      else f.window(x + 30, y + 30, 196, 176, { frame: '#bdbcb6', leaves: 5, fw: 4, blind: R() < 0.3 ? 0.4 : 0 });
      if (R() < 0.45) { // aparato de aire acondicionado
        f.rect(x + 184, y + 172, 56, 40, '#d9d8d2', { height: 230, rough: 0.5 });
        f.c.fillStyle = '#5a5a58'; f.c.beginPath(); f.c.arc(x + 206, y + 192, 14, 0, 7); f.c.fill();
      }
    });
    f.drips(0, 40); f.drips(FH, 40);
  } else if (kind === 'party') {
    f.plaster(212, 1, 0.96);
    stains(f.c, f.w, f.hh, 46, R, '110,92,74', 0.09, 0.30); stains(f.c, f.w, f.hh, 22, R, '60,54,48', 0.06, 0.35); f.drips(0, 60);
  } else if (kind === 'school') {
    f.plaster(236);
    each((x, y) => {
      f.window(x + 14, y + 56, 228, 128, { frame: '#e4e2dc', leaves: 4, fw: 5, mid: 0.3, blind: R() < 0.4 ? R() * 0.6 : 0, blindColor: [206, 200, 186] });
      f.rect(x, y + 196, B, 22, '#b4583c', { height: 170, rough: 0.9, tint: 0.2 });
    });
  }
}

function graffiti(f, x, y, w, h) {
  const R = f.R, c = f.c;
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
  c.strokeStyle = ['#1c1c22', '#2a4fb8', '#c2264b', '#e8e8e8', '#2b8a57'][(R() * 5) | 0]; c.lineWidth = 3 + R() * 5; c.lineCap = 'round'; c.lineJoin = 'round';
  c.beginPath();
  let px = x + w * 0.12, py = y + h * (0.45 + R() * 0.2);
  c.moveTo(px, py);
  for (let i = 0; i < 9; i++) { const nx = px + w * 0.085, ny = y + h * (0.3 + R() * 0.42); c.bezierCurveTo(px + w * 0.05, y + h * R(), nx - w * 0.04, y + h * R(), nx, ny); px = nx; py = ny; }
  c.stroke(); c.restore();
}

function shutterMetal(f, x, y, w, h, tone = 150) {
  for (let j = 0; j < h; j += 9) {
    const v = tone * (0.93 + f.R() * 0.12);
    f.rect(x, y + j, w, Math.min(9, h - j), rgb(v, v, v * 0.98), { height: 120 + 60 * Math.abs(((j / 9) % 2) - 0.5), rough: 0.42 });
    f.c.fillStyle = 'rgba(0,0,0,0.30)'; f.c.fillRect(x, y + j + 7, w, 2);
    f.c.fillStyle = 'rgba(255,255,255,0.18)'; f.c.fillRect(x, y + j + 1, w, 1.5);
  }
  f.rect(x + w * 0.44, y + h - 14, w * 0.12, 5, '#3b3b3b', { height: 230, rough: 0.4 });
}

function paintGround(f, kind) {
  const R = f.R, B = 256, H = f.hh; // 4 m de alto
  if (kind === 'factoryBase') { paintUpper(f, kind); return; }
  f.plaster(kind === 'lowhouse' ? 234 : 206, kind === 'lowhouse' ? 1 : 0.55);
  if (kind !== 'lowhouse') { // aplacado de piedra
    for (let y = 0; y < H; y += H / 6) for (let x = -64; x < f.w; x += 128) {
      const o = ((y / (H / 6)) | 0) % 2 ? 64 : 0, v = 184 + R() * 26;
      f.rect(x + o + 1, y + 1, 126, H / 6 - 2, rgb(v, v * 0.96, v * 0.88), { height: 165, rough: 0.72, tint: 0.25 });
    }
  }
  const door = (x) => {
    f.rect(x + 66, 92, 124, H - 92, '#5b4a3a', { height: 190, rough: 0.5 });
    f.window(x + 74, 100, 108, 44, { frame: '#2c2620', leaves: 1 });
    f.rect(x + 74, 150, 108, H - 154, '#54331e', { height: 110, rough: 0.42 });
    for (const q of [80, 131]) {
      f.window(x + q, 158, 45, 170, { frame: '#3c2415', leaves: 1, fw: 5 });
      f.c.strokeStyle = '#17181a'; f.c.lineWidth = 2.4; for (let k = 6; k < 45; k += 8) { f.c.beginPath(); f.c.moveTo(x + q + k, 160); f.c.lineTo(x + q + k, 326); f.c.stroke(); }
      f.rect(x + q + 2, 338, 41, H - 350, '#6a4227', { height: 150, rough: 0.45 });
    }
    f.rect(x + 126, 210, 4, 44, '#c9a95a', { height: 240, rough: 0.25 });
    f.rect(x + 200, 196, 20, 40, '#a9abab', { height: 215, rough: 0.3 }); // portero automático
  };
  for (let i = 0; i < 4; i++) {
    const x = i * B;
    if (kind === 'portal') {
      if (i === 1) door(x); else if (i === 3) f.window(x + 48, 120, 160, 150, { frame: '#d8d5cd', blind: R(), blindColor: BLINDS[(R() * 5) | 0] });
      else { shutterMetal(f, x + 22, 74, 212, H - 82, 140 + R() * 40); if (R() < 0.8) graffiti(f, x + 22, 150, 212, 190); }
    } else if (kind === 'shops') {
      if (i === 2) door(x); else {
        f.rect(x + 14, 66, 228, H - 72, '#2e2f31', { height: 180, rough: 0.4 });
        f.window(x + 20, 72, 146, H - 118, { frame: '#2e2f31', leaves: 1, fw: 3 });
        f.window(x + 172, 72, 64, H - 84, { frame: '#2e2f31', leaves: 1, fw: 4 });
        for (let q = 0; q < 14; q++) { f.c.fillStyle = `hsla(${R() * 360},45%,60%,0.6)`; f.c.fillRect(x + 28 + R() * 120, H - 110 + R() * 44, 6 + R() * 18, 8 + R() * 20); }
        f.rect(x + 14, 30, 228, 34, ['#ece7da', '#30465e', '#7a2f2c', '#2d5a45'][i % 4], { height: 215, rough: 0.5 });
      }
    } else if (kind === 'garage') {
      if (i % 2) f.window(x + 60, 90, 136, 70, { frame: '#777672', leaves: 3, fw: 4 });
      else { shutterMetal(f, x + 10, 60, 236, H - 66, 120 + R() * 60); if (R() < 0.75) graffiti(f, x + 10, 140, 236, 200); }
    } else { // lowhouse: casa baja del casco antiguo con rejas
      f.rect(0 + x, H - 52, B, 52, '#a39a8c', { height: 185, rough: 0.92, tint: 0.2 });
      if (i === 1) door(x); else {
        f.lintel(x + 66, 96, 124, 10, 212, 210); f.window(x + 74, 106, 108, 172, { frame: R() < 0.5 ? '#6d4a2c' : '#ece9e1', mid: 0.25, blind: R() * 0.9, blindColor: BLINDS[(R() * 2) | 0] }); f.lintel(x + 66, 278, 124, 9, 206, 215);
        f.c.strokeStyle = '#1b1c1e'; f.c.lineWidth = 3; for (let k = 6; k < 108; k += 13) { f.c.beginPath(); f.c.moveTo(x + 74 + k, 106); f.c.lineTo(x + 74 + k, 278); f.c.stroke(); }
      }
    }
  }
  // suciedad de zócalo
  const q = f.c.createLinearGradient(0, H - 90, 0, H);
  q.addColorStop(0, 'rgba(40,32,26,0)'); q.addColorStop(1, 'rgba(40,32,26,0.42)');
  f.c.fillStyle = q; f.c.fillRect(0, H - 90, f.w, 90);
}

/** Construye los dos DataArrayTexture de fachada: color+tinte y normal+rugosidad+vidrio. */
export async function buildFacadeArrays(W, anisotropy, onStep) {
  const H = W / 2, n = W * H * 4, color = new Uint8Array(n * LAYERS), surf = new Uint8Array(n * LAYERS);
  const names = Object.keys(LAYER);
  for (let l = 0; l < LAYERS; l++) {
    const f = new Facade(W, H, 101 + l * 17), k = names[l];
    if (l <= 10) paintUpper(f, k); else paintGround(f, k);
    grain(f.c, W, H, 9, f.R);
    const c = f.c.getImageData(0, 0, W, H).data, m = f.m.getImageData(0, 0, W, H).data, t = f.t.getImageData(0, 0, W, H).data;
    const nm = normalsFrom(f.h.canvas, 2.6 * (W / 1024));
    // fila 0 de la textura = parte baja de la fachada
    for (let y = 0; y < H; y++) {
      const src = (H - 1 - y) * W * 4, dst = l * n + y * W * 4;
      for (let x = 0; x < W * 4; x += 4) {
        color[dst + x] = c[src + x]; color[dst + x + 1] = c[src + x + 1]; color[dst + x + 2] = c[src + x + 2]; color[dst + x + 3] = t[src + x];
        surf[dst + x] = nm[src + x]; surf[dst + x + 1] = nm[src + x + 1]; surf[dst + x + 2] = m[src + x]; surf[dst + x + 3] = m[src + x + 1];
      }
    }
    if (onStep) await onStep((l + 1) / LAYERS);
  }
  return [color, surf].map((data, i) => {
    const t = new THREE.DataArrayTexture(data, W, H, LAYERS);
    t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
    t.colorSpace = i ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true; t.anisotropy = anisotropy; t.needsUpdate = true;
    return t;
  });
}

// ====================================================================== Suelos
function toTexture(c, srgb, anisotropy) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = anisotropy;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return t;
}
function set(colorC, heightC, roughBase, roughVar, strength, anisotropy) {
  const w = colorC.width, h = colorC.height;
  const nc = canvas(w, h), rc = canvas(w, h);
  ctx(nc).putImageData(new ImageData(normalsFrom(heightC, strength), w, h), 0, 0);
  const hd = ctx(heightC).getImageData(0, 0, w, h), d = hd.data;
  for (let i = 0; i < d.length; i += 4) { const v = (roughBase + (0.5 - d[i] / 255) * roughVar) * 255; d[i] = 255; d[i + 1] = v; d[i + 2] = 0; }
  ctx(rc).putImageData(hd, 0, 0);
  return { map: toTexture(colorC, true, anisotropy), normalMap: toTexture(nc, false, anisotropy), roughnessMap: toTexture(rc, false, anisotropy) };
}
/** Dibuja repitiendo en los bordes para que la textura sea continua. */
function wrapped(g, S, x, y, r, fn) {
  for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) if (x + dx + r > 0 && x + dx - r < S && y + dy + r > 0 && y + dy - r < S) { g.save(); g.translate(x + dx, y + dy); fn(g); g.restore(); }
}

/** Panot de flor de Barcelona (baldosas de 20 cm). Cubre 1,6 m con 8x8 piezas. */
function panot(aniso) {
  const S = 1024, T = S / 8, R = rng(7), c = canvas(S, S), h = canvas(S, S), g = ctx(c), q = ctx(h);
  g.fillStyle = '#79756c'; g.fillRect(0, 0, S, S); q.fillStyle = grey(70); q.fillRect(0, 0, S, S);
  for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
    const x = i * T, y = j * T, v = 158 + R() * 26, w = R() * 8;
    g.fillStyle = rgb(v, v - 3 - w, v - 10 - w); g.fillRect(x + 1.6, y + 1.6, T - 3.2, T - 3.2);
    q.fillStyle = grey(176); q.fillRect(x + 1.6, y + 1.6, T - 3.2, T - 3.2);
    const cx = x + T / 2, cy = y + T / 2;
    for (const [p, dark, lw] of [[g, 'rgba(62,56,48,0.52)', 4.2], [q, grey(84), 5]]) {
      p.strokeStyle = dark; p.lineWidth = lw;
      p.beginPath(); p.arc(cx, cy, T * 0.40, 0, 7); p.stroke();
      p.beginPath(); p.arc(cx, cy, T * 0.07, 0, 7); p.stroke();
      for (let k = 0; k < 4; k++) { // cuatro pétalos
        const a = (k * Math.PI) / 2;
        p.beginPath(); p.arc(cx + Math.cos(a) * T * 0.20, cy + Math.sin(a) * T * 0.20, T * 0.125, a - 2.25, a + 2.25); p.stroke();
        p.beginPath(); p.moveTo(cx + Math.cos(a + 0.785) * T * 0.10, cy + Math.sin(a + 0.785) * T * 0.10); p.lineTo(cx + Math.cos(a + 0.785) * T * 0.31, cy + Math.sin(a + 0.785) * T * 0.31); p.stroke();
      }
    }
  }
  for (let i = 0; i < 46; i++) wrapped(g, S, R() * S, R() * S, 9, (p) => { p.fillStyle = `rgba(40,38,36,${0.10 + R() * 0.2})`; p.beginPath(); p.ellipse(0, 0, 3 + R() * 5, 3 + R() * 4, R() * 3, 0, 7); p.fill(); }); // chicles
  grain(g, S, S, 16, R);
  return { ...set(c, h, 0.82, 0.3, 2.2, aniso), size: 1.6 };
}

/** Asfalto envejecido con áridos, grietas, parches y manchas. Cubre 6 m. */
function asphalt(aniso) {
  const S = 1024, R = rng(11), c = canvas(S, S), h = canvas(S, S), g = ctx(c), q = ctx(h);
  g.fillStyle = '#57575a'; g.fillRect(0, 0, S, S); q.fillStyle = grey(128); q.fillRect(0, 0, S, S);
  const im = g.getImageData(0, 0, S, S), hm = q.getImageData(0, 0, S, S);
  for (let i = 0; i < S * S; i++) {
    const n = R(), v = n > 0.93 ? 46 : n < 0.1 ? -26 : (R() - 0.5) * 24;
    im.data[i * 4] += v; im.data[i * 4 + 1] += v; im.data[i * 4 + 2] += v * 0.97;
    hm.data[i * 4] = hm.data[i * 4 + 1] = hm.data[i * 4 + 2] = 128 + v * 1.9;
  }
  g.putImageData(im, 0, 0); q.putImageData(hm, 0, 0);
  for (let i = 0; i < 34; i++) { const r = 60 + R() * 150; wrapped(g, S, R() * S, R() * S, r, (p) => { const e = p.createRadialGradient(0, 0, 0, 0, 0, r), k = i % 3 ? '18,18,20' : '150,146,140'; e.addColorStop(0, `rgba(${k},0.13)`); e.addColorStop(1, `rgba(${k},0)`); p.fillStyle = e; p.fillRect(-r, -r, 2 * r, 2 * r); }); }
  for (let i = 0; i < 9; i++) { // grietas selladas
    let x = R() * S, y = R() * S, a = R() * 7;
    for (let k = 0; k < 22; k++) {
      const nx = x + Math.cos(a) * 12, ny = y + Math.sin(a) * 12, w = 1 + R() * 2;
      for (const [p, s] of [[g, 'rgba(22,22,24,0.62)'], [q, grey(60)]]) for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) { p.strokeStyle = s; p.lineWidth = w; p.beginPath(); p.moveTo(x + dx, y + dy); p.lineTo(nx + dx, ny + dy); p.stroke(); }
      x = nx; y = ny; a += (R() - 0.5) * 1.1;
    }
  }
  return { ...set(c, h, 0.86, 0.35, 1.5, aniso), size: 6 };
}

/** Losas de granito de las calles de plataforma única (Carrer Gran). Cubre 3,6 m. */
function pavedStone(aniso) {
  const S = 1024, R = rng(17), c = canvas(S, S), h = canvas(S, S), g = ctx(c), q = ctx(h), rows = 12, rh = S / rows;
  g.fillStyle = '#5e5a55'; g.fillRect(0, 0, S, S); q.fillStyle = grey(70); q.fillRect(0, 0, S, S);
  for (let r = 0; r < rows; r++) for (let i = -1; i < 6; i++) {
    const w = S / 5, x = i * w + (r % 2 ? w / 2 : 0), v = 128 + R() * 34, warm = R() * 10;
    for (const dx of i === -1 ? [0, S] : [0]) {
      g.fillStyle = rgb(v + warm, v, v - 5); g.fillRect(x + dx + 1.4, r * rh + 1.4, w - 2.8, rh - 2.8);
      q.fillStyle = grey(170 + R() * 16); q.fillRect(x + dx + 1.4, r * rh + 1.4, w - 2.8, rh - 2.8);
    }
  }
  grain(g, S, S, 30, R); stains(g, S, S, 14, R, '30,26,22', 0.10, 0.12);
  return { ...set(c, h, 0.7, 0.3, 1.8, aniso), size: 3.6 };
}

function soft(aniso, base, blades, seed, size, rough) {
  const S = 512, R = rng(seed), c = canvas(S, S), h = canvas(S, S), g = ctx(c), q = ctx(h);
  g.fillStyle = rgb(...base); g.fillRect(0, 0, S, S); q.fillStyle = grey(120); q.fillRect(0, 0, S, S);
  for (let i = 0; i < blades; i++) {
    const x = R() * S, y = R() * S, v = 0.65 + R() * 0.65, l = blades > 4000 ? 9 : 2, a = R() * 7;
    wrapped(g, S, x, y, l, (p) => { p.strokeStyle = rgb(base[0] * v, base[1] * v, base[2] * v); p.lineWidth = 1.5; p.beginPath(); p.moveTo(0, 0); p.lineTo(Math.cos(a) * l, Math.sin(a) * l); p.stroke(); });
    wrapped(q, S, x, y, l, (p) => { p.strokeStyle = grey(70 + v * 90); p.lineWidth = 1.5; p.beginPath(); p.moveTo(0, 0); p.lineTo(Math.cos(a) * l, Math.sin(a) * l); p.stroke(); });
  }
  grain(g, S, S, 22, R);
  return { ...set(c, h, rough, 0.1, 1.6, aniso), size };
}

/** Rasilla catalana para terrados. */
function roofTile(aniso) {
  const S = 512, R = rng(23), c = canvas(S, S), h = canvas(S, S), g = ctx(c), q = ctx(h);
  g.fillStyle = '#8d7464'; g.fillRect(0, 0, S, S); q.fillStyle = grey(80); q.fillRect(0, 0, S, S);
  for (let j = 0; j < 16; j++) for (let i = 0; i < 8; i++) { const v = 0.8 + R() * 0.35; g.fillStyle = rgb(172 * v, 108 * v, 82 * v); g.fillRect(i * 64 + 1, j * 32 + 1, 62, 30); q.fillStyle = grey(165); q.fillRect(i * 64 + 1, j * 32 + 1, 62, 30); }
  grain(g, S, S, 20, R); stains(g, S, S, 24, R, '40,36,34', 0.2, 0.25);
  return { ...set(c, h, 0.92, 0.1, 1.4, aniso), size: 2.2 };
}

export function buildGroundTextures(aniso) {
  return {
    panot: panot(aniso), road: asphalt(aniso), paved: pavedStone(aniso), roof: roofTile(aniso),
    grass: soft(aniso, [86, 112, 52], 9000, 31, 2.4, 0.97), sand: soft(aniso, [190, 162, 118], 3000, 37, 3, 0.98), pitch: soft(aniso, [168, 92, 62], 2600, 41, 3, 0.95),
  };
}

// ====================================================================== Calcomanías de calzada (atlas 2x2)
export const DECAL = Object.freeze({ zebra: [0, 0.5, 0.5, 1], manhole: [0.5, 0.5, 1, 1], bike: [0, 0, 0.5, 0.5], patch: [0.5, 0, 1, 0.5] });
export function buildDecalAtlas(aniso) {
  const S = 1024, H = S / 2, c = canvas(S, S), g = ctx(c), R = rng(53);
  g.clearRect(0, 0, S, S);
  // paso de peatones gastado: 2 franjas de 50 cm por repetición
  for (let k = 0; k < 2; k++) {
    g.fillStyle = 'rgba(232,230,222,0.93)'; g.fillRect(k * 256 + 64, 0, 128, H);
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${R() * 0.65})`; g.fillRect(k * 256 + 60 + R() * 134, R() * H, 1 + R() * 8, 1 + R() * 13); }
    g.globalCompositeOperation = 'source-over';
  }
  // tapa de alcantarilla de Barcelona
  g.save(); g.translate(H + H / 2, H / 2);
  g.fillStyle = '#4b4a48'; g.beginPath(); g.arc(0, 0, 240, 0, 7); g.fill();
  g.strokeStyle = '#2a2a2a'; g.lineWidth = 12; g.beginPath(); g.arc(0, 0, 212, 0, 7); g.stroke();
  g.save(); g.beginPath(); g.arc(0, 0, 150, 0, 7); g.clip(); g.fillStyle = '#676562';
  for (let x = -160; x < 160; x += 26) for (let y = -160; y < 160; y += 26) g.fillRect(x + (((y + 160) / 26) % 2 ? 6 : 0), y, 15, 15);
  g.restore();
  g.fillStyle = '#8b8883'; g.font = '700 34px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
  [...'AJUNTAMENT DE BARCELONA · CLAVEGUERAM · '].forEach((ch, i, all) => { g.save(); g.rotate((i / all.length) * Math.PI * 2); g.fillText(ch, 0, -182); g.restore(); });
  g.restore();
  // pictograma de bicicleta
  g.save(); g.translate(H / 2, H + H / 2); g.strokeStyle = 'rgba(240,240,236,0.95)'; g.lineWidth = 22; g.lineCap = g.lineJoin = 'round';
  for (const x of [-125, 125]) { g.beginPath(); g.arc(x, 60, 82, 0, 7); g.stroke(); }
  g.beginPath(); g.moveTo(-125, 60); g.lineTo(-60, -70); g.lineTo(80, -70); g.lineTo(0, 60); g.lineTo(-125, 60); g.moveTo(0, 60); g.lineTo(-72, -104); g.moveTo(-108, -108); g.lineTo(-40, -108); g.moveTo(125, 60); g.lineTo(66, -122); g.lineTo(118, -140); g.stroke();
  g.restore();
  // parche de asfalto nuevo
  g.fillStyle = 'rgba(46,46,48,0.82)'; g.fillRect(H + 14, H + 14, H - 28, H - 28);
  for (let i = 0; i < 5000; i++) { const v = 40 + R() * 60; g.fillStyle = `rgba(${v},${v},${v},0.5)`; g.fillRect(H + 14 + R() * (H - 30), H + 14 + R() * (H - 30), 2, 2); }
  g.strokeStyle = 'rgba(18,18,20,0.9)'; g.lineWidth = 7; g.strokeRect(H + 14, H + 14, H - 28, H - 28);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
  return t;
}

// ====================================================================== Comercios, rótulos y placas
export const SHOP_VARIANTS = 8;
/** Atlas 4x2 de escaparates abiertos (5,2 x 3,2 m) agrupados por tipo de comercio. */
export function buildShopfronts(aniso) {
  const cw = 512, chh = 320, c = canvas(cw * 4, chh * 2), e = canvas(cw * 4, chh * 2), g = ctx(c), m = ctx(e), R = rng(71);
  m.fillStyle = '#000'; m.fillRect(0, 0, e.width, e.height);
  const frames = ['#4a2b1d', '#24472f', '#1d5c3f', '#1f2024', '#e6e2da', '#26364f', '#33373b', '#6b2320'];
  for (let i = 0; i < 8; i++) {
    const x = (i % 4) * cw, y = ((i / 4) | 0) * chh;
    g.save(); m.save(); g.translate(x, y); m.translate(x, y);
    g.fillStyle = frames[i]; g.fillRect(0, 0, cw, chh);
    const pane = (px, py, w, h) => {
      const q = g.createLinearGradient(0, py, 0, py + h);
      q.addColorStop(0, '#8b7a60'); q.addColorStop(0.55, '#54483a'); q.addColorStop(1, '#241f1b');
      g.fillStyle = q; g.fillRect(px, py, w, h);
      m.fillStyle = '#ffd9a0'; m.globalAlpha = 0.75; m.fillRect(px, py, w, h); m.globalAlpha = 1;
      for (let k = 0; k < 4; k++) { g.fillStyle = 'rgba(255,236,200,0.85)'; g.beginPath(); g.ellipse(px + w * (0.15 + 0.23 * k), py + 14, 12, 4, 0, 0, 7); g.fill(); }
      if (i === 0 || i === 7) { // bar
        for (let k = 0; k < 3; k++) { g.fillStyle = '#2b1c12'; g.fillRect(px + 20 + k * w * 0.3, py + h * 0.62, w * 0.2, 6); g.fillRect(px + 20 + k * w * 0.3 + w * 0.09, py + h * 0.62, 5, h * 0.36); }
        for (let k = 0; k < 22; k++) { g.fillStyle = `hsl(${20 + R() * 100},45%,${30 + R() * 30}%)`; g.fillRect(px + 8 + k * (w / 23), py + h * 0.26, 6, 20 + R() * 12); }
      } else if (i === 1) { // fruteria
        for (let r = 0; r < 4; r++) for (let k = 0; k < w / 13; k++) { g.fillStyle = `hsl(${[14, 48, 95, 350][((k / 4) | 0) % 4] + R() * 14},75%,${42 + R() * 16}%)`; g.beginPath(); g.arc(px + 8 + k * 13, py + h * 0.55 + r * 22, 7, 0, 7); g.fill(); }
      } else if (i === 2) { g.fillStyle = '#d9ece1'; for (let r = 0; r < 5; r++) for (let k = 0; k < w / 16; k++) { g.fillStyle = `hsl(${R() * 360},25%,${70 + R() * 25}%)`; g.fillRect(px + 5 + k * 16, py + 34 + r * (h / 5.6), 11, 22); }
      } else if (i === 3) { for (let k = 0; k < 4; k++) { const mx = px + w * (0.14 + k * 0.24); g.fillStyle = `hsl(${R() * 360},35%,48%)`; g.fillRect(mx - 15, py + h * 0.42, 30, h * 0.3); g.fillStyle = '#d9c7b0'; g.beginPath(); g.arc(mx, py + h * 0.34, 9, 0, 7); g.fill(); g.fillStyle = '#26262a'; g.fillRect(mx - 11, py + h * 0.72, 22, h * 0.24); }
      } else if (i === 5) { for (let k = 0; k < 8; k++) { g.fillStyle = k % 3 ? '#f2f0ea' : '#7fb3d8'; g.fillRect(px + 14 + (k % 4) * (w / 4.3), py + 40 + ((k / 4) | 0) * 74, w / 5.4, 58); }
      } else { for (let r = 0; r < 4; r++) { g.fillStyle = '#3b332b'; g.fillRect(px + 6, py + 60 + r * (h / 4.8), w - 12, 4); for (let k = 0; k < w / 24; k++) { const bh = 14 + R() * 26; g.fillStyle = `hsl(${R() * 360},35%,${40 + R() * 30}%)`; g.fillRect(px + 9 + k * 24, py + 60 + r * (h / 4.8) - bh, 17, bh); } } }
      const s = g.createLinearGradient(px, py, px + w, py + h);
      s.addColorStop(0, 'rgba(205,225,245,0.34)'); s.addColorStop(0.35, 'rgba(205,225,245,0.04)'); s.addColorStop(0.6, 'rgba(205,225,245,0.16)'); s.addColorStop(1, 'rgba(205,225,245,0.02)');
      g.fillStyle = s; g.fillRect(px, py, w, h);
    };
    const dx = i % 2 ? 16 : cw - 126;
    pane(i % 2 ? 140 : 14, 14, cw - 156, chh - 62); pane(dx, 14, 110, chh - 26);
    g.fillStyle = 'rgba(210,210,206,0.95)'; g.fillRect(dx + (i % 2 ? 94 : 10), chh * 0.42, 5, 70);
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, chh - 14, cw, 14);
    g.restore(); m.restore();
  }
  const map = new THREE.CanvasTexture(c), emissive = new THREE.CanvasTexture(e);
  map.colorSpace = emissive.colorSpace = THREE.SRGBColorSpace; map.anisotropy = aniso;
  return { map, emissive };
}

const SIGN_BG = [['#7a1f1c', '#fff3df'], ['#1e5b35', '#ffffff'], ['#0d7d4d', '#ffffff'], ['#17181b', '#f4efe6'], ['#efe8dc', '#2b2623'], ['#1d3f7a', '#ffffff'], ['#d8a21c', '#1c1a16'], ['#2c3b46', '#ffd98a']];
/** Rótulos de comercio con nombres reales. Devuelve textura y rectángulos UV por comercio. */
export function buildSigns(shops, size, aniso) {
  const cols = Math.max(4, Math.round(Math.sqrt(shops.length / 7))), rows = Math.max(1, Math.ceil(shops.length / cols)), w = size / cols, h = Math.min(w / 7, size / rows);
  const c = canvas(size, size), g = ctx(c), R = rng(91), uv = [];
  g.textAlign = 'center'; g.textBaseline = 'middle';
  shops.forEach((s, i) => {
    const x = (i % cols) * w, y = ((i / cols) | 0) * h;
    const [bg, fg] = s.cat === 2 ? SIGN_BG[2] : SIGN_BG[(R() * SIGN_BG.length) | 0];
    g.fillStyle = bg; g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = Math.max(1, h * 0.03); g.strokeRect(x + h * 0.06, y + h * 0.06, w - h * 0.12, h * 0.88);
    let fs = h * 0.56;
    const font = ['700 %px Georgia', '800 %px Arial', '700 %px "Trebuchet MS"', 'italic 700 %px Georgia'][(R() * 4) | 0], text = R() < 0.45 ? s.name.toUpperCase() : s.name;
    g.font = font.replace('%', fs); const tw = g.measureText(text).width;
    if (tw > w * 0.9) { fs *= (w * 0.9) / tw; g.font = font.replace('%', fs); }
    g.fillStyle = fg; g.fillText(text, x + w / 2, y + h * 0.53);
    uv.push([x / size, 1 - (y + h) / size, (x + w) / size, 1 - y / size]);
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
  return { texture: t, uv };
}

/** Placas de mármol con el nombre de la calle, como las de las esquinas de Barcelona. */
export function buildPlaques(names, aniso) {
  const cols = 8, rows = Math.ceil(names.length / cols), w = 256, h = 128, c = canvas(cols * w, Math.max(h, rows * h)), g = ctx(c), R = rng(97), uv = new Map();
  g.textAlign = 'center'; g.textBaseline = 'middle';
  names.forEach((n, i) => {
    const x = (i % cols) * w, y = ((i / cols) | 0) * h;
    g.fillStyle = '#e9e6de'; g.fillRect(x, y, w, h);
    for (let k = 0; k < 7; k++) { g.strokeStyle = `rgba(120,118,112,${R() * 0.25})`; g.beginPath(); g.moveTo(x + R() * w, y); g.bezierCurveTo(x + R() * w, y + 40, x + R() * w, y + 80, x + R() * w, y + h); g.stroke(); }
    g.strokeStyle = '#77736a'; g.lineWidth = 3; g.strokeRect(x + 5, y + 5, w - 10, h - 10);
    const m = n.match(/^(Carrer|Passeig|Rambla|Plaça|Avinguda|Passatge|Placeta|Riera|Via|Travessera|Torrent|Jardins)\s+(.*)$/), a = m ? m[1] : '', b = (m ? m[2] : n).toUpperCase();
    g.fillStyle = '#2b2a28';
    if (a) { g.font = '600 24px Georgia'; g.fillText(a.toUpperCase(), x + w / 2, y + 34); }
    let fs = 34; g.font = `700 ${fs}px Georgia`; const tw = g.measureText(b).width;
    if (tw > w - 26) { fs *= (w - 26) / tw; g.font = `700 ${fs}px Georgia`; }
    g.fillText(b, x + w / 2, y + (a ? 80 : 64));
    uv.set(n, [x / c.width, 1 - (y + h) / c.height, (x + w) / c.width, 1 - y / c.height]);
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
  return { texture: t, uv };
}

/** Hojas de plátano de sombra / palmera con canal alfa. */
export function buildLeafTexture() {
  const S = 512, c = canvas(S, S), g = ctx(c), R = rng(61);
  for (let i = 0; i < 230; i++) {
    const a = R() * 7, r = Math.sqrt(R()) * S * 0.43, x = S / 2 + Math.cos(a) * r, y = S / 2 + Math.sin(a) * r, s = 13 + R() * 17, v = 0.6 + R() * 0.6;
    g.save(); g.translate(x, y); g.rotate(R() * 7); g.fillStyle = rgb(88 * v, 116 * v, 48 * v);
    g.beginPath(); // hoja palmeada de 5 lóbulos
    for (let k = 0; k <= 10; k++) { const t = (k / 10) * Math.PI * 2, q = k % 2 ? 0.52 : 1; const px = Math.cos(t) * s * q, py = Math.sin(t) * s * q; if (k) g.lineTo(px, py); else g.moveTo(px, py); }
    g.fill(); g.strokeStyle = `rgba(190,205,130,0.35)`; g.lineWidth = 1; g.beginPath(); g.moveTo(-s * 0.8, 0); g.lineTo(s * 0.8, 0); g.stroke(); g.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

/** Barandilla de forja con alfa: 1 repetición = 1 m. */
export function buildRailingTexture() {
  const c = canvas(256, 256), g = ctx(c);
  g.strokeStyle = g.fillStyle = '#1d1e20'; g.lineWidth = 9;
  for (let i = 0; i < 8; i++) { g.fillRect(i * 32 + 11, 0, 9, 256); g.lineWidth = 6; g.beginPath(); g.arc(i * 32 + 32, 66, 12, 0, 7); g.stroke(); }
  g.fillRect(0, 0, 256, 15); g.fillRect(0, 96, 256, 9); g.fillRect(0, 236, 256, 14);
  const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export function buildGlowTexture() {
  const c = canvas(128, 128), g = ctx(c), q = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  q.addColorStop(0, 'rgba(255,255,255,1)'); q.addColorStop(0.25, 'rgba(255,255,255,0.45)'); q.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = q; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/** Chapas esmaltadas con el número de portal. Devuelve la textura y el recuadro UV de cada número. */
export function buildHouseNumbers(list, aniso) {
  const cols = 32, w = 64, h = 44, rows = Math.ceil(list.length / cols), c = canvas(cols * w, 2 ** Math.ceil(Math.log2(rows * h))), g = ctx(c), uv = new Map();
  g.textAlign = 'center'; g.textBaseline = 'middle';
  list.forEach((n, i) => {
    const x = (i % cols) * w, y = ((i / cols) | 0) * h, s = String(n);
    g.fillStyle = '#f3f1e8'; g.fillRect(x, y, w, h); g.strokeStyle = '#1f3f7a'; g.lineWidth = 3; g.strokeRect(x + 4, y + 4, w - 8, h - 8);
    g.fillStyle = '#1c3568'; g.font = `700 ${s.length > 3 ? 21 : 27}px Arial`; g.fillText(s, x + w / 2, y + h / 2 + 1);
    uv.set(n, [x / c.width, 1 - (y + h) / c.height, (x + w) / c.width, 1 - y / c.height]);
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
  return { texture: t, uv };
}

/** Rótulo BUS TAXI pintado en los carriles reservados. */
export function buildBusDecal(aniso) {
  const c = canvas(256, 512), g = ctx(c), R = rng(71);
  g.fillStyle = 'rgba(236,234,226,0.95)'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const [t, y] of [['TAXI', 140], ['BUS', 380]]) { g.save(); g.translate(128, y); g.scale(1, 2.6); g.font = '800 78px Arial'; g.fillText(t, 0, 0); g.restore(); }
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(0,0,0,${R() * 0.6})`; g.fillRect(R() * 256, R() * 512, 1 + R() * 6, 1 + R() * 9); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t;
}
