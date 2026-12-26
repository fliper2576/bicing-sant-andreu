// Bus de eventos y estado compartido. Contrato documentado en CLAUDE.md: si cambia aquí, cambia allí.

export const EV = Object.freeze({
  // Contrato principal A <-> B
  PLAYER_MOVED: 'PLAYER_MOVED',                 // { x, y, z, heading, speed, mode, street }
  BIKE_UNLOCK_REQUEST: 'BIKE_UNLOCK_REQUEST',   // { stationId, type?: 'electric'|'mechanical', method }
  BIKE_UNLOCKED: 'BIKE_UNLOCKED',               // { stationId, bike, position:{x,y,z}, heading }
  BIKE_DOCK_REQUEST: 'BIKE_DOCK_REQUEST',       // { stationId }
  BIKE_DOCKED: 'BIKE_DOCKED',                   // { stationId, bike, summary }
  GPS_ROUTE_SET: 'GPS_ROUTE_SET',               // { stationId, label, x, z } | null para borrar
  TIME_OF_DAY_CHANGED: 'TIME_OF_DAY_CHANGED',   // { index, preset }
  API_KEY_UPDATED: 'API_KEY_UPDATED',           // { key }
  // Mundo -> interfaz y audio
  VISUAL_MODE: 'VISUAL_MODE',                   // { mode: 'google'|'osm', label, detail }
  CAMERA_CHANGED: 'CAMERA_CHANGED',             // { view: 'third'|'first' }
  BELL: 'BELL',                                 // { x, z }
  HORN: 'HORN',                                 // { x, z, kind }
  STEP: 'STEP',                                 // { run }
  VEHICLE_PASSED: 'VEHICLE_PASSED',             // { x, z, kind, gap, side, oncoming, rel }
  // Partida rápida
  MATCH_START: 'MATCH_START',                   // {} petición de la interfaz
  MATCH_LEAVE: 'MATCH_LEAVE',                   // {} petición de la interfaz: volver a pasear
  MATCH_STARTED: 'MATCH_STARTED',               // { riders }
  MATCH_ENDED: 'MATCH_ENDED',                   // { ranking, me, record, best }
  INFRACTION: 'INFRACTION',                     // { kind, label, points, mult, stream } solo del jugador
  POINTS_BANKED: 'POINTS_BANKED',               // { rider, points, station }
  BUSTED: 'BUSTED',                             // { rider, lost }
  TICK: 'TICK',                                 // { go } cuenta atrás
  POLICE: 'POLICE',                             // { level, from?, to? }
  BUMP: 'BUMP',                                 // { strength }
  PHOTOS_READY: 'PHOTOS_READY',                 // { photos }
  // Red Bicing -> resto
  STATIONS_READY: 'STATIONS_READY',             // { stations }
  STATION_UPDATED: 'STATION_UPDATED',           // { station }
  LIVE_STATUS: 'LIVE_STATUS',                   // { live, city:{ stations, bikes, electric }, at }
  RIDE_REJECTED: 'RIDE_REJECTED',               // { reason }
  NFC: 'NFC',                                   // {}
  // Interfaz -> resto
  GAME_STARTED: 'GAME_STARTED',                 // {}
  PHONE_TOGGLED: 'PHONE_TOGGLED',               // { open }
  QUALITY_CHANGED: 'QUALITY_CHANGED',           // { quality }
  TIME_NEXT: 'TIME_NEXT',                       // { index? }
  TOAST: 'TOAST',                               // { text, kind?: 'info'|'ok'|'warn', ms? }
});

const listeners = new Map();

export const bus = {
  on(type, fn) {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(fn);
    return () => listeners.get(type).delete(fn);
  },
  once(type, fn) {
    const off = bus.on(type, (d) => { off(); fn(d); });
    return off;
  },
  emit(type, detail) {
    const set = listeners.get(type);
    if (!set) return;
    for (const fn of [...set]) {
      try { fn(detail); } catch (err) { console.error(`[eventBus] fallo en un oyente de ${type}`, err); }
    }
  },
};

/** Estado compartido de solo lectura para el resto; cada campo tiene un único dueño que lo escribe. */
export const state = {
  // Dev A
  player: { x: 0, y: 0, z: 0, heading: 0, speed: 0, mode: 'walk', street: '', stamina: 100, view: 'third' },
  bike: null,            // bici en uso { id, type, battery }
  timeIndex: 0,
  clock: 0,              // minutos desde medianoche
  night: 0,              // 0 día .. 1 noche
  visualMode: 'osm',
  // Dev B
  started: false,
  phoneOpen: false,
  nearStation: null,
  ride: null,            // { startedAt, seconds, distance, fromId }
  route: null,           // { points:[{x,z}], length, target:{ stationId, label, x, z } }
  live: false,
  balance: 0,
  match: null,           // Dev A (match.js): { on, phase, t, frozen, me, riders, cops, rank, siren, copDistance }
  quality: 'ultra',
};
