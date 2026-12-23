// Under the mountain: what the hand meets. The lines it can trace (the rope along a passage, the lantern
// cables, the rail at the ledge, the city's roofs far across the water), and the things in reach by the road:
// crystals that ring, mushrooms that puff, the edge of a waterfall. A thing answers once each time it passes.
import * as THREE from 'three';
import { smoothstep } from '../../engine/rng';
import type { DecorCtx } from './decor';
import type { CarView } from './land';
import type { Track } from './track';
import { RANK } from './route';
import { REF_W, REF_H } from './paint';
import { inWindow } from './sight';
import { env } from './env';
import { moment, rideWord } from './moments';
import type { CavernPlan, Place } from './trip-cavern-plan';
import type { Piece, Thing } from './trip-cavern-piece';
import { ROAD_LINES, POST, bored, cableY, edge, ropeY } from './trip-cavern-road';
import { cityAt, QUAY_Y } from './trip-cavern-city';

type HandNow = { tip: [number, number]; mode: string; following?: { id: string } | null };
const LABEL = { crystal: 'crystal', mushroom: 'mushroom', fall: 'waterfall' } as const;

export class CavernTouch {
  private tip: [number, number] | null = null;
  private handT = 0;
  private quiet = 0;
  private touched = new Set<Thing>();
  private q = new THREE.Vector3();
  private w = { x: 0, z: 0 };
  private aimY: number | null = null;
  /** Called when a thing is touched (its sound). */
  onTouch: (t: Thing, pan: number) => void = () => {};
  /** Things touched so far, by kind (for the tests). */
  readonly count = { crystal: 0, mushroom: 0, fall: 0 };
  constructor(private c: DecorCtx, private plan: CavernPlan, private near: (s: number) => Piece[]) {}

  aim(): number | null {
    return this.aimY;
  }
  /** Where a world point is in the picture (reference px), or null behind the eye. */
  private screen(x: number, y: number, z: number): [number, number] | null {
    const o = this.c.world.position;
    this.q.set(x + o.x, y + o.y, z + o.z).project(this.c.car.camera);
    return this.q.z >= 1 || this.q.z <= -1 ? null : [((this.q.x + 1) / 2) * REF_W, ((1 - this.q.y) / 2) * REF_H];
  }

  update(dt: number, car: CarView): void {
    if ((this.handT -= dt) <= 0) {
      this.handT = 0.05;
      const h = (window as unknown as { __rt?: { hand?: HandNow } }).__rt?.hand;
      this.tip = h && h.mode !== 'title' && env.window < 0.3 ? h.tip : null;
      const id = h?.following?.id ?? '';
      rideWord.wire = 'lantern cable';
      rideWord.lamps = id.startsWith('cavern:rail') ? 'handrail' : id.startsWith('cavern:roofs') ? 'city rooftops' : 'rope';
    }
    this.quiet -= dt;
    let best = Infinity;
    this.aimY = null;
    if (!this.tip) return;
    for (const p of this.near(car.s))
      for (const t of p.things) {
        const ahead = t.s - car.s;
        if (ahead < -4 || ahead > 16) continue;
        const at = this.screen(t.x, t.y, t.z);
        if (!at || !inWindow(at[0], at[1])) continue;
        const dx = this.tip[0] - at[0], dy = at[1] - this.tip[1];
        // (The next one coming is what the hand gets ready for, riding along.)
        if (dx > -30 && dx < 420 && dx < best) {
          best = dx;
          this.aimY = 1 - (Math.min(420, Math.max(210, at[1] - 6)) / REF_H) * 2;
        }
        const wide = t.kind === 'fall' ? 120 : 52;
        if (Math.abs(dx) > wide || dy < (t.kind === 'fall' ? -400 : -80) || dy > (t.kind === 'fall' ? 400 : 60) || this.touched.has(t)) continue;
        this.touched.add(t);
        this.count[t.kind]++;
        const pan = (at[0] / REF_W) * 2 - 1;
        this.onTouch(t, pan);
        // (Each one sounds and glints or puffs; only now and then is it said and counted, or a gallery would be a list of words.)
        if (t.kind !== 'fall' && this.quiet > 0) {
          moment({ label: '', pts: 0, x: t.x, y: t.y, z: t.z, fx: t.kind === 'mushroom' ? 'smoke' : undefined });
          continue;
        }
        this.quiet = 3.5;
        moment({ label: LABEL[t.kind], pts: t.kind === 'fall' ? 4 : 1.5, x: t.x, y: t.y, z: t.z, fx: t.kind === 'fall' ? 'splash' : t.kind === 'mushroom' ? 'smoke' : undefined, ease: t.kind === 'fall' ? 2.5 : 0 });
      }
    if (this.touched.size > 400) this.touched.clear();
  }

