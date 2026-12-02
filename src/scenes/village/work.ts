// Elves at work: carrying presents, pushing toy carts, hanging lights,
// shovelling, painting a fence, checking the list, the post, a garland
// carried by three, errands. Most are a Script: a list of small steps, wrapped
// by scripted() so they stop at a calm moment when the engine asks.
import * as THREE from 'three';
import { RNG } from '../../engine/rng';
import { box } from '../../engine/kit';
import { Walker, arms, bend, stride, arc, ball } from '../../engine/actors';
import type { Activity, ActivityDef } from '../../engine/world';
import { Script, Step, walk, wait, once, slide, elfWalker, hold, holdPose, makePresent, pal, scripted, WRAPS } from './props';
import { doorsOf, DoorPlace } from './region';
import { Courier, Pile, Resident, leaveAt, lay, postPile, pickSome, stepOf as stepAt } from './flow';
import type { World } from '../../engine/world';

const SNOW = 0xeef2ff;
const stepOf = (d: DoorPlace, k = 1) => stepAt(d, k);

/** A stack of one to three presents to hold. */
function gifts(rng: RNG, n: number): THREE.Group {
  const g = new THREE.Group();
  let y = 0;
  for (let i = 0; i < n; i++) {
    const p = makePresent(rng, 0.5 - i * 0.1);
    p.position.y = y;
    p.rotation.y = rng.range(-0.3, 0.3);
    y += p.userData.h + 0.02;
    g.add(p);
  }
  return g;
}

/** The workshop door (or any door) where a delivery starts. */
const sourceDoor = (w: World, rng: RNG): DoorPlace => (w.places.hall ?? w.places.santa ?? rng.pick(doorsOf(w.places))) as DoorPlace;

/** The way out of a door: becomes visible on the threshold and steps out. */
function emerge(wk: Walker, d: DoorPlace, pose?: () => void): Step[] {
  return [
    once(() => {
      wk.x = d.x;
      wk.z = d.z;
      wk.face(d.x + d.dx, d.z + d.dz);
      wk.fig.group.visible = true;
      wk.w.sound('wood', d.x, d.z);
    }),
    { tick: (dt, t) => (pose?.(), slide(wk, d.x + d.dx, d.z + d.dz, dt, t)) },
  ];
}

/** And back in through it: whatever is still carried goes indoors too. */
function enter(wk: Walker, d: DoorPlace, pose?: () => void, inside?: () => void): Step[] {
  return [
    walk(wk, () => stepOf(d), pose),
    { tick: (dt, t) => (pose?.(), slide(wk, d.x, d.z, dt, t)) },
    once(() => {
      inside?.();
      wk.fig.group.visible = false;
      wk.fig.group.userData.carry = false;
      wk.w.sound('wood', d.x, d.z);
    }),
  ];
}

/** An elf comes out of the workshop with presents and leaves one on each of a few doorsteps; a resident takes it in. */
export const carrier: ActivityDef = {
  id: 'carrier',
  radius: 0.5,
  weight: 3,
  max: 2,
  needs: ['door1'],
  spawn(w, _x, _z, rng) {
    const doors = doorsOf(w.places);
    const from = sourceDoor(w, rng);
    const wk = elfWalker(w, rng, from.x, from.z);
    wk.fig.group.visible = false;
    const targets = pickSome(rng, doors.filter((d) => d !== from), rng.int(1, 3));
    const load = gifts(rng, targets.length);
    hold(wk.fig, load, 0.15, 0.5);
    const pose = () => holdPose(wk.fig);
    const residents = targets.map(() => new Resident(w, rng));
    const steps: Step[] = [...emerge(wk, from, pose)];
    for (const d of targets) {
      let present: THREE.Object3D | null = null;
      steps.push(
        walk(wk, () => stepOf(d, 1.8), pose),
        once(() => wk.face(d.x, d.z)),
        { dur: 1, tick: (_dt, _t, u) => (bend(wk.fig, 0.45 * Math.sin(u * Math.PI), 0.3 * Math.sin(u * Math.PI)), pose()) },
        once(() => {
          bend(wk.fig, 0);
          present = load.children[load.children.length - 1] ?? null;
          if (present) leaveAt(w, d, present, residents, present.rotation.y);
          if (!load.children.length) (wk.fig.group.userData.carry = false), arms(wk.fig, 0);
        }),
        // Wait until it has been taken in before moving on.
        { tick: () => residents.every((r) => !r.busy) },
      );
    }
    // Empty-handed: back through the door it started from.
    steps.push(...enter(wk, from, () => arms(wk.fig, 0)), wait(rng, 1, 2));
    const script = new Script(steps, false);
    wk.fig.group.userData.carry = true;
    return scripted([script], (dt, t) => residents.forEach((r) => r.update(dt, t)), () => residents.every((r) => !r.busy));
  },
};

