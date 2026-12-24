// Strips: what runs along the road, built in short lengths of road (s) ahead of
// the car and dropped behind it. The road surface and its paint, the power poles
// and their wires, the fences. Other modules add to each strip (bridges,
// junctions, things by the roadside) through `decorate`.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RNG, hash3, lerp } from '../../engine/rng';
import { batchStatic, lam, mesh, boxGeo } from '../../engine/kit';
import { freeGeometry } from './free';
import { lane } from './lane';
import { Route, ROAD, EDGE, PoleRun, FenceRun } from './route';
import type { Tick, CarView } from './land';
import { groundTex } from './ground-shade';
import { env } from './env';
import { airLight, skyTint } from './weather';

/**
 * The weather on the road, for its materials: snow on it (env.roadSnow) and on the ground beside it
 * (env.snowCover), how wet it is, the sky it reflects when wet, and the light in the air (for the
 * unlit paint). Exported so other road surfaces (junctions, works) can share it: see `roadWeather`.
 */
export const ROAD_WX = {
  uRS: { value: 0 },
  uSC: { value: 0 },
  uWet: { value: 0 },
  uSkyT: { value: new THREE.Color(0.6, 0.64, 0.7) },
  uAir: { value: new THREE.Color(1, 1, 1) },
};
/**
 * Asphalt seen up close and far off (shared with the side roads, traffic-site.ts): fine aggregate
 * in two octaves of smooth noise with a few pale stones, each faded out once it would be smaller
 * than a pixel (so nothing shimmers or makes moire); slow patches of tone; a few sealed cracks
 * meandering across in black tar, as many as `loops` (0..1) asks (the main road draws its own, along
 * the road). `px` is metres per pixel (length(fwidth(wp))). Returns the tone multiplier; `tar` 0..1
 * where a tar seal lies.
 */
export const ASPHALT_GLSL = /* glsl */ `
  float asH(vec2 p) { p = mod(p, 4096.0); vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float asN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(asH(i), asH(i + vec2(1, 0)), f.x), mix(asH(i + vec2(0, 1)), asH(i + vec2(1, 1)), f.x), f.y); }
  // A line of width w (metres) along the zero of f, kept a pixel wide at least and faded with distance.
  float asLine(float f, float w, float px) { float fw = max(fwidth(f), 1e-5); return (1.0 - smoothstep(w, w + fw * 1.2, abs(f))) * clamp(w / max(fw, 1e-5) * 1.5, 0.0, 1.0); }
  float asphaltTone(vec2 wp, float px, float loops, out float tar) {
    mat2 r1 = mat2(0.8, -0.6, 0.6, 0.8);
    // Aggregate: stones of a centimetre or two in the binder, then the coarser chips.
    float f1 = 1.0 - smoothstep(0.012, 0.035, px);
    float f2 = 1.0 - smoothstep(0.035, 0.11, px);
    float f3 = 1.0 - smoothstep(0.12, 0.4, px);
    float a1 = asN(wp * 37.0) - 0.5;
    float a2 = asN(r1 * wp * 13.0 + 3.7) - 0.5;
    float a3 = asN(r1 * r1 * wp * 4.1 + 9.1) - 0.5;
    float stones = smoothstep(0.8, 0.93, asN(r1 * wp * 21.0 + 17.0)) * f1;
    float k = 1.0 + a1 * 0.34 * f1 + a2 * 0.26 * f2 + a3 * 0.14 * f3 + stones * 0.3;
    // Broad tone: older, greyer stretches and darker, richer ones (no blocks, no grid).
    k *= 1.0 + (asN(wp * 0.11 + 4.0) - 0.5) * 0.2 + (asN(r1 * wp * 0.47 + 8.0) - 0.5) * 0.12 + (asN(r1 * wp * 1.9 + 2.0) - 0.5) * 0.06;
    // Sealed cracks: a few long wandering lines of tar, here and there.
    float c1 = asN(wp * 0.16 + 31.0) - 0.5;
    float c2 = asN(r1 * wp * 0.23 + 47.0) - 0.5;
    float m1 = smoothstep(0.55, 0.7, asN(wp * 0.03 + 5.0));
    float m2 = smoothstep(0.6, 0.75, asN(wp * 0.027 + 61.0));
    tar = max(asLine(c1 + (asN(wp * 2.3) - 0.5) * 0.012, 0.008, px) * m1, asLine(c2 + (asN(wp * 2.9 + 2.0) - 0.5) * 0.01, 0.007, px) * m2) * loops;
    return k;
  }`;

/** Each frame: the road's weather from env. */
function roadWeather(): void {
  ROAD_WX.uRS.value = env.roadSnow;
  ROAD_WX.uSC.value = env.snowCover;
  ROAD_WX.uWet.value = Math.min(1, env.wet * 1.1);
  ROAD_WX.uSkyT.value.copy(skyTint);
  ROAD_WX.uAir.value.copy(airLight);
}
export const WX_GLSL = /* glsl */ `
  uniform float uRS, uSC, uWet;
  uniform vec3 uSkyT, uAir;
  float wxh(vec2 p) { p = mod(p, 4096.0); p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
  float wxn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(wxh(i), wxh(i + vec2(1, 0)), f.x), mix(wxh(i + vec2(0, 1)), wxh(i + vec2(1, 1)), f.x), f.y); }
`;

