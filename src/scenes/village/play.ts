// Village life with a beginning, a middle and an end: the sleigh lands, is
// loaded and flies off; a market stall serves its shoppers; carolers sing at
// three doors; a snow-elf gets built; Santa strolls out and elves gather round.
// Each returns an Activity that sets `done` when its story is over, or when the
// engine asks it to wrap up (`ending`) and everyone is at a calm moment.
import * as THREE from 'three';
import { box } from '../../engine/kit';
import { Walker, makeSanta, arms, bend, stride, arc, ball } from '../../engine/actors';
import type { Activity, ActivityDef } from '../../engine/world';
import type { RNG } from '../../engine/rng';
import { Script, Step, walk, wait, once, slide, elfWalker, hold, holdPose, makePresent, makeReindeer, pal, scripted, Beast, WRAPS } from './props';
import { doorsOf, DoorPlace, LanePlace } from './region';
import { Courier, Pile, Resident, pickSome, pileOf, postPile, stepOf as stepAt } from './flow';
import type { StallKind, StallPlace } from './landmarks';
import { Lapper } from './skate';

const SNOW = 0xeef2ff;
const stepOf = (d: DoorPlace, k = 1) => stepAt(d, k);
const tmp = new THREE.Vector3();

/** A sleigh facing +x, as a moving group: runners with curled fronts, red body, gold trim. */
function makeSleigh(): THREE.Group {
  const g = new THREE.Group();
  const red = 0xb8282e;
  const gold = 0xe0b040;
  for (const s of [-0.62, 0.62]) {
    box(3.4, 0.1, 0.1, gold, 0, 0, s, g);
    box(0.1, 0.7, 0.1, gold, 1.75, 0, s, g);
    box(0.5, 0.1, 0.1, gold, 1.55, 0.7, s, g);
    for (const px of [-1.1, 0.9]) box(0.1, 0.36, 0.1, 0x3a2a2a, px, 0.1, s, g);
  }
  box(2.6, 0.5, 1.4, red, -0.1, 0.46, 0, g);
  box(0.9, 0.75, 1.4, red, 0.75, 0.96, 0, g);
  box(0.92, 0.08, 1.42, gold, 0.75, 1.7, 0, g);
  box(0.5, 0.9, 1.4, red, 1.15, 0.46, 0, g);
  box(0.6, 0.18, 1.2, 0x6a1e2a, 0.55, 0.96, 0, g);
  for (const s of [-0.68, 0.68]) box(2.62, 0.1, 0.1, gold, -0.1, 0.96, s, g); // trim along the top edges
  box(1.7, 0.04, 1.2, 0x7a1e24, -0.6, 0.94, 0, g); // the bed floor
  return g;
}

/** Gallop: legs swing fast, the body rocks a little. */
function gallop(d: Beast, t: number, ph: number, k = 1) {
  const a = Math.sin(t * 11 + ph) * 0.7 * k;
  stride(d, a);
  d.head.rotation.x = 0.15 * Math.sin(t * 11 + ph + 1) * k;
}

/**
 * The sleigh run: the team glides down out of the sky and lands, elves load
 * it from the nearest big door, then it races off and climbs away.
 */
