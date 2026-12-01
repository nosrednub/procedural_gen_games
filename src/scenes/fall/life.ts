// Grown-ups and animals: raking, reading, strolling the path, jogging,
// cycling, a dog chasing a leaf, picnics, ducks, a painter, a pumpkin
// barrow, an apple picker, tea at a picnic table, a squirrel, a flock of birds.
//
// Each activity is the same shape as in the winter scene: build meshes in
// spawn(), animate them in update(). Every choice comes from the `rng` passed
// in, so a seed always replays the same day in the park.
//
// Every activity has an arc: it starts, does its thing, and ends at a natural
// moment by setting `self.done` (a pile finished, a picnic packed up); the
// engine then walks the people away. If the engine asks it to wrap up early
// (`self.ending`), it finishes at the next calm moment instead.
import * as THREE from 'three';
import { RNG, lerp, smoothstep } from '../../engine/rng';
import { box, mesh, vcol } from '../../engine/kit';
import { makeDog, Walker, stride, arms, bend, arc, ball, Figure } from '../../engine/actors';
import type { ActivityDef, World } from '../../engine/world';
import { plotOf, spotOff, stepSound, sit, PathWalker, Seat, Act } from './park';
import { person, rake, umbrella, bicycle, leafPile, duck, squirrel, bird, line, LEAVES } from './folk';
import { Batch } from './props';
import { PALETTES, leafyTreeGeometry } from './trees';

const TAU = Math.PI * 2;
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();

/** World point of a local offset (lx along the side, lz forward) from a frame at (x, z) turned by rot. */
const local = (x: number, z: number, rot: number, lx: number, lz: number) => ({
  x: x + lx * Math.cos(rot) + lz * Math.sin(rot),
  z: z - lx * Math.sin(rot) + lz * Math.cos(rot),
});

// ---- Raking --------------------------------------------------------------------------

/**
 * Someone rakes leaves into a pile: short strokes from all around it, and the
 * pile grows with each one. When it's done they lean on the rake for a
 * while. Gusts slowly blow the pile apart again, so the work never ends.
 */
export const raking: ActivityDef = {
  id: 'raking',
  radius: 3.2,
  weight: 1.4,
  at: (w, rng) => spotOff(w, 3.2, rng),
  spawn(w, x, z, rng, home) {
    const f = person(rng);
    const rk = rake();
    rk.position.set(0, 0.3, 0.25);
    f.torso.add(rk);
    const pile = leafPile(rng, w, rng.range(1.0, 1.4));
    w.scene.add(pile);
    w.cam.place(pile, x, z);
    let size = rng.range(0.15, 0.5);
    const walker = new Walker(w, f, x + 2.5, z + 1, { speed: 1.1, sfx: 'leaf', home });
    let state: 'walk' | 'rake' | 'rest' = 'walk';
    let timer = 0;
    let strokes = 0;
    let rounds = rng.int(1, 2);
    const leaves = plotOf(w).park.leaves;
    const pickStand = () => {
      const a = rng.range(0, TAU);
      walker.goTo(x + Math.cos(a) * rng.range(2.0, 2.8), z + Math.sin(a) * rng.range(1.8, 2.6));
    };
    pickStand();
    const self: Act = {
      update(dt) {
        // Wind: strong gusts tear leaves off the pile, one at a time.
        if (w.gust > 0.6 && size > 0.3 && rng.chance(dt * w.gust * 3)) {
          size -= 0.004;
          leaves?.fling(x, size * 0.5, z, 1, 0.5, LEAVES);
        }
        pile.scale.set(size, size, size);
        if (state === 'walk') {
          arms(f, -0.7, -0.5);
          if (self.ending) self.done = true;
          if (!walker.update(dt)) {
            walker.face(x, z);
            state = 'rake';
            strokes = rng.int(3, 5);
            timer = 0;
          }
          return;
        }
        if (state === 'rest') {
          // Leaning on the rake: upright, rake standing in front.
          rk.rotation.x = 0.1;
          bend(f, 0.05);
          if ((timer -= dt) <= 0 && (--rounds <= 0 || self.ending)) self.done = true; // done for the day
          else if (timer <= 0 && size < 0.75) {
            state = 'walk';
            pickStand();
          } else if (timer <= 0) timer = 5;
          return;
        }
        // A stroke: reach out, then pull back toward the pile (1.4 s each).
        timer += dt;
        const u = (timer % 1.4) / 1.4;
        const pull = u < 0.35 ? u / 0.35 : 1 - (u - 0.35) / 0.65;
        rk.rotation.x = 0.62 + pull * 0.12;
        rk.position.z = 0.1 + pull * 0.45;
        bend(f, 0.25 + pull * 0.15);
        arms(f, -0.7 - pull * 0.4, -0.5 - pull * 0.4);
        if (timer >= 1.4) {
          timer = 0;
          strokes--;
          size = Math.min(1, size + 0.05);
          w.sound('swish', walker.x, walker.z);
          // The strip between rake and pile is cleared: those leaves are in the pile now.
          for (let k = 0; k < 3; k++) leaves?.clear(lerp(walker.x + walker.hx * 1.8, x, k / 3), lerp(walker.z + walker.hz * 1.8, z, k / 3), 0.45);
          if (size >= 1) {
            state = 'rest';
            timer = rng.range(14, 30);
            w.cue('finish', x, z);
          } else if (strokes <= 0) {
            state = 'walk';
            pickStand();
          }
        }
      },
    };
    return self;
  },
};

// ---- On a bench ------------------------------------------------------------------------

/**
 * Pick a free seat and remember it for spawn(). The activity's own spot is a
 * free patch of lawn `ahead` of the seat (the director needs a free spot to
 * bring people in); spawn() then sits them on the seat itself.
 */
function takeSeat(w: World, rng: RNG, list: (p: ReturnType<typeof plotOf>) => Seat[], ahead: number) {
  const plot = plotOf(w);
  const s = plot.freeSeat(list(plot), rng);
  if (!s) return null;
  seats.set(w, s);
  return local(s.x, s.z, s.rot, 0, ahead);
}
const seats = new WeakMap<World, Seat>();

