// More things to watch in the park: a cycling group, kids on scooters, a rowing
// boat, fishing from the jetty, a hayride, a scarecrow going up, pumpkin
// carving at dusk, geese overhead, a dog walker, tai chi at dawn, planting
// bulbs, a balloon seller, a hot cider cart and a horse rider.
//
// Same shape as life.ts and play.ts: build meshes in spawn(), animate them in
// update(), every choice from the seeded `rng`, a calm arc ending in `done`.
// Conventions that keep the director honest (see engine/director.ts):
//  - people and vehicles are top-level objects tagged to walk or roll in;
//    vehicles carrying people (bikes, wagons, horses) are ONE tagged group, so
//    they arrive and leave whole;
//  - props that exist at spawn are put together by the director after the
//    people arrive; anything that appears later is carried in or handed over;
//  - nothing mid-air or on the water is left behind: bobbers, balloons, cups
//    are parented to a hand or hidden before `done`.
import * as THREE from 'three';
import { RNG, lerp, smoothstep, clamp } from '../../engine/rng';
import { box, mesh, lam } from '../../engine/kit';
import { makeDog, makeFigure, canFly, stride, arms, bend, arc, Figure } from '../../engine/actors';
import type { ActivityDef, World, Sfx } from '../../engine/world';
import { plotOf, spotOff, sit, Park, Act, PATH_W } from './park';
import { person, line, bird, LEAVES } from './folk';
import { blobGeometry } from './trees';

const TAU = Math.PI * 2;
const tmpV = new THREE.Vector3();
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();

/** Shortest signed angle from a to b. */
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
/** World point of a local offset (lx to the right of facing, lz forward) from a frame at (x, z) turned by rot. */
const loc = (x: number, z: number, rot: number, lx: number, lz: number, out: { x: number; z: number }) => {
  out.x = x + lx * Math.cos(rot) + lz * Math.sin(rot);
  out.z = z - lx * Math.sin(rot) + lz * Math.cos(rot);
  return out;
};

/** Tag a whole group (a bike, a wagon train, a horse and rider) so the director rolls it in and out as one. */
function vehicle(g: THREE.Group, sfx: Sfx = 'swish'): THREE.Group {
  const d = () => new THREE.Group();
  g.userData.leave = { fig: { group: g, legL: d(), legR: d(), armL: d(), armR: d(), torso: d(), handY: 1 } as Figure, sfx };
  return g;
}

/** A point just outside the view in the direction of (x, z) from its centre: where people go to leave. */
function edgeOf(w: World, x: number, z: number, out: { x: number; z: number }) {
  const c = w.cam;
  let dx = x - c.target.x;
  let dz = z - c.target.z;
  if (Math.abs(dx) < 0.1 && Math.abs(dz) < 0.1) dx = 1;
  const l = Math.hypot(dx, dz);
  dx /= l;
  dz /= l;
  const k = Math.min(Math.abs((c.hx + 6) / (dx || 1e-6)), Math.abs((c.hz + 6) / (dz || 1e-6)));
  out.x = c.target.x + dx * k;
  out.z = c.target.z + dz * k;
  return out;
}

/** Straight-line walker with no obstacle steering (on a jetty, in a line, round a table). */
class Strut {
  h = 0;
  y = 0;
  private phase = 0;
  constructor(readonly w: World, readonly f: Figure, public x: number, public z: number, private sfx: Sfx | null = 'leaf') {
    w.scene.add(f.group);
    this.place();
  }
  /** One step toward (tx, tz); true while still walking. */
  to(tx: number, tz: number, speed: number, dt: number): boolean {
    const dx = tx - this.x;
    const dz = tz - this.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.08) {
      stride(this.f, 0);
      return false;
    }
    this.h = Math.atan2(dx, dz);
    const s = Math.min(d, speed * dt);
    this.x += (dx / d) * s;
    this.z += (dz / d) * s;
    this.w.moved(s);
    const before = Math.floor(this.phase / Math.PI);
    this.phase += (s / 0.6) * Math.PI;
    stride(this.f, Math.sin(this.phase) * 0.7);
    if (this.sfx && Math.floor(this.phase / Math.PI) !== before) this.w.sound(this.sfx, this.x, this.z);
    this.place();
    return true;
  }
  place(): void {
    this.w.cam.place(this.f.group, this.x, this.z, this.y);
    this.f.group.rotation.y = this.h;
  }
}

// ---- The path: a leader that follows a lane, with trailing things -------------------

/**
 * A moving point on a lane of the path. Things ride at `back` units behind it
 * and `side` to its right. It keeps right, slows for someone just ahead and
 * counts the distance gone, like PathWalker but for a whole group at once.
 */
class Lane {
  u: number;
  v = 0;
  walked = 0;
  x = 0;
  z = 0;
  px = 0;
  pz = 0;
  pr = 0;
  private park: Park;
  constructor(readonly w: World, readonly k: number, u: number, public dir: number) {
    this.u = u;
    this.park = plotOf(w).park;
    this.at(0, 0.85);
    this.x = this.px;
    this.z = this.pz;
  }
  /** Where something `back` behind the leader and `side` to its right belongs: px, pz, pr (facing). */
  at(back: number, side: number): void {
    const uu = this.u - this.dir * back;
    const s = this.park.laneSlope(this.k, uu);
    const nl = Math.sqrt(1 + s * s);
    const hx = this.dir / nl;
    const hz = (s * this.dir) / nl;
    this.px = uu - hz * side;
    this.pz = this.park.laneZ(this.k, uu) + hx * side;
    this.pr = Math.atan2(hx, hz);
  }
  put(obj: THREE.Object3D, back: number, side: number, y = 0): void {
    this.at(back, side);
    this.w.cam.place(obj, this.px, this.pz, y);
    obj.rotation.y = this.pr;
  }
  /** Advance the leader at speed `want`, or slower if someone is just ahead. Returns true if it had to slow. */
  step(dt: number, want: number): boolean {
    const park = this.park;
    park.note(this);
    let v = want;
    let slowed = false;
    const hx = Math.sin(this.pr);
    const hz = Math.cos(this.pr);
    for (const p of park.people) {
      if (p === this) continue;
      const ax = (p.x - this.x) * hx + (p.z - this.z) * hz;
      const sd = (p.x - this.x) * -hz + (p.z - this.z) * hx;
      if (ax > 0.4 && ax < 2.6 + want && Math.abs(sd) < 1) {
        v *= 0.25;
        slowed = true;
      }
    }
    const s = park.laneSlope(this.k, this.u);
    this.u += (this.dir * v * dt) / Math.sqrt(1 + s * s);
    this.v = v;
    this.walked += v * dt;
    this.w.moved(v * dt);
    this.at(0, 0.85);
    this.x = this.px;
    this.z = this.pz;
    return slowed;
  }
}

/** Pick a point where a lane crosses this chunk. */
const onLane = (w: World, rng: RNG) => {
  const plot = plotOf(w);
  if (!plot.lanes.length) return null;
  const l = plot.lanes[rng.int(0, plot.lanes.length - 1)];
  return { x: l.x, z: plot.park.laneZ(l.k, l.x) };
};
const laneOf = (w: World, x: number) => plotOf(w).lanes.find((l) => Math.abs(l.x - x) < 0.01)!.k;

/** A little wheel: a ring with two spokes, so you can see it turn (rotation.x). */
function wheel(parent: THREE.Object3D, r: number, x: number, z: number, tube = 0.06, color = 0x222226): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, r, z);
  const ring = mesh(new THREE.TorusGeometry(r, tube, 4, r > 0.5 ? 12 : 8), color, 0, 0, 0, g);
  ring.rotation.y = Math.PI / 2;
  box(r * 0.12, r * 1.8, r * 0.12, 0x9a9aa0, 0, -r * 0.9, 0, g);
  box(r * 0.12, r * 0.12, r * 1.8, 0x9a9aa0, 0, -r * 0.06, -r * 0.9, g);
  parent.add(g);
  return g;
}

// ---- 1. Cycling group ----------------------------------------------------------------------

interface Bike {
  g: THREE.Group;
  wheels: THREE.Group[];
  crank: THREE.Group;
  riders: Figure[];
  r: number;
  bottle: THREE.Mesh;
  /** The same bottle in its cage on the frame, while nobody is drinking from it. */
  cage: THREE.Mesh;
}

/** A bike with wheels that turn and pedals that go round. `kind`: plain, tandem (two riders) or kid (smaller, training wheels). */
function makeBike(rng: RNG, riders: Figure[], kind: 'plain' | 'tandem' | 'kid'): Bike {
  const g = new THREE.Group();
  const frame = rng.pick([0x3a6a8a, 0xc2453f, 0x2a2a30, 0x3f7a4a, 0xd9a23a, 0x7a4a86]);
  const L = kind === 'tandem' ? 1.0 : 0.65;
  const r = kind === 'kid' ? 0.3 : 0.42;
  const inner = new THREE.Group();
  g.add(inner);
  const wheels = [wheel(inner, r, 0, L, 0.06), wheel(inner, r, 0, -L, 0.06)];
  box(0.08, 0.08, L * 2 - 0.1, frame, 0, r + 0.2, 0, inner);
  box(0.08, 0.5, 0.08, frame, 0, r - 0.05, L - 0.05, inner); // fork
  box(0.6, 0.06, 0.06, 0x2a2a2a, 0, r + 0.63, L - 0.05, inner); // bars
  const zs = kind === 'tandem' ? [-0.45, 0.35] : [-0.05];
  for (const z of zs) {
    box(0.08, 0.45, 0.08, frame, 0, r - 0.05, z - 0.12, inner);
    box(0.2, 0.06, 0.3, 0x2a2a2a, 0, r + 0.4, z - 0.08, inner);
  }
  const crank = new THREE.Group();
  crank.position.set(0, 0.4, zs[0] + 0.1);
  box(0.05, 0.36, 0.05, 0x9a9aa0, 0, -0.18, 0, crank);
  box(0.14, 0.05, 0.1, 0x222226, 0.12, 0.16, 0, crank);
  box(0.14, 0.05, 0.1, 0x222226, -0.12, -0.2, 0, crank);
  inner.add(crank);
  if (kind === 'kid') for (const s of [-1, 1]) wheel(inner, 0.14, s * 0.3, -L, 0.04).userData.train = true;
  riders.forEach((f, i) => {
    f.group.position.set(0, r - 0.07, zs[i]);
    f.torso.rotation.x = 0.3;
    arms(f, -1.1);
    inner.add(f.group);
  });
  const bcol = rng.pick([0x3a8ac0, 0xe0e0e8, 0xc2453f]);
  const bottle = box(0.08, 0.2, 0.08, bcol, 0, -0.82, 0.12, riders[0].armR);
  bottle.visible = false;
  const cage = box(0.08, 0.2, 0.08, bcol, 0.07, r + 0.28, zs[0] + 0.3, inner);
  if (kind === 'kid') inner.scale.setScalar(0.82);
  vehicle(g);
  return { g, wheels, crank, riders, r, bottle, cage };
}

/**
 * Two to four cyclists in a loose line along the path, each on a different
 * bike (sometimes a tandem, sometimes a kid with training wheels). They ride
 * to a bench, put a foot down and take a drink, then ride on.
 */
export const cycling: ActivityDef = {
  id: 'cycle-group',
  radius: 0.1,
  weight: 1.6,
  needs: ['path'],
  at: onLane,
  spawn(w, x, _z, rng) {
    const k = laneOf(w, x);
    const park = plotOf(w).park;
    let dir = rng.chance(0.5) ? 1 : -1;
    const n = rng.int(2, 4);
    // The stop: at a bench beside the lane when there is one, else somewhere ahead.
    let stopU = x + dir * rng.range(16, 26);
    const bn = w.places.bench;
    if (bn && Math.abs(park.laneZ(k, bn.x) - bn.z) < 8 && Math.abs(bn.x - x) > 8) {
      dir = bn.x > x ? 1 : -1;
      stopU = bn.x + dir * (n - 1) * 1.1;
    }
    const kinds: ('plain' | 'tandem' | 'kid')[] = Array.from({ length: n }, () => 'plain');
    if (n >= 3 && rng.chance(0.4)) kinds[rng.int(1, n - 1)] = 'kid';
    if (rng.chance(0.3)) kinds[0] = 'tandem';
    const bikes = kinds.map((kd) => {
      const riders = [person(rng, { kid: kd === 'kid', hatStyle: rng.pick(['cap', 'hair', 'beanie']) })];
      if (kd === 'tandem') riders.push(person(rng, { hatStyle: rng.pick(['cap', 'hair']) }));
      const b = makeBike(rng, riders, kd);
      w.scene.add(b.g);
      return b;
    });
    const lane = new Lane(w, k, x, dir);
    const base = kinds.includes('kid') ? 2.6 : 3.3;
    let state: 'ride' | 'stop' | 'go' = 'ride';
    let timer = 0;
    let gap = 3.4;
    let crank = 0;
    let out = 0;
    let belled = false;
    const drinkAt = bikes.map((_, i) => 1 + i * 1.5);
    const self: Act = {
      update(dt, t) {
        const rem = (stopU - lane.u) * dir;
        let want = base;
        if (state === 'ride') {
          want = base * clamp(rem / 6, 0.05, 1);
          if (self.ending) self.done = true; // roll on; the director takes them off
          if (rem < 0.4) {
            state = 'stop';
            timer = rng.range(7, 10);
          }
        } else if (state === 'stop') {
          want = 0;
          timer -= dt;
          if (self.ending) timer = Math.min(timer, 3);
          if (timer <= 0) state = 'go';
        } else {
          out += lane.v * dt;
          want = base * smoothstep(0, 1, Math.min(1, out / 3 + 0.05));
          if (!belled) {
            belled = true;
            w.sound('chime', lane.x, lane.z);
          }
          if (out > 38 || self.ending) self.done = true;
        }
        lane.step(dt, want);
        const stopped = state === 'stop' ? 1 : 0;
        gap = lerp(gap, stopped ? 2.5 : 3.4, Math.min(1, dt * 0.8));
        crank += (lane.v * dt) / 0.4;
        bikes.forEach((b, i) => {
          lane.put(b.g, i * gap, 0.85 + (i % 2) * 0.3 + Math.sin(t * 0.5 + i * 2.1) * 0.15, Math.sin(lane.walked * 1.4 + i) * 0.01);
          for (const wh of b.wheels) wh.rotation.x += (lane.v * dt) / b.r;
          b.crank.rotation.x = crank;
          const sd = lerp(1, 0, stopped);
          b.riders.forEach((f, j) => {
            const a = crank + j * 0.9;
            // Riding: knees go round with the pedals. Stopped: a foot down.
            f.legL.rotation.x = lerp(-0.55, -1.2 + Math.sin(a) * 0.5, sd);
            f.legR.rotation.x = lerp(-0.2, -1.2 - Math.sin(a) * 0.5, sd);
          });
          const f = b.riders[0];
          const drinking = state === 'stop' && timer < 9.5 && (drinkAt[i] -= dt) < 0 && drinkAt[i] > -2.4;
          b.bottle.visible = drinking;
          b.cage.visible = !drinking; // it comes out of its cage and goes back
          f.armR.rotation.x = drinking ? -2.5 : -1.1;
          f.torso.rotation.x = drinking ? -0.12 : lerp(0.05, 0.3, sd);
        });
      },
    };
    return self;
  },
};

