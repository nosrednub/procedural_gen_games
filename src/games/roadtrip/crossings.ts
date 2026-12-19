// Bridges over the rivers: old riveted camelback pony trusses on concrete piers,
// rust bleeding through faded paint, a lattice railing, the river sliding
// underneath with sparkles riding downstream, reeds along the banks. The
// passenger-side truss's top chord is the bridge guide the hand traces, so it is
// built from `route.bridgeY` node for node. The deck knocks at every joint.
//
// Each bridge is built in its own frame (x along the road from the middle of the
// bridge, y up, z = d across it): the road is straight over every bridge. Each
// panel, pier and abutment belongs to the strip that holds its start, so strips
// never build a piece twice.
import * as THREE from 'three';
import { RNG, hash3, clamp } from '../../engine/rng';
import type { DecorCtx, Decor } from './decor';
import type { StripCtx } from './strips';
import { ROAD, WATER, Crossing, Route } from './route';
import { Geo } from './crossings-geo';
import { K, W, steel, CONCRETE, WATER_MAT, river, reedAtlas, reedMaterial } from './crossings-paint';

/** Panels per span (the route's top chord has five straight pieces per span). */
const PANELS = 5;
/** Top chord, bottom chord and member sizes (metres). */
const CHORD_DEP = 0.4;
const BOTTOM_Y = 0.15;
/** Car wheelbase: the rear wheels knock a moment after the front. */
const WHEELBASE = 2.7;

const Z = new THREE.Vector3(0, 0, 1);
const X = new THREE.Vector3(1, 0, 0);
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

