// Something sitting on the fence by the road: a hawk up on a post watching the
// verge, a crow on the top rail, a fox sat at the foot of a post at dawn. Each
// comes from the land around it (wildlife.ts rolls for one where a fence runs on
// the child's side) and goes somewhere: when the child's hand comes riding along
// the fence toward it, it looks round, then the hawk drops off the post and
// beats away low over the field, the crow flaps off with a hop, the fox trots
// off into the grass and is gone. The game hears of it as a moment (moments.ts):
// a glint, a few trip points with its name, and the car easing so it can be
// watched. Left alone, it stays where it is and the car passes it by.
import { RNG, clamp } from '../../engine/rng';
import type { FenceRun } from './route';
import type { WildGL } from './wildlife-gl';
import { QF, GF, Cell } from './wildlife-paint';
import { Group, Wild, Creature, flat, onScreen, sideDir } from './wildlife-lib';
import { moment } from './moments';
import { limitSpeed } from './drive';
import * as THREE from 'three';
import { Beast } from './beast-pose';
import { SPECS } from './beast-geo';
import { BREED_ROW } from './beast-mesh';

export type SitterKind = 'hawk' | 'crow' | 'fox';
type St = 'sit' | 'alert' | 'leave' | 'gone';

const PTS: Record<SitterKind, number> = { hawk: 5, crow: 3, fox: 5 };
const SIZE: Record<SitterKind, number> = { hawk: 0.6, crow: 0.45, fox: 0.9 };
const tmp: [number, number] = [0, 0];
const eye = new THREE.Vector3();

export class Sitter implements Group {
  private x: number;
  private y: number;
  private z: number;
  private vx = 0;
  private vy = 0;
  private vz = 0;
  private st: St = 'sit';
  private timer: number;
  private clk = 0;
  private frame = 0;
  /** Facing along the road: +1 the way the car goes, -1 back toward it. */
  private face: number;
  private h: number;
  /** Seconds the car has eased for it. */
  private eased = 0;
  private c: Creature;
  private s: number;
  private sit: Cell[];
  private fly: Cell[];
  /** The fox is a 3D animal (beast-pose.ts), sitting on its haunches. */
  private b: Beast | null = null;

  constructor(
    w: Wild,
    gl: WildGL,
    readonly kind: SitterKind,
    /** The post (or pole): road position, offset, and the height of its top above the ground. */
    private post: { s: number; d: number; top: number },
    private rng: RNG,
  ) {
    const R = w.c.route;
    const s = post.s;
    this.s = s;
    // Birds on the post top; the fox at its foot, on the field side.
    const d = kind === 'fox' ? post.d + Math.sign(post.d || 1) * 0.7 : post.d;
    const p = R.worldOf(s, d);
    this.x = p.x;
    this.z = p.z;
    this.y = kind === 'fox' ? R.ground(p.x, p.z) : R.groundAt(s, post.d) + post.top + 0.02;
    this.h = R.at(s).h;
    this.face = rng.chance(0.6) ? -1 : 1;
    this.timer = rng.range(1, 4);
    this.sit = kind === 'hawk' ? gl.cells['hawk-perch'] : gl.cells[kind];
    this.fly = kind === 'hawk' ? gl.cells.hawk : gl.cells[kind];
    this.c = { kind, x: this.x, y: this.y, z: this.z, state: 'perched', size: SIZE[kind] };
    if (kind === 'fox') {
      this.b = new Beast(SPECS.fox, rng.next());
      this.b.scale = rng.range(0.92, 1.05);
      this.b.place(this.x, this.y, this.z, this.h + (this.face < 0 ? Math.PI : 0));
    }
  }

