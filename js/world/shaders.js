// [Dev A] Uniforms compartidos y fragmentos GLSL inyectados en los materiales estándar de Three.js.
import * as THREE from 'three';
import { installTerrain } from './terrain.js';

installTerrain(); // relieve: antes de compilar cualquier material

// Un solo píxel NaN o infinito se extendería por toda la pantalla al pasar por el bloom: se acota en todos los materiales.
// max(0, x) con x = NaN devuelve 0; el orden de los argumentos importa.
THREE.ShaderChunk.opaque_fragment += '\ngl_FragColor.rgb = min(max(vec3(0.0), gl_FragColor.rgb), vec3(64.0));\n';

const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
black.needsUpdate = true;

/** Uniforms globales: los actualiza StreetViewWorldEngine y los leen todos los materiales del mundo. */
export const worldUniforms = {
  uTime: { value: 0 },
  uNight: { value: 0 },
  uWet: { value: 0 },
  uPhotoTint: { value: new THREE.Color(1, 1, 1) },
  // Proyección de Google Street View: atlas 2x2 con headings 0, 90, 180 y 270
  uPano: { value: black },
  uPanoPos: { value: new THREE.Vector3(0, 2.5, 0) },
  uPanoMix: { value: 0 },
  uPanoRange: { value: 42 },
};
export const PANO_PITCH = 6;

export const GLSL_NOISE = /* glsl */`
float bsaHash(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float bsaNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(bsaHash(i), bsaHash(i+vec2(1,0)), f.x), mix(bsaHash(i+vec2(0,1)), bsaHash(i+vec2(1,1)), f.x), f.y); }
float bsaFbm(vec2 p){ float s = 0.0, a = 0.5; for(int i=0;i<4;i++){ s += a*bsaNoise(p); p = p*2.03 + 17.1; a *= 0.5; } return s; }
`;

/** Muestra la panorámica de Street View en una dirección del mundo. .a = 1 si cae dentro del encuadre. */
export const GLSL_PANO = /* glsl */`
uniform sampler2D uPano; uniform vec3 uPanoPos; uniform float uPanoMix; uniform float uPanoRange;
vec4 bsaPano(vec3 d){
  float h = atan(d.x, -d.z);
  float s = mod(floor(h / 1.5707963 + 0.5), 4.0);
  float a = s * 1.5707963;
  vec3 f = vec3(sin(a), 0.0, -cos(a)), r = vec3(cos(a), 0.0, sin(a));
  float cp = ${Math.cos((PANO_PITCH * Math.PI) / 180).toFixed(6)}, sp = ${Math.sin((PANO_PITCH * Math.PI) / 180).toFixed(6)};
  vec3 F = f*cp + vec3(0.0, sp, 0.0), U = -f*sp + vec3(0.0, cp, 0.0);
  float z = dot(d, F); if(z <= 0.001) return vec4(0.0);
  vec2 q = vec2(dot(d, r), dot(d, U)) / z;
  float inside = step(abs(q.x), 0.995) * step(abs(q.y), 0.93);
  vec2 cell = vec2(mod(s, 2.0), 1.0 - floor(s / 2.0));
  return vec4(textureLod(uPano, (cell + clamp(q*0.5+0.5, 0.002, 0.998)) * 0.5, 0.0).rgb, inside);
}
`;

