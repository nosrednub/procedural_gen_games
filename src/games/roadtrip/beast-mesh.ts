// Drawing the 3D animals (beast-geo.ts, posed by beast-pose.ts): one instanced mesh per
// species, every animal of it in one draw call. Each instance's bones are a row of a float
// texture (twenty 3x4 matrices) that the vertex shader reads by gl_InstanceID and blends
// (two bones a vertex); its breed picks a row of the palette (coat, belly, points, muzzle,
// hooves, eyes, horn, face, mane, tail tip, ears, patches), with holstein and pied patches
// and a grey's dapples painted by noise on the body's rest shape, so they move with it.
// Lambert, so the sun, the sky, the shadows and the haze light them like the trees; snow
// dusts their backs; and each has a soft shadow on the ground under it, tilted with the slope.
// While a mesh's animals are all small on screen (a herd far over the fields) it swaps in the
// species' light mesh (fewer sides to every tube), and far herds' bones go up only when posed.
import * as THREE from 'three';
import { buildBeast, restOf, SPECS, BeastSpec, NBONES, NREG, R } from './beast-geo';
import { env } from './env';
import { Beast, beastEvery, beastFrameNo, beastEye } from './beast-pose';
import { floraU } from './flora-mat';

// ---- Breeds: a palette row each ------------------------------------------------------------

/** The farm animals (animals.ts, traffic-herd.ts). */
export type Species = 'cow' | 'sheep' | 'lamb' | 'horse' | 'goat';
/** Every breed of farm animal there is, by species. */
export const FARM_BREEDS = ['holstein', 'jersey', 'hereford', 'belted', 'angus', 'sheep', 'lamb', 'bay', 'chestnut', 'grey', 'black', 'palomino', 'goat', 'pied'] as const;
export type FarmBreed = (typeof FARM_BREEDS)[number];

