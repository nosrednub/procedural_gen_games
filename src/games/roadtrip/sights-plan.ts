// Where the roadside sights stand: a log cabin up in the woods and mountains, a
// fisherman on a river bank or out on the lake shore, a small town grown round
// a crossroads with a stop light. Each is decided by the road itself (a hash of
// the seed and the stretch of road), never by the route planner's own random
// stream, so adding sights changes no road, pole or fence; and the same answer
// comes back to whoever asks: the scenery (to keep trees and bushes out of a
// cabin's yard and a town's lots) and the sights module (to build them).
//
// Testing: ?town makes every crossroads in open country a town (route.ts); ?sight=fisher or
// ?sight=cabin puts one wherever one could be. __sights.find(kind) (sights.ts)
// says where the next one is, for ?s=.
import { RNG, hash3 } from '../../engine/rng';
import { WATER, MAIN_STREET, BORE, Route, Biome, Junction, Crossing, Railway, Tunnel } from './route';

export type SightKind = 'cabin' | 'fisher' | 'town' | 'stakes' | 'picnic' | 'rail' | 'railway' | 'tunnel';

export interface CabinPlan {
  kind: 'cabin';
  s: number;
  /** Distance beside the road of the cabin's centre (the passenger side is +). */
  d: number;
  x: number;
  z: number;
  /** Ground under it (the floor sits on stones a little above the highest corner). */
  y: number;
  /** Heading of the road there. */
  h: number;
  seed: number;
}

export interface FisherPlan {
  kind: 'fisher';
  /** Road position nearest. */
  s: number;
  x: number;
  z: number;
  /** Ground (riverbed when wading) under his boots. */
  y: number;
  /** His distance beside the road (at s). */
  d: number;
  /** Which way he faces (world angle): out over the water. */
  face: number;
  /** Which way the water runs past him (world angle), for the fly's drift. */
  flow: number;
  wading: boolean;
  /** The car he came in, parked on the shoulder (road position), if there's a place for it. */
  parkS: number | null;
  seed: number;
}

export interface TownPlan {
  kind: 'town';
  /** The crossroads it grew round (the stop line is j.s). */
  j: Junction;
  index: number;
  /** Main street: from s0 to s1 along the road. */
  s0: number;
  s1: number;
  name: string;
  seed: number;
}

/** Snow stakes along a mountain road, over one road chunk (s to s1). */
export interface StakesPlan {
  kind: 'stakes';
  s: number;
  s1: number;
  seed: number;
  /** May a stake stand at road position s (not at a bridge, crossroads or in a town)? */
  ok(s: number): boolean;
}

/** A family's picnic on the grass by the road. */
export interface PicnicPlan {
  kind: 'picnic';
  s: number;
  d: number;
  x: number;
  z: number;
  seed: number;
}

/** A guardrail where the land falls away steeply on the child's side: its runs (road positions). */
export interface RailPlan {
  kind: 'rail';
  s: number;
  s1: number;
  runs: [number, number][];
}

/** A railway alongside the road (route.ts lays it; train.ts runs it): s to s1 is where it can be seen from the road. */
export interface RailwayPlan {
  kind: 'railway';
  s: number;
  s1: number;
  rail: Railway;
  index: number;
}

/** A road tunnel (route.ts bores it; tunnel.ts lines it): s to s1 is the bore. */
export interface TunnelPlan {
  kind: 'tunnel';
  s: number;
  s1: number;
  t: Tunnel;
  index: number;
}

export type Plan = CabinPlan | FisherPlan | TownPlan | StakesPlan | PicnicPlan | RailPlan;
/** The long ones, laid by the route itself (railways, tunnels): asked for apart from the rest (bigBetween, nextBig). */
export type BigPlan = RailwayPlan | TunnelPlan;
type ChunkPlan = CabinPlan | FisherPlan | StakesPlan | PicnicPlan | RailPlan;

const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
const FORCE = params.get('sight') ?? '';

