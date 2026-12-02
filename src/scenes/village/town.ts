// Life on the square and in the shops. Every activity has an arc: people
// arrive, do one thing you can follow, finish calmly and go. Props an activity
// brings (a train set, ladders) are its own top-level objects: the director
// builds them piece by piece once the people arrive, and `packUp` takes them
// apart again. Things made during the activity (a garland, an ice sculpture)
// are added later, in a ground-level group, so they stay behind.
import { Lapper } from './skate';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RNG } from '../../engine/rng';
import { box, lam } from '../../engine/kit';
import { Walker, makeElf, makeSanta, makeMrsClaus, arms, bend, stride, arc } from '../../engine/actors';
import type { Activity, ActivityDef, Place, World } from '../../engine/world';
import { Script, Step, walk, wait, once, slide, elfWalker, hold, holdPose, makePresent, makeReindeer, pal, scripted, WRAPS, reachable, nextReachable, laneStart } from './props';
import { doorsOf, DoorPlace, LanePlace } from './region';
import { Courier, Pile, Resident } from './flow';

const ICE = 0xcfe4f4;
type Pts = Place & { pts: { x: number; z: number }[] };
const stepOf = (d: DoorPlace, k = 1) => ({ x: d.x + d.dx * k, z: d.z + d.dz * k });
const shopsOf = (w: World) => Object.keys(w.places).filter((k) => k.startsWith('shop_')).map((k) => ({ kind: k.slice(5), door: w.places[k] as DoorPlace }));

/** Through a door and out of sight, then back out after a while (with something new in hand). */
function inAndOut(wk: Walker, rng: RNG, door: () => DoorPlace, stay: [number, number], onOut?: () => void, pose?: () => void): Step[] {
  let d: DoorPlace;
  return [
    walk(wk, () => ((d = door()), stepOf(d)), pose),
    { tick: (dt, t) => (pose?.(), slide(wk, d.x, d.z, dt, t)) },
    once(() => ((wk.fig.group.visible = false), wk.w.sound('wood', wk.x))),
    wait(rng, stay[0], stay[1]),
    once(() => ((wk.fig.group.visible = true), onOut?.())),
    { tick: (dt, t) => (pose?.(), slide(wk, d.x + d.dx, d.z + d.dz, dt, t)) },
  ];
}

/** What a shopper carries out of each kind of shop. */
function parcel(rng: RNG, kind: string): THREE.Object3D {
  const g = new THREE.Group();
  if (kind === 'toys' || kind === 'workshop') return makePresent(rng, 0.45);
  if (kind === 'bakery') box(0.5, 0.2, 0.3, 0xd89a50, 0, 0, 0, g);
  else if (kind === 'sweets') box(0.3, 0.36, 0.2, 0xf6f2ee, 0, 0, 0, g), box(0.32, 0.1, 0.22, 0xe8508a, 0, 0.2, 0, g);
  else if (kind === 'hats') box(0.44, 0.34, 0.44, rng.pick([0xc0302e, 0x2a5a9a, 0x5a2a6a]), 0, 0, 0, g), box(0.46, 0.06, 0.46, 0xf0d040, 0, 0.18, 0, g);
  else if (kind === 'candles') box(0.1, 0.4, 0.1, 0xf6f2ee, 0, 0, 0, g), box(0.08, 0.1, 0.08, 0xffd24a, 0, 0.4, 0, g);
  else if (kind === 'books') box(0.36, 0.1, 0.28, rng.pick([0xc0302e, 0x2a5a9a, 0x2f7a4a]), 0, 0, 0, g), box(0.34, 0.1, 0.26, 0xe0b040, 0, 0.1, 0, g);
  else if (kind === 'cocoa') box(0.16, 0.22, 0.16, 0xf6f2ee, 0, 0, 0, g);
  else if (kind === 'post') box(0.4, 0.06, 0.3, 0xf8f4ea, 0, 0, 0, g);
  else box(0.5, 0.4, 0.4, 0x8a6a40, 0, 0, 0, g);
  return g;
}

/** A shopper visits one or two shops, comes out with a parcel each time, then heads home. */
export const shopper: ActivityDef = {
  id: 'shopper',
  radius: 0.5,
  weight: 6,
  max: 3,
  needs: ['door0'],
  at: (w, rng) => (shopsOf(w).length ? w.spot(0.5, rng) : null),
  spawn(w, x, z, rng) {
    const shops = shopsOf(w);
    const wk = elfWalker(w, rng, x, z, { speed: rng.range(1.6, 2.1) });
    let bag: THREE.Object3D | null = null;
    const pose = () => bag && holdPose(wk.fig);
    const steps: Step[] = [];
    for (let i = 0, n = rng.int(1, 2); i < n; i++) {
      const s = rng.pick(shops);
      steps.push(...inAndOut(wk, rng, () => s.door, [3, 8], () => (bag?.removeFromParent(), hold(wk.fig, (bag = parcel(rng, s.kind)), 0.2, 0.5)), pose));
    }
    const homes = doorsOf(w.places).filter((d) => !shops.some((s) => s.door.x === d.x && s.door.z === d.z));
    if (homes.length) steps.push(...inAndOut(wk, rng, () => rng.pick(homes), [1, 1], undefined, pose));
    return scripted([new Script(steps, false)]);
  },
};