  update(dt: number, w: Wild): boolean {
    const car = w.car;
    const r = this.rng;
    this.clk += dt;
    switch (this.st) {
      case 'sit': {
        // Idle: a hawk turns its head now and then; a crow pecks at the rail; a fox sits and looks about.
        if ((this.timer -= dt) <= 0) {
          this.timer = r.range(1, 4);
          if (this.kind === 'hawk') this.frame = this.frame === 0 && r.chance(0.6) ? 1 : 0;
          else if (this.kind === 'crow') this.frame = r.chance(0.3) ? GF.peck : GF.stand;
          else this.frame = r.chance(0.5) ? QF.stand : QF.alert;
          if (r.chance(0.15)) this.face = -this.face;
        }
        const p = onScreen(w, this.x, this.y + 0.3, this.z, tmp);
        const ahead = Math.hypot(this.x - car.x, this.z - car.z);
        // In view ahead with the hand out of the window: the car eases off so there's time to reach it.
        // (Held while it's in view, up to a few seconds.)
        if (this.eased < 7 && p && w.tip && ahead < 90 && this.kind !== 'crow' && p[0] > 0 && p[0] < 1344) {
          this.eased += dt;
          limitSpeed('moment', 9, 0.8);
        }
        // The hand coming along toward it (from the left of the picture), close: it goes.
        if (p && w.tip && p[0] - w.tip[0] > -170 && p[0] - w.tip[0] < 70 && Math.abs(p[1] - w.tip[1]) < 110) {
          this.st = 'alert';
          this.timer = r.range(0.25, 0.6);
          this.frame = this.kind === 'hawk' ? 1 : this.kind === 'crow' ? GF.stand : QF.alert;
          this.face = -1;
          moment({ label: this.kind, pts: PTS[this.kind], x: this.x, y: this.y + 0.3, z: this.z, ease: this.kind === 'crow' ? 3 : 5 });
        }
        break;
      }
      case 'alert':
        if ((this.timer -= dt) <= 0) this.go(w);
        break;
      case 'leave': {
        if (this.kind === 'fox') {
          // Trotting off into the field, a bound or two to start.
          this.x += this.vx * dt;
          this.z += this.vz * dt;
          const v = Math.hypot(this.vx, this.vz);
          this.clk += v * dt;
          this.frame = v > 3.5 ? QF.bound + (Math.floor(this.clk / 0.5) % 4) : QF.walk + (Math.floor(this.clk / 0.32) % 4);
          this.vx *= 1 - dt * 0.25;
          this.vz *= 1 - dt * 0.25;
          if (this.clk > 3) {
            const gy = w.c.route.ground(this.x, this.z);
            this.y += (gy - this.y) * Math.min(1, dt * 6);
          }
          if ((this.timer -= dt) <= 0) this.st = 'gone';
        } else {
          // Off the post: a drop, then strong beats out and up over the field.
          this.vy += (1.6 - this.vy) * Math.min(1, dt * 1.5);
          this.x += this.vx * dt;
          this.y += this.vy * dt;
          this.z += this.vz * dt;
          if (flat(w, this.x, this.z) > 220) this.st = 'gone';
        }
        break;
      }
    }
    // Left behind.
    if (this.s < car.s - 40 && this.st === 'sit') this.st = 'gone';
    this.c.x = this.x;
    this.c.y = this.y;
    this.c.z = this.z;
    this.c.state = this.st === 'sit' ? 'perched' : this.st === 'alert' ? 'alert' : this.kind === 'fox' ? 'fleeing' : 'flying';
    if (this.b && this.st !== 'gone') {
      // Sat at the post's foot looking about (at the car when it looks up); then up and off.
      const b = this.b;
      const e = w.c.car.camera.matrixWorld.elements;
      eye.set(e[12], e[13], e[14]).sub(w.origin);
      b.x = this.x;
      b.y = this.y;
      b.z = this.z;
      const leaving = this.st === 'leave';
      b.heading = leaving ? Math.atan2(this.vz, this.vx) : this.h + (this.face < 0 ? Math.PI : 0);
      b.sit = leaving ? 0 : 0.85;
      b.look = !leaving && (this.st === 'alert' || this.frame === QF.alert) ? eye : null;
      b.alert = this.st === 'alert' ? 1 : leaving ? -1 : 0;
      const R = w.c.route;
      b.update(dt, (x, z) => R.ground(x, z), 0.25);
    }
    return this.st !== 'gone';
  }

