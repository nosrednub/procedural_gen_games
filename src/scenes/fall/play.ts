// Kids at play: jumping into a leaf pile, flying a kite, playing catch,
// collecting pretty leaves, and the swings. Each has an arc (arrive or set
// up, play, finish) and ends by setting `self.done`; see life.ts.
import * as THREE from 'three';
import { RNG, lerp } from '../../engine/rng';
import { box } from '../../engine/kit';
import { Walker, arms, bend, arc, ball, Figure } from '../../engine/actors';
import type { Activity, ActivityDef, World } from '../../engine/world';
import { plotOf, spotOff, stepSound, sit, Act } from './park';
import { person, rake, leafPile, line, LEAVES } from './folk';

const TAU = Math.PI * 2;
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();

// ---- Jumping into the leaves ---------------------------------------------------------------

/**
 * Two or three kids take turns: walk back, run up, leap, land in the pile in
 * a burst of real leaves (they flutter down and settle on the lawn around)
 * and lie there a moment. The pile squashes and slowly fluffs back up.
 * Sometimes a grown-up stands by with a rake. Two turns each, then home.
 */
export const leafJump: ActivityDef = {
  id: 'leaf-jump',
  radius: 4,
  weight: 1.6,
  at: (w, rng) => spotOff(w, 4, rng),
  spawn(w, x, z, rng, home) {
    const pile = leafPile(rng, w, rng.range(1.3, 1.6));
    w.scene.add(pile);
    w.cam.place(pile, x, z);
    const leaves = plotOf(w).park.leaves;
    const kids = Array.from({ length: rng.int(2, 3) }, (_, i) => {
      const a = (i / 3) * TAU + rng.range(-0.4, 0.4);
      const sx = x + Math.cos(a) * 3.4;
      const sz = z + Math.sin(a) * 2.6;
      return { wk: new Walker(w, person(rng, { kid: true }), sx, sz, { speed: 1.4, stride: 0.42, sfx: 'leaf', home }), sx, sz };
    });
    if (rng.chance(0.4)) {
      const g = person(rng);
      const rk = rake();
      rk.position.set(0, 0.3, 0.25);
      rk.rotation.x = 0.1;
      g.torso.add(rk);
      arms(g, -0.7, -0.5);
      w.scene.add(g.group);
      w.cam.place(g.group, x + 2.4, z - 2.2);
      g.group.rotation.y = Math.atan2(-2.4, 2.2);
    }
    let turn = 0;
    let jumps = kids.length * 2;
    let state: 'start' | 'run' | 'jump' | 'lie' | 'back' = 'start';
    let u = 0;
    let squash = 1;
    let pause = rng.range(1, 3);
    const self: Act = {
      update(dt, t) {
        squash = Math.min(1, squash + dt * 0.12);
        pile.scale.set(1 + (1 - squash) * 0.3, squash, 1 + (1 - squash) * 0.3);
        const k = kids[turn];
        const f = k.wk.fig;
        for (const o of kids) if (o !== k && o.wk.update(dt) === false) o.wk.face(x, z);
        if (state === 'start') {
          if (jumps <= 0 || self.ending) {
            self.done = true;
            return;
          }
          if ((pause -= dt) > 0) return k.wk.face(x, z);
          k.wk.speed = 3.2;
          const d = Math.hypot(x - k.wk.x, z - k.wk.z);
          k.wk.goTo(x - ((x - k.wk.x) / d) * 1.3, z - ((z - k.wk.z) / d) * 1.3);
          state = 'run';
        } else if (state === 'run') {
          if (!k.wk.update(dt)) {
            state = 'jump';
            u = 0;
            tmpA.set(k.wk.x, 0, k.wk.z);
            tmpB.set(x, 0.35, z);
          }
        } else if (state === 'jump') {
          // A leap: arms up, a parabola into the middle of the pile.
          u = Math.min(1, u + dt / 0.8);
          arc(tmpA, tmpB, 1.3, u, tmpC);
          arms(f, -2.8);
          w.cam.place(f.group, tmpC.x, tmpC.z, tmpC.y);
          if (u >= 1) {
            leaves?.fling(x, 0.6, z, 26, 1, LEAVES);
            w.sound('puff', x, z);
            squash = 0.45;
            jumps--;
            state = 'lie';
            u = rng.range(2, 3.5);
            f.group.rotation.x = -1.35; // flat on their back in the leaves
            w.cam.place(f.group, x, z, 0.5);
          }
        } else if (state === 'lie') {
          f.armL.rotation.z = Math.sin(t * 3) * 0.4; // leaf angel
          f.armR.rotation.z = -Math.sin(t * 3) * 0.4;
          if ((u -= dt) <= 0) {
            f.group.rotation.x = 0;
            f.armL.rotation.z = f.armR.rotation.z = 0;
            arms(f, 0);
            k.wk.x = x + 1;
            k.wk.z = z + 1;
            k.wk.speed = 1.4;
            k.wk.goTo(k.sx, k.sz);
            state = 'back';
          }
        } else if (!k.wk.update(dt)) {
          turn = (turn + 1) % kids.length;
          state = 'start';
          pause = rng.range(1.5, 4);
        }
      },
    };
    return self;
  },
};

