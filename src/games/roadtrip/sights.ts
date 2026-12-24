// The roadside sights the child can reach toward (sights-plan.ts says where):
// a fisherman casting on the river or the lake shore, a log cabin with smoke
// from its chimney, a small town round a stop light (traffic-town.ts), and the
// hedges along the field edges, whose leaves swirl up when the fingers brush
// them. Each is built in 3D well before it comes into view and taken down once
// it's behind; each answers the hand where it is (a wave back, a mailbox flag
// up, smoke curling round the fingers) and tells the game as a moment
// (moments.ts), so the points and their word show on the thing itself.
//
// Riding along, the hand reaches for the nearest of them when there's no line
// to follow (`sightAim`, read by main.ts), so the stretches between power lines
// and fences have something in them too.
import * as THREE from 'three';
import type { DecorCtx } from './decor';
import type { CarView } from './land';
import { REF_W, REF_H } from './paint';
import { canSee, inWindow } from './sight';
import { moment } from './moments';
import { plansFor, Plan, BigPlan, SightKind } from './sights-plan';
import type { Track } from './track';
import { buildCabin } from './sight-cabin';
import { buildFisher } from './sight-fisher';
import { buildTown } from './traffic-town';
import { buildStakes } from './sight-stakes';
import { buildPicnic } from './sight-picnic';
import { buildRail } from './sight-rail';
import { buildRailway } from './train';
import { buildTunnel } from './tunnel';
import { env } from './env';
import { carAt } from './lane';

/** What a sight needs each frame. */
export interface SightCtx {
  c: DecorCtx;
  dt: number;
  t: number;
  car: CarView;
  /** The fingertips (reference px), or null (title card, window up). */
  tip: [number, number] | null;
  /** The hand's gesture ('wave' when the player presses V). */
  pose: string;
  mode: string;
  /** A world point on screen (reference px), or null behind the eye. */
  screen(x: number, y: number, z: number, out?: [number, number]): [number, number] | null;
  /** Can the child see this world point (in a window, not behind the land)? */
  see(x: number, y: number, z: number): boolean;
  /** Ask the child's hand to wave (riding along, when someone waves first or is close). */
  wave(): void;
}

export interface Sight {
  readonly kind: SightKind;
  /** Road positions it stands over: built before `from`, taken down after `to`. */
  readonly from: number;
  readonly to: number;
  update(x: SightCtx): void;
  /** Where on screen something can be touched now (reference px), for the hand to reach for. */
  touchables(x: SightCtx, out: [number, number][]): void;
  /** Lines for the hand (a town's picket fences), in scene coordinates, for the car at road position s. */
  tracks?(s: number): Track[];
  dispose(): void;
}

/** Hedge plants by the road, as the scenery planted them (world, the top of the hedge). */
export interface HedgeSpot {
  x: number;
  y: number;
  z: number;
  h: number;
  /** What it is: a hedge, or a crop in its row ('vine', 'lavender', 'tea', 'sunflower', 'apple'). */
  kind: string;
}

/** What brushing each answers with: its word, and what flies up. */
const BRUSHED: Record<string, { label: string; fx: 'leaves' | 'snow' | 'smoke' | 'splash'; pts: number }> = {
  hedge: { label: 'hedge leaves', fx: 'leaves', pts: 1 },
  vine: { label: 'vine leaves', fx: 'leaves', pts: 1 },
  lavender: { label: 'lavender', fx: 'smoke', pts: 1 },
  tea: { label: 'tea leaves', fx: 'leaves', pts: 1 },
  sunflower: { label: 'sunflower nods', fx: 'leaves', pts: 2 },
  apple: { label: 'an apple falls', fx: 'leaves', pts: 2 },
};

/** Built this far ahead (metres of road) so nothing appears in view. */
const AHEAD: Record<SightKind, number> = { town: 1600, cabin: 1100, fisher: 900, stakes: 300, picnic: 700, rail: 300, railway: 400, tunnel: 1300 };
const BEHIND = 160;

/** The autopilot's reach: the hand's comfortable band (reference px). */
const BAND: [number, number] = [205, 395];

let aimY: number | null = null;
/** Testing: ?nosights builds none of them (and nothing to brush), to compare. */
const OFF = typeof location !== 'undefined' && new URLSearchParams(location.search).has('nosights');

/**
 * Riding along with no line to follow: the height (normalised, -1 bottom .. 1 top) of the
 * nearest thing coming toward the hand that it could touch, or null.
 */
export function sightAim(): number | null {
  return aimY;
}