/** A shopkeeper comes out to sweep the step, tidies the window display, and goes back in. */
export const shopkeeper: ActivityDef = {
  id: 'shopkeeper',
  radius: 0.5,
  weight: 4,
  max: 2,
  at: (w, rng) => {
    const s = shopsOf(w);
    return s.length ? stepOf(rng.pick(s).door, 1.4) : null;
  },
  spawn(w, x, z, rng, home) {
    const shop = shopsOf(w).sort((a, b) => Math.hypot(a.door.x - x, a.door.z - z) - Math.hypot(b.door.x - x, b.door.z - z))[0];
    const d = shop.door;
    const wk = elfWalker(w, rng, d.x, d.z, { home, coat: 0xf0ece4 });
    wk.fig.group.visible = false;
    const broom = new THREE.Group();
    box(0.06, 1.3, 0.06, 0x8a6a40, 0, -0.9, 0, broom);
    box(0.36, 0.3, 0.14, 0xc8a850, 0, -1.2, 0.05, broom);
    broom.rotation.x = 0.4;
    hold(wk.fig, broom, 0.3, 0.4);
    const side = rng.pick([-1, 1]);
    const script = new Script(
      [
        once(() => ((wk.fig.group.visible = true), w.sound('wood', d.x))),
        { tick: (dt, t) => slide(wk, d.x + d.dx, d.z + d.dz, dt, t) },
        // Sweeping: side to side across the step, the broom swishing.
        {
          dur: () => rng.range(8, 12),
          tick: (dt, t, u) => {
            wk.x = d.x + d.dx + Math.sin(u * 6) * 1.2;
            wk.z = d.z + d.dz + 0.2;
            wk.face(wk.x, wk.z + 3);
            wk.place();
            // The swept snow is pressed back from the step as he goes.
            w.stamp(wk.x + wk.hx * 0.55, wk.z + wk.hz * 0.55, 1.6, 3);
            arms(wk.fig, -0.7 + Math.sin(t * 5) * 0.4, -0.7 + Math.sin(t * 5) * 0.4);
            broom.rotation.z = Math.sin(t * 5) * 0.5;
            if (Math.sin(t * 5) > 0.98) w.sound('swish', wk.x);
            void dt;
          },
        },
        // The broom is stood against the wall beside the door.
        walk(wk, () => ({ x: d.x + side * 1.5, z: d.z + d.dz * 1.3 })),
        once(() => {
          broom.rotation.set(0, 0, 0);
          w.scene.add(broom);
          broom.scale.setScalar(1);
          broom.position.set(d.x + side * 1.0 + d.dx * 0.5, 1.2, d.z + d.dz * 0.5);
          broom.rotation.z = -side * 0.12;
          arms(wk.fig, 0);
          w.sound('wood', d.x);
        }),
        // Then reaching into the window to straighten the display.
        walk(wk, () => ({ x: d.x + side * 2.2, z: d.z + 0.9 })),
        once(() => wk.face(wk.x, wk.z - 3)),
        { dur: () => rng.range(4, 7), tick: (_dt, t) => (bend(wk.fig, 0.25), arms(wk.fig, -1.4 + Math.sin(t * 3) * 0.3, -1.2)) },
        once(() => (bend(wk.fig, 0), arms(wk.fig, 0))),
        walk(wk, () => stepOf(d)),
        // The broom comes in with him.
        once(() => {
          hold(wk.fig, broom, 0.3, 0.4);
          broom.rotation.set(0.4, 0, 0);
        }),
        { tick: (dt, t) => slide(wk, d.x, d.z, dt, t) },
        once(() => (broom.removeFromParent(), (wk.fig.group.visible = false), w.sound('wood', d.x))),
      ],
      false,
    );
    return scripted([script]);
  },
};

/** At dusk the lamplighter makes the round of the posts with a long pole, touching each lantern. */
export const lamplighter: ActivityDef = {
  id: 'lamplighter',
  radius: 0.5,
  weight: 5,
  needs: ['lamps'],
  life: [120, 220],
  at: (w, rng) => (w.night > 0.15 && w.night < 0.75 ? w.spot(0.5, rng) : null),
  spawn(w, x, z, rng) {
    const posts = (w.places.lamps as Pts).pts.slice().sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z)).slice(0, rng.int(4, 6));
    const wk = elfWalker(w, rng, x, z, { speed: 1.5 });
    const pole = new THREE.Group();
    box(0.05, 2.6, 0.05, 0x5a3a24, 0, 0, 0, pole);
    box(0.12, 0.16, 0.12, pal(w).lantern, 0, 2.6, 0, pole);
    pole.rotation.x = 0.3;
    hold(wk.fig, pole, 0.1, 0.4);
    const steps: Step[] = posts.flatMap((p) => [
      walk(wk, () => ({ x: p.x, z: p.z + 1.3 }), () => arms(wk.fig, -0.6, -0.6)),
      once(() => wk.face(p.x, p.z)),
      { dur: 1.6, tick: (_dt: number, _t: number, u: number) => ((pole.rotation.x = 0.3 - Math.sin(u * Math.PI) * 0.5), arms(wk.fig, -0.6 - Math.sin(u * Math.PI) * 1.6)) },
      once(() => w.sound('chime', p.x)),
    ]);
    return scripted([new Script(steps, false)]);
  },
};

/** Build a little oval track and train set as separate top-level props (built and packed up piece by piece). */
function trainSet(w: World, rng: RNG, x: number, z: number, rx: number, rz: number) {
  // The track in four quarter pieces (each one merged mesh), so it is laid a section at a time.
  const track: THREE.Object3D[] = [];
  const n = 24;
  for (let q = 0; q < 4; q++) {
    const parts: THREE.BufferGeometry[] = [];
    for (let i = q * 6; i < q * 6 + 6; i++) {
      const a = (i / n) * Math.PI * 2;
      parts.push(new THREE.BoxGeometry(0.5, 0.06, 0.12).rotateY(-a).translate(Math.cos(a) * rx, 0.03, Math.sin(a) * rz));
    }
    const m = new THREE.Mesh(mergeGeometries(parts), lam(0x6a4428));
    parts.forEach((p) => p.dispose());
    m.position.set(x, 0, z);
    m.receiveShadow = true;
    w.scene.add(m);
    track.push(m);
  }
  const train = new THREE.Group();
  const loco = new THREE.Group();
  box(0.5, 0.3, 0.3, rng.pick([0xc0302e, 0x2a5a9a, 0x2f7a4a]), 0, 0.06, 0, loco);
  box(0.24, 0.34, 0.32, 0x1a1a22, -0.2, 0.06, 0, loco);
  box(0.1, 0.2, 0.1, 0x1a1a22, 0.15, 0.36, 0, loco);
  box(0.12, 0.08, 0.12, 0xe0b040, 0.25, 0.1, 0.17, loco);
  const cars = [loco];
  for (let i = 0; i < 3; i++) {
    const car = new THREE.Group();
    box(0.42, 0.18, 0.28, rng.pick(WRAPS), 0, 0.06, 0, car);
    for (let k = 0; k < 2; k++) box(0.14, 0.14, 0.14, rng.pick(WRAPS), -0.1 + k * 0.2, 0.24, 0, car);
    cars.push(car);
  }
  for (const c of cars) {
    c.position.y = 0;
    w.scene.add(c);
  }
  void train;
  return { track, cars };
}