// ---- Flying a kite ---------------------------------------------------------------------------

/**
 * A kid runs into the wind to launch a kite, then stands holding the string
 * while it bobs and sways high up, swinging wider in the gusts. Its tail
 * follows with a lag, one segment chasing the next. In the end it's reeled
 * back in and tucked under an arm.
 */
export const kite: ActivityDef = {
  id: 'kite',
  radius: 2,
  at: (w, rng) => spotOff(w, 3, rng),
  spawn(w, x, z, rng, home) {
    const f = person(rng, { kid: rng.chance(0.75) });
    const wk = new Walker(w, f, x + 3, z, { speed: 2.4, stride: 0.45, sfx: 'leaf', home });
    const k = new THREE.Group();
    k.position.set(x + 3, 1.2, z); // starts in the kid's hand
    const [c1, c2] = rng.pick([[0xc2453f, 0xf0d050], [0x2f6aa8, 0xf0f0f0], [0x3f9a5a, 0xf0a040], [0xd04a8a, 0x40b0d0]]);
    box(0.7, 0.7, 0.05, c1, 0, -0.35, 0, k).rotation.z = Math.PI / 4;
    box(0.36, 0.36, 0.06, c2, 0, -0.18, 0, k).rotation.z = Math.PI / 4;
    w.scene.add(k);
    const tail = Array.from({ length: 6 }, (_, i) => {
      const m = box(0.12, 0.12, 0.04, i % 2 ? c1 : c2, 0, 0, 0);
      m.position.set(x + 3, 1, z);
      w.scene.add(m);
      return m;
    });
    const string = line(w, 0x3a3a3a);
    // Launch run goes upwind (-x); the kite then flies downwind of the kid.
    wk.goTo(x - 3, z);
    let lift = 0;
    let state: 'launch' | 'fly' | 'reel' = 'launch';
    let aloft = rng.range(40, 90);
    let stroll = rng.range(10, 20);
    const pos = new THREE.Vector3(x + 3, 1.2, z);
    const self: Act = {
      update(dt, t) {
        const g = w.gust;
        if (state === 'launch') {
          wk.update(dt);
          lift = Math.min(1, lift + dt * 0.25);
          if (wk.arrived) {
            state = 'fly';
            w.cue('finish', x, z);
          }
        } else if (state === 'fly') {
          lift = Math.min(1, lift + dt * 0.1);
          // Now and then take a few steps to keep the kite up.
          if ((stroll -= dt) <= 0 && wk.arrived) {
            stroll = rng.range(10, 22);
            wk.speed = 1.1;
            wk.goTo(x + rng.range(-2.5, 1.5), z + rng.range(-1.2, 1.2));
          }
          if (!wk.update(dt)) wk.face(pos.x, pos.z);
          stepSound(w, wk);
          if ((aloft -= dt) <= 0 || self.ending) state = 'reel';
        } else {
          // Reeling in: hand over hand, the kite comes down to the kid.
          lift = Math.max(0, lift - dt * 0.12);
          f.armL.rotation.x = -1.2 + Math.sin(t * 6) * 0.3;
        }
        // Where the kite wants to be: downwind and high, bobbing on slow sines.
        const hx = f.group.position.x;
        const hz = f.group.position.z;
        const tx = hx + 0.5 + (4 + g * 3) * lift;
        const ty = 1.4 + (7.5 + Math.sin(t * 0.6) * 0.8 + g * 1.5) * lift;
        const tz = hz - 2.5 * lift + Math.sin(t * 0.27) * 1.4 * lift;
        pos.x += (tx - pos.x) * Math.min(1, dt * 1.5);
        pos.y += (ty - pos.y) * Math.min(1, dt * 1.5);
        pos.z += (tz - pos.z) * Math.min(1, dt * 1.5);
        k.position.copy(pos);
        k.rotation.z = Math.sin(t * 1.3) * (0.15 + g * 0.3);
        k.rotation.y = -0.4;
        // Tail: each segment eases toward the one above it, hanging a little lower.
        let px = pos.x;
        let py = pos.y - 0.7;
        let pz = pos.z;
        for (const m of tail) {
          m.position.x += (px - 0.25 - m.position.x) * Math.min(1, dt * 6);
          m.position.y += (Math.max(0.1, py) - m.position.y) * Math.min(1, dt * 6);
          m.position.z += (pz - m.position.z) * Math.min(1, dt * 6);
          m.rotation.z = Math.sin(t * 4 + m.position.y) * 0.5;
          px = m.position.x;
          py = m.position.y - 0.25;
          pz = m.position.z;
        }
        f.armR.rotation.x = -2.2;
        string.set(hx + 0.4, f.handY + 0.9, hz, pos.x, pos.y - 0.35, pos.z);
        // Reeled all the way in: the string is wound up, and the kite (tail folded) goes under the arm.
        if (state === 'reel' && lift <= 0.02 && Math.hypot(pos.x - hx - 0.5, pos.y - 1.4, pos.z - hz) < 0.5) {
          string.line.visible = false; // no string left out
          f.torso.attach(k);
          k.position.set(0.42, 0.45, 0);
          k.rotation.set(0, 0, 0.5);
          tail.forEach((m, i) => {
            k.attach(m);
            m.position.set((i % 2) * 0.1 - 0.05, -0.55 - i * 0.05, 0.04);
            m.rotation.set(0, 0, 0);
          });
          arms(f, 0);
          f.group.userData.carry = true;
          self.done = true;
        }
      },
    };
    return self;
  },
};