  /** Away from the road and a little along it, the way it was facing. */
  private go(w: Wild): void {
    const sd = sideDir(w, this.s);
    const out = Math.sign(this.post.d || 1);
    const along = this.rng.range(0.2, 0.6) * (this.rng.chance(0.5) ? 1 : -1);
    const ax = sd.rx * out + sd.fx * along;
    const az = sd.rz * out + sd.fz * along;
    const n = Math.hypot(ax, az) || 1;
    const sp = this.kind === 'fox' ? this.rng.range(4.5, 5.5) : this.kind === 'hawk' ? this.rng.range(7, 9) : this.rng.range(6, 7.5);
    this.vx = (ax / n) * sp;
    this.vz = (az / n) * sp;
    this.vy = this.kind === 'fox' ? 0 : this.kind === 'hawk' ? -1.4 : 0.8;
    this.st = 'leave';
    this.clk = 0;
    this.timer = this.kind === 'fox' ? this.rng.range(5, 7) : 99;
  }

  draw(gl: WildGL): void {
    if (this.st === 'gone') return;
    if (this.st === 'leave' && this.kind !== 'fox') {
      const ph = this.clk * (this.kind === 'hawk' ? 6 : 8);
      const glide = this.kind === 'hawk' && this.clk > 2.5 && Math.sin(this.clk * 1.3) > 0.2;
      const base = this.kind === 'hawk' ? 2 : GF.fly; // (the hawk's row: two seen from below, then side on)
      const f = glide ? base + 4 : base + (Math.floor(ph) % 4);
      gl.push(this.fly[f] ?? this.fly[0], this.x, this.y, this.z, 1, !gl.goesRight(this.vx, this.vz, this.vy), clamp(this.vy * 0.06, -0.3, 0.3) * (gl.goesRight(this.vx, this.vz) ? 1 : -1));
      return;
    }
    if (this.b) {
      gl.beasts.get('fox')?.add(this.b, BREED_ROW.fox, this.b.seed);
      return;
    }
    if (this.st === 'leave') {
      gl.push(this.sit[this.frame], this.x, this.y, this.z, 1, !gl.goesRight(this.vx, this.vz));
      return;
    }
    const fx = Math.cos(this.h) * this.face;
    const fz = Math.sin(this.h) * this.face;
    gl.push(this.sit[this.frame] ?? this.sit[0], this.x, this.y, this.z, this.kind === 'hawk' ? 1.2 : 1, !gl.goesRight(fx, fz));
  }

  each(f: (c: Creature) => void): void {
    if (this.st !== 'gone') f(this.c);
  }
}

/**
 * Perhaps something sitting by the road on the child's side within road [a, b): on a fence
 * post (not the first or last), or, where there's no fence, a hawk or a crow on top of a
 * power pole. Of a kind that suits the hour and the season (chosen by wildlife.ts).
 */
export function fenceSitter(w: Wild, gl: WildGL, a: number, b: number, rng: RNG, kind: SitterKind | null, out: Group[]): void {
  if (!kind) return;
  const R = w.c.route;
  for (const f of R.fences as FenceRun[]) {
    // The passenger side (+d) is the child's; near enough the road to reach toward.
    if (f.d <= 0 || f.d > 16 || f.s1 < a || f.s0 > b) continue;
    const k0 = Math.ceil((Math.max(a, f.s0) - f.s0) / f.post) + 1;
    const k1 = Math.floor((Math.min(b, f.s1) - f.s0) / f.post) - 1;
    if (k1 < k0) continue;
    const s = f.s0 + rng.int(k0, k1) * f.post;
    out.push(new Sitter(w, gl, kind, { s, d: f.d, top: f.top }, rng.fork()));
    return;
  }
  if (kind === 'fox') return;
  for (const run of R.poles) {
    if (run.d <= 0 || run.d > 30 || run.s1 < a || run.s0 > b) continue;
    const P = run.poles.filter((s, k) => s >= a && s < b && k > 0 && k < run.poles.length - 1);
    if (!P.length) continue;
    out.push(new Sitter(w, gl, kind, { s: P[rng.int(0, P.length - 1)], d: run.d + 0.9, top: run.height + POLE_TOP }, rng.fork()));
    return;
  }
}
/** How far a pole stands above its crossarm (metres). */
const POLE_TOP = 0.7;