type Pal = Partial<Record<Exclude<keyof typeof R, 'FLAGS'>, string>> & {
  /** Patches (holstein, pied goat) or dapples (a grey): colour, how much of the coat, how big (noise per metre). */
  patch?: [string, number, number];
  /** A white belt round the middle (a belted galloway): its middle and half width (model x, metres). */
  belt?: [number, number];
  /** How often white socks and a blaze (0..1). */
  marks?: number;
  /** A thick winter coat: how far it stands out (metres). */
  fluff?: number;
};
/** Every breed's colours (sRGB); anything unset falls back to the coat (eyes dark, hooves dark). WINTER: the winter coat. */
const BREEDS: Record<string, Pal> = {
  doe: { COAT: '#a0663a', WINTER: '#7a6a5a', BELLY: '#eee6d8', POINTS: '#6e4a30', FACE: '#8e6440', MUZZLE: '#d8ccb8', NOSE: '#1c1614', HOOF: '#2a2220', EARIN: '#8e6440', TIP: '#f4efe6', LEG: '#946036', fluff: 0.012 },
  stag: { COAT: '#90562e', WINTER: '#6e5f50', BELLY: '#e6dccb', POINTS: '#5c3c26', FACE: '#7e5636', MUZZLE: '#d2c6b0', NOSE: '#1c1614', HOOF: '#2a2220', EARIN: '#7a5232', HORN: '#d6c6a4', TIP: '#f4efe6', LEG: '#84583a', fluff: 0.016 },
  holstein: { COAT: '#ece8de', BELLY: '#f4f0e8', POINTS: '#eae4d8', FACE: '#ece8de', MUZZLE: '#d9a89a', NOSE: '#b88a80', HOOF: '#3a3230', EARIN: '#1e1c1c', MANE: '#ece8de', HORN: '#d8ccb4', UDDER: '#e2b0a6', patch: ['#1c1a1a', 0.48, 2.6], fluff: 0.01 },
  jersey: { COAT: '#a8703e', WINTER: '#9a6a44', BELLY: '#c09060', POINTS: '#5e3a22', FACE: '#9a6438', MUZZLE: '#2e2420', NOSE: '#1e1816', HOOF: '#2a2220', EARIN: '#8a5a32', MANE: '#2e2420', HORN: '#d8ccb4', LEG: '#9a6638', UDDER: '#c89a84', fluff: 0.012 },
  hereford: { COAT: '#8c3c20', WINTER: '#844028', BELLY: '#f0e8dc', POINTS: '#f0e8dc', FACE: '#f2ebe0', MUZZLE: '#e6cfc0', NOSE: '#d4a898', HOOF: '#3a3028', EARIN: '#8c3c20', MANE: '#f0e8dc', HORN: '#d8ccb4', LEG: '#8c3c20', UDDER: '#e6c8bc', fluff: 0.02 },
  belted: { COAT: '#1e1b1a', WINTER: '#2a2522', BELLY: '#1e1b1a', POINTS: '#1e1b1a', FACE: '#1e1b1a', MUZZLE: '#2a2422', NOSE: '#141010', HOOF: '#2a2420', EARIN: '#1e1b1a', MANE: '#1e1b1a', LEG: '#1e1b1a', UDDER: '#5a4a46', belt: [-0.18, 0.27], fluff: 0.03 },
  angus: { COAT: '#1c1a19', WINTER: '#262220', BELLY: '#1c1a19', POINTS: '#1c1a19', FACE: '#1c1a19', MUZZLE: '#262220', NOSE: '#121010', HOOF: '#262220', EARIN: '#1c1a19', MANE: '#1c1a19', LEG: '#1c1a19', UDDER: '#4a3e3a', fluff: 0.02 },
  sheep: { COAT: '#e2d8c0', BELLY: '#d8ccb2', POINTS: '#2e2826', FACE: '#2e2826', MUZZLE: '#2a2422', NOSE: '#161212', HOOF: '#1e1a18', EARIN: '#2e2826', LEG: '#2e2826' },
  lamb: { COAT: '#efe8d6', BELLY: '#e6dcc6', POINTS: '#3a3230', FACE: '#3e3432', MUZZLE: '#3a3230', NOSE: '#1e1a18', HOOF: '#2a2422', EARIN: '#3e3432', LEG: '#3a3230' },
  bay: { COAT: '#7a4226', WINTER: '#704430', BELLY: '#7e4628', POINTS: '#1e1614', FACE: '#74402a', MUZZLE: '#3a2a24', NOSE: '#2a1e1a', HOOF: '#2a2420', EARIN: '#6a3a22', MANE: '#1e1614', LEG: '#7a4226', marks: 0.45, fluff: 0.014 },
  chestnut: { COAT: '#a2562a', WINTER: '#94573a', BELLY: '#a85c30', POINTS: '#94502a', FACE: '#9a5228', MUZZLE: '#5a3424', NOSE: '#3a2218', HOOF: '#4a3a30', EARIN: '#8a4822', MANE: '#8a4220', LEG: '#a2562a', marks: 0.7, fluff: 0.014 },
  grey: { COAT: '#b8b6ae', BELLY: '#c8c6be', POINTS: '#6e6c68', FACE: '#a8a69e', MUZZLE: '#4a4644', NOSE: '#2e2a28', HOOF: '#3a3634', EARIN: '#9a9890', MANE: '#e8e6de', LEG: '#b0aea6', patch: ['#d4d2ca', 0.42, 15], fluff: 0.014 },
  black: { COAT: '#24201e', WINTER: '#2e2824', BELLY: '#2a2522', POINTS: '#1a1716', FACE: '#24201e', MUZZLE: '#2e2826', NOSE: '#161312', HOOF: '#2a2420', EARIN: '#24201e', MANE: '#161312', LEG: '#24201e', marks: 0.55, fluff: 0.014 },
  palomino: { COAT: '#d0a868', WINTER: '#c4a070', BELLY: '#dcb87a', POINTS: '#c09858', FACE: '#c8a060', MUZZLE: '#5a4434', NOSE: '#3a2a22', HOOF: '#5a4a3a', EARIN: '#b89050', MANE: '#f2e8d2', LEG: '#d0a868', marks: 0.6, fluff: 0.014 },
  goat: { COAT: '#e8e2d4', BELLY: '#e2dccc', POINTS: '#ddd6c6', FACE: '#ece6d8', MUZZLE: '#c8a898', NOSE: '#8a6a60', HOOF: '#4a4038', EARIN: '#e2dccc', HORN: '#8a7a66', MANE: '#d6cebe', fluff: 0.015 },
  pied: { COAT: '#e6dccb', BELLY: '#e6dccb', POINTS: '#e0d6c4', FACE: '#e6dccb', MUZZLE: '#5a4a40', NOSE: '#2a2220', HOOF: '#3a3028', EARIN: '#5a3e2a', HORN: '#8a7a66', MANE: '#5a3e2a', patch: ['#5a3e2a', 0.46, 3.2], fluff: 0.015 },
  fox: { COAT: '#c4622a', WINTER: '#c8683a', BELLY: '#f0e6d8', POINTS: '#2a201c', FACE: '#c86830', MUZZLE: '#f0e6d8', NOSE: '#1a1414', HOOF: '#2a201c', EARIN: '#b85a26', TIP: '#f4efe6', LEG: '#b45a28', fluff: 0.012 },
  rabbit: { COAT: '#8a7458', WINTER: '#8a7c68', BELLY: '#e8e0d0', POINTS: '#86704e', FACE: '#86704e', MUZZLE: '#a8927a', NOSE: '#5a4038', HOOF: '#8a7458', EARIN: '#7a6448', TIP: '#f4f0ea', LEG: '#8a7458', fluff: 0.006 },
  marmot: { COAT: '#7a5a3c', BELLY: '#d2b07e', POINTS: '#40322a', FACE: '#5a4634', MUZZLE: '#b29a7c', NOSE: '#2a201a', HOOF: '#3a2e24', EARIN: '#5e4c3a', LEG: '#6e5238' },
};
export const BREED_ROW: Record<string, number> = Object.fromEntries(Object.keys(BREEDS).map((b, i) => [b, i]));
const NBREED = Object.keys(BREEDS).length;