/** Material de fachadas: array de texturas, normales en espacio de muro, ventanas nocturnas, AO y proyección de Street View. */
export function facadeMaterial(colorArray, surfArray) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, envMapIntensity: 1, shadowSide: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, worldUniforms, { tFacade: { value: colorArray }, tFacadeSurf: { value: surfArray } });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aData; attribute vec2 aUv; varying vec2 vF; varying vec2 vData; varying vec3 vWp; varying vec3 vWn;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvF = aUv; vData = aData; vWp = (modelMatrix * vec4(position, 1.0)).xyz; vWn = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        precision highp sampler2DArray;
        uniform sampler2DArray tFacade; uniform sampler2DArray tFacadeSurf; uniform float uNight; uniform vec3 uPhotoTint;
        varying vec2 vF; varying vec2 vData; varying vec3 vWp; varying vec3 vWn;
        ${GLSL_NOISE} ${GLSL_PANO}
        vec4 bsaSurf; float bsaPanoW;`)
      .replace('#include <color_fragment>', `
        float lay = floor(vData.x + 0.5);
        vec4 fc = texture(tFacade, vec3(vF, lay));
        bsaSurf = texture(tFacadeSurf, vec3(vF, lay));
        vec3 base = fc.rgb * mix(vec3(1.0), vColor.rgb, fc.a) * uPhotoTint;
        float dirt = bsaFbm(vWp.xz * 0.35 + vWp.y * 0.21) * 0.30 + bsaNoise(vec2(dot(vWp.xz, vec2(-vWn.z, vWn.x)) * 2.2, vWp.y * 0.12)) * 0.16;
        base *= 1.10 - dirt * 0.62;
        float ao = mix(0.52, 1.0, smoothstep(-0.05, 1.9, vWp.y));
        base *= ao;
        bsaPanoW = 0.0;
        if (uPanoMix > 0.001) {
          vec3 dp = vWp - uPanoPos; float dist = length(dp);
          vec4 pc = bsaPano(dp / dist);
          bsaPanoW = pc.a * uPanoMix * (1.0 - smoothstep(uPanoRange * 0.55, uPanoRange, dist)) * smoothstep(0.02, 0.22, dot(-dp / dist, vWn));
          base = mix(base, pc.rgb * 1.12, bsaPanoW);
        }
        diffuseColor.rgb = base;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(bsaSurf.z, 0.85, bsaPanoW);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.0;')
      .replace('#include <normal_fragment_maps>', `
        vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        vec3 tnV = cross(upV, normal); float tnL = length(tnV);
        tnV = tnL > 0.01 ? tnV / tnL : vec3(1.0, 0.0, 0.0); // caras horizontales: normal paralela a "arriba"
        vec3 nt = vec3(bsaSurf.xy * 2.0 - 1.0, 0.0); nt.z = sqrt(max(0.05, 1.0 - dot(nt.xy, nt.xy)));
        nt = mix(nt, vec3(0.0, 0.0, 1.0), bsaPanoW);
        normal = normalize(tnV * nt.x + upV * nt.y + normal * nt.z);`)
      .replace('#include <emissivemap_fragment>', `
        vec2 cell = vec2(floor(vF.x * 4.0), floor(vF.y * 2.0)) + floor(vData.y + 0.5) * 91.0; // semilla redondeada: la interpolación la ensucia y el hash daría ruido
        float on = step(0.60, bsaHash(cell));
        vec3 warm = mix(vec3(1.0, 0.62, 0.28), vec3(0.95, 0.90, 0.78), bsaHash(cell + 3.7));
        totalEmissiveRadiance += warm * bsaSurf.w * on * uNight * (0.42 + 0.55 * bsaHash(cell + 9.1)) * (0.30 + fc.rgb * 2.4) * (1.0 - bsaPanoW);`);
    // el vidrio refleja mucho más que el revoco
    s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor = mix(material.specularColor, vec3(0.16), bsaSurf.w * (1.0 - bsaPanoW));');
  };
  m.customProgramCacheKey = () => 'bsa-facade';
  return m;
}