/** Someone reading on a bench: turns a page now and then, looks up at the trees. */
export const reader: ActivityDef = {
  id: 'reader',
  radius: 0.1,
  max: 2,
  needs: ['bench'],
  at: (w, rng) => takeSeat(w, rng, (p) => p.seats, 1.7),
  spawn(w, _x, _z, rng) {
    const s = seats.get(w)!;
    const f = person(rng, { scale: rng.range(0.95, 1.05) });
    w.scene.add(f.group);
    // Sitting is re-applied every frame: the director may have walked them in.
    const pose = () => {
      w.cam.place(f.group, s.x, s.z, sit(f, 0.58));
      f.group.rotation.y = s.rot;
    };
    pose();
    const book = box(0.46, 0.06, 0.34, rng.pick([0x7a2a2a, 0x2f4a6a, 0x3f5a3a, 0xd9a23a, 0xe8e0d0]), 0, 0.42, 0.42, f.torso);
    book.rotation.x = -0.6;
    arms(f, -1.1);
    if (rng.chance(0.5)) {
      // A flask on the bench beside them.
      const cup = box(0.14, 0.3, 0.14, rng.pick([0xc2453f, 0x3a6a7a, 0xd8d0c0]), 0, 0, 0);
      w.scene.add(cup);
      const side = local(s.x, s.z, s.rot, rng.chance(0.5) ? 0.55 : -0.55, -0.1);
      w.cam.place(cup, side.x, side.z, 0.58);
    }
    let next = rng.range(6, 14);
    let look = 0;
    let stay = rng.range(45, 130);
    const self: Act = {
      update(dt) {
        pose();
        if ((stay -= dt) <= 0 || self.ending) {
          // Close the book, tuck it away, free the seat.
          book.visible = false;
          self.done = true;
          return;
        }
        next -= dt;
        if (next <= 0) {
          next = rng.range(7, 16);
          if (rng.chance(0.3)) look = rng.range(2.5, 5); // look up from the page
          else book.rotation.z = 0.25; // page turn
        }
        book.rotation.z *= 1 - Math.min(1, dt * 3);
        look = Math.max(0, look - dt);
        f.torso.rotation.x = lerp(f.torso.rotation.x, look > 0 ? -0.12 : 0.18, Math.min(1, dt * 2));
      },
    };
    s.by = self;
    return self;
  },
};

// ---- On the path -------------------------------------------------------------------------

/** Pick a point where a lane crosses this chunk. */
const onLane = (w: World, rng: RNG) => {
  const plot = plotOf(w);
  if (!plot.lanes.length) return null;
  const l = plot.lanes[rng.int(0, plot.lanes.length - 1)];
  return { x: l.x, z: plot.park.laneZ(l.k, l.x) };
};
const laneOf = (w: World, x: number) => plotOf(w).lanes.find((l) => Math.abs(l.x - x) < 0.01)!.k;

/**
 * People out for a walk along the path: alone, as a couple side by side,
 * with a dog on a lead, or under an umbrella when it drizzles.
 */
export const pathWalk: ActivityDef = {
  id: 'path-walk',
  radius: 0.1,
  max: 2,
  weight: 2.5,
  needs: ['path'],
  at: onLane,
  spawn(w, x, _z, rng) {
    const k = laneOf(w, x);
    const rain = plotOf(w).park.rain && rng.chance(0.75);
    const kind = rng.pick(['solo', 'couple', 'couple', 'dog']);
    const f = person(rng, { scale: rng.chance(0.2) ? 0.72 : 1 });
    const pw = new PathWalker(w, f, null, k, x, rng.range(1.1, 1.6), { stride: 0.55, side: kind === 'couple' ? 0.45 : 0.75 });
    let mate: Figure | null = null;
    let dog: Figure | null = null;
    let lead: ReturnType<typeof line> | null = null;
    if (kind === 'couple') {
      mate = person(rng);
      w.scene.add(mate.group);
    } else if (kind === 'dog') {
      dog = makeDog(rng);
      w.scene.add(dog.group);
      lead = line(w, 0x3a2a2a);
    }
    const umb = rain ? umbrella(rng) : null;
    if (umb) {
      umb.position.set(0.25, 0.55, 0.15);
      f.torso.add(umb);
    }
    let dogPhase = 0;
    const self: Act = {
      update(dt) {
        pw.update(dt);
        // Once they've turned back (off screen) the walk is over.
        if (pw.turns >= 1 || self.ending) self.done = true;
        if (umb) f.armR.rotation.x = -0.9;
        if (mate) {
          // The partner walks at their right hand, in step.
          w.cam.place(mate.group, pw.x - pw.hz * 0.75, pw.z + pw.hx * 0.75);
          mate.group.rotation.y = f.group.rotation.y;
          stride(mate, -f.legL.rotation.x);
          mate.armL.rotation.x = -0.3; // hand in hand-ish
        }
        if (dog && lead) {
          // The dog trots a little ahead and to the left, sniffing along.
          const dx = pw.x + pw.hx * 1.3 + pw.hz * 0.7;
          const dz = pw.z + pw.hz * 1.3 - pw.hx * 0.7;
          dogPhase += pw.waiting ? 0 : dt * 9;
          w.cam.place(dog.group, dx, dz);
          dog.group.rotation.y = f.group.rotation.y;
          stride(dog, Math.sin(dogPhase) * 0.6);
          lead.set(f.group.position.x + pw.hz * 0.3, 1.0, f.group.position.z - pw.hx * 0.3, dog.group.position.x, 0.6, dog.group.position.z);
        }
        if (self.done && lead) lead.line.visible = false;
      },
    };
    return self;
  },
};

/** A jogger in bright kit: longer stride, arms bent, back and forth along the path. */
export const jogger: ActivityDef = {
  id: 'jogger',
  radius: 0.1,
  needs: ['path'],
  at: onLane,
  spawn(w, x, _z, rng) {
    const f = person(rng, { coat: rng.pick([0xd94a6a, 0x3aa0c0, 0xe0e0e8, 0x7ac04a]), hatStyle: rng.pick(['cap', 'hair']), scarf: null });
    const pw = new PathWalker(w, f, null, laneOf(w, x), x, rng.range(2.6, 3.1), { stride: 0.95, side: 0.6, range: 90 });
    const laps = rng.int(1, 2);
    const self: Act = {
      update(dt) {
        pw.update(dt);
        if (pw.turns >= laps || self.ending) self.done = true;
        f.armL.rotation.x = -0.9 + f.armL.rotation.x * 0.6;
        f.armR.rotation.x = -0.9 + f.armR.rotation.x * 0.6;
        f.torso.rotation.x = 0.12;
      },
    };
    return self;
  },
};

