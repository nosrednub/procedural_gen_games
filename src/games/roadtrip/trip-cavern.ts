// Under the mountain: a special trip (trips.ts) down a lamplit passage into a cavern as big as a valley, and
// on through one hall after another. This file streams it: the rock and all that is in it are built 80 m of
// road at a time (trip-cavern-piece.ts), a little a frame, well before they come out of the haze.
//
//   trip-cavern-plan.ts    the road, the places, the rock's cross-section
//   trip-cavern-rock.ts    walls, roof, ground, dripstone and columns
//   trip-cavern-road.ts    timber frames, lanterns, rails and cables by the road
//   trip-cavern-light.ts   the air and the light of each place
//   trip-cavern-wonders.ts, -city, -crystal, -lake, -garden, -ledge   what stands in each place
//   trip-cavern-moves.ts   the lifts, the cable car, the boats, the bats
//   trip-cavern-touch.ts, -sound   what the hand meets, what is heard
//   trip-mat.ts, trip-geo.ts   the materials, and the builder of merged, lamp-lit geometry
import * as THREE from 'three';
import type { DecorCtx, Warm } from './decor';
import type { CarView } from './land';
import type { Route } from './route';
import type { Ground, TripMaker, TripWorld } from './trips';
import { CavernPlan, mirrored } from './trip-cavern-plan';
import { Piece, PIECE, type Part, type RoadLamp } from './trip-cavern-piece';
import { tripMats, TRIP } from './trip-mat';
import type { Lamp } from './trip-geo';
import { rock } from './trip-cavern-rock';
import { road } from './trip-cavern-road';
import { wonders } from './trip-cavern-wonders';
import { city } from './trip-cavern-city';
import { CavernLight } from './trip-cavern-light';
import { crystals } from './trip-cavern-crystal';
import { lake } from './trip-cavern-lake';
import { garden } from './trip-cavern-garden';
import { ledge } from './trip-cavern-ledge';
import { batGeometry, moves, type Mover } from './trip-cavern-moves';
import { CavernTouch } from './trip-cavern-touch';
import { CavernSound } from './trip-cavern-sound';

const PARTS: Part[] = [rock, road, ledge, wonders, city, crystals, lake, garden, moves];
/** How far along the road the cavern is built: ahead, behind, and behind when it can be seen (from outside the car). */
const AHEAD = 1360;
const BEHIND = 90;
const BEHIND_WIDE = 700;

interface Built {
  piece: Piece;
  root: THREE.Group;
  sphere: THREE.Sphere;
  /** Its moving things: each one's meshes (and their twins in the water). */
  movers: { m: Mover; meshes: THREE.Mesh[] }[];
}

class CavernGround implements Ground {
  readonly root = new THREE.Group();
  wide = false;
  private built = new Map<number, Built>();
  private job: { i: number; g: Generator<void, Built, void> } | null = null;
  private queued = 0;
  private lampCache = new Map<number, RoadLamp[]>();
  private frustum = new THREE.Frustum();
  private m = new THREE.Matrix4();
  private ball = new THREE.Sphere();
  constructor(readonly route: Route, readonly plan: CavernPlan) {
    this.root.name = 'cavern';
  }
  /** The pieces standing now. */
  get pieces(): Iterable<Piece> {
    return this.each();
  }
  private *each(): Generator<Piece> {
    for (const b of this.built.values()) yield b.piece;
  }
  get counts() {
    return { near: this.built.size, far: 0, queued: this.queued };
  }
  get settled(): boolean {
    return this.queued === 0 && !this.job;
  }
  /** How many pieces close by are still to build. */
  behind = 0;

  private lampsIn(i: number): RoadLamp[] {
    let l = this.lampCache.get(i);
    if (!l) {
      l = [];
      if (i >= 0) for (const p of PARTS) p.lamps?.(this.plan, i * PIECE, (i + 1) * PIECE, l);
      this.lampCache.set(i, l);
    }
    return l;
  }