export function sights(c: DecorCtx, hedges: (x: number, z: number, r: number) => HedgeSpot[]) {
  const R = c.route;
  const plans = plansFor(R);
  const live = new Map<Plan | BigPlan, Sight>();
  const V = new THREE.Vector3();
  const P2: [number, number] = [0, 0];
  let lookT = 0;
  let hand: { tip: [number, number] | null; pose: string; mode: string; gesture?: (k: 'spread' | 'wave') => void } = { tip: null, pose: 'flat', mode: 'title' };
  let handT = 0;
  let waveAsked = -99;
  const pts: [number, number][] = [];
  const debug = { buildMs: 0, frameMs: 0, touchable: false, count: 0, built: [] as string[], aim: null as number | null };

  const ctx: SightCtx = {
    c,
    dt: 0,
    t: 0,
    car: { x: 0, z: 0, s: 0, h: 0, speed: 0, night: 0 },
    tip: null,
    pose: 'flat',
    mode: 'title',
    screen(x, y, z, out = [0, 0]) {
      V.set(x, y, z).add(c.world.position).project(c.car.camera);
      if (V.z < -1 || V.z > 1) return null;
      out[0] = ((V.x + 1) / 2) * REF_W;
      out[1] = ((1 - V.y) / 2) * REF_H;
      return out;
    },
    see: (x, y, z) => canSee(x, y, z),
    wave() {
      if (ctx.t - waveAsked < 3 || hand.mode !== 'ride') return;
      waveAsked = ctx.t;
      hand.gesture?.('wave');
    },
  };

  // ---- Hedges: leaves swirl off where the fingers brush the top ----
  const brushed = new Map<number, number>();
  let hedgeT = 0;
  let lastLeaf = -9;
  /** The hedges and crop rows round the car (looked up a few times a second). */
  let nearHedges: HedgeSpot[] = [];
  const hedgeTouch = (x: SightCtx) => {
    if (!x.tip || (hedgeT -= x.dt) > 0) return;
    hedgeT = 0.1;
    const car = x.car;
    // Only those beside the road on the child's side, a little ahead.
    const fx = Math.cos(car.h), fz = Math.sin(car.h);
    nearHedges = hedges(car.x, car.z, 45).filter((hd) => {
      const dx = hd.x - car.x, dz = hd.z - car.z;
      return dx * fx + dz * fz > -6 && -dx * fz + dz * fx > 3;
    });
    for (const hd of nearHedges) {
      const top = hd.y + hd.h * 0.85;
      const p = x.screen(hd.x, top, hd.z, P2);
      if (!p || Math.abs(p[0] - x.tip[0]) > 46 || Math.abs(p[1] - x.tip[1]) > 40) continue;
      const key = Math.floor(hd.x / 4) * 100003 + Math.floor(hd.z / 4);
      if ((brushed.get(key) ?? -99) > x.t - 30 || x.t - lastLeaf < 0.8) continue;
      if (!x.see(hd.x, top, hd.z)) continue;
      brushed.set(key, x.t);
      lastLeaf = x.t;
      const winter = env.snowCover > 0.3;
      const b = BRUSHED[hd.kind] ?? BRUSHED.hedge;
      moment({ label: winter ? `snow off the ${hd.kind === 'hedge' ? 'hedge' : 'rows'}` : b.label, pts: b.pts, x: hd.x, y: top, z: hd.z, fx: winter ? 'snow' : b.fx });
      if (brushed.size > 300) brushed.clear();
      break;
    }
  };
  const hedgeTouchables = (x: SightCtx, out: [number, number][]) => {
    for (let i = 0; i < nearHedges.length; i += 3) {
      const hd = nearHedges[i];
      const p = x.screen(hd.x, hd.y + hd.h * 0.85, hd.z);
      if (p) out.push(p);
    }
  };

  const make = (p: Plan | BigPlan): Sight | null => {
    if (p.kind === 'cabin') return buildCabin(c, p);
    if (p.kind === 'fisher') return buildFisher(c, p);
    if (p.kind === 'stakes') return buildStakes(c, p);
    if (p.kind === 'picnic') return buildPicnic(c, p);
    if (p.kind === 'rail') return buildRail(c, p);
    if (p.kind === 'railway') return buildRailway(c, p);
    if (p.kind === 'tunnel') return buildTunnel(c, p);
    return buildTown(c, p);
  };

  const api = {
    plans,
    tracks(car: CarView): Track[] {
      const out: Track[] = [];
      for (const sg of live.values()) if (sg.tracks) out.push(...sg.tracks(car.s));
      return out;
    },
    /** The car changed lanes: what stands by one side of the road or the other is built again (a railway's gates, a car pulled off the road). */
    reseat(): void {
      for (const [p, sg] of live)
        if (p.kind === 'railway' || p.kind === 'fisher' || p.kind === 'picnic') {
          sg.dispose();
          live.delete(p);
        }
      lookT = 0;
    },
    update(dt: number, t: number, car: CarView) {
      const f0 = performance.now();
      ctx.dt = dt;
      ctx.t = t;
      ctx.car = car;
      // The fingertips, the gesture and the mode, read now and then (the getter makes a new object).
      if ((handT -= dt) <= 0) {
        handT = 0.05;
        const rt = (window as unknown as { __rt?: { hand?: typeof hand } }).__rt;
        const h = rt?.hand;
        hand = h ? { tip: h.mode !== 'title' && h.tip ? h.tip : null, pose: h.pose ?? 'flat', mode: h.mode ?? 'title', gesture: h.gesture } : hand;
        if (env.window > 0.3) hand.tip = null;
      }
      ctx.tip = hand.tip;
      ctx.pose = hand.pose;
      ctx.mode = hand.mode;
      // What to build and take down, looked over a few times a second.
      if ((lookT -= dt) <= 0) {
        lookT = 0.4;
        const near: (Plan | BigPlan)[] = OFF ? [] : [...plans.between(car.s - 400, car.s + 1700), ...plans.bigBetween(car.s - 400, car.s + 1700)];
        const want = new Set(near.filter((p) => car.s > startOf(p) - AHEAD[p.kind] && car.s < endOf(p) + BEHIND));
        for (const [p, sg] of live)
          if (!want.has(p)) {
            sg.dispose();
            live.delete(p);
          }
        for (const p of want)
          if (!live.has(p)) {
            const t0 = performance.now();
            const sg = make(p);
            debug.buildMs = Math.max(debug.buildMs, performance.now() - t0);
            if (sg) live.set(p, sg);
          }
        debug.count = live.size;
        debug.built = [...live.keys()].map((p) => `${p.kind}@${Math.round(p.kind === 'town' ? p.j.s : p.s)}`);
      }
      for (const sg of live.values()) sg.update(ctx);
      if (!OFF) hedgeTouch(ctx);
      // What the hand could reach for now, for the autopilot and for the record.
      pts.length = 0;
      if (ctx.tip) {
        for (const sg of live.values()) sg.touchables(ctx, pts);
        if (!OFF) hedgeTouchables(ctx, pts);
      }
      let best: [number, number] | null = null;
      let touchable = false;
      if (ctx.tip) {
        const tx = ctx.tip[0];
        for (const p of pts) {
          if (!inWindow(p[0], p[1])) continue;
          // Coming toward the hand from ahead (the left of the picture), or at it.
          const ahead = tx - p[0];
          if (ahead < -60 || ahead > 380) continue;
          if (p[1] >= BAND[0] - 30 && p[1] <= BAND[1] + 30 && Math.abs(ahead) < 150) touchable = true;
          if (!best || p[0] > best[0]) best = p;
        }
      }
      aimY = best ? 1 - (Math.min(BAND[1], Math.max(BAND[0], best[1])) / REF_H) * 2 : null;
      debug.touchable = touchable;
      debug.aim = aimY;
      debug.frameMs = debug.frameMs * 0.95 + (performance.now() - f0) * 0.05;
    },
  };
  Object.assign(window, {
    __sights: Object.assign(debug, {
      plans,
      live,
      /** Road position of the next sight of a kind (for ?s=): a little before it comes into view. */
      find(kind: SightKind, from = 0) {
        const p = kind === 'railway' || kind === 'tunnel' ? plans.nextBig(kind, from) : plans.next(kind, from);
        if (!p) return null;
        return { at: Math.round(p.kind === 'town' ? p.j.s : p.s), start: Math.round(startOf(p) - (p.kind === 'town' ? 60 : 160)), plan: p };
      },
      /**
       * Testing: jump the car to just before the next sight of a kind (a railway: `ahead` metres before
       * its line comes alongside; 'crossing': before its next level crossing), building the land there at once.
       */
      go(kind: SightKind | 'crossing', ahead = 160) {
        const rt = (window as unknown as { __rt?: Record<string, any> }).__rt;
        if (!rt) return null;
        const from = rt.drive.s + 30;
        let at: number | null = null;
        if (kind === 'crossing') {
          R.ensure(from + 60000);
          for (const r of R.railways) for (const q of r.crossings) if (q.s > from + ahead && (at === null || q.s < at)) at = q.s;
          if (at !== null) at -= ahead;
        } else {
          const p = kind === 'railway' || kind === 'tunnel' ? plans.nextBig(kind, from) : plans.next(kind, from);
          if (p) at = p.kind === 'railway' ? p.rail.sa - ahead : startOf(p) - ahead;
        }
        if (at === null) return null;
        rt.drive.s = Math.max(30, at);
        rt.drive.v = 17;
        R.ensure(rt.drive.s + 7000);
        const q = carAt(R, rt.drive.s);
        const view = { x: q.x, z: q.z, s: rt.drive.s, h: q.h, speed: 17, night: 0 };
        rt.land.update(0, 0, view, 50);
        for (let k = 0; k < 400 && !rt.land.settled; k++) rt.land.update(0, 0, view, 50);
        rt.strips.update(0, 0, view, 1e9);
        return Math.round(rt.drive.s);
      },
    }),
  });
  return api;
}

const startOf = (p: Plan | BigPlan) => (p.kind === 'town' ? p.s0 : p.s);
const endOf = (p: Plan | BigPlan) => (p.kind === 'town' || p.kind === 'stakes' || p.kind === 'rail' || p.kind === 'railway' || p.kind === 'tunnel' ? p.s1 : p.s);