/** A cyclist, gently, with a bell when someone's in the way. */
export const cyclist: ActivityDef = {
  id: 'cyclist',
  radius: 0.1,
  needs: ['path'],
  at: onLane,
  spawn(w, x, _z, rng) {
    const rider = person(rng, { hatStyle: rng.pick(['cap', 'hair', 'beanie']) });
    const bike = bicycle(rng, rider);
    const pw = new PathWalker(w, null, bike, laneOf(w, x), x, rng.range(3.4, 4.4), { side: 0.9, range: 110, sfx: false });
    let bell = 0;
    const self: Act = {
      update(dt, t) {
        pw.update(dt);
        if (pw.turns >= 1 || self.ending) self.done = true;
        const a = pw.walked * 2.2;
        rider.legL.rotation.x = -1.2 + Math.sin(a) * 0.5;
        rider.legR.rotation.x = -1.2 - Math.sin(a) * 0.5;
        if (pw.slowed && t - bell > 8) {
          bell = t;
          w.sound('chime', pw.x, pw.z);
        }
      },
    };
    return self;
  },
};

// ---- A dog and a leaf ----------------------------------------------------------------------

/** A dog chases a leaf tumbling in the breeze, pounces, and the leaf blows off again. */
export const dogLeaf: ActivityDef = {
  id: 'dog-leaf',
  radius: 4,
  at: (w, rng) => spotOff(w, 4, rng),
  spawn(w, x, z, rng, home) {
    const owner = new Walker(w, person(rng), x - 1.5, z + 1, { speed: 1.2, sfx: 'leaf', home });
    const dog = new Walker(w, makeDog(rng), x, z, { speed: 3.2, stride: 0.4, sfx: 'paw', prints: 0.5, home });
    const leaf = box(0.22, 0.04, 0.16, rng.pick(LEAVES), 0, 0, 0);
    w.scene.add(leaf);
    let lx = x + 1;
    let lz = z;
    let ly = 0;
    let vy = 0;
    let rest = 0;
    let pounce = 0;
    let ownerPause = 3;
    let left = rng.range(40, 90);
    const self: Act = {
      update(dt, t) {
        if (((left -= dt) <= 0 || self.ending) && pounce <= 0) {
          leaf.visible = false; // it blew away for good
          self.done = true;
          return;
        }
        // The leaf skitters downwind in little hops; it wraps back if it gets far.
        if (rest > 0) rest -= dt;
        else {
          lx += (0.5 + w.gust * 2.2) * dt;
          lz += Math.sin(t * 0.9) * 0.6 * dt;
          if (ly <= 0 && rng.chance(dt * 1.5)) vy = rng.range(1, 2.4);
        }
        vy -= 6 * dt;
        ly = Math.max(0, ly + vy * dt);
        if (Math.hypot(lx - x, lz - z) > 5.5 || !w.isFree(lx, lz, 0.1) && Math.hypot(lx - x, lz - z) > 1) {
          lx = x - rng.range(2, 4);
          lz = z + rng.range(-2, 2);
        }
        w.cam.place(leaf, lx, lz, ly + 0.03);
        leaf.rotation.y = t * 2;
        leaf.rotation.x = ly > 0 ? t * 5 : 0;
        // The dog goes for it; close enough, it pounces and the leaf flies up.
        if (pounce > 0) {
          pounce -= dt;
          dog.place(Math.sin((1 - pounce / 0.5) * Math.PI) * 0.6);
        } else {
          dog.goTo(lx, lz);
          dog.update(dt);
          if (Math.hypot(dog.x - lx, dog.z - lz) < 0.7) {
            pounce = 0.5;
            vy = 3;
            lx += rng.range(0.6, 1.6);
            rest = rng.range(0, 1.2);
            w.sound('leaf', lx, lz);
          }
        }
        // The owner strolls a little and watches.
        if (ownerPause > 0) {
          ownerPause -= dt;
          owner.face(dog.x, dog.z);
          if (ownerPause <= 0) {
            const a = rng.range(0, TAU);
            owner.goTo(x + Math.cos(a) * 3, z + Math.sin(a) * 2.5);
          }
        } else if (!owner.update(dt)) ownerPause = rng.range(4, 9);
      },
    };
    return self;
  },
};

// ---- Picnic on a blanket -------------------------------------------------------------------------

/** A checked blanket, a basket, two or three people sitting: eating, leaning back, chatting. */
export const picnic: ActivityDef = {
  id: 'picnic',
  radius: 2.6,
  at: (w, rng) => spotOff(w, 2.6, rng),
  spawn(w, x, z, rng) {
    const rot = rng.range(-0.5, 0.5);
    const [ca, cb] = rng.pick([[0xc2453f, 0xeee8d8], [0x2f4a6a, 0xd8d0c0], [0x3f7a4a, 0xe8d070], [0x7a2a5a, 0xe8c8a0]]);
    const b = new Batch().frame(x, 0, z, rot);
    for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) b.box(0.5, 0.03, 0.5, (i + j) % 2 ? ca : cb, -1 + i * 0.5, 0, -0.75 + j * 0.5);
    b.box(0.6, 0.4, 0.4, 0x9a6a3a, 0.5, 0, -0.3).box(0.6, 0.06, 0.06, 0x6a4a2a, 0.5, 0.55, -0.3);
    for (let n = rng.int(2, 3); n > 0; n--) b.box(0.3, 0.05, 0.3, rng.pick([0xe8e8e8, 0xe0a040, 0xc2453f]), rng.range(-0.8, 0.2), 0.03, rng.range(-0.4, 0.4));
    const blanket = b.build(w.scene)!;
    // People sit around the edge, facing the middle.
    const spots: [number, number][] = rng.pick([[[-1.4, 0], [0.2, 1.1]], [[-1.4, 0.1], [0.2, 1.1], [1.5, 0.3]], [[0, 1.1], [-1.4, -0.1]]]);
    const folk = spots.map(([lx, lz], i) => {
      const f = person(rng, { kid: i === 2 || rng.chance(0.2) });
      const p = local(x, z, rot, lx, lz);
      w.scene.add(f.group);
      w.cam.place(f.group, p.x, p.z, sit(f, 0.12));
      f.group.rotation.y = Math.atan2(x - p.x, z - p.z);
      return { f, p, mode: 0, timer: rng.range(1, 6) };
    });
    let left = rng.range(60, 140);
    const self: Act = {
      update(dt, t) {
        if ((left -= dt) <= 0 || self.ending) {
          // Pack up: the blanket is folded into the basket, and off they go.
          blanket.visible = false;
          for (const p of folk) p.f.torso.rotation.set(0, 0, 0);
          w.cue('finish', x, z);
          self.done = true;
          return;
        }
        for (const p of folk) {
          w.cam.place(p.f.group, p.p.x, p.p.z, sit(p.f, 0.12));
          p.f.group.rotation.y = Math.atan2(x - p.p.x, z - p.p.z);
          p.timer -= dt;
          if (p.timer <= 0) {
            p.mode = rng.int(0, 3); // 0 sit, 1 eat, 2 lean back, 3 look around
            p.timer = rng.range(4, 10);
          }
          const f = p.f;
          const eat = p.mode === 1 ? Math.max(0, Math.sin(t * 2.2)) : 0;
          f.armR.rotation.x = lerp(f.armR.rotation.x, p.mode === 2 ? 0.7 : -0.5 - eat * 1.6, Math.min(1, dt * 4));
          f.armL.rotation.x = lerp(f.armL.rotation.x, p.mode === 2 ? 0.7 : -0.4, Math.min(1, dt * 4));
          f.torso.rotation.x = lerp(f.torso.rotation.x, p.mode === 2 ? -0.35 : 0.05, Math.min(1, dt * 2));
          f.torso.rotation.y = p.mode === 3 ? Math.sin(t * 0.7) * 0.5 : f.torso.rotation.y * 0.95;
        }
      },
    };
    return self;
  },
};

