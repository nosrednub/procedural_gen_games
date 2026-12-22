// Real grass near the road: clumps of curved blades, instanced per tile.
//
// One clump is a handful of blades, each a tapering strip of four segments that
// bends forward as it rises. Blades run dark at the root (shaded by the rest of
// the clump) to light at the tip, take their colours from the landscape's grass
// (grass-colors.ts, the ground under them uses the same), shine with the sun
// behind them, bow in the gusts that roll across the fields (the same wind waves
// as every other plant), and shrink away to nothing with distance from the car,
// so there is no edge where the grass stops.
import * as THREE from 'three';
import { floraU, WIND_GLSL } from './flora-mat';
import { grassTable, GRASS_FAMILIES } from './grass-colors';

/** Where the blades shrink away (metres from the camera). */
export const BLADE_FADE: [number, number] = [42, 68];

/** The clump: blades around a small root circle. position = blade centre line, aSide = half-width vector. */
function clumpGeometry(BLADES: number, SEGS: number, wide: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const side: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let b = 0; b < BLADES; b++) {
    const a0 = b * 2.39996 + rnd() * 0.6;
    const rr = 0.02 + Math.sqrt(rnd()) * 0.26;
    const rx = Math.cos(a0) * rr;
    const rz = Math.sin(a0) * rr;
    // Lean outward (mostly) and bend over more toward the tip.
    const lean = a0 + (rnd() - 0.5) * 1.2;
    const lx = Math.cos(lean);
    const lz = Math.sin(lean);
    const h = (0.3 + rnd() * 0.32) * (1.15 - rr * 1.2);
    const bend = (0.12 + rnd() * 0.4) * h;
    const w = (0.011 + rnd() * 0.01) * wide;
    // The blade's face turns across its lean.
    const sx = -lz;
    const sz = lx;
    const base = pos.length / 3;
    for (let k = 0; k <= SEGS; k++) {
      const t = k / SEGS;
      const x = rx + lx * (bend * t * t + 0.04 * t);
      const z = rz + lz * (bend * t * t + 0.04 * t);
      const y = h * t * (1 - 0.18 * t * t);
      const ww = w * (1 - t * 0.92);
      for (const s of [-1, 1]) {
        pos.push(x, y, z);
        side.push(sx * ww * s, 0, sz * ww * s);
        // Dome normals: out from the clump's centre and mostly up, so a clump shades as a soft mound.
        const nx = x * 2 + lx * 0.4;
        const nz = z * 2 + lz * 0.4;
        const l = Math.hypot(nx, 0.9, nz);
        nrm.push(nx / l, 0.9 / l, nz / l);
        uv.push(s * 0.5 + 0.5, t);
      }
      if (k < SEGS) {
        const i = base + k * 2;
        idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Near the road a clump has many fine blades; further out fewer, wider ones (the same mass of green). */
const CLUMP = clumpGeometry(12, 3, 1);
const CLUMP_FAR = clumpGeometry(6, 2, 1.7);
/** Clumps further than this from the road use the simpler clump. */
export const BLADE_FAR = 22;

/** Shared by all blade materials: the season's colours (linear) for every grass family. */
const bladeU = {
  uGrass: { value: grassTable() },
  uFadeA: { value: BLADE_FADE[0] },
  uFadeB: { value: BLADE_FADE[1] },
  /** The share of clumps drawn (each clump's own random number against it). */
  uDensity: { value: 1 },
};

/**
 * How thick the grass stands (0..1 of the clumps) and where the blades fade (m): the frame governor
 * thins it and draws it in on a slow device (quality.ts). Never further than BLADE_FADE, which the
 * tiles plant out to.
 */
export function setGrass(density: number, fade: [number, number], now = false): void {
  grassWant[0] = density;
  grassWant[1] = Math.min(fade[0], BLADE_FADE[0]);
  grassWant[2] = Math.min(fade[1], BLADE_FADE[1]);
  if (now) easeGrass(1e9);
}
const grassWant = [1, BLADE_FADE[0], BLADE_FADE[1]];
/** Each frame: the grass eases to what setGrass asked for over about a second (a change never pops). */
export function easeGrass(dt: number): void {
  const k = Math.min(1, dt * 2.5);
  const u = bladeU;
  u.uDensity.value += (grassWant[0] - u.uDensity.value) * k;
  u.uFadeA.value += (grassWant[1] - u.uFadeA.value) * k;
  u.uFadeB.value += (grassWant[2] - u.uFadeB.value) * k;
}

function bladeMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, floraU, bladeU);
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec3 aSide;
        attribute vec4 aG;
        uniform float uTime, uSeason, uWind, uWindPhase, uSnow, uFadeA, uFadeB, uDensity;
        uniform vec2 uWindDir;
        uniform vec3 uGrass[${GRASS_FAMILIES * 8}];
        varying float vH, vGust;
        varying vec3 vBase, vTip;
        ${WIND_GLSL}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        // Root (aG.x random, aG.y family, aG.z colour jitter, aG.w height).
        vec4 wr = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float cd = length(wr.xz - cameraPosition.xz);
        // (Thinned on a slow device: a share of the clumps folds away to nothing, the rest stay.)
        float fade = (1.0 - smoothstep(uFadeA, uFadeB, cd)) * step(aG.x, uDensity);
        float t = uv.y;
        vH = t;
        // Season colours: this season's and the next, blended.
        {
          float s = mod(uSeason + (aG.x - 0.5) * 0.25, 4.0);
          float a = floor(s);
          float f = smoothstep(0.2, 0.8, fract(s));
          int fam = int(aG.y + 0.5) * 8;
          int ia = fam + int(a) * 2;
          int ib = fam + int(mod(a + 1.0, 4.0)) * 2;
          vBase = mix(uGrass[ia], uGrass[ib], f);
          vTip = mix(uGrass[ia + 1], uGrass[ib + 1], f);
          vec3 j = vec3(1.0 + aG.z * 0.16, 1.0 + aG.z * 0.1, 1.0 - aG.z * 0.08);
          vTip *= j;
          vBase *= mix(vec3(1.0), j, 0.5);
        }
        // Widen with distance so blades never shrink below a pixel and sparkle.
        transformed += aSide * (1.0 + cd * 0.035);
        // Deep snow lays the grass down and buries it.
        transformed.y *= aG.w * (1.0 - uSnow * 0.75);
        transformed *= fade;`,
      )
      .replace(
        '#include <project_vertex>',
        `vec4 wp = instanceMatrix * vec4(transformed, 1.0);
        {
          // Sway: tips move, roots stay; a gust bows the whole field the same way and shows the paler side.
          vec2 w = wr.xz;
          float gust = windWave(w);
          vGust = gust * t;
          float sw = sin(uTime * 1.9 + w.x * 0.37 + w.y * 0.23 + aG.x * 6.0) * 0.6 + sin(uTime * 3.7 + w.x * 1.1 + aG.x * 11.0) * 0.3;
          float k = (0.35 + uWind) * t * t * fade * aG.w;
          vec2 across = vec2(-uWindDir.y, uWindDir.x);
          wp.xz += (uWindDir * (gust * 0.34 + sw * 0.05) + across * sw * 0.04) * k;
          wp.y -= gust * 0.1 * k;
        }
        vec4 mvPosition = modelViewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uSunV, uSunC;
        uniform float uSnow;
        varying float vH, vGust;
        varying vec3 vBase, vTip;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec3 c = mix(vBase, vTip, smoothstep(0.0, 1.0, vH));
          // Dark roots: the clump shades its own heart.
          c *= mix(0.42, 1.0, smoothstep(0.0, 0.55, vH));
          c *= 1.0 + vGust * 0.22;
          // Snow on the tips.
          c = mix(c, vec3(0.86, 0.88, 0.92), uSnow * smoothstep(0.4, 0.9, vH) * 0.8);
          diffuseColor.rgb = c;
        }`,
      )
      .replace('#include <normal_fragment_maps>', `normal = normalize(vNormal);`)
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        {
          // Sun through the blades, most at the tips.
          float back = pow(saturate(dot(normalize(-vViewPosition), uSunV)), 4.0);
          reflectedLight.directDiffuse += uSunC * diffuseColor.rgb * RECIPROCAL_PI * (back * 1.8 + 0.2) * vH * 0.8;
        }`,
      );
  };
  m.customProgramCacheKey = () => 'grass-blades';
  return m;
}