/** Road chunk the cabins and lake fishermen are decided in (metres). */
const CHUNK = 520;
const WOODS: Biome[] = ['mountain', 'pine', 'forest', 'birch'];
/** Main street runs this far before and after the stop line. */
export const TOWN_BEFORE = -MAIN_STREET[0] - 20;
export const TOWN_AFTER = MAIN_STREET[1] - 30;
/** A town clears this far each side of the road (no trees in the lots). */
export const TOWN_HALF = 46;
/** A cabin's yard (radius about its centre, metres) kept clear of trees and bushes. */
const CABIN_CLEAR = 15;

const NAMES = ['Millbrook', 'Cedar Falls', 'Pine Hollow', 'Oak Ridge', 'Fairview', 'Willow Creek', 'Maple Grove', 'Clearwater', 'Harmony', 'Prospect', 'Bluebell', 'Kettle Corner', 'Sweetwater', 'Elm Springs', 'Haybrook', 'Linden'];

export class SightPlans {
  private chunks = new Map<number, ChunkPlan[]>();
  private towns = new Map<number, TownPlan | null>();
  private crossFish = new Map<number, FisherPlan | null>();

  constructor(private route: Route) {}

  private amount(s: number, list: Biome[]): number {
    let a = 0;
    for (const b of list) a += this.route.amount(s, b);
    return a;
  }

  /** The town at junction i, if it grew one (route.ts marks the junction; main street runs either side). */
  town(i: number): TownPlan | null {
    let t = this.towns.get(i);
    if (t !== undefined) return t;
    const R = this.route;
    const j = R.junctions[i];
    t = null;
    if (j && j.town) {
      const rng = new RNG(hash3(R.seed, Math.floor(j.s), 5113));
      t = { kind: 'town', j, index: i, s0: j.s - TOWN_BEFORE, s1: j.s + TOWN_AFTER, name: rng.pick(NAMES), seed: hash3(R.seed, Math.floor(j.s), 5114) };
    }
    this.towns.set(i, t);
    return t;
  }

  /** The town whose main street takes in road position s (with `pad` metres more), if any. */
  townAt(s: number, pad = 0): TownPlan | null {
    const R = this.route;
    for (let i = 0; i < R.junctions.length; i++) {
      const j = R.junctions[i];
      if (j.s < s - TOWN_AFTER - pad || j.s > s + TOWN_BEFORE + pad) continue;
      const t = this.town(i);
      if (t && s > t.s0 - pad && s < t.s1 + pad) return t;
    }
    return null;
  }

  /** A fisherman by the river at crossing i, perhaps. */
  private riverFisher(i: number): FisherPlan | null {
    let f = this.crossFish.get(i);
    if (f !== undefined) return f;
    const R = this.route;
    const c = R.crossings[i];
    f = null;
    const rng = new RNG(hash3(R.seed, Math.floor(c.s), 7717));
    // (Only by creeks: by a bigger river the banks are under the long bridge, and he'd only be glimpsed through its rails.)
    if (c.size === 'creek' && (FORCE === 'fisher' || rng.chance(0.55))) f = this.findRiverSpot(c, rng);
    this.crossFish.set(i, f);
    return f;
  }

  private findRiverSpot(c: Crossing, rng: RNG): FisherPlan | null {
    const R = this.route;
    // The river runs across the road: along the road's right (the passenger side) is upstream or down.
    const fx = Math.cos(c.h), fz = Math.sin(c.h);
    const rx = -fz, rz = fx;
    // Out on the passenger side, some way along the river from the bridge (the child looks out to the right).
    // On the near bank, so the child sees him coming up to the bridge (not through its rails).
    const side = -1;
    for (let k = 0; k < 12; k++) {
      const out = rng.range(13, 24);
      // From the middle of the river out toward the bank: the first ground above the water is the edge.
      let edge = NaN;
      for (let a = 0; a < c.water + 30; a += 1) {
        const g = R.ground(c.x + rx * out + fx * a * side, c.z + rz * out + fz * a * side);
        if (g > WATER + 0.05) {
          edge = a;
          break;
        }
      }
      if (Number.isNaN(edge)) continue;
      // In the shallows just off the bank if there are any (he's in waders), else on the bank's lip.
      const at = (a: number) => ({ x: c.x + rx * out + fx * a * side, z: c.z + rz * out + fz * a * side });
      const sh = at(edge - 1.6);
      const gs = R.ground(sh.x, sh.z);
      const wading = gs > WATER - 0.85 && gs < WATER - 0.2 && rng.chance(0.6);
      const p = wading ? sh : at(edge + 0.9);
      const g = R.ground(p.x, p.z);
      if (!wading && (g < WATER + 0.05 || g > WATER + 2.4)) continue;
      const n = R.near(p.x, p.z);
      if (n.dist < 10) continue;
      // Facing across the water toward the river's middle, a little upstream or down.
      const face = Math.atan2(fz * -side, fx * -side) + rng.range(-0.45, 0.45);
      // Downstream: either way along the river, fixed by the crossing.
      const flowSign = hash3(R.seed, Math.floor(c.s), 3) % 2 ? 1 : -1;
      const park = c.s1 + rng.range(30, 60);
      const jn = R.junctionAfter(park - 80);
      return { kind: 'fisher', s: n.s, d: n.d, x: p.x, z: p.z, y: g, face, flow: Math.atan2(rz * flowSign, rx * flowSign), wading, parkS: !jn || jn.s > park + 80 ? park : null, seed: rng.next() * 1e9 };
    }
    return null;
  }