// ---- Ducks -----------------------------------------------------------------------------------

/**
 * Ducks paddling on a pond (sometimes a mother with ducklings in a row),
 * leaving pale wakes. Often someone stands at the bank or on the jetty
 * tossing crumbs, and the ducks drift over to each one.
 */
export const ducks: ActivityDef = {
  id: 'ducks',
  radius: 0.1,
  weight: 2,
  needs: ['pond'],
  // A spot on the near bank (the pond itself is blocked); spawn() finds the pond.
  at: (w) => ({ x: w.places.pond.x, z: w.places.pond.z + w.places.pond.rz * 1.45 }),
  spawn(w, _x, _z, rng) {
    const pond = w.places.pond;
    const inside = (k: number) => {
      const a = rng.range(0, TAU);
      const r = Math.sqrt(rng.next()) * k;
      return { x: pond.x + Math.cos(a) * pond.rx * r, z: pond.z + Math.sin(a) * pond.rz * r };
    };
    type D = { g: THREE.Group; x: number; z: number; tx: number; tz: number; h: number; lead: D | null; wake: number };
    const list: D[] = [];
    const add = (lead: D | null, scale = 1) => {
      const g = duck(rng);
      g.scale.setScalar(scale);
      w.scene.add(g);
      const p = inside(0.6);
      const d: D = { g, x: p.x, z: p.z, tx: p.x, tz: p.z, h: rng.range(0, TAU), lead, wake: rng.next() };
      list.push(d);
      return d;
    };
    for (let n = rng.int(2, 4); n > 0; n--) add(null);
    if (rng.chance(0.35)) {
      let lead = list[0];
      for (let n = rng.int(2, 4); n > 0; n--) lead = add(lead, 0.5);
    }
    // The feeder: on the jetty if there is one, else on the near bank.
    let feeder: Figure | null = null;
    let fx = 0;
    let fz = 0;
    if (rng.chance(0.65)) {
      const j = w.places.jetty;
      if (j && rng.chance(0.7)) {
        fx = j.x - Math.sin(j.rx) * 2;
        fz = j.z - Math.cos(j.rx) * 2;
      } else {
        const th = rng.range(0.5, Math.PI - 0.5);
        fx = pond.x + Math.cos(th) * pond.rx * 1.22;
        fz = pond.z + Math.sin(th) * pond.rz * 1.3;
      }
      feeder = person(rng, { scale: rng.chance(0.3) ? 0.7 : 1 });
      w.scene.add(feeder.group);
      w.cam.place(feeder.group, fx, fz);
      feeder.group.rotation.y = Math.atan2(pond.x - fx, pond.z - fz);
    }
    const crumb = ball(0xe8d8a8, 0.12);
    crumb.visible = false;
    w.scene.add(crumb);
    let toss = rng.range(2, 5);
    let fly = -1;
    let tosses = rng.int(6, 12); // a bag of crumbs lasts so long
    let left = rng.range(90, 180);
    const self: Act = {
      update(dt, t) {
        // The end: crumbs gone (or the ducks have had their fill); everyone moves on.
        if (fly < 0 && ((feeder && tosses <= 0) || (left -= dt) <= 0 || self.ending)) self.done = true;
        // Feeding: wind up, toss, the crumb arcs out, the ducks turn toward it.
        if (feeder) {
          toss -= dt;
          feeder.armR.rotation.x = toss < 0.5 && toss > 0 ? -0.4 - (0.5 - toss) * 3.6 : lerp(feeder.armR.rotation.x, -0.2, Math.min(1, dt * 3));
          if (toss <= 0 && tosses > 0) {
            tosses--;
            toss = rng.range(4, 9);
            fly = 0;
            const p = inside(0.55);
            tmpA.set(fx, 1.2, fz);
            tmpB.set(lerp(fx, p.x, 0.7), 0.05, lerp(fz, p.z, 0.7));
            crumb.visible = true;
          }
          if (fly >= 0) {
            fly += dt / 0.9;
            arc(tmpA, tmpB, 1.4, Math.min(1, fly), tmpC);
            crumb.position.copy(tmpC);
            if (fly >= 1) {
              fly = -1;
              crumb.visible = false;
              w.stamp(tmpB.x, tmpB.z, 0.8, 4);
              for (const d of list) if (!d.lead && rng.chance(0.8)) {
                d.tx = tmpB.x + rng.range(-0.6, 0.6);
                d.tz = tmpB.z + rng.range(-0.4, 0.4);
              }
            }
          }
        }
        for (const d of list) {
          if (d.lead) {
            // Ducklings follow the one in front at a fixed gap.
            d.tx = d.lead.x - Math.sin(d.lead.h) * 0.5;
            d.tz = d.lead.z - Math.cos(d.lead.h) * 0.5;
          } else if (Math.hypot(d.tx - d.x, d.tz - d.z) < 0.3 && rng.chance(dt * 0.2)) {
            const p = inside(0.7);
            d.tx = p.x;
            d.tz = p.z;
          }
          const dx = d.tx - d.x;
          const dz = d.tz - d.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.15) {
            // Turn gradually toward the target, then paddle forward.
            let dh = Math.atan2(dx, dz) - d.h;
            dh = Math.atan2(Math.sin(dh), Math.cos(dh));
            d.h += dh * Math.min(1, dt * 1.5);
            const v = Math.min(dist, (d.lead ? 0.9 : 0.55) * dt);
            d.x += Math.sin(d.h) * v;
            d.z += Math.cos(d.h) * v;
            d.wake += dt;
            if (d.wake > 0.35) {
              d.wake = 0;
              w.stamp(d.x - Math.sin(d.h) * 0.4, d.z - Math.cos(d.h) * 0.4, 0.6, 1);
            }
          }
          w.cam.place(d.g, d.x, d.z, Math.sin(t * 2 + d.wake * 3) * 0.03);
          d.g.rotation.y = d.h;
        }
      },
    };
    return self;
  },
};

