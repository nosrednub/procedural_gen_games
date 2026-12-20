// The water: one sheet at the water line that shows wherever the land dips under it
// (lakes, rivers, the sea). Owned by the scenery/surfaces work; land.ts places it.
//
// Real water is barely reflective looking straight down (2%) and a mirror at a
// glance, so this sheet only carries the reflection: the sky's own colours (the
// same function the dome and the haze use, fog.ts), the far shore low in it,
// the sun's road of sharp glints. Its alpha is the Fresnel term, so close by
// you see into the water: the ground shader paints the bed and absorbs its
// light along the path through the water (clear green shallows, blue-black
// depths), with caustics on the bed and lacy foam at the shore. The surface is
// rippled by a tiling wave-slope texture made at load (sums of sine waves
// with whole-number frequencies, so it repeats seamlessly), sampled four times
// at different scales, turns and drifts so no repeat shows; long swells and
// lacy white crests on the coast; rain rings when it rains; ice and snow in a
// deep winter.
import * as THREE from 'three';
import './fog';
import type { DecorCtx } from './decor';
import type { CarView } from './land';
import { env } from './env';
import { NOISE_GLSL } from './ground-shade';
import { floraU } from './flora-mat';
import { RNG } from '../../engine/rng';

/** A tiling texture of wave slopes (rg, 0.5 = flat) and height (b), 256 square. */
function waveTexture(): THREE.DataTexture {
  const N = 256;
  const r = new RNG(9137);
  const waves: [number, number, number, number][] = [];
  for (let k = 0; k < 40; k++) {
    let kx = 0;
    let ky = 0;
    while (kx === 0 && ky === 0) {
      kx = Math.round((r.next() * 2 - 1) * 12);
      ky = Math.round((r.next() * 2 - 1) * 12);
    }
    const km = Math.hypot(kx, ky);
    waves.push([kx, ky, 1 / km ** 1.6, r.next() * Math.PI * 2]);
  }
  const hx = new Float32Array(N * N);
  const hy = new Float32Array(N * N);
  const h = new Float32Array(N * N);
  let mx = 0;
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      let a = 0;
      let dx = 0;
      let dy = 0;
      for (const [kx, ky, am, ph] of waves) {
        const th = (2 * Math.PI * (kx * i + ky * j)) / N + ph;
        // Sharper crests than a sine (a touch of trochoid): ridges thin, troughs wide.
        const sn = Math.sin(th);
        const cs = Math.cos(th);
        a += am * sn;
        dx += am * cs * kx;
        dy += am * cs * ky;
      }
      const o = j * N + i;
      hx[o] = dx;
      hy[o] = dy;
      h[o] = a;
      mx = Math.max(mx, Math.abs(dx), Math.abs(dy));
    }
  let hm = 0;
  for (let o = 0; o < N * N; o++) hm = Math.max(hm, Math.abs(h[o]));
  const data = new Uint8Array(N * N * 4);
  for (let o = 0; o < N * N; o++) {
    data[o * 4] = Math.round((hx[o] / mx) * 127 + 128);
    data[o * 4 + 1] = Math.round((hy[o] / mx) * 127 + 128);
    data[o * 4 + 2] = Math.round((h[o] / hm) * 127 + 128);
    data[o * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(data, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

export const waterU = {
  uTime: { value: 0 },
  /** Wrapped world offset of the sheet's centre (the car), so the pattern stays fixed in the world. */
  uOrigin: { value: new THREE.Vector2() },
  uTop: { value: new THREE.Color(0.35, 0.5, 0.75) },
  uHor: { value: new THREE.Color(0.85, 0.88, 0.9) },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  /** The sun's colour for soft sparkles (river current shares it; keep its scale). */
  uSunCol: { value: new THREE.Color(1, 0.9, 0.7) },
  /** The sun's full light, for the sharp glints (bright, past white). */
  uGlint: { value: new THREE.Color(1, 0.9, 0.7) },
  uLight: { value: new THREE.Color(1, 1, 1) },
  /** 0..1 how rough: wind, plus the sea's swell on the coast. */
  uRough: { value: 0.3 },
  uCoast: { value: 0 },
  uRain: { value: 0 },
  uIce: { value: 0 },
  uSnow: { value: 0 },
  uNight: { value: 0 },
  uWindDir: floraU.uWindDir,
  uWaves: { value: null as THREE.Texture | null },
};

const VERT = /* glsl */ `
  varying vec3 vScene;
  varying vec2 vW;
  uniform vec2 uOrigin;
  #include <fog_pars_vertex>
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vScene = wp.xyz;
    // World xz (wrapped): the sheet's local position plus where its centre is.
    vW = position.xz + uOrigin;
    vec4 mvPosition = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

const FRAG = /* glsl */ `
  uniform float uTime, uRough, uCoast, uRain, uIce, uSnow, uNight;
  uniform vec3 uTop, uHor, uSunDir, uSunCol, uGlint, uLight;
  uniform vec2 uWindDir;
  uniform sampler2D uWaves;
  varying vec3 vScene;
  varying vec2 vW;
  #include <fog_pars_fragment>
  ${NOISE_GLSL}
  vec3 skyIn(vec3 r) {
    vec3 c;
    #ifdef USE_FOG
      c = fogAtmo[7].y > 0.0 ? atmoSky(r) : mix(uHor, uTop, pow(clamp(r.y, 0.0, 1.0), 0.5));
    #else
      c = mix(uHor, uTop, pow(clamp(r.y, 0.0, 1.0), 0.5));
    #endif
    float h = clamp(r.y, 0.0, 1.0);
    // Soft clouds mirrored in it, drifting.
    vec2 cp = r.xz / (r.y + 0.08) * 0.9 + vec2(uTime * 0.004, uTime * 0.0015);
    float cl = smoothstep(0.55, 0.85, gn(cp * 1.1) * 0.65 + gn(cp * 2.3) * 0.35);
    c = mix(c, mix(uHor, vec3(1.0), 0.35) * (1.0 - uNight * 0.8), cl * 0.45 * smoothstep(0.02, 0.2, h));
    return c;
  }
  float foamLace(vec2 p, float amt) {
    float c = gn(p * 1.7) * 0.5 + gn(p * 4.1 + 3.0) * 0.3 + gn(p * 9.3 + 7.0) * 0.2;
    return smoothstep(0.0, 0.25, amt * 1.15 - (1.0 - c));
  }
  void main() {
    vec3 toCam = cameraPosition - vScene;
    float dist = length(toCam);
    vec3 V = toCam / dist;
    vec2 p = vW;
    vec2 fw = fwidth(p);
    float px = max(fw.x, fw.y);
    float fine = 1.0 - smoothstep(0.04, 0.3, px);
    float midd = 1.0 - smoothstep(0.3, 3.0, px);
    vec2 wd = uWindDir;
    float t = uTime;

    // ---- Waves: four samples of the slope texture, each its own scale, turn and drift ----
    mat2 toWind = mat2(wd.x, -wd.y, wd.y, wd.x);
    mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
    vec2 q = toWind * p;
    vec2 a = texture2D(uWaves, q / vec2(21.0, 13.0) + t * vec2(0.022, -0.004)).xy - 0.5;
    vec2 b = rot * (texture2D(uWaves, rot * q / vec2(6.8, 3.1) + t * vec2(-0.03, 0.034)).xy - 0.5);
    vec2 c = rot * rot * (texture2D(uWaves, rot * rot * q / vec2(1.9, 2.6) + t * vec2(0.05, 0.07)).xy - 0.5);
    vec2 f = texture2D(uWaves, q / vec2(180.0, 210.0) + t * vec2(0.0007, 0.0003)).xy - 0.5;
    vec2 g = a * 0.5 + b * 0.55 * (0.4 + 0.6 * midd) + c * 0.5 * (0.25 + 0.75 * fine) + f * 0.45;
    g = g * toWind;
    float amp = 0.18 + uRough * 0.6;
    // The sea: long swells rolling in.
    float swellPh = dot(p, wd) * 0.12 - t * 1.1 + gn(p * 0.02) * 4.0;
    g += wd * cos(swellPh) * 0.35 * uCoast;
    // Rain: rings spreading from every drop.
    if (uRain > 0.01) {
      vec2 cell = floor(p * 1.4);
      vec2 fr = fract(p * 1.4) - 0.5;
      float h = gh(cell);
      float age = fract(t * 0.9 + h * 7.0);
      vec2 o = vec2(gh(cell + 3.1), gh(cell + 5.7)) - 0.5;
      float rr = length(fr - o * 0.5);
      float ring = (1.0 - smoothstep(0.0, 0.05, abs(rr - age * 0.45))) * (1.0 - age) * step(h, uRain * 0.85);
      g += normalize(fr - o * 0.5 + 1e-4) * ring * 0.8 * fine;
    }
    float ice = uIce;
    g *= amp * (1.0 - ice);
    vec3 n = normalize(vec3(-g.x, 1.0, -g.y));

    // ---- Reflection, weighted by Fresnel (about 2% straight down, a mirror at a glance) ----
    float ndv = max(dot(n, V), 0.0);
    float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
    vec3 R = reflect(-V, n);
    R.y = abs(R.y);
    vec3 refl = skyIn(R);
    // The far shore mirrored low in the water (lakes and rivers; the open sea has none):
    // its dark trees and hills, hazed by the same air as the shore itself, broken by the ripples.
    float shoreR = (1.0 - smoothstep(0.015, 0.06, R.y + (gn(p * vec2(0.05, 0.4)) - 0.5) * 0.015 + (f.x) * 0.02)) * smoothstep(60.0, 220.0, dist) * (1.0 - uCoast);
    vec3 shoreC = mix(vec3(0.03, 0.045, 0.022) * uLight * 1.6, skyIn(vec3(R.x, 0.0, R.z)), 0.45);
    refl = mix(refl, shoreC, shoreR * 0.85);

    // ---- The sun on the water: a narrow, bright road of glints, sparkles winking in it ----
    float sd = max(dot(R, uSunDir), 0.0);
    vec3 glint = uGlint * (pow(sd, 380.0) * 6.0 + pow(sd, 60.0) * 0.08);
    vec2 sc = floor(p * 3.0);
    float tw = gh(sc + floor(t * 4.0 + gh(sc) * 9.0));
    float spark = step(0.92, tw) * smoothstep(0.9, 0.99, sd) * fine;
    glint += uGlint * spark * 1.5;
    glint *= (1.0 - ice * 0.7) * smoothstep(-0.02, 0.06, uSunDir.y);

    // ---- Foam: lacy white crests on the coast's swells and in a strong wind ----
    float crest = smoothstep(0.8, 1.0, sin(swellPh)) * uCoast * 0.9;
    crest += smoothstep(0.62, 0.95, gn(p * 0.4 + wd * t * 0.5)) * smoothstep(0.45, 0.95, uRough) * 0.6;
    float foam = foamLace(p * 1.3 + wd * t * 0.3, crest) * midd;
    vec3 foamC = vec3(0.85, 0.88, 0.9) * uLight;

    // Out: reflection and glints over the bed (the ground draws the bed seen through the water).
    float gl = min(dot(glint, vec3(0.33)), 1.0);
    float alpha = clamp(fres + gl + foam, 0.0, 1.0);
    vec3 col = (refl * fres + glint + foamC * foam) / max(alpha, 1e-3);

    // ---- Ice in a deep winter: pale, cracked, snow drifted on it ----
    if (ice > 0.0) {
      float crack = 1.0 - smoothstep(0.0, 0.04, abs(gn(p * 0.4) - 0.5)) * 0.6 - (1.0 - smoothstep(0.0, 0.03, abs(gn(p * 1.3 + 9.0) - 0.5))) * 0.3 * fine;
      vec3 iceCol = mix(vec3(0.62, 0.74, 0.8), vec3(0.85, 0.9, 0.94), gn(p * 0.15)) * uLight * crack;
      iceCol = mix(iceCol, refl, fres * 0.5);
      float drift = smoothstep(0.45, 0.7, gn(p * 0.08 + 3.0) * 0.7 + gn(p * 0.9) * 0.3) * uSnow;
      iceCol = mix(iceCol, vec3(0.92, 0.94, 1.0) * uLight * 1.05, drift);
      col = mix(col, iceCol, ice);
      alpha = mix(alpha, 1.0, ice);
    }

    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

/** The water's material. Its uniforms (waterU) are set each frame by updateWater. */
export function makeWater(): THREE.Material {
  if (!waterU.uWaves.value) waterU.uWaves.value = waveTexture();
  return new THREE.ShaderMaterial({
    uniforms: Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.fog), waterU),
    vertexShader: VERT,
    fragmentShader: FRAG,
    fog: true,
    transparent: true,
    depthWrite: true,
  });
}

let top: THREE.Color | null = null;
let looked = false;
const sunDir = new THREE.Vector3();

/** Set the water's frame values from the sky, the sun and the weather. */
export function updateWater(c: DecorCtx, car: CarView, t: number, sun: THREE.DirectionalLight | null, amb: THREE.AmbientLight | null): void {
  const U = waterU;
  U.uTime.value = t;
  // The sheet follows the car (land.ts), so its centre is the car's position.
  const wx = c.land.water.position.x;
  const wz = c.land.water.position.z;
  U.uOrigin.value.set(((wx % 4096) + 4096) % 4096, ((wz % 4096) + 4096) % 4096);
  // The sky: its overhead colour from the dome (if it can be found), the horizon from the haze.
  if (!looked) {
    looked = true;
    c.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
      if (m && (m as THREE.ShaderMaterial).isShaderMaterial && m.uniforms?.top?.value?.isColor && m.uniforms?.hor) top = m.uniforms.top.value as THREE.Color;
    });
  }
  const fog = c.scene.fog as THREE.Fog | null;
  if (fog) U.uHor.value.copy(fog.color);
  if (top) U.uTop.value.copy(top);
  else U.uTop.value.copy(U.uHor.value).multiplyScalar(0.7);
  if (sun && amb) {
    sunDir.copy(sun.position).sub(sun.target.position).normalize();
    U.uSunDir.value.copy(sunDir);
    // The glint is the sun's own colour (keys are in Lambert units); the moon's is faint and cold.
    U.uSunCol.value.copy(sun.color).multiplyScalar(0.32 * Math.max(sunDir.y, 0.35));
    U.uGlint.value.copy(sun.color).multiplyScalar(0.55);
    const k = Math.max(sunDir.y, 0.35) * 0.85;
    U.uLight.value.setRGB((amb.color.r + sun.color.r * k) / Math.PI, (amb.color.g + sun.color.g * k) / Math.PI, (amb.color.b + sun.color.b * k) / Math.PI);
  }
  U.uNight.value = car.night;
  const coast = c.route.amount(Math.max(0, car.s), 'coast');
  U.uCoast.value = coast;
  U.uRough.value = Math.min(1, env.wind * 0.8 + coast * 0.35 + env.rain * 0.2);
  U.uRain.value = env.rain;
  // Ice only in the heart of winter, when snow lies.
  const s = ((env.season % 4) + 4) % 4;
  const winter = Math.max(0, 1 - Math.abs(s - 3));
  U.uIce.value = Math.min(1, Math.max(0, (winter - 0.55) / 0.3) * Math.max(0, (env.snowCover - 0.35) / 0.4)) * (1 - coast);
  U.uSnow.value = env.snowCover;
  // The wind's direction is the plants' (flora-mat.ts), turned in scenery.
}