/** Elves set up a toy train on the square, run it round a while, then pack it all away. */
export const toyTrain: ActivityDef = {
  id: 'toy-train',
  radius: 3,
  weight: 6,
  packUp: true,
  needs: ['train'],
  life: [90, 160],
  at: (w) => w.places.train,
  spawn(w, x, z, rng, home) {
    const rx = 2.2;
    const rz = 1.1;
    const set = trainSet(w, rng, x, z, rx, rz);
    const elves = [0, 1].map((i) => {
      const e = elfWalker(w, rng, x + (i ? 1 : -1) * (rx + 1), z + 0.9, { home });
      e.face(x, z);
      return e;
    });
    const kid = new Walker(w, makeElf(rng, { scale: 0.45 }), x + 0.3, z + rz + 1.2, { speed: 1.6, stride: 0.22, home });
    kid.face(x, z);
    let u = rng.range(0, 6);
    let speed = 0;
    let toot = 0;
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        // The train eases up to speed and, when asked to stop, coasts in to the station (angle 0).
        const stopping = !!self.ending;
        speed += ((stopping ? 0 : 0.9) - speed) * Math.min(1, dt * 0.8);
        u += speed * dt;
        if (stopping && speed < 0.05) return void (self.done = true);
        set.cars.forEach((c, i) => {
          const a = u - i * 0.38;
          c.position.set(x + Math.cos(a) * rx, 0, z + Math.sin(a) * rz);
          c.rotation.y = -a - Math.PI / 2 + Math.PI;
        });
        toot -= dt;
        if (toot < 0 && speed > 0.5) (toot = rng.range(4, 7)), w.sound('chime', x);
        // The elves crouch to watch it go by; the little one claps.
        elves.forEach((e, i) => bend(e.fig, 0.3 + Math.sin(t * 0.7 + i) * 0.1, 0.5));
        arms(kid.fig, -1.3 + Math.sin(t * 9) * 0.3, -1.3 - Math.sin(t * 9) * 0.3);
      },
    };
    return self;
  },
};

/** Two elves on ladders string a garland across the gap between two houses, bead by bead. */
export const garlandHang: ActivityDef = {
  id: 'garland-hang',
  radius: 0.5,
  weight: 6,
  packUp: true,
  needs: ['gap'],
  at: (w) => w.places.gap,
  spawn(w, x, z, rng, home) {
    const g = w.places.gap as Place & { ax: number; ay: number; az: number; bx: number; by: number; bz: number };
    const P = pal(w);
    const ladder = (lx: number, h: number, lz: number) => {
      const l = new THREE.Group();
      const lean = new THREE.Group();
      l.add(lean);
      for (const sx of [-0.22, 0.22]) box(0.06, h, 0.06, 0x8a6a40, sx, 0, 0, lean);
      for (let y = 0.3; y < h; y += 0.35) box(0.44, 0.05, 0.05, 0x8a6a40, 0, y, 0, lean);
      lean.rotation.x = -0.18;
      l.position.set(lx, 0, lz + 0.7);
      w.scene.add(l);
    };
    ladder(g.ax + 0.4, g.ay, g.az);
    ladder(g.bx - 0.4, g.by, g.bz);
    const A = elfWalker(w, rng, g.ax + 0.4, g.az + 1.6, { home });
    const B = elfWalker(w, rng, g.bx - 0.4, g.bz + 1.6, { home });
    // What they hang is added only as it goes up, in a ground-level group, so it stays.
    const strand = new THREE.Group();
    w.scene.add(strand);
    const n = Math.max(4, Math.round(Math.hypot(g.bx - g.ax, g.bz - g.az) / 0.3));
    let hung = 0;
    let pull = 0;
    const bead = () => {
      const u = hung / n;
      const y = g.ay + (g.by - g.ay) * u - Math.sin(u * Math.PI) * 0.5;
      const m = box(0.2, 0.2, 0.2, hung % 3 === 1 ? P.bulbs[(hung % 5) * 3 + 1] : lam(hung % 2 ? 0x2f6a3e : 0x3a7a4a), g.ax + (g.bx - g.ax) * u, y - 0.1, g.az + (g.bz - g.az) * u, strand);
      m.castShadow = hung % 3 !== 1;
      hung++;
    };
    const climb = (e: Walker, lx: number, top: number, lz: number) => ({
      dur: 2,
      tick: (_dt: number, _t: number, u: number) => {
        e.x = lx;
        e.z = lz + 0.7 + 0.25 * (1 - u);
        e.face(lx, lz - 3);
        e.place(u * Math.max(0, top - 1.3));
        stride(e.fig, Math.sin(u * 18) * 0.4);
        arms(e.fig, -2.5, -2.5);
      },
    });
    const down = (e: Walker, lx: number, top: number, lz: number) => ({ ...climb(e, lx, top, lz), tick: (dt: number, t: number, u: number) => climb(e, lx, top, lz).tick(dt, t, 1 - u) });
    const job = new Script(
      [
        walk(A, () => ({ x: g.ax + 0.4, z: g.az + 0.95 })),
        climb(A, g.ax + 0.4, g.ay, g.az),
        once(() => (bead(), w.sound('tap', g.ax))),
        walk(B, () => ({ x: g.bx - 0.4, z: g.bz + 0.95 })),
        climb(B, g.bx - 0.4, g.by, g.bz),
        // Bead by bead the strand is passed across and pulled up.
        {
          tick: (dt, t) => {
            arms(A.fig, -2.6 + Math.sin(t * 6) * 0.3);
            arms(B.fig, -2.6 - Math.sin(t * 6) * 0.3);
            pull += dt;
            if (pull > 0.35 && hung <= n) (pull = 0), bead();
            return hung > n;
          },
        },
        once(() => (w.sound('chime', x), w.cue('finish', x))),
        down(A, g.ax + 0.4, g.ay, g.az),
        down(B, g.bx - 0.4, g.by, g.bz),
        once(() => (A.place(), B.place(), A.face(x, z + 3), B.face(x, z + 3))),
        { dur: 3, tick: (_dt, t) => (arms(A.fig, -2.4 + Math.sin(t * 7) * 0.3), arms(B.fig, -2.4 - Math.sin(t * 7) * 0.3)) },
        once(() => (arms(A.fig, 0), arms(B.fig, 0))),
      ],
      false,
    );
    return scripted([job]);
  },
};