export const sleighRun: ActivityDef = {
  id: 'sleigh-run',
  radius: 3,
  weight: 8,
  needs: ['sleigh'],
  life: [160, 280],
  at: (w) => w.places.sleigh,
  spawn(w, x, z, rng, home) {
    const P = pal(w);
    const root = new THREE.Group();
    w.scene.add(root);
    root.add(makeSleigh());
    const n = rng.chance(0.4) ? 4 : 2;
    const team = Array.from({ length: n }, (_, i) => {
      const d = makeReindeer(rng, { nose: i >= n - 2 && i % 2 && rng.chance(0.6) ? P.nose : undefined });
      d.group.position.set(3.1 + Math.floor(i / 2) * 1.7, 0, i % 2 ? 0.5 : -0.5);
      d.group.rotation.y = Math.PI / 2;
      box(0.6, 0.06, 0.7, 0xb8282e, 0, 0.98, -0.05, d.torso);
      box(0.6, 0.1, 0.1, P.gold, 0, 0.95, 0.5, d.torso);
      root.add(d.group);
      return d;
    });
    for (const s of [-0.5, 0.5]) {
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(1.6, 1.2, s * 0.8), new THREE.Vector3(2.9 + (n > 2 ? 1.7 : 0), 1.0, s)]), new THREE.LineBasicMaterial({ color: 0x5a2a1e }));
      root.add(l);
    }
    const src = (w.places.santa ?? w.places.hall ?? w.places.post ?? doorsOf(w.places)[0]) as DoorPlace | undefined;
    const slots: THREE.Vector3[] = [];
    for (let layer = 0; layer < 2; layer++) for (const sx of [-1.05, -0.55, -0.05]) for (const sz of [-0.3, 0.3]) slots.push(new THREE.Vector3(sx, 0.98 + layer * 0.42, sz));
    const full = rng.int(6, 10);
    const stack: THREE.Object3D[] = [];
    const flight = { obj: null as THREE.Object3D | null, a: new THREE.Vector3(), b: new THREE.Vector3(), u: 1 };
    let phase: 'in' | 'load' | 'go' | 'gone' = 'in';
    let u = 0;
    let bell = 0;
    const place = (dx: number, y: number) => root.position.set(x + dx, y, z);
    place(-34, 14);
    // Without a door to load from, the presents wait in a stack beside the sleigh.
    const heapX = x - 3.6;
    const heapZ = z + 1.2;
    const heap = src ? null : new Pile(w, { name: 'sleighHeap', cap: full + 2, slot: (i, out) => out.set(heapX + (i % 3) * 0.5, Math.floor(i / 3) * 0.36, heapZ), x: heapX, z: heapZ }, Array.from({ length: full + 2 }, () => makePresent(rng, 0.45)));
    const elves = Array.from({ length: 2 }, (_, k) => {
      const wk = elfWalker(w, rng, x - 1 + k * 1.4, z + 2.4 + k * 0.5, { home });
      let load: THREE.Group | null = null;
      const pose = () => load && holdPose(wk.fig);
      let d: DoorPlace;
      const fetch: Step[] = src
        ? [
            walk(wk, () => ((d = src), stepOf(d)), pose),
            { tick: (dt, t) => slide(wk, d.x, d.z, dt, t) },
            once(() => ((wk.fig.group.visible = false), w.sound('wood', wk.x))),
            wait(rng, 2, 4),
            once(() => ((wk.fig.group.visible = true), hold(wk.fig, (load = new THREE.Group().add(makePresent(rng, 0.5))), 0.15, 0.5))),
            { tick: (dt, t) => (holdPose(wk.fig), slide(wk, d.x + d.dx, d.z + d.dz, dt, t)) },
          ]
        : [
            // No door to fetch from: they take presents off a stack set out beside the sleigh.
            walk(wk, () => ({ x: heapX + 0.3 + k * 0.7, z: heapZ + 1.1 }), pose),
            once(() => wk.face(heapX + 0.6, heapZ)),
            { dur: 1.3, tick: () => bend(wk.fig, 0.6, 0.3) },
            once(() => {
              bend(wk.fig, 0);
              const p = heap?.take();
              if (p) hold(wk.fig, (load = new THREE.Group().add(p)), 0.15, 0.5);
            }),
          ];
      return new Script([
        { tick: () => phase === 'load' && stack.length < full },
        wait(rng, k * 3, k * 3 + 1),
        ...fetch,
        walk(wk, () => ({ x: x - 0.5 + rng.range(-0.6, 0.6), z: z + 1.7 }), pose),
        once(() => wk.face(wk.x, z)),
        {
          // Wait for a free moment, then toss the present up into the next slot.
          tick: () => {
            holdPose(wk.fig);
            if (flight.u < 1 || !load) return false;
            const p = load.children[0];
            load.removeFromParent();
            load = null;
            root.add(p);
            flight.a.set(wk.x - x, 0.9, wk.z - z);
            flight.b.copy(slots[Math.min(stack.length, slots.length - 1)]);
            flight.obj = p;
            flight.u = 0;
            stack.push(p);
            arms(wk.fig, -2.4, -2.4);
            return true;
          },
        },
        wait(rng, 0.6, 1),
        once(() => arms(wk.fig, 0)),
      ]);
    });
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        if (phase === 'in' || phase === 'go') {
          // Flying in on a long glide, or racing off and climbing away; bells all the while.
          u = Math.min(1, u + dt / (phase === 'in' ? 9 : 10));
          const e = phase === 'in' ? 1 - u : u;
          place(phase === 'in' ? -34 * e : 44 * e * e, phase === 'in' ? 14 * e * e : 18 * Math.pow(e, 2.2));
          team.forEach((d, i) => gallop(d, t, i * 0.7, phase === 'in' ? 0.4 + e : 1));
          bell -= dt;
          if (bell < 0) (bell = rng.range(0.5, 1.1)), w.sound('chime', root.position.x);
          if (root.position.y < 0.3) w.stamp(root.position.x - 1, z, 0.6, 3);
          if (u === 1) {
            u = 0;
            if (phase === 'in') {
              phase = 'load';
              w.cue('arrive', x);
              team.forEach((d) => stride(d, 0));
            } else {
              phase = 'gone';
              root.visible = false;
              self.done = true;
            }
          }
        }
        for (const e of elves) e.update(dt, t);
        if (phase === 'load') {
          team.forEach((d, i) => (d.head.rotation.x = Math.max(0, Math.sin(t * 0.4 + i)) * 0.4));
          const calm = flight.u >= 1 && elves.every((e) => e.atStart);
          if (calm && (stack.length >= full || self.ending)) {
            phase = 'go';
            w.cue('finish', x);
          }
        }
        if (flight.obj && flight.u < 1) {
          flight.u = Math.min(1, flight.u + dt * 1.8);
          flight.obj.position.copy(arc(flight.a, flight.b, 0.8, flight.u, tmp));
          if (flight.u === 1) w.sound('wood', x);
        }
      },
    };
    return self;
  },
};

/** The goods a stall of this kind sells: one real item at a time, each its own object. */
function stallItem(rng: RNG, P: ReturnType<typeof pal>, kind: StallKind): THREE.Object3D {
  if (kind === 'gifts') return makePresent(rng, 0.4);
  const g = new THREE.Group();
  if (kind === 'bakery') box(0.4, 0.18, 0.26, rng.pick([0xd89a50, 0xc8803a]), 0, 0, 0, g);
  else if (kind === 'cocoa') box(0.18, 0.24, 0.18, rng.pick([0xf6f2ee, 0xd8303a]), 0, 0, 0, g);
  else if (kind === 'baubles') box(0.22, 0.22, 0.22, P.bulbs[rng.int(0, 4) * 3 + 2], 0, 0, 0, g);
  else box(0.2, 0.36, 0.2, rng.pick(WRAPS), 0, 0, 0, g);
  return g;
}

/**
 * A stall keeps its seller busy. The goods on the counter are a counted pile of real things:
 * each shopper comes out of their own door, buys one (it leaves the pile in their hand), and
 * carries it home through that door. The pile runs down; the baker restocks a bakery stall
 * with loaves that stay on the counter. A stall that sells out closes.
 */
