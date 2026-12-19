// More bridge materials, painted in the shader like the steel and concrete in
// crossings-paint.ts: dry-laid and mortared stone (courses, mossy at the water),
// weathered timber (grain, silver where it's old), a dark opening for culverts.
// Faces carry the kind in uv.y (kind * 2 + 0..1); the pattern comes from the
// position in the bridge's own frame, so it stays put as strips come and go.
import * as THREE from 'three';
import { COMMON, withLocal } from './crossings-paint';
import { WATER } from './route';

/** Stone kinds: 0 wall, 1 dressed ring and coping (paler), 2 riprap (rough, dark). */
export const S = { wall: 0, ring: 1, rip: 2 } as const;
/** Timber kinds: 0 beam/post, 1 deck planks. */
export const T = { beam: 0, plank: 1 } as const;

const STONE_FRAG = /* glsl */ `
  {
    float kind = floor(vSt.y * 0.5 + 1e-3);
    vec2 p = vec2(vL.x + vL.z, vL.y);
    float ch = kind == 1.0 ? 0.3 : kind == 2.0 ? 0.62 : 0.36;
    float row = floor(p.y / ch);
    float rh = bh(vec2(row, 3.0));
    float wd = (kind == 2.0 ? 0.9 : 0.55) + rh * (kind == 2.0 ? 0.9 : 0.7);
    float px = p.x + rh * 9.0 + (kind == 2.0 ? bn(vec2(p.x * 0.7, row)) * 0.5 : 0.0);
    float col = floor(px / wd);
    float sv = bh(vec2(col, row + 11.0));
    vec3 base = kind == 1.0 ? uStone * vec3(1.12, 1.1, 1.04) : kind == 2.0 ? uStone * vec3(0.78, 0.76, 0.72) : uStone;
    vec3 c = base * (0.72 + 0.5 * sv);
    // Warm and cool stones, and the grain inside each.
    c = mix(c, c * vec3(1.12, 1.0, 0.86), step(0.7, bh(vec2(col + 4.0, row))));
    c *= 0.9 + 0.2 * bn(p * vec2(6.0, 8.0) + sv * 9.0);
    // Mortar between the stones: dark lines, the courses straighter than the joints.
    float fx = fract(px / wd);
    float fy = fract(p.y / ch);
    float mort = max(1.0 - smoothstep(0.0, 0.07, min(fx, 1.0 - fx) * wd), 1.0 - smoothstep(0.0, 0.07, min(fy, 1.0 - fy) * ch));
    c = mix(c, c * 0.42, mort * (kind == 2.0 ? 0.7 : 0.85));
    // A lit top edge on each stone, a shaded bottom: the pixel-art relief.
    c *= 1.0 + 0.14 * smoothstep(0.82, 0.95, fy) - 0.16 * (1.0 - smoothstep(0.05, 0.2, fy));
    // Stains running down from the coping, lichen, then green at the water.
    c *= 1.0 - 0.3 * smoothstep(0.55, 0.9, bn(vec2(p.x * 2.2, p.y * 0.18 + 5.0)));
    c = mix(c, c * vec3(0.8, 0.95, 0.5), 0.5 * smoothstep(0.62, 0.8, bn(p * 1.6 + 20.0)));
    float wet = smoothstep(${(WATER + 1.6).toFixed(2)}, ${(WATER + 0.2).toFixed(2)}, vL.y);
    c = mix(c, c * vec3(0.46, 0.58, 0.4), wet);
    diffuseColor.rgb *= c;
  }`;

const WOOD_FRAG = /* glsl */ `
  {
    float kind = floor(vSt.y * 0.5 + 1e-3);
    float v = clamp(vSt.y - kind * 2.0, 0.0, 1.0);
    float u = vSt.x;
    // Grain runs along the member; the old wood goes silver-grey, the new stays brown.
    float g = bn(vec2(u * 2.0, v * 14.0 + vL.y * 3.0 + vL.z * 3.0));
    float g2 = bn(vec2(u * 11.0, v * 40.0 + vL.x));
    float age = smoothstep(0.25, 0.75, bn(vec2(vL.x * 0.35 + vL.z * 0.35, vL.y * 0.5 + 2.0)));
    vec3 c = mix(uWood, uWood * vec3(1.35, 1.28, 1.2) + vec3(0.06), age * 0.8);
    c *= 0.74 + 0.4 * g + 0.14 * (g2 - 0.5);
    // Cracks and knots.
    c *= 1.0 - 0.45 * smoothstep(0.88, 0.96, g2) * step(0.5, bh(floor(vec2(u * 3.0, v * 6.0))));
    // Dark outline, wet and mossy where it meets the water.
    float e = min(v, 1.0 - v);
    c *= mix(0.62, 1.0, smoothstep(0.0, 0.1, e));
    if (kind == 1.0) {
      float pl = abs(fract(vL.z / 0.2) - 0.5) * 0.2;
      c *= mix(0.55, 1.0, smoothstep(0.0, 0.008, pl - 0.0));
    }
    float wet = smoothstep(${(WATER + 1.2).toFixed(2)}, ${(WATER + 0.1).toFixed(2)}, vL.y);
    c = mix(c, c * vec3(0.5, 0.58, 0.42), wet);
    diffuseColor.rgb *= c;
  }`;

function make(frag: string, uniforms: Record<string, THREE.Color>, key: string): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  m.onBeforeCompile = (sh) => {
    let decl = '';
    for (const [k, v] of Object.entries(uniforms)) {
      sh.uniforms[k] = { value: v };
      decl += `uniform vec3 ${k};\n`;
    }
    withLocal(sh);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${decl}${COMMON}`).replace('#include <color_fragment>', `#include <color_fragment>\n${frag}`);
  };
  m.customProgramCacheKey = () => key;
  return m;
}

const stones = new Map<number, THREE.MeshLambertMaterial>();
const STONES: [number, number, number][] = [
  [0.62, 0.58, 0.5],
  [0.58, 0.55, 0.52],
  [0.66, 0.55, 0.42],
];
/** Masonry in one of three local stones (warm sandstone, grey granite, ochre). */
export function stone(i: number): THREE.MeshLambertMaterial {
  const k = ((i % 3) + 3) % 3;
  let m = stones.get(k);
  if (!m) {
    m = make(STONE_FRAG, { uStone: new THREE.Color(...STONES[k]) }, `bridge-stone-${k}`);
    stones.set(k, m);
  }
  return m;
}

const woods = new Map<number, THREE.MeshLambertMaterial>();
/** Timber: 0 brown creosote, 1 weathered pale. */
export function wood(i: number): THREE.MeshLambertMaterial {
  const k = i & 1;
  let m = woods.get(k);
  if (!m) {
    m = make(WOOD_FRAG, { uWood: new THREE.Color(k ? 0.46 : 0.36, k ? 0.38 : 0.26, k ? 0.28 : 0.17) }, `bridge-wood-${k}`);
    woods.set(k, m);
  }
  return m;
}

/** A dark opening (a culvert mouth): barely lit, whatever the weather. */
export const DARK = new THREE.MeshBasicMaterial({ color: 0x0c0b0a });
