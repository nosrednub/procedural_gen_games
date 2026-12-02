// Things that happen at the winter vignettes (sites.ts): each activity needs
// one of the places a vignette registers, so it only runs where that place
// exists. Every one is a little story with a full arc: people arrive (the
// director walks them in), do something with visible progress, reach a
// natural end, and set `done`. When the engine sets `ending`, the current
// step finishes, a short wrap-up runs (stand up, climb down), then `done`.
import * as THREE from 'three';
import { RNG } from '../../engine/rng';
import { box, lam } from '../../engine/kit';
import { makeFigure, stride, arms, bend, Figure, FigureOpts, HatStyle } from '../../engine/actors';
import type { Activity, ActivityDef, World, Place, Sfx } from '../../engine/world';
import type { PathPt } from './land';
import { Hop, reveal, type Stock } from '../../engine/stock';
import { Bird, BIRD_COLORS } from './life';

type Pt = { x: number; z: number };
const place = <T>(w: World, name: string) => w.places[name] as Place & T;

// ---- People who move in straight lines ----------------------------------------------
// The vignettes keep their own ground clear, so inside one there is no need to
// steer round obstacles: people glide straight to the next mark (legs, prints
// and footsteps as usual), which also means they never get stuck orbiting a seat.

class Person {
  x: number;
  z: number;
  y = 0;
  hx = 0;
  hz = 1;
  private phase = 0;
  private steps = 0;
  sfx: Sfx = 'snow';
  prints = 0.9;

  constructor(readonly w: World, readonly fig: Figure, x: number, z: number, public speed = 1.8, public stride = 0.6) {
    this.x = x;
    this.z = z;
    w.scene.add(fig.group);
    this.place();
  }

  /** Move toward (x, z); true once there. */
  go(x: number, z: number, dt: number, speed = this.speed): boolean {
    const dx = x - this.x;
    const dz = z - this.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) {
      stride(this.fig, 0);
      this.place();
      return true;
    }
    const s = Math.min(d, speed * dt);
    this.hx = dx / d;
    this.hz = dz / d;
    this.x += this.hx * s;
    this.z += this.hz * s;
    this.w.moved(s);
    this.phase += (s / this.stride) * Math.PI;
    stride(this.fig, Math.sin(this.phase) * 0.7);
    const n = Math.floor(this.phase / Math.PI);
    if (n !== this.steps) {
      this.steps = n;
      const side = n % 2 ? 0.19 : -0.19;
      if (this.prints && this.y < 0.3) this.w.stamp(this.x + this.hz * side, this.z - this.hx * side, this.prints);
      this.w.sound(this.sfx, this.x, this.z);
    }
    this.place();
    return false;
  }

  face(x: number, z: number): void {
    const l = Math.hypot(x - this.x, z - this.z) || 1;
    this.hx = (x - this.x) / l;
    this.hz = (z - this.z) / l;
    this.place();
  }

  place(): void {
    this.w.cam.place(this.fig.group, this.x, this.z, this.y);
    this.fig.group.rotation.y = Math.atan2(this.hx, this.hz);
  }

  /** Sit with hips at `seatY` (0.45 on a log, ~0.12 on the ground). */
  sit(seatY: number): void {
    const f = this.fig;
    f.legL.rotation.x = f.legR.rotation.x = -Math.PI / 2;
    f.torso.rotation.x = 0;
    f.torso.position.y = 0.8;
    this.y = seatY - 0.7 * f.group.scale.y;
    this.place();
  }

  stand(): void {
    this.y = 0;
    bend(this.fig, 0);
    arms(this.fig, 0);
    this.fig.group.rotation.x = this.fig.group.rotation.z = 0;
    this.place();
  }
}

const adult = (rng: RNG, o: FigureOpts = {}) => makeFigure(rng, o);
const kid = (rng: RNG) => makeFigure(rng, { scale: 0.72 });

// ---- Little stories -----------------------------------------------------------------
// A step runs every frame until it returns true. `wrap` steps run once the
// story is over or the engine asks it to end, and must leave everyone standing.

type Step = (dt: number, t: number) => boolean;

class Story {
  private i = 0;
  private wrapping = false;
  private j = 0;
  constructor(private self: Activity, private steps: Step[], private wrap: Step[] = []) {}
  /** True once finished (wrap included). */
  update(dt: number, t: number): boolean {
    if (this.wrapping) {
      while (this.j < this.wrap.length && this.wrap[this.j](dt, t)) this.j++;
      return this.j >= this.wrap.length;
    }
    if (this.i >= this.steps.length) {
      this.wrapping = true;
      return false;
    }
    if (this.steps[this.i](dt, t)) {
      this.i++;
      if (this.self.ending) this.wrapping = true;
    }
    return false;
  }
}

/** Wait `sec` (cut short when the activity is asked to end), animating with `fn(u, t)`. */
function hold(self: Activity, sec: number, fn?: (u: number, t: number, dt: number) => void, firm = false): Step {
  let left = sec;
  return (dt, t) => {
    left -= dt;
    fn?.(Math.min(1, 1 - left / sec), t, dt);
    return left <= 0 || (!firm && !!self.ending);
  };
}
const once = (fn: () => void): Step => () => (fn(), true);
const walk = (p: Person, x: number, z: number, speed?: number): Step => (dt) => p.go(x, z, dt, speed);
/** Run several people's stories side by side; done when all are. */
function together(self: Activity, stories: Story[]): Activity {
  track(self);
  const doneFlags = stories.map(() => false);
  self.update = (dt, t) => {
    if (self.done) return;
    stories.forEach((s, i) => {
      if (!doneFlags[i]) doneFlags[i] = s.update(dt, t);
    });
    if (doneFlags.every(Boolean)) self.done = true;
  };
  return self;
}

/** Dev aid: every running spot activity, to check its life cycle from the console. */
function track(self: Activity): void {
  if (!import.meta.env.DEV) return;
  const g = globalThis as unknown as { __winterActs?: Activity[] };
  (g.__winterActs ??= []).push(self);
}

/** A small unlit glowing box (a flame, a candle) added to the world. */
function flameMesh(w: World, color: number, s: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(s, s * 1.6, s).translate(0, s * 0.8, 0), new THREE.MeshBasicMaterial({ color }));
  w.scene.add(m);
  return m;
}

// =====================================================================================
// 1. Round the campfire: warming hands, roasting something on a stick
// =====================================================================================

