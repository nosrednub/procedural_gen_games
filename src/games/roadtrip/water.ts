// The water: one sheet at the water line that shows wherever the land dips under it
// (lakes, rivers, the sea). Owned by the scenery/surfaces work; land.ts places it.
//
// Painted, not glassy: the sky's colours mirrored in it (the overhead blue when
// you look down, the horizon's haze at a glance), rippled by the wind (bigger
// waves and white crests on the coast), the sun's road of glints and sparkles,
// rain rings when it rains, ice and snow in a deep winter. Close by it is
// see-through: the lake bed shows (the ground shader paints the shallows,
// caustics, depths and the foam at the shore); further off it closes into a
// mirror.
import * as THREE from 'three';
import type { DecorCtx } from './decor';
import type { CarView } from './land';
import { env } from './env';
import { NOISE_GLSL } from './ground-shade';
import { floraU } from './flora-mat';

export const waterU = {
  uTime: { value: 0 },
  /** Wrapped world offset of the sheet's centre (the car), so the pattern stays fixed in the world. */
  uOrigin: { value: new THREE.Vector2() },
  uTop: { value: new THREE.Color(0.35, 0.5, 0.75) },
  uHor: { value: new THREE.Color(0.85, 0.88, 0.9) },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunCol: { value: new THREE.Color(1, 0.9, 0.7) },
  uLight: { value: new THREE.Color(1, 1, 1) },
  /** 0..1 how rough: wind, plus the sea's swell on the coast. */
  uRough: { value: 0.3 },
  uCoast: { value: 0 },
  uRain: { value: 0 },
  uIce: { value: 0 },
  uSnow: { value: 0 },
  uNight: { value: 0 },
  uWindDir: floraU.uWindDir,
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
  uniform vec3 uTop, uHor, uSunDir, uSunCol, uLight;
  uniform vec2 uWindDir;
  varying vec3 vScene;
  varying vec2 vW;
  #include <fog_pars_fragment>
  ${NOISE_GLSL}
  // Value noise with its gradient (for ripple normals).
  vec3 gnd(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    vec2 du = 6.0 * f * (1.0 - f);
    float a = gh(i), b = gh(i + vec2(1, 0)), c = gh(i + vec2(0, 1)), d = gh(i + vec2(1, 1));
    return vec3(a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y,
                du * vec2(b - a + (a - b - c + d) * u.y, c - a + (a - b - c + d) * u.x));
  }
  vec3 sky(vec3 r) {
    float h = clamp(r.y, 0.0, 1.0);
    vec3 c = mix(uHor, uTop, pow(h, 0.5));
    // Soft clouds mirrored in it, drifting.
    vec2 cp = r.xz / (r.y + 0.08) * 0.9 + vec2(uTime * 0.004, uTime * 0.0015);
    float cl = smoothstep(0.55, 0.85, gn(cp * 1.1) * 0.65 + gn(cp * 2.3) * 0.35);
    c = mix(c, mix(uHor, vec3(1.0), 0.35) * (1.0 - uNight * 0.8), cl * 0.5 * smoothstep(0.02, 0.2, h));
    return c;
  }
  void main() {
    vec3 toCam = cameraPosition - vScene;
    float dist = length(toCam);
    vec3 V = toCam / dist;
    vec2 p = vW;
    vec2 fw = fwidth(p);
    float px = max(fw.x, fw.y);
    float fine = 1.0 - smoothstep(0.05, 0.3, px);
    float midd = 1.0 - smoothstep(0.3, 2.5, px);
    vec2 wd = uWindDir;
    float t = uTime;

    // ---- Ripples: three layers drifting downwind, finer ones fading with distance ----
    vec3 r1 = gnd(p * vec2(0.35, 0.9) + wd * t * 0.25);
    vec3 r2 = gnd(p * 1.1 + vec2(wd.y, -wd.x) * t * 0.4 + 7.0);
    vec3 r3 = gnd(p * 3.1 + wd * t * 0.9 + 3.0);
    vec2 g = r1.yz * 0.6 * midd + r2.yz * 0.35 * midd + r3.yz * 0.2 * fine;
    float amp = 0.1 + uRough * 0.38;
    // The sea: long swells rolling in, with white crests.
    float swellPh = dot(p, wd) * 0.12 - t * 1.1 + gn(p * 0.02) * 4.0;
    g += wd * cos(swellPh) * 0.5 * uCoast;
    // Rain: rings spreading from every drop.
    if (uRain > 0.01) {
      vec2 cell = floor(p * 1.4);
      vec2 f = fract(p * 1.4) - 0.5;
      float h = gh(cell);
      float age = fract(t * 0.9 + h * 7.0);
      vec2 o = vec2(gh(cell + 3.1), gh(cell + 5.7)) - 0.5;
      float rr = length(f - o * 0.5);
      float ring = (1.0 - smoothstep(0.0, 0.05, abs(rr - age * 0.45))) * (1.0 - age) * step(h, uRain * 0.85);
      g += normalize(f - o * 0.5 + 1e-4) * ring * 1.5 * fine;
    }
    float ice = uIce;
    g *= amp * (1.0 - ice);
    vec3 n = normalize(vec3(-g.x, 1.0, -g.y));

    // ---- Colour: deep water below, the sky mirrored above it ----
    float ndv = max(dot(n, V), 0.0);
    float fres = mix(0.18, 1.0, pow(1.0 - ndv, 3.0));
    vec3 R = reflect(-V, n);
    R.y = abs(R.y);
    vec3 refl = sky(R);
    // The far shore mirrored low in the water: its trees and hills, dark and soft, broken by the ripples
    // (lakes and rivers; the open sea has no far shore).
    float shoreR = (1.0 - smoothstep(0.03, 0.075, R.y + (gn(p * vec2(0.05, 0.4)) - 0.5) * 0.02)) * smoothstep(120.0, 300.0, dist) * (1.0 - uCoast);
    vec3 shoreC = mix(vec3(0.035, 0.055, 0.025) * uLight * 1.6, uHor, 0.16);
    refl = mix(refl, shoreC, shoreR * 0.85);
    vec3 deep = vec3(0.045, 0.12, 0.16) * uLight;
    // A greener, lighter body where the swell lifts the water (the sea).
    deep = mix(deep, vec3(0.08, 0.2, 0.2) * uLight, uCoast * 0.4 * (0.5 + 0.5 * sin(swellPh)));
    vec3 col = mix(deep, refl, fres);
    // Ripple faces turned toward us show the darker water; crests catch more sky.
    col *= 0.9 + 0.2 * clamp(0.5 + dot(g, normalize(V.xz + 1e-4)) * 3.0, 0.0, 1.0) * midd + 0.1 * (1.0 - midd);

    // Banded, like paint: the mirrored colour steps rather than smearing.
    vec2 sp = floor(gl_FragCoord.xy);
    float bay = mod(sp.x + sp.y * 2.0, 4.0) / 4.0 - 0.375;
    float lum = dot(col, vec3(0.33));
    col *= (floor(lum * 14.0 + bay + 0.5) / 14.0) / max(lum, 1e-3);

    // ---- The sun on the water: a road of glints, and sparkles winking in it ----
    float sd = max(dot(R, uSunDir), 0.0);
    float glint = pow(sd, 260.0) * 3.0 + pow(sd, 30.0) * 0.18;
    vec2 sc = floor(p * vec2(2.6, 2.6));
    float tw = gh(sc + floor(t * 3.0 + gh(sc) * 9.0));
    float spark = step(0.93, tw) * smoothstep(0.86, 0.985, sd) * (0.6 + midd);
    col += uSunCol * (glint + spark * 1.6) * (1.0 - ice * 0.7);

    // White crests: on the coast's swells and wherever the wind is strong.
    float crest = smoothstep(0.86, 1.0, sin(swellPh)) * uCoast * smoothstep(0.45, 0.75, gn(p * 0.6 + t * 0.2));
    crest += smoothstep(0.82, 0.95, gn(p * 0.5 + wd * t * 0.6)) * smoothstep(0.55, 0.95, uRough) * 0.6;
    col = mix(col, vec3(0.9, 0.93, 0.95) * uLight, clamp(crest, 0.0, 1.0) * 0.85 * midd);

    // ---- Ice in a deep winter: pale, cracked, snow drifted on it ----
    if (ice > 0.0) {
      float crack = 1.0 - smoothstep(0.0, 0.04, abs(gn(p * 0.4) - 0.5)) * 0.6 - (1.0 - smoothstep(0.0, 0.03, abs(gn(p * 1.3 + 9.0) - 0.5))) * 0.3 * fine;
      vec3 iceCol = mix(vec3(0.62, 0.74, 0.8), vec3(0.85, 0.9, 0.94), gn(p * 0.15)) * uLight * crack;
      iceCol = mix(iceCol, mix(uHor, uTop, 0.3) * 1.05, fres * 0.35);
      float drift = smoothstep(0.45, 0.7, gn(p * 0.08 + 3.0) * 0.7 + gn(p * 0.9) * 0.3) * uSnow;
      iceCol = mix(iceCol, vec3(0.92, 0.94, 1.0) * uLight * 1.05, drift);
      col = mix(col, iceCol, ice);
    }

    // See-through near by (the ground shader paints the bed), closing into a mirror further off.
    float alpha = clamp(max(fres * 1.15, smoothstep(12.0, 160.0, dist)), 0.42, 1.0);
    alpha = mix(alpha, 1.0, max(ice, uCoast * 0.3));
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

/** The water's material. Its uniforms (waterU) are set each frame by updateWater. */
export function makeWater(): THREE.Material {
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