const FALLBACK: Partial<Record<keyof typeof R, string>> = { EYE: '#0e0b0a', HOOF: '#2a2420', NOSE: '#2a2220', HORN: '#cfc2a6', UDDER: '#d8a8a0' };

let palTex: THREE.DataTexture | null = null;
function palette(): THREE.DataTexture {
  if (palTex) return palTex;
  const data = new Float32Array(NREG * NBREED * 4);
  const c = new THREE.Color();
  Object.values(BREEDS).forEach((p, row) => {
    for (const [name, col] of Object.entries(R) as [keyof typeof R, number][]) {
      const k = (row * NREG + col) * 4;
      if (name === 'FLAGS') {
        // The pattern switches: belt middle and half width, marks, winter fluff.
        data[k] = p.belt?.[0] ?? 0;
        data[k + 1] = p.belt?.[1] ?? 0;
        data[k + 2] = p.marks ?? 0;
        data[k + 3] = p.fluff ?? 0;
        continue;
      }
      const hex = (p as Record<string, string>)[name] ?? FALLBACK[name] ?? (p.COAT as string);
      c.set(hex);
      data[k] = c.r;
      data[k + 1] = c.g;
      data[k + 2] = c.b;
      data[k + 3] = 0;
    }
    if (p.patch) {
      const k = (row * NREG + R.PATCH) * 4;
      c.set(p.patch[0]);
      data[k] = c.r;
      data[k + 1] = c.g;
      data[k + 2] = c.b;
      data[k + 3] = p.patch[1];
      // (The coat's alpha holds the patches' size: noise frequency per metre.)
      data[(row * NREG + R.COAT) * 4 + 3] = p.patch[2];
    }
  });
  palTex = new THREE.DataTexture(data, NREG, NBREED, THREE.RGBAFormat, THREE.FloatType);
  palTex.needsUpdate = true;
  return palTex;
}

// ---- The season and the night ------------------------------------------------------------------

/**
 * Testing aid (read by __wild.perf): milliseconds of the main thread spent on the farm animals
 * (`herds`) and the wild ones (`wild`) since the last reset, and over how many frames; `off`
 * hides every animal and bird (to measure what they cost to draw).
 */
export const animalPerf = { herds: 0, wild: 0, frames: 0, off: false };