/** A little hand cart heaped with toys: the body, and the toys as separate things that can be unloaded. */
function makeCart(rng: RNG): { g: THREE.Group; items: THREE.Object3D[]; spots: THREE.Vector3[] } {
  const g = new THREE.Group();
  const paint = rng.pick([0xc0302e, 0x2f7a4a, 0x2a5a9a, 0xe0a830]);
  box(0.9, 0.4, 1.2, paint, 0, 0.3, 0, g);
  box(0.94, 0.06, 1.24, 0xe0b040, 0, 0.7, 0, g);
  for (const sx of [-0.5, 0.5]) for (const sz of [-0.38, 0.38]) box(0.1, 0.36, 0.36, 0x2a2026, sx, 0, sz, g);
  for (const sx of [-0.3, 0.3]) box(0.06, 0.06, 0.6, 0x5a3a24, sx, 0.72, -0.85, g);
  box(0.66, 0.06, 0.06, 0x5a3a24, 0, 0.72, -1.15, g);
  // Toys, each one a thing of its own: presents, a ball, a teddy, a toy soldier.
  const items: THREE.Object3D[] = [];
  const spots: THREE.Vector3[] = [];
  const add = (it: THREE.Object3D, x: number, y: number, z: number) => (items.push(it), spots.push(new THREE.Vector3(x, y, z)));
  for (let i = 0; i < rng.int(2, 4); i++) add(makePresent(rng, rng.range(0.25, 0.38)), rng.range(-0.25, 0.25), 0.7, rng.range(-0.35, 0.35));
  if (rng.chance(0.6)) {
    const b = new THREE.Group();
    box(0.3, 0.3, 0.3, rng.pick(WRAPS), 0, 0, 0, b);
    add(b, rng.range(-0.2, 0.2), 0.7, 0.4);
  }
  if (rng.chance(0.6)) {
    const t = rng.pick([0x9a6a3a, 0xc8a070, 0xe8e0d0]);
    const bear = new THREE.Group();
    box(0.28, 0.3, 0.2, t, 0, 0, 0, bear);
    box(0.22, 0.2, 0.2, t, 0, 0.3, 0, bear);
    box(0.08, 0.08, 0.06, t, -0.1, 0.48, 0, bear);
    box(0.08, 0.08, 0.06, t, 0.1, 0.48, 0, bear);
    add(bear, -0.2, 0.7, -0.2);
  }
  if (rng.chance(0.5)) {
    const sol = new THREE.Group();
    box(0.14, 0.3, 0.14, 0x2a2a3a, 0, 0, 0, sol);
    box(0.16, 0.24, 0.16, 0xc0302e, 0, 0.3, 0, sol);
    box(0.14, 0.2, 0.14, 0x2a2a3a, 0, 0.54, 0, sol);
    add(sol, 0.25, 0.7, -0.1);
  }
  return { g, items, spots };
}

/**
 * An elf pushes a cart of toys to a few doors. At each he parks the cart, carries a toy to
 * the step and leaves it for someone to take in, then hitches up again; what is left goes
 * back with him.
 */
