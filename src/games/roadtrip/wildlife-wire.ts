// Birds on the power line. Small groups sit along the road-side wire, spaced
// unevenly, all facing into the wind and fluffed up against it in the cold; one
// looks round, one preens. As the car comes near (or the child's hand reaches
// toward them) they lift off one by one, nearest first, drop a little, then
// beat up and wheel away together over the fields. Some flocks come round and
// settle on the wire again further down the line; the rest fly off and are gone.
// Sometimes a flock flies in from the fields and lands on the wire ahead.
import { RNG, clamp, lerp } from '../../engine/rng';
import type { PoleRun } from './route';
import type { WildGL } from './wildlife-gl';
import { PF } from './wildlife-paint';
import { rest, flying } from './bird-mesh';
import { Group, Wild, Creature, flat, onScreen, sideDir } from './wildlife-lib';
import { env } from './env';
import { floraU } from './flora-mat';
import { moment } from './moments';

type Mode = 'perch' | 'fly' | 'land';

interface Bird {
  s: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  mode: Mode;
  /** Seconds until it goes (once startled). */
  delay: number;
  frame: number;
  idle: number;
  flap: number;
  /** Where it means to land (road s on the wire), when landing. */
  ts: number;
  /** The line's heading where it sits (for facing). */
  h: number;
  size: number;
  face: number;
  rng: RNG;
  c: Creature;
}

const tmp: [number, number] = [0, 0];
/** What a flock of each is called under the points. */
const BIRDS: Record<string, string> = { sparrow: 'sparrows', swallow: 'swallows', starling: 'starlings', dove: 'doves', crow: 'crows' };

export class WireFlock implements Group {
  private birds: Bird[] = [];
  private startled = false;
  /** Startled at this distance ahead along the road (0: they don't mind cars). */
  private shy: number;
  /** The flock's flight: heading (radians, world), its turn rate, and when they decide. */
  private h = 0;
  private turn = 0;
  private flown = 0;
  private decide: number;
  private reland: boolean;
  private landed = false;
  /** The ground under the flock (refreshed now and then). */
  private gy = NaN;
  private gt = 0;
  /** An incoming flock waits out over the fields (unseen) until the car is near enough to watch it land. */
  private waiting = false;

  constructor(
    w: Wild,
    gl: WildGL,
    readonly kind: string,
    private run: PoleRun,
    s0: number,
    n: number,
    private rng: RNG,
    incoming: boolean,
  ) {
    this.shy = rng.chance(0.8) ? rng.range(9, 30) : 0;
    this.decide = rng.range(2, 3.5);
    this.reland = rng.chance(0.45);
    const R = w.c.route;
    const wind = floraU.uWindDir.value;
    const fwd = sideDir(w, s0);
    // Into the wind, all the same way (or the way the line runs, if there isn't much).
    const into = wind.x * fwd.fx + wind.y * fwd.fz > 0 ? -1 : 1;
    let s = s0;
    for (let i = 0; i < n; i++) {
      const y = R.wireY(run, s);
      if (y === null) break;
      const p = R.worldOf(s, run.d);
      const b: Bird = {
        s,
        x: p.x,
        y,
        z: p.z,
        vx: 0,
        vy: 0,
        vz: 0,
        mode: 'perch',
        delay: 0,
        frame: PF.sit,
        idle: rng.range(0.5, 6),
        flap: rng.next(),
        ts: s,
        h: R.at(s).h,
        size: rng.range(0.92, 1.08),
        face: env.wind > 0.25 || rng.chance(0.7) ? into : -into,
        rng: rng.fork(),
        c: { kind, x: p.x, y, z: p.z, state: 'perched', size: 0.4 },
      };
      if (incoming) this.toFlight(b, w, 1);
      this.birds.push(b);
      // Uneven spacing: mostly close, now and then a gap.
      s += rng.chance(0.15) ? rng.range(1.6, 4) : rng.range(0.28, 0.9);
    }
    this.waiting = incoming;
    if (incoming) {
      // Out over the field, coming in to land where they were placed.
      const side = sideDir(w, s0);
      const back = rng.range(50, 90);
      this.h = Math.atan2(-side.rz, -side.rx) + rng.range(-0.5, 0.5);
      for (const b of this.birds) {
        b.mode = 'land';
        b.ts = b.s;
        b.x += side.rx * back + rng.range(-3, 3) + side.fx * rng.range(10, 30);
        b.z += side.rz * back + rng.range(-3, 3) + side.fz * rng.range(10, 30);
        b.y += rng.range(8, 16);
      }
      this.startled = true;
      this.landed = true;
    }
  }
  private toFlight(b: Bird, w: Wild, k = 1): void {
    b.mode = 'fly';
    const side = sideDir(w, b.s);
    // Away over the fields, a little ahead, with a drop off the wire first.
    const sp = b.rng.range(6.5, 9) * k;
    const a = Math.atan2(side.rz * 0.6 + side.fz * 0.8, side.rx * 0.6 + side.fx * 0.8) + b.rng.range(-0.4, 0.4);
    b.vx = Math.cos(a) * sp;
    b.vz = Math.sin(a) * sp;
    b.vy = -1.2;
    b.c.state = 'flying';
  }

