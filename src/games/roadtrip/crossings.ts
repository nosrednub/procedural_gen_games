// Bridges over the rivers, one of many kinds: a stone arch, a concrete slab, a
// timber trestle or a culvert over a creek; a camelback pony truss, a tall
// through truss like the photograph, a concrete arch or a plate girder over a
// river; a multi-span truss, a suspension bridge, a viaduct or a cable-stayed
// bridge over a wide one. Each is painted (rust, stains, moss, grain), has its
// own line for the hand to trace (returned from `tracks`), its own speed limit
// for the driving, and the river sliding under it with sparkles and reeds.
//
// Each bridge is built in its own frame (x along the road from the middle of the
// bridge, y up, z = d across it): the road is straight over every bridge. Each
// piece belongs to the strip that holds its start, so strips never build one twice.
import * as THREE from 'three';
import { RNG, hash3, clamp } from '../../engine/rng';
import type { DecorCtx, Decor, Warm } from './decor';
import type { StripCtx } from './strips';
import type { CarView } from './land';
import { lane } from './lane';
import { ROAD, WATER, RANK, Crossing, Route } from './route';
import type { Track } from './track';
import { B } from './crossings-lib';
import { steel, CONCRETE, WATER_MAT, river, reedAtlas, reedMaterial } from './crossings-paint';
import { stone, wood, DARK } from './crossings-mat';
import { styleOf } from './crossings-pick';
import { Geo } from './crossings-geo';

/** Car wheelbase: the rear wheels knock a moment after the front. */
const WHEELBASE = 2.7;
/** Bridges with expansion joints that knock under the wheels. */
const KNOCKS = new Set(['pony truss', 'through truss', 'girder', 'concrete arch', 'viaduct', 'suspension', 'cable-stayed', 'trestle']);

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
  const n = Math.max(1, Math.round((c.s1 - c.s0) / c.span));
  return Array.from({ length: n + 1 }, (_, m) => c.s0 + (m * (c.s1 - c.s0)) / n);
}

const SIGN = new THREE.MeshLambertMaterial({ color: 0xe6bd22 });
const GLYPH = new THREE.MeshBasicMaterial({ color: 0x1a1612 });

/** A yellow diamond warning sign on a post, facing traffic coming from -x, before a narrow bridge. */
function warnSign(g: THREE.Group, x: number, z: number, black: Geo, yellow: Geo, post: Geo): void {
  const y0 = 1.5;
  const r = 0.55;
  post.box(x - 0.04, x + 0.04, 0, y0 + 0.2, z - 0.04, z + 0.04, 0);
  const d = (rr: number, geo: Geo, off: number) =>
    geo.quad([v3(x - 0.06 - off, y0 + rr, z), v3(x - 0.06 - off, y0, z + rr), v3(x - 0.06 - off, y0 - rr, z), v3(x - 0.06 - off, y0, z - rr)], v3(-1, 0, 0), [0, 0, 1, 0, 1, 1, 0, 1]);
  d(r, yellow, 0);
  d(r * 0.86, black, 0.005);
  d(r * 0.8, yellow, 0.01);
  // The glyph: two bars pinching in.
  for (const s of [-1, 1]) black.quad([v3(x - 0.08, y0 + 0.3, z + s * 0.22), v3(x - 0.08, y0 + 0.3, z + s * 0.16), v3(x - 0.08, y0 - 0.3, z + s * 0.12), v3(x - 0.08, y0 - 0.3, z + s * 0.18)], v3(-1, 0, 0), [0, 0, 1, 0, 1, 1, 0, 1]);
  void g;
}

