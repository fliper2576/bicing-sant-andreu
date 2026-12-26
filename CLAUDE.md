# Bicing Sant Andreu: guía para Claude Code y para el equipo

Juego 3D de mundo abierto en el navegador. Se camina por Sant Andreu del Palomar, se abre la app Movi y se alquilan, conducen y devuelven bicis Bicing.

## Reglas que no se negocian

1. **Sin build step.** HTML, CSS y ES Modules nativos. Prohibido añadir bundlers, TypeScript, npm en tiempo de ejecución o un backend. La única dependencia es Three.js 0.170.0, por `importmap` en `index.html`.
2. **Rutas relativas** (`./`). GitHub Pages sirve el juego en `/<repo>/`; una ruta que empiece por `/` lo rompe.
3. **Ninguna clave en el código.** La de Google vive solo en `localStorage` (o llega por `?gmaps_key=`).
4. **Los módulos se hablan por `js/core/eventBus.js`.** Un módulo de Dev A no importa uno de Dev B ni al revés. `js/main.js` es quien los conecta.
5. **Todo recurso externo tiene alternativa local.** Si falla la red, el juego sigue.

## Arrancar y comprobar

```bash
python3 -m http.server 8080      # http://localhost:8080
for f in js/*.js js/*/*.js; do node --check --input-type=module < "$f" || echo "$f"; done
```

Parámetros de URL: `?q=ultra|fluid`, `?t=0..3` (hora del día), `?gmaps_key=...`, `?manual` (para el bucle y expone `window.__game`, con `frame(ahora, dt)` para avanzar cuadro a cuadro en pruebas).

No leas `data/sant-andreu.json` (2,9 MB): su formato está documentado en `tools/build_data.py`. La sección de cada calle (bordillo izquierdo `kl` y derecho `kr`, que no tienen por qué ser iguales) sale de `tools/medidas.json` (medido sobre la ortofoto del ICGC; manda siempre) y, donde no hay medida, de `tools/street_profile.py`. Los árboles que faltan en OSM los pone `tools/street_trees.py`. Para corregir una calle, cambia su entrada en `medidas.json` y regenera. Lo consume solo `geoEngine.js`.

## Mapa de propiedad

| Archivo | Dueño | Qué hace |
|---|---|---|
| `js/world/geoEngine.js` | Dev A | Carga el barrio, colisiones, alturas, rutas A*, mapa 2D |
| `js/world/cityBuilder.js` | Dev A | Edificios, fachadas, balcones, rótulos, suelo |
| `js/world/props.js` | Dev A | Árboles, farolas, bancos, bolardos (instanciados) |
| `js/world/terrain.js` | Dev A | Relieve real y pendientes. Coeficientes: `tools/fit_terrain.py` |
| `js/world/landmarks.js` | Dev A | Iglesia de Sant Andreu, chimenea |
| `js/world/textures.js`, `shaders.js`, `geometry.js` | Dev A | Texturas PBR procedurales, GLSL, utilidades de malla |
| `js/world/streetViewEngine.js` | Dev A | Render, cielo, horas del día, Street View, fotos de Commons |
| `js/world/googleTiles.js` | Dev A | Photorealistic 3D Tiles y su suelo |
| `js/gameplay/playerAndBike.js` | Dev A | Controles, cámara, físicas a pie y en bici |
| `js/gameplay/livingCity.js` | Dev A | Tráfico, semáforos, peatones |
| `js/gameplay/match.js` | Dev A | Partida rápida: reglas, puntos, policía, bots, clasificación |
| `js/gameplay/rivals.js` | Dev A | Cuerpo de bots y policías: seguir una ruta, moto, etiqueta con el nombre |
| `js/gameplay/humanRig.js`, `bikeModel.js`, `vehicleModels.js` | Dev A | Modelos. Dev B usa `bikeModel.js` en los anclajes: avisar antes de cambiar sus exports |
| `js/bicing/bicingNetwork.js` | Dev B | Estaciones, anclajes 3D, citybik.es, alquiler, tarifas |
| `js/ui/moviApp.js` | Dev B | Smartphone Movi |
| `js/ui/hud.js` | Dev B | HUD, minimapa, GPS, pantalla de inicio |
| `js/ui/matchUi.js` | Dev B | Marcador, avisos y resultado de la partida |
| `js/ui/touch.js` | Dev B | Palanca y botones táctiles |
| `js/audio/soundEngine.js` | Dev B | Web Audio procedural |
| `css/styles.css` | Dev B | Todos los estilos |
| `js/core/*`, `js/main.js`, `index.html`, `CLAUDE.md` | Compartidos | Cambios pequeños, en su propio PR y avisando al otro |
| `data/`, `tools/`, `docs/calles.md` | Dev A | Datos del barrio, scripts que los generan e informe calle por calle (generado, no lo edites) |