// ---- Painter at an easel ------------------------------------------------------------------------

/** A painter at an easel; dabs of colour build up a little autumn landscape on the canvas. */
export const painter: ActivityDef = {
  id: 'painter',
  radius: 2,
  at: (w, rng) => spotOff(w, 2, rng),
  spawn(w, x, z, rng) {
    const easel = new THREE.Group();
    const wood = rng.pick([0x8a6a4a, 0x6a4a32]);
    box(0.08, 1.6, 0.08, wood, -0.4, 0, 0.1, easel).rotation.z = -0.08;
    box(0.08, 1.6, 0.08, wood, 0.4, 0, 0.1, easel).rotation.z = 0.08;
    box(0.08, 1.6, 0.08, wood, 0, 0, -0.45, easel).rotation.x = 0.3;
    const canvas = new THREE.Group();
    canvas.position.set(0, 1.25, 0.15);
    canvas.rotation.x = -0.35; // leaning back, so its face turns up toward us
    box(1.1, 0.85, 0.05, 0xf2eee4, 0, -0.42, 0, canvas);
    easel.add(canvas);
    w.scene.add(easel);
    w.cam.place(easel, x, z - 0.6);
    // Dabs: sky at the top, a row of trees in the middle, grass at the bottom.
    const dabs: THREE.Mesh[] = [];
    const skyC = rng.pick([0x9ac0d8, 0xe8b890, 0xb8c8d8]);
    for (let i = 0; i < 30; i++) {
      const v = rng.next();
      const c = v > 0.66 ? skyC : v > 0.3 ? rng.pick(LEAVES) : rng.pick([0x7a8a3a, 0x9a9a4a, 0x6a5a3a]);
      const d = box(0.13, 0.12, 0.03, c, rng.range(-0.45, 0.45), -0.42 + (v - 0.5) * 0.72, 0.04, canvas);
      d.visible = false;
      dabs.push(d);
    }
    const f = person(rng, { hatStyle: rng.pick(['hair', 'beanie', 'cap']) });
    w.scene.add(f.group);
    w.cam.place(f.group, x + 0.7, z + 0.5);
    f.group.rotation.y = Math.PI + 0.35;
    box(0.3, 0.04, 0.22, 0xc8a878, 0, -0.68, 0.1, f.armL); // palette
    f.armL.rotation.x = -0.6;
    let shown = 0;
    let next = 1;
    let admire = 0;
    const self: Act = {
      update(dt, t) {
        if (admire > 0 || self.ending) {
          admire -= dt;
          f.armR.rotation.x = lerp(f.armR.rotation.x, 0, Math.min(1, dt * 3));
          f.torso.rotation.x = -0.08;
          if (admire <= 0) {
            easel.visible = false; // folded up and carried home under an arm
            arms(f, 0);
            self.done = true;
          }
          return;
        }
        // Dab: the arm reaches in, a short quick tap, then a step back to look.
        next -= dt;
        f.armR.rotation.x = -1.3 + Math.sin(t * 7) * 0.08 * (next < 0.6 ? 1 : 0);
        f.torso.rotation.x = 0.12;
        if (next <= 0) {
          next = rng.range(1.2, 3);
          dabs[shown++].visible = true;
          if (shown === dabs.length) {
            admire = rng.range(10, 18);
            w.cue('finish', x, z);
          }
        }
      },
    };
    return self;
  },
};

// ---- A wheelbarrow of pumpkins -------------------------------------------------------------------------