  /** Cabins and lake-shore fishermen decided in road chunk k. */
  private chunk(k: number): ChunkPlan[] {
    let list = this.chunks.get(k);
    if (list) return list;
    list = [];
    this.chunks.set(k, list);
    const R = this.route;
    const s0 = k * CHUNK;
    const mid = s0 + CHUNK / 2;
    if (mid < 200) return list;
    const rng = new RNG(hash3(R.seed, k, 4441));
    const woods = this.amount(mid, WOODS);
    const lake = R.amount(mid, 'lake');
    if (woods > 0.6 && (FORCE === 'cabin' || rng.chance(0.42))) {
      const cab = this.findCabin(s0, rng);
      if (cab) list.push(cab);
    }
    const shore = lake + R.amount(mid, 'coast');
    if (shore > 0.6 && (FORCE === 'fisher' || rng.chance(lake > 0.5 ? 0.4 : 0.3))) {
      const fi = this.findShore(s0, rng);
      if (fi) list.push(fi);
    }
    // Snow stakes along the edge of a mountain road (round the hairpins too).
    if (R.amount(mid, 'mountain') > 0.6) list.push({ kind: 'stakes', s: s0, s1: s0 + CHUNK, seed: hash3(R.seed, k, 4447), ok: (s) => !R.crossingAt(s, 15) && !R.tunnelAt(s, 12) && !R.junctions.some((j) => Math.abs(j.s - s) < 60) && R.amount(s, 'mountain') > 0.5 });
    // A guardrail wherever the land drops away steeply beside the road on the child's side.
    const runs: [number, number][] = [];
    let a = NaN;
    let lastSteep = -1e9;
    for (let s = s0; s <= s0 + CHUNK; s += 4) {
      const ry = R.roadY(s);
      const steep = ry - R.groundAt(s, 9) > 2.4 && ry - R.groundAt(s, 14) > 4 && !R.crossingAt(s, 30) && !R.tunnelAt(s, 20) && !R.junctions.some((j) => Math.abs(j.s - s) < 70) && !this.townAt(s, 40);
      if (steep) {
        if (Number.isNaN(a)) a = s;
        lastSteep = s;
      } else if (!Number.isNaN(a) && s - lastSteep > 12) {
        if (lastSteep - a >= 36) runs.push([a, lastSteep]);
        a = NaN;
      }
    }
    if (!Number.isNaN(a) && lastSteep - a >= 36) runs.push([a, lastSteep]);
    if (runs.length) list.push({ kind: 'rail', s: s0, s1: s0 + CHUNK, runs });
    // A picnic on the grass by a lake, the sea or in a meadow.
    const grassy = lake + R.amount(mid, 'meadow') + R.amount(mid, 'pasture') + R.amount(mid, 'coast') * 0.7;
    if (grassy > 0.6 && (FORCE === 'picnic' || rng.chance(lake > 0.5 ? 0.5 : 0.28))) {
      const pc = this.findPicnic(s0, rng);
      if (pc) list.push(pc);
    }
    return list;
  }