/** Shared by every animal: how much winter coat (0..1) and how much night (0..1). */
export const beastU = { uWinter: { value: 0 }, uNight: { value: 0 } };
/** Each frame (animals.ts, wildlife.ts): the winter coat follows the season, the night the sky. */
export function beastLight(night: number): void {
  // (0 spring, 1 summer, 2 autumn, 3 winter: the coat thickens through late autumn, thins in spring.)
  const s = ((env.season % 4) + 4) % 4;
  const d = Math.abs(((s - 3 + 6) % 4) - 2);
  beastU.uWinter.value = 1 - Math.min(1, Math.max(0, (d - 0.3) / 0.7));
  beastU.uNight.value = night;
}

// ---- The material ----------------------------------------------------------------------------

const VS_PARS = /* glsl */ `
  attribute vec2 aBone;
  attribute float aW;
  attribute vec2 aReg;
  attribute vec2 aKind;
  uniform highp sampler2D uBones;
  uniform highp sampler2D uPal;
  uniform float uWinter;
  flat varying float vReg;
  flat varying vec2 vKind;
  varying float vBelly;
  varying vec3 vRest;
  varying vec3 vRestN;
  varying float vUpW;
  mat4 boneMat(float b) {
    int x = int(b + 0.5) * 3;
    int y = gl_InstanceID;
    vec4 r0 = texelFetch(uBones, ivec2(x, y), 0);
    vec4 r1 = texelFetch(uBones, ivec2(x + 1, y), 0);
    vec4 r2 = texelFetch(uBones, ivec2(x + 2, y), 0);
    return mat4(vec4(r0.x, r1.x, r2.x, 0.0), vec4(r0.y, r1.y, r2.y, 0.0), vec4(r0.z, r1.z, r2.z, 0.0), vec4(r0.w, r1.w, r2.w, 1.0));
  }`;

const FS_PARS = /* glsl */ `
  uniform highp sampler2D uPal;
  uniform float uSnow;
  uniform float uWinter;
  uniform float uNight;
  uniform vec4 uHeadUp;
  uniform vec3 uKnee;
  flat varying float vReg;
  flat varying vec2 vKind;
  varying float vBelly;
  varying vec3 vRest;
  varying vec3 vRestN;
  varying float vUpW;
  float bH(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float bN(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(bH(i), bH(i + vec3(1, 0, 0)), f.x), mix(bH(i + vec3(0, 1, 0)), bH(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(bH(i + vec3(0, 0, 1)), bH(i + vec3(1, 0, 1)), f.x), mix(bH(i + vec3(0, 1, 1)), bH(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  vec4 pal(int reg) { return texelFetch(uPal, ivec2(reg, int(vKind.x + 0.5)), 0); }`;

