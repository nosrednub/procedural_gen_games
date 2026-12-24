// On the moon: a special trip (trips.ts) up a mountain at dusk, on up a slender ramp through the clouds and over
// among the stars, and down onto the moon. The windows are open and nobody minds.
//
//   trip-moon-plan.ts     the road, the places, the shape of the ground, where the sun stands
//   trip-moon-air.ts      the dusk's air and the want of it, and how the ground curves away: every material's
//   trip-moon-mat.ts      what everything is painted with; the sky, the Earth and the moon in it
//   trip-moon-light.ts    the light, where the Earth stands, the stars
//   trip-moon-ground.ts   the mountain, the cloud, the moon's ground and its shadows
//   trip-moon-way.ts      the ramp
//   trip-stream.ts, trip-piece.ts, trip-hand.ts, trip-geo.ts, trip-mat.ts, trip-shape.ts, trip-plan.ts   what every trip is built with
import * as THREE from 'three';
import type { DecorCtx } from './decor';
import type { Route } from './route';
import type { Ground, TripMaker, TripWorld } from './trips';
import { limitSpeed } from './drive';
import { TripStream, warmOf, type Built } from './trip-stream';
import { stillWeather } from './trip-hand';
import { AIR } from './trip-moon-air';
import { CLOUD, DOWN, MoonPlan } from './trip-moon-plan';
import { CAR, Piece, type Part } from './trip-moon-piece';
import { moonMats } from './trip-moon-mat';
import { MoonLight, shell, stars } from './trip-moon-light';
import { cloud, ground, mountain } from './trip-moon-ground';
import { ramp } from './trip-moon-way';
import { boulders, cable, landing, plain, stones } from './trip-moon-plain';
import { Dust, falling, LIFE_U, lives, warmLife } from './trip-moon-life';

const PARTS: Part[] = [ground, mountain, cloud, ramp, boulders, cable, stones, plain, landing];

class MoonGround extends TripStream<Piece> {
  constructor(readonly route: Route, readonly plan: MoonPlan) {
    super({ name: 'moon', ahead: 480, behind: 90, behindWide: 420 });
  }
  protected *make(i: number): Generator<void, Built<Piece>, void> {
    const p = new Piece(i, this.plan, this.route);
    for (const part of PARTS) {
      yield* part(p);
      yield;
    }
    p.solid.bake(p.lamps);
    const M = moonMats();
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
    if (p.shade.count) add(p.shade.geometry(), M.shade, 1.2);
    if (p.glass.count) add(p.glass.geometry(), M.glass, 2.5);
    if (p.glow.count) add(p.glow.geometry(), M.glow, 3);
    for (const m of lives(p)) root.add(m);
    yield;
    const movers = p.movers.map((m) => ({ m, meshes: [m.id.startsWith('shade') ? add(m.solid.geometry(), M.shade, 1.2) : add(m.solid.geometry(), M.solid, 0), ...(m.glow.count ? [add(m.glow.geometry(), M.glow, 3)] : [])] }));
    root.matrixAutoUpdate = false;
    root.updateMatrix();
    // (The ground curves away: what is far off is drawn lower than it stands.)
    const sphere = g.boundingSphere!.clone();
    sphere.radius += 26;
    return { piece: p, root, sphere, movers };
  }
}

export const trip: TripMaker = {
  day: 0.2,
  mirror: { sky: ['#0c0d22', '#15163a', '#2a2a58'], land: ['#b8b2b4', '#8f8a9c', '#6a6684'] },
  outside: { yaw: -2.35, pitch: 0.17, dist: 9.4 },
  plan: (seed) => new MoonPlan(seed),
  ground(route) {
    const plan = route.plan as MoonPlan;
    plan.mean = route.mean;
    return new MoonGround(route, plan);
  },
  build(c: DecorCtx, land0: Ground): TripWorld {
    const plan = c.route.plan as MoonPlan;
    const land = land0 as MoonGround;
    const light = new MoonLight(plan);
    const M = moonMats();
    c.scene.add(shell(), stars(), falling(plan.mean));
    const dust = new Dust();
    c.world.add(dust.mesh);
    (window as unknown as Record<string, unknown>).__rtMoon = { plan, land, light, air: AIR };
    return {
      aim: () => null,
      get water() {
        return 0.85 * light.space;
      },
      get rise() {
        return light.space;
      },
      decor: {
        update(dt, t, car) {
          stillWeather(dt, car.speed, 0.12 * (1 - light.space));
          CAR.s = car.s;
          CAR.x = car.x;
          CAR.z = car.z;
          land.move(t);
          dust.flush();
          if (car.s > CLOUD.from && car.s < DOWN) limitSpeed('among the stars', 13, 0.5, 3);
          else if (car.s >= DOWN) limitSpeed('on the moon', 12.5, 0.5, 3);
        },
        tracks: () => [],
        warm: () => {
          const w = warmOf([M.solid, M.shade, M.glass, M.glow], ['normal', 'aCol', 'aLit', 'aFace', 'aTag', 'aMove']), more = warmLife();
          return { roots: [...w.roots, ...more], done: () => (w.done(), more.forEach((m) => (m.removeFromParent(), (m as THREE.Mesh).geometry.dispose()))) };
        },
      },
      light(sky, car, t) {
        light.apply(sky, car, t, land.wide);
        LIFE_U.uFall.value = 0;
      },
    };
  },
};