  /** Is road position s clear of crossroads, bridges, hairpins and towns (for a sight to stand by)? */
  private quiet(s: number, pad: number): boolean {
    const R = this.route;
    if (R.crossingAt(s, pad)) return false;
    if (R.junctions.some((j) => Math.abs(j.s - s) < pad + 40)) return false;
    if (R.switchbacks.some((z) => s > z.s0 - pad && s < z.s1 + pad)) return false;
    if (R.tunnelAt(s, pad + 30)) return false;
    if (R.railways.some((r) => r.crossings.some((c) => Math.abs(c.s - s) < pad + 40))) return false;
    return !this.townAt(s, pad);
  }

  private findCabin(s0: number, rng: RNG): CabinPlan | null {
    const R = this.route;
    for (let k = 0; k < 10; k++) {
      const s = s0 + rng.range(60, CHUNK - 60);
      // Up close on the child's side (near enough to see the smoke curl), or across the road a little further off.
      const d = rng.chance(0.75) ? rng.range(24, 34) : -rng.range(26, 36);
      if (!this.quiet(s, 60) || this.amount(s, WOODS) < 0.6) continue;
      // A gentle bend at most.
      if (Math.abs(R.curve(s)) > 1 / 260) continue;
      // Keep off the power line.
      if (R.poles.some((p) => s > p.s0 - 20 && s < p.s1 + 20 && Math.abs(p.d - d) < 10)) continue;
      const p = R.worldOf(s, d);
      const h = R.at(s).h;
      // Level enough for a cabin on a stone footing: the ground under its corners within 2.4 m.
      let lo = Infinity, hi = -Infinity;
      for (const [a, b] of [[-6, -5], [6, -5], [-6, 5], [6, 5], [0, 0]]) {
        const w = R.worldOf(s + a, d + b);
        const g = R.ground(w.x, w.z);
        lo = Math.min(lo, g);
        hi = Math.max(hi, g);
      }
      if (hi - lo > 2.4 || lo < WATER + 1.2) continue;
      // Not sunk below the road in a cutting, nor high on a bank over it.
      const ry = R.roadY(s);
      if (hi > ry + 7 || lo < ry - 9) continue;
      return { kind: 'cabin', s, d, x: p.x, z: p.z, y: hi, h, seed: rng.next() * 1e9 };
    }
    return null;
  }

  private findPicnic(s0: number, rng: RNG): PicnicPlan | null {
    const R = this.route;
    for (let k = 0; k < 8; k++) {
      const s = s0 + rng.range(50, CHUNK - 50);
      const d = rng.range(13, 18);
      if (!this.quiet(s, 50) || Math.abs(R.curve(s)) > 1 / 300) continue;
      if (R.poles.some((p) => s > p.s0 - 20 && s < p.s1 + 20 && Math.abs(p.d - d) < 7)) continue;
      if (R.fences.some((f) => s > f.s0 - 30 && s < f.s1 + 30 && f.d > 0 && f.d < d)) continue;
      let lo = Infinity, hi = -Infinity;
      for (const [a, b] of [[-4, -3], [4, -3], [-4, 3], [4, 3], [-14, -8]]) {
        const w = R.worldOf(s + a, d + b);
        const g = R.ground(w.x, w.z);
        lo = Math.min(lo, g);
        hi = Math.max(hi, g);
      }
      const ry = R.roadY(s);
      if (hi - lo > 1.2 || lo < WATER + 0.6 || hi > ry + 2 || lo < ry - 2.5) continue;
      const w = R.worldOf(s, d);
      return { kind: 'picnic', s, d, x: w.x, z: w.z, seed: rng.next() * 1e9 };
    }
    return null;
  }