/** Material de suelo: UV en metros de mundo, rotura de repetición, charcos y manchas. */
export function groundMaterial(tex, { wet = 0.35, tint = 0xffffff } = {}) {
  const m = new THREE.MeshStandardMaterial({ map: tex.map, normalMap: tex.normalMap, roughnessMap: tex.roughnessMap, color: tint, metalness: 0 });
  const isRoad = wet > 0.6 ? 1 : 0;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, worldUniforms, { uWetScale: { value: wet } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = (modelMatrix * vec4(position, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWp; uniform float uWet; uniform float uWetScale; uniform vec3 uPhotoTint; float bsaPuddle; ${GLSL_NOISE}`)
      .replace('#include <map_fragment>', `
        vec4 t0 = texture2D(map, vMapUv);
        float mixer = smoothstep(0.35, 0.65, bsaNoise(vWp.xz * 0.11));
        vec4 t1 = texture2D(map, ${isRoad ? 'vMapUv.yx * 0.73 + 0.37' : 'vMapUv + vec2(0.5, 0.25)'});
        diffuseColor *= mix(t0, t1, mixer);
        float macro = bsaFbm(vWp.xz * 0.055), micro = bsaFbm(vWp.xz * 0.9 + 40.0);
        diffuseColor.rgb *= (0.76 + macro * 0.50) * (0.90 + micro * 0.20) * mix(vec3(1.0), uPhotoTint, 0.5);
        bsaPuddle = smoothstep(0.52, 0.66, bsaFbm(vWp.xz * 0.16 + 9.0)) * uWet * uWetScale;
        float damp = uWet * uWetScale * 0.75;
        diffuseColor.rgb *= 1.0 - 0.42 * max(damp, bsaPuddle);`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness * texture2D(roughnessMap, vRoughnessMapUv).g;
        roughnessFactor = mix(roughnessFactor, 0.36, damp); roughnessFactor = mix(roughnessFactor, 0.045, bsaPuddle);`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, bsaPuddle * 0.96));');
  };
  m.customProgramCacheKey = () => `bsa-ground-${isRoad}`;
  return m;
}

/** Balanceo de hojas con el viento, para materiales instanciados de vegetación. */
export function addWind(m, amount = 0.06) {
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = worldUniforms.uTime;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <project_vertex>', `
      #ifdef USE_INSTANCING
        vec3 ip = instanceMatrix[3].xyz; float hgt = max(0.0, transformed.y - 2.0) * 0.22;
        transformed.x += sin(uTime * 1.3 + ip.x * 0.7 + transformed.y * 1.7) * ${amount.toFixed(3)} * hgt;
        transformed.z += cos(uTime * 1.1 + ip.z * 0.6 + transformed.x * 2.1) * ${amount.toFixed(3)} * hgt;
      #endif
      #include <project_vertex>`);
  };
  m.customProgramCacheKey = () => `bsa-wind-${amount}`;
  return m;
}

/** Cúpula de cielo: degradado, sol, nubes, estrellas, Collserola en el horizonte y banda de Street View. */
export function skyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      ...worldUniforms,
      uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() }, uGroundC: { value: new THREE.Color() },
      uCloudC: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uClouds: { value: 0.4 }, uSunPower: { value: 1 }, uSkyGain: { value: 1 },
    },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: /* glsl */`
      varying vec3 vD; uniform vec3 uZenith, uHorizon, uGlow, uGroundC, uCloudC, uSun; uniform float uClouds, uSunPower, uTime, uNight, uSkyGain;
      ${GLSL_NOISE} ${GLSL_PANO}
      void main(){
        vec3 d = normalize(vD); float y = d.y, s = max(0.0, dot(d, uSun));
        vec3 c = mix(uHorizon, uZenith, pow(clamp(y, 0.0, 1.0), 0.52));
        c += uGlow * (pow(s, 6.0) * 0.32 + pow(s, 40.0) * 0.45) * (1.0 - smoothstep(0.0, 0.7, y) * 0.6) * uSunPower;
        if (y > 0.0) {
          vec2 p = d.xz / (y + 0.16) * 1.15 + uTime * 0.0016;
          float n = bsaFbm(p * 1.3 + bsaFbm(p * 2.1) * 0.8);
          float k = smoothstep(1.02 - uClouds, 1.42 - uClouds, n + 0.42) * smoothstep(0.0, 0.16, y);
          vec3 cl = mix(uCloudC * 0.62, uCloudC * 1.12, smoothstep(0.35, 0.85, bsaFbm(p * 2.6 + uSun.xz))) + uGlow * pow(s, 8.0) * 0.35 * uSunPower;
          c = mix(c, cl, k * 0.80);
          vec2 g = d.xz / (y + 0.4) * 190.0; float st = step(0.9965, bsaHash(floor(g))) * smoothstep(0.42, 0.05, length(fract(g) - 0.5));
          c += st * uNight * (1.0 - k) * smoothstep(0.05, 0.4, y) * 0.9;
        }
        c += vec3(1.0, 0.93, 0.82) * smoothstep(0.99955, 0.9998, s) * 14.0 * uSunPower;
        // Serra de Collserola al noroeste, con la torre y el Tibidabo
        float az = atan(d.x, -d.z), w = exp(-pow((az + 1.05) / 0.95, 2.0));
        float ridge = w * (0.055 + 0.022 * bsaFbm(vec2(az * 9.0, 3.0)) + 0.012 * bsaNoise(vec2(az * 40.0, 1.0)));
        ridge = max(ridge, step(abs(az + 1.42), 0.0022) * 0.112);
        float mt = (1.0 - smoothstep(ridge - 0.002, ridge + 0.002, y)) * step(0.012, ridge);
        c = mix(c, mix(uHorizon * 0.58, vec3(0.16, 0.22, 0.24) * (1.0 - uNight * 0.85), 0.42), mt * 0.88);
        c = mix(c, uGroundC, smoothstep(0.0, -0.06, y));
        if (uPanoMix > 0.001 && y > -0.05) { vec4 pc = bsaPano(d); c = mix(c, pc.rgb, pc.a * uPanoMix * 0.55 * (1.0 - smoothstep(0.03, 0.16, y))); }
        gl_FragColor = vec4(c * uSkyGain, 1.0);
      }`,
  });
}