/** A little band in the bandstand: drum, horn and bells, a few listeners gathering. Bells only, no voices. */
export const band: ActivityDef = {
  id: 'band',
  radius: 0.1,
  weight: 5,
  needs: ['bandstand'],
  life: [60, 120],
  at: (w) => w.places.bandstand,
  spawn(w, x, z, rng) {
    const stand = w.places.bandstand;
    const n = rng.int(3, 4);
    const players = Array.from({ length: n }, (_, i) => {
      const a = Math.PI * (0.25 + (0.5 * i) / (n - 1)) - Math.PI;
      const e = elfWalker(w, rng, x + Math.cos(a) * 1.3, z + Math.sin(a) * 1.0 + 0.6, { home: stand });
      const inst = new THREE.Group();
      if (i === 0) box(0.5, 0.4, 0.5, 0xc0302e, 0, -0.2, 0, inst), box(0.52, 0.06, 0.52, 0xf6f2ee, 0, 0.2, 0, inst);
      else if (i === 1) box(0.12, 0.12, 0.5, 0xe0b040, 0, 0.2, 0.1, inst), box(0.28, 0.28, 0.1, 0xe0b040, 0, 0.2, 0.4, inst);
      else box(0.16, 0.22, 0.16, 0xe0b040, 0, 0.1, 0, inst);
      hold(e.fig, inst, 0.25, 0.5);
      return e;
    });
    const listeners = Array.from({ length: rng.int(1, 3) }, (_, i) => elfWalker(w, rng, x + (i - 1) * 1.1, z + 3.6, { speed: 1.5 }));
    let beat = 0;
    let k = 0;
    let gathered = false;
    let clock = 0;
    let up = 0; // 0 on the ground, 1 on the platform: they climb on at the start and step down at the end
    let bowed = 0;
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        clock += dt;
        up = self.ending && bowed > 1.2 ? Math.max(0, up - dt / 0.9) : Math.min(1, up + dt / 0.9);
        const lift = up * up * (3 - 2 * up);
        // On the platform: everyone stands half a unit up and bobs to the beat.
        players.forEach((e, i) => {
          e.face(x, z + 6);
          e.place(0.5 * lift + Math.sin(up * Math.PI) * 0.2 + (up >= 1 ? Math.max(0, Math.sin(t * 6 + i)) * 0.06 : 0));
          arms(e.fig, i === 0 ? -1.0 + Math.sin(t * 12) * 0.5 : -1.3, i === 0 ? -1.0 - Math.sin(t * 12) * 0.5 : -1.3 + Math.sin(t * 3 + i) * 0.2);
        });
        beat -= dt;
        if (beat < 0) {
          beat = [0.45, 0.45, 0.9][k++ % 3];
          w.sound(k % 4 === 0 ? 'tap' : 'chime', x);
        }
        for (const l of listeners) {
          if (l.update(dt)) continue;
          l.face(x, z);
          l.fig.group.rotation.z = Math.sin(t * 3 + l.x) * 0.06;
        }
        if (!gathered && clock > 6) (gathered = true), w.cue('gather', x);
        if (self.ending) {
          // A bow, the music stops, and they step down off the platform.
          bowed += dt;
          players.forEach((e) => bend(e.fig, bowed > 1.2 ? 0 : 0.5));
          if (bowed > 1.2 && up <= 0) self.done = true;
        }
      },
    };
    return self;
  },
};

/** Little elves arrive, skate a few laps round the frozen fountain basin (a slightly different ring each time) and step off. */
export const fountainSkate: ActivityDef = {
  id: 'fountain-skate',
  radius: 0.1,
  weight: 4,
  needs: ['fountain'],
  at: (w) => w.places.fountain,
  spawn(w, x, z, rng) {
    const f = w.places.fountain;
    const ring = () => {
      const rx = rng.range(1.2, 1.5);
      const rz = rng.range(1.0, 1.25);
      const ph = rng.range(0, 6.28);
      return (u: number) => ({ x: Math.cos(u + ph) * rx, z: Math.sin(u + ph) * rz });
    };
    const rim = (q: { x: number; z: number }) => {
      const l = Math.hypot(q.x, q.z) || 1;
      return { x: (q.x / l) * (f.rx + 1.2), z: (q.z / l) * (f.rz + 1.2) };
    };
    const kids = Array.from({ length: rng.int(1, 2) }, (_, i) => {
      const wob = rng.chance(0.4);
      const dir = rng.chance(0.5) ? 1 : -1;
      const lp = new Lapper(i * Math.PI, (wob ? 0.5 : 0.8) * dir, rng.int(2, 4), ring, rim);
      return { e: new Walker(w, makeElf(rng, { scale: 0.45 }), x + lp.x, z + lp.z, { home: f, stride: 0.22 }), lp, wob };
    });
    let swish = 0;
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        if (self.ending) return void (self.done = true);
        for (const k of kids) {
          k.lp.step(dt);
          k.e.x = x + k.lp.x;
          k.e.z = z + k.lp.z;
          k.e.hx = k.lp.hx;
          k.e.hz = k.lp.hz;
          if (k.lp.away) {
            stride(k.e.fig, 0);
            k.e.fig.group.rotation.z = 0;
            k.e.place();
            continue;
          }
          k.e.place(k.lp.skating ? 0.64 : 0.64 * Math.max(0, 1 - (Math.hypot(k.lp.x, k.lp.z) - 1.3) / 0.9));
          stride(k.e.fig, Math.sin(k.lp.u * 6) * 0.4);
          if (k.wob) k.e.fig.group.rotation.z = Math.sin(t * 4) * 0.1;
        }
        swish -= dt;
        if (swish < 0) (swish = 1.5), w.sound('swish', x);
        if (kids.every((k) => k.lp.away)) self.done = true;
      },
    };
    return self;
  },
};