## Coordenadas (ENU)

- Origen: `ORIGIN` en `js/core/config.js`, lat 41.4357, lon 2.1899 (Plaça d'Orfila). El centro real de la plaza queda unos 95 m al este y 33 m al norte.
- `+X` = este, `+Y` = arriba, `-Z` = norte. 1 unidad = 1 metro.
- Rumbo `h` en radianes: `0` mira al este, `π/2` al norte. Dirección: `(cos h, -sin h)` en `(x, z)`.
- Todo modelo mira a `+X` y se orienta con `rotation.y = h`.
- Conversión: `wgs84ToWorld(lat, lon)`, `worldToWgs84(x, z)`, `ecefToWorldElements()`.
- El mundo lógico es plano: calzada en 0, acera a 0,13 m. Usa siempre `city.heightAt(x, z)`, porque con 3D Tiles cambia.
- **Relieve:** la pendiente real se suma en el vertex shader, relativa a la cámara (`js/world/terrain.js`, parchea `project_vertex`). No sumes la altitud en JS. Para las físicas, `grade(x, z, rumbo)`. Un `ShaderMaterial` propio debe usar `bsaLift(modelMatrix * vec4(position, 1.0))`, y una malla grande de suelo, triángulos de menos de unos 26 m.

## Contrato del eventBus

`bus.emit(EV.X, payload)`, `bus.on(EV.X, fn)` (devuelve la función para darse de baja), `bus.once`.

| Evento | Emite | Payload |
|---|---|---|
| `PLAYER_MOVED` | Dev A | `{ x, y, z, heading, speed, mode, street }` |
| `BIKE_UNLOCK_REQUEST` | Dev B | `{ stationId, type?, method }` |
| `BIKE_UNLOCKED` | Dev B | `{ stationId, bike: { id, type, battery }, position, heading }` |
| `BIKE_DOCK_REQUEST` | Dev B | `{ stationId }` |
| `BIKE_DOCKED` | Dev B | `{ stationId, bike, summary, position }` |
| `RIDE_REJECTED` | Dev B | `{ reason }` |
| `GPS_ROUTE_SET` | Dev B | `{ stationId, label, x, z }` o `null` |
| `TIME_NEXT` | Ambos | `{ index? }`, pide cambiar la hora |
| `TIME_OF_DAY_CHANGED` | Dev A | `{ index, preset }` |
| `API_KEY_UPDATED` | Dev B | `{ key }` (vacía = desactivar) |
| `VISUAL_MODE` | Dev A | `{ mode, label, detail }` |
| `CAMERA_CHANGED` | Dev A | `{ view: 'first' \| 'third' }` |
| `PHOTOS_READY` | Dev A | `{ photos }` |
| `STATIONS_READY` / `STATION_UPDATED` | Dev B | `{ stations }` / `{ station }` |
| `LIVE_STATUS` | Dev B | `{ live, city: { stations, bikes, electric }, at }` |
| `BELL`, `HORN`, `STEP`, `BUMP`, `NFC` | Ambos | `{}`, `{ x, z, kind }`, `{ run }`, `{ strength }`, `{}` |
| `VEHICLE_PASSED` | Dev A | `{ x, z, kind, gap, side, oncoming, rel }`: la bici adelanta a un coche o se cruza con él |
| `GAME_STARTED`, `PHONE_TOGGLED` | main / Dev B | `{}`, `{ open }` |
| `MATCH_START` / `MATCH_LEAVE` | Dev B | `{}`: empezar (o repetir) la partida, volver al paseo libre |
| `MATCH_STARTED` / `MATCH_ENDED` | Dev A | `{ riders }` / `{ ranking, me, record, best }` |
| `INFRACTION` | Dev A | `{ kind, label, points, mult, stream }`, solo las tuyas. `stream`: suma continua (dirección contraria, acera) |
| `POINTS_BANKED` / `BUSTED` | Dev A | `{ rider, points, station }` / `{ rider, lost }`, de cualquiera |
| `POLICE` | Dev A | `{ level, from?, to? }`: empieza a perseguirte, o cambia de objetivo |
| `TICK` | Dev B | `{ go }`: pitido de la cuenta atrás |
| `QUALITY_CHANGED` | Dev B | `{ quality }` |
| `TOAST` | Ambos | `{ text, kind: 'info' \| 'ok' \| 'warn', ms? }` |

`state` (mismo archivo) guarda lo que se lee en cada cuadro. Escriben: Dev A en `player`, `timeIndex`, `night`, `visualMode`; Dev B en `bike`, `ride`, `route`, `nearStation`, `balance`, `live`, `phoneOpen`, `clock`. El resto solo lee.

- `state.touch` (Dev B, solo en táctil): `{ x, y, run, brake, skid }`, con `x` e `y` de -1 a 1. Lo lee `playerAndBike.js`.
- `state.player.grade` (pendiente en el rumbo) y `state.player.rush` (0 a 1,6, intensidad de los efectos de velocidad): los escribe Dev A.

## Velocidad

En llano o subida la bici nunca pasa de 25 km/h; en bajada el tope sube con la pendiente hasta 30 (`BIKE.limit`, `BIKE.downhill`). La sensación de rapidez sale de la cámara, el desenfoque y el viento, no de mover la bici más deprisa que el velocímetro.

**Adelantar:** mientras se va en bici, los coches del mismo sentido circulan a 10-15 km/h (`TRAFFIC` en `config.js`), se apartan si hay sitio y se reciclan por delante del ciclista para que siempre haya a quién adelantar. Sin tocar la dirección, la bici se alinea sola con la calle.

## Partida rápida

El juego empieza siempre en modo libre. Al desbloquear una Bicing, `matchUi.js` ofrece el reto y pregunta contra quién («con amigos» está visible pero desactivado). El botón «Reto» (tecla `R`) lo abre en cualquier momento yendo en bici.

Cinco minutos (`MATCH` en `config.js`), cinco ciclistas. Saltarse un rojo, ir en dirección contraria, adelantar rozando o ir por la acera da puntos; encadenar sube el multiplicador hasta ×5. Los puntos están **en juego** (`carry`) hasta que se ancla la bici en una estación con hueco (`banked`); si la policía te retiene, se pierden. Gana quien más tenga guardado.

- `state.match` lo escribe solo `match.js`: `{ on, phase: 'off' | 'count' | 'play' | 'end', t, count, frozen, riders, cops, me, rank, siren, copDistance, best, level }`. Con `frozen` la bici frena y no obedece.
- Un `rider` es igual para ti, para un bot y, más adelante, para un amigo en línea: mismos campos y mismas reglas (`#rules`, `#pass`, `#bank`, `#bust`). Quien no eres tú tiene un `body` (`Rival`). Para jugar en red, sustituye el `bot` por posiciones recibidas.
- **Bots adaptativos** (`#adapt`): cada uno aspira a un múltiplo de tus puntos (`AIMS`), y cada 2 s ajusta velocidad, riesgo y cuándo guardar según lo lejos que esté. `level` (0 a 1, en `localStorage`) sube al ganar tú y baja al perder. Nunca se les regalan puntos.
- La policía sigue el rastro (`trail`) del ciclista, frena donde él se la jugó (`risk`) y cambia de objetivo si pasa pegada a otro.
- En la partida las estaciones empiezan con 1 a 3 huecos que no se liberan (`network.matchMode`), el alquiler es gratis y los semáforos tienden a ponerse en rojo al acercarte (`life.redden`).

## Rendimiento

- El juego se juega sobre todo en el móvil: prueba siempre en vertical y en horizontal. `?touch` fuerza los controles táctiles en el ordenador y `MOBILE` (config.js) recorta la carga en teléfonos.

- Lo repetido va en `InstancedMesh` (`CellInstances` en `geometry.js`), recortado por distancia. Materiales compartidos.
- Nada de `new` por cuadro dentro de `update()` si se puede reutilizar.
- Los materiales acotan su salida para que un píxel NaN no se propague por el bloom (`shaders.js`). Protege `normalize`, `sqrt` y divisiones en GLSL nuevo.

## Protocolo antes de `git push`

1. `git fetch && git rebase origin/main` en tu rama `feat/devA-...` o `feat/devB-...`.
2. Comprueba la sintaxis (arriba), juega un ciclo entero (abrir Movi, desbloquear, pedalear, devolver) y mira la consola.
3. **Si has cambiado un evento, un campo de `state`, un export que usa el otro o las coordenadas, actualiza este archivo en el mismo commit** y avisa al otro dev.
4. Busca claves: `git diff origin/main | grep -E "AIza[0-9A-Za-z_-]{30}"` no debe devolver nada.
5. Solo tocas archivos tuyos. Si necesitas uno ajeno, PR aparte.
6. PR hacia `main`. `main` es lo que publica GitHub Pages: tiene que funcionar siempre.