function buildBridge(ctx: StripCtx, c: Crossing, index: number): void {
  const r = ctx.route;
  const rng = new RNG(hash3(r.seed, index, 4711));
  // Materials come from their own stream: the style's draws (and the guide's, built the same way) must start from the same state.
  const mat = new RNG(hash3(r.seed, index, 4712));
  const paint = mat.int(0, 4);
  const style = styleOf(r, index);
  const b = new B(r, c, rng, ctx.far, ctx.s0, ctx.s1);
  style.build(b);
  const sign = new Geo();
  const glyph = new Geo();
  const postG = new Geo();
  const g = new THREE.Group();
  g.position.set(c.x, r.roadY(c.s), c.z);
  g.rotation.y = -c.h;
  if (style.warn && !ctx.far && b.ownX(-b.half - 70)) {
    const z = lane.ourSide(3.4);
    warnSign(g, -b.half - 70, z, glyph, sign, postG);
    g.name = 'narrow bridge sign';
    g.userData.across = z; // (for the tests)
  }
  const mats = [steel(paint), steel(paint), CONCRETE, stone(mat.int(0, 2)), wood(mat.int(0, 1)), steel(5), DARK];
  b.groups().forEach(({ geo, shadows }, i) => {
    const m = geo.mesh(mats[i], shadows);
    if (m) g.add(m);
  });
  for (const [geo, mat] of [[sign, SIGN], [glyph, GLYPH], [postG, steel(5)]] as const) {
    const m = geo.mesh(mat, false);
    if (m) g.add(m);
  }

  // The river (and its reeds) with the strip that holds the middle of the bridge.
  if (b.own(c.s) && !ctx.far) {
    const half = b.half;
    const width = 2 * (half + 90);
    const len = 1400;
    const down = rng.chance(0.5) ? 1 : -1;
    const wg = new THREE.PlaneGeometry(width, len, 8, 28).rotateX(-Math.PI / 2);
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
    water.position.y = WATER + 0.06 - r.roadY(c.s);
    // Drawn after the water sheet (land.ts), which it rides on.
    water.renderOrder = 1;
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

/**
 * A scrap of every bridge material (each steel paint, concrete, the stones, the timbers, the dark
 * mouth, the warning sign), the river sheet and a clump of reeds: drawn once under the title card so
 * the first bridge doesn't stall on its shaders. The materials are shared, so nothing is disposed but geometry.
 */
function warmBridges(): Warm {
  const g = new THREE.Group();
  const mats: THREE.Material[] = [0, 1, 2, 3, 4, 5].map((i) => steel(i));
  mats.push(CONCRETE, stone(0), stone(1), stone(2), wood(0), wood(1), DARK, SIGN, GLYPH);
  for (const m of mats)
    for (const shadows of [true, false]) {
      const geo = new Geo();
      geo.box(0, 1, 0, 1, 0, 1, 0);
      const mesh = geo.mesh(m, shadows);
      if (mesh) g.add(mesh);
    }
  const wg = new THREE.PlaneGeometry(4, 4).rotateX(-Math.PI / 2);
  wg.setAttribute('aFade', new THREE.BufferAttribute(new Float32Array(wg.attributes.position.count).fill(1), 1));
  const water = new THREE.Mesh(wg, WATER_MAT);
  water.renderOrder = 1;
  g.add(water);
  reedMat ??= reedMaterial(reedAtlas());
  const rg = reedGeo.clone();
  rg.setAttribute('aCell', new THREE.InstancedBufferAttribute(new Float32Array(2), 1));
  const im = new THREE.InstancedMesh(rg, reedMat, 2);
  im.receiveShadow = true;
  g.add(im);
  return {
    roots: [g],
    done() {
      g.removeFromParent();
      g.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    },
  };
}

export default function crossings(c: DecorCtx): Decor {
  const r = c.route;
  c.strips.decorate((ctx) => {
    r.crossings.forEach((cr, i) => {
      // Abutments and wing walls reach a little past the ends (the warning sign well before).
      if (cr.s1 + 30 < ctx.s0 || cr.s0 - 100 >= ctx.s1) return;
      buildBridge(ctx, cr, i);
    });
  });

  let lastS = -Infinity;
  const styles = new Map<number, ReturnType<typeof styleOf>>();
  const styleFor = (cr: Crossing) => {
    const i = r.crossings.indexOf(cr);
    if (!styles.has(i)) styles.set(i, styleOf(r, i));
    return styles.get(i)!;
  };
  // Each bridge's guide line, made once (a bridge's style builds it with a throwaway frame).
  const guides = new Map<number, ReturnType<ReturnType<typeof styleOf>['build']>>();
  const guideOf = (i: number) => {
    let gd = guides.get(i);
    if (!gd) {
      const cr = r.crossings[i];
      gd = styleOf(r, i).build(new B(r, cr, new RNG(hash3(r.seed, i, 4711)), true, 1e9, 1e9 + 1));
      guides.set(i, gd);
    }
    return gd;
  };
  const w = { x: 0, z: 0 };
  return {
    warm: () => warmBridges(),
    update(_dt, t, car) {
      river.time.value = t;
      // A knock as each axle crosses a joint (not when the car jumps along the road).
      const ds = car.s - lastS;
      if (ds > 0 && ds < 5) {
        const cr = r.crossingAt(car.s, 5);
        if (cr && KNOCKS.has(styleFor(cr).name))
          for (const j of joints(cr))
            for (const a of [j, j + WHEELBASE])
              if (a > lastS && a <= car.s) c.sound('wood', 0);
      }
      lastS = car.s;
    },
    bump(s) {
      const cr = r.crossingAt(s, 6);
      if (!cr || !KNOCKS.has(styleFor(cr).name)) return 0;
      let b = 0;
      for (const j of joints(cr)) b = Math.max(b, 1 - Math.abs(s - j) / 0.7, 0.7 * (1 - Math.abs(s - j - WHEELBASE) / 0.7));
      return clamp(b, 0, 1);
    },
    /** The hand's line on each bridge in view: whatever its style draws (top chord, diagonals, cable, rail). */
    tracks(car: CarView): Track[] {
      const out: Track[] = [];
      r.crossings.forEach((cr, i) => {
        if (cr.s1 < car.s - 40 || cr.s0 > car.s + 460) return;
        const gd = guideOf(i);
        const half = (cr.s1 - cr.s0) / 2;
        const from = Math.max(gd.from ?? -half, car.s - cr.s - 40);
        const to = Math.min(gd.to ?? half, car.s - cr.s + 460);
        if (to <= from) return;
        const yy = r.roadY(car.s);
        const h = cr.h;
        const ch = Math.cos(h);
        const sh = Math.sin(h);
        out.push({
          kind: 'bridge',
          id: `bridge:${i}`,
          rank: RANK.bridge,
          from,
          to,
          step: 0.7,
          at(u, v) {
            const y = gd.y(u);
            if (y === null) return false;
            // local (u, y, z) -> world, as the bridge's group is placed (x along the road, z across).
            void w;
            const wx = cr.x + u * ch - gd.z * sh;
            const wz = cr.z + u * sh + gd.z * ch;
            v.set(wx - car.x, r.roadY(cr.s) + y - yy, wz - car.z);
            return true;
          },
        });
      });
      return out;
    },
  };
}