/** Mrs. Claus brings out a tray of cookies; elves come by one at a time for one. */
export const cookies: ActivityDef = {
  id: 'mrs-claus-cookies',
  radius: 0.5,
  weight: 5,
  needs: ['santa'],
  life: [90, 160],
  spawn(w, _x, _z, rng) {
    const home = w.places.santa as DoorPlace;
    const mrs = new Walker(w, makeMrsClaus(rng), home.x, home.z, { speed: 1.1, stride: 0.6, sfx: 'snow' });
    mrs.fig.group.visible = false;
    const tray = new THREE.Group();
    box(0.9, 0.06, 0.6, 0xc0c0c8, 0, 0, 0, tray);
    const bits = Array.from({ length: 6 }, (_, i) => box(0.16, 0.06, 0.16, 0xc8803a, -0.3 + (i % 3) * 0.3, 0.06, -0.12 + Math.floor(i / 3) * 0.24, tray));
    hold(mrs.fig, tray, 0.3, 0.45);
    const spot = w.places.tree ? { x: w.places.tree.x + rng.range(-2, 2), z: w.places.tree.z + w.places.tree.rx + 2 } : stepOf(home, 4);
    const elves = Array.from({ length: rng.int(3, 4) }, () => {
      const p = w.spot(1, rng) ?? { x: spot.x + rng.range(-4, 4), z: spot.z + 3 };
      return elfWalker(w, rng, p.x, p.z);
    });
    let left = bits.length;
    const pose = () => holdPose(mrs.fig);
    const visit = (e: Walker): Step[] => {
      let cookie: THREE.Mesh | null = null;
      return [
        walk(e, () => ({ x: mrs.x + rng.range(-0.4, 0.4), z: mrs.z + 1.1 })),
        once(() => e.face(mrs.x, mrs.z)),
        { dur: 1.2, tick: (_dt, _t, u) => arms(mrs.fig, -1.15 - Math.sin(u * Math.PI) * 0.4) },
        once(() => {
          if (left > 0) bits[--left].visible = false;
          hold(e.fig, (cookie = box(0.16, 0.06, 0.16, 0xc8803a, 0, 0, 0)), 0.35, 0.5);
          arms(e.fig, -1.2, 0);
          e.place(0.25); // a little hop
          w.sound('chime', mrs.x);
        }),
        { dur: 0.3, tick: () => e.place(0) },
        walk(e, () => w.spot(1, rng)),
        // Eaten, bite by bite.
        { dur: 2.4, tick: (_dt, t, u) => ((cookie!.scale.setScalar(Math.max(0.05, 1 - u) / e.fig.group.scale.x), arms(e.fig, -2.0 + Math.sin(t * 7) * 0.15, 0))) },
        once(() => (cookie?.removeFromParent(), arms(e.fig, 0), w.sound('tap', e.x))),
      ];
    };
    const job = new Script(
      [
        once(() => ((mrs.fig.group.visible = true), w.cue('arrive', home.x))),
        { tick: (dt, t) => (pose(), slide(mrs, home.x + home.dx, home.z + home.dz, dt, t)) },
        walk(mrs, () => spot, pose),
        once(() => mrs.face(mrs.x, mrs.z + 5)),
        ...elves.flatMap((e) => visit(e)),
        walk(mrs, () => stepOf(home), pose),
        { tick: (dt, t) => (pose(), slide(mrs, home.x, home.z, dt, t)) },
        once(() => ((mrs.fig.group.visible = false), w.sound('wood', home.x))),
      ],
      false,
    );
    return scripted([job], () => holdPose(mrs.fig));
  },
};

/** Santa and Mrs. Claus stroll round the square together; elves stop to wave as they pass. */
export const clausStroll: ActivityDef = {
  id: 'claus-stroll',
  radius: 0.5,
  weight: 4,
  needs: ['santa', 'square'],
  life: [100, 180],
  spawn(w, _x, _z, rng) {
    const home = w.places.santa as DoorPlace;
    const sq = w.places.square;
    const santa = new Walker(w, makeSanta(rng), home.x, home.z, { speed: 0.9, stride: 0.7, sfx: 'snow' });
    const mrs = new Walker(w, makeMrsClaus(rng), home.x + 0.9, home.z, { speed: 0.9, stride: 0.6 });
    santa.fig.group.visible = mrs.fig.group.visible = false;
    const corners = [
      { x: sq.x - sq.rx + 2, z: sq.z + sq.rz - 0.5 },
      { x: sq.x + sq.rx - 2, z: sq.z + sq.rz - 0.5 },
      { x: sq.x + sq.rx - 2, z: sq.z - sq.rz + 1.5 },
      { x: sq.x - sq.rx + 2, z: sq.z - sq.rz + 1.5 },
    ];
    const start = rng.int(0, 3);
    const route = [0, 1, 2, 3].map((i) => corners[(start + i) % 4]);
    // Mrs. Claus keeps to Santa's right, arm in arm.
    const pair = () => {
      mrs.goTo(santa.x + santa.hz * 0.9, santa.z - santa.hx * 0.9);
      mrs.update(1 / 60);
      arms(santa.fig, 0, -0.4);
      arms(mrs.fig, -0.4, 0);
    };
    const job = new Script(
      [
        once(() => ((santa.fig.group.visible = mrs.fig.group.visible = true), w.cue('arrive', home.x))),
        { tick: (dt, t) => slide(santa, home.x + home.dx, home.z + home.dz, dt, t) && slide(mrs, home.x + home.dx + 0.9, home.z + home.dz, dt, t) },
        ...route.map((p) => walk(santa, () => p, pair)),
        once(() => w.cue('gather', santa.x)),
        walk(santa, () => stepOf(home), pair),
        { tick: (dt, t) => slide(santa, home.x, home.z, dt, t) && slide(mrs, home.x, home.z, dt, t) },
        once(() => ((santa.fig.group.visible = mrs.fig.group.visible = false), w.sound('wood', home.x))),
      ],
      false,
    );
    return scripted([job]);
  },
};