  private findShore(s0: number, rng: RNG): FisherPlan | null {
    const R = this.route;
    for (let k = 0; k < 8; k++) {
      const s = s0 + rng.range(40, CHUNK - 40);
      if (!this.quiet(s, 40) || R.amount(s, 'lake') + R.amount(s, 'coast') < 0.6) continue;
      // Walk out from the road on the child's side to the water's edge.
      let last = -1;
      for (let d = 10; d < 90; d += 2) {
        const w = R.worldOf(s, d);
        const g = R.ground(w.x, w.z);
        if (g < WATER) {
          last = d;
          break;
        }
      }
      // Near enough to make out (a lake shore far out from the road would leave him a speck).
      if (last < 14 || last > 36) continue;
      const d = last - rng.range(0.6, 1.6);
      const w = R.worldOf(s, d);
      const g = R.ground(w.x, w.z);
      if (g < WATER + 0.05 || g > WATER + 1.6) continue;
      const h = R.at(s).h;
      // Facing out over the lake, a little along the shore.
      const face = h + Math.PI / 2 + rng.range(-0.6, 0.6);
      return { kind: 'fisher', s, d, x: w.x, z: w.z, y: g, face, flow: h + (rng.chance(0.5) ? 0 : Math.PI), wading: false, parkS: rng.chance(0.6) && this.quiet(s + 50, 10) ? s + rng.range(32, 50) : null, seed: rng.next() * 1e9 };
    }
    return null;
  }

  /** Every sight whose road position is in [a, b). */
  between(a: number, b: number, out: Plan[] = []): Plan[] {
    const R = this.route;
    for (let k = Math.floor(a / CHUNK); k <= Math.floor(b / CHUNK); k++) for (const p of this.chunk(k)) if (p.s >= a && p.s < b) out.push(p);
    R.crossings.forEach((c, i) => {
      if (c.s < a || c.s >= b) return;
      const f = this.riverFisher(i);
      if (f) out.push(f);
    });
    R.junctions.forEach((j, i) => {
      if (j.s < a - TOWN_AFTER || j.s >= b + TOWN_BEFORE) return;
      const t = this.town(i);
      if (t && t.s1 > a && t.s0 < b) out.push(t);
    });
    return out;
  }

  /** Every railway and tunnel that covers some of [a, b). */
  bigBetween(a: number, b: number, out: BigPlan[] = []): BigPlan[] {
    const R = this.route;
    R.railways.forEach((r, i) => {
      if (r.s1 > a && r.s0 < b) out.push(this.railway(i));
    });
    R.tunnels.forEach((t, i) => {
      if (t.s1 > a && t.s0 < b) out.push(this.tunnel(i));
    });
    return out;
  }

  /** The next railway (where it comes alongside) or tunnel at or after road position s (for testing). */
  nextBig(kind: 'railway' | 'tunnel', s: number): BigPlan | null {
    const R = this.route;
    R.ensure(s + 60000);
    if (kind === 'railway') {
      const i = R.railways.findIndex((r) => r.sa >= s);
      return i < 0 ? null : this.railway(i);
    }
    const i = R.tunnels.findIndex((t) => t.s0 >= s);
    return i < 0 ? null : this.tunnel(i);
  }

  private railPlans = new Map<number, RailwayPlan>();
  private tunnelPlans = new Map<number, TunnelPlan>();
  /** The plan of railway i (one object per railway, so the sights module keeps one sight for it). */
  railway(i: number): RailwayPlan {
    let p = this.railPlans.get(i);
    if (!p) this.railPlans.set(i, (p = { kind: 'railway', s: this.route.railways[i].s0, s1: this.route.railways[i].s1, rail: this.route.railways[i], index: i }));
    return p;
  }
  tunnel(i: number): TunnelPlan {
    let p = this.tunnelPlans.get(i);
    if (!p) this.tunnelPlans.set(i, (p = { kind: 'tunnel', s: this.route.tunnels[i].s0, s1: this.route.tunnels[i].s1, t: this.route.tunnels[i], index: i }));
    return p;
  }

  /**
   * Bare ground, where no grass or flower grows: a railway's ballast, the bore of a tunnel and the
   * ground just in front of its portals. (`s, d` road coordinates of world x, z.)
   */
  bare(s: number, d: number, x: number, z: number): boolean {
    const R = this.route;
    if (R.tunnels.length) {
      const t = R.tunnelAt(s, 6);
      if (t && Math.abs(d - BORE.dc) < BORE.slot + 2.5) return true;
    }
    return R.railways.length > 0 && R.railNear(x, z).r < 6;
  }

