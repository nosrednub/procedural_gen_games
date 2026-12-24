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
//   trip-mat.ts, trip-geo.ts   the materials, and the builder of merged, lamp-lit geometry (every trip's)
//   trip-stream.ts, trip-piece.ts, trip-hand.ts   building the world as it is driven through (every trip's)
import * as THREE from 'three';
import type { DecorCtx, Warm } from './decor';
import type { Route } from './route';
import type { Ground, TripMaker, TripWorld } from './trips';
import { TripStream, warmOf, type Built } from './trip-stream';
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
import { batGeometry, moves } from './trip-cavern-moves';
import { stillWeather } from './trip-hand';
import { CavernTouch } from './trip-cavern-touch';
import { CavernSound } from './trip-cavern-sound';

const PARTS: Part[] = [rock, road, ledge, wonders, city, crystals, lake, garden, moves];
/** How far along the road the cavern is built: ahead, behind, and behind when it can be seen (from outside the car). */
const AHEAD = 1360;
const BEHIND = 90;
const BEHIND_WIDE = 700;

class CavernGround extends TripStream<Piece> {
  private lampCache = new Map<number, RoadLamp[]>();
  constructor(readonly route: Route, readonly plan: CavernPlan) {
    super({ name: 'cavern', ahead: AHEAD, behind: BEHIND, behindWide: BEHIND_WIDE });
  }
  protected override forget(i: number): void {
    this.lampCache.delete(i);
  }

  private lampsIn(i: number): RoadLamp[] {
    let l = this.lampCache.get(i);
    if (!l) {
      l = [];
      if (i >= 0) for (const p of PARTS) p.lamps?.(this.plan, i * PIECE, (i + 1) * PIECE, l);
      this.lampCache.set(i, l);
    }
    return l;
  }

  protected *make(i: number): Generator<void, Built<Piece>, void> {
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
    const movers: Built<Piece>['movers'] = [];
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
const warmAll = (): Warm => warmOf(Object.values(tripMats()).filter((m): m is THREE.ShaderMaterial => m instanceof THREE.ShaderMaterial), ['normal', 'aCol', 'aLit', 'aFace', 'aTag', 'aMove', 'aFall', 'aBat', 'aWay']);

export const trip: TripMaker = {
  day: 0.15,
  outside: { yaw: -2.35, pitch: 0.2, dist: 8.6 },
  mirror: { sky: ['#1f2440', '#3a3f66', '#c08a4c'], land: ['#4a4658', '#38364a', '#262638'] },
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
          stillWeather(dt, car.speed, 0.12);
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
