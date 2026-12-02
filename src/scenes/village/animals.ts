// Reindeer: grazing in the paddock, fed hay, brushed, a calf out on a lead,
// and one pulling a cart of presents down a lane (the sleigh team is in play.ts). A reindeer is a Figure (props.ts) so the
// same Walker that moves elves moves them, with longer strides and 'paw' steps.
import * as THREE from 'three';
import { RNG, lerp } from '../../engine/rng';
import { box } from '../../engine/kit';
import { Walker, canLeave, arms, bend } from '../../engine/actors';
import type { Activity, ActivityDef, World, Obstacle } from '../../engine/world';
import { doorsOf, type DoorPlace, type LanePlace } from './region';
import { Stock } from '../../engine/stock';
import { Courier, Pile, Resident } from './flow';
import { Script, Step, walk, wait, once, elfWalker, hold, holdPose, makeReindeer, makePresent, makeLine, setLine, pal, scripted, reachable, nextReachable, laneStart, Beast } from './props';

function deer(w: World, rng: RNG, x: number, z: number, o: { calf?: boolean; home?: Obstacle } = {}): Walker & { fig: Beast } {
  const fig = canLeave(makeReindeer(rng, { calf: o.calf, nose: rng.chance(0.15) ? pal(w).nose : undefined }), 'paw');
  return new Walker(w, fig, x, z, { speed: o.calf ? 1.6 : rng.range(0.9, 1.3), stride: o.calf ? 0.45 : 0.7, sfx: rng.chance(0.5) ? 'paw' : undefined, prints: 0.45, home: o.home }) as Walker & { fig: Beast };
}

/** Head and tail: ease the neck toward `down` (0 up, ~1.1 grazing) and flick the tail now and then. */
function idle(d: Walker & { fig: Beast }, down: number, dt: number, t: number, ph: number): void {
  const h = d.fig.head;
  h.rotation.x = lerp(h.rotation.x, down + Math.sin(t * 0.7 + ph) * 0.06, Math.min(1, dt * 2));
  d.fig.tail.rotation.x = Math.sin(t * 9 + ph) > 0.93 ? -0.6 : 0;
}

const inPaddock = (p: Obstacle, rng: RNG) => ({ x: p.x + rng.range(-1, 1) * (p.rx - 1.6), z: p.z + rng.range(-1, 1) * (p.rz - 1.6) });

/** Two or three reindeer wander the paddock, stopping to graze. */
export const graze: ActivityDef = {
  id: 'graze',
  radius: 0.1,
  weight: 5,
  life: [300, 600], // the herd stays a long while
  needs: ['paddock'],
  at: (w) => w.places.paddock,
  spawn(w, _x, _z, rng) {
    const pad = w.places.paddock;
    const herd = Array.from({ length: rng.int(2, 3) }, () => {
      const p = inPaddock(pad, rng);
      const d = deer(w, rng, p.x, p.z, { home: pad });
      d.face(p.x + rng.range(-1, 1), p.z + rng.range(-1, 1));
      return { d, eat: rng.range(0, 6), ph: rng.range(0, 6) };
    });
    return {
      update(dt, t) {
        for (const h of herd) {
          if (h.eat > 0) {
            h.eat -= dt;
            idle(h.d, 1.15, dt, t, h.ph);
            if (h.eat <= 0) {
              const p = inPaddock(pad, rng);
              h.d.goTo(p.x, p.z);
            }
          } else {
            idle(h.d, 0, dt, t, h.ph);
            if (!h.d.update(dt)) h.eat = rng.range(3, 10);
          }
        }
      },
    };
  },
};

/**
 * The hay stack by the gate is a permanent place with a count: feed runs take bales off it and
 * hay-restock brings more on a cart. Built the first time it is looked for (not by any activity,
 * so it is never cleared away with one).
 */
const STACKS = new WeakMap<World, Pile>();
function hayStackOf(w: World): Pile {
  let p = STACKS.get(w);
  if (!p) {
    const gate = w.places.gate;
    const x = gate.x + 2;
    const z = gate.z + 0.4;
    const slots = [new THREE.Vector3(x - 0.45, 0, z), new THREE.Vector3(x + 0.5, 0, z), new THREE.Vector3(x + 0.2, 0.5, z)];
    const bales = [0, 1, 2].map((i) => box(0.9, 0.5, 0.55, i === 2 ? 0xc8a850 : 0xd8b860, 0, 0, 0));
    p = new Pile(w, { name: 'hayStack', cap: 3, low: 1, register: true, x, z, slot: (i, out) => out.copy(slots[i]) }, bales);
    STACKS.set(w, p);
  }
  return p;
}