/** Postproceso "Street View Camera Match": óptica, balance de blancos y gradación por hora del día. */
export const StreetViewMatchShader = {
  uniforms: {
    tDiffuse: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uLift: { value: new THREE.Vector3() }, uGain: { value: new THREE.Vector3(1, 1, 1) },
    uSat: { value: 1 }, uContrast: { value: 1 }, uAberration: { value: 0.0009 }, uVignette: { value: 0.22 }, uGrain: { value: 0.018 }, uSharp: { value: 0.22 }, uTime: worldUniforms.uTime, uSpeed: { value: 0 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */`
    varying vec2 vUv; uniform sampler2D tDiffuse; uniform vec2 uRes; uniform vec3 uLift, uGain; uniform float uSat, uContrast, uAberration, uVignette, uGrain, uSharp, uTime, uSpeed;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 q = vUv - 0.5; float r2 = dot(q, q);
      vec2 ab = q * r2 * uAberration * 4.0;
      vec3 c = vec3(texture2D(tDiffuse, vUv + ab).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - ab).b);
      if (uSpeed > 0.01) { // desenfoque radial de velocidad: el centro (ciclista y calle al fondo) queda nítido
        float w = uSpeed * smoothstep(0.16, 0.62, length(q * vec2(1.0, 0.9))); vec3 s = c; float j = h(vUv * uRes) * 0.8;
        for (int i = 1; i <= 7; i++) s += texture2D(tDiffuse, vUv - q * w * 0.030 * (float(i) + j)).rgb;
        c = mix(c, s / 8.0, min(1.0, w * 2.5));
        // estelas de aire en los bordes
        float an = atan(q.y, q.x) * 34.0, id = floor(an), ph = fract(h(vec2(id, 3.0)) - uTime * (1.6 + h(vec2(id, 9.0)) * 1.4)), r = length(q) * 1.5;
        float st = step(0.72, h(vec2(id, 5.0))) * smoothstep(0.5, 0.0, abs(fract(an) - 0.5) * 3.2) * smoothstep(0.30, 0.0, abs(r - 0.42 - ph * 0.62)) * smoothstep(0.42, 0.85, r);
        c += st * uSpeed * uSpeed * 0.16;
      }
      vec2 px = 1.0 / uRes;
      vec3 bl = 0.25 * (texture2D(tDiffuse, vUv + vec2(px.x, 0.0)).rgb + texture2D(tDiffuse, vUv - vec2(px.x, 0.0)).rgb + texture2D(tDiffuse, vUv + vec2(0.0, px.y)).rgb + texture2D(tDiffuse, vUv - vec2(0.0, px.y)).rgb);
      c += clamp(c - bl, -0.12, 0.12) * uSharp;
      c = c * uGain + uLift * (1.0 - c);
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, uSat);
      c = (c - 0.5) * uContrast + 0.5;
      c *= 1.0 - uVignette * smoothstep(0.10, 0.62, r2);
      c += (h(vUv * uRes + fract(uTime) * 61.0) - 0.5) * uGrain;
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
};
