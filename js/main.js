// Orquestador mínimo: crea los módulos, los conecta y ejecuta el bucle. La lógica vive en cada módulo.
import { MOBILE, QUALITY, STORAGE, VERSION, store } from './core/config.js';
import { bus, state, EV } from './core/eventBus.js';
import { StartScreen, Hud } from './ui/hud.js';

const params = new URLSearchParams(location.search);
const weak = (navigator.hardwareConcurrency || 8) <= 4 || matchMedia('(pointer: coarse)').matches;
const stored = params.get('q') || store.getItem(STORAGE.quality);
state.quality = QUALITY[stored] ? stored : weak ? 'fluid' : 'ultra';

const ui = document.getElementById('ui');
let begin = () => {};
const start = new StartScreen(ui, (mode) => begin(mode));

async function boot() {
  if (!document.createElement('canvas').getContext('webgl2')) throw new Error('Tu navegador no ofrece WebGL 2. Prueba con una versión reciente de Chrome, Edge, Firefox o Safari y la aceleración por hardware activada.');
  // Imports dinámicos: si el CDN falla, la pantalla de inicio puede explicarlo.
  const [THREE, geo, builder, props, marks, view, player, living, bicing, movi, sound, touch, terrain, duel, duelUi] = await Promise.all([
    import('three'), import('./world/geoEngine.js'), import('./world/cityBuilder.js'), import('./world/props.js'), import('./world/landmarks.js'), import('./world/streetViewEngine.js'),
    import('./gameplay/playerAndBike.js'), import('./gameplay/livingCity.js'), import('./bicing/bicingNetwork.js'), import('./ui/moviApp.js'), import('./audio/soundEngine.js'), import('./ui/touch.js'), import('./world/terrain.js'), import('./gameplay/match.js'), import('./ui/matchUi.js'),
  ]);
  const phoneLike = touch.isTouch(), tune = (k) => (phoneLike && k === 'fluid' ? { ...QUALITY.fluid, ...MOBILE } : QUALITY[k]), q = tune(state.quality), step = (a, b) => (p, t) => start.progress(a + (b - a) * p, t), tick = () => new Promise((r) => setTimeout(r, 0));

  const city = await new geo.GeoEngine().load(step(0.02, 0.30));
  const engine = new view.StreetViewWorldEngine(document.getElementById('view'), q);
  engine.city = city;
  const network = new bicing.BicingNetwork(engine.scene, city), live = network.startLive();
  const world = await new builder.CityBuilder(city, q).build(step(0.30, 0.80)); engine.scene.add(world.root); engine.addNight(world);
  step(0.80, 0.86)(0, 'Plantando árboles y farolas'); await tick();
  const furniture = new props.Props(city, q).build(); engine.scene.add(furniture.root); engine.addNight(furniture);
  const landmarks = marks.buildLandmarks(city, world.tex.paved.normalMap); engine.scene.add(landmarks); engine.addNight(landmarks.userData);
  step(0.86, 0.90)(0, 'Conectando con la red Bicing'); await tick();
  await Promise.race([live, new Promise((r) => setTimeout(r, 2500))]);
  network.build(); engine.addNight(network);
  city.stationObstacles = network.stations.flatMap((s) => s.slots.map((k) => ({ x: k.x, z: k.z })));
  step(0.90, 0.95)(0, 'Despertando al barrio'); await tick();
  const life = new living.LivingCity(engine.scene, city, q).build();
  const me = new player.PlayerAndBike(engine.scene, engine.camera, city, engine.renderer.domElement); me.vehicles = life;
  const match = new duel.Match(engine.scene, city, life, me, network);
  const audio = new sound.SoundEngine(), hud = new Hud(ui, city, network), phone = new movi.MoviApp(ui, { city, network, media: engine, sound: audio }), pad = phoneLike ? new touch.TouchControls(ui) : null, board = new duelUi.MatchUi(ui, hud);
  engine.onTiles = (tiles) => { // con la malla real de Google se oculta la ciudad procedural y se usa su suelo
    terrain.setFlat(!!tiles, engine.scene); world.setBuildingsVisible(!tiles); landmarks.visible = !tiles; furniture.root.visible = !tiles;
    city.dynamicHeight = tiles ? (x, z) => tiles.heightAt(x, z, me.pos.y) : null;
    for (const s of network.stations) if (s.group) s.group.position.y = tiles ? tiles.heightAt(s.x, s.z) ?? 0 : 0;
  };
  bus.on(EV.QUALITY_CHANGED, ({ quality }) => { state.quality = quality; store.setItem(STORAGE.quality, quality); engine.applyQuality(tune(quality)); });
  engine.setTime(Math.min(3, Math.max(0, Number(params.get('t')) || 0)));
  const key = store.getItem(STORAGE.key); if (key) bus.emit(EV.API_KEY_UPDATED, { key });

  step(0.96, 1)(0, 'Compilando shaders'); await tick();
  // Vista orbital sobre Plaça d'Orfila y la cúpula mientras se está en la portada
  let orbit = 2.55; const focus = { x: 150, y: 0, z: -62 };
  const orbitCam = (dt) => { orbit += dt * 0.045; const c = engine.camera, r = 142; if (c.fov !== 46) { c.fov = 46; c.updateProjectionMatrix(); } c.position.set(focus.x + Math.cos(orbit) * r, 66 + Math.sin(orbit * 0.7) * 10, focus.z + Math.sin(orbit) * r); c.up.set(0, 1, 0); c.lookAt(focus.x - Math.sin(orbit) * 22, 17, focus.z + Math.cos(orbit) * 22); };
  orbitCam(0); me.human.root.visible = true; world.update(focus.x, focus.z, 2); furniture.update(focus.x, focus.z, 2); engine.update(0.016, focus);

  begin = (mode = 'free') => { if (state.started) return; state.started = true; start.hide(); hud.show(); audio.start(); if (!pad) me.lock(); bus.emit(EV.GAME_STARTED, {}); if (mode === 'match') { bus.emit(EV.MATCH_START, {}); return; } setTimeout(() => bus.emit(EV.TOAST, { text: pad ? 'Abre Movi para localizar una Bicing cerca' : 'Abre Movi con M para localizar una Bicing cerca', kind: 'info', ms: 6000 }), 900); };

  let last = performance.now(), acc = 0;
  const frame = (now, forced = null) => {
    const dt = forced ?? Math.min(0.05, Math.max(0.001, (now - last) / 1000)); last = now; acc += dt;
    if (state.started) me.update(dt); else orbitCam(dt);
    const f = state.started ? me.pos : focus, wide = state.started ? 1 : 2;
    life.update(dt, f.x, f.z); match.update(dt, engine.camera); network.update(dt, engine.camera);
    if (acc > 0.15 || forced) { acc = 0; world.update(f.x, f.z, wide); furniture.update(f.x, f.z, wide); }
    engine.update(dt, state.started ? f : focus); audio.update(dt, me.audioState());
    if (state.started) { hud.update(dt); phone.update(dt); board.update(dt); pad?.update(); }
    engine.render(dt);
  };
  document.addEventListener('visibilitychange', () => { audio.setPaused(document.hidden); last = performance.now(); });
  engine.renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); bus.emit(EV.TOAST, { text: 'La tarjeta gráfica ha reiniciado el contexto. Recarga la página.', kind: 'warn', ms: 20000 }); });
  if (params.has('manual')) globalThis.__game = { frame, begin: (m) => begin(m), match, THREE, city, engine, network, world, furniture, life, me, hud, phone, audio, bus, state, EV, VERSION }; // pruebas automáticas
  else engine.renderer.setAnimationLoop((t) => frame(t ?? performance.now()));
  start.ready(`${city.buildings.length.toLocaleString('es-ES')} edificios, ${network.stations.length} estaciones Bicing. Mapa: ${city.source}`);
  engine.loadCommons().catch(() => {});
}

boot().catch((err) => {
  console.error(err);
  start.fail(location.protocol === 'file:' ? 'Abre el juego con un servidor local (python3 -m http.server) o desde GitHub Pages: el navegador bloquea los módulos en file://.' : `${err.message}. Comprueba la conexión y recarga la página.`);
});