export const campfire: ActivityDef = {
  id: 'campfire-gather',
  radius: 1.2,
  weight: 14,
  needs: ['campfire'],
  life: [100, 220],
  at: (w) => place(w, 'campfire'),
  spawn(w, x, z, rng) {
    const camp = place<{ fire: Pt; seats: { x: number; z: number; rot: number }[]; fuel: { v: number }; sticks: Stock; campWood: Stock }>(w, 'campfire');
    const self: Activity = { update() {} };
    const n = Math.min(camp.seats.length, rng.int(2, 3));
    const seats = [...camp.seats].sort(() => rng.next() - 0.5).slice(0, n);
    const V = new THREE.Vector3();
    const stories = seats.map((seat, i) => {
      const p = new Person(w, i === 2 && rng.chance(0.6) ? kid(rng) : adult(rng), x + (i - 1) * 0.7, z + 0.2 * i, rng.range(1.3, 1.7));
      const f = p.fig;
      // A roasting stick (a marshmallow on the tip) taken from the rack; its stick ends up in the fire.
      const stick = new THREE.Group();
      box(0.05, 1.5, 0.05, 0x5a4030, 0, -2.1, 0, stick);
      const mallow = box(0.14, 0.14, 0.14, 0xf8f4ec, 0, -2.2, 0, stick);
      stick.visible = false;
      f.armR.add(stick);
      // A log for the fire, carried in both arms.
      const logHeld = box(0.5, 0.16, 0.16, 0x7a5230, 0, 0.1, 0.5, f.torso);
      logHeld.visible = false;
      const tok = box(0.4, 0.14, 0.14, 0x7a5230);
      tok.visible = false;
      w.scene.add(tok);
      const hop = new Hop(tok, 0.5, 0.9);
      let skip = false;
      const g = (st: Step): Step => (dt, t) => skip || st(dt, t);
      const rackAt = camp.sticks;
      const pileAt = camp.campWood;
      const toSeat: Step[] = [
        walk(p, seat.x, seat.z),
        once(() => {
          p.face(camp.fire.x, camp.fire.z);
          p.sit(0.45);
        }),
      ];
      const toss = (what: 'stick' | 'log', gain: number): Step[] => [
        walk(p, camp.fire.x + (seat.x - camp.fire.x) * 0.42, camp.fire.z + (seat.z - camp.fire.z) * 0.42),
        once(() => {
          p.face(camp.fire.x, camp.fire.z);
          arms(f, -1.6);
          if (what === 'stick') (stick.visible = false), hop.start(f.armR.getWorldPosition(V), V.set(camp.fire.x, 0.4, camp.fire.z), 0.5);
          else (logHeld.visible = false), hop.start(logHeld.getWorldPosition(V), V.set(camp.fire.x, 0.4, camp.fire.z), 0.5);
        }),
        (dt) => {
          if (!hop.update(dt)) return false;
          tok.visible = false;
          camp.fuel.v = Math.min(1.3, camp.fuel.v + gain);
          w.sound('puff', camp.fire.x, camp.fire.z);
          arms(f, 0);
          return true;
        },
      ];
      const steps: Step[] = [hold(self, i * 1.2, undefined, true), ...toSeat];
      for (let k = rng.int(3, 6); k > 0; k--) {
        const what = rng.pick(['warm', 'warm', 'roast', 'roast', 'rest', 'feed']);
        if (what === 'warm') {
          steps.push(hold(self, rng.range(6, 10), (_u, t) => {
            arms(f, -1.25 + Math.sin(t * 3 + i) * 0.08, -1.25 - Math.sin(t * 3 + i) * 0.08);
            bend(f, 0.18);
            p.sit(0.45);
          }));
        } else if (what === 'feed') {
          // Get up, take a log from the pile, carry it to the fire and toss it on.
          steps.push(
            once(() => {
              skip = pileAt.avail < 1;
              if (!skip) p.stand();
            }),
            g(walk(p, pileAt.stand.x, pileAt.stand.z)),
            g(once(() => p.face(pileAt.x, pileAt.z))),
            g(hold(self, 0.8, (u) => bend(f, Math.sin(u * Math.PI) * 0.7), true)),
            g(once(() => {
              if (pileAt.take(1)) (logHeld.visible = true), arms(f, -1.1), w.sound('wood', p.x, p.z);
              else skip = true;
            })),
            ...toss('log', 0.55).map(g),
            once(() => ((skip = false), p.stand())),
            ...toSeat,
          );
        } else if (what === 'roast') {
          steps.push(
            once(() => {
              skip = rackAt.avail < 1;
              if (!skip) p.stand();
            }),
            g(walk(p, rackAt.stand.x, rackAt.stand.z)),
            g(once(() => p.face(rackAt.x, rackAt.z))),
            g(hold(self, 0.8, (u) => bend(f, Math.sin(u * Math.PI) * 0.7), true)),
            g(once(() => {
              if (rackAt.take(1)) {
                stick.visible = true;
                mallow.visible = true;
                mallow.material = lam(0xf8f4ec);
                arms(f, 0, -1.0);
                w.sound('wood', p.x, p.z);
              } else skip = true;
            })),
            g(walk(p, seat.x, seat.z)),
            g(once(() => (p.face(camp.fire.x, camp.fire.z), p.sit(0.45)))),
            g(hold(self, rng.range(8, 14), (u, t) => {
              arms(f, -0.25, -1.0 + Math.sin(t * 1.4) * 0.06);
              stick.rotation.x = 0.3;
              if (u > 0.7) mallow.material = lam(0xc89058); // nicely toasted
            })),
            g(hold(self, 1.6, (u) => {
              arms(f, 0, -2.4);
              stick.rotation.x = 1.2;
              if (u > 0.5) mallow.visible = false; // eaten
            }, true)),
            g(once(() => ((mallow.visible = false), p.stand()))),
            ...toss('stick', 0.2).map(g),
            once(() => ((skip = false), p.stand())),
            ...toSeat,
          );
        } else steps.push(hold(self, rng.range(4, 8), (_u, t) => (arms(f, -0.3), bend(f, Math.sin(t * 0.7 + i) * 0.08), p.sit(0.45))));
      }
      if (i === 0) steps.push(once(() => w.cue('gather', camp.fire.x, camp.fire.z)));
      const wrap: Step[] = [
        once(() => {
          // Asked to stop part-way through a fetch: whatever is in hand goes along with them.
          p.stand();
        }),
        hold(self, 0.8, undefined, true),
        walk(p, seat.x + (seat.x - camp.fire.x) * 0.4, seat.z + (seat.z - camp.fire.z) * 0.4),
      ];
      return new Story(self, steps, wrap);
    });
    return together(self, stories);
  },
};

// =====================================================================================
// 1b. Restocking the campfire's log pile and stick rack
// =====================================================================================

/** Someone walks in from the woods with an armful of logs or kindling sticks and stacks them where the campers take from. */
export const campRestock: ActivityDef = {
  id: 'camp-restock',
  radius: 1.0,
  weight: 6,
  max: 1,
  urgent: true,
  needs: ['campfire'],
  life: [40, 90],
  at(w) {
    const camp = place<{ sticks: Stock; campWood: Stock }>(w, 'campfire');
    const s = [camp.campWood, camp.sticks].find((k) => k.live && k.wantsMore);
    return s ? { x: s.stand.x, z: s.stand.z + 0.8 } : null;
  },
  spawn(w, x, z, rng) {
    const camp = place<{ sticks: Stock; campWood: Stock }>(w, 'campfire');
    const S = [camp.campWood, camp.sticks].find((k) => k.live && k.wantsMore) ?? camp.campWood;
    const logs = S === camp.campWood;
    const self: Activity = { update() {} };
    const p = new Person(w, adult(rng, { hatStyle: rng.pick<HatStyle>(['beanie', 'cap', 'bobble']) }), x, z, rng.range(1.5, 1.9));
    const f = p.fig;
    let held = Math.max(1, Math.min(logs ? 3 : 2, S.room));
    // The armful, carried in from the woods: logs across the chest, or a bundle of sticks.
    const load = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      if (logs) box(0.5, 0.16, 0.16, i % 2 ? 0x8a6038 : 0x6a4426, 0, i * 0.15, (i - 1) * 0.08, load);
      else box(0.05, 1.3, 0.05, 0x5a4030, (i - 1) * 0.1, -0.6, 0.1, load).rotation.z = 0.12;
    }
    load.position.set(0, 0.1, 0.5);
    f.torso.add(load);
    reveal(load, held);
    arms(f, -1.2);
    f.group.userData.carry = true;
    S.claim(self, held);
    const steps: Step[] = [hold(self, 0.4, undefined, true), once(() => p.face(S.x, S.z))];
    for (let i = 0; i < held; i++)
      steps.push(
        hold(self, 0.7, (u) => bend(f, Math.sin(u * Math.PI) * 0.6, 0.2), true),
        once(() => {
          if (S.put(1)) {
            w.sound('wood', S.x, S.z);
            load.children[held - 1].visible = false;
            S.claim(self, --held);
          }
        }),
      );
    steps.push(
      once(() => {
        S.claim(self, 0);
        bend(f, 0);
        arms(f, 0);
        f.group.userData.carry = false;
        load.visible = false;
      }),
      hold(self, 0.8, undefined, true),
    );
    // Asked to stop part-way: whatever is still in hand is set down on the pile first.
    const wrap: Step[] = [
      once(() => {
        while (held > 0 && S.put(1)) held--;
        S.claim(self, 0);
        load.visible = false;
        f.group.userData.carry = false;
        bend(f, 0);
        arms(f, 0);
      }),
    ];
    return together(self, [new Story(self, steps, wrap)]);
  },
};