  /** Startle the whole flock, nearest the car first. */
  private startle(w: Wild, from: number): void {
    if (this.startled) return;
    this.startled = true;
    const side = sideDir(w, this.birds[0]?.s ?? w.car.s);
    this.h = Math.atan2(side.rz * 0.6 + side.fz * 0.8, side.rx * 0.6 + side.fx * 0.8);
    this.turn = this.rng.range(0.35, 0.7) * (this.rng.chance(0.5) ? 1 : -1);
    for (const b of this.birds) {
      if (b.mode !== 'perch') continue;
      // A few stay put: used to it.
      if (this.rng.chance(0.08)) continue;
      b.delay = Math.abs(b.s - from) * 0.12 + b.rng.range(0, 0.6);
    }
  }

  update(dt: number, w: Wild): boolean {
    const R = w.c.route;
    const car = w.car;
    let live = 0;
    const first = this.birds[0];
    if (!first) return false;
    if (this.waiting) {
      if (first.ts - car.s > 150) return first.ts > car.s - 30;
      this.waiting = false;
    }
    // The car near: off they go. Or the hand reaching up to them.
    if (!this.startled) {
      const ahead = first.s - car.s;
      if (this.shy > 0 && ahead < this.shy && car.speed > 3) this.startle(w, first.s);
      else if (w.tip && ahead < 140) {
        for (const b of this.birds) {
          const p = onScreen(w, b.x, b.y + 0.15, b.z, tmp);
          // The hand rides the line toward them (they come in from the left of the picture):
          // they're off a moment before it gets there.
          if (p && p[0] - w.tip[0] > -125 && p[0] - w.tip[0] < 50 && Math.abs(p[1] - w.tip[1]) < 70) {
            this.startle(w, b.s);
            // The hand's doing: they come round and settle again further along the line
            // (if it goes on), and the car eases off so there's time to watch them.
            this.reland = true;
            const n = this.birds.length;
            moment({ label: n > 1 ? BIRDS[this.kind] ?? 'birds' : this.kind, pts: Math.min(6, 2 + Math.floor(n / 3)), x: b.x, y: b.y + 0.2, z: b.z, ease: 5 });
            break;
          }
        }
      }
    }
    // The flock's wheel through the air (shared, so they move as one).
    let cx = 0;
    let cy = 0;
    let cz = 0;
    let nf = 0;
    for (const b of this.birds)
      if (b.mode === 'fly') {
        cx += b.x;
        cy += b.y;
        cz += b.z;
        nf++;
      }
    if (nf) {
      cx /= nf;
      cy /= nf;
      cz /= nf;
      this.flown += dt;
      if ((this.gt -= dt) <= 0 || this.gy !== this.gy) {
        this.gy = R.ground(cx, cz);
        this.gt = 0.5;
      }
      this.h += this.turn * dt;
      if (this.flown > this.decide && !this.landed) {
        this.landed = true;
        // Back to the wire further on, if the line goes on; else away.
        // (Far enough ahead that the car hasn't passed when they settle.)
        const ahead = Math.max(first.s + 40, car.s + 110) + this.rng.range(10, 50);
        if (this.reland && ahead + 12 < this.run.s1) {
          let s = ahead;
          for (const b of this.birds) {
            if (b.mode !== 'fly') continue;
            b.mode = 'land';
            b.ts = s;
            s += this.rng.chance(0.15) ? this.rng.range(1.6, 4) : this.rng.range(0.3, 0.9);
          }
        } else this.turn *= 0.3;
      }
    }
    for (const b of this.birds) {
      if (b.c.state === 'gone') continue;
      if (b.mode === 'perch') {
        live++;
        if (b.delay > 0 && (b.delay -= dt) <= 0) {
          this.toFlight(b, w);
          continue;
        }
        // Idle: sit, fluff up, look round, preen.
        if ((b.idle -= dt) <= 0) {
          const cold = Math.max(env.wind, env.snowCover, floraU.uSeason.value > 2.6 ? 0.6 : 0);
          const r = b.rng.next();
          b.frame = r < 0.5 ? (b.rng.chance(cold) ? PF.fluff : PF.sit) : r < 0.75 ? PF.look : r < 0.9 ? PF.preen : PF.fly + 1;
          b.idle = b.frame === PF.fly + 1 ? 0.12 : b.rng.range(0.8, 5);
          if (b.rng.chance(0.08)) b.face = -b.face;
        }
        // Gone behind: done.
        if (b.s < car.s - 30) {
          b.c.state = 'gone';
          live--;
        }
        continue;
      }
      live++;
      b.flap += dt;
      if (b.mode === 'fly') {
        // Steer toward the flock's heading, held together loosely, climbing to field height.
        const sp = 8.5;
        const tx = Math.cos(this.h) * sp + (cx - b.x) * 0.25;
        const tz = Math.sin(this.h) * sp + (cz - b.z) * 0.25;
        const gy = this.gy + 9 + Math.sin(b.flap * 0.7 + b.size * 9) * 1.5;
        const ty = clamp((gy - b.y) * 0.5, -2, 2.5) + (cy - b.y) * 0.1;
        const k = 1 - Math.exp(-dt * 2.2);
        b.vx += (tx - b.vx) * k;
        b.vz += (tz - b.vz) * k;
        b.vy += (ty - b.vy) * k;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
        if (flat(w, b.x, b.z) > 260 || (this.landed && flat(w, b.x, b.z) > 140 && !this.reland)) b.c.state = 'gone';
      } else {
        // Landing: aim for the spot on the wire, slow, flutter on.
        const y = R.wireY(this.run, b.ts);
        if (y === null) {
          b.c.state = 'gone';
          continue;
        }
        const p = R.worldOf(b.ts, this.run.d);
        const dx = p.x - b.x;
        const dy = y - b.y;
        const dz = p.z - b.z;
        const dd = Math.hypot(dx, dy, dz);
        const sp = Math.min(14, 1.2 + dd * 0.5);
        const k = 1 - Math.exp(-dt * 3);
        b.vx += ((dx / (dd || 1)) * sp - b.vx) * k;
        b.vy += ((dy / (dd || 1)) * sp - b.vy) * k;
        b.vz += ((dz / (dd || 1)) * sp - b.vz) * k;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
        if (dd < 0.15) {
          b.mode = 'perch';
          b.s = b.ts;
          b.x = p.x;
          b.y = y;
          b.z = p.z;
          b.vx = b.vy = b.vz = 0;
          b.h = R.at(b.s).h;
          b.frame = PF.sit;
          b.idle = b.rng.range(0.3, 2);
          b.c.state = 'perched';
        }
        if (b.ts < car.s - 30) b.c.state = 'gone';
      }
      b.c.x = b.x;
      b.c.y = b.y;
      b.c.z = b.z;
    }
    // Everyone settled again: they may be startled once more.
    if (this.startled && this.landed && this.birds.every((b) => b.mode === 'perch' || b.c.state === 'gone')) {
      this.startled = false;
      this.landed = false;
      this.flown = 0;
      this.shy = this.rng.chance(0.5) ? this.rng.range(9, 26) : 0;
      this.reland = this.rng.chance(0.3);
      this.birds = this.birds.filter((b) => b.c.state !== 'gone');
      this.birds.sort((a, b) => a.s - b.s);
    }
    return live > 0;
  }