/** Someone wheels pumpkins from a patch to a little stall and sets them out one by one. */
export const barrow: ActivityDef = {
  id: 'barrow',
  radius: 1.2,
  at: (w, rng) => spotOff(w, 1.5, rng),
  spawn(w, x, z, rng, home) {
    let dst = spotOff(w, 1.2, rng) ?? { x: x + 8, z };
    if (Math.hypot(dst.x - x, dst.z - z) < 6) dst = { x: x + (dst.x > x ? 8 : -8), z: dst.z };
    w.block(dst.x, dst.z, 1.1, 0.6);
    // The stall: a low crate table with room for five pumpkins.
    const stall = new THREE.Group();
    box(2.2, 0.5, 0.8, rng.pick([0x9a7a52, 0x8a6a4a]), 0, 0, 0, stall);
    w.scene.add(stall);
    w.cam.place(stall, dst.x, dst.z);
    const pumpkin = (s: number) => {
      const m = box(0.42 * s, 0.32 * s, 0.42 * s, rng.pick([0xe0772a, 0xd8652a, 0xeb8a30]), 0, 0, 0);
      box(0.06, 0.12, 0.06, 0x4a6a2a, 0, 0.32 * s, 0, m).position.y = 0.16 * s + 0.04;
      return m;
    };
    const shelf = Array.from({ length: 5 }, (_, i) => {
      const m = pumpkin(rng.range(0.9, 1.15));
      m.position.set(-0.8 + i * 0.4, 0.66, 0);
      m.visible = false;
      stall.add(m);
      return m;
    });
    // The barrow: tray, wheel at the front, two handles back to the hands.
    const bw = new THREE.Group();
    const tray = rng.pick([0x3f7a4a, 0xc2453f, 0x3a6a8a]);
    box(0.8, 0.32, 1.0, tray, 0, 0.32, 0.1, bw);
    box(0.14, 0.48, 0.48, 0x2a2a2a, 0, 0, 0.75, bw);
    box(0.06, 0.06, 1.1, 0x6a4a2a, -0.32, 0.55, -0.7, bw);
    box(0.06, 0.06, 1.1, 0x6a4a2a, 0.32, 0.55, -0.7, bw);
    const load = Array.from({ length: 5 }, (_, i) => {
      const m = pumpkin(0.8);
      m.position.set((i % 2) * 0.34 - 0.17, 0.62 + Math.floor(i / 2) * 0.1, -0.2 + Math.floor(i / 2) * 0.28);
      bw.add(m);
      return m;
    });
    w.scene.add(bw);
    const f = person(rng, { hatStyle: rng.pick(['cap', 'hair', 'beanie']) });
    const walker = new Walker(w, f, x, z, { speed: 1.0, stride: 0.5, sfx: 'leaf', home });
    let state: 'go' | 'unload' | 'back' | 'load' = 'go';
    let timer = 0;
    let n = 0;
    walker.goTo(dst.x, dst.z + 1.6);
    const self: Act = {
      update(dt) {
        if (state === 'go' || state === 'back') {
          stepSound(w, walker);
          arms(f, -0.45);
          if (self.ending) self.done = true;
          if (!walker.update(dt)) {
            if (state === 'back') {
              // The barrow parked back at the patch: that's the day's delivery done.
              arms(f, 0);
              self.done = true;
              return;
            }
            if (state === 'go') {
              walker.face(dst.x, dst.z);
              state = 'unload';
              shelf.forEach((m) => (m.visible = false)); // yesterday's all sold
            } else state = 'load';
            timer = 0;
            n = 0;
          }
        } else {
          // Lift one pumpkin every 1.4 s: a bend down, a straighten up.
          timer += dt;
          bend(f, Math.sin(Math.min(1, timer / 1.4) * Math.PI) * 0.5);
          arms(f, -0.8);
          if (timer >= 1.4) {
            timer = 0;
            if (state === 'unload') {
              load[n].visible = false;
              shelf[n].visible = true;
              w.sound('wood', dst.x, dst.z);
            } else load[n].visible = true;
            if (++n === 5) {
              if (state === 'unload') {
                w.cue('finish', dst.x, dst.z);
                walker.goTo(x, z);
                state = 'back';
              } else {
                walker.goTo(dst.x, dst.z + 1.6);
                state = 'go';
              }
              bend(f, 0);
            }
          }
        }
        // The barrow rides in front of the hands.
        w.cam.place(bw, walker.x + walker.hx * 1.25, walker.z + walker.hz * 1.25);
        bw.rotation.y = Math.atan2(walker.hx, walker.hz);
      },
    };
    return self;
  },
};

// ---- Apple picking ------------------------------------------------------------------------------

/** An apple tree with a ladder: someone climbs, picks, fills a basket; the tree slowly fruits again. */
export const apples: ActivityDef = {
  id: 'apples',
  radius: 2.6,
  at: (w, rng) => spotOff(w, 2.6, rng),
  spawn(w, x, z, rng, home) {
    const h = rng.range(5, 6.2);
    const tree = mesh(leafyTreeGeometry(rng, w.noise, { height: h, shape: 'round', palette: rng.chance(0.5) ? PALETTES.green : PALETTES.gold, accent: PALETTES.gold, fullness: 0.95, bark: 0x5a4032 }), vcol);
    w.scene.add(tree);
    w.cam.place(tree, x, z);
    // Apples on the near side of the crown, where we can see them.
    const fruit = Array.from({ length: 12 }, () => {
      const a = rng.range(0.2, Math.PI - 0.2);
      const y = h * rng.range(0.5, 0.85);
      const m = box(0.3, 0.3, 0.3, rng.pick([0xd8302a, 0xe8402a, 0xc82a2a]), x + Math.cos(a) * h * 0.32, y, z + Math.sin(a) * h * 0.3);
      w.scene.add(m);
      return m;
    });
    const ladder = new THREE.Group();
    for (const s of [-0.3, 0.3]) box(0.08, 3.0, 0.08, 0x9a7a52, s, 0, 0, ladder);
    for (let i = 0; i < 6; i++) box(0.6, 0.06, 0.06, 0x9a7a52, 0, 0.3 + i * 0.48, 0, ladder);
    ladder.rotation.x = -0.32; // leaning in against the crown
    w.scene.add(ladder);
    const lx = x + 0.4;
    const lz = z + 1.5;
    w.cam.place(ladder, lx, lz);
    const basket = box(0.6, 0.4, 0.45, 0x9a6a3a, 0, 0, 0);
    w.scene.add(basket);
    w.cam.place(basket, lx + 1.1, lz + 0.4);
    const inBasket = Array.from({ length: 6 }, (_, i) => {
      const m = box(0.18, 0.18, 0.18, 0xc8302a, -0.15 + (i % 3) * 0.15, 0.36, i < 3 ? -0.08 : 0.08, basket);
      m.visible = false;
      return m;
    });
    const f = person(rng, { hatStyle: rng.pick(['cap', 'hair']) });
    const walker = new Walker(w, f, lx + 2, lz + 1.4, { speed: 1.1, sfx: 'leaf', home });
    let state: 'walk' | 'up' | 'pick' | 'down' | 'tip' = 'walk';
    let y = 0;
    let held = 0;
    let timer = 0;
    let picked = 0;
    let regrow = 20;
    let trips = rng.int(2, 4);
    walker.goTo(lx, lz + 0.6);
    const self: Act = {
      update(dt) {
        // Fruit slowly comes back while nobody is up the ladder.
        if (state === 'walk' && (regrow -= dt) <= 0) {
          regrow = 20;
          const m = fruit.find((a) => !a.visible);
          if (m) m.visible = true;
        }
        if (state === 'walk') {
          if (self.ending) self.done = true;
          if (!walker.update(dt)) {
            walker.face(lx, lz - 1);
            state = fruit.some((a) => a.visible) ? 'up' : 'tip';
            timer = 4;
          }
          return;
        }
        if (state === 'up' || state === 'down') {
          // Climb: legs alternate, the body slides along the leaning ladder.
          y = Math.max(0, Math.min(1.7, y + (state === 'up' ? dt : -dt) * 0.7));
          stride(f, Math.sin(y * 9) * 0.5);
          arms(f, -2.2 + Math.sin(y * 9) * 0.3);
          w.cam.place(f.group, lx, lz + 0.55 - y * 0.33, y);
          if (state === 'up' && y >= 1.7) {
            state = 'pick';
            timer = 0;
          }
          if (state === 'down' && y <= 0) {
            // Back on the ground: turn to the basket and tip the apples in.
            walker.face(lx + 1.1, lz + 0.4);
            state = 'tip';
            timer = 1.5;
          }
          return;
        }
        if (state === 'pick') {
          timer += dt;
          f.armR.rotation.x = -2.6 + Math.sin(timer * 4) * 0.2;
          f.armL.rotation.x = -2.2;
          if (timer > 2) {
            timer = 0;
            const m = fruit.find((a) => a.visible);
            if (m) {
              m.visible = false;
              held++;
              w.sound('leaf', lx, lz);
            }
            if (!m || held >= 3) state = 'down';
          }
          return;
        }
        // Tip the apples into the basket (or just stand by the empty tree).
        stride(f, 0);
        bend(f, 0.4);
        if ((timer -= dt) <= 0) {
          bend(f, 0);
          picked = Math.min(6, picked + held);
          held = 0;
          inBasket.forEach((m, i) => (m.visible = i < picked));
          if (!fruit.some((a) => a.visible) || --trips <= 0 || self.ending) {
            // Basket full (or the tree bare): carry it home.
            w.cue('finish', x, z);
            basket.visible = false;
            ladder.visible = false; // carried home with the basket
            self.done = true;
            return;
          }
          walker.goTo(lx, lz + 0.6);
          state = 'walk';
        }
      },
    };
    return self;
  },
};