// =====================================================================================
// 2. Chopping firewood at the woodshed
// =====================================================================================

export const chopping: ActivityDef = {
  id: 'woodshed-chop',
  radius: 1.0,
  weight: 14,
  needs: ['woodshed'],
  life: [80, 160],
  at: (w) => place(w, 'woodshed'),
  spawn(w, x, z, rng) {
    const ws = place<{ block: Pt; heap: Pt }>(w, 'woodshed');
    const self: Activity = { update() {} };
    const p = new Person(w, adult(rng, { hatStyle: rng.pick(['beanie', 'cap', 'hood'] as const) }), x, z, 1.5);
    const f = p.fig;
    // The axe hangs from the right hand.
    const axe = new THREE.Group();
    box(0.06, 0.95, 0.06, 0x7a5a3a, 0, -1.55, 0, axe);
    box(0.08, 0.16, 0.3, 0x8a8e9a, 0, -1.6, 0.14, axe);
    f.armR.add(axe);
    const round = box(0.36, 0.42, 0.36, 0x6a4a38, 0, 0, 0);
    round.visible = false;
    w.scene.add(round);
    const halves = [box(0.18, 0.4, 0.34, 0xc8a070), box(0.18, 0.4, 0.34, 0xc8a070)];
    halves.forEach((h) => ((h.visible = false), w.scene.add(h)));
    const pile = new THREE.Group();
    for (let i = 0; i < 6; i++) box(0.4, 0.15, 0.16, i % 2 ? 0xc8a070 : 0x8a6a4a, (i % 3) * 0.18 - 0.18, Math.floor(i / 3) * 0.16, 0, pile);
    w.cam.place(pile, ws.heap.x + 0.2, ws.heap.z + 0.9);
    pile.scale.set(1, 0.05, 1);
    w.scene.add(pile);
    const stand = { x: ws.block.x + 0.8, z: ws.block.z + 0.25 };
    let split = 0;
    const from = [new THREE.Vector3(), new THREE.Vector3()];
    const steps: Step[] = [walk(p, stand.x, stand.z)];
    const n = rng.int(4, 7);
    for (let k = 0; k < n; k++) {
      steps.push(
        walk(p, ws.heap.x + 0.6, ws.heap.z + 0.6),
        hold(self, 0.9, (u) => bend(f, Math.sin(u * Math.PI) * 0.7), true),
        once(() => {
          round.visible = true;
          bend(f, 0);
        }),
        (dt) => {
          const there = p.go(stand.x, stand.z, dt, 1.2);
          w.cam.place(round, p.x + p.hx * 0.45, p.z + p.hz * 0.45, 0.75);
          return there;
        },
        once(() => {
          p.face(ws.block.x, ws.block.z);
          w.cam.place(round, ws.block.x, ws.block.z, 0.55);
          w.sound('wood', ws.block.x, ws.block.z);
        }),
        // Raise the axe high, then bring it down.
        hold(self, rng.range(0.8, 1.2), (u) => {
          arms(f, -0.4 - u * 2.6);
          bend(f, -0.15 * u);
        }, true),
        hold(self, 0.16, (u) => {
          arms(f, -3.0 + u * 2.5);
          bend(f, 0.4 * u);
        }, true),
        once(() => {
          w.sound('wood', ws.block.x, ws.block.z);
          round.visible = false;
          halves.forEach((h, i) => {
            h.visible = true;
            from[i].set(ws.block.x, 0.55, ws.block.z);
          });
          split = 0;
        }),
        hold(self, 0.5, (u) => {
          halves.forEach((h, i) => {
            const s = i ? 1 : -1;
            w.cam.place(h, from[i].x + s * u * 0.7, from[i].z + 0.2 * u, 0.55 * (1 - u) + Math.sin(u * Math.PI) * 0.5);
            h.rotation.z = s * u * 1.4;
          });
        }, true),
        hold(self, rng.range(0.6, 1.4), () => arms(f, -0.5), true),
        // Gather the halves onto the pile.
        walk(p, ws.block.x + 0.2, ws.block.z + 0.6),
        hold(self, 0.8, (u) => bend(f, Math.sin(u * Math.PI) * 0.7), true),
        once(() => {
          halves.forEach((h) => (h.visible = false));
          split++;
        }),
        walk(p, ws.heap.x + 0.2, ws.heap.z + 1.5),
        once(() => {
          pile.scale.y = Math.min(1, pile.scale.y + 1 / n);
          w.sound('wood', p.x, p.z);
        }),
      );
    }
    steps.push(
      once(() => w.cue('finish', ws.block.x, ws.block.z)),
      walk(p, stand.x, stand.z),
      hold(self, rng.range(3, 6), () => (arms(f, -0.3), bend(f, 0.05))),
    );
    void split;
    return together(self, [new Story(self, steps, [once(() => (p.stand(), (round.visible = false), halves.forEach((h) => (h.visible = false))))])]);
  },
};

// =====================================================================================
// 3. A couple crossing the footbridge, stopping to look down the creek
// =====================================================================================

export const bridgeWalk: ActivityDef = {
  id: 'bridge-couple',
  radius: 0.8,
  weight: 14,
  needs: ['bridge'],
  life: [60, 120],
  at: (w) => {
    const b = place<{ a: Pt; b: Pt }>(w, 'bridge');
    return w.isFree(b.a.x, b.a.z, 1) ? b.a : w.isFree(b.b.x, b.b.z, 1) ? b.b : null;
  },
  spawn(w, x, z, rng) {
    const br = place<{ a: Pt; b: Pt; dx: number; dz: number; half: number }>(w, 'bridge');
    const self: Activity = { update() {} };
    const fromA = Math.hypot(x - br.a.x, z - br.a.z) < 1;
    const end = fromA ? br.b : br.a;
    const dir = fromA ? 1 : -1;
    // Side-by-side offsets across the deck, and the way downstream that faces us.
    const px = -br.dz;
    const pz = br.dx;
    const look = pz >= 0 ? { x: px, z: pz } : { x: -px, z: -pz };
    const deckY = (p: Person) => {
      const u = (p.x - br.x) * br.dx + (p.z - br.z) * br.dz;
      if (Math.abs(u) > br.half) return 0;
      return 0.17 + 0.35 * Math.cos((u / br.half) * Math.PI * 0.5);
    };
    const pair = [new Person(w, adult(rng), x + px * 0.35, z + pz * 0.35, 1.3), new Person(w, rng.chance(0.25) ? kid(rng) : adult(rng), x - px * 0.35, z - pz * 0.35, 1.3)];
    const mid = { x: br.x + br.dx * dir * 0.2, z: br.z + br.dz * dir * 0.2 };
    const stories = pair.map((p, i) => {
      const s = i ? -0.35 : 0.35;
      const on = (fn: Step): Step => (dt, t) => {
        const r = fn(dt, t);
        p.y = deckY(p);
        p.sfx = p.y > 0 ? 'wood' : 'snow';
        p.place();
        return r;
      };
      return new Story(self, [
        on(walk(p, mid.x + px * s, mid.z + pz * s)),
        once(() => p.face(p.x + look.x, p.z + look.z)),
        hold(self, rng.range(3, 5)),
        // One of them points something out on the ice; then both lean on the rail.
        hold(self, i === 0 ? 2.5 : 1, (u) => i === 0 && arms(p.fig, 0, -1.5 * Math.sin(u * Math.PI)), true),
        hold(self, rng.range(5, 9), () => (bend(p.fig, 0.25), arms(p.fig, -0.8))),
        once(() => (bend(p.fig, 0), arms(p.fig, 0), i === 0 && w.cue('finish', br.x, br.z))),
        on(walk(p, end.x + px * s, end.z + pz * s)),
      ], [once(() => (bend(p.fig, 0), arms(p.fig, 0))), on(walk(p, end.x + px * s, end.z + pz * s))]);
    });
    return together(self, stories);
  },
};