// ---- 2. Kids on scooters and a skateboard --------------------------------------------------------

/**
 * Two or three kids kick along the path on scooters (one may be on a
 * skateboard), pause for a chat with a little hop, then roll on.
 */
export const scooters: ActivityDef = {
  id: 'scooters',
  radius: 0.1,
  weight: 1.2,
  needs: ['path'],
  at: onLane,
  spawn(w, x, _z, rng) {
    const k = laneOf(w, x);
    const dir = rng.chance(0.5) ? 1 : -1;
    const n = rng.int(2, 3);
    const board = rng.chance(0.45) ? rng.int(0, n - 1) : -1;
    const col = [0xc2453f, 0x3a8ac0, 0x3f9a5a, 0xd9a23a, 0x8a4a96];
    const kids = Array.from({ length: n }, (_, i) => {
      const f = person(rng, { kid: true, hatStyle: rng.pick(['cap', 'beanie', 'bobble']) });
      const g = new THREE.Group();
      const c = rng.pick(col);
      const wheels: THREE.Group[] = [];
      if (i === board) {
        box(0.36, 0.05, 1.0, c, 0, 0.14, 0, g);
        for (const z of [-0.32, 0.32]) for (const s of [-1, 1]) wheels.push(wheel(g, 0.09, s * 0.14, z, 0.03));
        f.group.rotation.y = Math.PI / 2; // side-on, like a skater
        f.group.position.set(0, 0.2, 0);
        bend(f, 0.12, 0.25);
        arms(f, -0.1, -0.1);
        f.armL.rotation.z = 0.5;
        f.armR.rotation.z = -0.5;
      } else {
        box(0.26, 0.06, 0.9, c, 0, 0.16, 0, g);
        box(0.06, 1.15, 0.06, 0x9a9aa2, 0, 0.16, 0.42, g).rotation.x = -0.12;
        box(0.5, 0.05, 0.05, 0x2a2a2a, 0, 1.28, 0.36, g);
        wheels.push(wheel(g, 0.12, 0, 0.42, 0.04), wheel(g, 0.12, 0, -0.42, 0.04));
        f.group.position.set(0, 0.22, -0.1);
        f.torso.rotation.x = 0.1;
        arms(f, -1.5);
      }
      g.add(f.group);
      vehicle(g);
      w.scene.add(g);
      return { g, f, wheels, skate: i === board, ph: rng.range(0, TAU), hop: -1 };
    });
    const lane = new Lane(w, k, x, dir);
    const stopU = x + dir * rng.range(14, 22);
    let state: 'ride' | 'chat' | 'go' = 'ride';
    let timer = 0;
    let out = 0;
    const self: Act = {
      update(dt, t) {
        let want = 2.3;
        if (state === 'ride') {
          const rem = (stopU - lane.u) * dir;
          want = 2.3 * clamp(rem / 4, 0.05, 1);
          if (self.ending) self.done = true;
          if (rem < 0.4) (state = 'chat'), (timer = rng.range(5, 8));
        } else if (state === 'chat') {
          want = 0;
          timer -= dt;
          if (self.ending) timer = Math.min(timer, 1.5);
          if (timer <= 0) state = 'go';
        } else {
          out += lane.v * dt;
          want = 2.3 * smoothstep(0, 1, Math.min(1, out / 2.5 + 0.05));
          if (out > 34 || self.ending) self.done = true;
        }
        lane.step(dt, want);
        kids.forEach((s, i) => {
          // A kid gets a hop in while the group chats.
          if (state === 'chat' && s.hop < 0 && rng.chance(dt * 0.25)) s.hop = 0;
          if (s.hop >= 0) {
            s.hop += dt / 0.6;
            if (s.hop >= 1) s.hop = -1;
          }
          const hy = s.hop >= 0 ? Math.sin(s.hop * Math.PI) * 0.35 : 0;
          lane.put(s.g, i * 2.4 + Math.sin(t * 0.4 + i) * 0.3, 0.75 + (i % 2) * 0.45, hy);
          for (const wh of s.wheels) wh.rotation.x += (lane.v * dt) / 0.12;
          if (!s.skate) {
            // Kick, kick, glide: the back foot pushes in turn.
            const u = ((t * 0.45 + s.ph) % 1) * (lane.v > 0.3 ? 1 : 0);
            const push = u < 0.3 ? Math.sin((u / 0.3) * Math.PI) : 0;
            s.f.legR.rotation.x = 0.1 + push * 0.9;
            s.f.legL.rotation.x = 0;
            s.f.torso.rotation.x = 0.1 + push * 0.12;
          } else s.f.torso.rotation.x = 0.12 + Math.sin(t * 1.3 + s.ph) * 0.03;
        });
      },
    };
    return self;
  },
};

// ---- The jetty: shared by rowing and fishing -----------------------------------------------------

/** Whoever is using this chunk's jetty: only one activity at a time. */
const jettyUse = new WeakMap<World, Act>();
const jettyFree = (w: World) => {
  const a = jettyUse.get(w);
  return !a || !!a.done || !!a.retired;
};
/** The jetty's frame: base point, d (out over the water) and p (across). */
function jetFrame(w: World) {
  const j = w.places.jetty;
  const rot = j.rx;
  return { x: j.x, z: j.z, dx: -Math.sin(rot), dz: -Math.cos(rot), px: Math.cos(rot), pz: -Math.sin(rot) };
}
/**
 * A spot on the bank, inland of the jetty, far enough from the pond's
 * obstacle that the director can walk people there (it never steers them in).
 */
function bankPoint(w: World): { x: number; z: number } | null {
  if (!w.places.jetty || !jettyFree(w)) return null;
  const J = jetFrame(w);
  const p = w.places.pond;
  for (let t = 1; t <= 12; t += 0.5) {
    const x = J.x - J.dx * t;
    const z = J.z - J.dz * t;
    if (Math.hypot((x - p.x) / (p.rx * 1.1 + 0.7), (z - p.z) / (p.rz * 1.1 + 0.7)) >= 1.7 && w.isFree(x, z, 0.4)) return { x, z };
  }
  return null;
}

// ---- 3. Rowing boat on the pond -------------------------------------------------------------------

function makeBoat(rng: RNG) {
  const g = new THREE.Group();
  const wood = rng.pick([0x8a5a3a, 0x3a6a8a, 0x7a3a2a, 0x3f6a4a]);
  const inside = 0xc8a878;
  box(1.0, 0.12, 2.3, wood, 0, 0.02, 0, g);
  box(0.8, 0.03, 2.0, inside, 0, 0.14, 0, g);
  for (const s of [-1, 1]) {
    box(0.1, 0.42, 2.3, wood, s * 0.5, 0.05, 0, g);
    box(0.1, 0.42, 1.0, wood, s * 0.27, 0.05, 1.5, g).rotation.y = -s * 0.5;
  }
  box(1.0, 0.42, 0.1, wood, 0, 0.05, -1.2, g);
  box(0.9, 0.06, 0.3, 0x6a4a32, 0, 0.36, 0.1, g);
  box(0.9, 0.06, 0.3, 0x6a4a32, 0, 0.36, -0.85, g);
  const oars = [-1, 1].map((s) => {
    const o = new THREE.Group();
    o.position.set(s * 0.55, 0.5, 0.1);
    box(1.9, 0.05, 0.06, 0x9a7a52, s * 0.8, 0, 0, o);
    box(0.34, 0.04, 0.2, 0xd8c8a0, s * 1.75, 0, 0, o);
    g.add(o);
    return o;
  });
  return { g, oars };
}

/**
 * A couple walk out along the jetty and step into a rowing boat. The boat
 * pushes off and they row slowly round the pond (the oars dip and ripples
 * spread), drift for a while with the oars shipped, then row back to the
 * jetty and step out.
 */
export const rowing: ActivityDef = {
  id: 'rowing',
  radius: 0.1,
  weight: 1.3,
  needs: ['pond', 'jetty'],
  life: [110, 230],
  at: (w) => bankPoint(w),
  spawn(w, x, z, rng) {
    const J = jetFrame(w);
    const pond = w.places.pond;
    const side = rng.chance(0.5) ? 1 : -1;
    const Mx = J.x + J.dx * 1.9 + J.px * side * 1.3;
    const Mz = J.z + J.dz * 1.9 + J.pz * side * 1.3;
    const h0 = Math.atan2(J.dx, J.dz);
    const boat = makeBoat(rng);
    w.scene.add(boat.g);
    w.cam.place(boat.g, Mx, Mz);
    boat.g.rotation.y = h0;
    const rower = new Strut(w, person(rng), x + J.px * 0.6, z + J.pz * 0.6);
    const mate = new Strut(w, person(rng, { kid: rng.chance(0.25) }), x - J.px * 0.6, z - J.pz * 0.6);
    const boardA = { x: J.x + J.dx * 1.8, z: J.z + J.dz * 1.8 };
    const boardB = { x: J.x + J.dx * 1.1, z: J.z + J.dz * 1.1 };
    const inside = (k: number) => {
      for (let i = 0; i < 12; i++) {
        const a = rng.range(0, TAU);
        const r = Math.sqrt(rng.next()) * k;
        const px = pond.x + Math.cos(a) * pond.rx * r;
        const pz = pond.z + Math.sin(a) * pond.rz * r;
        if (w.within('pond', px, pz, 0.8)) return { x: px, z: pz };
      }
      return { x: pond.x, z: pond.z };
    };
    const wps = [{ x: Mx + J.dx * 5, z: Mz + J.dz * 5 }, inside(0.5), inside(0.5)];
    const apr = { x: Mx + J.dx * 4, z: Mz + J.dz * 4 };
    let bx = Mx;
    let bz = Mz;
    let bh = h0;
    let phase = 0;
    let state: 'walk' | 'in' | 'row' | 'drift' | 'back' | 'out' = 'walk';
    let stage = 0;
    let wp = 0;
    let timer = 0;
    let u = 0;
    let ship = 1; // 1 = oars shipped (resting), 0 = rowing
    let wake = 0;
    let strokes = 0;
    const P = { x: 0, z: 0 };
    const seatA = { x: 0, z: 0 };
    const seatB = { x: 0, z: 0 };
    const seatAt = (lz: number, out: { x: number; z: number }) => loc(bx, bz, bh, 0, lz, out);
    const self: Act = {
      update(dt, t) {
        // ---- the people ----
        if (state === 'walk') {
          if (self.ending) return void (self.done = true);
          const goA = stage === 0 ? { x: J.x, z: J.z } : boardA;
          const goB = stage === 0 ? { x: J.x, z: J.z } : boardB;
          const a = rower.to(goA.x, goA.z, 1.3, dt);
          const b2 = mate.to(goB.x, goB.z, 1.3, dt);
          if (stage === 1) (rower.y = 0.28), (mate.y = 0.28);
          if (!a && !b2) {
            if (stage === 0) stage = 1;
            else {
              state = 'in';
              u = 0;
              rower.h = mate.h = h0 + side * 1.5;
            }
          }
          return;
        }
        if (state === 'in') {
          u = Math.min(1, u + dt / 1.6);
          seatAt(0.1, seatA);
          seatAt(-0.85, seatB);
          const ua = smoothstep(0, 0.6, u);
          const ub = smoothstep(0.35, 1, u);
          rower.x = lerp(boardA.x, seatA.x, ua);
          rower.z = lerp(boardA.z, seatA.z, ua);
          mate.x = lerp(boardB.x, seatB.x, ub);
          mate.z = lerp(boardB.z, seatB.z, ub);
          rower.y = lerp(0.28, 0.1, ua) + Math.sin(ua * Math.PI) * 0.3;
          mate.y = lerp(0.28, 0.1, ub) + Math.sin(ub * Math.PI) * 0.3;
          rower.place();
          mate.place();
          if (u >= 1) {
            state = 'row';
            w.sound('wood', bx, bz);
            sit(rower.f, 0.5);
            sit(mate.f, 0.5);
          }
          return;
        }
        if (state === 'out') {
          u = Math.min(1, u + dt / 1.6);
          const ua = smoothstep(0.3, 1, u);
          const ub = smoothstep(0, 0.7, u);
          rower.x = lerp(seatA.x, boardA.x, ua);
          rower.z = lerp(seatA.z, boardA.z, ua);
          mate.x = lerp(seatB.x, boardB.x, ub);
          mate.z = lerp(seatB.z, boardB.z, ub);
          rower.y = lerp(0.1, 0.28, ua) + Math.sin(ua * Math.PI) * 0.3;
          mate.y = lerp(0.1, 0.28, ub) + Math.sin(ub * Math.PI) * 0.3;
          rower.f.legL.rotation.x = rower.f.legR.rotation.x = mate.f.legL.rotation.x = mate.f.legR.rotation.x = 0;
          rower.h = lerp(rower.h, h0, Math.min(1, dt * 3));
          rower.place();
          mate.place();
          if (u >= 1) {
            self.done = true;
            mate.h = h0 + side;
            rower.h = h0 - side;
            rower.place();
            mate.place();
          }
          return;
        }

        // ---- the boat ----
        let tx = bx;
        let tz = bz;
        let want = 0;
        if (state === 'row') {
          const q = wps[wp];
          tx = q.x;
          tz = q.z;
          if (Math.hypot(tx - bx, tz - bz) < 1.2 && ++wp >= wps.length) {
            state = 'drift';
            timer = rng.range(7, 11);
          }
          want = 1;
        } else if (state === 'drift') {
          timer -= dt;
          want = 0.12;
          tx = bx + Math.cos(t * 0.13) * 3;
          tz = bz + Math.sin(t * 0.17) * 3;
          if (timer <= 0) state = 'back';
        } else {
          const toApr = Math.hypot(apr.x - bx, apr.z - bz);
          const q = stage === 2 || toApr < 1.0 ? { x: Mx, z: Mz } : apr;
          if (q === apr) stage = 1;
          else stage = 2;
          tx = q.x;
          tz = q.z;
          want = 1;
          const dm = Math.hypot(Mx - bx, Mz - bz);
          if (dm < 0.3) {
            state = 'out';
            u = 0;
            w.sound('wood', bx, bz);
            return;
          }
        }
        if (self.ending && (state === 'row' || state === 'drift')) {
          state = 'back';
          stage = 1;
        }
        const hurry = self.ending ? 1.5 : 1;
        // Stroke: the oars come out, sweep forward and dig in; the boat surges on the drive.
        ship = lerp(ship, want > 0.5 ? 0 : 1, Math.min(1, dt * 1.5));
        const stroking = want > 0.5;
        if (stroking) phase += (dt * TAU * hurry) / 3.4;
        const drive = stroking ? Math.max(0, Math.sin(phase)) : 0;
        let v = want * (0.3 + 0.55 * drive) * hurry;
        if (state === 'back') v = Math.min(v, 0.3 + Math.hypot(Mx - bx, Mz - bz) * 0.5);
        const hd = Math.atan2(tx - bx, tz - bz);
        if (Math.hypot(tx - bx, tz - bz) > 0.2) bh += clamp(angDiff(bh, hd), -0.5 * dt, 0.5 * dt);
        if (state === 'back' && Math.hypot(Mx - bx, Mz - bz) < 2.2) bh += clamp(angDiff(bh, h0 + Math.PI), -0.8 * dt, 0.8 * dt);
        bx += Math.sin(bh) * v * dt;
        bz += Math.cos(bh) * v * dt;
        w.moved(v * dt);
        w.cam.place(boat.g, bx, bz, Math.sin(t * 1.3) * 0.03);
        boat.g.rotation.y = bh;
        boat.g.rotation.z = Math.sin(t * 0.9) * 0.015;

        // Oars: sweep and dip with the stroke.
        const sweep = stroking ? (Math.sin(phase) > 0 ? lerp(-0.5, 0.55, (phase % TAU) / Math.PI) : lerp(0.55, -0.5, ((phase % TAU) - Math.PI) / Math.PI)) : 0.1;
        const dip = stroking ? (Math.sin(phase) > 0 ? -0.3 : 0.18) : 0.4;
        boat.oars[0].rotation.y = -sweep;
        boat.oars[1].rotation.y = sweep;
        boat.oars[0].rotation.z = lerp(-dip, -0.4, ship);
        boat.oars[1].rotation.z = lerp(dip, 0.4, ship);
        // Ripples where the blades touch down and lift out; a faint wake.
        const n = Math.floor(phase / Math.PI);
        if (stroking && n !== strokes) {
          strokes = n;
          for (const s of [-1, 1]) {
            loc(bx, bz, bh, s * 1.55 * Math.cos(sweep), 0.1 - 1.55 * Math.sin(sweep), P);
            w.stamp(P.x, P.z, 0.75, 1);
          }
          if (n % 4 === 0) w.sound('wood', bx, bz);
        }
        if ((wake -= dt) <= 0 && v > 0.15) {
          wake = 0.5;
          loc(bx, bz, bh, 0, -1.4, P);
          w.stamp(P.x, P.z, 0.5, 1);
        }

        // Seated people, riding with the boat.
        seatAt(0.1, seatA);
        seatAt(-0.85, seatB);
        const bob = 0.1 + Math.sin(t * 1.3) * 0.03;
        w.cam.place(rower.f.group, seatA.x, seatA.z, sit(rower.f, 0.5) + bob);
        rower.f.group.rotation.y = bh + Math.PI;
        const pull = stroking ? Math.cos(phase) : 0;
        arms(rower.f, -1.0 - pull * 0.5, -1.0 - pull * 0.5);
        rower.f.torso.rotation.x = 0.1 + pull * 0.25;
        w.cam.place(mate.f.group, seatB.x, seatB.z, sit(mate.f, 0.5) + bob);
        mate.f.group.rotation.y = bh + Math.sin(t * 0.2) * 0.3;
        mate.f.torso.rotation.x = Math.max(0, Math.sin(t * 0.25)) * 0.2;
        mate.f.armR.rotation.x = -0.3 - Math.max(0, Math.sin(t * 0.3 + 1)) * 0.5;
        mate.f.armR.rotation.z = -0.4; // a hand trailing over the side
      },
    };
    jettyUse.set(w, self);
    return self;
  },
};