const FS_COLOR = /* glsl */ `
  {
    int reg = int(vReg + 0.5);
    vec4 flags = pal(${R.FLAGS});
    float seed = vKind.y;
    vec3 col = pal(reg).rgb;
    bool hide = reg == ${R.COAT} || reg == ${R.FACE} || reg == ${R.LEG};
    // The winter coat (a deer's red summer coat goes grey-brown).
    if (hide) col = mix(col, pal(${R.WINTER}).rgb, uWinter);
    // The pale underside (belly, throat, a deer's tail).
    if (hide) col = mix(col, pal(${R.BELLY}).rgb, clamp(vBelly, 0.0, 1.0));
    // Patches (holstein, pied goat) and dapples (a grey), on the rest shape so they move with it.
    vec4 pt = pal(${R.PATCH});
    if (pt.a > 0.0 && (hide || reg == ${R.POINTS})) {
      float f = pal(${R.COAT}).a;
      vec3 q = vRest * f + vec3(seed * 31.7, seed * 17.3, seed * 5.1);
      float n = bN(q) * 0.65 + bN(q * 2.3 + 7.0) * 0.35;
      float k = smoothstep(1.0 - pt.a - 0.03, 1.0 - pt.a + 0.03, n);
      col = mix(col, pt.rgb, k);
    }
    vec3 white = vec3(0.9, 0.88, 0.84);
    // A belt round the middle (a belted galloway), its edges a little ragged.
    if (flags.y > 0.0 && (reg == ${R.COAT} || reg == ${R.BELLY})) {
      float e = abs(vRest.x - flags.x + (bN(vRest * 9.0 + seed * 3.0) - 0.5) * 0.08);
      col = mix(col, white, 1.0 - smoothstep(flags.y - 0.015, flags.y + 0.015, e));
    }
    // White socks and a blaze (a horse's markings: its own, from its seed).
    if (flags.z > 0.0) {
      float fore = step(0.0, vRest.x);
      float leg = fore * 2.0 + step(0.0, vRest.z);
      float r = fract(sin((seed + leg * 0.173) * 91.7) * 4375.85);
      float any = step(fract(seed * 7.31), flags.z);
      float level = any * (r < 0.35 ? 0.0 : r < 0.55 ? 0.3 : r < 0.85 ? 0.62 : 1.05);
      float knee = mix(uKnee.y, uKnee.x, fore);
      if ((reg == ${R.LEG} || reg == ${R.POINTS}) && vRest.y < knee * level + (bN(vRest * 30.0) - 0.5) * 0.03) col = white;
      if (reg == ${R.HOOF} && level > 0.0) col = vec3(0.55, 0.49, 0.4);
      // The blaze: a star, a stripe or a wide blaze down the front of the face.
      float bz = step(fract(seed * 3.97), flags.z * 1.1);
      float wdt = uHeadUp.w * mix(0.35, 1.0, fract(seed * 13.1));
      if (bz > 0.0 && (reg == ${R.FACE} || reg == ${R.MUZZLE}) && dot(vRestN, uHeadUp.xyz) > 0.25 && abs(vRest.z) < wdt) col = white;
    }
    // A fine grain of hair, and a little variety between animals.
    if (reg != ${R.EYE} && reg != ${R.HOOF} && reg != ${R.HORN}) col *= 0.93 + 0.1 * bN(vRest * 38.0) + (fract(seed * 7.31) - 0.5) * 0.08;
    // A wet glint in the eye; at night a faint shine of eyes catching the light.
    if (reg == ${R.EYE}) {
      col += 0.05;
      totalEmissiveRadiance += vec3(0.5, 0.6, 0.35) * 0.12 * uNight * uKnee.z;
    }
    // Snow settling on backs.
    col = mix(col, vec3(0.92, 0.93, 0.96), uSnow * 0.4 * smoothstep(0.55, 0.95, vUpW));
    // At night colours go: what's left is light and dark.
    col = mix(col, vec3(dot(col, vec3(0.3, 0.55, 0.15))), uNight * 0.55);
    diffuseColor.rgb = col;
  }`;

/** One material per mesh (its own bones texture); one program for every species. */
function beastMaterial(bones: THREE.DataTexture, sp: BeastSpec): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const rest = restOf(sp);
  // (The blaze runs down the face's front; socks reach the knees; eyes shine a little at night, most in the wild ones.)
  const hu = rest.headUp;
  const headUp = new THREE.Vector4(hu.x, hu.y, hu.z, sp.head.w * 0.38);
  const knee = new THREE.Vector3(rest.legs[0][2].y, rest.legs[2][2].y, ['deer', 'stag', 'fox', 'rabbit'].includes(sp.name) ? 1 : 0.4);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uBones = { value: bones };
    sh.uniforms.uPal = { value: palette() };
    sh.uniforms.uSnow = floraU.uSnow;
    sh.uniforms.uWinter = beastU.uWinter;
    sh.uniforms.uNight = beastU.uNight;
    sh.uniforms.uHeadUp = { value: headUp };
    sh.uniforms.uKnee = { value: knee };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${VS_PARS}`)
      .replace(
        '#include <skinbase_vertex>',
        `mat4 bSkin = boneMat(aBone.x) * (1.0 - aW) + boneMat(aBone.y) * aW;
        vReg = aReg.x;
        vBelly = aReg.y;
        vKind = aKind;
        vRest = position;
        vRestN = normal;`,
      )
      .replace('#include <skinnormal_vertex>', 'objectNormal = normalize(mat3(bSkin) * objectNormal);')
      .replace(
        '#include <skinning_vertex>',
        `{
          // A thick winter coat stands out from the body.
          int rg = int(aReg.x + 0.5);
          if (rg == ${R.COAT} || rg == ${R.FACE} || rg == ${R.LEG} || rg == ${R.BELLY}) transformed += normal * texelFetch(uPal, ivec2(${R.FLAGS}, int(aKind.x + 0.5)), 0).w * uWinter;
        }
        transformed = (bSkin * vec4(transformed, 1.0)).xyz;`,
      )
      .replace('#include <defaultnormal_vertex>', '#include <defaultnormal_vertex>\nvUpW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal).y;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${FS_PARS}`).replace('#include <color_fragment>', `#include <color_fragment>\n${FS_COLOR}`);
  };
  m.customProgramCacheKey = () => 'beast-v2';
  return m;
}