export const cart: ActivityDef = {
  id: 'cart',
  radius: 1,
  weight: 2,
  needs: ['door1'],
  spawn(w, x, z, rng, home) {
    const wk = elfWalker(w, rng, x, z, { speed: rng.range(1.3, 1.7), home });
    // The cart is part of the elf's own group, so it goes wherever the elf goes (even home).
    const { g: c, items, spots } = makeCart(rng);
    const sc = 1 / wk.fig.group.scale.x;
    c.scale.setScalar(sc);
    c.position.z = 1.45 * sc;
    wk.fig.group.add(c);
    const pile = new Pile(w, { name: 'cartToys', cap: items.length, slot: (i, out) => out.copy(spots[i]), parent: c }, items);
    const doors = doorsOf(w.places);
    const targets = pickSome(rng, doors, Math.min(doors.length, rng.int(2, 3), items.length));
    const residents = targets.map(() => new Resident(w, rng));
    let park = { x, z };
    const courier = new Courier(w, wk, pile, residents, { loadSpot: () => park, loadAt: () => ({ x: c.position.x, z: c.position.z }) });
    const push = () => arms(wk.fig, -1.1, -1.1);
    const steps: Step[] = [];
    for (const d of targets) {
      steps.push(
        walk(wk, () => stepOf(d, 3.6), push),
        once(() => {
          // Park the cart where it stands and go to the door with a toy.
          park = { x: wk.x, z: wk.z };
          c.removeFromParent();
          w.scene.add(c);
          c.scale.setScalar(1);
          c.position.set(wk.x + wk.hx * 1.45, 0, wk.z + wk.hz * 1.45);
          c.rotation.y = Math.atan2(wk.hx, wk.hz);
          courier.start(d);
        }),
        { tick: () => !courier.busy },
        once(() => {
          // Back at the handle: hitch up again.
          wk.face(c.position.x, c.position.z);
          c.removeFromParent();
          wk.fig.group.add(c);
          c.scale.setScalar(sc);
          c.position.set(0, 0, 1.45 * sc);
          c.rotation.set(0, 0, 0);
          push();
        }),
      );
    }
    push();
    return scripted([new Script(steps, false)], (dt, t) => (courier.update(dt, t), residents.forEach((r) => r.update(dt, t))), () => !courier.busy);
  },
};

/**
 * An elf on a ladder strings lights along a house that was left bare: the
 * bulbs come on one by one, a few per ladder position, then the ladder moves.
 */
