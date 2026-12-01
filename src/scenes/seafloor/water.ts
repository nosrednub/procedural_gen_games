// Underwater materials: every lit surface in the scene gets three extra lines
// of shader, added through `material.onBeforeCompile`:
//
//  1. Caustics. Waves on the surface focus sunlight into a dancing net of bright
//     lines on the bottom. We compute that net from world x, z and time, so it
//     tiles seamlessly across chunks and lies over sand, rocks, fish and divers
//     alike. It multiplies only the *direct* (sun) light, so anything in shadow
//     (under a passing whale, a fish, a rock) loses its caustics for free, and
//     at night the dim moon makes them faint by itself.
//  2. Sway. Plants bend with the current: vertices move sideways by an amount
//     that grows with height above their base (h squared, so blades curve).
//  3. Haze. Everything is pulled a little towards the water colour.
//
// The caustic value is snapped to the 1/8-unit pixel grid and stepped into a
// few brightness levels, so it reads as crisp pixel art rather than noise.
import * as THREE from 'three';

/** Uniforms every water material shares: update these once per frame. */
export const WATER = {
  uTime: { value: 0 },
  /** Current direction * strength: plants lean this way. */
  uCur: { value: new THREE.Vector2(0.2, 0) },
  /** 0..1 how restless the water is (gust): faster, wider plant sway. */
  uSway: { value: 0.4 },
  /** 0..1 warm light shafts (dawn, dusk). */
  uShaft: { value: 0 },
  /** Sand ripples: direction they run across, and how far they have drifted. */
  uRipDir: { value: new THREE.Vector2(0.8, 0.6) },
  uRipPhase: { value: 0 },
  uWater: { value: new THREE.Color(0x1a5a66) },
  uHaze: { value: 0.12 },
};

const VERT_PARS = /* glsl */ `
uniform float uTime;
uniform vec2 uCur;
uniform float uSway;
uniform float uBend;
varying vec3 vWetPos;
`;

// After begin_vertex, `transformed` is the local position. Work out the world
// position ourselves (three only computes one under some defines), including
// the per-instance matrix for InstancedMesh schools of fish.
const VERT_MAIN = /* glsl */ `
#include <begin_vertex>
vec4 wetW = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
wetW = instanceMatrix * wetW;
#endif
wetW = modelMatrix * wetW;
#ifdef WET_SWAY
{
  // Height above the plant's base, scaled by how floppy this plant is.
  float h = max(position.y, 0.0) * uBend;
  float wave = sin(uTime * (0.8 + uSway) + wetW.x * 0.35 + wetW.z * 0.21);
  float wave2 = sin(uTime * 0.7 + wetW.z * 0.4 - wetW.x * 0.1);
  vec2 d = (uCur + vec2(wave, wave2 * 0.6) * (0.05 + 0.08 * uSway)) * h * h;
  // Never lean further than about 25 degrees, however floppy or strong the current.
  float lim = 0.45 * max(position.y, 0.0);
  float len = length(d);
  if (len > lim) d *= lim / len;
  transformed.xz += d;
  wetW.xz += d;
}
#endif
vWetPos = wetW.xyz;
`;

const FRAG_PARS = /* glsl */ `
uniform float uTime;
uniform float uShaft;
uniform vec2 uRipDir;
uniform float uRipPhase;
uniform vec3 uWater;
uniform float uHaze;
varying vec3 vWetPos;

// Caustics as the edges of moving cells. Scatter one point per grid cell, let
// each point circle slowly, and for every pixel find the nearest and
// second-nearest point (Worley noise). Where those two distances are almost
// equal we are on the border between cells: those borders form exactly the
// net of bright, wobbly lines that focused sunlight draws on a seabed.
vec2 wetHash(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}
float wetEdge(vec2 p, float t) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float d1 = 8.0;
  float d2 = 8.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 o = 0.5 + 0.42 * sin(t + 6.2831 * wetHash(i + g));
      float d = length(g + o - f);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
  }
  return d2 - d1; // 0 on a border
}
`;