export const market: ActivityDef = {
  id: 'market',
  radius: 0.1,
  weight: 8,
  max: 2,
  needs: ['stall0'],
  life: [120, 240],
  packUp: true,
  at(w, rng) {
    const ks = Object.keys(w.places).filter((k) => k.startsWith('stall'));
    return w.places[rng.pick(ks)];
  },
  spawn(w, x, z, rng) {
    const st = Object.values(w.places).find((p) => p.x === x && p.z === z) as StallPlace;
    const P = pal(w);
    const seller = elfWalker(w, rng, x, st.sz);
    seller.face(x, z + 5);
    // Goods lie in two short rows on the front half of the counter.
    const z0 = st.z - 1.15;
    const n0 = st.kind === 'bakery' ? rng.int(3, 6) : rng.int(6, 10);
    const pile = new Pile(w, { name: `stall:${st.kind}`, cap: 10, low: 2, register: true, x, z, slot: (i, out) => out.set(x - 0.7 + (i % 5) * 0.35, 0.98, z0 + 0.3 - Math.floor(i / 5) * 0.22) }, Array.from({ length: n0 }, () => stallItem(rng, P, st.kind)));
    const doors = doorsOf(w.places);
    let serving = 0;
    const shoppers = Array.from({ length: rng.int(2, 3) }, (_, k) => {
      const p = w.spot(1, rng) ?? { x: x + 3, z: z + 3 };
      const wk = elfWalker(w, rng, p.x, p.z);
      let bag: THREE.Object3D | null = null;
      let home: DoorPlace | null = null;
      let rest = 0;
      if (doors.length) wk.fig.group.visible = false; // they start indoors
      const sip = () => {
        if (bag) st.kind === 'cocoa' ? arms(wk.fig, -0.3, Math.sin(w.t * 0.8 + k) > 0.6 ? -2.2 : -1.0) : holdPose(wk.fig);
      };
      const trip: Step[] = [
        walk(wk, () => ({ x: x + rng.range(-0.7, 0.7), z: z + 0.15 })),
        once(() => wk.face(wk.x, z - 3)),
        { dur: () => rng.range(2, 5), tick: (_dt, t) => bend(wk.fig, 0.15 + Math.sin(t * 1.3 + k) * 0.1) },
        { tick: () => serving === 0 && ((serving = 1 + k), true) },
        { dur: 1.2, tick: (_dt, _t, u) => arms(seller.fig, -1.4 * Math.sin(u * Math.PI)) },
        once(() => {
          serving = 0;
          bend(wk.fig, 0);
          // The very thing that lay on the counter goes into their hands.
          bag = pile.take();
          if (bag) {
            hold(wk.fig, bag, 0.25, 0.5);
            wk.fig.group.userData.carry = true;
            if (st.kind !== 'cocoa') holdPose(wk.fig);
            w.sound('tap', x);
          } else arms(wk.fig, 0);
        }),
      ];
      if (!doors.length) {
        // No doors about: they stroll off with it and the Director sees them away.
        return new Script([...trip, walk(wk, () => w.spot(1, rng), sip), { dur: () => rng.range(4, 9), tick: () => sip() }], false);
      }
      return new Script([
        // Indoors until it is time to go shopping (and only when there is something to buy).
        { enter: () => (rest = k * 3 + rng.range(3, 14)), tick: (dt) => (rest -= dt) <= 0 && pile.n > 0 },
        once(() => {
          home = rng.pick(doors);
          wk.x = home.x;
          wk.z = home.z;
          wk.fig.group.visible = true;
          w.sound('wood', home.x, home.z);
        }),
        { tick: (dt, t) => home !== null && slide(wk, home.x + home.dx, home.z + home.dz, dt, t) },
        ...trip,
        // Home again with it, through the same door.
        walk(wk, () => (home ? stepOf(home) : null), sip),
        { tick: (dt, t) => (sip(), home !== null && slide(wk, home.x, home.z, dt, t)) },
        once(() => {
          bag?.removeFromParent();
          bag = null;
          wk.fig.group.userData.carry = false;
          wk.fig.group.visible = false;
          arms(wk.fig, 0);
          w.sound('wood', wk.x, wk.z);
        }),
      ]);
    });
    let emptyFor = 0;
    const act = scripted(
      shoppers,
      (dt, t) => {
        if (!serving) arms(seller.fig, -0.2 + Math.sin(t * 0.9) * 0.15, -0.6 + Math.sin(t * 1.3) * 0.4);
        emptyFor = pile.n === 0 && pile.stock.incoming === 0 ? emptyFor + dt : 0;
      },
      undefined,
      // Sold out: the stall closes (a bakery stall waits a while for the baker first).
      // With no bakery in this chunk nobody can restock it, so it simply runs down and closes.
      () => emptyFor > (st.kind === 'bakery' && w.places.bakery ? 45 : 6),
    );
    pile.stock.owner = act;
    return act;
  },
};

/**
 * The baker carries loaves out of the bakery on a tray. If a bakery stall is running low she
 * lays them on its counter (they stay there for shoppers to buy); otherwise she leaves one on
 * a few doorsteps for residents to take in. Either way she goes back into the bakery.
 */
function bakerDef(id: string, urgent: boolean): ActivityDef {
  return {
    id,
    radius: 0.5,
    weight: urgent ? 2 : 3,
    urgent,
    needs: ['bakery'],
    at: urgent ? (w) => (w.stocksOf('stall:bakery').some((s) => s.wantsMore) ? stepOf(w.places.bakery as DoorPlace) : null) : undefined,
    spawn(w, _x, _z, rng) {
      const bk = w.places.bakery as DoorPlace;
      const wk = elfWalker(w, rng, bk.x, bk.z, { coat: 0xf0ece4 });
      wk.fig.group.visible = false;
      const stalls = w.stocksOf('stall:bakery').filter((s) => s.room > 0);
      const S = stalls.find((s) => s.wantsMore) ?? (!urgent && stalls.length && rng.chance(0.6) ? rng.pick(stalls) : null);
      const doors = doorsOf(w.places).filter((d) => d !== bk);
      const targets = S ? [] : pickSome(rng, doors, Math.min(doors.length, rng.int(1, 3)));
      const k = S ? Math.max(1, Math.min(5, S.room)) : Math.max(1, targets.length);
      const tray = new THREE.Group();
      box(0.9, 0.06, 0.5, 0x8a6a40, 0, 0, 0, tray);
      const loaves = Array.from({ length: k }, () => box(0.18, 0.12, 0.3, rng.pick([0xd89a50, 0xc8803a, 0xe8c080]), 0, 0, 0));
      const load = new Pile(w, { name: 'tray', cap: 6, parent: tray, slot: (i, out) => out.set(-0.3 + i * 0.2, 0.06, 0) }, loaves);
      hold(wk.fig, tray, 0.35, 0.45);
      wk.fig.group.userData.carry = true;
      const pose = () => holdPose(wk.fig);
      const residents = targets.map(() => new Resident(w, rng));
      let curD = targets[0];
      const courier = new Courier(w, wk, load, residents, { loadSpot: () => stepOf(curD, 2.6), loadAt: () => ({ x: wk.x + wk.hx, z: wk.z + wk.hz }), inHand: true });
      const steps: Step[] = [
        once(() => {
          wk.fig.group.visible = true;
          wk.x = bk.x;
          wk.z = bk.z;
          wk.face(bk.x + bk.dx, bk.z + bk.dz);
          w.sound('wood', bk.x, bk.z);
        }),
        { tick: (dt, t) => (pose(), slide(wk, bk.x + bk.dx, bk.z + bk.dz, dt, t)) },
      ];
      let act: Activity;
      if (S) {
        const counter = pileOf(S);
        steps.push(walk(wk, () => ({ x: S.x + rng.range(-0.5, 0.5), z: S.z + 0.15 }), pose), once(() => wk.face(S.x, S.z - 3)));
        for (let i = 0; i < k; i++)
          steps.push(
            { dur: 0.9, tick: (_dt, _t, u) => (bend(wk.fig, 0.45 * Math.sin(u * Math.PI), 0.2 * Math.sin(u * Math.PI)), pose()) },
            once(() => {
              // The loaf she lifts off the tray is the one that lies on the counter.
              const l = load.peek();
              if (l && counter && counter.stock.n < counter.stock.cap) {
                load.take();
                counter.put(l, 0);
                w.sound('tap', S.x, S.z);
              }
              S.claim(act, k - i - 1);
            }),
          );
      } else {
        for (const d of targets) steps.push(once(() => ((curD = d), courier.start(d))), { tick: () => !courier.busy });
      }
      steps.push(
        walk(wk, () => stepOf(bk), pose),
        { tick: (dt, t) => (pose(), slide(wk, bk.x, bk.z, dt, t)) },
        once(() => {
          // Back into the bakery with the empty tray (or whatever the counter had no room for).
          tray.removeFromParent();
          wk.fig.group.visible = false;
          wk.fig.group.userData.carry = false;
          w.sound('wood', bk.x, bk.z);
        }),
        wait(rng, 3, 6),
      );
      act = scripted([new Script(steps, false)], (dt, t) => (courier.update(dt, t), residents.forEach((r) => r.update(dt, t))), () => !courier.busy);
      S?.claim(act, k);
      return act;
    },
  };
}
export const baker = bakerDef('baker', false);
export const bakerRestock = bakerDef('baker-restock', true);

