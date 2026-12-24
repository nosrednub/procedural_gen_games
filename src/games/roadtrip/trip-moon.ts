// On the moon: a special trip (trips.ts) up a mountain at dusk, on up a slender ramp through the clouds and over
// among the stars, and down onto the moon. The windows are open and nobody minds.
//
//   trip-moon-plan.ts     the road, the places, the shape of the ground, where the sun stands
//   trip-moon-air.ts      the dusk's air and the want of it, and how the ground curves away: every material's
//   trip-moon-mat.ts      what everything is painted with; the sky, the Earth and the moon in it
//   trip-moon-light.ts    the light, where the Earth stands, the stars
//   trip-moon-ground.ts   the mountain, the cloud, the moon's ground and its shadows
//   trip-moon-way.ts      the ramp
//   trip-moon-plain.ts    the cable and its lamps, boulders, floating stones, the rover; the old landing place
//   trip-moon-town.ts     the domes, the monorail, the rockets
//   trip-moon-canyon.ts   the crystals
//   trip-moon-far.ts      the listening bowl, and the Luna
//   trip-moon-life.ts     dust, stones, lamps, moths, shooting stars: many of a kind in one draw
//   trip-moon-touch.ts    what the hand meets
//   trip-moon-sound.ts    what it sounds like
//   trip-stream.ts, trip-piece.ts, trip-hand.ts, trip-geo.ts, trip-mat.ts, trip-shape.ts, trip-plan.ts   what every trip is built with
import * as THREE from 'three';
import type { DecorCtx } from './decor';
import type { Route } from './route';
import type { CarView } from './land';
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
import { town, Townfolk } from './trip-moon-town';
import { canyon } from './trip-moon-canyon';
import { bowl, Luna } from './trip-moon-far';
import { MoonTouch } from './trip-moon-touch';
import { MoonSound } from './trip-moon-sound';
import { Dust, falling, LIFE_U, lives, warmLife } from './trip-moon-life';

const PARTS: Part[] = [ground, mountain, cloud, ramp, boulders, cable, stones, plain, landing, town, canyon, bowl];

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

/** The car weighs little: over a crest it leaves the road a hand's breadth or two, and comes down slowly. */
export class Lift {
  /** How far off the road it is (m). */
  y = 0;
  private v = 0;
  private up = 0;
  private s = -1e9;
  onDown: (k: number) => void = () => {};
  step(dt: number, s: number, height: (s: number) => number, on: number): void {
    if (dt <= 0) return;
    const jump = Math.abs(s - this.s) > 40, was = this.y;
    // How fast the road itself goes up or down under the car.
    const up = ((height(s + 0.6) - height(s - 0.6)) / 1.2) * (jump ? 0 : (s - this.s) / dt);
    this.s = s;
    if (jump) this.y = this.v = 0;
    else {
      this.v += this.up - up - 0.42 * dt;
      this.y += this.v * dt;
      if (this.y <= 0) {
        if (was > 0.03 && this.v < -0.1) this.onDown(Math.min(1, -this.v * 2.2));
        this.y = 0;
        this.v = Math.max(0, this.v);
      } else if (this.y > 0.42) this.v = Math.min(this.v, (0.5 - this.y) * 0.6);
      this.y *= on;
    }
    this.up = up;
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
    const folk = new Townfolk(c, plan, dust), luna = new Luna(c, plan);
    const touch = new MoonTouch(c, plan, (s) => land.round(s), () => land.pieces, dust);
    const sound = new MoonSound(plan, folk, luna);
    const lift = new Lift();
    touch.onTouch = (k, pan, n) => sound.touch(k, pan, n);
    touch.onLight = (d, n) => sound.light(d, n);
    folk.on = (k) => sound.event(k);
    luna.onWake = () => sound.event('wake');
    luna.onBeat = (k) => sound.event('beat', k);
    let now = 0, view: CarView | null = null;
    lift.onDown = (k) => {
      sound.thud(k);
      // (And dust jumps from under all four wheels.)
      if (!view) return;
      const fx = Math.cos(view.h), fz = Math.sin(view.h), o = c.world.position, y = c.route.roadY(view.s);
      for (let i = 0; i < 46; i++) {
        const b = i % 2 ? 1.35 : -1.35, e = i % 4 < 2 ? 0.9 : -0.9, out = e * (0.6 + 2 * Math.random()), v = view.speed * (0.3 + 0.35 * Math.random());
        dust.go(now, fx * b - fz * e - o.x, y + 0.04, fz * b + fx * e - o.z, fx * v - fz * out, 0.4 + 1.3 * Math.random(), fz * v + fx * out, y + 0.01, 0.012 + 0.03 * Math.random() ** 2, 0.8 + 0.3 * Math.random());
      }
    };
    (window as unknown as Record<string, unknown>).__rtMoon = { plan, land, light, air: AIR, dust, folk, luna, touch, sound, lift };
    return {
      aim: () => touch.aim(),
      get water() {
        return 0.85 * light.space;
      },
      get rise() {
        return light.space;
      },
      decor: {
        update(dt, t, car) {
          now = t;
          view = car;
          CAR.s = car.s;
          CAR.x = car.x;
          CAR.z = car.z;
          stillWeather(dt, car.speed, 0.12 * (1 - light.space));
          lift.step(dt, car.s, (s) => c.route.roadY(s), light.space);
          c.world.position.y -= lift.y;
          land.move(t);
          folk.update(dt, t, car);
          luna.update(dt, car);
          touch.update(dt, t, car, light.space, lift.y);
          sound.update(dt, car, light.dusk, light.space, touch.following.startsWith('moon:dust'));
          dust.flush();
          // (Up the ramp and down again there is a world to look at; and on the moon nobody hurries.)
          if (car.s > CLOUD.from && car.s < DOWN) limitSpeed('among the stars', 13, 0.5, 3);
          else if (car.s >= DOWN) limitSpeed('on the moon', 12.5, 0.5, 3);
        },
        tracks: (car) => touch.tracks(car),
        warm: () => {
          const w = warmOf([M.solid, luna.mesh.material as THREE.Material, M.shade, M.glass, M.glow], ['normal', 'aCol', 'aLit', 'aFace', 'aTag', 'aMove']), more = warmLife();
          return { roots: [...w.roots, ...more], done: () => (w.done(), more.forEach((m) => (m.removeFromParent(), (m as THREE.Mesh).geometry.dispose()))) };
        },
      },
      light(sky, car, t) {
        light.apply(sky, car, t, land.wide);
        LIFE_U.uFall.value = plan.amount(car.s, 'far', 200);
        LIFE_U.uGrain.value.copy(light.dust);
      },
    };
  },
};