// ---- Playing catch ----------------------------------------------------------------------------

/** Two kids (or a kid and a grown-up) lob a ball back and forth; the catcher's arms come up. */
export const catchBall: ActivityDef = {
  id: 'catch',
  radius: 3.2,
  at: (w, rng) => spotOff(w, 3.2, rng),
  spawn(w, x, z, rng) {
    const a = rng.range(0, Math.PI);
    const d = rng.range(2.2, 3);
    const ends = [1, -1].map((s) => {
      const f = person(rng, { kid: s > 0 || rng.chance(0.6) });
      w.scene.add(f.group);
      const px = x + Math.cos(a) * d * s;
      const pz = z + Math.sin(a) * d * s * 0.7;
      w.cam.place(f.group, px, pz);
      f.group.rotation.y = Math.atan2(x - px, z - pz);
      return { f, px, pz };
    });
    const b = ball(rng.pick([0xe03a3a, 0xf0d040, 0x3a8ae0]), 0.28);
    w.scene.add(b);
    let from = 0;
    let u = -rng.range(0.3, 1);
    let dur = 1.2;
    let throws = rng.int(10, 20);
    const self: Act = {
      update(dt) {
        u += dt / dur;
        const th = ends[from];
        const to = ends[1 - from];
        if (u < 0) {
          // Holding the ball: if that was the last throw, the game's over.
          if (throws <= 0 || self.ending) {
            // The ball stays in hand as they go.
            th.f.armR.attach(b);
            b.position.set(0, -0.85, 0.1);
            arms(th.f, 0);
            arms(to.f, 0);
            th.f.group.userData.carry = false;
            self.done = true;
            return;
          }
          // Wind-up: the thrower's arm draws back.
          th.f.armR.rotation.x = lerp(th.f.armR.rotation.x, 0.8, Math.min(1, dt * 5));
          b.position.set(th.px, th.f.handY + 0.1, th.pz);
          return;
        }
        tmpA.set(th.px, th.f.handY + 0.2, th.pz);
        tmpB.set(to.px, to.f.handY + 0.4, to.pz);
        arc(tmpA, tmpB, 1.8, Math.min(1, u), tmpC);
        b.position.copy(tmpC);
        th.f.armR.rotation.x = lerp(th.f.armR.rotation.x, -1.0, Math.min(1, dt * 8));
        arms(to.f, -1.5 * Math.min(1, u * 1.5));
        if (u >= 1) {
          arms(th.f, 0);
          throws--;
          from = 1 - from;
          u = -rng.range(0.6, 1.6);
          dur = rng.range(1.0, 1.4);
        }
      },
    };
    return self;
  },
};