export const STRIP = 80;
/** Road kept this far behind and ahead of the car (metres of s). */
const BEHIND = 260;
const AHEAD = 2400;
/** Poles, fences and roadside things only this far ahead (they're small at a distance). */
export const DETAIL_AHEAD = 900;
/**
 * On hairpins the road far along (or back) in s can be close by on the ground: strips this near
 * (metres, straight line) are detailed whatever their s, and those behind are kept while this near,
 * looked for this far back along the road.
 */
const NEAR_DETAIL = 520;
const NEAR_KEEP = 420;
const NEAR_BACK = 1600;

export interface StripCtx {
  route: Route;
  s0: number;
  s1: number;
  /** Add things here, in world coordinates. */
  group: THREE.Group;
  rng: RNG;
  /** True when this strip is far ahead: skip small details. */
  far: boolean;
  tick(fn: Tick): void;
}
export type StripDecorator = (c: StripCtx) => void;

interface Strip {
  i: number;
  group: THREE.Group;
  ticks: Tick[];
  detailed: boolean;
}

const ASPHALT = paved(new THREE.MeshLambertMaterial({ color: 0x5e5c60 }), 0.22);
const GRAVEL = shoulder(new THREE.MeshLambertMaterial({ color: 0x9c8c74 }));

/**
 * The gravel shoulder: the soil-and-stones scan (ground-shade.ts, CC0) at two scales
 * (the second turned, so it never visibly repeats), its normals tipping the light,
 * and soft patches of darker and lighter grit.
 */
