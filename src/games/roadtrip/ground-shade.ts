// How the ground is painted: the texture laid over the land's vertex colours.
// Owned by the scenery/surfaces work; land.ts only applies it.
//
// Up close: a painterly grass texture of short strokes in clumps, dithered into
// a few tones so it reads as pixel painting and meets the tufts standing on it.
// Across the fields: long soft patches of warmer and cooler green, and the wind
// waves (bright bands where gusts bend the grass) rolling over them. The year
// tints whatever is green (fresh in spring, gold in autumn, dun in winter) and
// snow settles on the flatter ground. Under the water line the ground becomes
// the lake bed (pale shallows, caustics, dark depths) with foam lapping at the
// shore; the water sheet over it is see-through close by (water.ts).
import * as THREE from 'three';
import { floraU, WIND_GLSL } from './flora-mat';
import { WATER } from './route';

/** Frame values for the ground (set by scenery's update). The time and wind are the plants' own. */
export const groundU = {
  uTime: floraU.uTime,
  uWind: floraU.uWind,
  uWindDir: floraU.uWindDir,
  uWindPhase: floraU.uWindPhase,
  uSeason: { value: 1.3 },
  uSnow: { value: 0 },
  uWet: { value: 0 },
};

/** Periodic hash and value noise: periodic every 4096 m, so world coordinates never lose precision in them. */
export const NOISE_GLSL = /* glsl */ `
  float gh(vec2 p) { p = mod(p, 4096.0); p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
  float gn(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(gh(i), gh(i + vec2(1, 0)), f.x), mix(gh(i + vec2(0, 1)), gh(i + vec2(1, 1)), f.x), f.y);
  }`;

