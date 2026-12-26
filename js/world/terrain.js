// [Dev A] Relieve real de Sant Andreu. El mundo lógico sigue siendo plano (calzada a 0): la pendiente se añade en el
// vertex shader de todos los materiales, siempre relativa a la cámara, y las físicas leen la misma función con grade().
// Coeficientes: ajuste de grado 5 a las cotas de calle del Referencial Topogràfic Territorial del ICGC. Los regenera tools/fit_terrain.py.
import * as THREE from 'three';

const CX = 100, CZ = -233, K = 1000; // centro y escala del polinomio, en metros
const BOX = { x0: -677, x1: 844, z0: -1366, z1: 1010 }; // fuera se prolonga la altura del borde
// C[i][j] multiplica u^i · v^j, con u = (x - CX) / K y v = (z - CZ) / K
const C = [
  [23.8547, -3.2025, 3.1704, 5.886, 1.5848, -3.8178],
  [-15.9022, 9.6582, -2.4726, -2.4078, -0.1457],
  [24.808, -17.1285, -0.008, -0.828],
  [-16.7759, 2.7544, -3.7677],
  [-23.5637, 11.0208],
  [13.3048],
];
const horner = (a, t) => a.reduceRight((s, c) => s * t + c, 0);

/** Altitud del terreno en metros sobre el mar (suavizada). */
export function elevation(x, z) {
  const u = (Math.min(BOX.x1, Math.max(BOX.x0, x)) - CX) / K, v = (Math.min(BOX.z1, Math.max(BOX.z0, z)) - CZ) / K;
  return horner(C.map((row) => horner(row, v)), u);
}
/** Pendiente en el rumbo h: 0.03 = sube un 3 %, negativa = bajada. */
export function grade(x, z, h) {
  if (flat) return 0;
  const dx = Math.cos(h) * 4, dz = -Math.sin(h) * 4;
  return (elevation(x + dx, z + dz) - elevation(x - dx, z - dz)) / 8;
}

const glsl = (row, t) => row.reduceRight((s, c) => (s ? `(${c.toFixed(4)} + ${t} * ${s})` : c.toFixed(4)), '');
const poly = C.map((row) => glsl(row, 'q.y')).reduceRight((s, c) => (s ? `(${c} + q.x * ${s})` : c), '');
export const TERRAIN_GLSL = `
#ifndef BSA_TERRAIN
#define BSA_TERRAIN
float bsaElev(vec2 p) {
  highp vec2 q = (clamp(p, vec2(${BOX.x0}.0, ${BOX.z0}.0), vec2(${BOX.x1}.0, ${BOX.z1}.0)) - vec2(${CX}.0, ${CZ}.0)) / ${K}.0;
  return ${poly};
}
vec4 bsaLift(vec4 w) {
  #ifndef BSA_FLAT
    w.y += bsaElev(w.xz) - bsaElev(cameraPosition.xz);
  #endif
  return w;
}
#endif
`;

let flat = false;
let installed = false;
/** Parchea los fragmentos de Three.js. Debe ejecutarse antes de compilar ningún material. */
export function installTerrain() {
  if (installed) return; installed = true;
  const S = THREE.ShaderChunk, original = S.project_vertex;
  // Las sombras se calculan enteras en el mundo plano (emisor y receptor), así que su material no se desplaza.
  THREE.ShaderLib.depth.vertexShader = THREE.ShaderLib.depth.vertexShader.replace('#include <project_vertex>', original);
  S.common += TERRAIN_GLSL;
  S.project_vertex = original.replace('mvPosition = modelViewMatrix * mvPosition;', 'mvPosition = viewMatrix * bsaLift(modelMatrix * mvPosition);');
}
/** Con los 3D Tiles de Google la malla ya trae su relieve: se anula el nuestro. */
export function setFlat(on, scene) {
  if (flat === on) return; flat = on;
  scene.traverse((o) => { for (const m of [o.material].flat()) if (m) { m.defines = { ...(m.defines || {}) }; if (on) m.defines.BSA_FLAT = ''; else delete m.defines.BSA_FLAT; m.needsUpdate = true; } });
}
