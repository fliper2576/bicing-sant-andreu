// [Dev A] Hitos: Parròquia de Sant Andreu de Palomar (cúpula de 68 m, campanario de 41 m) y chimenea de Fabra i Coats.
// Medidas: campaners.com (nave 20,24 m de alto y 26,4 m de ancho, torre 40,96 m, cúpula con linterna 68 m). Planta: OpenStreetMap.
import * as THREE from 'three';
import { box, tube, ball, paint, merge } from './geometry.js';

const STONE = 0xcdb894, LIGHT = 0xe2d3b4, DARKST = 0xa8946f, SLATE = 0x6d747a, GLASS = 0x141a22, WOOD = 0x4a2f1c;
const lathe = (pts, seg, color) => paint(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg), color);

function arch(w, h, d, x, y, z, color) { // hueco con arco de medio punto mirando a -X
  const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h - w / 2); s.absarc(0, h - w / 2, w / 2, 0, Math.PI, false); s.lineTo(-w / 2, 0);
  return paint(new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 14 }).rotateY(-Math.PI / 2).translate(x, y, z), color);
}
function gable(L, w, y, h, x, z, color) { // cubierta a dos aguas a lo largo de X
  const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(0, h); s.lineTo(-w / 2, 0);
  return paint(new THREE.ExtrudeGeometry(s, { depth: L, bevelEnabled: false }).rotateY(Math.PI / 2).translate(x - L / 2, y, z), color);
}

