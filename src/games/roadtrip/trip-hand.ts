// What the hand meets on a special trip: the parts every trip's own touching (trip-*-touch.ts) is made of.
import * as THREE from 'three';
import type { DecorCtx } from './decor';
import type { GuideKind } from './route';
import { RANK } from './route';
import type { Track } from './track';
import { REF_W, REF_H } from './paint';
import { env } from './env';
import { clamp } from '../../engine/rng';
import { clock } from './weather';

type HandNow = { tip: [number, number]; mode: string; following?: { id: string } | null };

export class TripHand {
  /** The fingertips on the picture (reference px), or null while the hand is in. */
  tip: [number, number] | null = null;
  /** The line under them ('' for none). */
  following = '';
  private handT = 0;
  private q = new THREE.Vector3();
  private w = { x: 0, z: 0 };
  constructor(protected c: DecorCtx) {}

  /** Looks where the hand is, twenty times a second; true when it did. */
  protected look(dt: number): boolean {
    if ((this.handT -= dt) > 0) return false;
    this.handT = 0.05;
    const h = (window as unknown as { __rt?: { hand?: HandNow } }).__rt?.hand;
    this.tip = h && h.mode !== 'title' && env.window < 0.3 ? h.tip : null;
    this.following = h?.following?.id ?? '';
    return true;
  }
  /** Where a world point is in the picture (reference px), or null behind the eye. */
  protected screen(x: number, y: number, z: number): [number, number] | null {
    const o = this.c.world.position;
    this.q.set(x + o.x, y + o.y, z + o.z).project(this.c.car.camera);
    return this.q.z >= 1 || this.q.z <= -1 ? null : [((this.q.x + 1) / 2) * REF_W, ((1 - this.q.y) / 2) * REF_H];
  }
  /** A line for the hand along the road from `from` to `to`, `d` across, `y(s)` over the road (NaN: none there). */
  protected line(id: string, kind: GuideKind, from: number, to: number, step: number, d: number, y: (s: number) => number, rank = RANK[kind]): Track {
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

/** The clock the glass and the air go by, and the still weather of a trip (skylife.ts does this on the open road). */
export function stillWeather(dt: number, speed: number, wind: number): void {
  clock.t += dt;
  clock.speed = speed;
  env.rain = env.snow = env.fog = env.wet = env.cover = env.storm = env.lightning = env.rainbow = env.snowCover = env.roadSnow = env.caution = 0;
  env.wind = wind;
  env.season = 1.3;
  env.weather = 'clear';
  const want = env.windowUser === 1 ? 1 : 0;
  env.windowWant = want;
  if (!(env.windowWait && want > env.window)) env.window = clamp(env.window + clamp(want - env.window, -dt / 2.6, dt / 2.6), 0, 1);
}
