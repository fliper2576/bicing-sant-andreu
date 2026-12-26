// Constantes compartidas y geodesia. Sin dependencias: lo importan ambos desarrolladores.
// Mundo Three.js: +X = este, +Y = arriba, -Z = norte, 1 unidad = 1 metro.

export const VERSION = '1.0.0';
export const ORIGIN = Object.freeze({ lat: 41.4357, lon: 2.1899, name: "Plaça d'Orfila" });

// ---------------------------------------------------------------- WGS84 -> ENU
const A = 6378137.0;
const F = 1 / 298.257223563;
const E2 = F * (2 - F);
const RAD = Math.PI / 180;

export function geodeticToEcef(lat, lon, h = 0) {
  const p = lat * RAD, l = lon * RAD;
  const n = A / Math.sqrt(1 - E2 * Math.sin(p) ** 2);
  return [
    (n + h) * Math.cos(p) * Math.cos(l),
    (n + h) * Math.cos(p) * Math.sin(l),
    (n * (1 - E2) + h) * Math.sin(p),
  ];
}

const O = geodeticToEcef(ORIGIN.lat, ORIGIN.lon);
const sp = Math.sin(ORIGIN.lat * RAD), cp = Math.cos(ORIGIN.lat * RAD);
const sl = Math.sin(ORIGIN.lon * RAD), cl = Math.cos(ORIGIN.lon * RAD);

/** (lat, lon, h) -> metros locales { x: este, y: altura, z: -norte }. */
export function wgs84ToWorld(lat, lon, h = 0) {
  const [ex, ey, ez] = geodeticToEcef(lat, lon, h);
  const dx = ex - O[0], dy = ey - O[1], dz = ez - O[2];
  return {
    x: -sl * dx + cl * dy,
    y: cp * cl * dx + cp * sl * dy + sp * dz,
    z: -(-sp * cl * dx - sp * sl * dy + cp * dz),
  };
}

/** Inversa sobre el plano jugable: (x, z) -> { lat, lon }. Converge a < 1 mm en 4 pasos. */
export function worldToWgs84(x, z) {
  let lat = ORIGIN.lat, lon = ORIGIN.lon;
  for (let i = 0; i < 4; i++) {
    const w = wgs84ToWorld(lat, lon);
    lat += (-z + w.z) / 111060;
    lon += (x - w.x) / 83470;
  }
  return { lat, lon };
}

/** Matriz ECEF -> mundo (orden por columnas, lista para THREE.Matrix4.fromArray). */
export function ecefToWorldElements() {
  const e = [-sl, cl, 0], n = [-sp * cl, -sp * sl, cp], u = [cp * cl, cp * sl, sp];
  const t = (r) => -(r[0] * O[0] + r[1] * O[1] + r[2] * O[2]);
  return [
    e[0], u[0], -n[0], 0,
    e[1], u[1], -n[1], 0,
    e[2], u[2], -n[2], 0,
    t(e), t(u), -t(n), 1,
  ];
}

// ---------------------------------------------------------------- Servicios externos
export const OSM_BBOX = [41.4266, 2.1818, 41.4480, 2.2000]; // sur, oeste, norte, este
export const BICING_AREA = { latMin: 41.4285, latMax: 41.4425, lonMin: 2.1820, lonMax: 2.1995 };
export const API = Object.freeze({
  city: './data/sant-andreu.json',
  overpass: 'https://overpass-api.de/api/interpreter',
  citybikes: 'https://api.citybik.es/v2/networks/bicing',
  commons: 'https://commons.wikimedia.org/w/api.php',
  streetView: 'https://maps.googleapis.com/maps/api/streetview',
  tiles3d: 'https://tile.googleapis.com/v1/3dtiles/root.json',
  dracoDecoder: 'https://unpkg.com/three@0.170.0/examples/jsm/libs/draco/gltf/',
});