// =====================================================================================
// 4. A bird watcher up in the hide
// =====================================================================================

export const birdWatch: ActivityDef = {
  id: 'hide-birdwatch',
  radius: 0.8,
  weight: 14,
  needs: ['hide'],
  life: [80, 170],
  at: (w) => place(w, 'hide'),
  spawn(w, x, z, rng) {
    const h = place<{ foot: Pt; top: Pt; seat: Pt; h: number }>(w, 'hide');
    const self: Activity = { update() {} };
    const p = new Person(w, adult(rng, { coat: rng.pick([0x3f5a3a, 0x5a5a3a, 0x6a5a40, 0x3a4a4a]) }), x, z, 1.4);
    const f = p.fig;
    const bino = box(0.3, 0.14, 0.14, 0x22222a, 0, 1.08, 0.3, f.torso);
    bino.visible = false;
    const H = h.h + 0.18;
    const climb = (up: boolean): Step => {
      let u = 0;
      return (dt, t) => {
        u = Math.min(1, u + dt / 4);
        const k = up ? u : 1 - u;
        p.x = h.foot.x;
        p.z = h.foot.z + (h.top.z - h.foot.z) * k;
        p.y = H * k;
        p.hx = 0;
        p.hz = -1;
        arms(f, -2.4 + Math.sin(t * 6) * 0.4, -2.4 - Math.sin(t * 6) * 0.4);
        f.legL.rotation.x = Math.sin(t * 6) * 0.5;
        f.legR.rotation.x = -Math.sin(t * 6) * 0.5;
        if (Math.floor(u * 8) !== Math.floor((u - dt / 4) * 8)) w.sound('wood', p.x, p.z);
        p.place();
        return u >= 1;
      };
    };
    // Now and then a few birds cross the sky in front of the hide: real birds that fly in from beyond one edge
    // of the view and out past the other (never popping up mid-screen).
    const far = () => Math.max(w.cam.hx, w.cam.hz) + 8;
    const flock: Bird[] = [];
    for (let i = 0; i < 4; i++) {
      const b = new Bird(w, rng, rng.pick(BIRD_COLORS), 0, 0);
      b.g.visible = false;
      flock.push(b);
    }
    const fz = h.seat.z + rng.range(4, 8);
    let launched = 0; // birds sent so far on this crossing
    let ft = -1;
    let fdir = 1;
    const flockBusy = () => flock.some((b) => b.busy);
    const watch = hold(self, rng.range(30, 60), (_u, t, dt) => {
      bino.visible = true;
      arms(f, -1.45);
      bend(f, -0.05);
      f.group.rotation.y = Math.sin(t * 0.25) * 0.6;
      if (ft < 0 && !flockBusy() && rng.chance(dt * 0.08)) (ft = 0), (launched = 0), (fdir = rng.chance(0.5) ? 1 : -1);
      if (ft >= 0) {
        ft += dt;
        while (launched < flock.length && ft > launched * 0.45) {
          const b = flock[launched];
          b.x = w.cam.target.x - fdir * far();
          b.z = fz + (launched % 2) * 0.8;
          b.g.visible = true;
          b.flyTo(w.cam.target.x + fdir * far(), fz + (launched % 2) * 0.8 + rng.range(-1, 1), 3);
          launched++;
        }
        if (launched >= flock.length) ft = -1;
      }
    });
    const tickFlock = (dt: number, t: number) => {
      for (const b of flock) {
        b.update(dt, t);
        if (b.g.visible && !b.busy) b.g.visible = false; // landed beyond the far edge: gone
      }
    };
    const steps: Step[] = [
      walk(p, h.foot.x, h.foot.z + 0.2),
      climb(true),
      once(() => {
        stride(f, 0);
        arms(f, 0);
      }),
      walk(p, h.seat.x, h.seat.z, 1),
      once(() => p.face(p.x, p.z + 1)),
      watch,
      (_dt) => !flockBusy(),
      once(() => {
        bino.visible = false;
        arms(f, 0);
        p.place();
      }),
      walk(p, h.top.x, h.top.z, 1),
      climb(false),
      once(() => (p.stand(), (p.y = 0))),
      walk(p, h.foot.x + 0.4, h.foot.z + 1.4),
    ];
    // Ending early: come back down the ladder first.
    let up = false;
    const down = climb(false);
    const wrap: Step[] = [
      (_dt) => !flockBusy(),
      once(() => {
        bino.visible = false;
        up = p.y > 0.5;
      }),
      (dt) => !up || p.go(h.top.x, h.top.z, dt, 1),
      (dt, t) => !up || down(dt, t),
      once(() => p.stand()),
    ];
    const act = together(self, [new Story(self, steps, wrap)]);
    const base = act.update;
    act.update = (dt, t) => {
      base(dt, t);
      tickFlock(dt, t);
    };
    return act;
  },
};

// =====================================================================================
// 5. Drawing water at the well
// =====================================================================================

export const wellWater: ActivityDef = {
  id: 'well-water',
  radius: 0.8,
  weight: 12,
  needs: ['well'],
  life: [50, 110],
  at: (w) => place(w, 'well'),
  spawn(w, x, z, rng) {
    const wl = place<{ centre: Pt; axle: number; hang: { by: number; bucket: THREE.Mesh; rope: THREE.Line } }>(w, 'well');
    const self: Activity = { update() {} };
    const p = new Person(w, adult(rng), x, z, 1.4);
    const f = p.fig;
    const c = wl.centre;
    const { bucket, rope } = wl.hang;
    const pail = box(0.34, 0.36, 0.34, rng.pick([0x5a6a7a, 0x8a3a2a, 0x6a6a6a]), 0, 0, 0);
    w.cam.place(pail, c.x + 1.0, c.z + 1.1);
    w.scene.add(pail);
    let by = wl.hang.by;
    const setRope = () => {
      wl.hang.by = by;
      w.cam.place(bucket, c.x, c.z, by);
      const a = rope.geometry.getAttribute('position') as THREE.BufferAttribute;
      a.setXYZ(0, c.x, wl.axle, c.z);
      a.setXYZ(1, c.x, by + 0.32, c.z);
      a.needsUpdate = true;
    };
    const crank = (to: number, sec: number): Step => {
      let from = by;
      let first = true;
      return hold(self, sec, (u, t) => {
        if (first) (first = false), (from = by);
        by = from + (to - from) * Math.min(1, u * 1.2);
        armsCrank(f, t);
        setRope();
        if (Math.sin(t * 5) > 0.97) w.sound('wood', c.x, c.z);
      }, true);
    };
    const steps: Step[] = [walk(p, c.x + 1.45, c.z + 0.35), once(() => p.face(c.x, c.z))];
    for (let k = rng.int(1, 2); k > 0; k--)
      steps.push(
        crank(-0.4, 3),
        hold(self, 1, undefined, true),
        once(() => w.sound('bubble', c.x, c.z)),
        crank(1.2, 5),
        once(() => arms(f, -1.2)),
        // Tip it into the pail by the well, then let it swing back to hang where it was.
        hold(self, 1.6, (u) => {
          w.cam.place(bucket, c.x + 0.7 * u, c.z + 0.8 * u, 1.2 - 0.3 * u);
          bucket.rotation.z = -u * 1.4;
        }, true),
        once(() => w.sound('bubble', c.x + 1, c.z + 1)),
        hold(self, 1.0, (u) => {
          w.cam.place(bucket, c.x + 0.7 * (1 - u), c.z + 0.8 * (1 - u), 0.9 + 0.3 * u);
          bucket.rotation.z = -(1 - u) * 1.4;
        }, true),
        once(() => {
          bucket.rotation.z = 0;
          by = 1.2;
          setRope();
        }),
      );
    steps.push(
      once(() => arms(f, 0)),
      walk(p, c.x + 1.3, c.z + 1.5),
      hold(self, 0.8, (u) => bend(f, Math.sin(u * Math.PI) * 0.7), true),
      once(() => {
        f.armR.add(pail);
        pail.position.set(0, -0.95, 0);
        w.cue('finish', p.x, p.z);
      }),
      walk(p, p.x + rng.range(-3, 3), p.z + rng.range(2, 3.5)),
    );
    // Asked to stop mid-task: the bucket goes back to hanging at rest.
    return together(self, [new Story(self, steps, [once(() => ((bucket.rotation.z = 0), (by = 1.2), setRope(), p.stand()))])]);
  },
};