/** A reindeer-drawn delivery sleigh runs the lane, stopping at shops; the driver carries a parcel in at each. */
export const deliverySleigh: ActivityDef = {
  id: 'delivery-sleigh',
  radius: 0.5,
  weight: 4,
  needs: ['lane'],
  life: [200, 320],
  at: (w) => (shopsOf(w).length ? laneStart(w, (w.places.lane as LanePlace).pts, [{ x: 0, z: 0 }, { x: 0, z: -2.3 }, { x: 0, z: 1 }]) : null),
  spawn(w, x, z, rng, home) {
    // The route runs from wherever the sleigh was started along the lane.
    const pts = (w.places.lane as LanePlace).pts.filter((p) => p.x >= x - 1e-6);
    const deer = new Walker(w, makeReindeer(rng), x, z, { speed: 1.3, stride: 0.7, sfx: 'paw', prints: 0.45 });
    // The small sleigh hangs behind the reindeer, inside its group, so it follows every turn.
    const sl = new THREE.Group();
    box(1.0, 0.36, 1.6, 0xb8282e, 0, 0.12, 0, sl);
    box(0.9, 0.5, 0.3, 0xb8282e, 0, 0.48, -0.66, sl);
    for (const s of [-0.48, 0.48]) box(0.08, 0.08, 2.0, 0xe0b040, s, 0, 0.1, sl);
    sl.position.z = -2.3;
    deer.fig.group.add(sl);
    const driver = elfWalker(w, rng, x, z - 2.3);
    const shops = shopsOf(w).map((s) => s.door);
    const stops = pts
      .map((p, i) => ({ i, d: shops.find((s) => Math.abs(s.x + s.dx - p.x) < 0.6 && Math.abs(s.z + s.dz - p.z) < 5) }))
      .filter((s) => s.d)
      .slice(0, 3);
    // The load is a counted stack of real presents on the sleigh: each stop takes one off it.
    const loadN = Math.min(6, stops.length + rng.int(1, 2));
    const load = new Pile(
      w,
      { name: 'sleighLoad', cap: 6, parent: sl, slot: (i, out) => out.set(-0.25 + (i % 2) * 0.5, 0.48 + Math.floor(i / 6) * 0.42, -0.2 + (Math.floor(i / 2) % 3) * 0.4) },
      Array.from({ length: loadN }, () => makePresent(rng, 0.36)),
    );
    const residents = stops.map(() => new Resident(w, rng));
    const courier = new Courier(w, driver, load, residents, {
      loadSpot: () => ({ x: deer.x - deer.hx * 1.5 + deer.hz * 1.0, z: deer.z - deer.hz * 1.5 - deer.hx * 1.0 }),
      loadAt: () => ({ x: deer.x - deer.hx * 2.3, z: deer.z - deer.hz * 2.3 }),
    });
    let k = 0;
    const finish = () => void (courier.busy || (self.done = true));
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        courier.update(dt, t);
        residents.forEach((r) => r.update(dt, t));
        // The driver is down at a door: the team waits.
        if (courier.active) return;
        // Skip lane points that sit inside something's clearance: the deer could never arrive and would circle it.
        const blocked = deer.arrived ? false : !reachable(w, pts[k], home);
        if (blocked) {
          k = nextReachable(w, pts, k + 1, home);
          if (k >= pts.length) return finish();
          deer.goTo(pts[k].x, pts[k].z);
        }
        if (!deer.update(dt)) {
          k += 2;
          const s = stops.find((q) => q.i >= k - 2 && q.i < k);
          if (s && !self.ending && load.n > 0) {
            courier.start(s.d!);
            w.sound('chime', deer.x);
            return;
          }
          k = nextReachable(w, pts, k, home);
          if (k >= pts.length || (self.ending && k > 4)) return finish();
          deer.goTo(pts[k].x, pts[k].z);
        }
        // Riding: the driver sits in the sleigh between stops.
        driver.x = deer.x - deer.hx * 2.3;
        driver.z = deer.z - deer.hz * 2.3;
        driver.hx = deer.hx;
        driver.hz = deer.hz;
        driver.place(0.3);
        bend(driver.fig, 0, 0.6);
        arms(driver.fig, -1.0);
        void t;
      },
    };
    return self;
  },
};

/** Small elves queue at the sweet shop; one by one they go in and skip out with a lollipop. */
export const sweetQueue: ActivityDef = {
  id: 'sweet-queue',
  radius: 0.5,
  weight: 6,
  needs: ['shop_sweets'],
  at: (w) => stepOf(w.places.shop_sweets as DoorPlace, 2.4),
  spawn(w, x, z, rng, home) {
    const d = w.places.shop_sweets as DoorPlace;
    const n = rng.int(3, 5);
    const kids = Array.from({ length: n }, (_, i) => new Walker(w, makeElf(rng, { scale: rng.range(0.42, 0.48) }), x + (i - (n - 1) / 2) * 0.7, z + 0.4 + i * 0.1, { speed: 1.4, stride: 0.22, home }));
    const pop = () => {
      const g = new THREE.Group();
      box(0.04, 0.5, 0.04, 0xf6f2ee, 0, 0, 0, g);
      box(0.26, 0.26, 0.06, rng.pick([0xe8508a, 0xf0c040, 0x5ad07a, 0xd8303a]), 0, 0.5, 0, g);
      return g;
    };
    const scripts = kids.map((k, i) => {
      // Line up behind the door; the queue shuffles forward as each goes in.
      const slot = (j: number) => ({ x: d.x + d.dx * (1.2 + j * 0.7), z: d.z + d.dz * (1.2 + j * 0.7) });
      return new Script(
        [
          walk(k, () => slot(i)),
          { tick: () => (k.face(d.x, d.z), served === i) },
          { tick: (dt, t) => slide(k, d.x, d.z, dt, t) },
          once(() => ((k.fig.group.visible = false), w.sound('wood', d.x))),
          wait(rng, 2.5, 4),
          once(() => ((k.fig.group.visible = true), hold(k.fig, pop(), 0.3, 0.3), arms(k.fig, -1.6, 0), served++, w.sound('chime', d.x))),
          walk(k, () => w.spot(0.5, rng)),
          { dur: 2, tick: (_dt, t) => k.place(Math.abs(Math.sin(t * 7)) * 0.2) },
          once(() => k.place(0)),
        ],
        false,
      );
    });
    let served = 0;
    return scripted(scripts, (dt) => {
      // Everyone still waiting steps up a place.
      kids.forEach((k, i) => {
        if (i >= served && k.fig.group.visible && Math.hypot(k.x - d.x, k.z - d.z) > 0.3) {
          const j = i - served;
          k.goTo(d.x + d.dx * (1.2 + j * 0.7), d.z + d.dz * (1.2 + j * 0.7));
        }
      });
      void dt;
    });
  },
};