// ---------------------------------------------------------------- Rendimiento
export const QUALITY = Object.freeze({
  ultra: {
    label: 'Ultra GTA VI', pixelRatio: 1.75, shadowMap: 4096, shadowRange: 95, msaa: 4, bloom: true,
    facadeRes: 1024, signRes: 4096, anisotropy: 12, buildingRange: 1500, detailRange: 190, propRange: 260,
    treeCards: 90, cars: 78, pedestrians: 38, pointLights: 6, minScale: 0.7,
  },
  fluid: {
    label: '60 FPS Fluido', pixelRatio: 1, shadowMap: 2048, shadowRange: 60, msaa: 0, bloom: true,
    facadeRes: 512, signRes: 2048, anisotropy: 4, buildingRange: 700, detailRange: 90, propRange: 140,
    treeCards: 44, cars: 46, pedestrians: 16, pointLights: 2, minScale: 0.55,
  },
});

// ---------------------------------------------------------------- Hora del día
// sun: [azimut desde el norte (grados), elevación]. Colores en sRGB hexadecimal.
export const TIME_PRESETS = Object.freeze([
  {
    id: 'sunset', label: 'Atardecer GTA VI', clock: 19 * 60 + 42, sun: [262, 13], sunColor: 0xffc08a, sunIntensity: 4.4,
    zenith: 0x4a6cb8, horizon: 0xffbd94, glow: 0xff7a48, ground: 0x6b5a55, clouds: 0.40, cloudColor: 0xffc4b0,
    hemi: 0.7, hemiColor: 0xa9b4e6, env: 0.8, fog: 0xe3bba6, fogDensity: 0.00075, exposure: 0.92, bloom: 0.24, night: 0.12, wet: 0.22,
    lift: [0.010, 0.004, 0.024], gain: [1.02, 0.995, 0.985], saturation: 1.04, contrast: 1.07,
  },
  {
    id: 'noon', label: 'Mediodía Street View', clock: 13 * 60 + 8, sun: [168, 56], sunColor: 0xfff3df, sunIntensity: 5.0,
    zenith: 0x3b77c4, horizon: 0xc4dbee, glow: 0xffffff, ground: 0x8a857c, clouds: 0.34, cloudColor: 0xffffff,
    hemi: 0.6, env: 0.9, fog: 0xc9dae8, fogDensity: 0.00050, exposure: 0.80, bloom: 0.08, night: 0, wet: 0.0,
    lift: [0.004, 0.006, 0.010], gain: [1.01, 1.0, 0.985], saturation: 1.0, contrast: 1.03,
  },
  {
    id: 'blue', label: 'Hora Azul', clock: 21 * 60 + 14, sun: [285, 5], sunColor: 0x7f9be8, sunIntensity: 0.75,
    zenith: 0x101f52, horizon: 0x6f7fc0, glow: 0xf08a78, ground: 0x2b3047, clouds: 0.42, cloudColor: 0x8f86b8,
    hemi: 1.0, hemiColor: 0x6f83cc, env: 1.0, fog: 0x4a5a92, fogDensity: 0.00100, exposure: 1.10, bloom: 0.42, night: 0.8, wet: 0.45,
    lift: [0.006, 0.010, 0.032], gain: [0.97, 0.99, 1.07], saturation: 1.10, contrast: 1.05,
  },
  {
    id: 'night', label: 'Noche Neón', clock: 23 * 60 + 36, sun: [140, 42], sunColor: 0x7d93d6, sunIntensity: 0.45,
    zenith: 0x04060f, horizon: 0x2a2444, glow: 0x5a3560, ground: 0x15161f, clouds: 0.3, cloudColor: 0x3a3350,
    hemi: 1.1, hemiColor: 0x9a7a68, env: 1.0, fog: 0x1d1a2e, fogDensity: 0.00125, exposure: 1.20, bloom: 0.55, night: 1, wet: 0.7,
    lift: [0.010, 0.004, 0.026], gain: [1.02, 0.98, 1.05], saturation: 1.16, contrast: 1.08,
  },
]);