// ---- 4. Fishing from the jetty ----------------------------------------------------------------------

/**
 * Someone fishes from the end of the jetty: casts, waits with the bobber on the
 * water, and now and then a bite: reels in a little fish, holds it up, lets it
 * go. A kid sits beside them and watches.
 */
export const fishing: ActivityDef = {
  id: 'fishing',
  radius: 0.1,
  weight: 1.4,
  needs: ['pond', 'jetty'],
  life: [90, 200],
  at: (w) => bankPoint(w),
  spawn(w, x, z, rng) {
    const J = jetFrame(w);
    const h0 = Math.atan2(J.dx, J.dz);
    const T = { x: J.x + J.dx * 2.15, z: J.z + J.dz * 2.15 };
    const f = new Strut(w, person(rng, { scale: rng.chance(0.25) ? 0.74 : 1 }), x + J.px * 0.5, z + J.pz * 0.5);
    const kid = rng.chance(0.55) ? new Strut(w, person(rng, { kid: true }), x - J.px * 0.5, z - J.pz * 0.5) : null;
    const kidSpot = { x: J.x + J.dx * 1.3 + J.px * 0.5, z: J.z + J.dz * 1.3 + J.pz * 0.5 };
    // The rod is carried in the angler's hands; the line and bobber are drawn only while cast.
    const rod = new THREE.Group();
    rod.position.set(0.3, 0.65, 0.6);
    box(0.05, 0.05, 2.2, 0x5a4a32, 0, 0, 1.1, rod);
    const tip = new THREE.Object3D();
    tip.position.set(0, 0, 2.2);
    rod.add(tip);
    f.f.torso.add(rod);
    const ln = line(w, 0xd8d8d0);
    ln.line.visible = false;
    const bob = new THREE.Group();
    box(0.13, 0.12, 0.13, 0xd8352a, 0, 0, 0, bob);
    box(0.13, 0.06, 0.13, 0xf2f2f2, 0, 0.12, 0, bob);
    bob.visible = false;
    w.scene.add(bob);
    const fish = new THREE.Group();
    const fc = rng.pick([0xa8b8c0, 0xd98a3a, 0x8a9a6a]);
    box(0.12, 0.12, 0.34, fc, 0, 0, 0, fish);
    box(0.04, 0.16, 0.1, fc, 0, 0, -0.22, fish);
    fish.visible = false;
    w.scene.add(fish);
    const pail = box(0.3, 0.3, 0.3, 0x6a7a8a, 0, 0.3, 0, w.scene);
    w.cam.place(pail, T.x + J.px * 0.55 - J.dx * 0.5, T.z + J.pz * 0.55 - J.dz * 0.5, 0.3);
    type S = 'walk' | 'ready' | 'wind' | 'cast' | 'wait' | 'bite' | 'strike' | 'reel' | 'lift' | 'show' | 'toss' | 'rest' | 'pack';
    let state: S = 'walk';
    let stage = 0;
    let timer = 0;
    let u = 0;
    let casts = rng.int(2, 3);
    let hasFish = false;
    const target = { x: 0, z: 0 };
    const hand = { x: 0, z: 0 };
    let calls = 0;
    const aimTarget = () => {
      for (let i = 0; i < 8; i++) {
        const dd = rng.range(3.0, 5.2);
        const lat = rng.range(-1.8, 1.8);
        target.x = T.x + J.dx * dd + J.px * lat;
        target.z = T.z + J.dz * dd + J.pz * lat;
        if (w.within('pond', target.x, target.z, 0.85)) return;
      }
      target.x = T.x + J.dx * 3;
      target.z = T.z + J.dz * 3;
    };
    const showLine = () => {
      tip.getWorldPosition(tmpV);
      ln.set(tmpV.x, tmpV.y, tmpV.z, bob.position.x, bob.position.y + 0.1, bob.position.z);
    };
    const kidReact = (excited: boolean, dt: number) => {
      if (!kid) return;
      kid.f.armR.rotation.x = excited ? -2.7 : lerp(kid.f.armR.rotation.x, -0.2, Math.min(1, dt * 3));
    };
    const self: Act = {
      update(dt, t) {
        calls++;
        if (state === 'walk') {
          if (self.ending) return void (self.done = true);
          const a = f.to(stage === 0 ? J.x : T.x, stage === 0 ? J.z : T.z, 1.3, dt);
          const b = kid ? kid.to(stage === 0 ? J.x : kidSpot.x, stage === 0 ? J.z : kidSpot.z, 1.3, dt) : false;
          if (stage === 1) (f.y = 0.28), kid && (kid.y = 0.28);
          if (!a && !b) {
            if (stage === 0) stage = 1;
            else {
              state = 'ready';
              timer = rng.range(1.5, 3);
              f.h = h0;
              f.place();
              if (kid) {
                kid.h = h0;
                sit(kid.f, 0.5);
                kid.f.group.position.y = sit(kid.f, 0.5) + 0.28;
              }
            }
          }
          return;
        }
        f.place();
        kidReact(state === 'show' || state === 'strike', dt);
        const fr = f.f;
        // Standing at the end, rod held out over the water.
        if (state === 'ready') {
          rod.rotation.x = lerp(rod.rotation.x, -0.75, Math.min(1, dt * 4));
          arms(fr, -1.2, -1.1);
          if ((timer -= dt) <= 0) (state = casts > 0 && !self.ending ? 'wind' : 'pack'), (u = 0), (timer = 0);
        } else if (state === 'wind') {
          u = Math.min(1, u + dt / 0.8);
          rod.rotation.x = lerp(-0.75, -1.9, smoothstep(0, 1, u));
          arms(fr, -1.2, lerp(-1.1, -2.2, u));
          fr.torso.rotation.x = -0.12 * u;
          if (u >= 1) (state = 'cast'), (u = 0), aimTarget();
        } else if (state === 'cast') {
          u = Math.min(1, u + dt / 0.4);
          rod.rotation.x = lerp(-1.9, -0.45, smoothstep(0, 1, u));
          arms(fr, -1.2, lerp(-2.2, -1.0, u));
          fr.torso.rotation.x = lerp(-0.12, 0.1, u);
          if (!bob.visible && u > 0.4) {
            // The line flies out: the bobber arcs to the water.
            bob.visible = ln.line.visible = true;
            tip.getWorldPosition(tmpA);
            w.sound('swish', f.x, f.z);
            timer = 0;
          }
          if (bob.visible) {
            timer += dt / 0.9;
            tmpB.set(target.x, 0.05, target.z);
            arc(tmpA, tmpB, 2.2, Math.min(1, timer), bob.position);
            showLine();
            if (timer >= 1) {
              w.sound('puff', target.x, target.z);
              w.stamp(target.x, target.z, 0.85, 2);
              state = 'wait';
              timer = rng.range(8, 16);
              hasFish = rng.chance(0.55);
              u = 0;
              casts--;
            }
          }
        } else if (state === 'wait') {
          rod.rotation.x = lerp(rod.rotation.x, -0.9, Math.min(1, dt * 2));
          arms(fr, -1.2, -1.1);
          bob.position.set(target.x, 0.05 + Math.sin(t * 1.7) * 0.02, target.z);
          showLine();
          if (Math.sin(t * 0.8) > 0.97) w.stamp(target.x, target.z, 0.4, 1);
          if ((timer -= dt) <= 0 || self.ending) (state = hasFish ? 'bite' : 'reel'), (timer = 1.4), (u = 0);
        } else if (state === 'bite') {
          // Little dips: something is down there.
          timer -= dt;
          bob.position.set(target.x, 0.05 - Math.max(0, Math.sin(t * 9)) * 0.14, target.z);
          rod.rotation.z = Math.sin(t * 14) * 0.03;
          showLine();
          if (timer <= 0) (state = 'strike'), (timer = 0.5), w.stamp(target.x, target.z, 0.9, 2);
        } else if (state === 'strike') {
          timer -= dt;
          rod.rotation.z = 0;
          rod.rotation.x = lerp(rod.rotation.x, -1.35, Math.min(1, dt * 8));
          arms(fr, -1.5, -1.5);
          bob.position.y = 0.05;
          showLine();
          if (timer <= 0) (state = 'reel'), (u = 0);
        } else if (state === 'reel') {
          // Wind it in: the bobber (and the fish) comes across the water.
          u = Math.min(1, u + dt / (hasFish ? 2.4 : 1.6));
          const rx = lerp(target.x, T.x + J.dx * 1.2, u);
          const rz = lerp(target.z, T.z + J.dz * 1.2, u);
          bob.position.set(rx, 0.05, rz);
          rod.rotation.x = lerp(rod.rotation.x, hasFish ? -1.2 : -0.9, Math.min(1, dt * 3));
          fr.armL.rotation.x = -1.1 + Math.sin(t * 12) * 0.3;
          showLine();
          if (hasFish) {
            fish.visible = true;
            w.cam.place(fish, rx, rz, 0.15 + Math.abs(Math.sin(t * 8)) * 0.05);
            fish.rotation.y = Math.atan2(T.x - rx, T.z - rz) + Math.sin(t * 10) * 0.4;
            if (Math.floor(u * 6) !== Math.floor((u - dt / 2.4) * 6)) w.stamp(rx, rz, 0.7, 1);
          }
          if (u >= 1) {
            bob.visible = ln.line.visible = false;
            if (hasFish) {
              state = 'lift';
              u = 0;
              tmpA.set(rx, 0.15, rz);
            } else (state = 'rest'), (timer = 1.5);
          }
        } else if (state === 'lift') {
          // The fish swings up into the angler's hand.
          u = Math.min(1, u + dt / 0.6);
          tmpB.set(f.x + J.dx * 0.5, 1.2, f.z + J.dz * 0.5);
          arc(tmpA, tmpB, 0.8, u, tmpC);
          fish.position.copy(tmpC);
          if (u >= 1) (state = 'show'), (timer = 2.6);
        } else if (state === 'show') {
          timer -= dt;
          rod.rotation.x = lerp(rod.rotation.x, -0.5, Math.min(1, dt * 3));
          fr.armL.rotation.x = -2.0;
          w.cam.place(fish, f.x + J.dx * 0.5, f.z + J.dz * 0.5, 1.2 + Math.sin(t * 6) * 0.03);
          fish.rotation.z = Math.sin(t * 7) * 0.5;
          if (timer <= 0) {
            state = 'toss';
            u = 0;
            tmpA.copy(fish.position);
            fish.rotation.z = 0;
            // Back where it came from.
            tmpB.set(target.x, 0.05, target.z);
          }
        } else if (state === 'toss') {
          u = Math.min(1, u + dt / 0.9);
          arc(tmpA, tmpB, 1.4, u, tmpC);
          fish.position.copy(tmpC);
          fr.armL.rotation.x = -1.4;
          if (u >= 1) {
            fish.visible = false;
            w.sound('puff', target.x, target.z);
            w.stamp(target.x, target.z, 0.9, 3);
            state = 'rest';
            timer = 2;
          }
        } else if (state === 'rest') {
          rod.rotation.x = lerp(rod.rotation.x, -0.75, Math.min(1, dt * 3));
          arms(fr, -1.2, -1.1);
          if ((timer -= dt) <= 0) state = 'ready', (timer = rng.range(1, 2.5));
        } else if (state === 'pack') {
          // Rod down, a stretch, and home.
          rod.rotation.x = lerp(rod.rotation.x, -0.2, Math.min(1, dt * 2));
          arms(fr, -0.5, -0.5);
          timer += dt;
          if (timer > 2) {
            self.done = true;
            bob.visible = fish.visible = ln.line.visible = false;
          }
        }
      },
    };
    jettyUse.set(w, self);
    return self;
  },
};

// ---- Horses and wagons ---------------------------------------------------------------------------------

