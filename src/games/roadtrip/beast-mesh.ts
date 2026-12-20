// Drawing the 3D animals (beast-geo.ts, posed by beast-pose.ts): one instanced mesh per
// species, every animal of it in one draw call. Each instance's bones are a row of a float
// texture (twenty 3x4 matrices) that the vertex shader reads by gl_InstanceID and blends
// (two bones a vertex); its breed picks a row of the palette (coat, belly, points, muzzle,
// hooves, eyes, horn, face, mane, tail tip, ears, patches), with holstein and pied patches
// and a grey's dapples painted by noise on the body's rest shape, so they move with it.
// Lambert, so the sun, the sky, the shadows and the haze light them like the trees; snow
// dusts their backs; and each has a soft shadow on the ground under it, tilted with the slope.
import * as THREE from 'three';
import { buildBeast, SPECS, BeastSpec, NBONES, NREG, R } from './beast-geo';
import { Beast, beastEvery, beastFrameNo } from './beast-pose';
import { floraU } from './flora-mat';

// ---- Breeds: a palette row each ------------------------------------------------------------

type Pal = Partial<Record<keyof typeof R, string>> & { patch?: [string, number, number] };
/** Every breed's colours (sRGB); anything unset falls back to the coat (eyes dark, hooves dark). */
const BREEDS: Record<string, Pal> = {
  doe: { COAT: '#9c6b42', BELLY: '#eee6d8', POINTS: '#6e4a30', FACE: '#8e6844', MUZZLE: '#d8ccb8', NOSE: '#1c1614', HOOF: '#2a2220', EARIN: '#8e6440', TIP: '#f4efe6', LEG: '#946540' },
  stag: { COAT: '#8a5a36', BELLY: '#e6dccb', POINTS: '#5c3c26', FACE: '#7e5636', MUZZLE: '#d2c6b0', NOSE: '#1c1614', HOOF: '#2a2220', EARIN: '#7a5232', HORN: '#d6c6a4', TIP: '#f4efe6', LEG: '#84583a' },
  holstein: { COAT: '#ece8de', BELLY: '#f4f0e8', POINTS: '#eae4d8', FACE: '#ece8de', MUZZLE: '#d9a89a', NOSE: '#b88a80', HOOF: '#3a3230', EARIN: '#1e1c1c', MANE: '#ece8de', HORN: '#d8ccb4', patch: ['#1c1a1a', 0.48, 2.6] },
  jersey: { COAT: '#a8703e', BELLY: '#c09060', POINTS: '#5e3a22', FACE: '#9a6438', MUZZLE: '#2e2420', NOSE: '#1e1816', HOOF: '#2a2220', EARIN: '#8a5a32', MANE: '#2e2420', HORN: '#d8ccb4', LEG: '#9a6638' },
  hereford: { COAT: '#8c3c20', BELLY: '#f0e8dc', POINTS: '#f0e8dc', FACE: '#f2ebe0', MUZZLE: '#e6cfc0', NOSE: '#d4a898', HOOF: '#3a3028', EARIN: '#8c3c20', MANE: '#f0e8dc', HORN: '#d8ccb4', LEG: '#8c3c20' },
  sheep: { COAT: '#e2d8c0', BELLY: '#d8ccb2', POINTS: '#2e2826', FACE: '#2e2826', MUZZLE: '#2a2422', NOSE: '#161212', HOOF: '#1e1a18', EARIN: '#2e2826', LEG: '#2e2826' },
  lamb: { COAT: '#efe8d6', BELLY: '#e6dcc6', POINTS: '#3a3230', FACE: '#3e3432', MUZZLE: '#3a3230', NOSE: '#1e1a18', HOOF: '#2a2422', EARIN: '#3e3432', LEG: '#3a3230' },
  bay: { COAT: '#7a4226', BELLY: '#7e4628', POINTS: '#1e1614', FACE: '#74402a', MUZZLE: '#3a2a24', NOSE: '#2a1e1a', HOOF: '#2a2420', EARIN: '#6a3a22', MANE: '#1e1614', LEG: '#7a4226' },
  chestnut: { COAT: '#a2562a', BELLY: '#a85c30', POINTS: '#94502a', FACE: '#9a5228', MUZZLE: '#5a3424', NOSE: '#3a2218', HOOF: '#4a3a30', EARIN: '#8a4822', MANE: '#8a4220', LEG: '#a2562a' },
  grey: { COAT: '#b8b6ae', BELLY: '#c8c6be', POINTS: '#6e6c68', FACE: '#a8a69e', MUZZLE: '#4a4644', NOSE: '#2e2a28', HOOF: '#3a3634', EARIN: '#9a9890', MANE: '#e8e6de', LEG: '#b0aea6', patch: ['#dcdad2', 0.36, 9] },
  goat: { COAT: '#e8e2d4', BELLY: '#e2dccc', POINTS: '#ddd6c6', FACE: '#ece6d8', MUZZLE: '#c8a898', NOSE: '#8a6a60', HOOF: '#4a4038', EARIN: '#e2dccc', HORN: '#8a7a66', MANE: '#d6cebe' },
  pied: { COAT: '#e6dccb', BELLY: '#e6dccb', POINTS: '#e0d6c4', FACE: '#e6dccb', MUZZLE: '#5a4a40', NOSE: '#2a2220', HOOF: '#3a3028', EARIN: '#5a3e2a', HORN: '#8a7a66', MANE: '#5a3e2a', patch: ['#5a3e2a', 0.46, 3.2] },
  fox: { COAT: '#c4622a', BELLY: '#f0e6d8', POINTS: '#2a201c', FACE: '#c86830', MUZZLE: '#f0e6d8', NOSE: '#1a1414', HOOF: '#2a201c', EARIN: '#b85a26', TIP: '#f4efe6', LEG: '#b45a28' },
  rabbit: { COAT: '#8a7458', BELLY: '#e8e0d0', POINTS: '#86704e', FACE: '#86704e', MUZZLE: '#a8927a', NOSE: '#5a4038', HOOF: '#8a7458', EARIN: '#7a6448', TIP: '#f4f0ea', LEG: '#8a7458' },
  marmot: { COAT: '#8a6a48', BELLY: '#b89870', POINTS: '#4a3a2c', FACE: '#5e4c3a', MUZZLE: '#c8b8a0', NOSE: '#2a201a', HOOF: '#3a2e24', EARIN: '#5e4c3a', LEG: '#7a5c3e' },
};
export const BREED_ROW: Record<string, number> = Object.fromEntries(Object.keys(BREEDS).map((b, i) => [b, i]));
const NBREED = Object.keys(BREEDS).length;