/** Marco local: +X = del portal al ábside, origen en el centro del crucero (168.9, -76). */
function churchGeometry() {
  const g = [], x0 = -41.5, wallH = 20.2, nave = 13.4, tot = 26.4;
  // naves laterales, nave central, crucero y ábside
  g.push(box(38, 9.6, tot, x0 + 19 + 0.6, 4.8, 0, STONE), box(39, wallH, nave, x0 + 19.5, wallH / 2, 0, STONE), gable(39, nave + 0.9, wallH, 3.4, x0 + 19.5, 0, 0x9a5b41));
  for (const s of [-1, 1]) {
    g.push(box(38.4, 0.5, 1.0, x0 + 19.4, 9.7, s * (tot / 2 + 0.1), LIGHT), box(39, 0.6, 0.8, x0 + 19.5, wallH - 0.3, s * (nave / 2 + 0.1), LIGHT));
    for (let i = 0; i < 6; i++) {
      const x = x0 + 4.2 + i * 6;
      g.push(box(1.1, 12.4, 6.2, x - 3, 6.2, s * (nave / 2 + 3.4), DARKST), box(1.2, 10.4, 0.9, x - 3, 5.2, s * (tot / 2 + 0.35), LIGHT));
      g.push(box(1.7, 3.6, 0.2, x, 15.2, s * (nave / 2 + 0.03), GLASS), paint(new THREE.CylinderGeometry(0.85, 0.85, 0.2, 18).rotateX(Math.PI / 2).translate(x, 17, s * (nave / 2 + 0.03)), GLASS), box(2.3, 0.3, 0.4, x, 13.2, s * (nave / 2 + 0.1), LIGHT));
      g.push(box(1.3, 3.0, 0.2, x, 5.4, s * (tot / 2 + 0.03), GLASS), paint(new THREE.CylinderGeometry(0.65, 0.65, 0.2, 16).rotateX(Math.PI / 2).translate(x, 6.9, s * (tot / 2 + 0.03)), GLASS));
    }
  }
  g.push(box(13.8, wallH, 27.2, 0, wallH / 2, 0, STONE), box(14.6, 0.7, 28, 0, wallH, 0, LIGHT));
  g.push(paint(new THREE.CylinderGeometry(11.6, 11.6, 9.6, 26, 1, false, 0, Math.PI).translate(9.5, 4.8, 0), STONE), paint(new THREE.CylinderGeometry(6.7, 6.7, wallH - 1.6, 26, 1, false, 0, Math.PI).translate(6.6, (wallH - 1.6) / 2, 0), STONE), paint(new THREE.ConeGeometry(7.1, 3, 26, 1, false, 0, Math.PI).translate(6.6, wallH - 0.1, 0), 0x9a5b41));
  for (const s of [-1, 1]) { // testeros del crucero con rosetón
    g.push(paint(new THREE.CylinderGeometry(1.9, 1.9, 0.22, 26).rotateX(Math.PI / 2).translate(0, 14.4, s * 13.62), GLASS), paint(new THREE.TorusGeometry(2.05, 0.28, 8, 28).translate(0, 14.4, s * 13.66), LIGHT));
    for (const x of [-6.6, 6.6]) g.push(box(1.0, wallH, 0.8, x, wallH / 2, s * 13.7, LIGHT));
  }
  // cimborrio octogonal, tambor con ventanas, cúpula nervada y linterna hasta 68 m
  g.push(paint(new THREE.CylinderGeometry(9.0, 9.6, 5.2, 8).rotateY(Math.PI / 8).translate(0, wallH + 2.6, 0), STONE), paint(new THREE.CylinderGeometry(9.5, 9.5, 0.7, 8).rotateY(Math.PI / 8).translate(0, wallH + 5.4, 0), LIGHT));
  const dy = wallH + 5.7, dh = 12.2;
  g.push(paint(new THREE.CylinderGeometry(8.0, 8.0, dh, 40).translate(0, dy + dh / 2, 0), STONE));
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), b = a + Math.PI / 16;
    g.push(tube([c * 8.3, dy, s * 8.3], [c * 8.3, dy + dh - 0.8, s * 8.3], 0.40, LIGHT, 10), box(0.7, 0.8, 0.95, c * 8.35, dy + dh - 0.8, s * 8.35, LIGHT, [0, -a, 0]));
    g.push(box(0.16, 6.2, 1.55, Math.cos(b) * 7.98, dy + 5.2, Math.sin(b) * 7.98, GLASS, [0, -b, 0]), paint(new THREE.CylinderGeometry(0.775, 0.775, 0.16, 16).rotateZ(Math.PI / 2).rotateY(-b).translate(Math.cos(b) * 7.98, dy + 8.3, Math.sin(b) * 7.98), GLASS));
  }
  g.push(paint(new THREE.CylinderGeometry(9.1, 8.6, 1.0, 40).translate(0, dy + dh + 0.3, 0), LIGHT));
  const cy = dy + dh + 0.8, R = 8.3, H = 15.6, prof = []; // perfil peraltado
  for (let i = 0; i <= 18; i++) { const t = (i / 18) * 1.40; prof.push([Math.cos(t) * R, cy + Math.sin(t) * H]); }
  g.push(lathe(prof, 48, (x, y, z) => ((Math.floor(((Math.atan2(z, x) + 3.1416) / 6.2832) * 16) % 2) ? 0x7b838a : 0x69727a)));
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, pts = prof.map(([r, y]) => new THREE.Vector3(Math.cos(a) * (r + 0.05), y, Math.sin(a) * (r + 0.05))); g.push(paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.2, 6), 0xc9bb98)); }
  const ly = cy + H * Math.sin(1.40) - 0.1;
  g.push(paint(new THREE.CylinderGeometry(1.9, 2.1, 0.7, 24).translate(0, ly + 0.3, 0), LIGHT), paint(new THREE.CylinderGeometry(1.15, 1.15, 5.0, 16).translate(0, ly + 3.1, 0), GLASS));
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; g.push(tube([Math.cos(a) * 1.42, ly + 0.6, Math.sin(a) * 1.42], [Math.cos(a) * 1.42, ly + 5.6, Math.sin(a) * 1.42], 0.2, LIGHT, 8)); }
  const tip = ly + 5.6;
  g.push(paint(new THREE.CylinderGeometry(1.95, 1.8, 0.5, 24).translate(0, tip + 0.2, 0), LIGHT), lathe([[1.75, tip + 0.4], [1.6, tip + 1.3], [1.0, tip + 2.3], [0.3, tip + 3.0], [0.12, tip + 3.6]], 24, SLATE), ball(0.34, 0, tip + 3.9, 0, 0xc9a640), tube([0, tip + 4, 0], [0, 68, 0], 0.09, 0x3a3a3a, 6), box(0.12, 0.12, 1.1, 0, 67.2, 0, 0x3a3a3a));
  // fachada principal: portal, arco triunfal con columnas pareadas, rosetón y frontón
  const f = x0 - 0.2;
  g.push(box(1.6, 22.6, 14.6, f + 0.4, 11.3, 0, LIGHT), box(1.4, 11.6, tot, f + 0.6, 5.8, 0, STONE), box(2.2, 0.8, 27, f + 0.4, 11.7, 0, LIGHT), box(2.4, 0.9, 15.4, f + 0.3, 22.8, 0, LIGHT));
  g.push(arch(8.6, 18.6, 0.25, f - 0.38, 0.6, 0, DARKST), arch(6.8, 17.2, 0.25, f - 0.55, 0.6, 0, STONE), arch(3.4, 6.6, 0.25, f - 0.75, 0.6, 0, LIGHT), arch(2.7, 5.9, 0.25, f - 0.95, 0.6, 0, WOOD));
  g.push(paint(new THREE.CylinderGeometry(2.15, 2.15, 0.25, 32).rotateZ(Math.PI / 2).translate(f - 0.86, 11.9, 0), GLASS), paint(new THREE.TorusGeometry(2.3, 0.3, 10, 36).rotateY(Math.PI / 2).translate(f - 0.92, 11.9, 0), LIGHT));
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; g.push(tube([f - 1.0, 11.9 + Math.sin(a) * 0.5, Math.cos(a) * 0.5], [f - 1.0, 11.9 + Math.sin(a) * 2.1, Math.cos(a) * 2.1], 0.065, LIGHT, 6)); }
  for (const s of [-1, 1]) for (const z of [4.9, 6.3]) g.push(tube([f - 0.95, 2.2, s * z], [f - 0.95, 10.8, s * z], 0.40, LIGHT, 14, 0.34), box(1.1, 1.8, 1.1, f - 0.95, 1.3, s * z, LIGHT), box(1.1, 0.7, 1.1, f - 0.95, 11.1, s * z, LIGHT));
  const ped = new THREE.Shape(); ped.moveTo(-7.7, 0); ped.lineTo(7.7, 0); ped.absarc(0, 0, 5.2, 0, Math.PI, false); ped.lineTo(-7.7, 0);
  g.push(paint(new THREE.ExtrudeGeometry(ped, { depth: 1.4, bevelEnabled: false, curveSegments: 20 }).rotateY(-Math.PI / 2).translate(f + 1.1, 23.2, 0), STONE), box(0.35, 2.6, 0.35, f + 0.3, 29.6, 0, LIGHT), box(0.3, 0.32, 1.5, f + 0.3, 29.9, 0, LIGHT));
  for (let i = 0; i < 4; i++) g.push(box(0.5 + i * 0.42, 0.16, 12 + i, f - 0.8 - (0.5 + i * 0.42) / 2, 0.58 - i * 0.14, 0, DARKST));
  return merge(g);
}
/** Campanario: 6,9 m de lado, tres cuerpos, chaflán, reloj y 40,96 m. */
function towerGeometry() {
  const g = [], w = 6.9;
  g.push(box(w, 14, w, 0, 7, 0, STONE), box(w + 0.7, 0.6, w + 0.7, 0, 14.1, 0, LIGHT), box(w - 0.5, 11, w - 0.5, 0, 19.6, 0, STONE), box(w + 0.4, 0.6, w + 0.4, 0, 25.2, 0, LIGHT));
  g.push(paint(new THREE.CylinderGeometry(3.45, 3.45, 9.6, 8).rotateY(Math.PI / 8).translate(0, 30.2, 0), STONE), paint(new THREE.CylinderGeometry(4.3, 3.7, 0.9, 8).rotateY(Math.PI / 8).translate(0, 35.3, 0), LIGHT));
  g.push(lathe([[3.4, 35.7], [3.2, 37], [2.4, 38.2], [1.2, 39], [0.2, 39.5]], 8, SLATE), tube([0, 39.3, 0], [0, 40.96, 0], 0.08, 0x333333, 6));
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a);
    g.push(box(0.2, 5.2, 1.9, c * 3.2, 29.6, s * 3.2, GLASS, [0, -a, 0]), paint(new THREE.CylinderGeometry(0.95, 0.95, 0.2, 18).rotateZ(Math.PI / 2).rotateY(-a).translate(c * 3.2, 32.2, s * 3.2), GLASS));
    g.push(paint(new THREE.CylinderGeometry(1.35, 1.35, 0.16, 28).rotateZ(Math.PI / 2).rotateY(-a).translate(c * 3.24, 21.4, s * 3.24), 0xf2ede0), paint(new THREE.TorusGeometry(1.4, 0.14, 8, 28).rotateY(Math.PI / 2 - a).translate(c * 3.3, 21.4, s * 3.3), DARKST));
    g.push(box(0.2, 2.6, 0.8, c * 3.42, 8.2, s * 3.42, GLASS, [0, -a, 0]), ball(0.62, c * 0.9, 28.4, s * 0.9, 0x5d4a28, 1, 1.2, 1, 10));
    const d = a + Math.PI / 4; g.push(box(0.9, 25, 0.9, Math.cos(d) * 4.55, 12.5, Math.sin(d) * 4.55, LIGHT, [0, -a, 0]));
  }
  return merge(g);
}
function chimney() {
  const g = [box(3.4, 3.4, 3.4, 0, 1.7, 0, 0x8c4631), lathe([[1.45, 3.4], [0.92, 33], [1.2, 33.4], [1.2, 34.4], [0.95, 34.6]], 24, (x, y) => (Math.floor(y * 6) % 2 ? 0x9b4d35 : 0x87412c))];
  for (let y = 7; y < 33; y += 5.2) g.push(paint(new THREE.CylinderGeometry(1.45 - (y - 3.4) * 0.0179 + 0.04, 1.45 - (y - 3.4) * 0.0179 + 0.04, 0.12, 24).translate(0, y, 0), 0x2f2f30));
  return merge(g);
}

export function buildLandmarks(city, normalMap) {
  const root = new THREE.Group(); root.name = 'landmarks';
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, normalMap });
  mat.normalScale.set(0.35, 0.35);
  const put = (geo, x, z, r) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, 0.1, z); m.rotation.y = r; m.castShadow = m.receiveShadow = true; root.add(m); return m; };
  // eje portal->ábside medido sobre la huella: (0.920, 0.392) en ENU
  const yaw = Math.atan2(0.392, 0.920);
  put(churchGeometry(), 168.9, -76.0, yaw);
  put(towerGeometry(), 139.6, -52.3, yaw);
  put(chimney(), 112, 268, 0.2); city.addCircle(112, 268, 2.2);
  // resplandor de la cúpula de noche
  // dos bañan la cúpula y una la fachada principal
  const spot = [[182, 30, -66], [156, 30, -86], [139, 15, -76]].map((p) => { const l = new THREE.PointLight(0xffb469, 0, 46, 1.4); l.position.set(...p); root.add(l); return l; });
  root.userData.setNight = (n) => spot.forEach((l) => { l.intensity = n * (l.position.y < 20 ? 200 : 420); });
  return root;
}