/**
 * Carolers: a little choir with a lantern on a pole sings at three doors in
 * turn. Someone comes out to listen, claps, and goes back in.
 */
export const carolers: ActivityDef = {
  id: 'carolers',
  radius: 1,
  weight: 4,
  needs: ['door1'],
  life: [90, 160],
  spawn(w, x, z, rng) {
    const P = pal(w);
    const n = rng.int(3, 5);
    const choir = Array.from({ length: n }, (_, i) => elfWalker(w, rng, x + (i - n / 2) * 0.9, z, { speed: 1.5 }));
    const pole = new THREE.Group();
    box(0.06, 1.4, 0.06, 0x5a3a24, 0, 0, 0, pole);
    box(0.28, 0.32, 0.28, P.lantern, 0, 1.4, 0, pole);
    hold(choir[0].fig, pole, 0.2, 0.4);
    choir.slice(1).forEach((c) => hold(c.fig, box(0.34, 0.26, 0.06, rng.pick([0xc0302e, 0x2f6a3e]), 0, 0, 0), 0.4, 0.45));
    const host = elfWalker(w, rng, x, z);
    host.fig.group.visible = false;
    const doors = doorsOf(w.places);
    let door = rng.pick(doors);
    let sang = 0;
    let state: 'walk' | 'sing' = 'walk';
    let timer = 0;
    let note = 0;
    let walking = 0;
    const spotFor = (i: number) => {
      const a = (i - (n - 1) / 2) * 0.55;
      const s = stepOf(door, 2.6);
      return { x: s.x + Math.sin(a) * 1.4, z: s.z + Math.cos(a) * 0.6 };
    };
    choir.forEach((c, i) => c.goTo(spotFor(i).x, spotFor(i).z));
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        if (state === 'walk') {
          walking += dt;
          let all = walking > 25; // give up waiting for anyone stuck behind a fence
          choir.forEach((c, i) => {
            if (c.update(dt)) all = false;
            else c.face(door.x, door.z);
            if (i) holdPose(c.fig);
          });
          if (all) {
            if (self.ending || sang >= 3) return void (self.done = true);
            state = 'sing';
            timer = 0;
            walking = 0;
            w.cue('gather', door.x);
          }
          return;
        }
        // Singing: everyone sways in time, soft bells now and then.
        timer += dt;
        choir.forEach((c, i) => {
          c.fig.group.rotation.z = Math.sin(t * 2.2 + i * 0.5) * 0.07;
          c.place(Math.max(0, Math.sin(t * 4.4 + i)) * 0.06);
          if (i) holdPose(c.fig);
        });
        note -= dt;
        if (note < 0) (note = rng.range(1.2, 2.2)), w.sound('chime', door.x);
        if (timer > 4 && timer < 5 && !host.fig.group.visible) {
          host.x = door.x;
          host.z = door.z;
          host.fig.group.visible = true;
        }
        if (host.fig.group.visible) {
          if (timer < 16) {
            slide(host, door.x + door.dx, door.z + door.dz, dt, t);
            if (timer > 13) arms(host.fig, -1.2 + Math.sin(t * 14) * 0.3, -1.2 - Math.sin(t * 14) * 0.3); // clapping
          } else if (slide(host, door.x, door.z, dt, t)) host.fig.group.visible = false;
        }
        if (timer > 17 && !host.fig.group.visible) {
          sang++;
          state = 'walk';
          choir.forEach((c) => (c.fig.group.rotation.z = 0));
          if (sang < 3 && !self.ending) door = rng.pick(doors.filter((d) => d !== door));
          choir.forEach((c, i) => {
            const p = sang < 3 && !self.ending ? spotFor(i) : { x: c.x + rng.range(-1, 1), z: c.z + 1.5 };
            c.goTo(p.x, p.z);
          });
        }
      },
    };
    return self;
  },
};