  draw(gl: WildGL, w: Wild): void {
    if (this.waiting) return;
    const B = gl.birds;
    const big = this.kind === 'crow' || this.kind === 'dove';
    for (const b of this.birds) {
      if (b.c.state === 'gone') continue;
      // Each its own small difference (from its size, which is its own).
      const own = (b.size * 9301) % 1;
      if (b.mode === 'perch') {
        // On the wire across it, facing into the wind (or away), each turned a little its own way;
        // sat up, the tail down past the wire.
        const yaw = b.h + (b.face > 0 ? Math.PI / 2 : -Math.PI / 2) + (own - 0.5) * 0.7;
        const p = rest();
        let size = b.size;
        p.tail = -0.25 + Math.sin(w.t * 1.3 + own * 40) * 0.05;
        if (b.frame === PF.fluff) {
          size *= 1.12;
          p.pitch = 0.2;
        } else if (b.frame === PF.look) p.yaw = own > 0.5 ? 0.9 : -0.9;
        else if (b.frame === PF.preen) {
          p.yaw = own > 0.5 ? 2.3 : -2.3;
          p.pitch = 0.55;
        } else if (b.frame === PF.fly + 1) {
          // A stretch of the wings, or a flick.
          p.fold = 0.45;
          p.flap = 0.7;
        }
        B.add(this.kind, b.x, b.y + 0.005, b.z, yaw, big ? 0.3 : 0.5, 0, size, p, 0, 11);
        continue;
      }
      // Flying: quick beats in bursts and short glides (bounding flight, the wings shut for the
      // bound); hovering on open, beating wings to land, the feet coming down.
      const sp = Math.hypot(b.vx, b.vz);
      const landing = b.mode === 'land' && sp < 3;
      const burst = landing || Math.sin(b.flap * 2.3 + b.size * 20) > -0.55;
      const p = flying(b.flap * (big ? 4 : 7) + own, big ? 0.85 : 1.0, burst ? 0 : 1);
      if (!burst && !big && this.kind !== 'starling' && this.kind !== 'swallow') p.fold = 0.85;
      if (landing) {
        p.legs = 1;
        p.tail = -0.3;
      }
      const pitch = clamp(Math.atan2(b.vy, Math.max(0.5, sp)) * 0.7 + (landing ? 0.5 : 0), -0.6, 0.9);
      const yaw = sp > 0.2 ? Math.atan2(b.vz, b.vx) : b.h;
      B.add(this.kind, b.x, b.y, b.z, yaw, pitch, b.mode === 'fly' ? this.turn * 0.8 : 0, b.size, p, 0, 11);
    }
  }

  each(f: (c: Creature) => void): void {
    if (this.waiting) return;
    for (const b of this.birds) if (b.c.state !== 'gone') f(b.c);
  }
}

/** Spawn the flocks on a stretch of wire [a, b) of road. */
export function wireFlocks(w: Wild, gl: WildGL, a: number, b: number, rng: RNG, out: Group[], kindFor: () => string | null, p = 0.42): void {
  const R = w.c.route;
  for (const run of R.poles) {
    if (run.s1 < a || run.s0 > b) continue;
    const P = run.poles;
    for (let k = 0; k < P.length - 1; k++) {
      const mid = (P[k] + P[k + 1]) / 2;
      if (mid < a || mid >= b) continue;
      const kind = kindFor();
      if (!kind || !rng.chance(p)) continue;
      const n = kind === 'starling' ? rng.int(6, 22) : kind === 'swallow' ? rng.int(4, 14) : kind === 'crow' ? rng.int(2, 5) : rng.int(3, 10);
      const s0 = lerp(P[k] + 6, P[k + 1] - 6 - n * 0.6, rng.next());
      out.push(new WireFlock(w, gl, kind, run, s0, n, rng.fork(), rng.chance(0.18)));
    }
  }
}