let MAT: THREE.MeshLambertMaterial | null = null;

/** One clump to plant: root position, yaw, size, and its family (grass-colors) and height. */
export interface Clump {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Overall size (1 = blades about 0.55..1 m before height). */
  s: number;
  fam: number;
  /** 0..1.4 height of the blades (relative to their width). */
  h: number;
  r: number;
}

const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const v = new THREE.Vector3();
const sc = new THREE.Vector3();
const up = new THREE.Vector3(0, 1, 0);

/**
 * One instanced mesh of clumps for a tile. Returns the mesh (or null), so the tile
 * can hide it when the car is far away (it would only draw shrunk-away clumps).
 */
export function bladeClumps(group: THREE.Group, list: Clump[], far = false): THREE.InstancedMesh | null {
  if (!list.length) return null;
  MAT ??= bladeMaterial();
  // A copy of the clump per tile (a few KB): the tile frees its own geometry when it goes,
  // and buffers shared between geometries would be freed under the others' feet.
  const g = (far ? CLUMP_FAR : CLUMP).clone();
  const aG = new Float32Array(list.length * 4);
  const im = new THREE.InstancedMesh(g, MAT, list.length);
  list.forEach((c, i) => {
    q.setFromAxisAngle(up, c.yaw);
    m4.compose(v.set(c.x, c.y - 0.03, c.z), q, sc.set(c.s, c.s, c.s));
    im.setMatrixAt(i, m4);
    aG[i * 4] = c.r;
    aG[i * 4 + 1] = c.fam;
    aG[i * 4 + 2] = ((c.r * 7.13) % 1) * 2 - 1;
    aG[i * 4 + 3] = c.h;
  });
  g.setAttribute('aG', new THREE.InstancedBufferAttribute(aG, 4));
  im.computeBoundingSphere();
  if (im.boundingSphere) im.boundingSphere.radius += 2;
  // Only the near clumps are inside the sun's shadow box.
  im.receiveShadow = !far;
  im.castShadow = false;
  im.userData.dynamic = true;
  group.add(im);
  return im;
}