/** Two elves roll a snow-elf: a body, a head lifted on top, ears and a pointy hat. */
export const snowElf: ActivityDef = {
  id: 'snow-elf',
  radius: 2.6,
  weight: 2,
  spawn(w, x, z, rng, home) {
    const a = elfWalker(w, rng, x - 1.5, z + 1, { home });
    const b = elfWalker(w, rng, x + 1.5, z + 1, { home });
    const body = ball(SNOW, 1);
    const head = ball(SNOW, 0.62);
    const deco = new THREE.Group();
    const hat = rng.pick([0x2f7a4a, 0xc0302e, 0x2a5a9a]);
    box(0.5, 0.3, 0.5, hat, 0, 0.56, 0, deco);
    box(0.3, 0.3, 0.3, hat, 0, 0.82, -0.05, deco);
    box(0.14, 0.14, 0.14, 0xffd24a, 0, 1.08, -0.12, deco);
    box(0.14, 0.18, 0.1, SNOW, -0.36, 0.3, 0, deco);
    box(0.14, 0.18, 0.1, SNOW, 0.36, 0.3, 0, deco);
    box(0.07, 0.07, 0.04, 0x2a2026, -0.12, 0.36, 0.31, deco);
    box(0.07, 0.07, 0.04, 0x2a2026, 0.12, 0.36, 0.31, deco);
    box(0.08, 0.08, 0.2, 0xe87a2a, 0, 0.24, 0.36, deco);
    // Parts go in a ground-level group so the finished snow-elf stays when the builders leave.
    const made = new THREE.Group();
    made.add(body, head, deco);
    w.scene.add(made);
    body.visible = head.visible = deco.visible = false;
    const roll = (wk: Walker, m: THREE.Object3D, s0: number, s1: number, cx: number, cz: number, dur: number): Step => {
      let a0 = 0;
      return {
        dur,
        enter: () => ((a0 = rng.range(0, 6.28)), (m.visible = true)),
        tick: (dt, t, u) => {
          // The ball goes round a small loop, growing; the elf leans in behind it.
          const ang = a0 + u * 5;
          const r = 1.3 * Math.sin(u * Math.PI);
          const bx = cx + Math.cos(ang) * r;
          const bz = cz + Math.sin(ang) * r * 0.7;
          const s = s0 + (s1 - s0) * u;
          m.scale.setScalar(s);
          w.cam.place(m, bx, bz, s / 2);
          w.stamp(bx, bz, 0.7, Math.round(s * 3));
          const hx = Math.cos(ang + 1.5);
          const hz = Math.sin(ang + 1.5);
          wk.x = bx - hx * (s / 2 + 0.5);
          wk.z = bz - hz * (s / 2 + 0.5);
          wk.face(bx, bz);
          stride(wk.fig, Math.sin(t * 8) * 0.5);
          bend(wk.fig, 0.5);
          arms(wk.fig, -1.3);
          void dt;
        },
      };
    };
    const lift = new THREE.Vector3();
    const top = new THREE.Vector3(x, 1.0 + 0.31, z);
    const job = new Script(
      [
        roll(a, body, 0.25, 1, x, z, 9),
        once(() => (bend(a.fig, 0), arms(a.fig, 0), w.cam.place(body, x, z, 0.5))),
        roll(b, head, 0.2, 0.62, x + 1.6, z + 0.6, 6),
        once(() => (bend(b.fig, 0), lift.copy(head.position))),
        walk(b, () => ({ x: x + 0.9, z: z + 0.6 })),
        { dur: 1.2, tick: (_dt, _t, u) => (head.position.copy(arc(lift, top, 0.8, u, tmp)), arms(b.fig, -2.4), arms(a.fig, -2.4)) },
        once(() => {
          arms(a.fig, 0);
          arms(b.fig, 0);
          deco.position.set(x, 1.0, z);
          deco.visible = true;
          w.sound('puff', x);
          w.cue('finish', x);
        }),
        walk(a, () => ({ x: x - 1.2, z: z + 1.8 })),
        once(() => (a.face(x, z), b.face(x, z))),
        { dur: 4, tick: (_dt, t) => arms(a.fig, -2.6 + Math.sin(t * 8) * 0.3, -2.6 - Math.sin(t * 8) * 0.3) },
      ],
      false,
    );
    return scripted([job]);
  },
};

/**
 * Sorting the post outside the post office. The letters on the bench come off the post
 * office's pile (fed by the post round): each flies into a sack, the pile shrinks and the
 * sack fills, then the sack is picked up and carried in through the post office door.
 */
export const mailSort: ActivityDef = {
  id: 'mail-sort',
  radius: 0.5,
  weight: 3,
  needs: ['post'],
  at: (w) => {
    // Only when there is post to sort.
    if (postPile(w).n < 4) return null;
    const p = w.places.post as DoorPlace;
    return { x: p.x + p.dx * 2.6 + 1.6, z: p.z + p.dz * 2.6 };
  },
  spawn(w, x, z, rng, home) {
    const post = w.places.post as DoorPlace;
    const stock = postPile(w);
    const g = new THREE.Group();
    box(1.6, 0.75, 0.7, 0x7a5232, x, 0, z, g);
    const pile = box(0.6, 0.4, 0.4, 0xf8f4ea, x - 0.4, 0.75, z, g);
    const sack = box(0.6, 0.7, 0.5, 0x8a6a40, x + 1.3, 0, z, g);
    sack.scale.y = 0.2;
    w.scene.add(g);
    const e1 = elfWalker(w, rng, x - 0.4, z + 0.8, { home });
    const e2 = elfWalker(w, rng, x + 0.5, z + 0.8, { home });
    e1.face(x - 0.4, z);
    e2.face(x + 0.5, z);
    const letter = box(0.22, 0.04, 0.15, 0xf8f4ea, 0, 0, 0, w.scene);
    letter.visible = false;
    const a = new THREE.Vector3(x - 0.4, 1.2, z);
    const b = new THREE.Vector3(x + 1.3, 0.8, z);
    // However many are on the bench now: what the pile can supply.
    const n = Math.min(stock.n, rng.int(8, 14));
    let done = 0;
    const fly = (k: number): Step => ({
      dur: 0.7,
      enter: () => (stock.take(1), (letter.visible = true)),
      tick: (_dt, t, u) => {
        arc(a, b, 0.6, u, letter.position);
        arms(e1.fig, -1.3 + Math.sin(t * 7) * 0.3, -1.0);
        arms(e2.fig, -1.0, -1.3 + Math.sin(t * 6) * 0.3);
        pile.scale.y = Math.max(0.1, 1 - (k + u) / n);
        sack.scale.y = 0.2 + ((k + u) / n) * 0.8;
        if (u === 1) (letter.visible = false), done++;
      },
    });
    let bag: THREE.Object3D | null = null;
    const pose = () => bag && holdPose(e2.fig);
    const job = new Script(
      [
        ...Array.from({ length: n }, (_, k) => [fly(k), wait(rng, 0.2, 0.9)]).flat(),
        once(() => (w.sound('chime', x), arms(e1.fig, 0), (pile.visible = false))),
        // The sack is lifted off the bench and carried in: the same sack.
        walk(e2, () => ({ x: x + 1.3, z: z + 0.85 })),
        once(() => e2.face(x + 1.3, z)),
        { dur: 1.1, tick: (_dt, _t, u) => (bend(e2.fig, 0.5 * Math.sin(u * Math.PI), 0.3 * Math.sin(u * Math.PI)), arms(e2.fig, -1.0)) },
        once(() => {
          bend(e2.fig, 0);
          bag = sack;
          hold(e2.fig, sack, -0.1, 0.5);
          e2.fig.group.userData.carry = true;
        }),
        walk(e2, () => stepOf(post), pose),
        { tick: (dt, t) => (pose(), slide(e2, post.x, post.z, dt, t)) },
        once(() => {
          sack.removeFromParent();
          bag = null;
          e2.fig.group.userData.carry = false;
          e2.fig.group.visible = false;
          w.sound('wood', post.x);
        }),
        wait(rng, 1, 2),
      ],
      false,
    );
    return scripted([job]);
  },
};

