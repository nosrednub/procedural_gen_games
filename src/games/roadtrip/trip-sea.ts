// Under the sea: a special trip (trips.ts) down a beach, into the water and on along the sea bed. The car
// simply drives in: the windows are open and nobody minds.
//
//   trip-sea-plan.ts     the road, the places, the shape of the sea bed
//   trip-sea-air.ts      the water: every material's haze, the net of light, the line the surface makes on the window
//   trip-sea-mat.ts      what everything is painted with; the surface from above and below
//   trip-sea-light.ts    each place's light, the cabin's too
//   trip-sea-ground.ts   the sea bed
//   trip-sea-reef.ts     what grows where: beach, coral, kelp, the drop's lip, the jellyfish valley
//   trip-sea-ruins.ts    the sunken city and the wreck
//   trip-sea-grow.ts     the shapes it is all made of
//   trip-sea-life.ts     shoals, bubbles, jellyfish, motes: many of a kind in one draw
//   trip-sea-whale.ts    the turtle, the ray, the whale and her calf
//   trip-sea-touch.ts    what the hand meets
//   trip-sea-sound.ts    what it sounds like
//   trip-stream.ts, trip-piece.ts, trip-hand.ts, trip-geo.ts, trip-mat.ts   what every trip is built with
import * as THREE from 'three';
import type { DecorCtx } from './decor';
import type { Route } from './route';
import type { Ground, TripMaker, TripWorld } from './trips';
import { limitSpeed } from './drive';
import { TripStream, warmOf, type Built } from './trip-stream';
import { stillWeather } from './trip-hand';
import { SEA, SHORE, UNDER, SeaPlan } from './trip-sea-plan';
import { Piece, type Part } from './trip-sea-piece';
import { seaMats } from './trip-sea-mat';
import { FINISH, SeaLight } from './trip-sea-light';
import { ground } from './trip-sea-ground';
import { verge, beach, coral, deep, forest, lip } from './trip-sea-reef';
import { city, wreck } from './trip-sea-ruins';
import { Guests } from './trip-sea-whale';
import { SeaTouch } from './trip-sea-touch';
import { SeaSound } from './trip-sea-sound';
import { Stream, jellies, motes, shoals, vents, warmLife } from './trip-sea-life';

const PARTS: Part[] = [ground, verge, beach, coral, forest, lip, deep, city, wreck];

class SeaGround extends TripStream<Piece> {
  constructor(readonly route: Route, readonly plan: SeaPlan) {
    super({ name: 'sea', ahead: 480, behind: 90, behindWide: 420 });
  }
  protected *make(i: number): Generator<void, Built<Piece>, void> {
    const p = new Piece(i, this.plan, this.route);
    for (const part of PARTS) {
      yield* part(p);
      yield;
    }
    p.solid.bake(p.lamps);
    const M = seaMats();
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
    for (const many of [shoals, vents, jellies]) {
      const m = many(p);
      if (m) root.add(m);
    }
    yield;
    const movers = p.movers.map((m) => ({ m, meshes: [add(m.solid.geometry(), M.solid, 0), ...(m.glow.count ? [add(m.glow.geometry(), M.glow, 3)] : [])] }));
    root.matrixAutoUpdate = false;
    root.updateMatrix();
    return { piece: p, root, sphere: g.boundingSphere!.clone(), movers };
  }
}

export const trip: TripMaker = {
  day: 0.2,
  finish: FINISH,
  mirror: { sky: ['#8fdcd8', '#4fb4c4', '#3f9ab4'], land: ['#c8c0a0', '#a8a890', '#7f8f88'] },
  outside: { yaw: -2.35, pitch: 0.17, dist: 9.4 },
  plan: (seed) => new SeaPlan(seed),
  ground: (route) => new SeaGround(route, route.plan as SeaPlan),
  build(c: DecorCtx, land0: Ground): TripWorld {
    const plan = c.route.plan as SeaPlan;
    const land = land0 as SeaGround;
    const light = new SeaLight(plan, c.route);
    const M = seaMats();
    // The surface and the far water go along with the car.
    const top = new THREE.Mesh(new THREE.CircleGeometry(1400, 64).rotateX(-Math.PI / 2), M.top);
    top.renderOrder = 1;
    const far = new THREE.Mesh(new THREE.SphereGeometry(3000, 24, 16), M.far);
    far.renderOrder = -0.5;
    for (const m of [top, far]) (m.frustumCulled = false), c.scene.add(m);
    c.scene.add(motes());
    const guests = new Guests(c, plan);
    const stream = new Stream();
    c.world.add(stream.mesh);
    const touch = new SeaTouch(c, plan, (s) => land.round(s), guests, stream);
    const sound = new SeaSound(plan, guests);
    touch.onTouch = (k, pan, n) => sound.touch(k, pan, n);
    (window as unknown as Record<string, unknown>).__rtSea = { plan, land, light, guests, stream, touch, sound };
    return {
      aim: () => touch.aim(),
      get water() {
        return light.under;
      },
      decor: {
        update(dt, t, car) {
          stillWeather(dt, car.speed, 0.12);
          land.move(t);
          guests.update(dt, car);
          touch.update(dt, t, car, light.under);
          sound.update(dt, car, light.under, touch.tip ? Math.min(1, car.speed / 10) : 0);
          top.position.y = SEA - c.route.roadY(car.s);
          // (Slowly into the water: it is the best part.)
          if (car.s > SHORE - 45 && car.s < UNDER) limitSpeed('into the sea', 6, 0.2, 3);
          // (And no hurry anywhere after: water is heavy, and there is a lot to see.)
          else if (car.s >= UNDER) limitSpeed('under the sea', 12, 0.5, 3);
        },
        tracks: (car) => touch.tracks(car),
        warm: () => {
          const w = warmOf([M.solid, M.glow], ['normal', 'aCol', 'aLit', 'aFace', 'aTag', 'aMove']), more = warmLife();
          return { roots: [...w.roots, ...more], done: () => (w.done(), more.forEach((m) => (m.removeFromParent(), (m as THREE.Mesh).geometry.dispose()))) };
        },
      },
      light(sky, car, t) {
        light.apply(sky, car, t, land.wide);
        land.reach = light.reach;
      },
    };
  },
};