function makeHorse(rng: RNG) {
  const g = new THREE.Group();
  const coat = rng.pick([0x8a5a3a, 0x5a3a2a, 0xb08a5a, 0x2e2a2e, 0xc8c0b0]);
  const mane = coat === 0x2e2a2e ? 0x1a1a1e : rng.pick([0x2a1e1a, 0x3a2a1e, coat]);
  box(0.64, 0.7, 1.5, coat, 0, 0.95, 0, g);
  box(0.52, 0.66, 0.5, coat, 0, 0.98, 0.78, g);
  const head = new THREE.Group();
  head.position.set(0, 1.5, 0.95);
  const neck = box(0.26, 0.72, 0.28, coat, 0, 0, 0, head);
  neck.rotation.x = 0;
  box(0.24, 0.26, 0.5, coat, 0, 0.55, 0.14, head);
  box(0.2, 0.2, 0.2, 0x3a2a26, 0, 0.5, 0.42, head);
  box(0.06, 0.14, 0.06, coat, -0.09, 0.8, 0, head);
  box(0.06, 0.14, 0.06, coat, 0.09, 0.8, 0, head);
  box(0.08, 0.7, 0.1, mane, 0, 0.05, -0.15, head);
  head.rotation.x = 0.5;
  g.add(head);
  const legs = [[-0.2, 0.55], [0.2, 0.55], [-0.2, -0.55], [0.2, -0.55]].map(([x, z]) => {
    const p = new THREE.Group();
    p.position.set(x, 0.9, z);
    box(0.14, 0.9, 0.14, coat, 0, -0.9, 0, p);
    box(0.16, 0.12, 0.16, 0x2a2a2a, 0, -0.9, 0, p);
    g.add(p);
    return p;
  });
  const tail = new THREE.Group();
  tail.position.set(0, 1.3, -0.78);
  box(0.1, 0.7, 0.12, mane, 0, -0.7, 0, tail);
  tail.rotation.x = 0.25;
  g.add(tail);
  return { g, legs, head, tail };
}

/** Legs swing in diagonal pairs; `ph` is the stride phase. Returns true on a hoof-fall. */
function walkHorse(h: ReturnType<typeof makeHorse>, ph: number, amp: number, still: boolean): void {
  const a = still ? 0 : Math.sin(ph) * amp;
  h.legs[0].rotation.x = a;
  h.legs[3].rotation.x = a;
  h.legs[1].rotation.x = -a;
  h.legs[2].rotation.x = -a;
  h.tail.rotation.x = 0.25 + Math.sin(ph * 0.5) * 0.08;
}

/** Wagon with hay, pulled from a hitch at its local origin. Kids sit along the sides, legs over the edge. */
function makeWagon(rng: RNG, nKids: number) {
  const g = new THREE.Group();
  const wood = rng.pick([0x7a5a3a, 0x8a6a44, 0x6a4a32]);
  box(1.7, 0.12, 2.7, wood, 0, 0.5, -1.55, g);
  box(0.1, 0.1, 1.4, 0x5a3a2a, 0, 0.45, -0.1, g);
  for (const s of [-1, 1]) box(0.08, 0.4, 2.7, wood, s * 0.85, 0.62, -1.55, g);
  box(1.7, 0.4, 0.08, wood, 0, 0.62, -0.2, g);
  box(1.7, 0.4, 0.08, wood, 0, 0.62, -2.9, g);
  const wheels = [-0.95, 0.95].flatMap((x) => [-0.9, -2.3].map((z) => wheel(g, 0.42, x, z, 0.07, 0x4a3a2a)));
  box(1.55, 0.32, 2.5, 0xd8b860, 0, 0.62, -1.55, g);
  for (let i = 0; i < 9; i++) box(0.3, 0.12, 0.16, 0xc8a850, rng.range(-0.7, 0.7), 0.9, rng.range(-2.6, -0.4), g).rotation.y = rng.range(0, 3);
  const kids = Array.from({ length: nKids }, (_, i) => {
    const f = person(rng, { kid: true });
    const sd = i % 2 ? 1 : -1;
    const by = sit(f, 1.0);
    f.group.position.set(sd * 0.5, by, -0.8 - Math.floor(i / 2) * 0.62 - (i % 2) * 0.2);
    f.group.rotation.y = sd * (Math.PI / 2);
    f.legL.rotation.x = f.legR.rotation.x = -Math.PI / 2;
    g.add(f.group);
    return { f, by, wave: rng.range(6, 18) };
  });
  return { g, wheels, kids };
}

// ---- 5. Hayride --------------------------------------------------------------------------------------------

/**
 * A little tractor (or a horse) pulls a hay wagon of kids along the path at a
 * walking pace. The wagon follows round the bends on its own hitch, the wheels
 * turn, the kids sway and wave, and a bell chimes now and then.
 */
export const hayride: ActivityDef = {
  id: 'hayride',
  radius: 0.1,
  weight: 0.9,
  needs: ['path'],
  at: onLane,
  spawn(w, x, _z, rng) {
    const k = laneOf(w, x);
    const dir = rng.chance(0.5) ? 1 : -1;
    const train = new THREE.Group();
    const wagon = makeWagon(rng, rng.int(3, 5));
    const horse = rng.chance(0.5) ? makeHorse(rng) : null;
    const driver = person(rng, { hatStyle: 'cap' });
    let rear: THREE.Group[] = [];
    let hitchZ = -1.0;
    if (horse) {
      train.add(horse.g);
      hitchZ = -1.0;
      // The driver sits on the wagon's front corner.
      driver.group.position.set(0.5, sit(driver, 1.0) + 0.0, -0.4);
      wagon.g.add(driver.group);
      driver.legL.rotation.x = driver.legR.rotation.x = -Math.PI / 2;
      arms(driver, -0.9);
    } else {
      // Tractor: red body, big back wheels, small front ones, a chimney.
      const tc = rng.pick([0xc2453f, 0x3f7a4a, 0x2f5a8a, 0xd9a23a]);
      const tg = new THREE.Group();
      box(0.8, 0.5, 1.5, tc, 0, 0.5, 0.05, tg);
      box(0.6, 0.45, 0.8, tc, 0, 0.55, 0.75, tg);
      box(0.08, 0.5, 0.08, 0x2a2a2a, 0.2, 0.9, 0.9, tg);
      box(0.5, 0.08, 0.5, 0x3a3a3a, 0, 1.0, -0.4, tg); // seat
      box(0.4, 0.04, 0.04, 0x2a2a2a, 0, 1.25, -0.05, tg); // wheel
      rear = [wheel(tg, 0.62, -0.62, -0.35, 0.17, 0x2a2a2e), wheel(tg, 0.62, 0.62, -0.35, 0.17, 0x2a2a2e), wheel(tg, 0.34, -0.5, 0.85, 0.1, 0x2a2a2e), wheel(tg, 0.34, 0.5, 0.85, 0.1, 0x2a2a2e)];
      driver.group.position.set(0, sit(driver, 1.08) - 0.05, -0.4);
      driver.legL.rotation.x = driver.legR.rotation.x = -1.2;
      arms(driver, -1.1);
      tg.add(driver.group);
      train.add(tg);
      hitchZ = -0.9;
    }
    wagon.g.position.set(0, 0, hitchZ);
    train.add(wagon.g);
    vehicle(train, horse ? 'leaf' : 'swish');
    w.scene.add(train);
    const lane = new Lane(w, k, x, dir);
    const speed = horse ? 1.3 : 1.7;
    const range = rng.range(55, 80);
    let chime = rng.range(5, 12);
    let ph = 0;
    const self: Act = {
      update(dt, t) {
        if (lane.walked > range || self.ending) self.done = true;
        const slowed = lane.step(dt, speed * smoothstep(0, 3, lane.walked + 0.5));
        void slowed;
        lane.put(train, 0, 0.45);
        const prA = lane.pr;
        lane.at(2.8, 0.45);
        wagon.g.rotation.y = clamp(angDiff(prA, lane.pr), -0.5, 0.5);
        ph += (lane.v * dt) / 0.9 * Math.PI;
        if (horse) {
          walkHorse(horse, ph, 0.45, lane.v < 0.05);
          horse.head.rotation.x = 0.5 + Math.sin(ph * 2) * 0.05;
          if (Math.floor(ph / Math.PI) !== Math.floor((ph - (lane.v * dt) / 0.9 * Math.PI) / Math.PI)) w.sound('stone', lane.px, lane.pz);
        } else for (const wh of rear) wh.rotation.x += (lane.v * dt) / (wh.position.y || 0.4);
        for (const wh of wagon.wheels) wh.rotation.x += (lane.v * dt) / 0.42;
        driver.torso.rotation.x = 0.05;
        wagon.kids.forEach((kd, i) => {
          kd.f.group.position.y = kd.by + Math.sin(lane.walked * 3 + i * 1.7) * 0.025;
          kd.f.torso.rotation.z = Math.sin(t * 0.8 + i) * 0.06;
          kd.f.legL.rotation.x = -Math.PI / 2 + Math.sin(t * 1.3 + i) * 0.15;
          kd.f.legR.rotation.x = -Math.PI / 2 - Math.sin(t * 1.3 + i) * 0.15;
          // A wave now and then.
          if ((kd.wave -= dt) < 0) {
            kd.f.armR.rotation.x = -2.6 + Math.sin(t * 7) * 0.3;
            if (kd.wave < -2.5) kd.wave = rng.range(8, 20);
          } else kd.f.armR.rotation.x = -0.4;
          kd.f.armL.rotation.x = -0.3;
        });
        if ((chime -= dt) <= 0) {
          chime = rng.range(12, 24);
          w.sound('chime', lane.px, lane.pz);
        }
      },
    };
    return self;
  },
};

// ---- 14. Horse rider ----------------------------------------------------------------------------------------

/**
 * A rider on a horse walks the path, sometimes with a second horse behind.
 * Halfway the horse stops to crop the grass at the edge for a while, the rider
 * patting its neck, then they walk on.
 */
export const horseRider: ActivityDef = {
  id: 'horse-rider',
  radius: 0.1,
  weight: 1.0,
  needs: ['path'],
  at: onLane,
  spawn(w, x, _z, rng) {
    const k = laneOf(w, x);
    const dir = rng.chance(0.5) ? 1 : -1;
    const n = rng.chance(0.35) ? 2 : 1;
    const rigs = Array.from({ length: n }, () => {
      const horse = makeHorse(rng);
      const rider = person(rng, { hatStyle: rng.pick(['cap', 'beanie', 'hair']) });
      rider.group.position.set(0, 0.5, -0.05);
      rider.legL.rotation.x = rider.legR.rotation.x = -0.3;
      rider.legL.rotation.z = -0.4;
      rider.legR.rotation.z = 0.4;
      arms(rider, -0.8);
      horse.g.add(rider.group);
      vehicle(horse.g, 'leaf');
      w.scene.add(horse.g);
      return { horse, rider, ph: rng.range(0, 1) };
    });
    const lane = new Lane(w, k, x, dir);
    const stopU = x + dir * rng.range(14, 24);
    const range = rng.range(60, 85);
    let state: 'walk' | 'graze' | 'go' = 'walk';
    let timer = 0;
    let head = 0;
    let ph = 0;
    const self: Act = {
      update(dt, t) {
        let want = 1.9;
        if (state === 'walk') {
          const rem = (stopU - lane.u) * dir;
          want = 1.9 * clamp(rem / 3, 0, 1);
          if (self.ending) self.done = true;
          if (rem < 0.2) (state = 'graze'), (timer = rng.range(7, 11));
        } else if (state === 'graze') {
          want = 0;
          timer -= dt;
          if (self.ending) timer = Math.min(timer, 2);
          if (timer <= 0) state = 'go';
        } else {
          want = 1.9 * smoothstep(0, 2, lane.walked - (range - 40) + 2);
          want = Math.max(want, 0.4);
          if (lane.walked > range || self.ending) self.done = true;
        }
        lane.step(dt, want);
        const grazing = state === 'graze' && timer > 1 ? 1 : 0;
        head = lerp(head, grazing, Math.min(1, dt * 1.2));
        const moved = (lane.v * dt) / 0.9 * Math.PI;
        ph += moved;
        rigs.forEach((r, i) => {
          lane.put(r.horse.g, i * 3.4 + (i ? Math.sin(t * 0.3) * 0.3 : 0), 0.7 + i * 0.3);
          walkHorse(r.horse, ph + i, 0.45, lane.v < 0.05);
          // Head: nodding along, or down in the grass.
          r.horse.head.rotation.x = lerp(0.5 + Math.sin(ph * 2) * 0.06, 1.45 + Math.sin(t * 2.5 + i) * 0.05, head);
          r.rider.torso.rotation.x = lerp(0.03, -0.12, head);
          // The leader's rider pats the neck while grazing.
          r.rider.armR.rotation.x = i === 0 && head > 0.5 ? -1.2 + Math.sin(t * 3) * 0.3 : -0.8;
          if (Math.floor(ph / Math.PI) !== Math.floor((ph - moved) / Math.PI)) w.sound('stone', lane.px, lane.pz);
        });
      },
    };
    return self;
  },
};

// ---- 9. Dog walker --------------------------------------------------------------------------------------------

/**
 * Someone strolls the path with three to five dogs on leads, fanned out ahead.
 * The dogs trot about, and now and then one stops to sniff the verge: the
 * walker slows until it's ready to go on.
 */
export const dogWalker: ActivityDef = {
  id: 'dog-walker',
  radius: 0.1,
  weight: 1.0,
  needs: ['path'],
  at: onLane,
  spawn(w, x, _z, rng) {
    const k = laneOf(w, x);
    const dir = rng.chance(0.5) ? 1 : -1;
    const f = person(rng, { scale: 1 });
    w.scene.add(f.group);
    const n = rng.int(3, 5);
    const dogs = Array.from({ length: n }, (_, i) => {
      const d = makeDog(rng);
      w.scene.add(d.group);
      const ln = line(w, 0x3a2a2a);
      ln.line.visible = false;
      return { d, ln, ph: rng.range(0, TAU), sniff: 0, next: rng.range(6, 16), ahead: 1.5 + (i % 3) * 0.55, lat: (i - (n - 1) / 2) * 0.95, drift: rng.range(0, TAU), pace: rng.range(0.85, 1.15) };
    });
    const lane = new Lane(w, k, x, dir);
    const range = rng.range(45, 70);
    let calls = 0;
    let wph = 0;
    const self: Act = {
      update(dt, t) {
        calls++;
        let sniffing = 0;
        for (const d of dogs) if (d.sniff > 0) sniffing++;
        lane.step(dt, sniffing ? 0.3 : 1.3);
        if (lane.walked > range || self.ending) self.done = true;
        lane.put(f.group, 0, 0.75);
        const px = lane.px;
        const pz = lane.pz;
        const pr = lane.pr;
        wph += (lane.v * dt) / 0.55 * Math.PI;
        const a = Math.sin(wph) * 0.7 * Math.min(1, lane.v);
        f.legL.rotation.x = a;
        f.legR.rotation.x = -a;
        f.armL.rotation.x = -a * 0.8;
        f.armR.rotation.x = -0.9; // the leads
        if (Math.floor(wph / Math.PI) !== Math.floor((wph - (lane.v * dt) / 0.55 * Math.PI) / Math.PI)) w.sound('stone', px, pz);
        const hx = Math.sin(pr);
        const hz = Math.cos(pr);
        for (let i = 0; i < n; i++) {
          const d = dogs[i];
          if (d.sniff > 0) d.sniff -= dt;
          else if ((d.next -= dt) <= 0 && !sniffing) {
            d.sniff = rng.range(3, 5);
            d.next = rng.range(12, 24);
          }
          const sn = d.sniff > 0 ? 1 : 0;
          const lat = d.lat + Math.sin(t * 0.5 + d.drift) * 0.35 + (sn ? (d.lat < 0 ? -1.2 : 1.2) : 0);
          const ahead = sn ? 0.9 : d.ahead + Math.sin(t * 0.7 + d.drift * 2) * 0.3;
          lane.at(-ahead, 0.75 + lat);
          w.cam.place(d.d.group, lane.px, lane.pz);
          d.d.group.rotation.y = lane.pr + (sn ? (d.lat < 0 ? -1.0 : 1.0) : Math.sin(t * 0.9 + d.drift) * 0.15);
          d.ph += dt * 9 * d.pace * Math.min(1, lane.v + (sn ? 0 : 0.3));
          stride(d.d, sn ? 0 : Math.sin(d.ph) * 0.6);
          d.d.torso.rotation.x = sn ? 0.35 : 0;
          if (calls > 1) {
            d.ln.line.visible = !self.done;
            const gx = px + -hz * 0.35 + hx * 0.15;
            const gz = pz + hx * 0.35 + hz * 0.15;
            d.ln.set(gx, 1.0, gz, d.d.group.position.x, 0.6, d.d.group.position.z);
          }
        }
        if (self.done) for (const d of dogs) d.ln.line.visible = false;
      },
    };
    return self;
  },
};