function armsCrank(f: Figure, t: number) {
  f.armR.rotation.x = -1.2 + Math.sin(t * 4) * 0.5;
  f.armL.rotation.x = -0.9 + Math.cos(t * 4) * 0.3;
}

// =====================================================================================
// 6. Lighting candles at the shrine at dusk
// =====================================================================================

export const shrineCandles: ActivityDef = {
  id: 'shrine-candles',
  radius: 0.8,
  weight: 14,
  needs: ['shrine'],
  life: [60, 120],
  // Only in the evening (and the night): this is a dusk ritual.
  at: (w) => (w.night > 0.12 ? place(w, 'shrine') : null),
  spawn(w, x, z, rng) {
    const sh = place<{ lantern: { x: number; y: number; z: number }; chapel: boolean }>(w, 'shrine');
    const self: Activity = { update() {} };
    const p = new Person(w, adult(rng, { hatStyle: rng.pick(['hood', 'beanie', 'hair'] as const) }), x, z, 1.2);
    const f = p.fig;
    const n = rng.int(1, 3);
    const lights: THREE.Mesh[] = [];
    const steps: Step[] = [walk(p, sh.lantern.x + 0.1, sh.lantern.z + 0.9), once(() => p.face(sh.lantern.x, sh.lantern.z))];
    for (let i = 0; i < n; i++) {
      steps.push(
        hold(self, 1.2, (u) => bend(f, 0.4 * u, 0.6 * u), true),
        once(() => {
          const cx = sh.lantern.x + (i - (n - 1) / 2) * 0.22;
          const cz = sh.lantern.z + 0.45;
          const candle = box(0.1, 0.22, 0.1, 0xf4ecd8, 0, 0, 0);
          w.cam.place(candle, cx, cz);
          w.scene.add(candle);
          const fl = flameMesh(w, 0xffc050, 0.08);
          w.cam.place(fl, cx, cz, 0.22);
          lights.push(fl);
          w.sound('tap', cx, cz);
        }),
        hold(self, 0.8, (u) => arms(f, -1.0 * (1 - u)), true),
      );
    }
    steps.push(
      once(() => {
        bend(f, 0);
        arms(f, -0.4);
        w.sound('chime', sh.lantern.x, sh.lantern.z);
        w.cue('finish', sh.lantern.x, sh.lantern.z);
      }),
      // Standing quietly, head bowed.
      hold(self, rng.range(10, 20), () => bend(f, 0.22)),
      once(() => p.stand()),
      walk(p, p.x + rng.range(-2, 2), p.z + 2.5),
    );
    const story = new Story(self, steps, [once(() => p.stand())]);
    track(self);
    self.update = (dt, t) => {
      lights.forEach((l, i) => (l.scale.y = 0.8 + 0.3 * Math.sin(t * 11 + i * 2) * Math.sin(t * 6.1 + i)));
      if (!self.done && story.update(dt, t)) self.done = true;
    };
    return self;
  },
};

// =====================================================================================
// 7. Kids sliding along the frozen creek
// =====================================================================================

export const creekSlide: ActivityDef = {
  id: 'creek-slide',
  radius: 0.8,
  weight: 12,
  needs: ['creek'],
  life: [60, 140],
  at: (w) => {
    const cr = place<{ pts: PathPt[] }>(w, 'creek');
    if (cr.pts.length < 24) return null;
    const p = cr.pts[Math.floor(cr.pts.length / 2)];
    const x = p.x - p.dz * (p.h + 1.4);
    const z = p.z + p.dx * (p.h + 1.4);
    return w.isFree(x, z, 0.8) ? { x, z } : null;
  },
  spawn(w, x, z, rng) {
    const pts = place<{ pts: PathPt[] }>(w, 'creek').pts;
    const self: Activity = { update() {} };
    const mid = Math.floor(pts.length / 2);
    const n = rng.int(2, 3);
    const at = (u: number) => {
      const i = Math.max(0, Math.min(pts.length - 2, Math.floor(u)));
      const f = Math.min(1, Math.max(0, u - i));
      const a = pts[i];
      const b = pts[i + 1];
      return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, a };
    };
    const stories = Array.from({ length: n }, (_, k) => {
      const p = new Person(w, kid(rng), x + k * 0.6, z + k * 0.3, rng.range(2.2, 2.8), 0.42);
      const f = p.fig;
      const span = Math.max(1, Math.min(14, mid - 1)); // in points (0.6 units each)
      const top = mid - span;
      const bank = (u: number) => {
        const q = at(u);
        return { x: q.x - q.a.dz * (q.a.h + 1.3), z: q.z + q.a.dx * (q.a.h + 1.3) };
      };
      const steps: Step[] = [hold(self, k * 1.5, undefined, true)];
      for (let r = rng.int(3, 6); r > 0; r--) {
        let u = top;
        let v = 0;
        let swish = 0;
        const run: Step = (dt) => {
          const b = bank(top);
          return p.go(b.x, b.z, dt);
        };
        const onto: Step = (dt) => {
          const q = at(top);
          return p.go(q.x, q.z, dt);
        };
        const slide: Step = (dt, t) => {
          if (v === 0) v = rng.range(3.8, 5);
          v = Math.max(0, v - dt * 1.4);
          u += (v * dt) / 0.6;
          const q = at(u);
          const nq = at(u + 0.5);
          p.x = q.x;
          p.z = q.z;
          p.hx = nq.x - q.x;
          p.hz = nq.z - q.z;
          stride(f, 0.3);
          arms(f, -1.5, -1.5);
          f.armL.rotation.z = 0.9;
          f.armR.rotation.z = -0.9;
          f.group.rotation.z = Math.sin(t * 4 + k) * 0.06;
          w.stamp(p.x, p.z, 0.8);
          if (t - swish > 0.6) (swish = t), w.sound('swish', p.x, p.z);
          p.place();
          if (v <= 0 || u >= pts.length - 2) {
            f.armL.rotation.z = f.armR.rotation.z = f.group.rotation.z = 0;
            arms(f, 0);
            return true;
          }
          return false;
        };
        steps.push(run, onto, slide, hold(self, rng.range(0.6, 1.6), undefined, true), (dt) => {
          const b = bank(u);
          return p.go(b.x, b.z, dt);
        });
      }
      steps.push(once(() => k === 0 && w.cue('finish', p.x, p.z)));
      return new Story(self, steps, [once(() => p.stand()), (dt) => {
        const b = bank(top + 2);
        return p.go(b.x, b.z, dt);
      }]);
    });
    return together(self, stories);
  },
};

// =====================================================================================
// 8. Reading against the giant tree
// =====================================================================================