  private *make(i: number): Generator<void, Built, void> {
    const p = new Piece(i, this.plan, this.route);
    const lamps: Lamp[] = [];
    for (let k = i - 1; k <= i + 1; k++) for (const l of this.lampsIn(k)) lamps.push(p.lamp(l));
    for (const part of PARTS) {
      const from = p.solid.count;
      yield* part.build(p);
      yield;
      p.solid.bake(lamps, from);
      yield;
    }
    const M = tripMats();
    const root = new THREE.Group();
    root.position.set(p.ox, 0, p.oz);
    const g = p.solid.geometry();
    yield;
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, order: number) => {
      const m = new THREE.Mesh(geo, mat);
      m.renderOrder = order;
      m.matrixAutoUpdate = false;
      m.frustumCulled = false; // (the whole piece is culled at once, in cull)
      root.add(m);
      return m;
    };
    add(g, M.solid, 0);
    if (p.glow.count) add(p.glow.geometry(), M.glow, 3);
    if (p.fall.idx.length) {
      const f = new THREE.BufferGeometry();
      f.setAttribute('position', new THREE.Float32BufferAttribute(p.fall.pos, 3));
      f.setAttribute('aFall', new THREE.Float32BufferAttribute(p.fall.tag, 4));
      f.setIndex(p.fall.idx);
      add(f, M.fall, 0);
    }
    // ---- Still water, and in the clearest of it the whole piece again, upside down ----
    const pl = this.plan.placeAt((p.s0 + p.s1) / 2);
    if (!Number.isNaN(pl.water)) {
      add(waterSheet(p, pl.water), M.water, 2);
      if (mirrored(pl.kind)) {
        const twin = new THREE.Group();
        twin.scale.y = -1;
        twin.position.y = 2 * pl.water;
        twin.matrixAutoUpdate = false;
        twin.updateMatrix();
        for (const m of [...root.children] as THREE.Mesh[]) {
          const k = m.material === M.solid ? M.solidMirror : m.material === M.glow ? M.glowMirror : null;
          if (!k) continue;
          const c = new THREE.Mesh(m.geometry, k);
          c.renderOrder = m.material === M.glow ? 1 : 0;
          c.matrixAutoUpdate = false;
          c.frustumCulled = false;
          twin.add(c);
        }
        root.add(twin);
      }
    }
    const bats = batGeometry(p);
    if (bats) add(bats, M.bats, 0);
    const movers: Built['movers'] = [];
    for (const m of p.movers) {
      const meshes: THREE.Mesh[] = [];
      const two = [[m.solid.geometry(), M.solid, M.solidMirror], [m.glow.geometry(), M.glow, M.glowMirror]] as const;
      for (const [geo, mat, twin] of two) {
        meshes.push(add(geo, mat, mat === M.glow ? 3 : 0));
        if (!m.mirror) continue;
        const k = new THREE.Mesh(geo, twin);
        k.renderOrder = twin === M.glowMirror ? 1 : 0;
        k.matrixAutoUpdate = false;
        k.frustumCulled = false;
        (root.children.find((o) => o.type === 'Group') ?? root).add(k);
        meshes.push(k);
      }
      movers.push({ m, meshes });
    }
    const sphere = g.boundingSphere!.clone();
    if (mirrored(pl.kind)) sphere.radius += 40;
    root.matrixAutoUpdate = false;
    root.updateMatrix();
    return { piece: p, root, sphere, movers };
  }

  update(_dt: number, _t: number, car: CarView, budgetMs = 6): void {
    const a = Math.max(0, Math.floor((car.s - (this.wide ? BEHIND_WIDE : BEHIND)) / PIECE));
    const b = Math.floor((car.s + AHEAD) / PIECE);
    const here = Math.floor(car.s / PIECE);
    for (const [i, q] of this.built)
      if (i > b + 1 || i < Math.min(a, here - 2) - (this.wide ? 1 : 0)) {
        q.root.removeFromParent();
        q.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
        this.built.delete(i);
        this.lampCache.delete(i);
      }
    if (this.job && (this.job.i < a || this.job.i > b)) this.job = null;
    const t0 = performance.now();
    do {
      if (!this.job) {
        // The nearest one missing, ahead before behind.
        let next = -1;
        for (let i = here; i <= b && next < 0; i++) if (!this.built.has(i)) next = i;
        for (let i = here - 1; i >= a && (next < 0 || next > here + 3); i--) if (!this.built.has(i)) (next = i), (i = -1);
        if (next < 0) break;
        this.job = { i: next, g: this.make(next) };
      }
      const r = this.job.g.next();
      if (r.done) {
        this.built.set(this.job.i, r.value);
        this.root.add(r.value.root);
        this.job = null;
      }
    } while (performance.now() - t0 < budgetMs);
    this.queued = 0;
    this.behind = 0;
    for (let i = a; i <= b; i++) if (!this.built.has(i)) (this.queued++, i <= here + 4 && i >= here - 1 && this.behind++);
  }

  /** The pieces round s: the one it is in, and its neighbours. */
  round(s: number): Piece[] {
    const i = Math.floor(s / PIECE);
    if (i === this.roundI && this.roundN === this.built.size) return this.roundOf;
    this.roundI = i;
    this.roundN = this.built.size;
    this.roundOf = [];
    for (let k = i - 1; k <= i + 1; k++) {
      const b = this.built.get(k);
      if (b) this.roundOf.push(b.piece);
    }
    return this.roundOf;
  }
  private roundI = -9;
  private roundN = -1;
  private roundOf: Piece[] = [];

  /** Put everything that moves where it is at `t` (only what is in the picture). */
  move(t: number): void {
    const o = this.where;
    for (const q of this.built.values()) {
      if (!q.root.visible || !q.movers.length) continue;
      for (const v of q.movers) {
        v.m.at(t, o);
        this.mm.makeRotationY(-o.yaw).setPosition(o.x, o.y, o.z);
        for (const k of v.meshes) {
          k.matrix.copy(this.mm);
          k.matrixWorldNeedsUpdate = true;
        }
      }
    }
  }
  private where = { x: 0, y: 0, z: 0, yaw: 0 };
  private mm = new THREE.Matrix4();

  cull(proj: THREE.Matrix4, camWorld: THREE.Matrix4): void {
    this.frustum.setFromProjectionMatrix(this.m.copy(camWorld).invert().premultiply(proj));
    for (const q of this.built.values()) {
      this.ball.copy(q.sphere).applyMatrix4(q.root.matrixWorld);
      q.root.visible = this.frustum.intersectsSphere(this.ball);
    }
  }
}