// ---- 15. Swans -------------------------------------------------------------------------------------------------

function makeSwan(cygnet: boolean) {
  const g = new THREE.Group();
  const white = cygnet ? 0xb8aca0 : 0xf4f2ee;
  box(0.5, 0.36, 0.95, white, 0, 0, 0, g);
  box(0.4, 0.3, 0.3, white, 0, 0.12, -0.5, g); // tail up
  const neck = new THREE.Group();
  neck.position.set(0, 0.2, 0.4);
  box(0.14, 0.5, 0.16, white, 0, 0, 0.05, neck).rotation.x = 0.35;
  box(0.14, 0.45, 0.14, white, 0, 0.4, 0.2, neck);
  box(0.16, 0.16, 0.26, white, 0, 0.82, 0.3, neck);
  box(0.1, 0.07, 0.2, cygnet ? 0x5a5048 : 0xe0802a, 0, 0.82, 0.5, neck);
  g.add(neck);
  if (cygnet) g.scale.setScalar(0.5);
  canFly(g);
  return { g, neck };
}

/**
 * A pair of swans glides across the pond, sometimes with grey cygnets in
 * line behind. Now and then one dips its head under; the wake spreads.
 */
export const swans: ActivityDef = {
  id: 'swans',
  radius: 0.1,
  weight: 1.4,
  needs: ['pond'],
  life: [60, 150],
  at: (w) => ({ x: w.places.pond.x, z: w.places.pond.z + w.places.pond.rz * 1.45 }),
  spawn(w, _x, _z, rng) {
    const pond = w.places.pond;
    const inside = (k: number) => {
      for (let i = 0; i < 10; i++) {
        const a = rng.range(0, TAU);
        const r = Math.sqrt(rng.next()) * k;
        const px = pond.x + Math.cos(a) * pond.rx * r;
        const pz = pond.z + Math.sin(a) * pond.rz * r;
        if (w.within('pond', px, pz, 0.8)) return { x: px, z: pz };
      }
      return { x: pond.x, z: pond.z };
    };
    type S = { g: THREE.Group; neck: THREE.Group; x: number; z: number; tx: number; tz: number; h: number; lead: S | null; dip: number; next: number; wake: number };
    const list: S[] = [];
    const add = (lead: S | null, cyg: boolean) => {
      const s = makeSwan(cyg);
      w.scene.add(s.g);
      const p = inside(0.5);
      const o: S = { ...s, x: p.x, z: p.z, tx: p.x, tz: p.z, h: rng.range(0, TAU), lead, dip: 0, next: rng.range(5, 14), wake: rng.next() };
      list.push(o);
      return o;
    };
    const a = add(null, false);
    const b = add(a, false);
    b.lead = null;
    if (rng.chance(0.5)) {
      let lead = a;
      for (let n = rng.int(2, 4); n > 0; n--) lead = add(lead, true);
    }
    let left = rng.range(50, 110);
    let pick = 0;
    const self: Act = {
      update(dt, t) {
        if ((left -= dt) <= 0 || self.ending) self.done = true;
        if ((pick -= dt) <= 0) {
          pick = rng.range(10, 20);
          const p = inside(0.6);
          a.tx = p.x;
          a.tz = p.z;
        }
        for (const s of list) {
          if (s === b) {
            // The mate keeps alongside.
            s.tx = a.x - Math.cos(a.h) * 0.9;
            s.tz = a.z + Math.sin(a.h) * 0.9;
          } else if (s.lead) {
            s.tx = s.lead.x - Math.sin(s.lead.h) * 0.55;
            s.tz = s.lead.z - Math.cos(s.lead.h) * 0.55;
          }
          const dx = s.tx - s.x;
          const dz = s.tz - s.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.12) {
            let dh = Math.atan2(dx, dz) - s.h;
            dh = Math.atan2(Math.sin(dh), Math.cos(dh));
            s.h += dh * Math.min(1, dt * 1.2);
            const v = Math.min(dist, (s.lead || s === b ? 0.5 : 0.38) * dt * (s.dip > 0 ? 0.3 : 1));
            s.x += Math.sin(s.h) * v;
            s.z += Math.cos(s.h) * v;
            w.moved(v);
            s.wake += dt;
            if (s.wake > 0.5) {
              s.wake = 0;
              w.stamp(s.x - Math.sin(s.h) * 0.5, s.z - Math.cos(s.h) * 0.5, 0.55, 1);
            }
          }
          // Dipping for weed: the neck goes down, the tail comes up.
          if (s.dip > 0) {
            s.dip -= dt;
            s.neck.rotation.x = 1.9 * Math.sin(clamp(1 - s.dip / 2.2, 0, 1) * Math.PI);
          } else {
            s.neck.rotation.x = lerp(s.neck.rotation.x, 0, Math.min(1, dt * 3));
            if (!s.lead && (s.next -= dt) <= 0) (s.dip = 2.2), (s.next = rng.range(9, 20));
          }
          w.cam.place(s.g, s.x, s.z, Math.sin(t * 1.4 + s.wake * 3) * 0.02);
          s.g.rotation.y = s.h;
        }
      },
    };
    return self;
  },
};

// ---- 6. Scarecrow building ----------------------------------------------------------------------------------

/**
 * Two people make a scarecrow: they stuff a shirt and trousers with straw (the
 * straw pile shrinks, the clothes plump out), fetch a pumpkin head and a hat,
 * then lift it by the top end and plant the post. Straw wisps are left on the
 * ground. The scarecrow stays.
 */
export const scarecrow: ActivityDef = {
  id: 'scarecrow',
  radius: 3.6,
  weight: 0.9,
  at: (w, rng) => spotOff(w, 3.6, rng),
  spawn(w, x, z, rng, home) {
    void home;
    const wood = rng.pick([0x6a4a32, 0x7a5a3a]);
    const shirtC = rng.pick([0xc2453f, 0x3a6a8a, 0xd9a23a, 0x3f7a4a, 0x8a4a96]);
    const pantsC = rng.pick([0x3a4a6a, 0x5a4a3a, 0x4a5a3a]);
    const straw = 0xdcc060;
    const rig = new THREE.Group();
    w.cam.place(rig, x, z);
    rig.rotation.y = rng.range(-0.25, 0.25);
    const pitch = new THREE.Group();
    rig.add(pitch);
    w.scene.add(rig);
    box(0.12, 2.7, 0.12, wood, 0, 0, 0, pitch);
    box(1.6, 0.1, 0.1, wood, 0, 1.75, 0, pitch);
    const shirt = new THREE.Group();
    shirt.position.set(0, 1.25, 0);
    box(0.85, 0.95, 0.42, shirtC, 0, 0, 0, shirt);
    const slL = box(0.75, 0.28, 0.28, shirtC, -0.8, 0.52, 0, shirt);
    const slR = box(0.75, 0.28, 0.28, shirtC, 0.8, 0.52, 0, shirt);
    void slL;
    void slR;
    pitch.add(shirt);
    const pants = new THREE.Group();
    pants.position.set(0, 0.25, 0);
    box(0.34, 0.95, 0.34, pantsC, -0.2, 0, 0, pants);
    box(0.34, 0.95, 0.34, pantsC, 0.2, 0, 0, pants);
    pitch.add(pants);
    // Straw poking out of cuffs, hem and neck: it shows as the stuffing goes in.
    const tufts: THREE.Mesh[] = [];
    for (const [tx, ty, tz] of [[-1.25, 1.77, 0], [1.25, 1.77, 0], [0, 2.2, 0], [-0.2, 0.22, 0], [0.2, 0.22, 0], [0, 1.28, 0.22]]) {
      const m = box(0.18, 0.14, 0.14, straw, tx, ty, tz, pitch);
      m.visible = false;
      tufts.push(m);
    }
    // The pile and the bale with the head and hat on it: props, built by the director.
    const px = x + 2.3;
    const pz = z + 0.6;
    const pile = new THREE.Group();
    w.cam.place(pile, px, pz);
    for (let i = 0; i < 7; i++) box(rng.range(0.5, 0.9), rng.range(0.15, 0.3), rng.range(0.4, 0.7), straw, rng.range(-0.5, 0.5), rng.range(0, 0.3), rng.range(-0.4, 0.4), pile).rotation.y = rng.range(0, 3);
    w.scene.add(pile);
    const bx = x - 2.3;
    const bz = z + 0.9;
    const bale = box(1.2, 0.6, 0.7, 0xc8a850, 0, 0, 0, w.scene);
    w.cam.place(bale, bx, bz);
    const headC = rng.chance(0.5) ? 0xe0772a : 0xd8c8a0;
    const head = new THREE.Group();
    box(0.52, 0.5, 0.5, headC, 0, 0, 0, head);
    box(0.12, 0.08, 0.04, 0x2a2a2a, -0.12, 0.28, 0.26, head);
    box(0.12, 0.08, 0.04, 0x2a2a2a, 0.12, 0.28, 0.26, head);
    box(0.28, 0.06, 0.04, 0x2a2a2a, 0, 0.1, 0.26, head);
    head.position.set(-0.28, 0.6, 0);
    bale.add(head);
    const hat = new THREE.Group();
    box(0.9, 0.06, 0.9, 0x5a4a32, 0, 0, 0, hat);
    box(0.5, 0.36, 0.5, 0x5a4a32, 0, 0.06, 0, hat);
    box(0.52, 0.08, 0.52, rng.pick([0xc2453f, 0xd9a23a]), 0, 0.14, 0, hat);
    hat.position.set(0.3, 0.6, 0);
    bale.add(hat);
    // Wisps left on the ground (hidden until they fall).
    const wisps = Array.from({ length: 10 }, () => {
      const m = box(rng.range(0.15, 0.3), 0.03, 0.05, straw, 0, 0, 0, w.scene);
      const a = rng.range(0, TAU);
      const r = rng.range(0.8, 2.2);
      w.cam.place(m, x + Math.cos(a) * r, z - 1.0 + Math.sin(a) * r * 0.7, 0.02);
      m.rotation.y = rng.range(0, 3);
      m.visible = false;
      return m;
    });
    let wispsOut = 0;
    const dropWisp = (n = 1) => {
      for (let i = 0; i < n && wispsOut < wisps.length; i++) wisps[wispsOut++].visible = true;
    };
    // People: A stuffs the shirt, B the trousers.
    const A = new Strut(w, person(rng), x + 1.2, z + 1.3);
    const B = new Strut(w, person(rng, { kid: rng.chance(0.35) }), x + 1.7, z + 1.8);
    const spotA = { x: x - 1.05, z: z - 1.2 };
    const spotB = { x: x + 1.05, z: z - 0.4 };
    const hold = (f: Figure) => {
      const m = box(0.22, 0.12, 0.2, straw, 0, -0.78, 0.1, f.armR);
      m.visible = false;
      return m;
    };
    const handA = hold(A.f);
    const handB = hold(B.f);
    let state: 'stuff' | 'fetch' | 'raise' | 'admire' = 'stuff';
    // Each person's little cycle: fetch straw, bring it back, stuff it in.
    const task = [
      { s: A, spot: spotA, hand: handA, step: 0, timer: 0, n: 0 },
      { s: B, spot: spotB, hand: handB, step: 0, timer: 0, n: 0 },
    ];
    const level = [0, 0];
    let u = 0;
    let t0 = 0;
    let fetched = 0;
    let carry: THREE.Object3D | null = null;
    let carryB: THREE.Object3D | null = null;
    let calls = 0;
    const apply = () => {
      const s = level[0];
      shirt.scale.set(1, lerp(0.8, 1, s), lerp(0.3, 1, s));
      const q = level[1];
      pants.scale.set(1, lerp(0.85, 1, q), lerp(0.3, 1, q));
      pile.scale.y = lerp(1, 0.45, (level[0] + level[1]) / 2);
      tufts[2].visible = tufts[5].visible = level[0] > 0.5;
      tufts[0].visible = tufts[1].visible = level[0] > 0.8;
      tufts[3].visible = tufts[4].visible = level[1] > 0.5;
    };
    pitch.rotation.x = -1.5;
    apply();
    const self: Act = {
      update(dtRaw, t) {
        calls++;
        const dt = dtRaw * (self.ending ? 3 : 1);
        void t;
        if (state === 'stuff') {
          let all = true;
          for (let i = 0; i < 2; i++) {
            const k = task[i];
            const f = k.s.f;
            if (level[i] >= 1) {
              // Finished: stand by the garment.
              k.s.to(k.spot.x, k.spot.z, 1.3, dt);
              continue;
            }
            all = false;
            // step 0: go to the pile; 1: scoop; 2: return; 3: stuff
            if (k.step === 0) {
              if (!k.s.to(px + (i ? 0.5 : -0.4), pz + 0.7, 1.3, dt)) (k.step = 1), (k.timer = 0.9), (k.s.h = Math.PI);
            } else if (k.step === 1) {
              k.timer -= dt;
              const sw = Math.sin((1 - k.timer / 0.9) * Math.PI);
              bend(f, sw * 0.7, sw * 0.35);
              k.s.place();
              if (k.timer <= 0) {
                bend(f, 0);
                k.hand.visible = true;
                arms(f, -0.7, -1.0);
                k.step = 2;
              }
            } else if (k.step === 2) {
              if (!k.s.to(k.spot.x, k.spot.z, 1.3, dt)) {
                k.step = 3;
                k.timer = 1.4;
                k.s.h = i ? -Math.PI / 2 : Math.PI / 2;
              }
              f.armR.rotation.x = -1.0;
            } else {
              // Stuff it in: bent over the garment, pushing straw down.
              k.timer -= dt;
              const sw = Math.sin((1 - k.timer / 1.4) * Math.PI * 2);
              bend(f, 0.55, 0.15);
              f.armR.rotation.x = -1.0 - sw * 0.4;
              f.armL.rotation.x = -0.9;
              k.s.place();
              if (k.timer <= 0) {
                bend(f, 0);
                k.hand.visible = false;
                level[i] = Math.min(1, level[i] + 0.25);
                w.sound('puff', k.s.x, k.s.z);
                dropWisp();
                apply();
                k.step = 0;
              }
            }
          }
          if (all) {
            state = 'fetch';
            fetched = 0;
            for (const k of task) (k.step = 0), (k.timer = 0);
          }
          return;
        }
        if (state === 'fetch') {
          // A fetches the hat, B the head; they bring them back and put them on.
          for (let i = 0; i < 2; i++) {
            const k = task[i];
            const f = k.s.f;
            if (k.step === 0) {
              if (!k.s.to(bx + (i ? 0.5 : -0.5), bz + 0.8, 1.3, dt)) (k.step = 1), (k.timer = 0.9), (k.s.h = Math.PI);
            } else if (k.step === 1) {
              k.timer -= dt;
              const sw = Math.sin((1 - k.timer / 0.9) * Math.PI);
              bend(f, sw * 0.6, sw * 0.3);
              k.s.place();
              if (k.timer <= 0) {
                bend(f, 0);
                const item = i ? head : hat;
                // Lift it into the hands: carried from the bale.
                f.armR.add(item);
                item.position.set(0, -0.85, 0.15);
                if (i) carryB = item;
                else carry = item;
                k.step = 2;
              }
            } else if (k.step === 2) {
              arms(f, -1.2, -1.2);
              if (!k.s.to(i ? x + 0.0 : x + 0.0, z - 2.7 + (i ? 0.0 : 0.0) + 0.3, 1.2, dt)) (k.step = 3), (k.timer = 1.2), (k.s.h = 0);
            } else if (k.step === 3) {
              // At the top end: set it on.
              k.timer -= dt;
              if (k.timer <= 0 && fetched < 2) {
                const item = (i ? carryB : carry)!;
                pitch.attach(item);
                item.position.set(0, i ? 2.2 : 2.55, 0);
                item.rotation.set(0, 0, 0);
                item.scale.set(1, 1, 1);
                tufts[2].visible = true;
                fetched++;
                k.step = 4;
                w.sound('wood', k.s.x, k.s.z);
              }
              arms(f, -1.4, -1.4);
            } else {
              arms(f, -0.3, -0.3);
            }
          }
          if (fetched >= 2 && task[0].step === 4 && task[1].step === 4) {
            state = 'raise';
            u = 0;
            for (const k of task) k.s.f.armL.rotation.x = k.s.f.armR.rotation.x = -2.2;
          }
          return;
        }
        if (state === 'raise') {
          // Both take the top end and walk it up.
          u = Math.min(1, u + dt / 8);
          const e = smoothstep(0, 1, u);
          pitch.rotation.x = lerp(-1.5, 0, e);
          const zz = Math.max(-0.9, -2.5 * Math.sin(Math.abs(pitch.rotation.x)));
          task.forEach((k, i) => {
            const side = i ? 0.75 : -0.75;
            k.s.x = x + side;
            k.s.z = z + zz + 0.2;
            k.s.h = 0;
            k.s.place();
            bend(k.s.f, 0.1);
            arms(k.s.f, -2.3 + e * 0.5, -2.3 + e * 0.5);
            stride(k.s.f, Math.sin(u * 22) * 0.35);
            k.s.f.armL.rotation.x = k.s.f.armR.rotation.x = -2.3 + e * 0.4;
          });
          w.moved(dt * 0.6);
          if (u >= 1) {
            pitch.rotation.x = 0;
            w.sound('wood', x, z);
            w.sound('puff', x, z);
            dropWisp(10);
            state = 'admire';
            u = 0;
            t0 = 0;
          }
          return;
        }
        // Admire: step back, hands up, a little nod; then off.
        t0 += dt;
        const back = [{ x: x - 1.7, z: z + 1.6 }, { x: x + 1.7, z: z + 1.9 }];
        task.forEach((k, i) => {
          bend(k.s.f, 0);
          if (!k.s.to(back[i].x, back[i].z, 1.2, dt)) {
            k.s.h = Math.atan2(x - k.s.x, z - k.s.z);
            k.s.place();
            arms(k.s.f, -0.3, i ? -2.6 + Math.sin(t0 * 4) * 0.2 : -0.5);
          }
        });
        if (t0 > 7) self.done = true;
      },
    };
    return self;
  },
};