let palTex: THREE.DataTexture | null = null;
function palette(): THREE.DataTexture {
  if (palTex) return palTex;
  const data = new Float32Array(NREG * NBREED * 4);
  const c = new THREE.Color();
  Object.values(BREEDS).forEach((p, row) => {
    for (const [name, col] of Object.entries(R)) {
      const k = (row * NREG + col) * 4;
      let hex = (p as Record<string, string>)[name];
      if (!hex)
        hex =
          name === 'EYE'
            ? '#0e0b0a'
            : name === 'HOOF'
              ? '#2a2420'
              : name === 'NOSE'
                ? '#2a2220'
                : name === 'HORN'
                  ? '#cfc2a6'
                  : name === 'TIP' || name === 'MANE' || name === 'LEG' || name === 'EARIN' || name === 'FACE'
                    ? (p.COAT as string)
                    : name === 'BELLY'
                      ? (p.COAT as string)
                      : (p.COAT as string);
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

// ---- The material ----------------------------------------------------------------------------

const VS_PARS = /* glsl */ `
  attribute vec2 aBone;
  attribute float aW;
  attribute vec2 aReg;
  attribute vec2 aKind;
  uniform highp sampler2D uBones;
  flat varying float vReg;
  flat varying vec2 vKind;
  varying float vBelly;
  varying vec3 vRest;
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
  flat varying float vReg;
  flat varying vec2 vKind;
  varying float vBelly;
  varying vec3 vRest;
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
    vec4 coat = pal(reg);
    vec3 col = coat.rgb;
    // The pale underside (belly, throat, a deer's tail).
    if (reg == ${R.COAT} || reg == ${R.FACE} || reg == ${R.LEG}) col = mix(col, pal(${R.BELLY}).rgb, clamp(vBelly, 0.0, 1.0));
    else if (reg == ${R.TIP}) col = mix(col, pal(${R.BELLY}).rgb, 0.0);
    // Patches (holstein, pied goat) and dapples (a grey), on the rest shape so they move with it.
    vec4 pt = pal(${R.PATCH});
    if (pt.a > 0.0 && (reg == ${R.COAT} || reg == ${R.FACE} || reg == ${R.LEG} || reg == ${R.POINTS})) {
      float f = pal(${R.COAT}).a;
      vec3 q = vRest * f + vec3(vKind.y * 31.7, vKind.y * 17.3, vKind.y * 5.1);
      float n = bN(q) * 0.65 + bN(q * 2.3 + 7.0) * 0.35;
      float k = smoothstep(1.0 - pt.a - 0.03, 1.0 - pt.a + 0.03, n);
      col = mix(col, pt.rgb, k);
    }
    // A fine grain of hair, and a little variety between animals.
    if (reg != ${R.EYE} && reg != ${R.HOOF} && reg != ${R.HORN}) col *= 0.93 + 0.1 * bN(vRest * 38.0) + (fract(vKind.y * 7.31) - 0.5) * 0.08;
    // A wet glint in the eye; horn darker at the base.
    if (reg == ${R.EYE}) col += 0.05;
    // Snow settling on backs.
    col = mix(col, vec3(0.92, 0.93, 0.96), uSnow * 0.4 * smoothstep(0.55, 0.95, vUpW));
    diffuseColor.rgb = col;
  }`;

/** One material per mesh (its own bones texture); one program for every species. */
function beastMaterial(bones: THREE.DataTexture): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uBones = { value: bones };
    sh.uniforms.uPal = { value: palette() };
    sh.uniforms.uSnow = floraU.uSnow;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${VS_PARS}`)
      .replace(
        '#include <skinbase_vertex>',
        `mat4 bSkin = boneMat(aBone.x) * (1.0 - aW) + boneMat(aBone.y) * aW;
        vReg = aReg.x;
        vBelly = aReg.y;
        vKind = aKind;
        vRest = position;`,
      )
      .replace('#include <skinnormal_vertex>', 'objectNormal = normalize(mat3(bSkin) * objectNormal);')
      .replace('#include <skinning_vertex>', 'transformed = (bSkin * vec4(transformed, 1.0)).xyz;')
      .replace('#include <defaultnormal_vertex>', '#include <defaultnormal_vertex>\nvUpW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal).y;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${FS_PARS}`).replace('#include <color_fragment>', `#include <color_fragment>\n${FS_COLOR}`);
  };
  m.customProgramCacheKey = () => 'beast-v1';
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
/** A species' mesh (built once, shared). */
export function beastGeometry(name: string): THREE.BufferGeometry {
  let g = geos.get(name);
  if (!g) geos.set(name, (g = buildBeast(SPECS[name])));
  return g;
}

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
    // (Only the per-instance attribute is this mesh's own; the rest is shared with the species.)
    const src = beastGeometry(species);
    const geo = new THREE.BufferGeometry();
    for (const k of Object.keys(src.attributes)) geo.setAttribute(k, src.attributes[k]);
    geo.setIndex(src.index);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 3);
    geo.userData.shared = true;
    this.kind = new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2);
    this.kind.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aKind', this.kind);
    this.mesh = new THREE.InstancedMesh(geo, beastMaterial(this.bones), cap);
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
      for (const k of Object.keys(src.attributes)) geo.deleteAttribute(k);
      geo.setIndex(null);
      geo.dispose();
    });
  }

  begin(): void {
    this.n = 0;
  }

  /** Add an animal (posed now), with its breed (a palette row) and a number of its own (0..1) for its patches. */
  add(b: Beast, breed: number, seed: number): void {
    if (this.n >= this.cap) return;
    const i = this.n++;
    // Far away a pose changes too little to see each frame: posed in turns (beast-pose.ts beastEvery).
    const every = beastEvery(b.x, b.z);
    const f = beastFrameNo();
    const cache = b.cache ?? (b.cache = new Float32Array(ROW));
    if (every === 1 || b.posed < 0 || (f + b.lod) % every === 0 || f - b.posed >= every) {
      b.solve(cache, 0);
      b.posed = f;
    }
    this.data.set(cache, i * ROW);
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
    this.mesh.count = n;
    this.shadow.count = n;
    this.mesh.visible = this.shadow.visible = n > 0;
    if (!n) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.shadow.instanceMatrix.needsUpdate = true;
    this.kind.needsUpdate = true;
    this.bones.needsUpdate = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.mesh.dispose();
    this.shadow.dispose();
  }
}