// ---- Shadows ----------------------------------------------------------------------------------

let shadowMat: THREE.MeshBasicMaterial | null = null;
let shadowGeo: THREE.BufferGeometry | null = null;
function shadowKit(): [THREE.BufferGeometry, THREE.MeshBasicMaterial] {
  if (!shadowMat) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const c = cv.getContext('2d')!;
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.7)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
    shadowMat = new THREE.MeshBasicMaterial({ color: 0x1a1410, alphaMap: new THREE.CanvasTexture(cv), transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    shadowGeo.userData.shared = true;
  }
  return [shadowGeo!, shadowMat];
}

// ---- The mesh ---------------------------------------------------------------------------------

const geos = new Map<string, THREE.BufferGeometry>();
/** A species' mesh (built once, shared): `lod` 1 the light one for far away. */
export function beastGeometry(name: string, lod = 0): THREE.BufferGeometry {
  const key = lod ? name + ':far' : name;
  let g = geos.get(key);
  if (!g) geos.set(key, (g = buildBeast(SPECS[name], lod)));
  return g;
}

/** Screen pixels a metre at a metre's distance (reference pixels, as wildlife-gl.ts). */
const FOCAL = 564;
/** The nearest of a mesh's animals drawn smaller than this (reference pixels, nose to tail): all of them drawn with the light mesh. */
const FAR_PX = 26;

const ROW = NBONES * 12;
const m4 = new THREE.Matrix4();

export { beastEye, beastFrame } from './beast-pose';

/** Every animal of one species, drawn together. Fill it each frame: begin, add each, end. */
export class BeastMesh {
  readonly group = new THREE.Group();
  readonly mesh: THREE.InstancedMesh;
  readonly shadow: THREE.InstancedMesh;
  readonly spec: BeastSpec;
  private bones: THREE.DataTexture;
  private data: Float32Array;
  private kind: THREE.InstancedBufferAttribute;
  private n = 0;
  private sm: Float32Array;