// ---- Tea at a picnic table ---------------------------------------------------------------------

/** One person waits at a picnic table with two mugs; a friend walks over and joins them. */
export const tea: ActivityDef = {
  id: 'tea',
  radius: 0.1,
  needs: ['table'],
  at: (w, rng) => takeSeat(w, rng, (p) => p.tables, 2.6),
  spawn(w, _x, _z, rng) {
    const s = seats.get(w)!;
    const { x, z } = s;
    const seatAt = (side: number) => local(x, z, s.rot, rng.range(-0.6, 0.6), side * 0.85);
    const a = person(rng);
    const pa = seatAt(1);
    w.scene.add(a.group);
    w.cam.place(a.group, pa.x, pa.z, sit(a, 0.53));
    a.group.rotation.y = s.rot + Math.PI;
    for (const side of [0.3, -0.3]) {
      const m = local(x, z, s.rot, rng.range(-0.4, 0.4), side);
      const mug = box(0.14, 0.18, 0.14, rng.pick([0xe8e8e8, 0xc2453f, 0x2f4a6a]), 0, 0, 0);
      w.scene.add(mug);
      w.cam.place(mug, m.x, m.z, 0.83);
    }
    // The friend arrives from somewhere in the chunk.
    const b = person(rng);
    const pb = seatAt(-1);
    const from = w.spot(1, rng) ?? { x: x + 8, z: z + 4 };
    const out = local(x, z, s.rot, pb.x - x > 0 ? 1.6 : -1.6, -1.9);
    const walker = new Walker(w, b, from.x, from.z, { speed: 1.2, sfx: 'leaf' });
    walker.goTo(out.x, out.z);
    let state: 'arrive' | 'slide' | 'sit' = 'arrive';
    let u = 0;
    let left = rng.range(40, 100);
    const self: Act = {
      update(dt, t) {
        if (state !== 'slide' && ((state === 'sit' && (left -= dt) <= 0) || self.ending)) {
          self.done = true;
          return;
        }
        w.cam.place(a.group, pa.x, pa.z, sit(a, 0.53));
        a.group.rotation.y = s.rot + Math.PI;
        a.armR.rotation.x = -0.6 - Math.max(0, Math.sin(t * 0.4)) * 1.3; // sip...
        if (state === 'arrive') {
          stepSound(w, walker);
          if (!walker.update(dt)) state = 'slide';
          return;
        }
        if (state === 'slide') {
          // Step in over the bench and sit down.
          u = Math.min(1, u + dt / 1.2);
          w.cam.place(b.group, lerp(out.x, pb.x, u), lerp(out.z, pb.z, u), u > 0.6 ? sit(b, 0.53) * smoothstep(0.6, 1, u) : 0);
          b.group.rotation.y = s.rot;
          if (u >= 1) {
            sit(b, 0.53);
            state = 'sit';
            w.cue('gather', x, z);
          }
          return;
        }
        b.armL.rotation.x = -0.6 - Math.max(0, Math.sin(t * 0.33 + 2)) * 1.3; // ...and sip
        b.torso.rotation.y = Math.sin(t * 0.25) * 0.25;
      },
    };
    s.by = self;
    return self;
  },
};

// ---- A squirrel ----------------------------------------------------------------------------------