  /** The lines near the car, in scene coordinates. */
  tracks(car: CarView): Track[] {
    const { plan } = this;
    const s = car.s;
    const out: Track[] = [];
    const p = plan.placeAt(s);
    if (bored(plan, s) || bored(plan, s + 14)) {
      const a = p.kind === 'down' ? p.s0 + 8 : s > p.b - 20 ? p.b : p.s0 - 260;
      const b = p.kind === 'down' ? p.s1 : s > p.b - 20 ? p.s1 : p.a;
      out.push(this.line(`cavern:rope:${p.i}`, 'lamps', Math.max(a, s - 6), Math.min(b, s + 60), 1, ROAD_LINES.ROPE_D - 0.05, ropeY));
      return out;
    }
    const here = edge(plan, p, s + 4);
    if (here === 'cable') {
      const [a, b] = this.run(p, s, 'cable');
      out.push(this.line(`cavern:cable:${a}`, 'wire', Math.max(a, s - 6), Math.min(b, s + 80), 1, ROAD_LINES.POST_D, cableY));
    } else if (here === 'rail') {
      const [a, b] = this.run(p, s, 'rail');
      out.push(this.line(`cavern:rail:${a}`, 'lamps', Math.max(a, s - 6), Math.min(b, s + 80), 1, ROAD_LINES.RAIL_D, () => ROAD_LINES.RAIL_Y));
    }
    if (p.kind === 'city') {
      // The city's own skyline, far across the water: steps from terrace to terrace.
      const top = (u: number) => {
        const k = Math.floor(u / 8) + 0.5;
        const at = (q: number) => {
          const c = cityAt(plan, p, q * 8);
          return c.n ? p.water - p.level + QUAY_Y + c.n * 7.2 + 5 : NaN;
        };
        const f = smoothstep(0.3, 0.7, u / 8 - Math.floor(u / 8));
        const a = at(k), b = at(k + 1);
        return a + (b - a) * f;
      };
      out.push(this.line(`cavern:roofs:${p.i}`, 'lamps', Math.max(p.a + 60, s + 10), Math.min(p.b - 40, s + 300), 6, 130, top, 9));
    }
    return out;
  }

  /** The whole run of rail or cable that s is in. */
  private run(p: Place, s: number, k: string): [number, number] {
    let a = Math.floor(s / POST) * POST, b = a + POST;
    while (a > p.a && edge(this.plan, p, a - POST + 1) === k) a -= POST;
    while (b < p.b && edge(this.plan, p, b + 1) === k) b += POST;
    return [a, b];
  }

  private line(id: string, kind: 'wire' | 'lamps', from: number, to: number, step: number, d: number, y: (s: number) => number, rank = RANK[kind]): Track {
    const R = this.c.route;
    const o = this.c.world.position;
    return {
      kind, id, rank, from, to: Math.max(from, to), step,
      at: (u, v) => {
        const h = y(u);
        if (Number.isNaN(h)) return false;
        const w = R.worldOf(u, d, this.w);
        v.set(w.x + o.x, R.roadY(u) + h + o.y, w.z + o.z);
        return true;
      },
    };
  }
}