  constructor(
    readonly species: string,
    readonly cap: number,
  ) {
    this.spec = SPECS[species];
    this.data = new Float32Array(cap * ROW);
    this.bones = new THREE.DataTexture(this.data, NBONES * 3, cap, THREE.RGBAFormat, THREE.FloatType);
    this.bones.needsUpdate = true;
    // (Only the per-instance attribute is this mesh's own; the rest is shared with the species.
    // Two of them: the full mesh, and a light one swapped in while they're all far away.)
    this.kind = new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2);
    this.kind.setUsage(THREE.DynamicDrawUsage);
    const [geo, far] = [0, 1].map((lod) => {
      const src = beastGeometry(species, lod);
      const g = new THREE.BufferGeometry();
      for (const k of Object.keys(src.attributes)) g.setAttribute(k, src.attributes[k]);
      g.setIndex(src.index);
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 3);
      g.userData.shared = true;
      g.setAttribute('aKind', this.kind);
      return g;
    });
    this.near = geo;
    this.far = far;
    const T = this.spec.trunk;
    this.len = T[T.length - 1][0] - T[0][0] + this.spec.head.len * 0.6;
    this.mesh = new THREE.InstancedMesh(geo, beastMaterial(this.bones, this.spec), cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.name = 'beast:' + species;
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.userData.dynamic = true;
    const [sg, smat] = shadowKit();
    this.shadow = new THREE.InstancedMesh(sg, smat, cap);
    this.shadow.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shadow.count = 0;
    this.shadow.frustumCulled = false;
    this.shadow.renderOrder = 1;
    this.shadow.userData.dynamic = true;
    this.sm = this.shadow.instanceMatrix.array as Float32Array;
    this.group.add(this.mesh, this.shadow);
    // Taken down with its tile (free.ts disposes instanced meshes): let the bones go too.
    this.mesh.addEventListener('dispose', () => {
      // (Not the material: every animal shares its program, and a disposed one lets it go.)
      this.bones.dispose();
      // (Only its own attribute: the species' buffers stay for the other meshes.)
      for (const g of [geo, far]) {
        for (const k of Object.keys(g.attributes)) if (k !== 'aKind') g.deleteAttribute(k);
        g.setIndex(null);
        g.dispose();
      }
    });
  }

  private near: THREE.BufferGeometry;
  private far: THREE.BufferGeometry;
  /** Nose to tail (metres at scale 1), and the nearest of this frame's animals (metres from the eye). */
  private len: number;
  private nearest = Infinity;
  /** Which animal each row of bones holds, and whether any row changed this frame. */
  private slots: (Beast | null)[] = [];
  private dirty = false;
  /** Drawn with the light mesh this frame (testing). */
  get isFar(): boolean {
    return this.mesh.geometry === this.far;
  }

  begin(): void {
    this.n = 0;
    this.nearest = Infinity;
  }

  /** Add an animal (posed now), with its breed (a palette row) and a number of its own (0..1) for its patches. */
  add(b: Beast, breed: number, seed: number): void {
    if (this.n >= this.cap) return;
    const i = this.n++;
    const de = Math.hypot(b.x - beastEye.x, b.z - beastEye.z) / Math.max(0.2, b.scale);
    if (de < this.nearest) this.nearest = de;
    // Far away a pose changes too little to see each frame: posed in turns (beast-pose.ts beastEvery).
    const every = beastEvery(b.x, b.z);
    const f = beastFrameNo();
    const cache = b.cache ?? (b.cache = new Float32Array(ROW));
    let fresh = false;
    if (every === 1 || b.posed < 0 || (f + b.lod) % every === 0 || f - b.posed >= every) {
      b.solve(cache, 0);
      b.posed = f;
      fresh = true;
    }
    // (The bones go up to the GPU only when one of them has changed: far herds are posed in turns.)
    if (fresh || this.slots[i] !== b) {
      this.data.set(cache, i * ROW);
      this.slots[i] = b;
      this.dirty = true;
    }
    this.mesh.setMatrixAt(i, b.matrix(m4));
    const k = this.kind.array as Float32Array;
    k[i * 2] = breed;
    k[i * 2 + 1] = seed;
    // The shadow: under the body, tilted with the ground, longer for one lying down.
    const [L, W] = this.spec.shadow;
    const s = b.scale;
    const lie = 1 + 0.18 * b.lying;
    const c = Math.cos(b.yaw);
    const sn = Math.sin(b.yaw);
    const fx = c;
    const fz = sn;
    const fy = b.slopeX;
    const rx = -sn;
    const rz = c;
    const ry = b.slopeZ;
    const fl = Math.hypot(fx, fy, fz);
    const rl = Math.hypot(rx, ry, rz);
    const o = i * 16;
    const M = this.sm;
    const sx = (L * s * lie) / fl;
    const sz = (W * s * lie) / rl;
    M[o] = fx * sx;
    M[o + 1] = fy * sx;
    M[o + 2] = fz * sx;
    M[o + 3] = 0;
    M[o + 4] = 0;
    M[o + 5] = 1;
    M[o + 6] = 0;
    M[o + 7] = 0;
    M[o + 8] = rx * sz;
    M[o + 9] = ry * sz;
    M[o + 10] = rz * sz;
    M[o + 11] = 0;
    M[o + 12] = b.x;
    M[o + 13] = b.y + 0.03;
    M[o + 14] = b.z;
    M[o + 15] = 1;
  }

  end(): void {
    const n = this.n;
    // All of them small on screen: the light mesh (a little slack either way, so it doesn't flicker between).
    const px = (this.len * FOCAL) / Math.max(this.nearest, 0.1);
    const g = px < FAR_PX * (this.isFar ? 1.1 : 1) ? this.far : this.near;
    if (this.mesh.geometry !== g) this.mesh.geometry = g;
    this.mesh.count = n;
    this.shadow.count = n;
    this.mesh.visible = this.shadow.visible = n > 0 && !animalPerf.off;
    if (!n) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.shadow.instanceMatrix.needsUpdate = true;
    this.kind.needsUpdate = true;
    if (this.dirty) this.bones.needsUpdate = true;
    this.dirty = false;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.mesh.dispose();
    this.shadow.dispose();
  }
}