  /**
   * Should a tree or bush be kept out of here? (Inside a cabin's yard, a town's lots, or where a
   * fisherman stands.) `s, d` are the road coordinates of (x, z), as the scenery already has them.
   */
  clear(s: number, d: number, x: number, z: number): boolean {
    // Not on a railway's bed, nor over a tunnel's bore or round its portals.
    if (this.route.railways.length && this.route.railNear(x, z).r < 6.5) return false;
    if (this.route.tunnels.length) {
      const t = this.route.tunnelAt(s, 40);
      if (t && Math.abs(d - BORE.dc) < BORE.face + 6 + Math.max(0, Math.max(t.s0 - s, s - t.s1))) return false;
    }
    if (Math.abs(d) < TOWN_HALF) {
      const t = this.townAt(s, 10);
      if (t) return false;
    }
    if (Math.abs(d) > 80) return true;
    const k = Math.floor(s / CHUNK);
    for (let q = k - 1; q <= k + 1; q++)
      for (const p of this.chunk(q)) {
        if (p.kind === 'stakes' || p.kind === 'rail') continue;
        if (p.kind === 'picnic') {
          if (Math.hypot(p.x - x, p.z - z) < 7) return false;
          continue;
        }
        if (p.kind === 'fisher') {
          if (!sightLine(p, s, d, x, z)) return false;
          continue;
        }
        if (Math.abs(p.x - x) < CABIN_CLEAR && Math.abs(p.z - z) < CABIN_CLEAR && Math.hypot(p.x - x, p.z - z) < CABIN_CLEAR) return false;
      }
    // River fishermen: by the bridges.
    const c = this.route.crossingAt(s, 120);
    if (c) {
      const f = this.riverFisher(this.route.crossings.indexOf(c));
      if (f && !sightLine(f, s, d, x, z)) return false;
    }
    return true;
  }

  /**
   * Is (s, d) on the way the child looks toward a fisherman (where the grass is trodden down to a
   * path, so he isn't hidden in the verge)?
   */
  trodden(s: number, d: number): boolean {
    if (d < 4) return false;
    const k = Math.floor(s / CHUNK);
    for (let q = k - 1; q <= k + 1; q++)
      for (const p of this.chunk(q)) {
        if (p.kind === 'fisher' && !sightLine(p, s, d, NaN, NaN)) return true;
        // (A picnic spot is short grass, and so is the way to it from their car.)
        if (p.kind === 'picnic' && s > p.s - 18 && s < p.s + 7 && d < p.d + 7) return true;
      }
    const c = this.route.crossingAt(s, 120);
    if (c) {
      const f = this.riverFisher(this.route.crossings.indexOf(c));
      if (f && !sightLine(f, s, d, NaN, NaN)) return true;
    }
    return false;
  }

  /** The next sight of a kind at or after road position s (for testing). */
  next(kind: SightKind, s: number, upTo = s + 60000): Plan | null {
    const R = this.route;
    R.ensure(upTo + 1000);
    for (let a = s; a < upTo; a += 4000) {
      const list = this.between(a, a + 4000).filter((p) => p.kind === kind && (p.kind === 'town' ? p.j.s : p.s) >= s);
      if (list.length) return list.sort((p, q) => (p.kind === 'town' ? p.j.s : p.s) - (q.kind === 'town' ? q.j.s : q.s))[0];
    }
    return null;
  }
}

const shared = new WeakMap<Route, SightPlans>();
/** The one plan book for a route (the scenery and the sights ask the same one). */
export function plansFor(route: Route): SightPlans {
  let p = shared.get(route);
  if (!p) shared.set(route, (p = new SightPlans(route)));
  return p;
}

/**
 * Is (x, z) (road coordinates s, d) clear of a fisherman and of the child's view of him? Nothing
 * grows where he stands, nor in the wedge between him and the road that the child looks along
 * (out of the right-hand window, a little ahead).
 */
function sightLine(f: FisherPlan, s: number, d: number, x: number, z: number): boolean {
  if (Math.hypot(f.x - x, f.z - z) < 3.5) return false;
  if (Math.sign(d) !== Math.sign(f.d) || Math.abs(d) < 6 || Math.abs(d) > Math.abs(f.d) + 2) return true;
  const back = (Math.abs(f.d) - Math.abs(d)) * 0.8;
  return s < f.s - back - 7 || s > f.s + 4;
}