/** Testing toys outside the workshop: a car rolled back and forth, a ball bounced, a top spun. */
export const toyTest: ActivityDef = {
  id: 'toy-test',
  radius: 2.5,
  weight: 3,
  needs: ['hall'],
  at: (w) => {
    const h = w.places.hall as DoorPlace;
    return { x: h.x + h.dx * 4, z: h.z + h.dz * 4 };
  },
  spawn(w, x, z, rng, home) {
    const A = elfWalker(w, rng, x - 1.4, z, { home });
    const B = elfWalker(w, rng, x + 1.4, z, { home });
    A.face(x + 5, z);
    B.face(x - 5, z);
    const car = new THREE.Group();
    box(0.5, 0.2, 0.28, rng.pick([0xc0302e, 0x2a5a9a, 0xe0b040]), 0, 0.06, 0, car);
    box(0.24, 0.14, 0.24, 0xf6f2ee, -0.05, 0.26, 0, car);
    for (const sx of [-0.16, 0.16]) for (const sz of [-0.16, 0.16]) box(0.1, 0.1, 0.06, 0x2a2026, sx, 0, sz, car);
    const top = new THREE.Group();
    box(0.3, 0.12, 0.3, rng.pick(WRAPS), 0, 0.12, 0, top);
    box(0.16, 0.12, 0.16, rng.pick(WRAPS), 0, 0.24, 0, top);
    box(0.06, 0.12, 0.06, 0x2a2026, 0, 0, 0, top);
    const bounce = rng.chance(0.5);
    const toy = bounce ? ball(rng.pick([0xd8343a, 0x3a6ac8, 0xe8c040]), 0.3) : car;
    w.scene.add(toy, top);
    w.cam.place(top, x, z + 1.4);
    let u = 0;
    let dir = 1;
    let spin = 0;
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        // Back and forth between the two elves; each crouches to send it on.
        u += dt * (bounce ? 0.6 : 0.4) * dir;
        if (u >= 1 || u <= 0) {
          u = Math.max(0, Math.min(1, u));
          dir = -dir;
          w.sound('tap', x);
          if (self.ending) return void (self.done = true);
        }
        const near = dir > 0 ? A : B;
        bend(near.fig, (1 - Math.min(1, Math.abs(u - (dir > 0 ? 0 : 1)) * 5)) * 0.5, 0.4);
        bend((dir > 0 ? B : A).fig, 0.15, 0.2);
        const px = x - 1 + 2 * u;
        if (bounce) toy.position.set(px, 0.15 + Math.abs(Math.sin(u * Math.PI * 2)) * 0.9, z);
        else {
          w.cam.place(toy, px, z);
          toy.rotation.y = 0;
        }
        // The top spins down, wobbles and is set going again.
        spin -= dt;
        if (spin < -1.5) spin = rng.range(4, 7);
        top.rotation.y += dt * Math.max(0, spin) * 4;
        top.rotation.z = spin > 0 ? Math.sin(t * 9) * 0.05 * (1 - spin / 7) : 0.5;
      },
    };
    return self;
  },
};

/** At night: elves with lanterns on poles walk the length of a lane in a slow file. */
export const parade: ActivityDef = {
  id: 'parade',
  radius: 0.5,
  weight: 4,
  needs: ['lane'],
  life: [200, 300],
  at: (w) => (w.night > 0.6 ? w.places.lane : null),
  spawn(w, x, z, rng) {
    const P = pal(w);
    const pts = (w.places.lane as LanePlace).pts;
    const n = rng.int(4, 7);
    const file = Array.from({ length: n }, (_, i) => {
      const e = elfWalker(w, rng, x - i * 1.4, z, { speed: 1.1 });
      const pole = new THREE.Group();
      box(0.06, 1.3, 0.06, 0x5a3a24, 0, 0, 0, pole);
      box(0.26, 0.3, 0.26, P.lantern, 0, 1.3, 0, pole);
      hold(e.fig, pole, 0.1, 0.35);
      return e;
    });
    let k = 0;
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        const lead = file[0];
        if (!lead.update(dt)) {
          k += 3;
          if (k >= pts.length) return void (self.done = true);
          lead.goTo(pts[k].x, pts[k].z);
        }
        for (let i = 1; i < n; i++) {
          const a = file[i - 1];
          const b = file[i];
          const d = Math.hypot(a.x - b.x, a.z - b.z) || 1;
          if (d > 1.4) b.goTo(a.x - ((a.x - b.x) / d) * 1.4, a.z - ((a.z - b.z) / d) * 1.4);
          b.update(dt);
        }
        file.forEach((e, i) => arms(e.fig, -1.6 + Math.sin(t * 2 + i) * 0.1, 0));
        if (rng.chance(dt * 0.3)) w.sound('chime', lead.x);
      },
    };
    return self;
  },
};