// ---- Collecting pretty leaves -----------------------------------------------------------------

/** Someone ambles about, stooping to pick the prettiest leaves into a little bunch, then holds it up. */
export const collector: ActivityDef = {
  id: 'collector',
  radius: 0.6,
  weight: 1.2,
  spawn(w, x, z, rng) {
    const f = person(rng, { kid: rng.chance(0.6) });
    const wk = new Walker(w, f, x, z, { speed: 1, stride: 0.45, sfx: 'leaf' });
    // The bunch, held in the right hand: a small fan of leaf colours.
    const bunch = Array.from({ length: 7 }, (_, i) => {
      const m = box(0.16, 0.2, 0.04, rng.pick(LEAVES), (i - 3) * 0.05, -0.85, 0.12, f.armR);
      m.rotation.z = (i - 3) * 0.25;
      m.visible = false;
      return m;
    });
    let n = 0;
    let state: 'walk' | 'stoop' | 'show' = 'walk';
    let timer = 0;
    wk.wander(rng);
    const self: Act = {
      update(dt) {
        if (state === 'walk') {
          if (self.ending) self.done = true;
          stepSound(w, wk);
          if (!wk.update(dt)) {
            state = 'stoop';
            timer = 1.6;
          }
          f.armR.rotation.x = -0.4;
          return;
        }
        timer -= dt;
        if (state === 'stoop') {
          const s = Math.sin((1 - timer / 1.6) * Math.PI);
          bend(f, s * 0.8, s * 0.5);
          f.armL.rotation.x = -s * 1.2;
          if (timer <= 0) {
            bend(f, 0);
            bunch[n++].visible = true;
            if (n === bunch.length) {
              state = 'show';
              timer = 3;
              w.cue('finish', wk.x, wk.z);
            } else {
              state = 'walk';
              const a = rng.range(0, TAU);
              const r = rng.range(1.5, 4);
              const tx = wk.x + Math.cos(a) * r;
              const tz = wk.z + Math.sin(a) * r;
              const ar = w.area;
              if (w.isFree(tx, tz, 0.5) && ar && tx > ar.x0 + 2 && tx < ar.x1 - 2 && tz > ar.z0 + 2 && tz < ar.z1 - 2) wk.goTo(tx, tz);
              else wk.wander(rng);
            }
          }
          return;
        }
        // Holding the bunch up to the light, then off home with it.
        f.armR.rotation.x = -2.6;
        if (timer <= 0) {
          f.armR.rotation.x = -0.4;
          self.done = true;
        }
      },
    };
    return self;
  },
};

// ---- The swings ---------------------------------------------------------------------------

/**
 * The swing set's two seats, hung from its bar: a fixture of the chunk, not
 * a populated activity. A free seat just stirs in the wind.
 */
export function swingSeats(w: World, rng: RNG): Activity {
  const p = w.places.swings;
  const frame = new THREE.Group();
  frame.rotation.y = p.rx;
  w.scene.add(frame);
  w.cam.place(frame, p.x, p.z);
  const seats = plotOf(w).swingSeats;
  for (const sx of [-0.9, 0.9]) {
    const pivot = new THREE.Group();
    pivot.position.set(sx, 3.2, 0);
    for (const rx of [-0.25, 0.25]) box(0.03, 2.65, 0.03, 0x5a5a5a, rx, -2.65, 0, pivot);
    box(0.62, 0.06, 0.32, rng.pick([0x2a2a30, 0xc2453f, 0x3a6a8a]), 0, -2.7, 0, pivot);
    frame.add(pivot);
    seats.push({ pivot, busy: false });
  }
  const ph = rng.range(0, TAU);
  return {
    update(_dt, t) {
      for (const s of seats) if (!s.busy) s.pivot.rotation.x = Math.sin(t * 1.8 + ph + s.pivot.position.x) * 0.04 * (0.3 + w.gust);
    },
  };
}

