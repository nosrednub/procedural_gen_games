// Strips: what runs along the road, built in short lengths of road (s) ahead of
// the car and dropped behind it. The road surface and its paint, the power poles
// and their wires, the fences. Other modules add to each strip (bridges,
// junctions, things by the roadside) through `decorate`.
import * as THREE from 'three';
import { RNG, hash3, lerp } from '../../engine/rng';
import { batchStatic, lam, mesh, boxGeo } from '../../engine/kit';
import { freeGeometry } from './free';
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
      .replace('#include <common>', '#include <common>\nvarying vec3 vW;\nattribute float aD;\nvarying float vD;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position;\nvD = aD;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vW;
        varying float vD;
        uniform float uGrain;
        float ph(vec2 p) { return fract(sin(dot(p, vec2(12.99, 78.23))) * 43758.55); }
        ${WX_GLSL}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float g1 = ph(floor(vW.xz * 9.0));
        float g2 = ph(floor(vW.xz * 2.3) + 5.0);
        diffuseColor.rgb *= 1.0 + (g1 - 0.5) * uGrain + (g2 - 0.5) * uGrain * 0.5;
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
          totalEmissiveRadiance += uSkyT * wetK * (0.05 + 0.8 * fres) * (0.45 + 0.55 * puddle) * (0.85 + 0.3 * nB);
        }`,
      );
  };
  m.customProgramCacheKey = () => 'rt-paved';
  return m;
}
const PAINT_Y = snowyPaint(new THREE.MeshBasicMaterial({ color: 0xd8b040 }));
const PAINT_W = snowyPaint(new THREE.MeshBasicMaterial({ color: 0xd8d8d0 }));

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
    this.strips.set(i, st);
    this.root.add(group);
  }

  // ---- The road ---------------------------------------------------------------------

  /** A ribbon across the road from d0 to d1 at height y above the road, sampled every 2 m from s0 to s1. */
  private ribbon(s0: number, s1: number, d0: number, d1: number, y: number, mat: THREE.Material, dash?: [number, number]): THREE.Mesh | null {
    const r = this.route;
    const pos: number[] = [];
    const across: number[] = [];
    const idx: number[] = [];
    const p = { x: 0, z: 0 };
    let v = 0;
    const step = 2;
    for (let s = s0; s < s1 - 1e-6; s += step) {
      const e = Math.min(s + step, s1);
      if (dash && ((s % dash[0]) + dash[0]) % dash[0] >= dash[1]) continue;
      for (const q of [s, e]) {
        const ry = r.roadY(q) + y;
        for (const d of [d0, d1]) {
          r.worldOf(q, d, p);
          pos.push(p.x, ry, p.z);
          across.push(d);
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
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    return m;
  }

  private road(group: THREE.Group, s0: number, s1: number): void {
    const add = (m: THREE.Mesh | null) => m && group.add(m);
    add(this.ribbon(s0, s1, ROAD.far - 1.1, ROAD.far, 0.02, GRAVEL));
    add(this.ribbon(s0, s1, ROAD.near, ROAD.shoulder, 0.02, GRAVEL));
    add(this.ribbon(s0, s1, ROAD.far, ROAD.near, 0.03, ASPHALT));
    // Paint: white edge lines, a dashed yellow centre line. No passing near junctions: solid.
    add(this.ribbon(s0, s1, EDGE + 0.05, EDGE + 0.2, 0.035, PAINT_W));
    add(this.ribbon(s0, s1, ROAD.far + 0.08, ROAD.far + 0.2, 0.035, PAINT_W));
    const j = this.route.junctionAfter(s0 - 120);
    const solid = j && s1 > j.s - 120 && s0 < j.s + 40;
    add(this.ribbon(s0, s1, ROAD.centre - 0.07, ROAD.centre + 0.07, 0.035, PAINT_Y, solid ? undefined : [12, 4]));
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

export { lam };