/**
 * Hay: a stack by the gate runs down, one bale at a time. An elf carries a bale to the trough,
 * breaks it up into the trough, and waits until there is room for the next. A reindeer comes
 * over and eats the trough down. It is done when the stack is gone and the trough is empty.
 */
export const feed: ActivityDef = {
  id: 'feed',
  radius: 0.1,
  weight: 3,
  needs: ['paddock', 'gate', 'trough'],
  at: (w) => (hayStackOf(w).n > 0 ? { x: w.places.gate.x + 2, z: w.places.gate.z + 0.4 } : null),
  spawn(w, x, z, rng) {
    const pad = w.places.paddock;
    const gate = w.places.gate;
    const trough = w.places.trough;
    const hay = 0xd8b860;
    const stack = hayStackOf(w); // persists between runs; someone restocks it
    const nBales = Math.max(1, stack.n);
    // The trough holds up to six armfuls; its mound shows how much is in it.
    const hopper = new Stock({ name: 'trough', x: trough.x, z: trough.z, cap: 6, n: 0 });
    const mound = box(1.5, 0.45, 0.36, hay, trough.x, 0.42, trough.z - 0.6, w.scene);
    mound.scale.y = 0.01;
    let level = 0.01;
    const wk = elfWalker(w, rng, x - 1.2, z + 0.8, { home: pad });
    const d = deer(w, rng, pad.x + rng.range(-2, 2), pad.z + 0.5, { home: pad });
    let bale: THREE.Object3D | null = null;
    const pose = () => bale && holdPose(wk.fig);
    const inside = { x: gate.x, z: gate.z - 2.2 };
    const steps: Step[] = [];
    for (let i = 0; i < nBales; i++)
      steps.push(
        // Wait for room in the trough, then fetch the next bale off the top of the stack.
        { tick: () => hopper.room >= 2 },
        walk(wk, () => ({ x: x - 0.3, z: z + 1.2 })),
        once(() => wk.face(x, z)),
        { dur: 1.2, tick: (_dt, _t, u) => bend(wk.fig, Math.sin(u * Math.PI) * 0.6, Math.sin(u * Math.PI) * 0.3) },
        once(() => {
          bale = stack.take();
          if (bale) hold(wk.fig, bale, 0.1, 0.55);
          wk.fig.group.userData.carry = true;
        }),
        walk(wk, () => gate, pose),
        walk(wk, () => inside, pose),
        walk(wk, () => ({ x: trough.x, z: trough.z + 0.3 }), pose),
        once(() => wk.face(trough.x, trough.z - 1)),
        // The bale is broken up into the trough: it shrinks as the mound grows.
        {
          dur: 1.6,
          enter: () => hopper.put(2),
          tick: (_dt, _t, u) => {
            arms(wk.fig, -1.2 - Math.sin(u * Math.PI) * 1.2);
            bend(wk.fig, Math.sin(u * Math.PI) * 0.4);
            if (bale) bale.scale.y = Math.max(0.05, 1 - u) / wk.fig.group.scale.x;
          },
        },
        once(() => {
          bale?.removeFromParent();
          bale = null;
          wk.fig.group.userData.carry = false;
          w.sound('puff', trough.x);
          bend(wk.fig, 0);
          arms(wk.fig, 0);
        }),
        walk(wk, () => inside),
        walk(wk, () => gate),
      );
    steps.push(wait(rng, 6, 12));
    const script = new Script(steps, false);
    let eatAt = rng.range(0, 6);
    let bite = 0;
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        script.update(dt, t);
        // The mound follows the count, easing up as a bale goes in and down as it is eaten.
        level += (hopper.n / hopper.cap - level) * Math.min(1, dt * 1.2);
        mound.scale.y = Math.max(0.01, level);
        // The reindeer heads for the trough when there's hay, eats it down, then ambles off.
        if (hopper.n > 0) {
          if (Math.hypot(d.x - trough.x, d.z - (trough.z + 0.8)) > 0.6) {
            d.goTo(trough.x, trough.z + 0.8);
            d.update(dt);
            idle(d, 0, dt, t, 1);
          } else {
            d.face(trough.x, trough.z - 1);
            idle(d, 1.1, dt, t, 1);
            // Every bite takes a little: the mound sinks smoothly, one armful at a time.
            bite += dt;
            if (bite > 5) (bite = 0), hopper.take(1);
          }
        } else {
          eatAt -= dt;
          if (eatAt < 0 && !d.update(dt)) {
            const p = inPaddock(pad, rng);
            d.goTo(p.x, p.z);
            eatAt = rng.range(4, 9);
          }
          idle(d, eatAt > 0 ? 1.1 : 0, dt, t, 1);
        }
        // Done when the stack is gone, the trough is clean and the elf is back at the gate.
        if ((script.done || (self.ending && script.atStart)) && hopper.n === 0) self.done = true;
      },
    };
    return self;
  },
};

