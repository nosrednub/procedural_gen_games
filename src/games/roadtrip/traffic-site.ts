// A crossroads, made visible: the side roads (asphalt, a dashed yellow centre line,
// white edges), the intersection with its stop lines and zebra crossings, traffic
// lights showing the light the drive uses (or stop signs), and now and then a gas
// station, a store or a church at the corner.
//
// Built in the junction's own frame: x forward (the way the car is heading as it
// arrives), z to the right (the passenger side), origin at the middle of the
// crossing, y up from the road. The pieces live in the world group while the car
// is near, so the arms can run for hundreds of metres.
import * as THREE from 'three';
import { RNG, hash3 } from '../../engine/rng';
import { lane } from './lane';
import { ROAD, WATER, Junction, Route } from './route';
import { PGeo, SK } from './traffic-geo';
import { Light } from './drive';
import { ROAD_WX, WX_GLSL, ASPHALT_GLSL } from './strips';

/**
 * The side roads' surfaces take the same weather as the main road (strips.ts ROAD_WX): wet and
 * dark in rain, slush then snow as it settles (a side road, less driven, whitens a little sooner),
 * the gravel with the fields, the paint going under first. Positions are fixed in the world: the
 * world group moves under the car, so `SITE_U.uShift` (the car's x, z) is added back.
 */