/** A friendly snowball fight between two little teams. */
export const snowballs: ActivityDef = {
  id: 'snowballs',
  radius: 4,
  weight: 3,
  spawn(w, x, z, rng, home) {
    const n = rng.int(2, 4);
    const elves = Array.from({ length: n }, (_, i) => {
      const side = i % 2 ? 1 : -1;
      const e = elfWalker(w, rng, x + side * rng.range(2.2, 3.2), z + rng.range(-1.5, 1.5), { home, speed: 2.2 });
      const sb = ball(SNOW, 0.26);
      sb.visible = false;
      w.scene.add(sb);
      return { e, side, sb, cool: rng.range(0.5, 3), u: 1, a: new THREE.Vector3(), b: new THREE.Vector3(), scoop: 0, foes: [] as Walker[] };
    });
    for (const p of elves) p.foes = elves.filter((q) => q.side !== p.side).map((q) => q.e);
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        let flying = false;
        for (const p of elves) {
          if (p.u < 1) {
            flying = true;
            p.u = Math.min(1, p.u + dt * 1.3);
            arc(p.a, p.b, 1.2, p.u, p.sb.position);
            if (p.u === 1) {
              p.sb.visible = false;
              w.sound('puff', p.b.x);
              w.stamp(p.b.x, p.b.z, 0.8, 2);
            }
          }
          if (p.e.update(dt)) continue;
          p.e.face(x - p.side * 5, z);
          if (p.scoop > 0) {
            p.scoop -= dt;
            bend(p.e.fig, 0.6, 0.4);
            if (p.scoop <= 0 && !self.ending) {
              // Throw at someone on the other side (sometimes a near miss).
              const f = rng.pick(p.foes);
              bend(p.e.fig, 0);
              arms(p.e.fig, -2.6, 0.3);
              p.a.set(p.e.x, 1.1, p.e.z);
              p.b.set(f.x + rng.range(-0.8, 0.8), 0.3, f.z + rng.range(-0.8, 0.8));
              p.u = 0;
              p.sb.visible = true;
              p.cool = rng.range(1.5, 4);
            }
            continue;
          }
          arms(p.e.fig, 0);
          p.cool -= dt;
          if (p.cool < 0) {
            if (rng.chance(0.3)) {
              // Dodge to a new spot on its own side.
              p.e.goTo(x + p.side * rng.range(2, 3.4), z + rng.range(-1.8, 1.8));
              p.cool = 0.5;
            } else p.scoop = 0.8;
          }
        }
        if (self.ending && !flying && elves.every((p) => p.scoop <= 0)) self.done = true;
        void t;
      },
    };
    return self;
  },
};

type Path = (u: number) => { x: number; z: number };

/** Elves skating figure-eights and loops on the pond; a beginner wobbles with arms out. */
export const skating: ActivityDef = {
  id: 'skating',
  radius: 0.1,
  weight: 5,
  max: 2,
  needs: ['pond'],
  at: (w) => w.places.pond,
  spawn(w, _x, _z, rng) {
    const pond = w.places.pond;
    const shapes: ((rx: number, rz: number, ph: number) => Path)[] = [
      (rx, rz) => (u) => ({ x: Math.sin(u) * rx, z: Math.sin(2 * u) * rz * 0.7 }),
      (rx, rz) => (u) => ({ x: Math.cos(u) * rx, z: Math.sin(u) * rz }),
      (rx, rz, ph) => (u) => ({ x: Math.sin(u * 0.73 + ph) * rx, z: Math.sin(u * 1.17) * rz }),
    ];
    // Each skater: arrives, skates a few laps (a different path each lap), glides off to the rim and stands.
    const nextPath = () => rng.pick(shapes)(pond.rx * rng.range(0.35, 0.6), pond.rz * rng.range(0.3, 0.5), rng.range(0, 6));
    const rim = (q: { x: number; z: number }) => {
      const nx = q.x / pond.rx;
      const nz = q.z / pond.rz;
      const l = Math.hypot(nx, nz) || 1;
      return { x: (nx / l) * (pond.rx + 1.1), z: (nz / l) * (pond.rz + 1.1) };
    };
    const skaters = Array.from({ length: rng.int(1, 3) }, () => {
      const wobbly = rng.chance(0.3);
      const speed = (wobbly ? 0.22 : rng.range(0.35, 0.55)) * (rng.chance(0.5) ? 1 : -1);
      const lp = new Lapper(rng.range(0, 6.28), speed, rng.int(2, 3), nextPath, rim);
      const e = elfWalker(w, rng, pond.x + lp.x, pond.z + lp.z, { home: w.places.pond });
      return { e, lp, wobbly, swish: 0 };
    });
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        if (self.ending) return void (self.done = true);
        for (const s of skaters) {
          s.lp.step(dt);
          s.e.x = pond.x + s.lp.x;
          s.e.z = pond.z + s.lp.z;
          s.e.hx = s.lp.hx;
          s.e.hz = s.lp.hz;
          s.e.place();
          if (s.lp.away) {
            stride(s.e.fig, 0);
            s.e.fig.group.rotation.z = 0;
            s.e.fig.armL.rotation.z = s.e.fig.armR.rotation.z = 0;
            continue;
          }
          w.stamp(s.e.x, s.e.z, 0.9);
          stride(s.e.fig, Math.sin(s.lp.u * 6) * 0.45);
          if (s.wobbly && s.lp.skating) {
            s.e.fig.armL.rotation.z = 1.2 + Math.sin(t * 6) * 0.2;
            s.e.fig.armR.rotation.z = -1.2 + Math.sin(t * 6) * 0.2;
            s.e.fig.group.rotation.z = Math.sin(t * 3.1) * 0.08;
          } else {
            s.e.fig.armL.rotation.z = s.e.fig.armR.rotation.z = 0;
            s.e.fig.group.rotation.z = 0;
          }
          s.swish -= dt;
          if (s.swish < 0) (s.swish = 1.2), w.sound('swish', s.e.x);
        }
        // Everyone has had their skate and stepped off: the story is over and they walk away.
        if (skaters.every((s) => s.lp.away)) self.done = true;
      },
    };
    return self;
  },
};

/**
 * Santa comes out of his house, strolls to the square and elsewhere; at each
 * stop the elves gather round him, he waves, they hop. Then he goes back in.
 */