/**
 * A kid (or two) runs over, climbs onto a swing and swings higher and
 * higher, legs pumping; maybe a grown-up pushes. Then the swing slows, they
 * hop off and go.
 */
export const swinging: ActivityDef = {
  id: 'swinging',
  radius: 0.1,
  weight: 3,
  needs: ['swings'],
  // A spot in front of the swing set (the set itself is blocked).
  at: (w) => ({ x: w.places.swings.x + Math.sin(w.places.swings.rx) * 2.6, z: w.places.swings.z + Math.cos(w.places.swings.rx) * 2.6 }),
  spawn(w, _x, _z, rng) {
    const { x, z, rx: rot } = w.places.swings;
    const seats = plotOf(w).swingSeats.filter((s) => !s.busy);
    // Where a kid stands to get on: just in front of the seat.
    const front = (sx: number, d: number) => ({ x: x + sx * Math.cos(rot) + d * Math.sin(rot), z: z - sx * Math.sin(rot) + d * Math.cos(rot) });
    const riders = seats.slice(0, rng.chance(0.5) ? 2 : 1).map((seat) => {
      seat.busy = true;
      const f = person(rng, { kid: true });
      const from = w.spot(1, rng) ?? front(seat.pivot.position.x, 6);
      const wk = new Walker(w, f, from.x, from.z, { speed: 1.6, stride: 0.42, sfx: 'leaf', home: plotOf(w).swingBlock ?? undefined });
      const at = front(seat.pivot.position.x, 0.9);
      wk.goTo(at.x, at.z);
      return { seat, f, wk, at, state: 'come' as 'come' | 'swing' | 'off', amp: 0, top: rng.range(0.4, 0.65), ph: rng.range(0, TAU), time: rng.range(30, 70) };
    });
    let pusher: Figure | null = null;
    if (rng.chance(0.4)) {
      pusher = person(rng);
      w.scene.add(pusher.group);
      const b = front(riders[0].seat.pivot.position.x, -1.7);
      w.cam.place(pusher.group, b.x, b.z);
      pusher.group.rotation.y = rot;
    }
    const self: Act = {
      update(dt, t) {
        let calm = true;
        for (const r of riders) {
          if (r.state === 'come') {
            stepSound(w, r.wk);
            if (!r.wk.update(dt)) {
              // Up onto the seat: the kid now hangs from the swing's pivot.
              r.seat.pivot.add(r.f.group);
              r.f.group.position.set(0, -2.65 + sit(r.f, 0) + 0.02, -0.05);
              r.f.group.rotation.set(0, 0, 0);
              arms(r.f, -2.6);
              r.state = 'swing';
            }
            continue;
          }
          if (r.state === 'off') continue;
          calm = false;
          // A pendulum: the angle is a sine whose size grows as they pump and
          // dies away when they stop. Legs out on the way forward.
          r.time -= dt;
          const winding = r.time <= 0 || self.ending;
          r.amp = winding ? Math.max(0, r.amp - dt * 0.12) : Math.min(r.top, r.amp + dt * 0.04);
          const a = Math.sin(t * 1.85 + r.ph);
          r.seat.pivot.rotation.x = a * r.amp;
          const legs = Math.cos(t * 1.85 + r.ph) > 0 && !winding ? -2.1 : -1.4;
          r.f.legL.rotation.x = r.f.legR.rotation.x = lerp(r.f.legL.rotation.x, legs, Math.min(1, dt * 4));
          if (winding && r.amp < 0.03) {
            // Hop off and stand in front of the swing.
            r.seat.pivot.rotation.x = 0;
            r.seat.busy = false;
            w.scene.add(r.f.group);
            r.f.group.rotation.set(0, rot + Math.PI, 0);
            arms(r.f, 0);
            r.f.legL.rotation.x = r.f.legR.rotation.x = 0;
            w.cam.place(r.f.group, r.at.x, r.at.z);
            r.state = 'off';
          }
        }
        if (pusher) {
          // Push as the seat swings back toward them.
          const s = riders[0];
          pusher.armL.rotation.x = pusher.armR.rotation.x = s.state === 'swing' && s.seat.pivot.rotation.x > s.amp * 0.6 ? -1.5 : -0.6;
        }
        if (calm && riders.every((r) => r.state === 'off')) self.done = true;
      },
    };
    return self;
  },
};

export const PLAY: ActivityDef[] = [leafJump, kite, catchBall, collector, swinging];