export const treeReader: ActivityDef = {
  id: 'giant-reader',
  radius: 0.8,
  weight: 12,
  needs: ['giant'],
  life: [70, 160],
  at: (w) => place(w, 'giant'),
  spawn(w, x, z, rng) {
    const gt = place<{ trunk: Pt; r: number }>(w, 'giant');
    const self: Activity = { update() {} };
    const p = new Person(w, adult(rng), x, z, 1.4);
    const f = p.fig;
    const book = new THREE.Group();
    box(0.36, 0.26, 0.06, rng.pick([0x8a2a2a, 0x2a4a6a, 0x3a5a3a, 0x6a4a2a]), 0, 0, 0, book);
    box(0.32, 0.22, 0.05, 0xf0ead8, 0, 0.02, 0.04, book);
    book.position.set(0, 0.55, 0.42);
    book.rotation.x = -0.6;
    book.visible = false;
    f.torso.add(book);
    const seat = { x: gt.trunk.x + rng.range(-0.3, 0.3), z: gt.trunk.z + gt.r + 0.35 };
    let page = rng.range(4, 8);
    const steps: Step[] = [
      walk(p, seat.x, seat.z + 0.6),
      walk(p, seat.x, seat.z, 0.8),
      once(() => {
        p.face(seat.x, seat.z + 1);
        p.sit(0.12);
        f.torso.rotation.x = -0.18; // leaning back on the trunk
        book.visible = true;
        arms(f, -0.9);
      }),
      hold(self, rng.range(40, 90), (_u, t, dt) => {
        page -= dt;
        if (page < 0) {
          page = rng.range(5, 10);
          w.sound('leaf', p.x, p.z);
        }
        // A page turn is a quick flick of the right hand.
        f.armR.rotation.x = page > 9.5 - 0.5 ? -1.4 : -0.9;
        f.torso.rotation.x = -0.18 + Math.sin(t * 0.3) * 0.03;
      }),
      once(() => {
        book.visible = false;
        arms(f, 0);
      }),
      hold(self, 2, undefined, true),
      once(() => p.stand()),
      walk(p, seat.x + rng.range(-2, 2), seat.z + 2.5),
    ];
    return together(self, [new Story(self, steps, [once(() => ((book.visible = false), p.stand()))])]);
  },
};

// =====================================================================================
// Extras: the fishing hut, the bird feeder, the waterfall, the lake, the trail
// =====================================================================================

export const iceFisher: ActivityDef = {
  id: 'hut-fisher',
  radius: 0.8,
  weight: 10,
  needs: ['fishhut'],
  life: [80, 180],
  at: (w) => place(w, 'fishhut'),
  spawn(w, x, z, rng) {
    const fh = place<{ hole: Pt }>(w, 'fishhut');
    const self: Activity = { update() {} };
    const p = new Person(w, adult(rng, { hatStyle: rng.pick(['beanie', 'bobble', 'hood'] as const) }), x, z, 1.4);
    const f = p.fig;
    p.sfx = 'swish';
    const stool = box(0.4, 0.34, 0.4, rng.pick([0x5a6a7a, 0x8a3a2a]), 0, 0, 0);
    w.cam.place(stool, fh.hole.x + 0.75, fh.hole.z);
    w.scene.add(stool);
    const rod = box(0.04, 0.9, 0.04, 0x3a3030, 0, -1.4, 0.1, f.armR);
    rod.rotation.x = 0.6;
    const fish = box(0.12, 0.1, 0.36, 0xa8b8c8, 0, 0, 0);
    fish.visible = false;
    w.scene.add(fish);
    let catches = 0;
    const steps: Step[] = [
      walk(p, fh.hole.x + 0.75, fh.hole.z + 0.1),
      once(() => {
        p.face(fh.hole.x, fh.hole.z);
        p.sit(0.36);
      }),
    ];
    for (let k = rng.int(3, 6); k > 0; k--) {
      steps.push(hold(self, rng.range(8, 16), (_u, t) => {
        arms(f, -0.3, -0.9 + Math.max(0, Math.sin(t * 2.2)) * 0.15); // jigging
        bend(f, 0.2);
        p.sit(0.36);
      }));
      if (rng.chance(0.5))
        steps.push(
          hold(self, 1.0, (u) => arms(f, -0.3, -0.9 - u * 1.2), true),
          once(() => {
            fish.visible = true;
            catches++;
            w.sound('bubble', fh.hole.x, fh.hole.z);
          }),
          hold(self, 1.2, (u) => {
            w.cam.place(fish, fh.hole.x + 0.75 * u, fh.hole.z + 0.4 * u, 0.6 + Math.sin(u * Math.PI) * 0.8 - u * 0.5);
            fish.rotation.y = u * 6;
          }, true),
          once(() => {
            fish.visible = false;
            if (catches === 1) w.cue('finish', fh.hole.x, fh.hole.z);
          }),
        );
    }
    return together(self, [new Story(self, steps, [once(() => ((fish.visible = false), p.stand()))])]);
  },
};

export const feeder: ActivityDef = {
  id: 'birdhouse-feeder',
  radius: 0.8,
  weight: 10,
  needs: ['birdhouse'],
  life: [40, 90],
  at: (w) => place(w, 'birdhouse'),
  spawn(w, x, z, rng) {
    const bh = place<{ post: Pt }>(w, 'birdhouse');
    const self: Activity = { update() {} };
    const p = new Person(w, rng.chance(0.3) ? kid(rng) : adult(rng), x, z, 1.4);
    const f = p.fig;
    const bag = box(0.26, 0.3, 0.2, 0xd8c8a0, 0, -0.95, 0.05, f.armL);
    // Songbirds fly in from beyond the view when the seed is out, peck at it, and fly off when the person leaves.
    const nb = rng.int(3, 5);
    const side = rng.chance(0.5) ? 1 : -1;
    const far = Math.max(w.cam.hx, w.cam.hz) + 8;
    const birds: Bird[] = [];
    for (let i = 0; i < nb; i++) birds.push(new Bird(w, rng, rng.pick(BIRD_COLORS), bh.post.x + side * far, bh.post.z - 3 + rng.range(-3, 3)));
    const sent = birds.map(() => false);
    let clock = 0;
    const birdsCome: Step = (dt) => {
      clock += dt;
      birds.forEach((b, i) => {
        if (!sent[i] && clock > 0.6 + i * 0.8) {
          sent[i] = true;
          b.flyTo(bh.post.x + rng.range(-1.2, 1.2), bh.post.z + rng.range(0.5, 1.5), 2.6);
        }
      });
      return sent.every(Boolean);
    };
    const departed = birds.map(() => false);
    const birdsLeave: Step = () => {
      let all = true;
      birds.forEach((b, i) => {
        if (!departed[i]) {
          if (!sent[i]) (departed[i] = true), (b.g.visible = false); // never came: still far off
          else if (!b.busy) {
            departed[i] = true;
            b.peck = 0;
            b.flyTo(bh.post.x - side * far, bh.post.z - 4 + rng.range(-3, 3), 3.5);
            all = false;
          } else all = false;
        } else if (b.busy) all = false;
        else b.g.visible = false;
      });
      return all;
    };
    const steps: Step[] = [
      walk(p, bh.post.x + 0.1, bh.post.z + 0.75),
      once(() => p.face(bh.post.x, bh.post.z)),
      // Topping up the tray, then scattering a handful on the snow.
      hold(self, 3, (u, t) => arms(f, -2.0 + Math.sin(t * 5) * 0.15 * u, -2.2), true),
      once(() => w.sound('tap', bh.post.x, bh.post.z)),
      hold(self, 1.5, (u) => arms(f, -0.3, -1.2 + Math.sin(u * 9) * 0.4), true),
      once(() => {
        for (let i = 0; i < 10; i++) w.stamp(bh.post.x + rng.range(-1, 1), bh.post.z + rng.range(0.4, 1.4), 0.35);
        arms(f, 0);
      }),
      walk(p, bh.post.x + rng.range(-1, 1), bh.post.z + 3.2),
      once(() => p.face(bh.post.x, bh.post.z)),
      birdsCome,
      hold(self, rng.range(15, 30), (_u, t) => {
        bend(f, Math.sin(t * 0.5) * 0.04);
        arms(f, -0.2);
        for (const b of birds) b.think(rng, bh.post.x, bh.post.z + 1.0, 1.6, 0.9);
      }),
      // The bag goes into a coat pocket (hip), not away into thin air.
      hold(self, 0.7, (u) => arms(f, 0, -0.2 - 0.8 * Math.sin(u * Math.PI)), true),
      once(() => {
        f.torso.add(bag);
        bag.position.set(0.4, -0.3, 0.12);
        arms(f, 0);
        w.cue('finish', p.x, p.z);
      }),
      birdsLeave,
    ];
    const act = together(self, [new Story(self, steps, [once(() => p.stand()), birdsLeave])]);
    const base = act.update;
    act.update = (dt, t) => {
      base(dt, t);
      for (const b of birds) b.update(dt, t);
    };
    return act;
  },
};