/** An elf pulls a hand cart of bales in from the lanes and stacks them on the hay stack when it has run low, then leaves with the empty cart. */
export const hayRestock: ActivityDef = {
  id: 'hay-restock',
  radius: 0.1,
  weight: 4,
  urgent: true,
  needs: ['paddock', 'gate', 'trough'],
  life: [60, 120],
  at(w) {
    const s = hayStackOf(w);
    return s.stock.live && s.stock.wantsMore ? { x: s.stock.x + 1.3, z: s.stock.z + 1.5 } : null;
  },
  spawn(w, x, z, rng) {
    const stack = hayStackOf(w);
    const wk = elfWalker(w, rng, x, z);
    const fig = wk.fig;
    const k = Math.max(1, Math.min(3, stack.stock.room));
    // The hand cart rides behind the elf (so it comes in and goes away with her), loaded with real bales.
    const sc = fig.group.scale.x || 1;
    const cart = new THREE.Group();
    cart.position.set(0, 0, -1.3 / sc);
    cart.scale.setScalar(1 / sc);
    box(0.9, 0.08, 1.2, 0x7a5230, 0, 0.3, 0, cart);
    box(0.06, 0.3, 1.2, 0x6a4426, -0.45, 0.3, 0, cart);
    box(0.06, 0.3, 1.2, 0x6a4426, 0.45, 0.3, 0, cart);
    box(0.08, 0.34, 0.34, 0x3a2a24, -0.52, 0, 0, cart);
    box(0.08, 0.34, 0.34, 0x3a2a24, 0.52, 0, 0, cart);
    box(0.06, 0.06, 0.9, 0x6a4426, 0, 0.45, 0.9, cart);
    const load = Array.from({ length: k }, (_, i) => {
      const b = box(0.9, 0.5, 0.55, 0xd8b860, (i % 2 ? 0.2 : -0.2) * 0, 0.38 + Math.floor(i / 2) * 0.5, (i - (k - 1) / 2) * 0.58, cart);
      b.rotation.y = Math.PI / 2;
      return b;
    });
    fig.group.add(cart);
    arms(fig, -0.8);
    let act!: Activity; // the claim token: haulers see the bales on their way
    const claimNow = (n: number) => stack.stock.claim(act, n);
    const to = { x: stack.stock.x + 0.1, z: stack.stock.z + 1.1 };
    let held: THREE.Object3D | null = null;
    const steps: Step[] = [];
    for (let i = 0; i < k; i++)
      steps.push(
        { dur: 0.9, tick: (_dt, _t, u) => bend(fig, Math.sin(u * Math.PI) * 0.5, Math.sin(u * Math.PI) * 0.25) },
        once(() => {
          held = load.pop() ?? null;
          if (held) {
            held.rotation.set(0, 0, 0);
            hold(fig, held, 0.1, 0.55);
          }
          fig.group.userData.carry = true;
          bend(fig, 0);
        }),
        walk(wk, () => to, () => held && holdPose(fig)),
        once(() => wk.face(stack.stock.x, stack.stock.z)),
        { dur: 0.8, tick: (_dt, _t, u) => bend(fig, Math.sin(u * Math.PI) * 0.4, Math.sin(u * Math.PI) * 0.2) },
        once(() => {
          if (held && stack.put(held)) w.sound('puff', stack.stock.x, stack.stock.z);
          held = null;
          fig.group.userData.carry = false;
          bend(fig, 0);
          arms(fig, -0.8);
          claimNow(k - i - 1);
        }),
        walk(wk, () => ({ x, z })),
      );
    steps.push(once(() => (claimNow(0), arms(fig, -0.8))));
    const script = new Script(steps, false);
    act = scripted([script]);
    claimNow(k);
    return act;
  },
};