// ---- 7. Pumpkin carving at dusk ------------------------------------------------------------------------------------

/**
 * A family carves pumpkins at a table: scoop out the pulp, then cut eyes, nose
 * and a grin one piece at a time. Cut-outs are unlit, so by dusk the
 * jack-o'-lanterns glow, brighter the darker it gets. Packs up when finished.
 */
export const carving: ActivityDef = {
  id: 'carving',
  radius: 2.8,
  weight: 1.3,
  packUp: true,
  life: [90, 190],
  // Mostly at dusk and after dark (a rare one by day, so a frozen clock still finds it).
  at: (w, rng) => (w.night > 0.12 || rng.chance(0.12) ? spotOff(w, 2.8, rng) : null),
  spawn(w, x, z, rng) {
    const rot = rng.range(-0.2, 0.2);
    const tbl = new THREE.Group();
    w.cam.place(tbl, x, z);
    tbl.rotation.y = rot;
    w.scene.add(tbl);
    const wood = rng.pick([0xa8845a, 0x9a7a52]);
    box(2.3, 0.1, 1.1, wood, 0, 0.78, 0, tbl);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.1, 0.78, 0.1, 0x6a4a32, sx * 1.05, 0, sz * 0.45, tbl);
    box(1.9, 0.02, 0.9, 0xe8e4d8, 0, 0.88, 0, tbl); // newspaper
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xffb040 });
    const base = new THREE.Color(0xffb040);
    const pump = [-0.7, 0, 0.7].map((px, i) => {
      const r = rng.range(0.3, 0.4);
      const geo = blobGeometry(w.noise, r, rng.range(0, 99), 0.8);
      geo.deleteAttribute('uv');
      const m = mesh(geo, lam(rng.pick([0xe0772a, 0xd8652a, 0xeb8a30])), px, 0.89 + r * 0.7, 0.05, tbl);
      box(0.07, 0.16, 0.07, 0x4a6a2a, 0, r * 0.7, 0, m);
      const parts: THREE.Mesh[] = [];
      const cut = (cw: number, ch: number, cx: number, cy: number) => {
        const p = mesh(new THREE.BoxGeometry(cw, ch, 0.05), glowMat, cx, cy, r * 0.8, m);
        p.castShadow = false;
        p.visible = false;
        parts.push(p);
      };
      const e = r * 0.38;
      cut(0.11, 0.11, -e, r * 0.18);
      cut(0.11, 0.11, e, r * 0.18);
      cut(0.07, 0.08, 0, -r * 0.05);
      cut(0.12, 0.07, -e * 1.05, -r * 0.33);
      cut(0.14, 0.07, 0, -r * 0.4);
      cut(0.12, 0.07, e * 1.05, -r * 0.33);
      const pulp = box(0.22, 0.08, 0.2, 0xe8c860, px * 0.9, 0.9, 0.38 - (i % 2) * 0.1, tbl);
      pulp.visible = false;
      return { m, parts, pulp, r };
    });
    const posFor = [
      { x: -0.5, z: -1.1, h: 0 },
      { x: 0.7, z: -1.1, h: 0 },
      { x: -1.75, z: 0.1, h: Math.PI / 2 },
    ];
    const folk = pump.map((p, i) => {
      const f = person(rng, { kid: i > 0 });
      const pos = loc(x, z, rot, posFor[i].x, posFor[i].z, { x: 0, z: 0 });
      const s = new Strut(w, f, pos.x, pos.z);
      s.h = rot + posFor[i].h;
      return { s, f, p, at: rng.range(0, 2.5), step: 0, timer: 0, knife: box(0.04, 0.22, 0.04, 0xc8c8d0, 0, -0.85, 0.12, f.armR) };
    });
    // Stage per person: scoop 4 s, then six cuts 2 s apiece, then done.
    let all = 0;
    let t0 = 0;
    let started = false;
    const self: Act = {
      update(dtRaw) {
        const dt = dtRaw * (self.ending ? 2.5 : 1);
        // The glow: unlit, brighter after dark.
        glowMat.color.copy(base).multiplyScalar(lerp(0.4, 1.15, w.night));
        if (!started) {
          started = true;
        }
        let finished = 0;
        folk.forEach((k, i) => {
          const f = k.f;
          if (k.step === 0) {
            // Walk to the spot behind or beside the table.
            const pos = loc(x, z, rot, posFor[i].x, posFor[i].z, tmpP);
            if (!k.s.to(pos.x, pos.z, 1.2, dt)) {
              k.step = 1;
              k.timer = k.at + 4;
              k.s.h = rot + posFor[i].h;
              k.s.place();
            }
            return;
          }
          k.timer -= dt;
          bend(f, 0.4, 0.1);
          k.s.place();
          if (k.step === 1) {
            // Scooping: the hand goes in and comes out.
            f.armR.rotation.x = -1.2 - Math.max(0, Math.sin(k.timer * 3.2)) * 0.5;
            f.armL.rotation.x = -0.9;
            if (k.timer <= 0) {
              k.p.pulp.visible = true;
              w.sound('puff', x, z);
              k.step = 2;
              k.timer = 2;
            }
          } else if (k.step <= 7) {
            // Carving: short sawing strokes with the knife; each cut lights a piece.
            f.armR.rotation.x = -1.1 + Math.sin(k.timer * 9) * 0.15;
            f.armL.rotation.x = -0.8;
            k.knife.visible = true;
            if (k.timer <= 0) {
              k.p.parts[k.step - 2].visible = true;
              w.sound('wood', x, z);
              k.step++;
              k.timer = rng.range(1.6, 2.4);
            }
          } else {
            bend(f, 0);
            arms(f, -0.3, -0.3);
            k.knife.visible = false;
            finished++;
          }
        });
        if (finished === folk.length) {
          // Admire the row of faces; a family chat.
          t0 += dt;
          all = 1;
          if (t0 > 7) self.done = true;
        }
        if (self.ending && all === 0) {
          // Wrap up: whoever is mid-cut finishes at once.
          for (const k of folk) if (k.step > 1 && k.step <= 7) k.timer = Math.min(k.timer, 0.3);
        }
      },
    };
    return self;
  },
};
const tmpP = { x: 0, z: 0 };

// ---- 8. Geese overhead ------------------------------------------------------------------------------------------------

const goosePlan = new WeakMap<World, { land: boolean; dir: number }>();

function makeGoose(rng: RNG) {
  const col = rng.pick([0x8a7a66, 0x7a6a58, 0x9a8a74]);
  const b = bird(col);
  delete b.g.userData.leave; // the whole V is the one flyer
  box(0.1, 0.1, 0.3, 0x2a2a2e, 0, 0.1, 0.36, b.g); // black neck
  box(0.16, 0.12, 0.14, 0x2a2a2e, 0, 0.12, 0.52, b.g);
  box(0.12, 0.06, 0.05, 0xf0f0f0, 0, 0.1, 0.5, b.g);
  b.g.scale.setScalar(2.1);
  return b;
}

/**
 * A V of geese crosses the sky, casting shadows over the park, wings beating
 * slowly. Where there is a pond they sometimes glide down onto it, paddle
 * about for a while, then take off in formation again.
 */
export const geese: ActivityDef = {
  id: 'geese',
  radius: 0.1,
  weight: 1.1,
  max: 1,
  at(w, rng) {
    const pond = w.places.pond;
    if (pond && rng.chance(0.55)) {
      const dir = rng.chance(0.5) ? 1 : -1;
      goosePlan.set(w, { land: true, dir });
      return { x: pond.x - dir * (pond.rx * 1.1 + 12), z: pond.z + rng.range(-2, 2) };
    }
    const p = spotOff(w, 2, rng);
    if (p) goosePlan.set(w, { land: false, dir: rng.chance(0.5) ? 1 : -1 });
    return p;
  },
  spawn(w, x, z, rng) {
    const plan = goosePlan.get(w) ?? { land: false, dir: 1 };
    const dir = plan.dir;
    const hA = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    const n = rng.int(5, 8);
    const fg = new THREE.Group();
    canFly(fg);
    w.scene.add(fg);
    const V = Array.from({ length: n }, (_, i) => {
      const row = Math.ceil(i / 2);
      const sd = i % 2 ? -1 : 1;
      return { lx: sd * row * 0.95 + rng.range(-0.1, 0.1), lz: -row * 0.9 + rng.range(-0.1, 0.1) };
    });
    const gs = V.map((p) => {
      const b = makeGoose(rng);
      fg.add(b.g);
      b.g.position.set(p.lx, 0, p.lz);
      return { ...b, ph: rng.range(0, TAU), ox: 0, oz: 0, tx: 0, tz: 0, hh: 0 };
    });
    const H = 7.5;
    let px = x;
    const pz = z;
    let y = H;
    let state: 'fly' | 'land' | 'swim' | 'up' = 'fly';
    let travelled = 0;
    let timer = 0;
    let u = 0;
    const pond = w.places.pond;
    const cs = Math.cos(hA);
    const sn = Math.sin(hA);
    if (plan.land && pond) state = 'land';
    fg.rotation.y = hA;
    w.cam.place(fg, px, pz, y);
    const flap = (t: number, k: number) => {
      for (const g of gs) {
        const a = Math.sin(t * 6 + g.ph) * 0.75 * k;
        g.wl.rotation.z = a;
        g.wr.rotation.z = -a;
      }
    };
    const swimPoint = (g: (typeof gs)[number]) => {
      for (let i = 0; i < 10; i++) {
        const a = rng.range(0, TAU);
        const r = Math.sqrt(rng.next()) * 0.65;
        const tx = Math.cos(a) * pond.rx * r;
        const tz = Math.sin(a) * pond.rz * r;
        if (w.within('pond', pond.x + tx, pond.z + tz, 0.85)) return void ((g.tx = tx), (g.tz = tz));
      }
      g.tx = g.ox;
      g.tz = g.oz;
    };
    const self: Act = {
      update(dt, t) {
        if (state === 'fly') {
          px += dir * 5.5 * dt;
          travelled += 5.5 * dt;
          y = H + Math.sin(t * 0.5) * 0.3;
          flap(t, 1);
          w.cam.place(fg, px, pz, y);
          if (travelled > 34 || self.ending) self.done = true;
          if (travelled > 40) self.done = true;
        } else if (state === 'land') {
          // Glide in toward the pond: slower and lower, wings cupped.
          const dist = (pond.x - px) * dir;
          const speed = lerp(1.6, 5.5, smoothstep(0, 14, dist));
          px += dir * speed * dt;
          y = H * smoothstep(0, 14, dist) + 0.05;
          flap(t, lerp(0.5, 1, smoothstep(0, 10, dist)));
          w.cam.place(fg, px, lerp(pz, pond.z, 1 - smoothstep(0, 14, dist)), y);
          if (self.ending) self.done = true;
          if (dist <= 0.2) {
            // Down: the formation breaks up into paddling geese.
            state = 'swim';
            timer = rng.range(22, 40);
            fg.rotation.y = 0;
            w.cam.place(fg, pond.x, pond.z);
            for (const g of gs) {
              const lx = g.g.position.x;
              const lz = g.g.position.z;
              g.ox = lx * cs + lz * sn;
              g.oz = -lx * sn + lz * cs;
              g.hh = hA;
              swimPoint(g);
            }
            w.sound('puff', pond.x, pond.z);
            for (const g of gs) w.stamp(pond.x + g.ox, pond.z + g.oz, 0.9, 2);
            flap(0, 0);
          }
        } else if (state === 'swim') {
          timer -= dt;
          for (const g of gs) {
            const dx = g.tx - g.ox;
            const dz = g.tz - g.oz;
            const d = Math.hypot(dx, dz);
            if (d < 0.3) {
              if (rng.chance(dt * 0.15)) swimPoint(g);
            } else {
              let dh = Math.atan2(dx, dz) - g.hh;
              dh = Math.atan2(Math.sin(dh), Math.cos(dh));
              g.hh += dh * Math.min(1, dt * 1.5);
              const v = Math.min(d, 0.5 * dt);
              g.ox += Math.sin(g.hh) * v;
              g.oz += Math.cos(g.hh) * v;
              if (rng.chance(dt * 1.5)) w.stamp(pond.x + g.ox - Math.sin(g.hh) * 0.4, pond.z + g.oz - Math.cos(g.hh) * 0.4, 0.55, 1);
            }
            g.g.position.set(g.ox, Math.sin(t * 1.5 + g.ph) * 0.02, g.oz);
            g.g.rotation.y = g.hh;
          }
          if (timer <= 0 || self.ending) {
            state = 'up';
            u = 0;
            travelled = 0;
            // Back into the V, facing the way they came.
            fg.rotation.y = hA;
            px = pond.x;
            y = 0.05;
            for (const g of gs) {
              const lx = g.ox * cs - g.oz * sn;
              const lz = g.ox * sn + g.oz * cs;
              g.ox = lx;
              g.oz = lz;
              g.hh = 0;
              g.g.rotation.y = angDiff(0, g.g.rotation.y - hA);
            }
            w.sound('swish', pond.x, pond.z);
          }
          return;
        } else {
          // Take-off: a run across the water, then up.
          u = Math.min(1, u + dt / 3.5);
          px += dir * lerp(1.2, 5.5, u) * dt;
          travelled += 5.5 * dt;
          y = H * smoothstep(0, 1, u) + 0.05;
          flap(t, 1);
          w.cam.place(fg, px, lerp(pond.z, pz, smoothstep(0, 1, u)), y);
          gs.forEach((g, i) => {
            g.g.position.set(lerp(g.ox, V[i].lx, smoothstep(0, 0.7, u)), 0, lerp(g.oz, V[i].lz, smoothstep(0, 0.7, u)));
            g.g.rotation.y = lerp(g.g.rotation.y, 0, Math.min(1, dt * 3));
          });
          if (u >= 1 && travelled > 20) self.done = true;
        }
      },
    };
    return self;
  },
};