function shoulder(m: THREE.MeshLambertMaterial): THREE.MeshLambertMaterial {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uGrassT: groundTex.uGrassT, uNorT: groundTex.uNorT }, ROAD_WX);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vW;
        uniform sampler2D uGrassT, uNorT;
        ${WX_GLSL}
        float sh1(vec2 p) { p = mod(p, 4096.0); p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
        float sn1(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(sh1(i), sh1(i + vec2(1, 0)), f.x), mix(sh1(i + vec2(0, 1)), sh1(i + vec2(1, 1)), f.x), f.y); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 sp = mod(vW.xz, 4096.0);
        mat2 sr = mat2(0.8, -0.6, 0.6, 0.8);
        vec2 sA = sp / 1.3, sB = sr * sp / 4.7 + 0.29;
        float gA = texture2D(uGrassT, sA).a * 2.0, gB = texture2D(uGrassT, sB).a * 2.0;
        float gl = mix(gA, gB, 0.4);
        diffuseColor.rgb *= 1.0 + (gl - 1.0) * 1.1;
        diffuseColor.rgb *= 0.86 + 0.26 * sn1(sp * 0.35) + 0.1 * (sn1(sp * 0.07 + 9.0) - 0.5);
        vec3 sNP = vec3(0.0);
        {
          vec4 na = texture2D(uNorT, sA) * 2.0 - 1.0, nb = texture2D(uNorT, sB) * 2.0 - 1.0;
          vec2 nxy = mix(na.zw, nb.zw, 0.4);
          sNP = vec3(nxy.x, 0.0, -nxy.y) * 0.9;
        }
        // Snow lies on the gravel before the road (and with the fields); wet, it darkens.
        float gThr = 0.32 + (wxn(sp * 0.5) - 0.5) * 0.45 + (gl - 1.0) * 0.15;
        float gSk = smoothstep(gThr - 0.07, gThr + 0.07, max(uRS * 1.4, uSC * 0.95));
        diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.3 * uWet), vec3(0.9, 0.91, 0.94) * (0.94 + 0.06 * gA), gSk);
        sNP *= 1.0 - gSk * 0.8;`,
      )
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + mat3(viewMatrix) * sNP);');
  };
  m.customProgramCacheKey = () => 'rt-shoulder';
  return m;
}

/** Asphalt and gravel with grain (fixed in the world), worn lighter along the wheel tracks. */
function paved(m: THREE.MeshLambertMaterial, grain: number): THREE.MeshLambertMaterial {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uGrain = { value: grain };
    Object.assign(sh.uniforms, ROAD_WX);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW;\nattribute float aD;\nattribute float aS;\nvarying float vD;\nvarying float vS;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position;\nvD = aD;\nvS = aS;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vW;
        varying float vD;
        varying float vS;
        uniform float uGrain;
        ${WX_GLSL}
        ${ASPHALT_GLSL}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // ---- The surface: aggregate and tone (fixed in the world), then what the years do to a road ----
        vec2 wp = mod(vW.xz, 4096.0);
        float px = length(fwidth(wp));
        float tar;
        float tone = asphaltTone(wp, px, 0.0, tar);
        // Along the road (vS, metres, continuous across strips) and across it (vD: 0 is the car's lane, -3.6 the other).
        float tracks = 1.0 - smoothstep(0.12, 0.42, min(abs(abs(vD) - 0.8), abs(abs(vD + 3.6) - 0.8)));
        float laneMid = 1.0 - smoothstep(0.15, 0.5, min(abs(vD), abs(vD + 3.6)));
        // Wheel tracks: polished smoother and a little paler (the stones worn flat); a dark drip line down each lane's middle.
        tone = mix(tone, 1.0 + (tone - 1.0) * 0.45, tracks * 0.8) * (1.0 + 0.07 * tracks);
        tone *= 1.0 - laneMid * 0.07 * (0.6 + 0.8 * asN(vec2(vS * 0.4, vD * 3.0)));
        // Patches: rectangles of newer, darker, finer asphalt where the road was dug up, square to the road, with a tar edge.
        float cell = floor(vS / 16.0);
        float ph0 = asH(vec2(cell, 7.0)), ph1 = asH(vec2(cell, 13.0)), ph2 = asH(vec2(cell, 29.0));
        float pu = vS - cell * 16.0;
        float pu0 = 1.0 + ph1 * 6.0, pu1 = pu0 + 1.5 + ph2 * 7.0;
        float pd0 = ph1 > 0.5 ? -1.0 - ph2 * 0.8 : -4.6 + ph2 * 0.6, pd1 = pd0 + 1.4 + ph0 * 1.6;
        float pDist = max(max(pu0 - pu, pu - pu1), max(pd0 - vD, vD - pd1));
        float onPatch = step(ph0, 0.16) * (1.0 - smoothstep(-0.01, 0.01 + px, pDist));
        tone = mix(tone, 0.9 + (tone - 1.0) * 0.6, onPatch);
        tar = max(tar, step(ph0, 0.16) * asLine(pDist, 0.025, px));
        // Seams: the joint between the two lanes' passes, just off the centre line, and now and then a crack straight across, sealed.
        tar = max(tar, asLine(vD + 1.8 - 0.28 + (asN(vec2(vS * 0.7, 3.0)) - 0.5) * 0.04, 0.018, px) * smoothstep(0.35, 0.55, asN(vec2(vS * 0.02, 9.0))));
        float tc = floor(vS / 32.0);
        float tu = vS - tc * 32.0 - (4.0 + asH(vec2(tc, 3.0)) * 24.0) - (asN(vec2(vD * 1.3, tc)) - 0.5) * 0.5 - vD * (asH(vec2(tc, 5.0)) - 0.5) * 0.3;
        tar = max(tar, step(asH(vec2(tc, 11.0)), 0.3) * asLine(tu, 0.014, px));
        // Cracks running along the road, wandering a little, sealed, for a stretch here and there (in each lane).
        float lc = vD - (vD > -1.8 ? 0.35 : -3.95) - (asN(vec2(vS * 0.045, 21.0)) - 0.5) * 1.4 - (asN(vec2(vS * 0.6, 5.0)) - 0.5) * 0.05;
        tar = max(tar, asLine(lc, 0.008, px) * smoothstep(0.62, 0.7, asN(vec2(vS * 0.012, vD > -1.8 ? 31.0 : 37.0))));
        // The edges: crazed into small plates (alligator cracking), ravelled pale and open, worst where the road crumbles.
        float edgeD = min(vD + 5.4, 2.6 - vD);
        float edgeK = (1.0 - smoothstep(0.04, 0.22 + 0.4 * asN(vec2(vS * 0.07, 1.0)), edgeD)) * smoothstep(0.4, 0.65, asN(vec2(vS * 0.05, vD > -1.8 ? 2.0 : 4.0)));
        float crack = 0.0;
        if (edgeK > 0.01 && px < 0.08) {
          vec2 cp = vec2(vS * 2.6, vD * 3.4 + asN(vec2(vS * 1.7, vD * 2.0)) * 0.6);
          vec2 ci = floor(cp), cf = fract(cp);
          float d1 = 8.0, d2 = 8.0;
          for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
            vec2 o = vec2(float(i), float(j));
            vec2 pnt = o + vec2(asH(ci + o), asH(ci + o + 19.0)) * 0.8 + 0.1;
            float dd = length(pnt - cf);
            if (dd < d1) { d2 = d1; d1 = dd; } else if (dd < d2) d2 = dd;
          }
          crack = asLine(d2 - d1, 0.025, px) * smoothstep(0.0, 0.5, edgeK) * (1.0 - smoothstep(0.02, 0.06, px));
        }
        tone *= 1.0 + edgeK * 0.08 * (asN(wp * 6.0) - 0.3);
        tone *= 1.0 - crack * 0.38;
        tone = mix(tone, 0.55, tar * 0.65);
        diffuseColor.rgb *= tone;
        // Snow: first along the edges and the centre line, then between the wheel tracks, the
        // tracks last (and packed grey even when the road is white over).
        float nA = wxn(vW.xz * 0.3);
        float nB = wxn(vW.xz * 1.9 + 7.0);
        float rEdge = max(smoothstep(1.2, 2.5, vD), smoothstep(-4.2, -5.3, vD));
        float rCen = 1.0 - smoothstep(0.12, 0.7, abs(vD + 1.8));
        float rTrk = 1.0 - smoothstep(0.1, 0.36, min(abs(abs(vD) - 0.8), abs(abs(vD + 3.6) - 0.8)));
        float rMid = 1.0 - smoothstep(0.1, 0.45, min(abs(vD), abs(vD + 3.6)));
        float thr = 0.55 - 0.52 * rEdge - 0.36 * rCen - 0.18 * rMid + 0.42 * rTrk + (nA - 0.5) * 0.36 + (nB - 0.5) * 0.12;
        float sk = smoothstep(thr - 0.05, thr + 0.05, uRS * 1.05);
        // (What isn't white yet is grey slush.)
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.5, 0.52) * (0.9 + 0.2 * nB), smoothstep(0.1, 0.6, uRS) * 0.6);
        vec3 snowC = mix(vec3(0.9, 0.91, 0.94), vec3(0.6, 0.6, 0.62), rTrk * 0.75) * (0.95 + 0.1 * nB);
        diffuseColor.rgb = mix(diffuseColor.rgb, snowC, sk);
        // Wet: darker, a sheen of the sky (below); water lies in the wheel ruts and in patches.
        float puddle = smoothstep(0.5, 0.78, nA + rTrk * 0.3);
        float wetK = uWet * (1.0 - sk);
        diffuseColor.rgb *= 1.0 - (0.4 + 0.15 * puddle) * wetK;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          float fres = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 4.0);
          totalEmissiveRadiance += uSkyT * wetK * (0.05 + 0.8 * fres) * (0.45 + 0.55 * puddle) * (0.85 + 0.3 * nB) * (1.0 + tar * 0.8 + tracks * 0.3);
        }`,
      );
  };
  m.customProgramCacheKey = () => 'rt-paved';
  return m;
}
// (One material for both colours, each line carrying its own: a strip's paint is then one draw, not two.)
const PAINT = snowyPaint(new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true }));
const PAINT_Y = new THREE.Color(0xd8b040);
const PAINT_W = new THREE.Color(0xd8d8d0);