// Ground only: sand ripples as two-tone bands that drift with the current. Done
// here rather than painted so they can move.
const FRAG_RIPPLE = /* glsl */ `
#include <map_fragment>
#ifdef WET_RIPPLE
{
  vec2 rp = floor(vWetPos.xz * 8.0) / 8.0;
  float along = dot(rp, uRipDir);
  float bend = sin(dot(rp, vec2(uRipDir.y, -uRipDir.x)) * 0.23) * 1.6 + sin(rp.x * 0.07 + rp.y * 0.05) * 3.0;
  float r = sin(along * 2.2 + bend - uRipPhase);
  diffuseColor.rgb *= 1.0 + 0.06 * step(0.8, r) - 0.07 * step(r, -0.55);
}
#endif
`;

const FRAG_LIGHT = /* glsl */ `
#include <lights_fragment_end>
{
  // Snap to the pixel grid, and shift by height along the light so caustics
  // on a raised fish line up with the ones beneath it.
  vec3 sp = floor(vWetPos * 8.0) / 8.0;
  vec2 p = sp.xz + sp.y * vec2(0.18, 0.32);
  // Two layers of cells that slide in different directions at different
  // speeds, each gently warped. Where a line of one layer crosses the other
  // the light converges; because they drift apart, the net keeps re-forming
  // and reads as moving light rather than a fixed pattern.
  vec2 w1 = p * 0.3 + uTime * vec2(0.11, 0.04) + 0.4 * sin(p.yx * 0.27 + uTime * vec2(0.31, 0.23));
  vec2 w2 = mat2(0.8, -0.6, 0.6, 0.8) * p * 0.38 - uTime * vec2(0.03, 0.13) + 0.3 * sin(p.yx * 0.41 - uTime * 0.27) + 17.0;
  float e1 = wetEdge(w1, uTime * 0.45);
  float e2 = wetEdge(w2, uTime * 0.6);
  // Focus: big soft patches where the surface happens to bunch the light.
  // Large areas fall to zero and stay almost plain.
  float f = sin(p.x * 0.06 + uTime * 0.07) * sin(p.y * 0.08 - uTime * 0.05) + 0.4 * sin(p.x * 0.029 - p.y * 0.021 + uTime * 0.03);
  float f1 = smoothstep(0.05, 0.8, f);
  float f2 = smoothstep(-0.2, 0.6, -f * 0.7 + 0.25);
  // Thin (about a pixel) lines with a faint halo; brightest where the layers cross.
  float l1 = step(e1, 0.022) + step(e1, 0.06) * 0.35;
  float l2 = step(e2, 0.022) + step(e2, 0.06) * 0.35;
  float q = l1 * f1 * 0.55 + l2 * f2 * 0.45 + l1 * l2 * 0.5;
  // Dawn and dusk: broad slanting shafts of warm light sweep slowly over the bottom.
  // Two steps of brightness so the shafts have soft (but still pixel-crisp)
  // edges, and their edges waver like light through a moving surface.
  float sh = sin(dot(sp.xz, vec2(0.09, 0.035)) + 0.5 * sin(sp.z * 0.13 + uTime * 0.2) + uTime * 0.05);
  float shaft = 1.0 + uShaft * ((step(0.2, sh) + step(0.65, sh)) * 0.4 - 0.3);
  // A gentle brightening, not white lines: caustics should be felt in motion.
  reflectedLight.directDiffuse *= (0.88 + min(q, 1.2) * 0.6) * shaft;
}
`;

const FRAG_HAZE = /* glsl */ `
outgoingLight = mix(outgoingLight, uWater, uHaze);
#include <opaque_fragment>
`;