// ---- 10. Tai chi / yoga at dawn ----------------------------------------------------------------------------------

/** One pose: arm and leg angles (x forward, z sideways), lean, crouch, twist. */
interface Pose {
  a: [number, number, number, number]; // armL.x, armR.x, armL.z, armR.z
  l: [number, number, number, number]; // legL.x, legR.x, legL.z, legR.z
  lean: number;
  crouch: number;
  yaw: number;
}
const P = (a: Pose['a'], l: Pose['l'], lean = 0, crouch = 0, yaw = 0): Pose => ({ a, l, lean, crouch, yaw });
const TAICHI: Pose[] = [
  P([0, 0, 0, 0], [0, 0, -0.08, 0.08]),
  P([-1.5, -1.5, -0.1, 0.1], [0, 0, -0.1, 0.1]),
  P([-1.35, -1.35, -0.15, 0.15], [0, 0, -0.2, 0.2], 0.05, 0.3),
  P([-1.3, -0.4, -0.2, 0.2], [0, 0, -0.2, 0.2], 0, 0.2, 0.5),
  P([-0.4, -1.3, -0.2, 0.2], [0, 0, -0.2, 0.2], 0, 0.2, -0.5),
  P([0, 0, -1.25, 1.25], [-1.15, 0, -0.05, 0.05], 0, 0, 0),
  P([-3.0, -3.0, -0.1, 0.1], [0, 0, -0.08, 0.08], -0.14),
  P([-0.2, -0.2, -0.1, 0.1], [0, 0, -0.1, 0.1], 0.05, 0.1),
];
const YOGA: Pose[] = [
  P([-3.0, -3.0, -0.15, 0.15], [0, 0, -0.05, 0.05], -0.1),
  P([0, 0, -0.1, 0.1], [0, 0, -0.05, 0.05], 1.35),
  P([0, 0, -1.5, 1.5], [0, 0, -0.55, 0.55], 0, 0.3),
  P([-3.0, -3.0, -0.2, 0.2], [-1.25, 0, -0.55, 0.05], 0),
  P([-3.0, -3.0, -0.2, 0.2], [0, 0, -0.05, 0.05], -0.05, 0.5),
  P([-1.5, -1.5, -0.4, 0.4], [0, 0, -0.05, 0.05], 0.6, 0.2),
  P([0, 0, -0.05, 0.05], [0, 0, -0.05, 0.05]),
];
const SEG = 5.5;

/**
 * A small group on the lawn move through slow poses in unison, a beat apart:
 * tai chi, or yoga on mats. Only when the light is up.
 */
export const taichi: ActivityDef = {
  id: 'tai-chi',
  radius: 4.4,
  weight: 1.0,
  life: [90, 190],
  at: (w, rng) => (w.night < 0.25 ? spotOff(w, 4.4, rng) : null),
  spawn(w, x, z, rng) {
    const yoga = rng.chance(0.45);
    const poses = yoga ? YOGA : TAICHI;
    const n = rng.int(3, 5);
    const face = rng.pick([0, 0, 0.5, -0.5]);
    const mat = rng.pick([0x7a4a86, 0x3a8a8a, 0xc2453f, 0x3f7a4a]);
    const people = Array.from({ length: n }, (_, i) => {
      const row = n === 5 ? (i < 3 ? 0 : 1) : n === 4 ? (i < 2 ? 0 : 1) : 0;
      const col = n === 5 ? (i < 3 ? i - 1 : i - 3.5) : n === 4 ? (i % 2) - 0.5 : i - (n - 1) / 2;
      const gx = col * 2.0;
      const gz = row * 2.2 - (n > 3 ? 1.0 : 0);
      const pos = loc(x, z, face, gx, gz, { x: 0, z: 0 });
      if (yoga) {
        const m = box(0.8, 0.04, 1.9, rng.chance(0.4) ? mat : rng.pick([0x7a4a86, 0x3a8a8a, 0xd9a23a, 0x3f7a4a]), 0, 0, 0, w.scene);
        w.cam.place(m, pos.x, pos.z);
        m.rotation.y = face;
      }
      const f = person(rng, { hatStyle: 'hair', scarf: null });
      const s = new Strut(w, f, pos.x, pos.z);
      s.h = face;
      return { s, f, px: pos.x, pz: pos.z, delay: 0.3 * (i % 3) + rng.range(0, 0.15), at: false };
    });
    let tt = 0;
    let loops = rng.int(1, 2) * poses.length * SEG;
    let end = false;
    const set = (f: Figure, a: Pose, b: Pose, k: number) => {
      const m = (u: number, v: number) => u + (v - u) * k;
      f.armL.rotation.x = m(a.a[0], b.a[0]);
      f.armR.rotation.x = m(a.a[1], b.a[1]);
      f.armL.rotation.z = m(a.a[2], b.a[2]);
      f.armR.rotation.z = m(a.a[3], b.a[3]);
      bend(f, m(a.lean, b.lean), m(a.crouch, b.crouch));
      f.legL.rotation.x += m(a.l[0], b.l[0]);
      f.legR.rotation.x += m(a.l[1], b.l[1]);
      f.legL.rotation.z = m(a.l[2], b.l[2]);
      f.legR.rotation.z = m(a.l[3], b.l[3]);
      f.torso.rotation.y = m(a.yaw, b.yaw);
    };
    const self: Act = {
      update(dt) {
        tt += dt;
        // The sun is going down: finish with the last pose, then go.
        if ((self.ending || w.night > 0.6 || tt > loops) && !end) {
          end = true;
          loops = tt + SEG;
        }
        if (end && tt > loops) self.done = true;
        let moving = 0;
        for (const p of people) {
          // Walk to the spot first; the poses begin once everyone is there.
          if (!p.at) {
            if (p.s.to(p.px, p.pz, 1.2, dt)) moving++;
            else p.at = true;
            continue;
          }
          p.s.h = lerp(p.s.h, face, Math.min(1, dt * 3));
          p.s.place();
          const local = Math.max(0, tt - p.delay);
          const last = poses.length - 1;
          const idx = end ? last : Math.floor(local / SEG) % poses.length;
          const within = end ? SEG : local % SEG;
          const nxt = end ? last : (idx + 1) % poses.length;
          set(p.f, poses[idx], poses[nxt], smoothstep(2, SEG, within));
        }
        if (moving) tt = 0;
      },
    };
    return self;
  },
};

// ---- 11. Planting bulbs ---------------------------------------------------------------------------------------------

/**
 * A gardener plants bulbs along a flowerbed: takes a handful from the basket,
 * then kneels at each spot in turn, digs, drops one in, and pats a little mound
 * over it. Last, she stretches and picks up the basket.
 */
export const bulbs: ActivityDef = {
  id: 'bulbs',
  radius: 4.6,
  weight: 1.1,
  at: (w, rng) => spotOff(w, 4.6, rng),
  spawn(w, x, z, rng) {
    const rot = rng.range(-0.3, 0.3);
    const n = rng.int(6, 8);
    const spacing = 0.85;
    const bed = new THREE.Group();
    w.cam.place(bed, x, z);
    bed.rotation.y = rot;
    w.scene.add(bed);
    box(n * spacing + 0.8, 0.05, 1.1, 0x4a3828, 0, 0, 0, bed);
    for (const sz of [-0.62, 0.62]) box(n * spacing + 1.0, 0.12, 0.12, 0x8a8a84, 0, 0, sz, bed);
    const mounds = Array.from({ length: n }, (_, i) => {
      const m = box(0.42, 0.16, 0.36, 0x5a4230, (i - (n - 1) / 2) * spacing, 0.04, 0, bed);
      m.visible = false;
      return m;
    });
    const seed = Array.from({ length: n }, (_, i) => {
      const m = box(0.14, 0.12, 0.14, 0xe8d8b0, (i - (n - 1) / 2) * spacing, 0.05, 0, bed);
      m.visible = false;
      return m;
    });
    // The basket at the left end, with the bulbs in it.
    const basket = new THREE.Group();
    box(0.6, 0.3, 0.45, 0xa8844a, 0, 0, 0, basket);
    const inBasket = Array.from({ length: 6 }, (_, i) => box(0.14, 0.12, 0.14, 0xe8d8b0, (i % 3 - 1) * 0.15, 0.3, (i < 3 ? -0.08 : 0.1), basket));
    const bpos = loc(x, z, rot, -(n * spacing) / 2 - 1.1, 0.4, { x: 0, z: 0 });
    w.cam.place(basket, bpos.x, bpos.z);
    w.scene.add(basket);
    const f = person(rng, { scale: 1, hatStyle: rng.pick(['cap', 'hair']), scarf: rng.chance(0.5) ? 0xd9a23a : null });
    const g = new Strut(w, f, bpos.x - 1, bpos.z + 1.5);
    box(0.05, 0.2, 0.04, 0x9a9aa0, 0, -0.82, 0.12, f.armR); // the trowel
    const bunch = box(0.18, 0.1, 0.16, 0xe8d8b0, 0, -0.78, 0.1, f.armL);
    bunch.visible = false;
    const spot = (i: number) => loc(x, z, rot, (i - (n - 1) / 2) * spacing, -0.95, { x: 0, z: 0 });
    let state: 'fetch' | 'take' | 'go' | 'dig' | 'drop' | 'pat' | 'stretch' | 'carry' = 'fetch';
    let i = 0;
    let timer = 0;
    let u = 0;
    const self: Act = {
      update(dtRaw) {
        const dt = dtRaw * (self.ending ? 2.5 : 1);
        if (state === 'fetch') {
          if (!g.to(bpos.x, bpos.z + 0.8, 1.2, dt)) (state = 'take'), (timer = 1.2), (g.h = Math.PI);
        } else if (state === 'take') {
          timer -= dt;
          const s = Math.sin((1 - timer / 1.2) * Math.PI);
          bend(f, s * 0.6, s * 0.4);
          g.place();
          if (timer <= 0) {
            bend(f, 0);
            bunch.visible = true;
            for (const b of inBasket) b.visible = false;
            state = 'go';
          }
        } else if (state === 'go') {
          const p = spot(i);
          if (!g.to(p.x, p.z, 0.9, dt)) (state = 'dig'), (timer = 2.8), (g.h = rot), g.place();
        } else if (state === 'dig') {
          // Kneel, dig with the trowel; soil heaps up beside the hole.
          timer -= dt;
          bend(f, 0.7, 0.8);
          f.armR.rotation.x = -1.2 - Math.max(0, Math.sin(timer * 6)) * 0.7;
          f.armL.rotation.x = -0.9;
          const m = mounds[i];
          m.visible = true;
          m.scale.setScalar(lerp(0.3, 0.7, 1 - timer / 2.8));
          if (Math.floor(timer * 3) !== Math.floor((timer + dt) * 3) && rng.chance(0.4)) w.sound('leaf', g.x, g.z);
          if (timer <= 0) (state = 'drop'), (timer = 1.2);
        } else if (state === 'drop') {
          timer -= dt;
          bend(f, 0.7, 0.8);
          seed[i].visible = true;
          f.armL.rotation.x = -1.4;
          if (timer <= 0) (state = 'pat'), (timer = 1.6);
        } else if (state === 'pat') {
          // Cover it and pat the mound.
          timer -= dt;
          bend(f, 0.7, 0.8);
          f.armL.rotation.x = f.armR.rotation.x = -1.3 - Math.max(0, Math.sin(timer * 7)) * 0.3;
          mounds[i].scale.setScalar(lerp(0.7, 1, 1 - timer / 1.6));
          if (timer <= 0) {
            seed[i].visible = false; // under the soil now
            w.sound('puff', g.x, g.z);
            bend(f, 0);
            i++;
            if (i >= n || (self.ending && i >= 1)) {
              bunch.visible = false;
              (state = 'stretch'), (timer = 3);
            } else state = 'go';
          }
        } else if (state === 'stretch') {
          timer -= dt;
          arms(f, -2.8 * Math.sin(Math.min(1, (3 - timer) / 0.8) * 1.4), -2.8 * Math.sin(Math.min(1, (3 - timer) / 0.8) * 1.4));
          bend(f, -0.12);
          if (timer <= 0) {
            bend(f, 0);
            arms(f, 0);
            state = 'carry';
            u = 0;
          }
        } else {
          // Back to the basket, pick it up, and she is done.
          if (!g.to(bpos.x, bpos.z + 0.8, 1.2, dt)) {
            u += dt;
            bend(f, 0.5, 0.3);
            if (u > 0.9) {
              bend(f, 0);
              f.armL.add(basket);
              basket.position.set(0.05, -0.85, 0.1);
              basket.rotation.set(0, 0, 0);
              self.done = true;
            }
          }
        }
      },
    };
    return self;
  },
};