/** A squirrel hops about under a tree burying acorns, then dashes up the trunk and back down. */
export const squirrelAct: ActivityDef = {
  id: 'squirrel',
  radius: 0.1,
  weight: 1.5,
  at(w, rng) {
    const trees = plotOf(w).trees;
    if (!trees.length) return null;
    const t = trees[rng.int(0, trees.length - 1)];
    return { x: t.x, z: t.z + 1.6 }; // beside the trunk, which is blocked
  },
  spawn(w, x0, z0, rng) {
    const tree = plotOf(w).nearestTree(x0, z0, 3)!;
    const x = tree.x;
    const z = tree.z;
    const s = squirrel(rng);
    w.scene.add(s);
    const acorns = Array.from({ length: 5 }, () => {
      const m = box(0.12, 0.12, 0.12, 0x6a4a26, 0, 0, 0);
      w.scene.add(m);
      const a = rng.range(-0.3, Math.PI + 0.3);
      w.cam.place(m, x + Math.cos(a) * rng.range(1.2, 3), z + Math.sin(a) * rng.range(1, 2.6));
      return m;
    });
    let sx = x + 1;
    let sz = z + 1.2;
    let tx = sx;
    let tz = sz;
    let state: 'hop' | 'dig' | 'climb' | 'up' | 'down' = 'dig';
    let timer = 1;
    let hop = 0;
    let found = 0;
    let y = 0;
    let climbs = rng.int(2, 3);
    const self: Act = {
      update(dt) {
        if (state === 'hop') {
          const dx = tx - sx;
          const dz = tz - sz;
          const d = Math.hypot(dx, dz);
          if (d < 0.1) {
            state = 'dig';
            timer = rng.range(1, 2.5);
          } else {
            const v = Math.min(d, 2.4 * dt);
            sx += (dx / d) * v;
            sz += (dz / d) * v;
            hop += v * 4;
            s.rotation.y = Math.atan2(dx, dz);
          }
          s.rotation.x = 0;
          w.cam.place(s, sx, sz, Math.abs(Math.sin(hop)) * 0.25);
          return;
        }
        if (state === 'dig') {
          timer -= dt;
          s.rotation.x = 0.4 + Math.sin(timer * 20) * 0.1;
          if (timer <= 0) {
            const near = acorns.find((m) => m.visible && Math.hypot(m.position.x - sx, m.position.z - sz) < 0.6);
            if (near) {
              near.visible = false;
              found++;
            }
            if (found >= 3) {
              found = 0;
              tx = x;
              tz = z + 0.35;
              state = 'climb';
            } else {
              const m = rng.chance(0.7) ? acorns.find((a) => a.visible) : null;
              const a = rng.range(0, TAU);
              tx = m ? m.position.x : x + Math.cos(a) * rng.range(1.2, 3);
              tz = m ? m.position.z : z + Math.abs(Math.sin(a)) * rng.range(1, 2.6);
              state = 'hop';
            }
          }
          return;
        }
        if (state === 'climb') {
          // Dash to the trunk on the hop, then straight up it, nose to the sky.
          const d = Math.hypot(tx - sx, tz - sz);
          if (d > 0.1) {
            sx += ((tx - sx) / d) * Math.min(d, 3 * dt);
            sz += ((tz - sz) / d) * Math.min(d, 3 * dt);
            w.cam.place(s, sx, sz);
            return;
          }
          s.rotation.set(-Math.PI / 2, 0, 0);
          y += dt * 1.8;
          w.cam.place(s, sx, sz, y);
          if (y > 3.2) {
            state = 'up';
            s.visible = false; // in the crown
            timer = rng.range(6, 16);
          }
          return;
        }
        if (state === 'up') {
          // Last climb: it stays up there with its acorns. The end.
          if (climbs <= 1 || self.ending) {
            self.done = true;
            return;
          }
          if ((timer -= dt) <= 0) {
            climbs--;
            s.visible = true;
            s.rotation.set(Math.PI / 2, 0, 0);
            state = 'down';
            acorns.forEach((m) => (m.visible = m.visible || rng.chance(0.5))); // more fell meanwhile
          }
          return;
        }
        y -= dt * 1.6;
        w.cam.place(s, sx, sz, Math.max(0, y));
        if (y <= 0) {
          y = 0;
          s.rotation.set(0, 0, 0);
          sz += 0.4;
          state = 'dig';
          timer = 0.5;
        }
      },
    };
    return self;
  },
};

// ---- Birds ---------------------------------------------------------------------------------------

/**
 * A small flock pecking at the grass. Now and then (or when someone walks
 * close) they all lift off together, wheel round in a loose circle and settle
 * somewhere else nearby.
 */
export const flock: ActivityDef = {
  id: 'flock',
  radius: 1.5,
  at: (w, rng) => spotOff(w, 2, rng),
  spawn(w, x, z, rng) {
    const color = rng.pick([0x8a8a96, 0x6a6a7a, 0x8a6a4a, 0x5a4a3a]);
    const birds = Array.from({ length: rng.int(5, 9) }, () => {
      const b = bird(color);
      w.scene.add(b.g);
      return { ...b, ox: rng.range(-1.4, 1.4), oz: rng.range(-1, 1), ph: rng.range(0, TAU), peck: 0 };
    });
    let cx = x;
    let cz = z;
    let nx = x;
    let nz = z;
    let rest = rng.range(10, 25);
    let fly = -1;
    let flights = rng.int(2, 4);
    const people = plotOf(w).park.people;
    const self: Act = {
      update(dt, t) {
        if (fly < 0) {
          // After a few hops around the lawn they fly off for good.
          if (flights <= 0 || self.ending) {
            self.done = true;
            return;
          }
          rest -= dt;
          const startled = people.some((p) => Math.hypot(p.x - cx, p.z - cz) < 2.5);
          if (rest <= 0 || startled) {
            const p = spotOff(w, 1.5, rng);
            if (p) {
              nx = p.x;
              nz = p.z;
              fly = 0;
              w.sound('swish', cx, cz);
            } else rest = 10;
          }
        }
        if (fly >= 0) {
          // Flight: a loop that rises and falls while the centre moves to the new spot.
          fly += dt / 7;
          const u = Math.min(1, fly);
          const lift = Math.sin(u * Math.PI);
          const px = lerp(cx, nx, smoothstep(0, 1, u));
          const pz = lerp(cz, nz, smoothstep(0, 1, u));
          for (const b of birds) {
            const a = u * TAU + b.ph;
            const r = lift * (2.5 + b.ox);
            w.cam.place(b.g, px + Math.cos(a) * r + b.ox * 0.6, pz + Math.sin(a) * r * 0.6 + b.oz * 0.6, lift * (5 + b.oz * 1.5) + 0.05);
            b.g.rotation.y = a + Math.PI;
            b.g.rotation.x = 0;
            const flap = Math.sin(t * 18 + b.ph) * 0.8 * (lift > 0.05 ? 1 : 0);
            b.wl.rotation.z = flap;
            b.wr.rotation.z = -flap;
          }
          w.moved(dt * 2);
          if (u >= 1) {
            fly = -1;
            flights--;
            cx = nx;
            cz = nz;
            rest = rng.range(15, 40);
          }
          return;
        }
        // On the ground: each bird pecks and takes little hops on its own clock.
        for (const b of birds) {
          b.peck -= dt;
          if (b.peck <= 0) {
            b.peck = rng.range(0.4, 2);
            if (rng.chance(0.3)) {
              b.ox = Math.max(-1.6, Math.min(1.6, b.ox + rng.range(-0.3, 0.3)));
              b.oz = Math.max(-1.2, Math.min(1.2, b.oz + rng.range(-0.2, 0.2)));
              b.g.rotation.y = rng.range(0, TAU);
            }
          }
          b.wl.rotation.z = b.wr.rotation.z = 0;
          b.g.rotation.x = b.peck < 0.25 ? 0.6 : 0;
          w.cam.place(b.g, cx + b.ox, cz + b.oz, 0.08);
        }
      },
    };
    return self;
  },
};

export const LIFE: ActivityDef[] = [raking, reader, pathWalk, jogger, cyclist, dogLeaf, picnic, ducks, painter, barrow, apples, tea, squirrelAct, flock];