export const fallsVisit: ActivityDef = {
  id: 'falls-visit',
  radius: 0.8,
  weight: 10,
  needs: ['falls'],
  life: [40, 90],
  at: (w) => place(w, 'falls'),
  spawn(w, x, z, rng) {
    const fl = place<{ pool: Pt }>(w, 'falls');
    const self: Activity = { update() {} };
    const p = new Person(w, adult(rng), x, z, 1.3);
    const f = p.fig;
    const cam = box(0.24, 0.18, 0.14, 0x2a2a30, 0, 1.0, 0.32, f.torso);
    cam.visible = false;
    const steps: Step[] = [];
    for (let k = rng.int(2, 3); k > 0; k--) {
      const sx = fl.pool.x + rng.range(-2.4, 2.4);
      const sz = fl.pool.z + rng.range(2.4, 3.4);
      steps.push(
        walk(p, sx, sz),
        once(() => p.face(fl.pool.x, fl.pool.z - 2)),
        hold(self, rng.range(3, 6), () => bend(f, -0.12)), // looking up at the ice
        once(() => ((cam.visible = true), arms(f, -1.5))),
        hold(self, 1.2, undefined, true),
        once(() => w.sound('tap', p.x, p.z)),
        hold(self, 0.8, undefined, true),
        once(() => ((cam.visible = false), arms(f, 0), bend(f, 0))),
      );
    }
    steps.push(once(() => w.cue('finish', p.x, p.z)), walk(p, x + rng.range(-2, 2), z + 1.5));
    return together(self, [new Story(self, steps, [once(() => ((cam.visible = false), p.stand()))])]);
  },
};

export const lakeGaze: ActivityDef = {
  id: 'lake-gaze',
  radius: 0.8,
  weight: 10,
  needs: ['lake'],
  life: [50, 110],
  at: (w) => {
    const l = place<{ shore: Pt }>(w, 'lake');
    return w.isFree(l.shore.x, l.shore.z, 0.8) ? l.shore : null;
  },
  spawn(w, x, z, rng) {
    const lk = place<{ shore: Pt; ice: Pt; jetty: boolean }>(w, 'lake');
    const self: Activity = { update() {} };
    const people = [new Person(w, adult(rng), x, z, 1.3), ...(rng.chance(0.6) ? [new Person(w, rng.chance(0.5) ? kid(rng) : adult(rng), x + 0.7, z + 0.3, 1.3)] : [])];
    const stories = people.map((p, i) => {
      const off = i * 0.7;
      const end = lk.jetty ? { x: lk.x + off * 0.5, z: lk.z + off * 0.3 } : { x: lk.ice.x + off, z: lk.ice.z };
      return new Story(self, [
        walk(p, lk.x + off * 0.5, lk.z + off * 0.3),
        (dt) => {
          p.sfx = lk.jetty ? 'wood' : 'swish';
          return p.go(end.x, end.z, dt);
        },
        once(() => p.face(lk.ice.x + (lk.ice.x - lk.x) * 3, lk.ice.z + (lk.ice.z - lk.z) * 3)),
        hold(self, rng.range(10, 20), (_u, t) => bend(p.fig, Math.sin(t * 0.4 + i) * 0.03)),
        once(() => i === 0 && w.cue('finish', p.x, p.z)),
        walk(p, lk.shore.x + off, lk.shore.z),
      ], [once(() => p.stand()), walk(p, lk.shore.x + off, lk.shore.z)]);
    });
    return together(self, stories);
  },
};

/** Someone following the packed trail through the chunk: a walker, a skier, or a pair with a dog-less stroll. */
export const trailWalk: ActivityDef = {
  id: 'trail-walk',
  radius: 0.6,
  weight: 4,
  max: 2,
  needs: ['trail'],
  life: [40, 90],
  at: (w, rng) => {
    const tr = place<{ pts: PathPt[] }>(w, 'trail');
    const p = rng.chance(0.5) ? tr.pts[2] : tr.pts[tr.pts.length - 3];
    return w.isFree(p.x, p.z, 0.6) ? { x: p.x, z: p.z } : null;
  },
  spawn(w, x, z, rng) {
    const pts = place<{ pts: PathPt[] }>(w, 'trail').pts;
    const self: Activity = { update() {} };
    const fwd = Math.hypot(pts[0].x - x, pts[0].z - z) < Math.hypot(pts[pts.length - 1].x - x, pts[pts.length - 1].z - z);
    const route = fwd ? pts.slice(2) : pts.slice(0, -2).reverse();
    const ski = rng.chance(0.4);
    const p = new Person(w, adult(rng), x, z, ski ? 2.4 : rng.range(1.3, 1.8), ski ? 1.1 : 0.6);
    const f = p.fig;
    if (ski) {
      // Cross-country skis and poles; skis glide, so the stride is long and smooth.
      box(0.1, 0.05, 1.8, 0x8a3a2a, 0, -0.82, 0.3, f.legL);
      box(0.1, 0.05, 1.8, 0x8a3a2a, 0, -0.82, 0.3, f.legR);
      box(0.04, 1.1, 0.04, 0x2a2a30, 0, -1.6, 0, f.armL);
      box(0.04, 1.1, 0.04, 0x2a2a30, 0, -1.6, 0, f.armR);
      p.sfx = 'swish';
      p.prints = 0.5;
    } else if (rng.chance(0.5)) box(0.5, 0.6, 0.26, rng.pick([0x6a4a3a, 0x3a5a3a, 0x8a3a2a]), 0, 0.25, -0.34, f.torso); // a backpack
    const steps: Step[] = [];
    const stopAt = rng.int(Math.floor(route.length * 0.3), Math.floor(route.length * 0.6));
    route.forEach((q, i) => {
      if (i % 3) return;
      steps.push(walk(p, q.x + q.dz * 0.4, q.z - q.dx * 0.4));
      if (!ski && Math.abs(i - stopAt) < 2) steps.push(once(() => p.face(p.x, p.z + 1)), hold(self, rng.range(3, 6)));
    });
    return together(self, [new Story(self, steps, [once(() => p.stand())])]);
  },
};

// =====================================================================================
// Vast lakes: walking across the ice, a seat on the bank
// =====================================================================================

/**
 * Walking across a frozen lake along the gentle line `iceroute` lays over the
 * ice (sites.ts): alone, as a pair, or a grown-up with a child. They stop to
 * look out, to peer down through the ice or to point, a child may take a short
 * slide, and every step leaves a print on the ice.
 */