export interface WetOpts {
  /** Plant sway: how floppy (0 = rigid). ~0.25 for kelp, ~1 for short grass. */
  sway?: number;
  /** Sand ripples (the ground only). */
  ripple?: boolean;
}

function vertexPatch(shader: THREE.WebGLProgramParametersWithUniforms, bend: number): void {
  Object.assign(shader.uniforms, WATER, { uBend: { value: bend } });
  shader.vertexShader = VERT_PARS + shader.vertexShader.replace('#include <begin_vertex>', VERT_MAIN);
}

/** Give an existing Lambert material the water treatment (in place). */
export function makeWet<M extends THREE.MeshLambertMaterial>(m: M, o: WetOpts = {}): M {
  m.defines = { ...m.defines, ...(o.sway ? { WET_SWAY: '' } : {}), ...(o.ripple ? { WET_RIPPLE: '' } : {}) };
  m.onBeforeCompile = (shader) => {
    vertexPatch(shader, o.sway ?? 0);
    shader.fragmentShader = (FRAG_PARS + shader.fragmentShader)
      .replace('#include <map_fragment>', FRAG_RIPPLE)
      .replace('#include <lights_fragment_end>', FRAG_LIGHT)
      .replace('#include <opaque_fragment>', FRAG_HAZE);
  };
  // All wet materials share one program (defines tell the variants apart).
  m.customProgramCacheKey = () => 'wet';
  m.userData.wet = true;
  return m;
}

/** A shadow-pass material that sways like the plant, so its shadow sways too. */
const depths = new Map<number, THREE.MeshDepthMaterial>();
export function swayDepth(bend: number): THREE.MeshDepthMaterial {
  let m = depths.get(bend);
  if (m) return m;
  depths.set(bend, (m = keep(new THREE.MeshDepthMaterial())));
  m.defines = { WET_SWAY: '' };
  m.onBeforeCompile = (shader) => vertexPatch(shader, bend);
  m.customProgramCacheKey = () => 'wet-depth';
  return m;
}

/**
 * Chunks free everything under them when they unload; these materials are
 * shared by every chunk, so they must survive that: make dispose a no-op.
 */
export function keep<T extends { dispose(): void }>(o: T): T {
  o.dispose = () => {};
  return o;
}

const cache = new Map<string, THREE.MeshLambertMaterial>();
/** Cached wet flat-shaded material for a colour (the water `lam`). Never mutate. */
export function wet(color: number, o: WetOpts = {}): THREE.MeshLambertMaterial {
  const k = `${color}|${o.sway ?? 0}`;
  let m = cache.get(k);
  if (!m) cache.set(k, (m = keep(makeWet(new THREE.MeshLambertMaterial({ color, flatShading: true }), o))));
  return m;
}

/** Cached wet material for vertex-coloured merged geometry (the water `vcol`). */
const vcols = new Map<number, THREE.MeshLambertMaterial>();
export function wetVcol(sway = 0): THREE.MeshLambertMaterial {
  let m = vcols.get(sway);
  if (!m) vcols.set(sway, (m = keep(makeWet(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { sway }))));
  return m;
}

/** A wet material of its own, for creatures that change colour (octopus). */
export function wetOwn(color: number): THREE.MeshLambertMaterial {
  return makeWet(new THREE.MeshLambertMaterial({ color, flatShading: true }));
}

const soaked = new Map<THREE.Material, THREE.Material>();
/**
 * Swap every dry Lambert material under `root` for a wet copy. Lets us build
 * with the engine's helpers (`box`, `makeFigure`, which use the shared `lam`
 * cache) and still get caustics, without touching the engine's materials.
 */
export function soak(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material)) return;
    const mat = m.material as THREE.MeshLambertMaterial;
    if (!mat.isMeshLambertMaterial || mat.userData.wet) return;
    let w = soaked.get(mat);
    if (!w) soaked.set(mat, (w = keep(makeWet(mat.clone()))));
    m.material = w;
  });
}