export const hangLights: ActivityDef = {
  id: 'hang-lights',
  radius: 0.5,
  weight: 4,
  needs: ['bare'],
  at: (w) => stepOf(w.places.bare as DoorPlace),
  spawn(w, x, z, rng, home) {
    const bare = w.places.bare as DoorPlace & { eave: THREE.Vector3[] };
    const P = pal(w);
    const pts = bare.eave;
    const fl = Math.hypot(bare.dx, bare.dz);
    const fx = bare.dx / fl;
    const fz = bare.dz / fl;
    const mono = rng.chance(0.3) ? rng.int(0, 4) : -1;
    // Bulbs live in a group at ground level: the engine tidies away top-level things
    // left in mid-air when an activity ends, and these should stay hung.
    const strand = new THREE.Group();
    w.scene.add(strand);
    const bulbs = pts.map((p, i) => {
      const m = box(0.17, 0.17, 0.17, P.bulbs[(mono >= 0 ? mono : i % 5) * 3 + ((i * 7) % 3)], p.x, p.y, p.z, strand);
      m.castShadow = false;
      m.visible = false;
      return m;
    });
    // The ladder: two rails and rungs in an inner group tilted toward the wall.
    const ladder = new THREE.Group();
    const lean = new THREE.Group();
    ladder.add(lean);
    let len = 3;
    const buildLadder = (h: number) => {
      lean.clear();
      len = Math.hypot(h, 0.8);
      for (const sx of [-0.25, 0.25]) box(0.07, len, 0.07, 0x8a6a40, sx, 0, 0, lean);
      for (let y = 0.3; y < len; y += 0.35) box(0.5, 0.05, 0.06, 0x8a6a40, 0, y, 0, lean);
      lean.rotation.x = -Math.atan2(0.8, h);
    };
    const wk = elfWalker(w, rng, x, z, { home });
    const per = rng.int(4, 6);
    const segs: number[][] = [];
    for (let i = 0; i < pts.length; i += per) segs.push(Array.from({ length: Math.min(per, pts.length - i) }, (_, k) => i + k));
    let base = new THREE.Vector3();
    let top = new THREE.Vector3();
    let carrying = false;
    // Carried on the shoulder, along the way he walks: the ladder is the elf's own load, so it
    // goes wherever he does (in from the edge, and off again at the end).
    const sc = 1 / wk.fig.group.scale.x;
    const pickUp = () => {
      carrying = true;
      lean.rotation.x = 0;
      ladder.scale.setScalar(sc);
      ladder.rotation.set(Math.PI / 2, 0, 0);
      ladder.position.set(0.3, 0.75, -len * sc * 0.5);
      wk.fig.torso.add(ladder);
      wk.fig.group.userData.carry = true;
    };
    const carry = () => {
      if (carrying) arms(wk.fig, -0.5, -0.5);
    };
    buildLadder(3.2);
    pickUp();
    const climb = (u: number) => {
      // Up the rails: position slides from the base toward the top as the feet rise.
      wk.x = base.x + (top.x - base.x) * u * 0.8;
      wk.z = base.z + (top.z - base.z) * u * 0.8;
      wk.face(top.x - fx * 5, top.z - fz * 5);
      wk.place(u * Math.max(0, top.y - 1.25));
      stride(wk.fig, Math.sin(u * 20) * 0.4);
      arms(wk.fig, -2.6 + Math.sin(u * 20) * 0.3, -2.6 - Math.sin(u * 20) * 0.3);
    };
    const steps: Step[] = [];
    for (const seg of segs) {
      const mid = pts[seg[Math.floor(seg.length / 2)]];
      steps.push(
        walk(wk, () => ({ x: mid.x + fx * 1.5 + fz * 0.7, z: mid.z + fz * 1.5 - fx * 0.7 }), carry),
        once(() => {
          carrying = false;
          wk.fig.group.userData.carry = false;
          top = mid.clone().addScaledVector(new THREE.Vector3(fx, 0, fz), 0.05);
          base = new THREE.Vector3(mid.x + fx * 0.85, 0, mid.z + fz * 0.85);
          // Set it against the wall where he stands.
          w.scene.add(ladder);
          ladder.scale.setScalar(1);
          buildLadder(Math.max(1.2, mid.y - 0.1));
          ladder.position.set(base.x, 0, base.z);
          ladder.rotation.set(0, Math.atan2(fx, fz), 0);
          w.sound('wood', base.x);
        }),
        { dur: () => 1 + mid.y * 0.35, tick: (_dt, _t, u) => climb(u) },
        ...seg.map((i) => ({ dur: 0.9, enter: () => ((bulbs[i].visible = true), w.sound('tap', pts[i].x)), tick: (_dt: number, t: number) => arms(wk.fig, -2.8 + Math.sin(t * 9) * 0.2, -2.2) })),
        { dur: () => 0.8 + mid.y * 0.3, tick: (_dt, _t, u) => climb(1 - u) },
        once(() => {
          wk.place();
          pickUp();
        }),
      );
    }
    steps.push(
      walk(wk, () => ({ x: bare.x + fx * 4, z: bare.z + fz * 4 }), carry),
      once(() => {
        wk.face(bare.x, bare.z);
        w.cue('finish', bare.x);
        w.sound('chime', bare.x);
      }),
      { dur: 3, tick: (_dt, t) => arms(wk.fig, -2.6 + Math.sin(t * 6) * 0.3, -2.6 - Math.sin(t * 6) * 0.3) },
      // The ladder goes home on his shoulder: he and it walk off together.
      once(() => arms(wk.fig, -0.5, -0.5)),
    );
    return scripted([new Script(steps, false)]);
  },
};