/** The road's paint (unlit) goes under the snow early: it lies along the edges and the centre line first. */
function snowyPaint(m: THREE.MeshBasicMaterial): THREE.MeshBasicMaterial {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, ROAD_WX);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vW;\n${WX_GLSL}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float pThr = 0.16 + (wxn(vW.xz * 0.3) - 0.5) * 0.3 + (wxn(vW.xz * 1.9 + 7.0) - 0.5) * 0.1;
        float pSk = smoothstep(pThr - 0.05, pThr + 0.05, uRS);
        diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.25 * uWet), vec3(0.9, 0.91, 0.94) * uAir * 0.92, pSk);`,
      );
  };
  m.customProgramCacheKey = () => 'rt-paint';
  return m;
}
export const WIRE = new THREE.LineBasicMaterial({ color: 0x2a2420 });

// ---- The power lines can be plucked: a wave runs out along the strand from where the
// fingers touched it and dies away; the poles hold still (each span carries aU, 0 at one
// pole and 1 at the next). A few plucks at once, in a ring (the finger slides along).
const PLUCKS = 4;
const pluckU = {
  uPl: { value: Array.from({ length: PLUCKS }, () => new THREE.Vector4(0, -1e4, 0, -99)) },
  uPa: { value: new Array<number>(PLUCKS).fill(0) },
  uT: { value: 0 },
};
let pluckNext = 0;
/** The pluck uniforms (read for testing). */
export const wirePluck = pluckU;
/** Pluck the power line at world (x, y, z), at game time t, with amplitude amp (metres). */
export function pluckWire(x: number, y: number, z: number, t: number, amp: number): void {
  pluckU.uPl.value[pluckNext].set(x, y, z, t);
  pluckU.uPa.value[pluckNext] = amp;
  pluckNext = (pluckNext + 1) % PLUCKS;
}
/** The wire's clock (game seconds). */
export function wireClock(t: number): void {
  pluckU.uT.value = t;
}
const POWER = new THREE.LineBasicMaterial({ color: 0x2a2420 });
POWER.onBeforeCompile = (sh) => {
  Object.assign(sh.uniforms, pluckU);
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>
attribute float aU;
uniform vec4 uPl[${PLUCKS}];
uniform float uPa[${PLUCKS}];
uniform float uT;
varying float vPl;`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
vPl = 0.0;
float node = sin(3.14159 * clamp(aU, 0.0, 1.0));
for (int i = 0; i < ${PLUCKS}; i++) {
  float age = uT - uPl[i].w;
  if (age < 0.0 || age > 3.5 || uPa[i] <= 0.0) continue;
  float d = distance(position.xz, uPl[i].xz);
  // The front runs out at 22 m/s; behind it the strand swings, fading with time and distance.
  float front = smoothstep(age * 22.0 + 1.0, age * 22.0 - 4.0, d);
  float a = uPa[i] * exp(-age * 1.2) * exp(-d * 0.012) * front * node;
  float sw = sin(d * 0.6 - age * 15.0);
  transformed.y += a * sw;
  transformed.x += a * 0.3 * cos(d * 0.45 - age * 11.0);
  // The swinging strand catches the light.
  vPl = max(vPl, a * abs(sw));
}`);
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vPl;')
    .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.93, 0.76), smoothstep(0.08, 0.7, vPl) * 0.75);');
};
const POLE = 0x6e5a44;
const POLE_DARK = 0x5a4a3a;
const INSUL = 0x8aa0a8;
const RAIL = 0x878d90;
const RAIL_POST = 0x5e6266;

export class Strips {
  readonly root = new THREE.Group();
  private strips = new Map<number, Strip>();
  private decorators: StripDecorator[] = [];

  constructor(private route: Route, private seed: number) {}

  decorate(fn: StripDecorator): void {
    this.decorators.push(fn);
  }

  /**
   * One of each wire (fence wire, power line), so their programs compile under the title card
   * (warm.ts): the first fence down the road otherwise stops the picture for a moment to compile.
   */
  warm(): { roots: THREE.Object3D[]; done(): void } {
    const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 0, 0)]);
    g.setAttribute('aU', new THREE.Float32BufferAttribute([0, 1], 1));
    const roots: THREE.Object3D[] = [new THREE.LineSegments(g, WIRE), new THREE.LineSegments(g, POWER)];
    return {
      roots,
      done: () => {
        for (const r of roots) r.removeFromParent();
        g.dispose();
      },
    };
  }

  /** Take every strip down, to be built again (what is laid by the side we drive on has changed: lane.ts). */
  clear(): void {
    for (const st of this.strips.values()) {
      st.group.removeFromParent();
      freeGeometry(st.group);
    }
    this.strips.clear();
  }

  update(dt: number, t: number, car: CarView, budgetMs = 4): void {
    roadWeather();
    const a = Math.floor((car.s - BEHIND) / STRIP);
    const b = Math.floor((car.s + AHEAD) / STRIP);
    /** Straight-line distance from the car to the middle of strip i. */
    const gap = (i: number) => {
      const p = this.route.at((i + 0.5) * STRIP);
      return Math.hypot(p.x - car.x, p.z - car.z);
    };
    for (const [i, st] of this.strips)
      if (i > b || (i < a && (i < a - NEAR_BACK / STRIP || gap(i) > NEAR_KEEP))) {
        st.group.removeFromParent();
        freeGeometry(st.group);
        this.strips.delete(i);
      }
    const t0 = performance.now();
    for (let i = Math.max(0, a); i <= b; i++) {
      const detailed = i * STRIP < car.s + DETAIL_AHEAD || gap(i) < NEAR_DETAIL;
      const st = this.strips.get(i);
      if (st && (st.detailed || !detailed)) continue;
      if (performance.now() - t0 > budgetMs && st) break;
      // A far strip becomes a detailed one as the car comes near.
      if (st) {
        st.group.removeFromParent();
        freeGeometry(st.group);
      }
      this.build(i, detailed);
    }
    for (const st of this.strips.values()) for (const f of st.ticks) f(dt, t, car);
  }

  private build(i: number, detailed: boolean): void {
    const s0 = i * STRIP;
    const s1 = s0 + STRIP;
    const group = new THREE.Group();
    const st: Strip = { i, group, ticks: [], detailed };
    const rng = new RNG(hash3(this.seed, i, 11));
    this.road(group, s0, s1);
    if (detailed) {
      for (const run of this.route.poles) if (run.s1 >= s0 && run.s0 < s1) this.poles(group, run, s0, s1);
      for (const f of this.route.fences) if (f.s1 >= s0 && f.s0 < s1) this.fence(group, f, s0, s1, rng);
      this.rails(group, s0, s1);
    }
    const ctx: StripCtx = { route: this.route, s0, s1, group, rng, far: !detailed, tick: (f) => st.ticks.push(f) };
    for (const d of this.decorators) d(ctx);
    batchStatic(group);
    mergeWires(group);
    this.strips.set(i, st);
    this.root.add(group);
  }

  // ---- The road ---------------------------------------------------------------------

  /** A ribbon across the road from d0 to d1 at height y above the road, sampled every 2 m from s0 to s1. */
  private ribbon(s0: number, s1: number, d0: number, d1: number, y: number, mat: THREE.Material, dash?: [number, number], colour?: THREE.Color): THREE.Mesh | null {
    const r = this.route;
    const pos: number[] = [];
    const col: number[] = [];
    const across: number[] = [];
    const along: number[] = [];
    const idx: number[] = [];
    const p = { x: 0, z: 0 };
    let v = 0;
    const step = 2;
    for (let s = s0; s < s1 - 1e-6; s += step) {
      const e = Math.min(s + step, s1);
      if (dash && ((s % dash[0]) + dash[0]) % dash[0] >= dash[1]) continue;
      // (Along the road, wrapped every 65536 m per quad, never inside one, so it keeps centimetre precision in
      // a float; the 16 and 32 m cells run on across the wrap, the noise jumps once in 65 km.)
      const wrap = Math.floor(s / 65536) * 65536;
      for (const q of [s, e]) {
        const ry = r.roadY(q) + y;
        for (const d of [d0, d1]) {
          r.worldOf(q, d, p);
          pos.push(p.x, ry, p.z);
          if (colour) col.push(colour.r, colour.g, colour.b);
          across.push(d);
          along.push(q - wrap);
        }
      }
      idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2); // counter-clockwise seen from above
      v += 4;
    }
    if (!v) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    // (Across the road, metres from the car's lane centre: where snow settles on it.)
    g.setAttribute('aD', new THREE.Float32BufferAttribute(across, 1));
    g.setAttribute('aS', new THREE.Float32BufferAttribute(along, 1));
    if (colour) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    return m;
  }

  private road(group: THREE.Group, s0: number, s1: number): void {
    // (The ribbons of one material are merged: a strip of road is three draws, gravel, asphalt and paint.)
    const byMat = new Map<THREE.Material, THREE.Mesh[]>();
    const add = (m: THREE.Mesh | null) => m && byMat.set(m.material as THREE.Material, [...(byMat.get(m.material as THREE.Material) ?? []), m]);
    // (On a special trip the ground comes right up to the road: trips.ts.)
    if (!this.route.plan) {
      add(this.ribbon(s0, s1, ROAD.far - 1.1, ROAD.far, 0.02, GRAVEL));
      add(this.ribbon(s0, s1, ROAD.near, ROAD.shoulder, 0.02, GRAVEL));
    }
    add(this.ribbon(s0, s1, ROAD.far, ROAD.near, 0.03, ASPHALT));
    // Paint: white edge lines, a dashed yellow centre line. No passing near junctions: solid. (A special trip's
    // road is one-way on the left seat: two lanes the same way, a white broken line between them: lane.ts.)
    add(this.ribbon(s0, s1, EDGE + 0.05, EDGE + 0.2, 0.035, PAINT, undefined, PAINT_W));
    add(this.ribbon(s0, s1, ROAD.far + 0.08, ROAD.far + 0.2, 0.035, PAINT, undefined, PAINT_W));
    const j = this.route.junctionAfter(s0 - 120);
    const solid = j && s1 > j.s - 120 && s0 < j.s + 40;
    if (lane.oneWay) add(this.ribbon(s0, s1, ROAD.centre - 0.06, ROAD.centre + 0.06, 0.035, PAINT, [12, 4], PAINT_W));
    else add(this.ribbon(s0, s1, ROAD.centre - 0.07, ROAD.centre + 0.07, 0.035, PAINT, solid ? undefined : [12, 4], PAINT_Y));
    for (const [mat, ms] of byMat) {
      if (ms.length === 1) {
        group.add(ms[0]);
        continue;
      }
      const merged = mergeGeometries(ms.map((m) => m.geometry));
      for (const m of ms) m.geometry.dispose();
      if (!merged) {
        for (const m of ms) group.add(m);
        continue;
      }
      const m = new THREE.Mesh(merged, mat);
      m.receiveShadow = true;
      group.add(m);
    }
  }

  // ---- Power poles and wires ------------------------------------------------------------

  private poles(group: THREE.Group, run: PoleRun, s0: number, s1: number): void {
    const r = this.route;
    const rng = new RNG(hash3(this.seed, Math.floor(run.s0), 23));
    const p = { x: 0, z: 0 };
    run.poles.forEach((ps, k) => {
      const lean = (rng.next() - 0.5) * 0.05;
      const transformer = rng.chance(0.12);
      if (ps < s0 || ps >= s1) return;
      const h = r.at(ps).h;
      r.worldOf(ps, run.d + 0.9, p);
      const g0 = r.ground(p.x, p.z);
      const pole = new THREE.Group();
      pole.position.set(p.x, g0, p.z);
      pole.rotation.y = -h; // local x runs along the road, local z across it
      pole.rotation.x = lean;
      const H = run.height + 0.7;
      mesh(new THREE.CylinderGeometry(0.15, 0.2, H, 8).translate(0, H / 2, 0), POLE, 0, 0, 0, pole);
      // Crossarm across the road (local z), the two wires at its ends, a brace.
      // The wires rest on the insulators' tops, exactly at run.height.
      mesh(boxGeo(0.12, 0.12, 2.1), POLE_DARK, 0, run.height - 0.3, 0, pole);
      for (const z of [-0.9, 0.9]) mesh(boxGeo(0.07, 0.22, 0.07), INSUL, 0, run.height - 0.12, z, pole);
      mesh(boxGeo(0.06, 0.06, 0.9).rotateX(0.7), POLE_DARK, 0, run.height - 0.35, 0.3, pole);
      // A smaller arm lower down for the phone line.
      mesh(boxGeo(0.1, 0.1, 0.5), POLE_DARK, 0, run.height - 1.8, 0, pole);
      if (transformer) mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.8, 8), 0x8a9096, 0.32, run.height - 1.2, 0, pole);
      group.add(pole);
      // The span from this pole to the next.
      const next = run.poles[k + 1];
      if (next === undefined) return;
      const wire = (d: number, drop: number, sagK: number) => {
        const pts: THREE.Vector3[] = [];
        const ya = r.groundAt(ps, run.d) + run.height - drop;
        const yb = r.groundAt(next, run.d) + run.height - drop;
        const n = Math.ceil((next - ps) / 1.5); // fine enough to carry a pluck's wave
        for (let q = 0; q <= n; q++) {
          const u = q / n;
          const s = lerp(ps, next, u);
          r.worldOf(s, d, p);
          pts.push(new THREE.Vector3(p.x, lerp(ya, yb, u) - run.sag * sagK * 4 * u * (1 - u) * ((next - ps) / run.spacing) ** 2, p.z));
        }
        const us = pts.map((_, q) => q / n);
        const strand = (vs: THREE.Vector3[]) => {
          const g = new THREE.BufferGeometry().setFromPoints(vs);
          g.setAttribute('aU', new THREE.Float32BufferAttribute(us, 1));
          group.add(new THREE.Line(g, POWER));
        };
        strand(pts);
        // A second strand a hair below: wires read about two pixels thick, like the pictures.
        strand(pts.map((v) => v.clone().setY(v.y - 0.045)));
      };
      // The road-side wire is the guide: it uses exactly the route's own curve (wireY).
      wire(run.d, 0, 1);
      wire(run.d + 1.8, 0, 1.02);
      wire(run.d + 0.9, 1.8, 1.25);
    });
  }

  // ---- Guard rails ----------------------------------------------------------------------

  /**
   * Steel guard rails where the land falls away beside the road (over a pass, along a
   * clifftop, round hairpins): posts every 4 m and a galvanised beam along them.
   */
  private rails(group: THREE.Group, s0: number, s1: number): void {
    const r = this.route;
    if (r.plan) return; // (a special trip builds its own: trips.ts)
    const p = { x: 0, z: 0 };
    for (const [d, look] of [[ROAD.shoulder + 0.35, 7], [ROAD.far - 1.35, -7]] as const) {
      // Rail wanted at s? Where the ground a few metres out drops well below the road.
      const want = (s: number) => {
        const y = r.roadY(s);
        const drop = y - r.groundAt(s, d + look);
        // Over a pass any fall needs one; round hairpins, the outside of every bend.
        const pass = r.amount(s, 'mountain') > 0.5;
        return drop > 2.2 || (pass && (drop > 0.7 || y - r.groundAt(s, d + look * 3) > 3)) || (r.bendsAt(s) > 0.95 && drop > 0.25);
      };
      // Decide on a grid fixed along the road (so strips agree where they meet), with a little hysteresis.
      const posts: number[] = [];
      for (let s = Math.floor(s0 / 4) * 4; s <= s1 + 1e-6; s += 4) if (s >= s0 && (want(s) || (want(s - 8) && want(s + 8)))) posts.push(s);
      let run: THREE.Vector3[] = [];
      /** The last point of the run is the next strip's post: carry the beam to it, but don't stand it. */
      let carried = false;
      const flush = () => {
        if (run.length >= 2) {
          for (const P of carried ? run.slice(0, -1) : run) mesh(boxGeo(0.12, 0.75, 0.12), RAIL_POST, P.x, P.y + 0.375, P.z, group);
          for (let k = 0; k + 1 < run.length; k++) {
            const A = run[k];
            const B = run[k + 1];
            const m = mesh(boxGeo(0.06, 0.32, A.distanceTo(B) + 0.08), RAIL, (A.x + B.x) / 2, (A.y + B.y) / 2 + 0.62, (A.z + B.z) / 2, group);
            m.lookAt(B.x, B.y + 0.62, B.z);
          }
        }
        run = [];
        carried = false;
      };
      for (let k = 0; k < posts.length; k++) {
        const s = posts[k];
        if (k > 0 && s - posts[k - 1] > 4.5) flush();
        r.worldOf(s, d, p);
        run.push(new THREE.Vector3(p.x, r.roadY(s), p.z));
        // Carry the beam on to the next strip's first post.
        if (k === posts.length - 1 && s + 4 > s1 && want(s + 4)) {
          r.worldOf(s + 4, d, p);
          run.push(new THREE.Vector3(p.x, r.roadY(s + 4), p.z));
          carried = true;
        }
      }
      flush();
    }
  }

  // ---- Fences --------------------------------------------------------------------------

  private fence(group: THREE.Group, f: FenceRun, s0: number, s1: number, rng: RNG): void {
    const r = this.route;
    const a = Math.max(f.s0, Math.ceil((s0 - f.s0) / f.post) * f.post + f.s0);
    const b = Math.min(f.s1, s1);
    const p = { x: 0, z: 0 };
    const posts: THREE.Vector3[] = [];
    for (let s = a; s <= b + 1e-6; s += f.post) {
      r.worldOf(s, f.d, p);
      posts.push(new THREE.Vector3(p.x, r.ground(p.x, p.z), p.z));
    }
    // One more post into the next strip, so rails join up.
    if (b < f.s1) {
      r.worldOf(Math.min(f.s1, posts.length ? a + posts.length * f.post : b), f.d, p);
      posts.push(new THREE.Vector3(p.x, r.ground(p.x, p.z), p.z));
    }
    const wood = rng.pick([0x7a6450, 0x8a735a, 0x6e5e4e, 0xa09080]);
    if (f.kind === 'stone') {
      // A dry stone wall: a chain of rough blocks.
      for (let k = 0; k + 1 < posts.length; k++) {
        const A = posts[k];
        const B = posts[k + 1];
        for (let layer = 0; layer < 3; layer++) {
          const hgt = f.top / 3;
          const m = mesh(boxGeo(1.05, hgt * 1.1, 0.55 - layer * 0.08), rng.pick([0x8a8a84, 0x9a968c, 0x7a7a76, 0xa8a49a]), 0, 0, 0, group);
          m.position.set((A.x + B.x) / 2, (A.y + B.y) / 2 + hgt * (layer + 0.5), (A.z + B.z) / 2);
          m.lookAt(B.x, m.position.y + (B.y - A.y), B.z);
          m.rotateY(Math.PI / 2 + (rng.next() - 0.5) * 0.15);
        }
      }
      return;
    }
    const postW = f.kind === 'wire' ? 0.08 : 0.13;
    for (const P of posts.slice(0, b < f.s1 ? -1 : undefined)) mesh(boxGeo(postW, f.top + 0.12, postW), wood, P.x, P.y + (f.top + 0.12) / 2, P.z, group);
    for (let k = 0; k + 1 < posts.length; k++) {
      const A = posts[k];
      const B = posts[k + 1];
      if (f.kind === 'rail') {
        for (const y of [f.top, f.top * 0.55]) {
          const len = A.distanceTo(B);
          const m = mesh(boxGeo(0.07, 0.14, len + 0.1), wood, (A.x + B.x) / 2, (A.y + B.y) / 2 + y, (A.z + B.z) / 2, group);
          m.lookAt(B.x, B.y + y, B.z);
        }
      } else {
        // Wire: three strands, each drooping a little between posts.
        for (const [y, sag] of [[f.top, 0.08], [f.top * 0.66, 0.1], [f.top * 0.33, 0.1]]) {
          const pts: THREE.Vector3[] = [];
          for (let q = 0; q <= 4; q++) {
            const u = q / 4;
            pts.push(new THREE.Vector3(lerp(A.x, B.x, u), lerp(A.y, B.y, u) + y - sag * 4 * u * (1 - u), lerp(A.z, B.z, u)));
          }
          group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), WIRE));
        }
      }
    }
  }
}

/**
 * The strip's wires (power lines, fence wire) as one set of line segments per material: a power span is
 * six strands, a fence section three, each its own draw otherwise. (The same points in pairs: a pluck
 * moves each point the same in either segment, so the strand stays whole.)
 */
function mergeWires(group: THREE.Group): void {
  const by = new Map<THREE.Material, THREE.Line[]>();
  for (const o of group.children) {
    const l = o as THREE.Line;
    if (!l.isLine || (l as THREE.LineSegments).isLineSegments || (l.material !== POWER && l.material !== WIRE)) continue;
    by.set(l.material, [...(by.get(l.material) ?? []), l]);
  }
  for (const [mat, lines] of by) {
    if (lines.length < 2) continue;
    const aU = mat === POWER;
    let n = 0;
    for (const l of lines) n += (l.geometry.attributes.position.count - 1) * 2;
    const pos = new Float32Array(n * 3);
    const us = aU ? new Float32Array(n) : null;
    let v = 0;
    for (const l of lines) {
      const P = l.geometry.attributes.position;
      const U = l.geometry.attributes.aU;
      for (let i = 0; i < P.count - 1; i++)
        for (const k of [i, i + 1]) {
          pos[v * 3] = P.getX(k);
          pos[v * 3 + 1] = P.getY(k);
          pos[v * 3 + 2] = P.getZ(k);
          if (us) us[v] = U ? U.getX(k) : 0;
          v++;
        }
      l.removeFromParent();
      l.geometry.dispose();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    if (us) g.setAttribute('aU', new THREE.BufferAttribute(us, 1));
    group.add(new THREE.LineSegments(g, mat));
  }
}

export { lam };
