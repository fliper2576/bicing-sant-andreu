# Bicing Sant Andreu

Mundo abierto en 3D de Sant Andreu del Palomar (Barcelona) que se juega en el navegador. Camina por las calles reales, abre **Movi**, desbloquea una Bicing, pedalea y devuélvela en otra estación.

Sin instalación, sin backend y sin claves obligatorias. Necesita un navegador reciente con WebGL 2 y conexión (Three.js se carga desde un CDN).


**Reto:** el juego empieza en modo libre. Al coger una Bicing puedes iniciar un reto de cinco minutos contra cuatro bots que se adaptan a tu nivel. Sáltate semáforos, ve en dirección contraria y adelanta rozando para sumar; ancla la bici en una estación para guardar los puntos antes de que te pille la policía.

## Jugar en local

```bash
git clone https://github.com/USUARIO/REPO.git
cd REPO
python3 -m http.server 8080
```

Abre <http://localhost:8080>. Hace falta un servidor: al abrir `index.html` con doble clic, el navegador bloquea los módulos por CORS. También sirven `npx serve` o la extensión Live Server de VS Code.

## Controles

| Tecla | Acción |
|---|---|
| `W A S D` | Moverse o pedalear. En bici, `S` frena |
| Ratón o flechas | Mirar (clic para capturar el ratón) |
| `Shift` | Correr, esprintar o turbo eléctrico |
| `Espacio` | Freno trasero y derrape |
| `1` / `2` | Junto a una estación: coger una eléctrica o una mecánica |
| `E` | Coger la última elegida, o anclar la bici |
| `M` / `Tab` | Abrir o cerrar Movi |
| `H` / `B` | Timbre |
| `V` | Primera o tercera persona |
| `T` | Hora del día |

En el móvil: palanca a la izquierda, botones a la derecha (Correr o Turbo, Freno, Derrape, Timbre) y arrastrar el dedo para mirar. La bici se elige tocando **Eléctrica** o **Mecánica** junto a la estación. Para probarlo en el teléfono con el servidor local, abre `http://IP-DE-TU-ORDENADOR:8080` en la misma wifi.

En llano la bici llega a 25 km/h. En bajada, hasta 30.

## Trabajar dos personas

Dev A lleva el mundo y la jugabilidad; Dev B, la red Bicing, la interfaz y el audio. El reparto por archivos y el contrato de eventos están en [CLAUDE.md](./CLAUDE.md).

```bash
git switch main && git pull
git switch -c feat/devB-tarifas        # Dev A: feat/devA-...
# ...cambios solo en tus archivos...
git add -A && git commit -m "Movi: tarifas nocturnas"
git fetch && git rebase origin/main
git push -u origin feat/devB-tarifas   # y abre un PR hacia main
```

## Publicar en GitHub Pages

1. Sube el proyecto a `main`.
2. En GitHub: **Settings → Pages → Build and deployment**. Source: **Deploy from a branch**. Branch: `main`, carpeta `/ (root)`. Guarda.
3. En uno o dos minutos estará en `https://USUARIO.github.io/REPO/`.

En una cuenta gratuita el repositorio tiene que ser público para usar Pages.

## Google Maps (opcional)

Sin clave, el barrio se dibuja con datos de OpenStreetMap, texturas procedurales y fotos de Wikimedia Commons. Con clave, se proyecta Street View en las fachadas y se intenta cargar la malla 3D fotorrealista.

1. En [Google Cloud Console](https://console.cloud.google.com/) crea un proyecto con facturación y activa **Street View Static API** y **Map Tiles API**.
2. Crea una clave en **APIs y servicios → Credenciales**.
3. Restríngela. Aplicaciones: sitios web, `https://USUARIO.github.io/*` (o `https://*.github.io/*`) y, para probar, `http://localhost:8080/*`. APIs: solo esas dos.
4. Pégala en la pantalla de inicio o en **Movi → Ajustes**. Se guarda solo en tu navegador. También vale `?gmaps_key=TU_CLAVE`, aunque queda en el historial.

Antes de activarla:

- **Cuentas de facturación del Espacio Económico Europeo:** Google no sirve los 3D Tiles fotorrealistas ([detalle](https://developers.google.com/maps/comms/eea/map-tiles)). El juego lo detecta y sigue con el barrio propio.
- **Condiciones de Street View en el EEE:** restringen usar esas imágenes junto a un mapa ([detalle](https://developers.google.com/maps/comms/eea/street-view-static)). Revísalas antes de publicar un juego que las use.
- Las peticiones se facturan a tu cuenta. Pon cuotas diarias.

## Datos y créditos

- Calles, edificios y mobiliario: © OpenStreetMap contributors (ODbL), a través de Overture Maps. Comercios: Overture Maps (CDLA Permissive 2.0). Números de portal: Instituto Geográfico Nacional (CC BY 4.0). Para regenerarlos, mira la cabecera de `tools/build_data.py`.
- Ancho de calzadas, lados con aparcamiento, árboles y cotas del terreno: Institut Cartogràfic i Geològic de Catalunya (ICGC), ortofoto de 25 cm de 2025 y Referencial Topogràfic Territorial. Medidos a mano tramo a tramo (`tools/medidas.json`) o con `tools/icgc.py`.
- Qué es exacto y qué es aproximado en cada calle: [docs/calles.md](docs/calles.md).
- Disponibilidad de bicis: [CityBikes](https://citybik.es). Si no responde, Movi muestra `SIM REALISTA` en vez de `LIVE BCN`.
- Fotos: Wikimedia Commons, con autor y licencia en cada ficha.

Las tarifas de Movi son orientativas. El relieve sigue las cotas oficiales, suavizadas. El diseño de cada fachada, los coches concretos y parte de las farolas y bolardos son inventados.

Proyecto no oficial, sin relación con Bicing, B:SM, Google ni Rockstar Games.