/** Shovelling: scoop, swing, toss the snow aside in little heaps, along a short line and back. */
export const shovel: ActivityDef = {
  id: 'shovel',
  radius: 3,
  weight: 2,
  spawn(w, x, z, rng, home) {
    const wk = elfWalker(w, rng, x, z, { speed: 1.2, home, sfx: undefined });
    const tool = new THREE.Group();
    box(0.08, 1.3, 0.08, 0x8a6a40, 0, -0.8, 0, tool);
    box(0.45, 0.06, 0.4, rng.pick([0xc0302e, 0x2a5a9a, 0x9a9aa6]), 0, -0.86, 0.12, tool);
    tool.rotation.x = 0.7;
    hold(wk.fig, tool, 0.35, 0.45);
    const a = rng.range(0, Math.PI);
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    let s = -2.2;
    let dir = 1;
    // Three heaps along the verge, each grown by the snow thrown onto it (nothing is moved or reused).
    const side = rng.pick([-1, 1]);
    const heaps = [0, 1, 2].map((j) => {
      const hp = box(0.6, 0.3, 0.6, SNOW, x + dx * (-1.6 + j * 1.6) - dz * side * 2, 0, z + dz * (-1.6 + j * 1.6) + dx * side * 2, w.scene);
      hp.scale.set(0.5, 0.01, 0.5);
      hp.visible = false;
      return hp;
    });
    const throws = rng.int(6, 9);
    let thrown = 0;
    const clump = ball(SNOW, 0.32);
    clump.visible = false;
    w.scene.add(clump);
    const from = new THREE.Vector3();
    const to = new THREE.Vector3();
    let site = 0;
    const script = new Script([
      walk(wk, () => {
        s += dir * 0.9;
        if (Math.abs(s) > 2.4) dir = -dir;
        return { x: x + dx * s, z: z + dz * s };
      }, () => arms(wk.fig, -0.7, -0.7)),
      { dur: 0.7, tick: (_dt, _t, u) => (bend(wk.fig, 0.7 * Math.sin(u * Math.PI), 0.3 * Math.sin(u * Math.PI)), arms(wk.fig, -0.5, -0.5)) },
      once(() => {
        w.stamp(wk.x + wk.hx * 0.6, wk.z + wk.hz * 0.6, 0.5, 4);
        from.set(wk.x + wk.hx * 0.6, 0.6, wk.z + wk.hz * 0.6);
        // Onto the nearest heap along the line.
        site = Math.max(0, Math.min(2, Math.round((s + 1.6) / 1.6)));
        to.set(heaps[site].position.x, 0.2, heaps[site].position.z);
        clump.visible = true;
      }),
      {
        dur: 0.6,
        tick: (_dt, _t, u) => {
          arc(from, to, 1.2, u, clump.position);
          arms(wk.fig, -0.7 - u * 1.4, -0.7 - u * 1.4);
        },
      },
      once(() => {
        clump.visible = false;
        w.sound('puff', to.x);
        // It lands on the heap and adds to it.
        const hp = heaps[site];
        hp.visible = true;
        hp.scale.set(Math.min(1.5, hp.scale.x + 0.1), Math.min(2, hp.scale.y + 0.3), Math.min(1.5, hp.scale.z + 0.1));
        thrown++;
      }),
      wait(rng, 0.3, 1.2),
    ]);
    return scripted([script], undefined, undefined, () => thrown >= throws);
  },
};