/** An elf brushes a reindeer standing patiently outside, working down one side then the other. */
export const brush: ActivityDef = {
  id: 'brush',
  radius: 2.2,
  weight: 1,
  spawn(w, x, z, rng, home) {
    const d = deer(w, rng, x, z, { home });
    const a = rng.range(-0.6, 0.6) + (rng.chance(0.5) ? Math.PI / 2 : -Math.PI / 2);
    d.face(x + Math.sin(a), z + Math.cos(a));
    const fx = Math.sin(a);
    const fz = Math.cos(a);
    const wk = elfWalker(w, rng, x + fz * 1.2, z - fx * 1.2, { home });
    const tool = box(0.3, 0.12, 0.16, 0x8a4a2a, 0, 0, 0);
    hold(wk.fig, tool, 0.6, 0.55);
    arms(wk.fig, 0);
    let side = 1;
    let along = 0;
    const script = new Script([
      walk(wk, () => ((along = rng.range(-0.4, 0.5)), { x: x + fz * 0.95 * side + fx * along, z: z - fx * 0.95 * side + fz * along })),
      once(() => wk.face(x + fx * along, z + fz * along)),
      { dur: () => rng.range(3, 6), tick: (_dt, t) => arms(wk.fig, -0.3, -1.6 + Math.sin(t * 5) * 0.5) },
      once(() => {
        arms(wk.fig, 0);
        if (rng.chance(0.4)) side = -side;
        if (rng.chance(0.3)) w.sound('chime', x);
      }),
    ]);
    return scripted([script], (dt, t) => {
      // Head turns toward the brushing now and then.
      d.fig.head.rotation.y = Math.sin(t * 0.4) > 0.6 ? side * 0.5 : 0;
      idle(d, Math.sin(t * 0.21) > 0.8 ? 0.9 : 0, dt, t, 2);
    });
  },
};

/** An elf walks a reindeer calf on a lead; the calf dawdles and sniffs at the snow. */
export const calfWalk: ActivityDef = {
  id: 'calf-walk',
  radius: 0.5,
  weight: 1,
  // The calf starts 1.5 to the elf's west; the plain free-spot check only covers the elf, so a calf could
  // start (and walk in) inside a prop's clearance, where its steering circles for ever.
  at(w, rng) {
    for (let i = 0; i < 16; i++) {
      const p = w.spot(1, rng);
      if (p && reachable(w, p) && reachable(w, { x: p.x - 1.5, z: p.z })) return p;
    }
    return null;
  },
  spawn(w, x, z, rng) {
    const wk = elfWalker(w, rng, x, z, { speed: 1.4 });
    const calf = deer(w, rng, x - 1.5, z, { calf: true });
    const lead = makeLine(w, 0xc0302e);
    let pause = 1;
    let sniff = 0;
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        if (self.ending && pause > 0) {
          lead.visible = false; // the engine leaves lines where they are
          return void (self.done = true);
        }
        const far = Math.hypot(calf.x - wk.x, calf.z - wk.z) > 2.6;
        if (pause > 0) {
          pause -= dt;
          if (pause <= 0) wk.wander(rng, 1.5);
        } else if (far) wk.face(calf.x, calf.z); // wait for the dawdler
        else if (!wk.update(dt)) pause = rng.range(2, 5);
        arms(wk.fig, 0, -0.6);
        if (sniff > 0) {
          sniff -= dt;
          idle(calf, 1.1, dt, t, 3);
        } else {
          if (Math.hypot(calf.x - wk.x, calf.z - wk.z) > 1.6) {
            calf.goTo(wk.x, wk.z);
            calf.update(dt);
          } else if (rng.chance(dt * 0.25)) sniff = rng.range(1, 3);
          idle(calf, 0, dt, t, 3);
        }
        const a = wk.fig.group.position;
        const b = calf.fig.group.position;
        setLine(lead, a.x + wk.hz * 0.25, 0.55, a.z - wk.hx * 0.25, b.x + calf.hx * 0.5, 0.95, b.z + calf.hz * 0.5);
      },
    };
    return self;
  },
};