export const santa: ActivityDef = {
  id: 'santa',
  radius: 0.5,
  weight: 6,
  needs: ['santa'],
  life: [120, 200],
  spawn(w, _x, _z, rng) {
    const home = w.places.santa as DoorPlace;
    const sw = new Walker(w, makeSanta(rng), home.x, home.z, { speed: 1.1, stride: 0.7, sfx: 'snow' });
    sw.fig.group.visible = false;
    const elves = Array.from({ length: rng.int(2, 4) }, () => {
      const p = w.spot(1, rng) ?? { x: home.x + rng.range(-4, 4), z: home.z + 4 };
      return { e: elfWalker(w, rng, p.x, p.z), a: rng.range(-1.2, 1.2), pause: rng.range(0, 3) };
    });
    let gather = false;
    const tree = w.places.tree;
    const stops = [tree && { x: tree.x, z: tree.z + tree.rx + 1 }, w.places.sleigh && { x: w.places.sleigh.x, z: w.places.sleigh.z + 1 }, w.places.stall0, w.places.gate].filter(Boolean) as { x: number; z: number }[];
    const stop = (): Step[] => [
      walk(sw, () => {
        const s = stops.length ? rng.pick(stops) : w.spot(2, rng);
        return s && { x: s.x + rng.range(-1.5, 1.5), z: s.z + 1.5 };
      }),
      once(() => ((gather = true), sw.face(sw.x, sw.z + 5))),
      { dur: 3 },
      once(() => w.cue('gather', sw.x)),
      { dur: 5, tick: (_dt, t) => arms(sw.fig, 0, -2.7 + Math.sin(t * 6) * 0.3) },
      once(() => ((gather = false), arms(sw.fig, 0))),
    ];
    const job = new Script(
      [
        once(() => {
          sw.fig.group.visible = true;
          w.cue('arrive', home.x);
          w.sound('chime', home.x);
        }),
        { tick: (dt, t) => slide(sw, home.x + home.dx, home.z + home.dz, dt, t) },
        ...stop(),
        ...stop(),
        walk(sw, () => stepOf(home)),
        { tick: (dt, t) => slide(sw, home.x, home.z, dt, t) },
        once(() => ((sw.fig.group.visible = false), w.sound('wood', home.x))),
      ],
      false,
    );
    return scripted([job], (dt, t) => {
      elves.forEach((p, i) => {
        if (gather) {
          // A ring in front of Santa, each facing him, hopping when they get there.
          const tx = sw.x + Math.sin(p.a) * 1.7;
          const tz = sw.z + Math.cos(p.a) * 1.5;
          if (Math.hypot(p.e.x - tx, p.e.z - tz) > 0.5) {
            p.e.goTo(tx, tz);
            p.e.update(dt);
          } else {
            p.e.face(sw.x, sw.z);
            p.e.place(Math.max(0, Math.sin(t * 6 + i * 2)) * 0.25);
            arms(p.e.fig, -2.4 + Math.sin(t * 6 + i) * 0.3);
          }
          return;
        }
        arms(p.e.fig, 0);
        if (p.pause > 0) {
          p.pause -= dt;
          if (p.pause <= 0) p.e.wander(rng, 1.5);
        } else if (!p.e.update(dt)) p.pause = rng.range(2, 6);
      });
    });
  },
};

/** Decorating the big tree: elves fetch baubles from a basket and hang them, one by one. */
export const treeDecorate: ActivityDef = {
  id: 'tree-decorate',
  radius: 0.5,
  weight: 4,
  needs: ['tree'],
  at: (w) => ({ x: w.places.tree.x, z: w.places.tree.z + w.places.tree.rx + 1.4 }),
  spawn(w, x, z, rng, home) {
    const tree = w.places.tree;
    const P = pal(w);
    const r = tree.rx - 0.5;
    const basket = new THREE.Group();
    box(0.7, 0.4, 0.5, 0x8a6a40, 0, 0, 0, basket);
    for (let i = 0; i < 4; i++) box(0.16, 0.16, 0.16, rng.pick(WRAPS), -0.2 + (i % 2) * 0.3, 0.4, -0.1 + Math.floor(i / 2) * 0.2, basket);
    w.cam.place(basket, x, z);
    w.scene.add(basket);
    const n = rng.int(8, 12);
    let hung = 0;
    const elves = Array.from({ length: 2 }, (_, k) => {
      const e = elfWalker(w, rng, x + (k ? 1.5 : -1.5), z + 0.8, { home });
      let b: THREE.Mesh | null = null;
      let spot = { x, z, a: 0, y: 1 };
      return new Script([
        { tick: () => hung < n },
        walk(e, () => ({ x: x + (k ? 0.6 : -0.6), z: z + 0.6 })),
        once(() => e.face(x, z)),
        { dur: 1, tick: (_dt, _t, u) => bend(e.fig, Math.sin(u * Math.PI) * 0.6, Math.sin(u * Math.PI) * 0.3) },
        once(() => hold(e.fig, (b = box(0.2, 0.2, 0.2, rng.chance(0.4) ? P.bulbs[rng.int(0, 14)] : rng.pick(WRAPS), 0, 0, 0)), 0.5, 0.5)),
        walk(
          e,
          () => {
            const a = rng.range(0.35, Math.PI - 0.35);
            spot = { x: tree.x + Math.cos(a) * (r + 0.9), z: tree.z + Math.sin(a) * (r + 0.9), a, y: rng.range(0.9, 1.6) };
            return { x: tree.x + Math.cos(a) * (r + 2.2), z: tree.z + Math.sin(a) * (r + 2.2) };
          },
          () => holdPose(e.fig),
        ),
        { tick: (dt, t) => (holdPose(e.fig), slide(e, spot.x, spot.z, dt, t)) }, // the last steps in under the branches
        once(() => e.face(tree.x, tree.z)),
        { dur: 1.2, tick: (_dt, _t, u) => arms(e.fig, -1.2 - u * 1.4) },
        once(() => {
          b?.removeFromParent();
          // The bauble stays on the tree, on the branch tips facing out.
          box(0.2, 0.2, 0.2, (b?.material as THREE.Material) ?? 0xd8343a, tree.x + Math.cos(spot.a) * (r * 0.9), spot.y, tree.z + Math.sin(spot.a) * (r * 0.9), w.scene).castShadow = false;
          b = null;
          arms(e.fig, 0);
          w.sound('chime', tree.x);
          if (++hung === n) w.cue('finish', tree.x);
        }),
      ]);
    });
    return scripted(elves, undefined, undefined, () => hung >= n);
  },
};

export const PLAY: ActivityDef[] = [sleighRun, market, baker, bakerRestock, carolers, snowElf, mailSort, toyTest, parade, snowballs, skating, santa, treeDecorate];