/** Painting a little white fence with candy stripes, post by post. */
export const fencePaint: ActivityDef = {
  id: 'fence-paint',
  radius: 3.5,
  spawn(w, x, z, rng, home) {
    const n = rng.int(5, 7);
    const g = new THREE.Group();
    w.scene.add(g);
    const x0 = x - ((n - 1) * 0.9) / 2;
    const stripes: THREE.Mesh[][] = [];
    for (let i = 0; i < n; i++) {
      box(0.2, 1.1, 0.2, 0xf6f2ee, x0 + i * 0.9, 0, z, g);
      box(0.26, 0.1, 0.26, SNOW, x0 + i * 0.9, 1.1, z, g);
      stripes.push(
        [0.15, 0.45, 0.75].map((y) => {
          const m = box(0.22, 0.12, 0.22, 0xd8303a, x0 + i * 0.9, y, z, g);
          m.rotation.z = 0.35;
          m.visible = false;
          return m;
        }),
      );
    }
    for (const y of [0.35, 0.8]) box((n - 1) * 0.9, 0.08, 0.06, 0xf6f2ee, x, y, z - 0.05, g);
    w.block(x, z, (n * 0.9) / 2, 0.4);
    const wk = elfWalker(w, rng, x0 - 1, z + 1.2, { home });
    const pot = box(0.3, 0.3, 0.3, 0xd8303a, 0, 0, 0, w.scene);
    box(0.32, 0.06, 0.32, 0xf6f2ee, 0, 0.3, 0, pot);
    const steps: Step[] = [];
    stripes.forEach((post, i) => {
      steps.push(
        walk(wk, () => ({ x: x0 + i * 0.9, z: z + 0.85 })),
        once(() => {
          wk.face(x0 + i * 0.9, z);
          pot.position.set(wk.x + 0.4, 0, wk.z + 0.1);
        }),
        ...post.map((m) => ({ dur: 1.1, enter: () => (m.visible = true), tick: (_dt: number, t: number) => (arms(wk.fig, -0.4, -1.3 + Math.sin(t * 8) * 0.35), bend(wk.fig, 0.2, 0.25)) })),
        once(() => bend(wk.fig, 0)),
      );
    });
    steps.push(
      walk(wk, () => ({ x, z: z + 3 })),
      once(() => (wk.face(x, z), w.cue('finish', x))),
      wait(rng, 3, 4),
    );
    pot.position.set(x0 - 0.5, 0, z + 1);
    return scripted([new Script(steps, false)]);
  },
};

/** Checking the list: a long scroll unrolls to the ground; the elf reads, nods and ticks. */
export const listCheck: ActivityDef = {
  id: 'list-check',
  radius: 0.5,
  weight: 1.5,
  spawn(w, x, z, rng) {
    const wk = elfWalker(w, rng, x, z, { speed: 1.4 });
    const s = 1 / wk.fig.group.scale.x;
    const paper = 0xf4ecd8;
    const roll = new THREE.Group();
    box(0.7, 0.12, 0.12, 0xc8a870, 0, 0, 0, roll);
    const sheet = box(0.56, 1, 0.03, paper, 0, -1, 0.02, roll);
    hold(wk.fig, roll, 0.45, 0.5);
    // The part that has reached the ground trails out in front, in the figure's own frame.
    const trail = box(0.56 * s, 0.02, 1, paper, 0, 0, 0, wk.fig.group);
    let len = 0.4;
    const set = (l: number) => {
      len = l;
      const hang = Math.min(l, 0.72 * s);
      sheet.scale.y = hang;
      sheet.position.y = -hang;
      const lie = Math.max(0.01, l - 0.72 * s);
      trail.scale.z = lie;
      trail.position.z = 0.75 * s + lie / 2;
      trail.visible = l > 0.72 * s;
    };
    set(0.4);
    let reach = 1;
    const read = () => (holdPose(wk.fig), set(len));
    const doors = doorsOf(w.places);
    let len0 = 0.4;
    const script = new Script([
      walk(wk, () => (doors.length && rng.chance(0.6) ? stepOf(rng.pick(doors)) : w.spot(1, rng)), read),
      { dur: () => ((reach = rng.range(1.4, 2.4) * s), rng.range(2, 4)), tick: (_dt, _t, u) => ((len0 = 0.4 + u * reach), set(len0), holdPose(wk.fig)) },
      { dur: () => rng.range(2, 5), tick: (_dt, t) => (bend(wk.fig, 0.15 + Math.sin(t * 1.6) * 0.08), holdPose(wk.fig)) },
      once(() => (w.sound('tap', wk.x), arms(wk.fig, -1.15, -1.9))),
      wait(rng, 0.3, 0.3),
      // Roll it up again, and take it to the house it is for.
      { dur: 1.8, tick: (_dt, _t, u) => (bend(wk.fig, 0), set(Math.max(0.4, len0 + (0.4 - len0) * u)), holdPose(wk.fig)) },
      ...(doors.length ? enter(wk, rng.pick(doors), read, () => roll.removeFromParent()) : []),
    ], false);
    return scripted([script]);
  },
};