/** An ice sculptor chips a block of ice down into a reindeer (or a star); chips fly, then it stands finished. */
export const iceSculptor: ActivityDef = {
  id: 'ice-sculptor',
  radius: 1.5,
  weight: 5,
  needs: ['sculpt'],
  life: [100, 160],
  at: (w) => w.places.sculpt,
  spawn(w, x, z, rng, home) {
    const block = new THREE.Group();
    box(1.2, 1.8, 1.0, ICE, 0, 0, 0, block);
    block.position.set(x, 0.2, z);
    w.scene.add(block);
    box(1.4, 0.2, 1.2, 0x8a8a96, x, 0, z, w.scene); // the plinth stays under the finished piece
    const wk = elfWalker(w, rng, x + 1.3, z + 0.6, { home });
    const chisel = box(0.06, 0.06, 0.4, 0x8a8a96, 0, 0, 0);
    hold(wk.fig, chisel, 0.4, 0.5);
    // The finished piece, added as it emerges (a ground-level group, so it stays).
    const made = new THREE.Group();
    made.position.set(x, 0.2, z);
    const star = rng.chance(0.4);
    const parts: [number, number, number, number, number, number][] = star
      ? [[0.2, 1.6, 0.3, 0, 0, 0], [1.2, 0.3, 0.3, 0, 0.9, 0], [0.3, 0.3, 0.3, -0.3, 1.3, 0], [0.3, 0.3, 0.3, 0.3, 1.3, 0], [0.3, 0.3, 0.3, -0.3, 0.5, 0], [0.3, 0.3, 0.3, 0.3, 0.5, 0]]
      : [[0.14, 0.6, 0.14, -0.3, 0, 0.2], [0.14, 0.6, 0.14, 0.3, 0, 0.2], [0.14, 0.6, 0.14, -0.3, 0, -0.3], [0.14, 0.6, 0.14, 0.3, 0, -0.3], [0.8, 0.45, 0.4, 0, 0.6, 0], [0.2, 0.5, 0.2, 0.45, 0.9, 0], [0.4, 0.22, 0.22, 0.6, 1.4, 0], [0.06, 0.4, 0.06, 0.5, 1.55, -0.1], [0.06, 0.4, 0.06, 0.5, 1.55, 0.1]];
    w.scene.add(made);
    let shown = 0;
    const chip = box(0.1, 0.1, 0.1, ICE, 0, 0, 0, w.scene);
    chip.visible = false;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const steps: Step[] = [];
    for (let i = 0; i < parts.length; i++) {
      const side = i % 2 ? 1 : -1;
      steps.push(
        walk(wk, () => ({ x: x + side * 1.1, z: z + 0.7 })),
        once(() => wk.face(x, z)),
        {
          dur: () => rng.range(3, 5),
          tick: (_dt, t, u) => {
            arms(wk.fig, -1.3 + Math.sin(t * 10) * 0.25, -1.1);
            if (Math.sin(t * 10) > 0.97) {
              w.sound('tap', x);
              a.set(x + side * 0.5, 1.0, z + 0.3);
              b.set(x + side * rng.range(0.8, 1.8), 0, z + rng.range(0.4, 1.4));
              chip.visible = true;
            }
            if (chip.visible) arc(a, b, 0.6, (t * 3) % 1, chip.position);
            // The rough block slims as the shape inside appears.
            // It is all chipped away by the end: nothing is left to snap off.
            const k = (i + u) / parts.length;
            block.scale.set(Math.max(0.02, 1 - k * 0.98), Math.max(0.02, 1 - k * 0.9), Math.max(0.02, 1 - k * 0.97));
          },
        },
        once(() => {
          chip.visible = false;
          const [pw, ph, pd, px, py, pz] = parts[shown++];
          box(pw, ph, pd, ICE, px, py, pz, made).castShadow = true;
        }),
      );
    }
    steps.push(
      once(() => (w.cue('finish', x), w.sound('chime', x))),
      walk(wk, () => ({ x: x + 0.5, z: z + 2.2 })),
      once(() => wk.face(x, z)),
      { dur: 3, tick: (_dt, t) => arms(wk.fig, -2.4 + Math.sin(t * 6) * 0.3, -1.0) },
      once(() => arms(wk.fig, 0)),
    );
    return scripted([new Script(steps, false)]);
  },
};