let reedMat: THREE.MeshLambertMaterial | null = null;
const reedGeo = (() => {
  // Two crossed cards, base at y = 0; lit like the ground under them.
  const a = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const b = a.clone().rotateY(Math.PI / 2);
  const g = new THREE.BufferGeometry();
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let off = 0;
  for (const m of [a, b]) {
    const p = m.attributes.position.array;
    for (let i = 0; i < p.length; i++) pos.push(p[i]);
    for (const u of Array.from(m.attributes.uv.array)) uv.push(u);
    for (const i of Array.from(m.index!.array)) idx.push(i + off);
    off += p.length / 3;
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(off).fill(0).flatMap(() => [0, 1, 0]), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
})();

/** The joints (span ends) along a bridge, in s. */
function joints(c: Crossing): number[] {
  const n = Math.round((c.s1 - c.s0) / c.span);
  return Array.from({ length: n + 1 }, (_, m) => c.s0 + m * c.span);
}

/** Lowest ground under a line across the bridge at s, between d0 and d1. */
function lowest(r: Route, s: number, d0: number, d1: number): number {
  let y = Infinity;
  for (let d = d0; d <= d1 + 1e-6; d += 2) y = Math.min(y, r.groundAt(s, d));
  return y;
}

function buildBridge(ctx: StripCtx, c: Crossing, index: number): void {
  const r = ctx.route;
  const rng = new RNG(hash3(r.seed, index, 4711));
  const paint = rng.int(0, 4);
  const far = ctx.far;
  const own = (s: number) => s >= ctx.s0 && s < ctx.s1;
  const zR = c.d;
  const zL = 2 * ROAD.centre - c.d;
  const x = (s: number) => s - c.s;
  const ps = c.span / PANELS;
  const N = Math.round((c.s1 - c.s0) / ps);
  const nodeS = (k: number) => c.s0 + k * ps;
  const topY = (k: number) => (k % PANELS === 0 ? c.low : r.bridgeY(c, Math.min(nodeS(k), c.s1 - 1e-6))!);

  const main = new Geo(); // casts shadows
  const fine = new Geo(); // railing, plates: no shadows
  const conc = new Geo();

  for (let k = 0; k < N; k++) {
    const s = nodeS(k);
    if (!own(s)) continue;
    const p = k % PANELS;
    const xa = x(s);
    const xb = x(nodeS(k + 1));
    const ya = topY(k);
    const yb = topY(k + 1);
    for (const [z, inward] of [[zR, -1], [zL, 1]] as const) {
      // Top chord: centred exactly on the guide line. Bottom chord at the deck.
      main.beam(v3(xa, ya, z), v3(xb, yb, z), Z, W.riveted, CHORD_DEP, K.riveted, K.edge, xa);
      main.beam(v3(xa, BOTTOM_Y, z), v3(xb, BOTTOM_Y, z), Z, 0.3, CHORD_DEP + 0.02, K.riveted, K.edge, xa + 0.05);
      // Diagonals lean down toward the middle of the span; the middle panel is crossed.
      const diag = (x0: number, y0: number, x1: number) => main.beam(v3(x0, y0 - 0.1, z), v3(x1, BOTTOM_Y + 0.12, z), Z, W.laced, 0.28, K.laced, K.edge, rng.range(0, 3));
      if (p <= 2) diag(xa, ya, xb);
      if (p >= 2) diag(xb, yb, xa);
      // Verticals: a heavy post at each span joint, laced posts between.
      const post = (xp: number, yp: number, joint: boolean) =>
        joint ? main.beam(v3(xp, -0.05, z), v3(xp, yp + 0.17, z), Z, 0.36, CHORD_DEP + 0.04, K.riveted, K.edge, 0.3) : main.beam(v3(xp, BOTTOM_Y + 0.15, z), v3(xp, yp - 0.15, z), Z, W.laced, 0.3, K.laced, K.edge, rng.range(0, 3));
      post(xa, ya, p === 0);
      if (k === N - 1) post(xb, yb, true);
      if (!far) {
        // Gusset plates on both faces at each node, riveted.
        for (const side of [1, -1]) {
          const zz = z + side * (CHORD_DEP / 2 + 0.03);
          fine.beam(v3(xa - W.gusset / 2, ya - 0.12, zz), v3(xa + W.gusset / 2, ya - 0.12, zz), Z, W.gusset, 0.025, K.gusset, K.edge, 0);
          fine.beam(v3(xa - W.gusset / 2, 0.33, zz), v3(xa + W.gusset / 2, 0.33, zz), Z, W.gusset, 0.025, K.gusset, K.edge, 0);
          if (k === N - 1) {
            fine.beam(v3(xb - W.gusset / 2, yb - 0.12, zz), v3(xb + W.gusset / 2, yb - 0.12, zz), Z, W.gusset, 0.025, K.gusset, K.edge, 0);
            fine.beam(v3(xb - W.gusset / 2, 0.33, zz), v3(xb + W.gusset / 2, 0.33, zz), Z, W.gusset, 0.025, K.gusset, K.edge, 0);
          }
        }
        // Inside the truss: a concrete curb, and the lattice railing on it.
        const zc = z + inward * 0.45;
        conc.box(xa, xb, 0, 0.2, Math.min(zc, zc + inward * 0.3), Math.max(zc, zc + inward * 0.3));
        const zr = zc + inward * 0.12;
        fine.beam(v3(xa, 0.2 + W.lattice / 2, zr), v3(xb, 0.2 + W.lattice / 2, zr), Z, W.lattice, 0.03, K.lattice, K.edge, xa);
        main.beam(v3(xa, 1.04, zr), v3(xb, 1.04, zr), Z, 0.08, 0.12, K.plain, K.edge, xa);
      }
    }
    // The deck: a slab from truss to truss, floor beams under each panel point, a riveted fascia girder outside.
    conc.box(xa, xb, -0.26, 0.0, zL - 0.45, zR + 0.45);
    main.beam(v3(xa, -0.55, zL - 0.3), v3(xa, -0.55, zR + 0.3), X, 0.58, 0.22, K.plain, K.edge, 0);
    if (!far)
      for (const z of [zR + 0.42, zL - 0.42]) main.beam(v3(xa, -0.42, z), v3(xb, -0.42, z), Z, 0.34, 0.14, K.riveted, K.edge, xa);
  }

  // Joints: an expansion plate across the road, a pier below (or an abutment at each end).
  const J = joints(c);
  J.forEach((s, m) => {
    if (!own(s)) return;
    const xj = x(s);
    if (!far) main.box(xj - 0.16, xj + 0.16, 0.025, 0.045, ROAD.far - 0.2, ROAD.near + 1.4, K.plate);
    const end = m === 0 || m === J.length - 1;
    const bottom = Math.max(WATER - 4, lowest(r, s, zL - 1, zR + 1) - 1.5);
    if (!end) {
      // A pier: wall, rounded noses up and down the river, a cap, bearings under each truss.
      conc.box(xj - 0.6, xj + 0.6, bottom, -0.85, zL - 0.2, zR + 0.2);
      conc.prism(xj, zL - 0.2, 0.6, bottom, -0.85, 10);
      conc.prism(xj, zR + 0.2, 0.6, bottom, -0.85, 10);
      conc.box(xj - 0.85, xj + 0.85, -0.85, -0.6, zL - 1.0, zR + 1.0);
      for (const z of [zR, zL]) main.box(xj - 0.3, xj + 0.3, -0.6, -0.3, z - 0.3, z + 0.3, K.plain);
    } else {
      // An abutment: a block under the end of the deck, wing walls back into the bank.
      const dir = m === 0 ? -1 : 1;
      const xa = xj + dir * 4;
      conc.box(Math.min(xj - dir * 0.6, xa), Math.max(xj - dir * 0.6, xa), Math.min(bottom, -2), -0.02, zL - 1.4, zR + 1.4);
      if (!far)
        for (const z of [zR + 1.4, zL - 1.4]) {
          const xw = xj + dir * 12;
          conc.box(Math.min(xa, xw), Math.max(xa, xw), Math.min(bottom, -2) + 1, -0.1, z - 0.25, z + 0.25);
        }
    }
  });

  const g = new THREE.Group();
  g.position.set(c.x, 0, c.z);
  g.rotation.y = -c.h;
  for (const m of [main.mesh(steel(paint)), fine.mesh(steel(paint), false), conc.mesh(CONCRETE)]) if (m) g.add(m);

  // The river (and its reeds) with the strip that holds the middle of the bridge.
  if (own(c.s) && !far) {
    const half = (c.s1 - c.s0) / 2;
    const width = 2 * (half + 90);
    const len = 1400;
    const down = rng.chance(0.5) ? 1 : -1;
    const wg = new THREE.PlaneGeometry(width, len, 8, 28).rotateX(-Math.PI / 2);
    // uv in metres: x across the river (along the road), y downstream. The current fades
    // out toward the edges, into the still water of the land around.
    const uv = wg.attributes.uv;
    const fade = new Float32Array(uv.count);
    for (let i = 0; i < uv.count; i++) {
      const u = (uv.getX(i) - 0.5) * width;
      const v = (uv.getY(i) - 0.5) * len;
      uv.setXY(i, u, v * down);
      fade[i] = Math.min(1, Math.max(0, Math.min(width / 2 - Math.abs(u), len / 2 - Math.abs(v)) / 50));
    }
    wg.setAttribute('aFade', new THREE.BufferAttribute(fade, 1));
    const water = new THREE.Mesh(wg, WATER_MAT);
    water.position.y = WATER + 0.06;
    water.receiveShadow = true;
    water.userData.dynamic = true;
    g.add(water);
    reeds(g, r, c, rng, half);
  }
  ctx.group.add(g);
}

/** Reeds along both banks, near the water line, up and down the river. */
function reeds(g: THREE.Group, r: Route, c: Crossing, rng: RNG, half: number): void {
  const list: { x: number; y: number; z: number; s: number; cell: number }[] = [];
  const p = { x: 0, z: 0 };
  for (let i = 0; i < 1400 && list.length < 520; i++) {
    const xl = rng.range(-half - 70, half + 70);
    const z = rng.range(-240, 240);
    if (z > ROAD.far - 2 && z < ROAD.near + 2) continue;
    r.worldOf(c.s + xl, z, p);
    const y = r.ground(p.x, p.z);
    if (y < WATER - 0.25 || y > WATER + 1.1) continue;
    // In clumps: a few more around each one found.
    const n = rng.int(1, 4);
    for (let k = 0; k < n; k++) {
      const xx = xl + rng.range(-1.5, 1.5);
      const zz = z + rng.range(-1.5, 1.5);
      list.push({ x: xx, y: y - 0.05, z: zz, s: rng.range(1.1, 2.3), cell: rng.int(0, 3) });
    }
  }
  if (!list.length) return;
  reedMat ??= reedMaterial(reedAtlas());
  const geo = reedGeo.clone();
  const cells = new Float32Array(list.length);
  const im = new THREE.InstancedMesh(geo, reedMat, list.length);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  list.forEach((it, i) => {
    q.setFromEuler(e.set(0, rng.next() * Math.PI, 0));
    m4.compose(v3(it.x, it.y, it.z), q, v3(it.s * 0.8, it.s, it.s * 0.8));
    im.setMatrixAt(i, m4);
    cells[i] = it.cell;
  });
  geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(cells, 1));
  im.computeBoundingSphere();
  im.receiveShadow = true;
  im.userData.dynamic = true;
  g.add(im);
}