// ---------------------------------------------------------------- Jugabilidad
export const PLAYER = Object.freeze({
  height: 1.76, radius: 0.32, walk: 1.75, run: 5.4, accel: 11, eye: 1.64, staminaDrain: 9, staminaRegen: 12,
});
export const BIKE = Object.freeze({
  radius: 0.42, wheelRadius: 0.335, wheelbase: 1.12, eye: 1.58, mass: 98, gravity: 9.81, drag: 0.34, rolling: 0.0075,
  // La velocidad en llano nunca pasa de 25 km/h; cuesta abajo el tope sube con la pendiente hasta 30.
  limit: 25 / 3.6, downhill: 5 / 3.6, downhillGrade: 0.03,
  mechanical: { power: 430, cruise: 0.92, sprintPower: 680, maxSpeed: 25 / 3.6, steer: 2.5, drain: 3.4 },
  electric: { power: 760, cruise: 1, sprintPower: 1150, maxSpeed: 25 / 3.6, steer: 2.15, drainKm: 2.6, turboKm: 5.2 },
  brake: 4.6, skidBrake: 6.8,
});

// Tarifas orientativas del abono anual de tarifa plana de Bicing (consulta bicing.barcelona).
export const TARIFF = Object.freeze({ mechFirst: 0, elecFirst: 0.35, mechExtra: 0.70, elecExtra: 0.90, startBalance: 20 });
// Tráfico mientras se va en bici (m/s): los coches del mismo sentido van más lentos que la bici para poder adelantarlos.
export const TRAFFIC = Object.freeze({ slowest: 2.9, fastest: 4.3, bus: 2.8, oncoming: 8.3, giveWay: 0.7, near: 62, far: 175, spacing: 12.5, ahead: 13, against: 0.42 });
// Partida rápida. copSpeed en m/s; copGap = metros por detrás a los que aparece la policía; grab = segundos pegada a ti para multarte.
export const MATCH = Object.freeze({ seconds: 300, chain: 9, maxMult: 5, copSpeed: 6.75, copGap: 62, reach: 2.6, grab: 1.4, bustPause: 3.2, slots: [1, 3], level: 0.5 }); // level: dificultad inicial de los bots (0 a 1); luego se ajusta sola con cada resultado
export const CO2_KG_PER_KM = 0.12; // coche urbano medio

export const FLEET = Object.freeze({ stations: 558, bikes: 8000, electricRatio: 0.625, meanBikes: 14.3 });

export const STORAGE = Object.freeze({ bikeType: 'bsa.bikeType', best: 'bsa.best', level: 'bsa.level', key: 'bsa.gmapsKey', quality: 'bsa.quality', balance: 'bsa.balance', stats: 'bsa.stats' });

// ---------------------------------------------------------------- Utilidades
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
export const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const formatTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const formatEuro = (v) => `${v.toFixed(2).replace('.', ',')} €`;

/** Generador determinista (mulberry32) para que ambos desarrolladores vean la misma ciudad. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** fetch con límite de tiempo. */
export async function fetchTimeout(url, ms = 8000, options = {}) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { ...options, signal: c.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r;
  } finally {
    clearTimeout(t);
  }
}

/** Ajustes extra en teléfonos: más nitidez (la pantalla es pequeña) y menos carga de sombras y vegetación. */
export const MOBILE = Object.freeze({ pixelRatio: 1.5, shadowMap: 1024, shadowRange: 45, treeCards: 32, treeFar: 420, cars: 36, pedestrians: 12, minScale: 0.55 });

// ---------------------------------------------------------------- Almacenamiento
/** localStorage tolerante: en navegación privada o dentro de un marco aislado puede lanzar, y el juego debe seguir. */
export const store = Object.freeze({
  getItem(k) { try { return localStorage.getItem(k); } catch { return null; } },
  setItem(k, v) { try { localStorage.setItem(k, v); } catch { /* solo dura esta visita */ } },
  removeItem(k) { try { localStorage.removeItem(k); } catch { /* nada que borrar */ } },
});