/**
 * The post round: an elf collects the letters posted in the box, leaves some on doorsteps for
 * residents to take in, and carries the rest to the post office, where they join the pile
 * waiting to be sorted.
 */
export const mail: ActivityDef = {
  id: 'mail',
  radius: 1,
  needs: ['door0'],
  spawn(w, x, z, rng, home) {
    const g = new THREE.Group();
    box(0.16, 0.9, 0.16, 0x2a2a3a, x, 0, z, g);
    box(0.6, 0.6, 0.5, 0xc0302e, x, 0.9, z, g);
    box(0.34, 0.06, 0.04, 0x2a2026, x, 1.3, z + 0.26, g);
    box(0.66, 0.12, 0.56, SNOW, x, 1.5, z, g);
    w.scene.add(g);
    const wk = elfWalker(w, rng, x + 1, z + 1, { home });
    const bagBox = box(0.5, 0.55, 0.3, 0x7a5232, 0, 0, 0);
    bagBox.position.set(0.5, -0.1, 0);
    wk.fig.torso.add(bagBox);
    arms(wk.fig, 0);
    const doors = doorsOf(w.places);
    const post = w.places.post as DoorPlace | undefined;
    const homes = doors.filter((d) => d !== post);
    const targets = pickSome(rng, homes, Math.min(rng.int(1, 2), homes.length));
    const room = post ? postPile(w).cap - postPile(w).n : 0;
    const n = targets.length + (post && room > 0 ? Math.min(room, rng.int(1, 3)) : 0);
    // The letters in the bag are real: each one is lifted out of the box, and stays in the bag until it is left somewhere.
    const sc = 1 / wk.fig.group.scale.x;
    const bag = new Pile(w, { name: 'mailBag', cap: 8, slot: (i, out) => out.set(0.5, 0.2 + i * 0.03, 0), parent: wk.fig.torso }, []);
    bag.group.scale.setScalar(sc);
    const letters = Array.from({ length: n }, () => {
      const l = box(0.2, 0.04, 0.14, 0xf8f4ea, x, 1.3, z + 0.2, w.scene);
      l.visible = false;
      return l;
    });
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const residents = targets.map(() => new Resident(w, rng));
    let curD = targets[0];
    const courier = new Courier(w, wk, bag, residents, { loadSpot: () => stepOf(curD, 2.6), loadAt: () => ({ x: wk.x + wk.hx, z: wk.z + wk.hz }), inHand: true });
    const steps: Step[] = [
      walk(wk, () => ({ x, z: z + 0.9 })),
      once(() => (wk.face(x, z), w.sound('wood', x))),
    ];
    letters.forEach((l) =>
      steps.push({
        dur: 0.5,
        enter: () => {
          a.set(x, 1.3, z + 0.2);
          b.set(wk.x + 0.3, 0.8, wk.z);
          l.visible = true;
        },
        tick: (_dt: number, _t: number, u: number) => void arc(a, b, 0.6, u, l.position),
      }, once(() => (bag.put(l), w.sound('chime', x)))),
    );
    for (const d of targets) steps.push(once(() => ((curD = d), courier.start(d))), { tick: () => !courier.busy });
    if (post && n > targets.length) {
      // What is left goes into the post office.
      steps.push(
        ...enter(wk, post, () => arms(wk.fig, -0.4, -0.4), () => {
          const pile = postPile(w);
          for (let l = bag.take(); l; l = bag.take()) l.removeFromParent(), pile.put(1);
        }),
        wait(rng, 1, 2),
      );
    }
    return scripted([new Script(steps, false)], (dt, t) => (courier.update(dt, t), residents.forEach((r) => r.update(dt, t))), () => !courier.busy);
  },
};