/** A reindeer pulls a cart of presents the length of a lane, an elf walking alongside. */
export const laneCart: ActivityDef = {
  id: 'lane-cart',
  radius: 0.5,
  weight: 3,
  needs: ['lane'],
  life: [200, 320],
  at: (w) => laneStart(w, (w.places.lane as LanePlace).pts, [{ x: 0, z: 0 }, { x: 0, z: 1.1 }]),
  spawn(w, x, z, rng, home) {
    // The route runs from wherever the cart was started along the lane.
    const pts = (w.places.lane as LanePlace).pts.filter((p) => p.x >= x - 1e-6);
    const d = deer(w, rng, x, z);
    d.speed = 1.2;
    // The cart hangs off the reindeer's own group, so it follows every turn (and leaves with it).
    const cart = new THREE.Group();
    const wood = rng.pick([0x7a5232, 0x6a4428, 0xb5523a]);
    box(1.2, 0.5, 1.6, wood, 0, 0.35, 0, cart);
    for (const sx of [-0.68, 0.68]) for (const sz of [-0.45, 0.45]) box(0.1, 0.5, 0.5, 0x2a2026, sx, 0, sz, cart);
    for (const sx of [-0.35, 0.35]) box(0.06, 0.06, 1.6, wood, sx, 0.75, 1.4, cart);
    // Doors the lane passes: the cart stops at a few and leaves a present on the step.
    const stops: { i: number; d: DoorPlace }[] = [];
    for (const dr of doorsOf(w.places)) {
      let best = -1;
      let bd = 5.5;
      pts.forEach((p, i) => {
        const e = Math.hypot(p.x - (dr.x + dr.dx), p.z - (dr.z + dr.dz));
        if (i >= 3 && e < bd) (bd = e), (best = i);
      });
      if (best >= 0 && stops.every((q) => Math.abs(q.i - best) > 5)) stops.push({ i: best, d: dr });
    }
    stops.sort((a, b) => a.i - b.i);
    stops.length = Math.min(stops.length, 3);
    // The load is a stack of real presents on the cart: each stop takes one off it.
    const loadN = Math.min(6, Math.max(3, stops.length + rng.int(1, 2)));
    const spots = Array.from({ length: 6 }, (_, i) => new THREE.Vector3(rng.range(-0.35, 0.35), 0.85 + (i > 3 ? 0.4 : 0), rng.range(-0.5, 0.5)));
    const load = new Pile(w, { name: 'cartLoad', cap: 6, parent: cart, slot: (i, out) => out.copy(spots[i]) }, Array.from({ length: loadN }, () => makePresent(rng, rng.range(0.35, 0.5))));
    cart.position.z = -2.3;
    d.fig.group.add(cart);
    const wk = elfWalker(w, rng, x, z + 1.1, { speed: 1.4 });
    const residents = stops.map(() => new Resident(w, rng));
    const courier = new Courier(w, wk, load, residents, {
      loadSpot: () => ({ x: d.x - d.hx * 2.3 + d.hz * 1.2, z: d.z - d.hz * 2.3 - d.hx * 1.2 }),
      loadAt: () => ({ x: d.x - d.hx * 2.3, z: d.z - d.hz * 2.3 }),
    });
    let k = 0;
    let bell = 0;
    const finish = () => void (courier.busy || (self.done = true));
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        courier.update(dt, t);
        residents.forEach((r) => r.update(dt, t));
        idle(d, 0, dt, t, 4);
        // The elf is at a door with a present: the reindeer stands and waits.
        if (courier.active) return;
        // A lane point inside something's clearance (a prop, another group's circle) can never be reached:
        // the steering would push the deer round it forever. Skip such points, now and as new ones appear.
        const blocked = d.arrived ? false : !reachable(w, pts[k], home);
        if (blocked || !d.update(dt)) {
          const was = k;
          k = nextReachable(w, pts, k + (blocked ? 1 : 3), home);
          const s = !blocked && !self.ending && load.n > 0 ? stops.find((q) => q.i >= was && q.i < k) : undefined;
          if (s) {
            courier.start(s.d);
            stops.splice(stops.indexOf(s), 1);
            return;
          }
          if (k >= pts.length || (self.ending && k > 6)) return finish();
          d.goTo(pts[k].x, pts[k].z);
        }
        wk.goTo(d.x + d.hx * 0.6, d.z + 1.1);
        wk.update(dt);
        arms(wk.fig, 0, -0.5);
        bell -= dt;
        if (bell < 0) (bell = rng.range(2, 5)), w.sound('chime', d.x);
      },
    };
    return self;
  },
};

export const ANIMALS: ActivityDef[] = [graze, feed, hayRestock, brush, calfWalk, laneCart];