// ---- 12. Balloon seller ----------------------------------------------------------------------------------------------

/**
 * A balloon seller stands at the edge of the path holding a bunch that bobs and
 * sways in the wind. A parent and a kid look them over; the kid buys one, the
 * seller passes the string over, and they walk off with it floating above.
 */
export const balloons: ActivityDef = {
  id: 'balloons',
  radius: 2.3,
  weight: 1.0,
  needs: ['path'],
  life: [60, 140],
  at(w, rng) {
    const l0 = onLane(w, rng);
    if (!l0) return null;
    const plot = plotOf(w);
    const k = laneOf(w, l0.x);
    const sgn = rng.chance(0.5) ? 1 : -1;
    const p = { x: l0.x, z: plot.park.laneZ(k, l0.x) + sgn * (PATH_W / 2 + 1.4) };
    return plot.pathDist(p.x, p.z) > 1.8 && w.isFree(p.x, p.z, 2.3) ? p : null;
  },
  spawn(w, x, z, rng) {
    const seller = new Strut(w, person(rng, { hatStyle: rng.pick(['hair', 'cap']), apron: 0xf4f0e8 }), x, z);
    const f = seller.f;
    seller.h = 0;
    const cols = [0xc2453f, 0xd9a23a, 0x3a8ac0, 0x3f9a5a, 0xd96a8a, 0x8a4a96, 0xe0e0e8, 0xe0772a];
    const bunch = new THREE.Group();
    bunch.position.set(0, -0.78, 0.05);
    f.armR.add(bunch);
    const count = rng.int(7, 10);
    const bals = Array.from({ length: count }, (_, i) => {
      const piv = new THREE.Group();
      const len = rng.range(1.3, 2.2);
      box(0.02, 1, 0.02, 0x2a2a2a, 0, 0, 0, piv).scale.y = len;
      box(0.34, 0.4, 0.34, cols[i % cols.length], 0, len, 0, piv);
      box(0.12, 0.1, 0.12, cols[i % cols.length], 0, len - 0.1, 0, piv);
      bunch.add(piv);
      return { piv, ph: rng.range(0, TAU), spread: (i - (count - 1) / 2) * 0.14, spreadZ: rng.range(-0.15, 0.15), len };
    });
    // A parent and a kid, looking.
    const parent = new Strut(w, person(rng), x - 2.2, z + 1.4);
    const kid = new Strut(w, person(rng, { kid: true }), x - 1.5, z + 1.0);
    parent.h = Math.atan2(x - parent.x, z - parent.z);
    kid.h = Math.atan2(x - kid.x, z - kid.z);
    const kBunch = new THREE.Group();
    kBunch.position.set(0, -0.78, 0.05);
    kid.f.armR.add(kBunch);
    let state: 'browse' | 'approach' | 'buy' | 'leave' | 'wave' = 'browse';
    let timer = rng.range(7, 12);
    let u = 0;
    let sold: (typeof bals)[number] | null = null;
    const out = { x: 0, z: 0 };
    let outSet = false;
    let kidGone = false;
    const self: Act = {
      update(dt, t) {
        // The bunch: each balloon sways with its own rhythm and leans downwind.
        const lean = 0.06 + w.gust * 0.25;
        for (const b of bals) {
          const a = b.piv.parent === bunch ? 1 : 1;
          b.piv.rotation.z = (-b.spread - lean + Math.sin(t * 1.3 + b.ph) * (0.05 + w.gust * 0.1)) * a;
          b.piv.rotation.x = b.spreadZ + Math.sin(t * 0.9 + b.ph * 2) * 0.05;
          if (b === sold) b.piv.position.multiplyScalar(Math.max(0, 1 - dt * 5));
        }
        // Keep both bunches upright whatever the arm does.
        bunch.rotation.x = -f.armR.rotation.x;
        kBunch.rotation.x = -kid.f.armR.rotation.x;
        f.armR.rotation.x = -0.35;
        seller.place();
        if (state === 'browse') {
          timer -= dt;
          // The kid looks up at the balloons, the parent chats.
          kid.f.torso.rotation.x = -0.15;
          kid.f.armL.rotation.x = Math.sin(t * 0.8) > 0.6 ? -2.4 : -0.2; // pointing
          parent.f.torso.rotation.y = Math.sin(t * 0.4) * 0.2;
          if (timer <= 0 || self.ending) (state = 'approach'), kid.f.torso.rotation.x = 0;
        } else if (state === 'approach') {
          kid.f.armL.rotation.x = -0.2;
          if (!kid.to(x - 0.9, z + 0.9, 1.1, dt)) {
            state = 'buy';
            u = 0;
            kid.h = Math.atan2(x - kid.x, z - kid.z);
            kid.place();
          }
        } else if (state === 'buy') {
          // A coin over, a string back.
          u += dt;
          kid.f.armL.rotation.x = u < 1.4 ? -1.4 : -0.2;
          f.armL.rotation.x = u < 1.4 ? -1.2 : -0.2;
          if (u > 1.4 && !sold) {
            sold = bals[Math.floor(count / 2)];
            kBunch.attach(sold.piv);
            w.sound('chime', x, z);
          }
          if (u > 2.6) {
            state = 'leave';
            kid.f.armR.rotation.x = -2.0;
          }
        } else if (state === 'leave') {
          // Off along the path with the balloon above.
          if (!outSet) {
            edgeOf(w, x - 3, z + 2, out);
            outSet = true;
          }
          kid.f.armR.rotation.x = -2.0;
          const a = kid.to(out.x, out.z, 1.3, dt);
          parent.to(out.x, out.z, 1.3, dt);
          if ((!a || !w.cam.sees(kid.x, kid.z, 2)) && !kidGone) {
            kidGone = true;
            kid.f.group.visible = parent.f.group.visible = false;
            state = 'wave';
            timer = 4;
          }
        } else {
          timer -= dt;
          f.armL.rotation.x = Math.sin(t * 7) * 0.2 - 2.4;
          if (timer <= 0) {
            f.armL.rotation.x = -0.2;
            self.done = true;
          }
        }
        if (self.ending && state === 'wave') self.done = true;
      },
    };
    return self;
  },
};

// ---- 13. Hot cider cart ---------------------------------------------------------------------------------------------------

/**
 * A little cart under a striped awning with a steaming urn. A short queue forms;
 * the vendor fills a cup for each customer in turn, who steps away and sips.
 * Packs up when the last cup is gone.
 */
export const cider: ActivityDef = {
  id: 'cider',
  radius: 3.0,
  weight: 1.2,
  packUp: true,
  life: [80, 170],
  at: (w, rng) => spotOff(w, 3.0, rng),
  spawn(w, x, z, rng) {
    const rot = rng.range(-0.25, 0.25);
    const cart = new THREE.Group();
    w.cam.place(cart, x, z);
    cart.rotation.y = rot;
    w.scene.add(cart);
    const wood = rng.pick([0x8a5a3a, 0x6a4a32, 0x3f5a3a]);
    box(2.0, 0.85, 0.9, wood, 0, 0.3, 0, cart);
    box(2.2, 0.08, 1.05, 0xa8845a, 0, 1.15, 0, cart);
    for (const sx of [-1.15, 1.15]) wheel(cart, 0.45, sx, 0.05, 0.07, 0x3a2a22);
    for (const sx of [-0.95, 0.95]) for (const sz of [-0.4, 0.4]) box(0.06, 1.45, 0.06, 0x5a3a2a, sx, 1.2, sz, cart);
    const c0 = rng.pick([0xc2453f, 0x3a6a8a, 0xd9a23a]);
    for (let i = 0; i < 6; i++) box(0.42, 0.07, 1.5, i % 2 ? 0xf0ece0 : c0, -1.05 + i * 0.42, 2.62, 0, cart);
    box(2.5, 0.12, 0.06, c0, 0, 2.5, 0.78, cart);
    box(0.55, 0.6, 0.5, 0x7a7a82, -0.5, 1.2, 0, cart); // the urn
    box(0.6, 0.08, 0.55, 0x5a5a62, -0.5, 1.8, 0, cart);
    box(0.12, 0.1, 0.3, 0x5a5a62, -0.5, 1.4, 0.4, cart); // tap
    const chalk = box(0.8, 0.5, 0.05, 0x2a3a32, 0.45, 1.25, 0.5, cart);
    chalk.rotation.x = -0.4;
    // Steam: puffs rising from the urn.
    const steam = Array.from({ length: 5 }, () => box(0.16, 0.16, 0.16, 0xf0f0f4, 0, 0, 0, cart));
    // The stack of cups on the counter.
    const stackN = rng.int(3, 4) + 1;
    const stack = Array.from({ length: stackN }, (_, i) => box(0.14, 0.14, 0.14, 0xe8e0d0, 0.55, 1.2 + i * 0.15, -0.1, cart));
    const vend = new Strut(w, person(rng, { apron: 0xf4f0e8, hatStyle: rng.pick(['cap', 'beanie']) }), 0, 0);
    const vp = loc(x, z, rot, -0.2, -0.95, { x: 0, z: 0 });
    vend.x = vp.x;
    vend.z = vp.z;
    vend.h = rot;
    vend.place();
    const n = Math.min(stackN - 1, rng.int(2, 4));
    const qpos = (i: number, out: { x: number; z: number }) => loc(x, z, rot, 0.1 + i * 0.95, 1.25 + (i % 2) * 0.12, out);
    const queue = Array.from({ length: n }, (_, i) => {
      const q = qpos(i, { x: 0, z: 0 });
      const s = new Strut(w, person(rng, { kid: i === 2 && rng.chance(0.5) }), q.x, q.z);
      s.h = rot + Math.PI;
      return { s, idx: i, sipping: 0, got: false, leaving: false, cup: null as THREE.Mesh | null, gone: false };
    });
    const cupFly = box(0.14, 0.14, 0.14, 0xe8e0d0, 0, 0, 0, w.scene);
    cupFly.visible = false;
    let serving = 0; // index into queue
    let state: 'wait' | 'pour' | 'hand' | 'tidy' = 'wait';
    let timer = 1.5;
    let u = 0;
    const out = { x: 0, z: 0 };
    const tmp = { x: 0, z: 0 };
    let tidy = 0;
    const self: Act = {
      update(dtRaw, t) {
        const dt = dtRaw * (self.ending ? 2 : 1);
        // Steam curls up from the urn.
        steam.forEach((p, i) => {
          const ph = (t * 0.45 + i / steam.length) % 1;
          p.position.set(-0.5 + Math.sin(t * 1.2 + i * 2) * 0.12 * ph, 1.95 + ph * 1.0, Math.cos(t * 0.9 + i) * 0.08);
          p.scale.setScalar(0.4 + Math.sin(ph * Math.PI) * 0.9);
        });
        // The queue shuffles up; those with a cup sip, then leave.
        let busy = false;
        for (const q of queue) {
          if (q.gone) continue;
          if (q.leaving) {
            edgeOf(w, q.s.x, q.s.z, out);
            const a = q.s.to(out.x, out.z, 1.3, dt);
            if (q.cup) q.s.f.armR.rotation.x = -1.2;
            if (!a || !w.cam.sees(q.s.x, q.s.z, 2)) (q.gone = true), (q.s.f.group.visible = false);
            continue;
          }
          // Those still waiting move up; those with a cup stand aside to sip.
          const sp = q.got ? loc(x, z, rot, -1.7 - (q.idx % 2) * 0.8, 1.5 + (q.idx % 2) * 0.3, tmp) : qpos(q.idx - serving, tmp);
          if (!q.s.to(sp.x, sp.z, 1.2, dt)) {
            q.s.h = rot + Math.PI;
            q.s.place();
          }
          if (q.got) {
            // Sip: the cup goes up to the face and down again.
            q.sipping += dt;
            q.s.f.armR.rotation.x = -0.6 - Math.max(0, Math.sin(q.sipping * 1.3)) * 1.3;
            if (q.sipping > 6.5 || self.ending) q.leaving = true;
            busy = true;
          } else busy = true;
        }
        const vf = vend.f;
        if (state === 'wait') {
          timer -= dt;
          vf.armL.rotation.x = vf.armR.rotation.x = -0.3;
          if (timer <= 0) {
            if (serving >= queue.length) (state = 'tidy'), (tidy = 3.5);
            else {
              // The next in line is at the window.
              state = 'pour';
              u = 0;
            }
          }
        } else if (state === 'pour') {
          // Fill a cup at the tap.
          u += dt;
          vf.armR.rotation.x = -1.3;
          vf.armL.rotation.x = -1.0 - Math.sin(u * 3) * 0.1;
          vf.torso.rotation.x = 0.15;
          if (u > 2.2) {
            // Take the top cup off the stack: it comes up to the vendor's hand and over.
            const top = stack[stackN - 1 - serving];
            top.visible = false;
            cupFly.visible = true;
            tmpA.set(x, 1.4, z);
            cart.localToWorld(tmpA.set(0.55, 1.4, -0.1));
            state = 'hand';
            u = 0;
          }
        } else if (state === 'hand') {
          const q = queue[serving];
          u = Math.min(1, u + dt / 0.9);
          q.s.f.group.updateWorldMatrix(true, false);
          tmpB.set(q.s.x, 1.1, q.s.z);
          arc(tmpA, tmpB, 0.3, u, cupFly.position);
          vf.armR.rotation.x = -1.6;
          q.s.f.armR.rotation.x = -1.3;
          if (u >= 1) {
            // The cup is theirs: into the hand it goes.
            cupFly.visible = false;
            const c = box(0.14, 0.14, 0.14, 0xe8e0d0, 0, -0.85, 0.1, q.s.f.armR);
            q.cup = c;
            q.got = true;
            q.sipping = 0;
            w.sound('chime', q.s.x, q.s.z);
            // Move the line up, and this one steps aside to sip.
            serving++;
            state = 'wait';
            timer = 1.2;
            vf.torso.rotation.x = 0;
          }
        } else {
          // Last cup poured: a wipe of the counter, then pack up.
          vf.armR.rotation.x = -1.0 + Math.sin(t * 5) * 0.4;
          tidy -= dt;
          if (tidy <= 0 && !queue.some((q) => !q.gone && !q.leaving && q.got && q.sipping < 3)) self.done = true;
        }
        if (self.ending && state === 'wait') self.done = true;
        void busy;
        void cupFly;
      },
    };
    return self;
  },
};

export const MORE: ActivityDef[] = [cycling, scooters, rowing, fishing, hayride, scarecrow, carving, geese, dogWalker, taichi, bulbs, balloons, cider, horseRider, swans];