/** At dusk: elves gather at the big tree, a countdown of bells, and a new string of lights blazes on. */
export const treeLighting: ActivityDef = {
  id: 'tree-lighting',
  radius: 0.5,
  weight: 8,
  needs: ['tree', 'square'],
  life: [60, 100],
  at: (w) => (w.night > 0.2 && w.night < 0.7 ? { x: w.places.tree.x, z: w.places.tree.z + w.places.tree.rx + 1.6 } : null),
  spawn(w, x, z, rng, home) {
    const tree = w.places.tree;
    // The new lights: their own material, dark until the moment, in a ground-level group so they stay.
    const mat = new THREE.MeshBasicMaterial({ color: 0x302820 });
    const lights = new THREE.Group();
    w.scene.add(lights);
    // One spiral string of bulbs, merged into a single mesh (one draw call).
    const bulbs: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 40; i++) {
      const f = i / 40;
      const a = f * Math.PI * 7 + 0.3;
      const rad = (tree.rx - 0.7) * (1 - f * 0.85) + 0.25;
      if (Math.sin(a) < -0.3) continue; // the side facing us
      bulbs.push(new THREE.BoxGeometry(0.16, 0.16, 0.16).translate(tree.x + Math.cos(a) * rad, 1.08 + f * 8.5, tree.z + Math.sin(a) * rad));
    }
    lights.add(new THREE.Mesh(mergeGeometries(bulbs), mat));
    bulbs.forEach((g) => g.dispose());
    const lever = new THREE.Group();
    box(0.5, 0.6, 0.4, 0x5a3422, 0, 0, 0, lever);
    const handle = box(0.06, 0.5, 0.06, 0xc0302e, 0, 0.6, 0, lever);
    lever.position.set(x + 1.2, 0, z);
    w.scene.add(lever);
    const crowd = Array.from({ length: rng.int(4, 6) }, (_, i) => {
      const a = Math.PI * (0.15 + (0.7 * i) / 5);
      return elfWalker(w, rng, x + Math.cos(a) * 3.2, z + Math.sin(a) * 1.6 + 0.4, { home });
    });
    const mayor = elfWalker(w, rng, x + 1.2, z + 0.8, { home, coat: 0x7a2a4a });
    const warm = new THREE.Color(0xfff0b0);
    let clock = 0;
    let lit = 0;
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        clock += dt;
        for (const e of crowd) if (!e.update(dt)) e.face(tree.x, tree.z);
        mayor.face(x + 1.2, z);
        if (clock > 2 && clock < 2.2) w.cue('gather', x);
        // Three bells for the countdown, then the lever and the lights.
        for (const k of [4, 5, 6]) if (clock > k && clock - dt <= k) w.sound('chime', x);
        if (clock > 7 && !lit) {
          lit = clock;
          handle.rotation.z = 0.8;
          arms(mayor.fig, -1.6, 0);
          w.cue('finish', x);
        }
        if (lit) {
          // Flash on, sparkle, then settle into a warm glow.
          const k = Math.min(1, (clock - lit) / 0.6);
          const spark = 0.75 + 0.25 * Math.sin(t * 9);
          mat.color.copy(warm).multiplyScalar(k * spark);
          crowd.forEach((e, i) => (e.place(Math.max(0, Math.sin(t * 8 + i)) * 0.2), arms(e.fig, -2.6)));
          if (clock - lit > 6) {
            crowd.forEach((e) => (e.place(0), arms(e.fig, 0)));
            mat.color.copy(warm);
            self.done = true;
          }
        }
      },
    };
    return self;
  },
};

/** Skaters gliding up and down the frozen canal, turning in long loops at the ends. */
export const canalSkate: ActivityDef = {
  id: 'canal-skate',
  radius: 0.1,
  weight: 5,
  needs: ['canal'],
  at: (w) => w.places.canal,
  spawn(w, _x, _z, rng) {
    const cn = w.places.canal as Pts;
    const pts = cn.pts;
    // Everyone keeps to the right of the way they are going; at an end they swing round in a half circle
    // (wider for some than others) and come back down the other side.
    const skaters = Array.from({ length: rng.int(1, 3) }, (_, i) => ({
      e: elfWalker(w, rng, pts[0].x, pts[0].z, { home: cn }),
      u: rng.range(0, pts.length - 1),
      dir: rng.chance(0.5) ? 1 : -1,
      lane: 0.7 + i * 0.35,
      turn: -1, // -1 gliding; otherwise the angle (0..PI) of the turn in progress
      speed: rng.range(2.2, 3.2),
      swish: rng.range(0, 1),
      runs: 0,
      maxRuns: rng.int(2, 4), // ends reached before stepping off the ice
      out: false,
      gone: false,
    }));
    const self: Activity = {
      update(dt, t) {
        if (self.done) return;
        if (self.ending && skaters.every((s) => s.turn < 0 || s.gone)) return void (self.done = true);
        if (skaters.every((s) => s.gone)) return void (self.done = true);
        for (const s of skaters) {
          if (s.gone) continue;
          if (s.out) {
            // Their last turn is done: drift to the bank and step off the ice.
            s.lane += 1.5 * dt;
            s.speed = Math.max(0.6, s.speed - dt * 0.8);
            if (s.lane >= cn.rx + 1.5) {
              s.gone = true;
              stride(s.e.fig, 0);
              s.e.fig.group.rotation.z = 0;
              continue;
            }
          }
          if (s.turn < 0) {
            s.u += s.dir * s.speed * dt;
            if (s.u > pts.length - 2 || s.u < 1) (s.u = Math.max(1, Math.min(pts.length - 2, s.u))), (s.turn = 0);
          } else {
            s.turn += (dt * s.speed * 0.75) / s.lane;
            if (s.turn >= Math.PI) {
              s.turn = -1;
              s.dir = -s.dir;
              if (++s.runs >= s.maxRuns) s.out = true;
            }
          }
          const i = Math.floor(s.u);
          const f = s.u - i;
          let tx = (pts[i + 1].x - pts[i].x) * s.dir;
          let tz = (pts[i + 1].z - pts[i].z) * s.dir;
          const tl = Math.hypot(tx, tz) || 1;
          tx /= tl;
          tz /= tl;
          const nx = -tz;
          const nz = tx;
          const cx = pts[i].x + (pts[i + 1].x - pts[i].x) * f;
          const cz = pts[i].z + (pts[i + 1].z - pts[i].z) * f;
          let x: number;
          let z: number;
          let lean = 0;
          if (s.turn < 0) {
            x = cx + nx * s.lane;
            z = cz + nz * s.lane;
            s.e.hx = tx;
            s.e.hz = tz;
          } else {
            const c = Math.cos(s.turn);
            const sn = Math.sin(s.turn);
            x = cx + s.lane * (c * nx + sn * tx);
            z = cz + s.lane * (c * nz + sn * tz);
            s.e.hx = -sn * nx + c * tx;
            s.e.hz = -sn * nz + c * tz;
            lean = Math.sin(s.turn) * 0.22;
          }
          s.e.x = x;
          s.e.z = z;
          s.e.place();
          s.e.fig.group.rotation.z = lean;
          w.stamp(x, z, 0.9);
          stride(s.e.fig, Math.sin(t * 2.2 + s.lane) * 0.45);
          s.swish -= dt;
          if (s.swish < 0) (s.swish = 1.3), w.sound('swish', x, z);
        }
      },
    };
    return self;
  },
};

export const TOWN: ActivityDef[] = [canalSkate, shopper, shopkeeper, lamplighter, toyTrain, garlandHang, band, fountainSkate, cookies, clausStroll, deliverySleigh, sweetQueue, iceSculptor, treeLighting];