/** The water's surface across one piece, wall to wall. */
function waterSheet(p: Piece, y: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  let k = 0;
  for (let s = p.s0; s <= p.s1; s += 8) {
    const x = p.section(s);
    const l = p.plan.placeAt(s).kind === 'lake' ? x.dl : -4;
    for (let i = 0; i <= 6; i++) {
      const q = p.at(s, l + ((x.dr - l) * i) / 6, 0);
      pos.push(q[0], y, q[2]);
    }
    if (s < p.s1) for (let i = 0; i < 6; i++) idx.push(k + i, k + i + 1, k + i + 8, k + i, k + i + 8, k + i + 7);
    k += 7;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

/** One small triangle of every material, so all their shaders are compiled behind the title card. */
function warmAll(): Warm {
  const M = tripMats();
  const roots = Object.values(M).filter((m): m is THREE.ShaderMaterial => m instanceof THREE.ShaderMaterial).map((m) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    for (const [k, n] of [['normal', 4], ['aCol', 4], ['aLit', 4], ['aFace', 4], ['aTag', 4], ['aMove', 4], ['aFall', 4], ['aBat', 4], ['aWay', 4]] as const) g.setAttribute(k, new THREE.Float32BufferAttribute(new Float32Array(3 * n).fill(0.5), n));
    return new THREE.Mesh(g, m);
  });
  return { roots, done: () => roots.forEach((r) => (r.removeFromParent(), r.geometry.dispose())) };
}

export const trip: TripMaker = {
  day: 0.15,
  plan: (seed) => new CavernPlan(seed),
  ground: (route) => new CavernGround(route, route.plan as CavernPlan),
  build(c: DecorCtx, ground: Ground): TripWorld {
    const plan = c.route.plan as CavernPlan;
    const land = ground as CavernGround;
    c.scene.background = new THREE.Color();
    const light = new CavernLight(plan, c.route, c.scene);
    const near = (s: number) => land.round(s);
    const touch = new CavernTouch(c, plan, near);
    const sound = new CavernSound(plan, near);
    touch.onTouch = (t, pan) => sound.touch(t, pan);
    // (A testing aid: the plan, what is built, what was touched and heard.)
    (window as unknown as Record<string, unknown>).__rtCavern = { plan, land, touch, sound, light };
    return {
      aim: () => touch.aim(),
      decor: {
        update(dt, _t, car) {
          light.tick(dt, car.speed);
          land.move(_t);
          // What glows by the window as it goes by (it is level with the child's eye a little ahead of the car).
          light.passing.setRGB(0, 0, 0);
          for (const p of near(car.s)) for (const q of p.pass) {
            const d = q.s - car.s - 2.5;
            const k = Math.exp(-(d * d) / (q.w * q.w));
            if (k > 0.02) (light.passing.r += q.c.r * k), (light.passing.g += q.c.g * k), (light.passing.b += q.c.b * k);
          }
          touch.update(dt, car);
          sound.update(dt, car);
        },
        tracks: (car) => touch.tracks(car),
        warm: () => warmAll(),
      },
      light(sky, car, t) {
        if (sky.light.sun.castShadow) sky.light.sun.castShadow = false;
        TRIP.uPx.value = 560;
        TRIP.uNear.value = land.wide ? 4.5 : 0;
        // (Where the water that mirrors is, for cutting off what of the mirrored world is over it.)
        const p = plan.placeAt(car.s);
        const wet = mirrored(p.kind) ? p : plan.places[p.i + 1];
        if (wet && !Number.isNaN(wet.water)) tripMats().uWater.value = wet.water - c.route.roadY(car.s);
        TRIP.uCalm.value = p.kind === 'lake' ? 1 : 0;
        light.apply(sky, car, t);
      },
    };
  },
};