export default function crossings(c: DecorCtx): Decor {
  const r = c.route;
  c.strips.decorate((ctx) => {
    r.crossings.forEach((cr, i) => {
      // Abutments and wing walls reach a little past the ends.
      if (cr.s1 + 1 < ctx.s0 || cr.s0 - 1 >= ctx.s1) return;
      buildBridge(ctx, cr, i);
    });
  });

  let lastS = -Infinity;
  return {
    update(_dt, t, car) {
      river.time.value = t;
      const n = car.night;
      // Sparkles take the sun's colour, and go out at night; the water holds a little sky.
      river.spark.value.setRGB(1.0 - n * 0.9, 0.86 - n * 0.78, 0.62 - n * 0.5);
      river.sky.value.setRGB(0.12 - n * 0.1, 0.15 - n * 0.12, 0.18 - n * 0.12);
      // A knock as each axle crosses a joint (not when the car jumps along the road).
      const ds = car.s - lastS;
      if (ds > 0 && ds < 5) {
        const cr = r.crossingAt(car.s, 5);
        if (cr)
          for (const j of joints(cr))
            for (const a of [j, j + WHEELBASE])
              if (a > lastS && a <= car.s) c.sound('wood', 0);
      }
      lastS = car.s;
    },
    bump(s) {
      const cr = r.crossingAt(s, 6);
      if (!cr) return 0;
      let b = 0;
      for (const j of joints(cr)) {
        b = Math.max(b, 1 - Math.abs(s - j) / 0.7, 0.7 * (1 - Math.abs(s - j - WHEELBASE) / 0.7));
      }
      return clamp(b, 0, 1);
    },
  };
}