export const SITE_U = { uShift: { value: new THREE.Vector2() } };
const WORLD_V = (sh: THREE.WebGLProgramParametersWithUniforms) => {
  Object.assign(sh.uniforms, ROAD_WX, SITE_U);
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz;');
};
const COMMON_F = `varying vec3 vW;\nuniform vec2 uShift;\n${WX_GLSL}\nfloat ph(vec2 p) { return fract(sin(dot(p, vec2(12.99, 78.23))) * 43758.55); }`;
const ASPHALT = new THREE.MeshLambertMaterial({ color: 0x5e5c60, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
ASPHALT.onBeforeCompile = (sh) => {
  WORLD_V(sh);
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>\n${COMMON_F}\n${ASPHALT_GLSL}`)
    .replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      vec2 wp = mod(vW.xz + uShift, 4096.0);
      float tar;
      float tone = asphaltTone(wp, length(fwidth(wp)), 0.4, tar);
      diffuseColor.rgb *= mix(tone, 0.55, tar * 0.65);
      float nA = wxn(wp * 0.3), nB = wxn(wp * 1.9 + 7.0);
      float thr = 0.4 + (nA - 0.5) * 0.4 + (nB - 0.5) * 0.12;
      float sk = smoothstep(thr - 0.05, thr + 0.05, uRS * 1.1);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.5, 0.52) * (0.9 + 0.2 * nB), smoothstep(0.1, 0.6, uRS) * 0.6);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.91, 0.94) * (0.95 + 0.1 * nB), sk);
      float wetK = uWet * (1.0 - sk);
      diffuseColor.rgb *= 1.0 - (0.4 + 0.15 * smoothstep(0.5, 0.78, nA)) * wetK;`,
    )
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uSkyT * wetK * 0.12;');
};
ASPHALT.customProgramCacheKey = () => 'site-asphalt';
const GRAVEL = new THREE.MeshLambertMaterial({ color: 0xa8957a, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
GRAVEL.onBeforeCompile = (sh) => {
  WORLD_V(sh);
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${COMMON_F}`).replace(
    '#include <color_fragment>',
    `#include <color_fragment>
    vec2 wp = mod(vW.xz + uShift, 4096.0);
    float gThr = 0.32 + (wxn(wp * 0.5) - 0.5) * 0.45;
    float gSk = smoothstep(gThr - 0.07, gThr + 0.07, max(uRS * 1.4, uSC * 0.95));
    diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.3 * uWet), vec3(0.9, 0.91, 0.94), gSk);`,
  );
};
GRAVEL.customProgramCacheKey = () => 'site-gravel';
const snowyPaint = (m: THREE.MeshBasicMaterial) => {
  m.onBeforeCompile = (sh) => {
    WORLD_V(sh);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${COMMON_F}`).replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      vec2 wp = mod(vW.xz + uShift, 4096.0);
      float pThr = 0.14 + (wxn(wp * 0.3) - 0.5) * 0.3 + (wxn(wp * 1.9 + 7.0) - 0.5) * 0.1;
      float pSk = smoothstep(pThr - 0.05, pThr + 0.05, uRS);
      diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.25 * uWet), vec3(0.9, 0.91, 0.94) * uAir * 0.92, pSk);`,
    );
  };
  m.customProgramCacheKey = () => 'site-paint';
  return m;
};
const PAINT_W = snowyPaint(new THREE.MeshBasicMaterial({ color: 0xd8d8d0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10 }));
const PAINT_Y = snowyPaint(new THREE.MeshBasicMaterial({ color: 0xd8b040, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10 }));

/** Where things stand at a crossing, in the junction's frame (x forward, z right). */
export const SITE = {
  /** The stop line for the lane by the child's side of the road, and for the one across from it (as from the right seat: ours and theirs). */
  stopX: -8.1,
  oncomingX: 8.1,
  /** Lane centres. */
  laneZ: 2.2,
  oncomingZ: -1.8,
  /** How far from the middle cross traffic stops. */
  crossStop: 6.2,
  /** Half the crossing's width: the box where traffic mixes. */
  box: 4.0,
};
/**
 * How far from the middle those coming in by the arm straight ahead stop: where the road turns, clear of its two lanes,
 * which go round over the near end of that arm (route.ts lays a left turn wide).
 */
export const aheadStop = (turn: number) => (turn === 0 ? SITE.crossStop : turn > 0 ? 8.6 : 13);

const RED = new THREE.Color(0xff2a14);
const AMB = new THREE.Color(0xffb020);
const GRN = new THREE.Color(0x30ff70);
const DIM = (c: THREE.Color) => c.clone().multiplyScalar(0.11);

export interface Arm {
  /** Direction in the junction's frame (unit), and its length from the middle. */
  dx: number;
  dz: number;
  len: number;
}

/** Everything built for one junction. */
export class Site {
  readonly group = new THREE.Group();
  /** Lamp materials: through traffic's heads and the cross road's, red / amber / green. */
  readonly through = [new THREE.MeshBasicMaterial({ color: DIM(RED) }), new THREE.MeshBasicMaterial({ color: DIM(AMB) }), new THREE.MeshBasicMaterial({ color: DIM(GRN) })];
  readonly cross = [new THREE.MeshBasicMaterial({ color: DIM(RED) }), new THREE.MeshBasicMaterial({ color: DIM(AMB) }), new THREE.MeshBasicMaterial({ color: DIM(GRN) })];
  readonly arms: Arm[] = [];
  readonly h: number;
  /** What faces the main road's traffic (site frame): where it stands, and the way it looks (+1 forward, -1 back at us). For the tests. */
  readonly marks: { what: 'line' | 'light' | 'sign'; x: number; z: number; look: number }[] = [];
  /** Cross-traffic entries: a side road's direction toward the middle. */
  constructor(readonly route: Route, readonly j: Junction, readonly index: number, seed: number) {
    this.h = j.h;
    const rng = new RNG(hash3(seed, Math.floor(j.s), 6607));
    this.group.position.set(j.x, route.roadY(j.s), j.z);
    this.group.rotation.y = -j.h;
    // The side roads that start at this crossing.
    for (const a of route.sideRoads) {
      const dx = a.x - j.x;
      const dz = a.z - j.z;
      if (dx * dx + dz * dz > 7.6 * 7.6) continue;
      const d = a.h - j.h;
      this.arms.push({ dx: Math.cos(d), dz: Math.sin(d), len: a.len + 7 });
    }
    this.build(rng);
  }

  /** Local frame to world, for placing and checking ground. */
  world(x: number, z: number, out = { x: 0, z: 0 }): { x: number; z: number } {
    const c = Math.cos(this.h);
    const s = Math.sin(this.h);
    out.x = this.j.x + x * c - z * s;
    out.z = this.j.z + x * s + z * c;
    return out;
  }

  private mesh(g: PGeo, mat?: THREE.Material): void {
    const m = g.mesh(true);
    if (!m) return;
    if (mat) m.material = mat;
    this.group.add(m);
  }

  private acc = new Map<THREE.Material, number[]>();
  private flat(pts: [number, number][], y: number, mat: THREE.Material): void {
    // Quads and fans, collected per material and built as one mesh each (see `finish`).
    let list = this.acc.get(mat);
    if (!list) this.acc.set(mat, (list = []));
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[0];
      let b = pts[i];
      let c = pts[i + 1];
      // Wound so the face looks up.
      if ((b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) < 0) [b, c] = [c, b];
      list.push(a[0], y, a[1], b[0], y, b[1], c[0], y, c[1]);
    }
  }

  private finish(): void {
    for (const [mat, pos] of this.acc) {
      const n = pos.length / 3;
      const nor = new Array(pos.length);
      for (let i = 0; i < n; i++) (nor[i * 3] = 0), (nor[i * 3 + 1] = 1), (nor[i * 3 + 2] = 0);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      geo.computeBoundingSphere();
      const m = new THREE.Mesh(geo, mat);
      m.receiveShadow = true;
      m.userData.dynamic = true;
      this.group.add(m);
    }
    this.acc.clear();
  }

  /** A strip from (x0, z0) to (x1, z1), `w` wide, flat at height y. */
  private ribbon(x0: number, z0: number, x1: number, z1: number, w: number, y: number, mat: THREE.Material): void {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const L = Math.hypot(dx, dz);
    const nx = (-dz / L) * (w / 2);
    const nz = (dx / L) * (w / 2);
    this.flat([[x0 + nx, z0 + nz], [x1 + nx, z1 + nz], [x1 - nx, z1 - nz], [x0 - nx, z0 - nz]], y, mat);
  }

  private build(rng: RNG): void {
    const y = 0.04;
    // The crossing itself: a pad over the corners, then each side road from the middle outward.
    this.ribbon(-SITE.box, 0.4, SITE.box, 0.4, 8, y, ASPHALT);
    for (const a of this.arms) {
      this.ribbon(0, 0, a.dx * a.len, a.dz * a.len, 7.2, y, ASPHALT);
      // Dashed yellow centre line and white edges along the arm.
      const nx = -a.dz;
      const nz = a.dx;
      for (let u = 10; u < a.len - 4; u += 9) {
        const u1 = Math.min(u + 3, a.len - 2);
        this.ribbon(a.dx * u, a.dz * u, a.dx * u1, a.dz * u1, 0.14, y + 0.004, PAINT_Y);
      }
      for (const side of [1, -1]) {
        const o = side * 3.3;
        this.ribbon(a.dx * 4.2 + nx * o, a.dz * 4.2 + nz * o, a.dx * (a.len - 2) + nx * o, a.dz * (a.len - 2) + nz * o, 0.14, y + 0.004, PAINT_W);
      }
      // A gravel verge either side of the side road, to the end.
      for (const side of [1, -1]) {
        const o = side * 4.6;
        this.ribbon(a.dx * 5 + nx * o, a.dz * 5 + nz * o, a.dx * a.len + nx * o, a.dz * a.len + nz * o, 2.0, y - 0.01, GRAVEL);
      }
    }
    // Stop lines and zebras on the main road (ours; theirs too when the road goes straight on).
    const straight = this.j.turn === 0;
    // (Which of the two lanes by the crossing is ours, and so which way each line, light and sign looks: lane.ts.)
    const f = lane.way;
    const stopLine = (x: number, z0: number, z1: number) => {
      this.ribbon(x, z0, x, z1, 0.4, y + 0.005, PAINT_W);
      this.marks.push({ what: 'line', x, z: (z0 + z1) / 2, look: Math.sign(x) });
    };
    stopLine(SITE.stopX * f, 0.1, 4.4);
    for (let z = 0.4; z < 4.2; z += 1.0) this.ribbon(-6.6, z, -4.2, z, 0.5, y + 0.005, PAINT_W);
    for (let z = -3.2; z < 0; z += 1.0) this.ribbon(-6.6, z, -4.2, z, 0.5, y + 0.005, PAINT_W);
    stopLine(Math.max(SITE.oncomingX, aheadStop(this.j.turn) - 0.5) * f, -3.5, -0.1);
    if (straight) {
      for (let z = -3.2; z < 4.2; z += 1.0) this.ribbon(4.2, z, 6.6, z, 0.5, y + 0.005, PAINT_W);
    }
    // Signals or signs.
    const g = new PGeo();
    const lamps = [new PGeo(), new PGeo(), new PGeo()];
    const lampsX = [new PGeo(), new PGeo(), new PGeo()];
    const free = (x: number, z: number) => {
      const w = this.world(x, z);
      return this.route.near(w.x, w.z).dist > 0.4;
    };
    const POLE = 0x6c7074;
    /** The land's height at site point (x, z), relative to the junction's pad. */
    const groundY = (x: number, z: number) => {
      const w = this.world(x, z);
      return this.route.ground(w.x, w.z) - this.group.position.y;
    };
    const sigPole = (x: number, z: number, heads: { dir: [number, number]; through: boolean }[]) => {
      if (!free(x, z)) return;
      const base = Math.min(0, groundY(x, z)) - 0.3;
      g.post(x, z, 0.09, base, 5.3, POLE, SK.plain, 6);
      g.box(x - 0.25, x + 0.25, base, 0.5, z - 0.25, z + 0.25, 0x8a8e92, SK.plain);
      heads.forEach(({ dir, through }, k) => {
        const hx = x + dir[0] * 0.3;
        const hz = z + dir[1] * 0.3;
        const hy = 4.55 - k * 0.0;
        // An arm out to the head.
        g.box(Math.min(x, hx) - 0.04, Math.max(x, hx) + 0.04, 4.85, 4.95, Math.min(z, hz) - 0.04, Math.max(z, hz) + 0.04, POLE, SK.plain);
        const wx = Math.abs(dir[0]) > 0.5 ? 0.14 : 0.18;
        const wz = Math.abs(dir[1]) > 0.5 ? 0.14 : 0.18;
        g.box(hx - wx, hx + wx, hy - 0.52, hy + 0.52, hz - wz, hz + wz, 0x1e2022, SK.plain);
        const set = through ? lamps : lampsX;
        if (through) this.marks.push({ what: 'light', x, z, look: dir[0] });
        for (let c = 0; c < 3; c++) {
          const ly = hy + 0.34 - c * 0.34;
          const fx = hx + dir[0] * (Math.abs(dir[0]) > 0.5 ? 0.15 : 0);
          const fz = hz + dir[1] * (Math.abs(dir[1]) > 0.5 ? 0.15 : 0);
          set[c].box(fx - (dir[0] ? 0.02 : 0.1), fx + (dir[0] ? 0.02 : 0.1), ly - 0.1, ly + 0.1, fz - (dir[1] ? 0.02 : 0.1), fz + (dir[1] ? 0.02 : 0.1), 0xffffff, SK.plain);
          // A visor over each lamp.
          g.box(hx + dir[0] * 0.17 - (dir[0] ? 0.08 : 0.13), hx + dir[0] * 0.17 + (dir[0] ? 0.08 : 0.13), ly + 0.12, ly + 0.15, hz + dir[1] * 0.17 - (dir[1] ? 0.08 : 0.13), hz + dir[1] * 0.17 + (dir[1] ? 0.08 : 0.13), 0x1e2022, SK.plain);
        }
      });
    };
    if (this.j.kind === 'light') {
      sigPole(-5.2 * f, 6.4, [{ dir: [-f, 0], through: true }, { dir: [0, 1], through: false }]);
      sigPole(5.6 * f, 6.4, [{ dir: [-f, 0], through: true }]);
      sigPole(5.2 * f, -5.6, [{ dir: [f, 0], through: true }, { dir: [0, -1], through: false }]);
      sigPole(-5.6 * f, -5.6, [{ dir: [f, 0], through: true }]);
      // A mast over our lane on the far side, when there's room: heads for the car and the far lane.
    } else {
      // Stop signs: octagons on posts facing the traffic.
      const sign = (x: number, z: number, fx: number) => {
        if (!free(x, z)) return;
        // The post reaches down to the ground here (the verge may fall away below the junction's pad).
        const base = Math.min(0, groundY(x, z)) - 0.3;
        g.post(x, z, 0.055, base, 2.4, 0x8a8e92, SK.plain, 6);
        this.marks.push({ what: 'sign', x, z, look: fx });
        const r = 0.42;
        const face = (rr: number, c: number, off: number) => {
          for (const rot of [0, Math.PI / 4]) {
            const pts: number[][] = [];
            for (let k = 0; k < 4; k++) {
              const a = rot + (k * Math.PI) / 2 + Math.PI / 4;
              const cy = Math.cos(a) * rr * 1.414;
              const cz = Math.sin(a) * rr * 1.414;
              pts.push([x + fx * (0.07 + off), 2.35 + cy * 0.7071, z + cz * 0.7071]);
            }
            g.quad(pts, c, SK.plain, new THREE.Vector3(fx, 0, 0));
          }
        };
        face(r, 0x7a7e82, -0.01);
        face(r * 0.94, 0xf0f0ea, 0);
        face(r * 0.86, 0xb4201a, 0.01);
        // The word, as a white bar.
        g.quad([[x + fx * 0.09, 2.3, z - 0.24], [x + fx * 0.09, 2.3, z + 0.24], [x + fx * 0.09, 2.4, z + 0.24], [x + fx * 0.09, 2.4, z - 0.24]], 0xf0f0ea, SK.plain, new THREE.Vector3(fx, 0, 0));
      };
      sign(-8.6 * f, 6.2, -f);
      sign(8.6 * f, -5.4, f);
    }
    this.mesh(g);
    this.finish();
    const mats = [this.through, this.cross];
    [lamps, lampsX].forEach((set, i) => set.forEach((p, c) => this.mesh(p, mats[i][c])));
    this.buildLot(rng);
  }

  /** A gas station, store or church in the corner before the crossing on the passenger side, now and then. */
  private buildLot(rng: RNG): void {
    const roll = rng.next();
    // (A town's crossroads always has its gas station on the corner; the store and church are up main street.)
    const kind = this.j.town ? 'gas' : roll < 0.26 ? 'gas' : roll < 0.5 ? 'store' : roll < 0.64 ? 'church' : roll < 0.74 ? 'diner' : null;
    if (!kind) return;
    const R = this.route;
    const x0 = -34 + rng.range(-3, 3);
    const z0 = 9;
    // The ground must be fairly level and dry.
    let lo = Infinity;
    let hi = -Infinity;
    for (const [x, z] of [[x0 - 14, z0], [x0 + 14, z0], [x0 - 14, z0 + 22], [x0 + 14, z0 + 22], [x0, z0 + 11]]) {
      const w = this.world(x, z);
      const gy = R.ground(w.x, w.z);
      lo = Math.min(lo, gy);
      hi = Math.max(hi, gy);
    }
    if (hi - lo > 1.1 || lo < WATER + 1.5) return;
    const base = (lo + hi) / 2 + 0.08 - R.roadY(this.j.s);
    const g = new PGeo();
    // Lot: gravel and asphalt pad, built up from the lowest ground so nothing floats.
    g.box(x0 - 15, x0 + 15, lo - 0.6 - R.roadY(this.j.s), base, z0 - 2.8, z0 + 24, 0x6f7446, SK.plain);
    g.box(x0 - 14.5, x0 + 14.5, base, base + 0.03, z0 - 2.4, z0 + 12, 0x5a5a5e, SK.plain);
    if (kind === 'gas') gas(g, rng, x0, z0, base);
    else if (kind === 'church') church(g, rng, x0, z0, base);
    else store(g, rng, x0, z0, base, kind === 'diner');
    this.mesh(g);
    void ROAD;
  }

  /** Set the lamps from the lights' states. */
  setLights(through: Light, cross: Light): void {
    const on = (mats: THREE.MeshBasicMaterial[], state: Light) => {
      mats[0].color.copy(state === 'red' ? RED : DIM(RED));
      mats[1].color.copy(state === 'amber' ? AMB : DIM(AMB));
      mats[2].color.copy(state === 'green' ? GRN : DIM(GRN));
    };
    on(this.through, through);
    on(this.cross, cross);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
    for (const m of [...this.through, ...this.cross]) m.dispose();
  }
}

// ---- The buildings -----------------------------------------------------------------------

const WHITE = 0xe6e2d6;
const SIGNS = [0xb2301f, 0x2f5f8f, 0x3c7048, 0xc89a2c];

export function gas(g: PGeo, rng: RNG, x0: number, z0: number, y: number): void {
  const brand = rng.pick(SIGNS);
  // The canopy on four columns over three pumps.
  const cz = z0 + 4.2;
  for (const dx of [-5.5, 5.5]) for (const dz of [-2.4, 2.4]) g.box(x0 + dx - 0.18, x0 + dx + 0.18, y, y + 4.2, cz + dz - 0.18, cz + dz + 0.18, WHITE, SK.paint);
  g.box(x0 - 7, x0 + 7, y + 4.2, y + 4.7, cz - 3.6, cz + 3.6, WHITE, SK.paint);
  g.box(x0 - 7.05, x0 + 7.05, y + 4.35, y + 4.6, cz - 3.65, cz + 3.65, brand, SK.paint, { py: SK.paint });
  for (let k = -1; k <= 1; k++) {
    const px = x0 + k * 3.4;
    g.box(px - 0.7, px + 0.7, y, y + 0.18, cz - 0.5, cz + 0.5, 0xb0aca0, SK.plain);
    for (const s of [1, -1]) {
      g.box(px - 0.22, px + 0.22, y + 0.18, y + 1.5, cz + s * 0.18 - 0.14, cz + s * 0.18 + 0.14, brand, SK.paint);
      g.box(px - 0.18, px + 0.18, y + 1.0, y + 1.3, cz + s * 0.18 + s * 0.14 - 0.01, cz + s * 0.18 + s * 0.14 + 0.01, 0x222428, SK.glass);
    }
  }
  // The shop behind, glass along the front; a pole sign by the road.
  const sx = x0 - 6;
  const sz = z0 + 13;
  g.box(sx - 5, sx + 5, y, y + 3.3, sz, sz + 7, 0xd8d2c2, SK.board);
  g.box(sx - 5.2, sx + 5.2, y + 3.3, y + 3.6, sz - 0.3, sz + 7.2, brand, SK.paint);
  g.box(sx - 4, sx + 3, y + 0.5, y + 2.6, sz - 0.02, sz, 0x26343c, SK.window);
  g.box(sx + 3.6, sx + 4.6, y, y + 2.3, sz - 0.02, sz, 0x4a3a2c, SK.paint);
  g.box(sx - 5, sx + 5, y + 3.6, y + 3.7, sz - 0.1, sz + 7, 0x777a7c, SK.plain);
  g.box(x0 + 9, x0 + 9.2, y, y + 7.0, z0 - 0.7, z0 - 0.5, 0x6c7074, SK.plain);
  g.box(x0 + 8.0, x0 + 10.2, y + 5.3, y + 7.4, z0 - 0.8, z0 - 0.45, brand, SK.paint);
  g.box(x0 + 8.15, x0 + 10.05, y + 5.5, y + 6.4, z0 - 0.82, z0 - 0.8, 0xf0ecdc, SK.window);
  // A couple of cars at the pumps' edge.
  void rng;
}

export function store(g: PGeo, rng: RNG, x0: number, z0: number, y: number, diner: boolean): void {
  const wall = rng.pick([0xcfc8b4, 0xb9a98a, 0x9aaa9a, 0xd8d0c0, 0xa8624c]);
  const roof = rng.pick([0x5a3a30, 0x3e4a52, 0x6a4a3a]);
  const w = diner ? 7 : 8.5;
  const d = diner ? 11 : 9;
  const bx = x0 - 2;
  const bz = z0 + 8.5;
  g.box(bx - d, bx + d, y, y + 3.4, bz, bz + w, wall, SK.board);
  g.gable(bx - d, bx + d, bz, bz + w, y + 3.4, y + 5.6, roof, wall, true, 0.45);
  // False front facing the road on the store.
  if (!diner) g.box(bx - d, bx + d, y + 3.4, y + 4.4, bz - 0.12, bz + 0.1, wall, SK.board);
  // Windows (they glow at night), a door, an awning on posts, a sign.
  for (let k = -2; k <= 2; k++) {
    if (k === 0) continue;
    g.box(bx + k * 3.2 - 1.0, bx + k * 3.2 + 1.0, y + 0.7, y + 2.5, bz - 0.04, bz, 0x26343c, SK.window);
    g.box(bx + k * 3.2 - 1.12, bx + k * 3.2 + 1.12, y + 2.5, y + 2.62, bz - 0.06, bz + 0.02, 0xeae6d8, SK.plain);
  }
  g.box(bx - 0.7, bx + 0.7, y, y + 2.3, bz - 0.04, bz, 0x4a3022, SK.paint);
  const aw = rng.pick([0xa83a2a, 0x2f5f8f, 0x3c7048]);
  g.box(bx - 4.2, bx + 4.2, y + 2.7, y + 2.85, bz - 2.4, bz - 0.05, aw, SK.paint);
  for (const s of [-1, 1]) g.box(bx + s * 4.0 - 0.07, bx + s * 4.0 + 0.07, y, y + 2.7, bz - 2.35, bz - 2.2, 0xeae6d8, SK.paint);
  g.box(bx - 3, bx + 3, y + 3.5, y + 4.2, bz - 0.2, bz - 0.14, rng.pick(SIGNS), SK.paint);
  // A hand-painted sign by the road on two posts, and a bench.
  g.box(x0 + 8, x0 + 8.1, y, y + 2.2, z0 - 0.6, z0 - 0.5, 0x6a5a40, SK.plain);
  g.box(x0 + 10.3, x0 + 10.4, y, y + 2.2, z0 - 0.6, z0 - 0.5, 0x6a5a40, SK.plain);
  g.box(x0 + 8, x0 + 10.4, y + 1.2, y + 2.2, z0 - 0.62, z0 - 0.58, 0xe6dcc0, SK.paint);
  g.box(bx + 5, bx + 7, y + 0.4, y + 0.5, bz - 1.4, bz - 0.9, 0x6a4a30, SK.board);
}

export function church(g: PGeo, rng: RNG, x0: number, z0: number, y: number): void {
  const wall = rng.chance(0.7) ? 0xe8e4da : 0xb9b2a0;
  const roof = rng.pick([0x4a4a50, 0x5a3a30, 0x3a4a44]);
  // The nave: a long gabled hall seen end-on from the road? No: side-on, with the tower at the front corner.
  const nx = x0 + 1;
  const nz = z0 + 6;
  g.box(nx - 7, nx + 7, y, y + 4.6, nz, nz + 8, wall, SK.board);
  g.gable(nx - 7, nx + 7, nz, nz + 8, y + 4.6, y + 8.6, roof, wall, true, 0.5);
  // Tall arched windows along the side, glowing at night.
  for (let k = -2; k <= 2; k++) {
    g.box(nx + k * 2.6 - 0.45, nx + k * 2.6 + 0.45, y + 1.3, y + 3.7, nz - 0.04, nz, 0x26343c, SK.window);
    g.box(nx + k * 2.6 - 0.45, nx + k * 2.6 + 0.45, y + 3.7, y + 4.1, nz - 0.04, nz, 0x26343c, SK.window);
  }
  // The tower at the front: a square belfry, a spire.
  const tx = nx - 7 - 1.4;
  g.box(tx - 1.8, tx + 1.8, y, y + 7.4, nz - 0.4, nz + 3.4, wall, SK.board);
  g.box(tx - 1.9, tx + 1.9, y + 7.4, y + 7.6, nz - 0.5, nz + 3.5, 0x777a7c, SK.plain);
  g.box(tx - 1.0, tx + 1.0, y + 5.4, y + 7.0, nz - 0.44, nz - 0.4, 0x1d2428, SK.window);
  g.box(tx - 0.7, tx + 0.7, y, y + 2.4, nz - 0.44, nz - 0.4, 0x6a2a24, SK.paint);
  g.box(tx - 1.7, tx + 1.7, y + 7.6, y + 10.0, nz - 0.2, nz + 3.2, wall, SK.board);
  g.cone(tx, nz + 1.5, 2.55, 0.0, y + 10.0, y + 15.0, roof, SK.shingle, 4);
  // A small cross at the top.
  g.box(tx - 0.05, tx + 0.05, y + 15.0, y + 16.0, nz + 1.45, nz + 1.55, 0xd8d2c0, SK.paint);
  g.box(tx - 0.35, tx + 0.35, y + 15.6, y + 15.7, nz + 1.45, nz + 1.55, 0xd8d2c0, SK.paint);
  // A few headstones to the side.
  for (let k = 0; k < 6; k++) {
    const hx = nx + 3 + (k % 3) * 1.6 + rng.range(-0.3, 0.3);
    const hz = nz + 11 + Math.floor(k / 3) * 1.8;
    g.box(hx - 0.25, hx + 0.25, y, y + rng.range(0.6, 0.95), hz - 0.07, hz + 0.07, 0xa8a8a0, SK.plain);
  }
}