export const iceCrossing: ActivityDef = {
  id: 'ice-crossing',
  radius: 0.8,
  weight: 9,
  max: 3,
  needs: ['iceroute'],
  life: [60, 130],
  at: (w, rng) => {
    const pts = place<{ pts: PathPt[] }>(w, 'iceroute').pts;
    const p = rng.chance(0.5) ? pts[0] : pts[pts.length - 1];
    return w.isFree(p.x, p.z, 0.8) ? { x: p.x, z: p.z } : null;
  },
  spawn(w, x, z, rng) {
    const pts = place<{ pts: PathPt[] }>(w, 'iceroute').pts;
    const fwd = Math.hypot(pts[0].x - x, pts[0].z - z) < Math.hypot(pts[pts.length - 1].x - x, pts[pts.length - 1].z - z);
    const route = fwd ? pts.slice(1) : pts.slice(0, -1).reverse();
    const self: Activity = { update() {} };
    const mode = rng.pick(['solo', 'solo', 'pair', 'family']);
    const n = mode === 'solo' ? 1 : 2;
    const speed = rng.range(1.3, 1.8);
    // Where along the route the party stops, and what they do there.
    const stops = new Map<number, 'look' | 'peer' | 'point' | 'slide'>();
    const hi = route.length - 2;
    stops.set(Math.max(1, Math.floor(hi * rng.range(0.25, 0.45))), rng.pick(['look', 'peer', 'point']));
    if (rng.chance(0.7)) stops.set(Math.max(2, Math.floor(hi * rng.range(0.6, 0.8))), rng.pick(['look', 'look', 'point', 'slide']));
    const stories = Array.from({ length: n }, (_, k) => {
      const child = mode === 'family' && k === 1;
      const p = new Person(w, child ? kid(rng) : adult(rng), x, z, speed * (child ? 1.15 : 1), child ? 0.42 : 0.6);
      p.sfx = rng.chance(0.4) ? 'tap' : 'swish';
      const side = n === 1 ? 0 : k === 0 ? -0.6 : 0.6;
      const f = p.fig;
      const steps: Step[] = [];
      let slid = 0;
      route.forEach((q, i) => {
        const tx = q.x - q.dz * side;
        const tz = q.z + q.dx * side;
        steps.push(walk(p, tx, tz));
        const stop = stops.get(i);
        if (!stop) return;
        const lat = rng.chance(0.5) ? 1 : -1; // which side of the lake to look at
        const lx = tx - q.dz * 6 * lat;
        const lz = tz + q.dx * 6 * lat;
        if (stop === 'look') {
          steps.push(once(() => p.face(lx, lz)), hold(self, rng.range(4, 9), (_u, t) => bend(f, Math.sin(t * 0.5 + k) * 0.03)));
        } else if (stop === 'peer') {
          // Crouching over the ice to see what is under it.
          steps.push(
            once(() => p.face(tx + q.dz * 0.3, tz + q.dx * 0.3)),
            hold(self, 1.0, (u) => bend(f, 0.4 * u), true),
            hold(self, rng.range(3, 6), (_u, t) => bend(f, 0.4 + Math.sin(t * 1.3) * 0.03)),
            hold(self, 0.8, (u) => bend(f, 0.4 * (1 - u)), true),
            once(() => bend(f, 0)),
          );
        } else if (stop === 'point') {
          steps.push(
            once(() => p.face(lx, lz)),
            hold(self, 1.0, (u) => arms(f, -0.3, -1.5 * u), true),
            hold(self, rng.range(2.5, 4.5), (_u, t) => arms(f, -0.3, -1.5 + Math.sin(t * 2) * 0.05)),
            once(() => arms(f, 0)),
          );
        } else if (child || n === 1) {
          // A short slide along the way, arms out for balance.
          steps.push(
            once(() => p.face(q.x + q.dx * 6, q.z + q.dz * 6)),
            hold(self, 1.3, (u, _t, dt) => {
              stride(f, 0);
              arms(f, -0.5, -0.5);
              p.x += q.dx * 2.6 * (1 - u) * dt;
              p.z += q.dz * 2.6 * (1 - u) * dt;
              p.place();
              slid += dt;
              if (slid > 0.12) {
                slid = 0;
                w.stamp(p.x, p.z, 0.5);
              }
            }, true),
            once(() => (arms(f, 0), w.sound('swish', p.x, p.z))),
          );
        }
      });
      steps.push(once(() => k === 0 && w.cue('finish', p.x, p.z)));
      return new Story(self, steps, [once(() => p.stand())]);
    });
    return together(self, stories);
  },
};

/** Sitting on the bank bench looking out over the lake, one person or two, with a warm drink. */
export const lakeBench: ActivityDef = {
  id: 'lake-bench',
  radius: 1,
  weight: 12,
  needs: ['lakebench'],
  life: [50, 120],
  at: (w) => {
    const b = place<{ face: Pt }>(w, 'lakebench');
    const p = { x: b.x + b.face.x * 2.6, z: b.z + b.face.z * 2.6 };
    return w.isFree(p.x, p.z, 0.8) ? p : null;
  },
  spawn(w, x, z, rng) {
    const b = place<{ face: Pt }>(w, 'lakebench');
    const fx = b.face.x;
    const fz = b.face.z;
    const self: Activity = { update() {} };
    const n = rng.chance(0.45) ? 2 : 1;
    const stories = Array.from({ length: n }, (_, k) => {
      const p = new Person(w, k === 1 && rng.chance(0.4) ? kid(rng) : adult(rng), x + k * 0.7, z, 1.3);
      const f = p.fig;
      const sx = b.x + fz * (n === 1 ? 0 : k === 0 ? -0.45 : 0.45);
      const sz = b.z - fx * (n === 1 ? 0 : k === 0 ? -0.45 : 0.45);
      const cup = box(0.14, 0.18, 0.14, rng.pick([0xe8e0d0, 0xb83a32, 0x3a7a8a]), 0, -0.95, 0.12, f.armR);
      cup.visible = false;
      const steps: Step[] = [
        walk(p, sx + fx * 0.9, sz + fz * 0.9),
        // Turn round and sit, looking out over the ice.
        walk(p, sx, sz, 0.8),
        once(() => {
          p.face(sx + fx * 5, sz + fz * 5);
          p.sit(0.7);
        }),
      ];
      for (let i = rng.int(2, 4); i > 0; i--) {
        steps.push(hold(self, rng.range(6, 14), (_u, t) => (p.sit(0.7), arms(f, -0.1, -0.1), bend(f, Math.sin(t * 0.35 + k * 2) * 0.03))));
        if (rng.chance(0.5))
          steps.push(
            once(() => (cup.visible = true)),
            hold(self, 1.0, (u) => (p.sit(0.7), arms(f, -0.2, -0.9 - u * 0.9)), true),
            hold(self, 1.2, () => (p.sit(0.7), arms(f, -0.2, -1.8)), true),
            hold(self, 0.8, (u) => (p.sit(0.7), arms(f, -0.2, -1.8 + u * 1.7)), true),
            once(() => (cup.visible = false)),
          );
      }
      steps.push(once(() => k === 0 && w.cue('finish', p.x, p.z)));
      return new Story(self, steps, [once(() => ((cup.visible = false), p.stand())), walk(p, sx + fx * 1.0, sz + fz * 1.0)]);
    });
    return together(self, stories);
  },
};

export const SPOTS: ActivityDef[] = [campfire, campRestock, chopping, bridgeWalk, birdWatch, wellWater, shrineCandles, creekSlide, treeReader, iceFisher, feeder, fallsVisit, lakeGaze, trailWalk, iceCrossing, lakeBench];

// Dev aid: `&spot=<id prefix>` makes matching activities near-certain wherever
// their place exists, to watch one through its whole arc.
if (import.meta.env.DEV && typeof location !== 'undefined') {
  const want = (new URLSearchParams(location.search).get('spot') ?? '').split(',').filter(Boolean);
  if (want.length) for (const d of SPOTS) if (want.some((p) => d.id.startsWith(p))) (d.weight = 1e4), (d.max = 3);
}