const FRAG = /* glsl */ `
{
  float dd = length(vViewPosition);
  vec2 p = mod(vWorld.xz, 4096.0);
  // How much fine detail this pixel can carry before it would shimmer.
  vec2 fw = fwidth(vWorld.xz);
  float px = max(fw.x, fw.y);
  float fine = 1.0 - smoothstep(0.06, 0.22, px);
  float mid = 1.0 - smoothstep(0.4, 1.6, px);
  vec3 col = diffuseColor.rgb;
  float lum = dot(col, vec3(0.3, 0.59, 0.11));
  // Greenness: how much of this ground is growing (sand, rock and earth aren't).
  // (Colours here are linear: a mid green is about 0.1.)
  float green = clamp((col.g - max(col.r * 0.88, col.b * 1.05)) * 16.0 + 0.35, 0.0, 1.0) * smoothstep(0.008, 0.04, lum);

  // ---- The painted grass: clumps, then strokes in them, then single blades ----
  float clump = gn(p * 0.55 + 3.0);
  float tuft = gh(floor(p * vec2(3.2, 3.2) + floor(clump * 3.0) * 17.0));
  float blade = gh(floor(p * vec2(9.0, 7.0)));
  float field = gn(p * 0.045 + 11.0) * 0.6 + gn(p * 0.011 + 5.0) * 0.4;
  float bright = 0.9 + (field - 0.5) * 0.3;
  bright += (clump - 0.5) * 0.26 * mid;
  bright += (tuft - 0.5) * 0.2 * fine * (0.4 + green * 0.6);
  bright += (blade - 0.5) * 0.12 * fine * green;
  // Long warm bands across the fields (the light lying on them).
  float band = gn(p * vec2(0.03, 0.011) + 11.0);
  vec3 warm = vec3(1.18, 1.08, 0.82);
  col = mix(col, col * warm, smoothstep(0.55, 0.75, band) * 0.5);
  // Patches leaning yellow-green or blue-green, so a field is never one flat colour.
  float hue = gn(p * 0.02 + 40.0);
  col *= mix(vec3(1.0), mix(vec3(0.93, 1.02, 1.04), vec3(1.07, 1.03, 0.88), hue), green);

  // ---- The year ----
  float s = mod(uSeason, 4.0);
  float wSpring = max(0.0, 1.0 - min(abs(s - 0.0), abs(s - 4.0)));
  float wSummer = max(0.0, 1.0 - abs(s - 1.0));
  float wAutumn = max(0.0, 1.0 - abs(s - 2.0));
  float wWinter = max(0.0, 1.0 - abs(s - 3.0));
  vec3 tint = wSpring * vec3(0.9, 1.1, 0.8) + wSummer * vec3(1.0) + wAutumn * vec3(1.32, 1.0, 0.55) + wWinter * vec3(1.0, 0.94, 0.8);
  vec3 seasoned = col * tint;
  // Winter grass is dun and pale.
  seasoned = mix(seasoned, vec3(dot(seasoned, vec3(0.33))) * vec3(1.1, 1.0, 0.82), wWinter * 0.5 + wAutumn * 0.2);
  col = mix(col, seasoned, green);

  // ---- Wind waves: gusts bend the grass, showing its paler side ----
  float gust = windWave(vWorld.xz) * green * (1.0 - smoothstep(300.0, 900.0, dd));
  bright += gust * 0.13;

  // Dither the brightness into a few steps, like paint laid in strokes.
  vec2 sp = floor(gl_FragCoord.xy);
  float bay = mod(sp.x + sp.y * 2.0, 4.0) / 4.0 - 0.375;
  float steps = 9.0;
  bright = floor(bright * steps + bay * fine + 0.5) / steps;
  col *= bright;

  // Wet ground is darker and richer.
  col *= 1.0 - uWet * 0.22;

  // ---- Snow on the flatter ground, patchy while thin ----
  float flatG = smoothstep(0.3, 0.62, vWN.y);
  // Drifts in soft, rounded patches (two rotated layers, so no grid shows), grass poking through.
  vec2 pr = mat2(0.8, -0.6, 0.6, 0.8) * p;
  float patchG = gn(pr * 0.21 + 7.0) * 0.45 + gn(p * vec2(0.37, 0.53) + 3.0) * 0.25 + gn(pr * 1.9) * 0.18 + blade * 0.12 * fine;
  float snow = flatG * smoothstep(patchG - 0.04, patchG + 0.04, uSnow * 1.2 - 0.05) * step(${WATER.toFixed(2)} + 0.05, vWorld.y);
  vec3 snowCol = vec3(0.93, 0.94, 0.97) * (0.93 + (clump - 0.5) * 0.1 * mid);
  col = mix(col, snowCol, snow);

  // ---- Shore and lake bed ----
  float depth = ${WATER.toFixed(2)} - vWorld.y;
  float lap = sin(uTime * 1.1 + gn(p * 0.2) * 8.0) * 0.07;
  if (depth > -0.6) {
    // Wet sand darkens just above the water line.
    col *= 1.0 - smoothstep(-0.6, -0.05, depth) * 0.28;
    if (depth > 0.0) {
      vec3 shallow = col * vec3(0.72, 0.86, 0.82);
      vec3 deep = vec3(0.035, 0.09, 0.12);
      col = mix(shallow, deep, smoothstep(0.0, 3.2, depth));
      // Caustics in the shallows: bright shifting lines of sunlight on the bed.
      float c1 = gn(p * 1.3 + vec2(uTime * 0.21, uTime * 0.13));
      float c2 = gn(p * 1.7 - vec2(uTime * 0.17, -uTime * 0.11) + 5.0);
      float ca = pow(1.0 - abs(c1 - c2) * 2.0, 10.0);
      col += vec3(0.32, 0.36, 0.3) * ca * (1.0 - smoothstep(0.1, 1.8, depth)) * fine;
    }
    // Foam lapping at the edge.
    float edgeD = abs(depth + lap);
    float foam = (1.0 - smoothstep(0.0, 0.09, edgeD)) * smoothstep(0.35, 0.65, gn(p * vec2(2.5, 2.5) + uTime * 0.3));
    col = mix(col, vec3(0.92, 0.95, 0.96), foam * 0.85);
  }
  diffuseColor.rgb = col;
}`;

export /**
 * The ground's painted look: texture fixed in the world, strong up close and
 * fading with distance so far fields stay calm.
 */
function paintedGround(m: THREE.MeshLambertMaterial): THREE.MeshLambertMaterial {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, groundU);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;\nvarying vec3 vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = position;\nvWN = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWorld;
        varying vec3 vWN;
        uniform float uTime, uWind, uSeason, uSnow, uWet, uWindPhase;
        uniform vec2 uWindDir;
        ${NOISE_GLSL}
        ${WIND_GLSL}`,
      )
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAG}`);
  };
  m.customProgramCacheKey = () => 'painted-ground-' + (m.polygonOffset ? 'far' : 'near');
  return m;
}