/** Three elves carry a long garland, hands up, the strand sagging between them. */
export const garland: ActivityDef = {
  id: 'garland',
  radius: 1.5,
  spawn(w, x, z, rng, home) {
    const P = pal(w);
    const n = rng.int(2, 3);
    const gap = 2.2;
    const elves = Array.from({ length: n }, (_, i) => elfWalker(w, rng, x - i * gap, z, { home, speed: 1.5 }));
    const SEG = 9;
    const beads: THREE.Mesh[] = [];
    for (let i = 0; i < (n - 1) * SEG; i++) {
      const m = box(0.2, 0.2, 0.2, i % 3 === 1 ? P.bulbs[(i % 5) * 3 + (i % 3)] : rng.pick([0x2f6a3e, 0x3a7a4a]), 0, 0, 0, w.scene);
      m.castShadow = i % 3 !== 1;
      beads.push(m);
    }
    let pause = 0;
    const hand = (wk: Walker) => wk.fig.handY + 0.35;
    const self: Activity = {
      update(dt) {
        if (self.done) return;
        if (self.ending && pause > 0) return void (self.done = true);
        const lead = elves[0];
        if (pause > 0) {
          pause -= dt;
          if (pause <= 0) lead.wander(rng, 2);
        } else if (!lead.update(dt)) pause = rng.range(1, 4);
        for (let i = 1; i < n; i++) {
          // Each follows the one ahead at a fixed distance (like a rope).
          const a = elves[i - 1];
          const b = elves[i];
          const d = Math.hypot(a.x - b.x, a.z - b.z) || 1;
          if (d > gap) b.goTo(a.x - ((a.x - b.x) / d) * gap, a.z - ((a.z - b.z) / d) * gap);
          if (!b.update(dt)) b.face(a.x, a.z);
        }
        for (const e of elves) arms(e.fig, -2.3, -2.3);
        for (let i = 0; i < n - 1; i++) {
          const a = elves[i].fig.group.position;
          const b = elves[i + 1].fig.group.position;
          for (let k = 0; k < SEG; k++) {
            const u = (k + 0.5) / SEG;
            const m = beads[i * SEG + k];
            m.position.set(a.x + (b.x - a.x) * u, hand(elves[i]) - Math.sin(u * Math.PI) * 0.5 - 0.1, a.z + (b.z - a.z) * u);
          }
        }
      },
    };
    return self;
  },
};

/** An errand: out of one door with a parcel, left on another's step for someone to take in, then home again. */
export const errands: ActivityDef = {
  id: 'errands',
  radius: 0.5,
  weight: 1.5,
  max: 2,
  needs: ['door1'],
  spawn(w, _x, _z, rng) {
    const doors = doorsOf(w.places);
    const from = rng.pick(doors);
    const to = rng.pick(doors.filter((d) => d !== from));
    const wk = elfWalker(w, rng, from.x, from.z);
    wk.fig.group.visible = false;
    const parcel = new THREE.Group();
    box(0.42, 0.3, 0.32, rng.pick([0x8a6a40, 0xb08850, 0x9a5a3a]), 0, 0, 0, parcel);
    box(0.44, 0.06, 0.1, 0xf4ecd8, 0, 0.12, 0, parcel);
    hold(wk.fig, parcel, 0.2, 0.5);
    wk.fig.group.userData.carry = true;
    const pose = () => holdPose(wk.fig);
    const resident = new Resident(w, rng);
    const script = new Script(
      [
        ...emerge(wk, from, pose),
        walk(wk, () => stepOf(to, 1.8), pose),
        once(() => wk.face(to.x, to.z)),
        { dur: 1, tick: (_dt, _t, u) => (bend(wk.fig, 0.45 * Math.sin(u * Math.PI), 0.3 * Math.sin(u * Math.PI)), pose()) },
        once(() => {
          bend(wk.fig, 0);
          leaveAt(w, to, parcel, [resident]);
          wk.fig.group.userData.carry = false;
          arms(wk.fig, 0);
        }),
        { tick: () => !resident.busy },
        ...enter(wk, from, () => arms(wk.fig, 0)),
        wait(rng, 1, 2),
      ],
      false,
    );
    return scripted([script], (dt, t) => resident.update(dt, t), () => !resident.busy);
  },
};

export const WORK: ActivityDef[] = [carrier, cart, hangLights, shovel, fencePaint, listCheck, mail, garland, errands];
