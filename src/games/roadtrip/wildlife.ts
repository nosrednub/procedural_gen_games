// Wildlife: birds on the wires and in the sky, animals along the road. Calm and
// small: the animals and birds in 3D (beast-*.ts, bird-mesh.ts), the butterflies
// painted (wildlife-paint.ts), all drawn in one go (wildlife-gl.ts).
//
// Everything has a flow. As the road ahead comes within reach, each stretch of
// it is rolled for what lives there (seeded by the stretch, so the same road
// holds the same chances), by the landscape, the season, the hour and the
// weather: a flock on the wire, deer in the wood's edge, a fox at dawn, geese
// going over in spring and autumn, a murmuration on a winter afternoon,
// fireflies on a summer night. Each group then lives out its own small story
// (wildlife-wire.ts, wildlife-sky.ts, wildlife-ground.ts) and is dropped once
// everyone in it has gone: flown off, run into the trees, or left behind.
//
// The first time each creature is seen on screen it goes in the journal. The
// game can ask what is near a point with `wildlifeNear` (read-only).
import type { DecorCtx, Decor, Warm } from './decor';
import type { CarView } from './land';
import type { Biome } from './route';
import { WATER } from './route';
import { RNG, clamp } from '../../engine/rng';
import { WildGL } from './wildlife-gl';
import { BUTTERFLIES } from './wildlife-paint';
import { Group, Wild, Creature, dayParts, seasonW, fair, cellRng, biomes, onScreen, TAU } from './wildlife-lib';
import { wireFlocks } from './wildlife-wire';
import { fenceSitter, SitterKind } from './wildlife-perch';
import { Crossing, Murmuration, Darters, Hawk, Gulls } from './wildlife-sky';
import { GroundFlock, FlockKind, FlockSpot } from './wildlife-flock';
import { Critters, Flutter, deerBrain, rabbitBrain, foxBrain, roadrunnerBrain, marmotBrain, crowBrain, duckBrain, heronBrain } from './wildlife-ground';
import { progress } from './progress';
import { env } from './env';
import { LOOK } from './car';
import { beastLight, animalPerf, beastGeometry } from './beast-mesh';
import { Birds, BIRD_LOOKS, rest, neckFold, wingChords } from './bird-mesh';
import { ripples } from './wildlife-ripple';
import { Beast } from './beast-pose';
import { SPECS, R as REG } from './beast-geo';
import * as THREE from 'three';

/** Road ahead rolled for life: ground cells, and the sky's. */
const CELL = 50;
const AHEAD = 280;
const SKY_CELL = 100;
const SKY_AHEAD = 320;

const OPEN: Biome[] = ['farm', 'pasture', 'meadow', 'prairie', 'vineyard'];
const WOODS: Biome[] = ['forest', 'pine', 'birch'];
const WET: Biome[] = ['lake', 'wetland'];

const TITLES: Record<string, string> = {
  sparrow: 'Sparrows',
  swallow: 'Swallows',
  starling: 'Starlings',
  dove: 'Doves',
  crow: 'Crows',
  goose: 'Geese',
  gull: 'Gulls',
  hawk: 'A hawk',
  owl: 'An owl',
  bat: 'Bats',
  deer: 'Deer',
  fox: 'A fox',
  rabbit: 'Rabbits',
  marmot: 'Marmots',
  roadrunner: 'A roadrunner',
  duck: 'Ducks',
  heron: 'A heron',
  egret: 'Egrets',
  butterfly: 'Butterflies',
  firefly: 'Fireflies',
};

let live: Group[] = [];

/** Read-only: the wild creatures within r metres of world (x, z): kind, where, what it's doing. */
export function wildlifeNear(x: number, z: number, r: number): { kind: string; x: number; y: number; z: number; state: string }[] {
  const out: { kind: string; x: number; y: number; z: number; state: string }[] = [];
  for (const g of live)
    g.each((c) => {
      const dx = c.x - x;
      const dz = c.z - z;
      if (dx * dx + dz * dz < r * r) out.push({ kind: c.kind, x: c.x, y: c.y, z: c.z, state: c.state });
    });
  return out;
}

export default function wildlife(c: DecorCtx): Decor {
  const q = new URLSearchParams(location.search);
  const seed = (parseInt(q.get('seed') ?? '1', 10) || 1) ^ 0x3b1d;
  const gl = new WildGL(c.world);
  const R = c.route;
  const w: Wild = { c, seed, t: 0, dt: 0, car: { x: 0, z: 0, s: 0, h: 0, speed: 0, night: 0 }, origin: c.world.position, tip: null };
  let groundNext = -1;
  let skyNext = -1;
  let lastS = NaN;
  let frame = 0;
  const seen = new Set<string>();
  const dbg = { off: false };
  const scr: [number, number] = [0, 0];

  const count = (ctor: abstract new (...a: never[]) => Group) => live.filter((g) => g instanceof ctor).length;
  const at = (s: number, d: number) => R.worldOf(s, d, { x: 0, z: 0 });
  const amt = (s: number, b: Biome) => R.amount(s, b);

  // ---- What lives on a stretch of road ----

  function wireKind(rng: RNG, s: number): string | null {
    const dp = dayParts();
    if (dp.night > 0.5 || env.storm > 0.5) return null;
    const sp = seasonW(0);
    const su = seasonW(1);
    const au = seasonW(2);
    const wi = seasonW(3);
    const desert = biomes(w, s, ['desert', 'canyon']);
    const opts: [string, number][] = [
      ['sparrow', 0.35],
      ['dove', 0.2 + desert * 0.8],
      ['swallow', (su * 0.9 + sp * 0.4) * (1 - desert)],
      ['starling', (au * 0.8 + wi * 0.5) * (1 - desert)],
      ['crow', wi * 0.4 + au * 0.1],
    ];
    let x = rng.next() * opts.reduce((a, o) => a + o[1], 0);
    for (const [k, p] of opts) if ((x -= p) <= 0) return k;
    return 'sparrow';
  }

  function ground(k: number, force?: string): void {
    const s0 = k * CELL;
    const dp = dayParts();
    const su = seasonW(1);
    const sp = seasonW(0);
    const au = seasonW(2);
    const wi = seasonW(3);
    const roll = (salt: number) => cellRng(seed, k, salt);
    const want = (kind: string, p: number, rng: RNG) => (force ? force === kind : rng.chance(p));

    // Birds on the wire.
    {
      const rng = roll(1);
      if (!force || force === 'wire') wireFlocks(w, gl, s0, s0 + CELL, rng, live, () => (force ? 'sparrow' : wireKind(rng, s0)), force ? 1 : 0.42);
    }
    // Deer at the wood's edge (dawn and dusk most), or out in the fields.
    {
      const rng = roll(2);
      const woods = biomes(w, s0, WOODS) + amt(s0, 'mountain') * 0.5;
      const fields = biomes(w, s0, ['farm', 'meadow', 'pasture']);
      const p = (woods * 0.16 + fields * 0.04 * (dp.dawn + dp.dusk)) * (0.5 + dp.dawn + dp.dusk);
      if (want('deer', p, rng)) {
        const g = new Critters(w, 'deer', deerBrain);
        const edge = woods > 0.3;
        const s = s0 + rng.range(0, CELL);
        const d = edge ? rng.range(11, 19) : rng.range(25, 70);
        const n = rng.chance(0.4) ? 1 : rng.int(2, 4);
        for (let i = 0; i < n; i++) {
          const kind = i === 0 && rng.chance(0.2 + au * 0.3) ? 'stag' : 'doe';
          const ds = s + rng.range(-5, 5);
          const dd = d + rng.range(-3, 3);
          const from = at(ds + rng.range(-4, 4), dd + (edge ? rng.range(8, 12) : rng.range(15, 25)));
          const to = at(ds, dd);
          const m = g.add(gl, kind, from.x, from.z, rng, rng.range(0.92, 1.05));
          m.st = 'hidden';
          m.tx = to.x;
          m.tz = to.z;
          m.timer = rng.range(200, 260);
        }
        live.push(g);
      }
    }
    // Rabbits on the verge.
    {
      const rng = roll(3);
      const p = (biomes(w, s0, ['meadow', 'pasture', 'farm', 'prairie']) + amt(s0, 'desert') * 0.5) * 0.09 * (1 - wi * 0.6) * (1 - dp.night * 0.7);
      if (want('rabbit', p, rng)) {
        const g = new Critters(w, 'rabbit', rabbitBrain);
        const s = s0 + rng.range(0, CELL);
        const n = rng.int(1, 3);
        for (let i = 0; i < n; i++) {
          const p = at(s + rng.range(-6, 6), rng.chance(0.5) ? rng.range(4, 6.5) : rng.range(6, 20));
          g.add(gl, 'rabbit', p.x, p.z, rng, rng.range(0.9, 1.1));
        }
        live.push(g);
      }
    }
    // A fox crossing a field, mostly at dawn.
    {
      const rng = roll(4);
      const p = (biomes(w, s0, ['farm', 'meadow', 'pasture', 'prairie', 'birch']) + amt(s0, 'forest') * 0.5) * 0.07 * (dp.dawn * 1.2 + dp.dusk * 0.6 + dp.day * 0.1 + dp.night * 0.2);
      if (want('fox', p, rng)) {
        const g = new Critters(w, 'fox', foxBrain);
        const s = s0 + rng.range(0, CELL);
        const d = rng.range(22, 50);
        const dir = rng.chance(0.5) ? 1 : -1;
        const a = at(s, d);
        const b = at(s + dir * rng.range(60, 90), d + rng.range(-12, 12));
        const m = g.add(gl, 'fox', a.x, a.z, rng);
        m.st = 'walk';
        m.v = 2.6;
        m.tx = b.x;
        m.tz = b.z;
        m.timer = 1;
        live.push(g);
      }
    }
    // A roadrunner in the desert.
    {
      const rng = roll(5);
      const p = (amt(s0, 'desert') + amt(s0, 'canyon') * 0.6) * 0.035 * (1 - dp.night);
      if (want('roadrunner', p, rng)) {
        const g = new Critters(w, 'roadrunner', roadrunnerBrain);
        // On the gravel shoulder, where it runs along with the traffic.
        const p = at(s0 + rng.range(0, CELL), rng.range(3.6, 5));
        g.add(gl, 'roadrunner', p.x, p.z, rng);
        live.push(g);
      }
    }
    // Marmots on the mountain rocks (asleep all winter).
    {
      const rng = roll(6);
      const p = amt(s0, 'mountain') * 0.13 * (1 - wi) * (1 - dp.night);
      if (want('marmot', p, rng)) {
        const g = new Critters(w, 'marmot', marmotBrain);
        const n = rng.int(1, 3);
        const s = s0 + rng.range(0, CELL);
        for (let i = 0; i < n; i++) {
          const p = at(s + rng.range(-10, 10), rng.range(10, 32));
          g.add(gl, 'marmot', p.x, p.z, rng);
        }
        live.push(g);
      }
    }
    // Crows walking the winter stubble.
    {
      const rng = roll(7);
      const p = biomes(w, s0, ['farm', 'pasture', 'prairie', 'meadow']) * 0.07 * (wi + au * 0.6) * (1 - dp.night);
      if (want('crow', p, rng)) {
        const g = new Critters(w, 'crow', crowBrain);
        const n = rng.int(4, 10);
        const s = s0 + rng.range(0, CELL);
        const d = rng.range(16, 55);
        for (let i = 0; i < n; i++) {
          const p = at(s + rng.range(-7, 7), d + rng.range(-5, 5));
          g.add(gl, 'crow', p.x, p.z, rng, rng.range(0.9, 1.1));
        }
        live.push(g);
      }
    }
    // Ducks on open water; herons in the shallows; egrets in the paddies.
    {
      const rng = roll(8);
      const wet = biomes(w, s0, WET);
      const iced = wi > 0.7 && env.snowCover > 0.4;
      if (want('duck', wet * 0.16 * (iced ? 0 : 1) * (1 - dp.night * 0.8), rng)) {
        const spot = findWater(rng, s0, -0.5, -99);
        if (spot) {
          const g = new Critters(w, 'duck', duckBrain);
          const n = rng.int(2, 8);
          const hd = rng.next() * TAU;
          const flyIn = rng.chance(0.25);
          for (let i = 0; i < (flyIn ? 2 : n); i++) {
            const x = spot.x - Math.cos(hd) * i * rng.range(0.8, 1.6) + rng.range(-0.4, 0.4);
            const z = spot.z - Math.sin(hd) * i * rng.range(0.8, 1.6) + rng.range(-0.4, 0.4);
            const m = g.add(gl, rng.chance(0.55) ? 'mallard' : 'hen', x, z, rng);
            m.h = hd;
            m.tx = x + Math.cos(hd) * 3;
            m.tz = z + Math.sin(hd) * 3;
            m.y = WATER;
            if (flyIn) {
              // From far over the water, down to here.
              m.st = 'fly';
              m.v = 9;
              m.x = x + Math.cos(hd) * 90 + i * 1.5;
              m.z = z + Math.sin(hd) * 90;
              m.tx = x;
              m.tz = z;
            }
          }
          live.push(g);
        }
      }
      const rng2 = roll(9);
      if (want('heron', wet * 0.09 * (1 - wi * 0.8) * (1 - dp.night), rng2)) {
        const spot = findWater(rng2, s0, 0.4, -1.4);
        if (spot) {
          const g = new Critters(w, 'heron', heronBrain);
          g.add(gl, rng2.chance(0.2) ? 'egret' : 'heron', spot.x, spot.z, rng2, 1, WATER - 0.3);
          live.push(g);
        }
      }
      const rng3 = roll(10);
      const p = (amt(s0, 'paddy') * 0.18 + amt(s0, 'wetland') * 0.05) * (1 - wi) * (1 - dp.night);
      if (want('egret', p, rng3)) {
        const g = new Critters(w, 'egret', heronBrain);
        const n = rng3.int(2, 6);
        const s = s0 + rng3.range(0, CELL);
        for (let i = 0; i < n; i++)
          for (let k = 0; k < 4; k++) {
            const ss = s + rng3.range(-12, 12);
            const p = at(ss, rng3.range(12, 55));
            if (!inSight(ss, p.x, Math.max(R.ground(p.x, p.z), WATER) + 0.4, p.z)) continue;
            g.add(gl, 'egret', p.x, p.z, rng3, rng3.range(0.9, 1.1), WATER - 0.3);
            break;
          }
        if (g.mobs.length) live.push(g);
      }
    }
    // Butterflies over summer flowers, by the verge.
    {
      const rng = roll(11);
      const flowers = amt(s0, 'meadow') + biomes(w, s0, ['farm', 'pasture', 'prairie', 'vineyard']) * 0.6 + amt(s0, 'birch') * 0.3;
      const p = flowers * 0.2 * Math.max(su, sp * 0.6) * dp.day * (fair() ? 1 : 0) * (env.wind < 0.7 ? 1 : 0);
      if (want('butterfly', p, rng)) {
        const n = rng.int(2, 6);
        const s = s0 + rng.range(0, CELL);
        const pts = [];
        for (let i = 0; i < n; i++) {
          const p = at(s + rng.range(-8, 8), rng.range(6, 22));
          pts.push({ x: p.x, z: p.z, y: R.ground(p.x, p.z) + rng.range(0.35, 1.1) });
        }
        const kinds = rng.chance(0.5) ? [rng.pick(BUTTERFLIES)] : BUTTERFLIES;
        live.push(new Flutter(gl, 'butterfly', rng, pts, kinds, s));
      }
    }
    // Fireflies in the summer dusk.
    {
      const rng = roll(12);
      const land = biomes(w, s0, ['meadow', 'pasture', 'farm', 'wetland', 'paddy']) + biomes(w, s0, ['lake', 'forest', 'birch']) * 0.6;
      const p = land * 0.35 * Math.max(su, sp * 0.3) * (dp.dusk + dp.night * 0.8) * (fair() ? 1 : 0);
      if (want('firefly', p, rng)) {
        const n = rng.int(25, 60);
        const s = s0 + rng.range(0, CELL);
        const pts = [];
        for (let i = 0; i < n; i++) {
          const p = at(s + rng.range(-20, 20), rng.range(6, 45));
          pts.push({ x: p.x, z: p.z, y: R.ground(p.x, p.z) + rng.range(0.3, 2.2) });
        }
        live.push(new Flutter(gl, 'firefly', rng, pts, [], s + 20));
      }
    }
    // Small birds feeding on the ground where the grass is short enough to see them: sparrows
    // all year, starlings out on the autumn and winter fields.
    {
      const rng = roll(14);
      const open = biomes(w, s0, [...OPEN, 'desert', 'canyon', 'mountain']) + amt(s0, 'lake') * 0.4 + amt(s0, 'coast') * 0.3;
      const p = open * 0.11 * dp.day * (1 - dp.night) * (env.storm > 0.3 || env.rain > 0.5 ? 0.2 : 1);
      if (want('ground-birds', p, rng) || force === 'sparrow' || force === 'starling') {
        const fields = biomes(w, s0, ['farm', 'pasture', 'prairie']);
        const kind: FlockKind = force === 'sparrow' || force === 'starling' ? force : rng.chance(fields * (au + wi) * 0.7) ? 'starling' : 'sparrow';
        const spot = flockSpot(rng, s0);
        if (spot) live.push(new GroundFlock(w, kind, spot, kind === 'starling' ? rng.int(6, 14) : rng.int(3, 9), rng.fork()));
      }
    }
    // Something sitting on the fence on the child's side: a hawk on a post by day, a crow on the
    // rail (more in autumn and winter), a fox sat at a post's foot at dawn and dusk.
    {
      const rng = roll(13);
      const open = biomes(w, s0, OPEN) + amt(s0, 'mountain') * 0.4 + amt(s0, 'coast') * 0.5 + amt(s0, 'desert') * 0.3;
      const p = open * 0.07 * (1 - dp.night * 0.85) * (env.storm > 0.4 ? 0.2 : 1);
      const fk = force?.startsWith('post-') ? (force.slice(5) as SitterKind) : null;
      if (want('sitter', p, rng) || fk) {
        const opts: [SitterKind, number][] = [
          ['hawk', 0.5 * (dp.day + dp.dawn * 0.5) * (1 - wi * 0.3)],
          ['crow', 0.3 + au * 0.3 + wi * 0.5],
          ['fox', 0.15 + (dp.dawn + dp.dusk) * 0.9],
        ];
        let x = rng.next() * opts.reduce((a, o) => a + o[1], 0);
        let kind: SitterKind = 'crow';
        for (const [k, q] of opts) if ((x -= q) <= 0) {
          kind = k;
          break;
        }
        if (fk) kind = fk;
        fenceSitter(w, gl, s0, s0 + CELL, rng, kind, live);
      }
    }
  }

  /**
   * Where small birds can feed and be seen (not lost in the long grass of the verge): the gravel
   * shoulder, or a bare or stubble field over the fence (some of them up on its rail), or the
   * short desert and prairie grass. Null if there's nowhere here.
   */
  function flockSpot(rng: RNG, s0: number): FlockSpot | null {
    for (let k = 0; k < 8; k++) {
      const s = s0 + rng.range(2, CELL - 2);
      const fence = R.fences.find((f) => f.d > 0 && f.d < 16 && s > f.s0 + 3 && s < f.s1 - 3);
      const farm = amt(s, 'farm') > 0.5;
      const short = biomes(w, s, ['desert', 'canyon', 'prairie']) > 0.5;
      const pick = rng.next();
      let d: number;
      let r = rng.range(1.2, 2.2);
      if (farm && pick < 0.55) {
        // Out on a field that's bare, ploughed or cut short, just over the fence.
        d = (fence ? fence.d : 9) + rng.range(1.5, 10);
        const q = at(s, d);
        const crop = c.land.field(q.x, q.z).kind % 7;
        if (crop === 0 || crop === 4) continue;
        r = rng.range(1.8, 3.5);
      } else if (short && pick < 0.6) d = rng.range(5, 16);
      // Along a fence, some up on its rail (seen over the grass), the rest just beyond it.
      else if (fence && pick < 0.4) d = fence.d + rng.range(0.8, 3);
      // The gravel shoulder (the cars pass by: they'll be up and away as the car comes).
      else d = rng.range(3.0, 3.9);
      const q = at(s, d);
      const g = R.ground(q.x, q.z);
      if (g < WATER + 0.3 || Math.abs(g - R.roadY(s)) > 2.5) continue;
      return { x: q.x, z: q.z, s, d, r, rail: fence && d > fence.d ? fence : undefined };
    }
    return null;
  }

  /** Somewhere on the passenger side whose bottom is between lo and hi below the water's surface. */
  function findWater(rng: RNG, s0: number, hi: number, lo: number): { x: number; z: number } | null {
    for (let k = 0; k < 16; k++) {
      // Near the shore where there's a lake (where it can be seen), anywhere in a marsh.
      const s = s0 + rng.range(0, CELL);
      const shore = R.shoreAt(s);
      const p = at(s, shore < 200 ? shore + rng.range(-4, 40) : rng.range(14, 110));
      const g = R.ground(p.x, p.z) - WATER;
      if (g < hi && g > lo && inSight(s, p.x, Math.max(WATER, g + WATER) + 0.25, p.z)) return p;
    }
    return null;
  }

  /** Can the child see (x, y, z) from the road a little before s? (A lake below a high bank can't be.) */
  function inSight(s: number, x: number, y: number, z: number): boolean {
    // From two places along the road before it (the car sees it go by from both).
    for (const back of [70, 25]) {
      const e = at(s - back, 0.8);
      const ey = R.roadY(s - back) + 1.2;
      for (let k = 1; k < 12; k++) {
        const u = k / 12;
        if (R.ground(e.x + (x - e.x) * u, e.z + (z - e.z) * u) > ey + (y - ey) * u - 0.05) return false;
      }
    }
    return true;
  }

  function sky(k: number, force?: string): void {
    const s0 = k * SKY_CELL;
    const dp = dayParts();
    const sp = seasonW(0);
    const su = seasonW(1);
    const au = seasonW(2);
    const wi = seasonW(3);
    const roll = (salt: number) => cellRng(seed, k, 100 + salt);
    const want = (kind: string, p: number, rng: RNG) => (force ? force === kind : rng.chance(p));
    const daylit = dp.day + dp.dawn * 0.7 + dp.dusk * 0.7;
    const h = R.at(s0).h;
    // Across the view (the child looks out at LOOK to the right of the road).
    const across = (rng: RNG, dir: number) => h + LOOK + (Math.PI / 2) * dir + rng.range(-0.5, 0.5);
    // A path long enough that the flock passes `qs` about when the car is there to see it.
    const meet = (qs: number, v: number) => 2 * v * clamp((qs - 70 - w.car.s) / Math.max(w.car.speed, 6), 5, 40);

    {
      const rng = roll(1);
      if (want('goose', (sp + au) * 0.05 * daylit * (env.storm < 0.5 ? 1 : 0), rng)) {
        const qs = s0 + rng.range(150, 300);
        const qp = at(qs, rng.range(50, 150));
        const n = rng.int(7, 17);
        const v = rng.range(14, 17);
        live.push(new Crossing(w, gl, 'goose', rng, n, v, 0.75, 0, rng.range(55, 95), true, across(rng, sp > au ? -1 : 1), qp.x, qp.z, meet(qs, v)));
      }
    }
    {
      const rng = roll(2);
      if (want('crow', (wi * 0.05 + au * 0.03) * dp.day * biomes(w, s0, [...OPEN, ...WOODS]), rng)) {
        const qs = s0 + rng.range(100, 200);
        const qp = at(qs, rng.range(30, 100));
        const v = rng.range(8, 10);
        live.push(new Crossing(w, gl, 'crow', rng, rng.int(2, 6), v, 0.7, 0.2, rng.range(15, 30), false, across(rng, rng.chance(0.5) ? 1 : -1), qp.x, qp.z, meet(qs, v)));
      }
    }
    {
      const rng = roll(3);
      if (want('owl', (env.day > 0.42 && env.day < 0.88 ? 1 : 0) * 0.08 * biomes(w, s0, [...WOODS, 'farm', 'meadow', 'pasture']), rng)) {
        const qs = s0 + rng.range(60, 110);
        const qp = at(qs, rng.range(15, 40));
        const v = rng.range(7, 9);
        live.push(new Crossing(w, gl, 'owl', rng, 1, v, 0.55, 0.45, rng.range(7, 12), false, across(rng, rng.chance(0.5) ? 1 : -1), qp.x, qp.z, meet(qs, v)));
      }
    }
    {
      const rng = roll(4);
      const evening = Math.max(0, 1 - Math.abs(env.day - 0.31) / 0.08);
      const p = (au + wi * 0.8) * 0.08 * evening * biomes(w, s0, [...OPEN, ...WET, 'paddy']) * (fair() ? 1 : 0);
      if (count(Murmuration) === 0 && want('starling', p, rng)) {
        const qp = at(s0 + rng.range(300, 450), rng.range(120, 250));
        live.push(new Murmuration(w, gl, rng, rng.int(90, 160), qp.x, qp.z));
      }
    }
    {
      const rng = roll(5);
      const p = su * 0.12 * dp.day * (fair() ? 1 : 0) * biomes(w, s0, [...OPEN, ...WET, 'paddy']);
      if (want('swallow', p, rng)) {
        const s = s0 + rng.range(180, 280);
        const qp = at(s, rng.range(15, 45));
        live.push(new Darters(w, gl, 'swallow', rng, rng.int(3, 7), qp.x, qp.z, s));
      }
    }
    {
      const rng = roll(6);
      const p = (1 - wi) * (dp.dusk + dp.night * 0.25) * 0.14 * (biomes(w, s0, [...WOODS, ...WET]) + biomes(w, s0, ['farm', 'meadow']) * 0.5) * (env.rain < 0.3 ? 1 : 0);
      if (want('bat', p, rng)) {
        const s = s0 + rng.range(120, 220);
        const qp = at(s, rng.range(6, 20));
        live.push(new Darters(w, gl, 'bat', rng, rng.int(3, 6), qp.x, qp.z, s));
      }
    }
    {
      const rng = roll(7);
      const p = dp.day * 0.05 * biomes(w, s0, ['prairie', 'farm', 'desert', 'canyon', 'pasture', 'meadow', 'mountain']) * (env.rain < 0.3 ? 1 : 0);
      if (count(Hawk) === 0 && want('hawk', p, rng)) {
        const qp = at(s0 + rng.range(220, 380), rng.range(60, 160));
        live.push(new Hawk(w, gl, rng, qp.x, qp.z));
      }
    }
    {
      const rng = roll(8);
      const p = (amt(s0, 'coast') * 0.3 + amt(s0, 'lake') * 0.06) * (dp.day + dp.dusk + dp.dawn);
      if (count(Gulls) < 2 && want('gull', p, rng)) {
        const s = s0 + rng.range(150, 260);
        const qp = at(s, rng.range(20, 90));
        live.push(new Gulls(w, gl, rng, rng.int(3, 7), qp.x, qp.z, s));
      }
    }
  }

  // ---- Testing: __wild.spawn('deer'), __wild.list(), __wild.off ----
  Object.assign(window, {
    __wild: {
      dbg,
      get off() {
        return dbg.off;
      },
      set off(v: boolean) {
        dbg.off = v;
      },
      /** Spawn a kind on the road just ahead (ground kinds and 'wire'), or in the sky. */
      spawn(kind: string, ahead = 60) {
        const k = Math.floor((w.car.s + ahead) / CELL);
        if (['goose', 'owl', 'starling', 'swallow', 'bat', 'hawk', 'gull'].includes(kind) || kind === 'crows') {
          sky(Math.floor((w.car.s + ahead - 150) / SKY_CELL), kind === 'crows' ? 'crow' : kind);
        } else {
          // (A stretch of wire may have no span's middle in it: try the next few.)
          const n0 = live.length;
          for (let j = 0; j < 4 && live.length === n0; j++) ground(k + j, kind);
        }
        return live.length;
      },
      list: () => {
        const n: Record<string, number> = {};
        for (const g of live) g.each((c) => (n[`${c.kind}:${c.state}`] = (n[`${c.kind}:${c.state}`] ?? 0) + 1));
        return n;
      },
      near: wildlifeNear,
      /**
       * Testing the 3D animals: one `kind` (doe, stag, fox, rabbit, marmot; crow, mallard, hen, heron, egret, roadrunner) at road position car.s + ahead,
       * d metres to the right, in a state (idle, walk, flee, alert...), walking to (ahead2, d2) if given.
       */
      place(kind: string, ahead: number, d: number, st = 'idle', to?: [number, number], v = 1.3, seed?: number) {
        const rng = new RNG(seed ?? Math.floor(Math.random() * 1e6));
        if (kind === 'sparrow' || kind === 'starling') {
          // A small flock (one bird unless `st` is a number) feeding just there.
          const p = at(w.car.s + ahead, d);
          const f = new GroundFlock(w, kind, { x: p.x, z: p.z, s: w.car.s + ahead, d, r: 1 }, Math.max(1, parseInt(st, 10) || 1), rng);
          live.push(f);
          return f;
        }
        const brain = { doe: deerBrain, stag: deerBrain, fox: foxBrain, rabbit: rabbitBrain, marmot: marmotBrain, crow: crowBrain, mallard: duckBrain, hen: duckBrain, heron: heronBrain, egret: heronBrain, roadrunner: roadrunnerBrain } as Record<string, typeof deerBrain>;
        const g = new Critters(w, kind, brain[kind] ?? deerBrain);
        const p = at(w.car.s + ahead, d);
        const wet = ['mallard', 'hen', 'heron', 'egret'].includes(kind);
        const m = g.add(gl, kind, p.x, p.z, rng, 1, wet ? WATER - 0.3 : -Infinity);
        if (kind === 'mallard' || kind === 'hen') m.y = WATER;
        (m as { st: string }).st = st;
        if (to) {
          const q = at(w.car.s + to[0], to[1]);
          m.tx = q.x;
          m.tz = q.z;
          m.h = Math.atan2(q.z - p.z, q.x - p.x);
        }
        m.v = v;
        m.timer = st === 'hidden' ? 9999 : 99;
        live.push(g);
        return g;
      },
      /**
       * The animals' cost: main-thread ms per frame on the farm animals and the wild ones since the
       * last `perf(true)` (which starts again); `hide` draws no animal or bird at all (to time the drawing).
       */
      perf(reset = false, hide?: boolean) {
        const f = Math.max(1, animalPerf.frames);
        const out = { herds: animalPerf.herds / f, wild: animalPerf.wild / f, frames: animalPerf.frames };
        if (reset) Object.assign(animalPerf, { herds: 0, wild: 0, frames: 0 });
        if (hide !== undefined) animalPerf.off = hide;
        return out;
      },
      clear: () => {
        live = [];
        ripples().clear();
      },
      /**
       * Testing the 3D animals' poses: one of a species (cow, horse, sheep, goat, deer, marmot...) lying
       * (`lie` 1) or sitting up (`sit`), on ground sloping `slope` (rise per metre forward) and `side`
       * (to its right), settled for `secs`: how far its tail is above the ground at its lowest (metres).
       */
      pose(species: string, o: { lie?: number; sit?: number; slope?: number; side?: number; secs?: number; seed?: number } = {}) {
        const b = new Beast(SPECS[species], o.seed ?? 0.3);
        b.place(0, 0, 0, 0);
        b.lie = o.lie ?? 0;
        b.sit = o.sit ?? 0;
        const gr = (x: number, z: number) => x * (o.slope ?? 0) + z * (o.side ?? 0);
        const out = new Float32Array(20 * 12);
        for (let k = 0; k < (o.secs ?? 4) * 30; k++) b.update(1 / 30, gr, 0.1);
        b.solve(out, 0);
        // The hip joint's height off the ground (metres): the hips' bone carries the hind legs' top.
        const h = b.rest.legs[2][0];
        const hipY = out[4] * h.x + out[5] * h.y + out[6] * h.z + out[7];
        // And the shoulder's (the chest's bone carries the forelegs' top).
        const f = b.rest.legs[0][0];
        const shoulderY = out[16] * f.x + out[17] * f.y + out[18] * f.z + out[19];
        return { tailClear: b.tailClear, lying: b.lying, hipY, shoulderY };
      },
      /** A bird shape's folded neck (bird-mesh.ts neckFold), and its wing's chord at the root and the tip. */
      neckFold,
      wingChords,
      /** Testing: how long and how broad a species' left ear is (metres, from its mesh). */
      ear(species: string) {
        const g = beastGeometry(species);
        const P = g.attributes.position.array as ArrayLike<number>;
        const B = g.attributes.aBone.array as ArrayLike<number>;
        const Wt = g.attributes.aW.array as ArrayLike<number>;
        const pts: number[][] = [];
        for (let i = 0; i < Wt.length; i++) if (Math.round(B[i * 2 + 1]) === 4 && Wt[i] > 0.99) pts.push([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]);
        // The ear's long axis: its two farthest points; its breadth: the farthest any point is off that line, twice.
        let a = pts[0];
        let b = pts[0];
        let best = 0;
        for (const p of pts)
          for (const q of pts) {
            const d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
            if (d > best) [best, a, b] = [d, p, q];
          }
        const ax = [(b[0] - a[0]) / best, (b[1] - a[1]) / best, (b[2] - a[2]) / best];
        let off = 0;
        for (const p of pts) {
          const v = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
          const t = v[0] * ax[0] + v[1] * ax[1] + v[2] * ax[2];
          off = Math.max(off, Math.hypot(v[0] - ax[0] * t, v[1] - ax[1] * t, v[2] - ax[2] * t));
        }
        return { length: best, width: off * 2, head: SPECS[species].head.len };
      },
      /**
       * Testing a species' face: how wide its nose, muzzle and one eye are (metres across, from its
       * mesh), and its skull's height.
       */
      face(species: string) {
        const g = beastGeometry(species);
        const P = g.attributes.position.array as ArrayLike<number>;
        const RG = g.attributes.aReg.array as ArrayLike<number>;
        const span = (reg: number, oneSide = false) => {
          let lo = Infinity;
          let hi = -Infinity;
          for (let i = 0; i < RG.length / 2; i++) {
            if (Math.round(RG[i * 2]) !== reg || (oneSide && P[i * 3 + 2] < 0)) continue;
            lo = Math.min(lo, P[i * 3 + 1]);
            hi = Math.max(hi, P[i * 3 + 1]);
          }
          return hi - lo;
        };
        return { nose: span(REG.NOSE), muzzle: span(REG.MUZZLE), eye: span(REG.EYE, true), head: SPECS[species].head.h * 2 };
      },
      /** How many rings are on the water now; and how many birds in each bird mesh this frame. */
      ripples: () => ripples().count,
      birdCounts: () => gl.birds.counts(),
      live: () => live,
      atlas: () => gl.canvas.toDataURL(),
      cells: () => gl.cells,
      groups: () => live.length,
      /** Where each one is on screen (reference pixels) and how far. */
      where: (kind?: string) => {
        const out: { kind: string; state: string; at: number[]; d: number }[] = [];
        for (const g of live)
          g.each((cr) => {
            if (kind && cr.kind !== kind) return;
            const p = onScreen(w, cr.x, cr.y, cr.z, scr);
            out.push({ kind: cr.kind, state: cr.state, at: p ? [Math.round(p[0]), Math.round(p[1])] : [], d: Math.round(Math.hypot(cr.x - w.car.x, cr.z - w.car.z)) });
          });
        return out;
      },
    },
  });

  return {
    /** One bird of each shape, so their shader compiles under the title card (warm.ts). */
    warm(): Warm {
      const b = new Birds();
      b.begin();
      // (Near and far: both meshes of each shape.)
      for (const l of BIRD_LOOKS) {
        b.add(l, 0, 0, 0, 0, 0, 0, 1, rest());
        b.add(l, 0, 0, -300, 0, 0, 0, 1, rest());
      }
      b.end();
      // A ring on the water (its own throwaway instance: the real mesh stays in the world).
      const pool = ripples().mesh;
      const ring = new THREE.InstancedMesh(pool.geometry, pool.material, 1);
      ring.frustumCulled = false;
      return {
        roots: [b.group, ring],
        done: () => {
          b.group.removeFromParent();
          ring.removeFromParent();
        },
      };
    },
    update(dt, _t, car) {
      const t0 = performance.now();
      try {
        tick(dt, car);
      } finally {
        animalPerf.wild += performance.now() - t0;
        animalPerf.frames++;
      }
    },
  };

  function tick(dt: number, car: CarView): void {
    {
      // Our own clock (the drive's starts below zero while the land settles).
      w.t += Math.max(0, dt);
      w.dt = Math.max(0, dt);
      Object.assign(w.car, car);
      beastLight(car.night);
      frame++;
      gl.mesh.visible = gl.glow.visible = !dbg.off;
      for (const b of gl.beasts.values()) b.group.visible = !dbg.off;
      gl.birds.group.visible = !dbg.off && !animalPerf.off;
      ripples().mesh.visible = false;
      if (dbg.off) return;
      // A jump along the road (testing, or a new trip): start afresh here.
      if (!(Math.abs(car.s - lastS) < 150)) {
        live = [];
        groundNext = Math.floor((car.s + 30) / CELL);
        skyNext = Math.floor(car.s / SKY_CELL);
      }
      lastS = car.s;
      // (Not on the very first frames: the sky hasn't set the hour yet.)
      if (frame < 3) return;
      while (groundNext * CELL < car.s + AHEAD) ground(groundNext++);
      while (skyNext * SKY_CELL < car.s + SKY_AHEAD) sky(skyNext++);
      // The child's fingertips (read now and then: the getter makes a new object).
      if (frame % 3 === 0) {
        const rt = (window as unknown as { __rt?: { hand?: { tip?: [number, number]; mode?: string } } }).__rt;
        const hand = rt?.hand;
        w.tip = hand && hand.mode !== 'title' && hand.tip ? hand.tip : null;
      }
      ripples().t = w.t;
      live = live.filter((g) => g.update(dt, w));
      gl.begin(c.car.camera, c.world.position);
      for (const g of live) g.draw(gl, w);
      gl.end();
      ripples().update();
      if (animalPerf.off) ripples().mesh.visible = false;
      // The journal: the first time each one is seen on screen.
      if (frame % 12 === 0 && progress.mode !== 'title') {
        for (const g of live)
          g.each((cr: Creature) => {
            if (seen.has(cr.kind)) return;
            const d = Math.hypot(cr.x - car.x, cr.z - car.z, cr.y - R.roadY(car.s));
            const big = cr.kind === 'firefly' ? d < 50 : (cr.size * 560) / Math.max(d, 1) >= 4;
            if (!big) return;
            const p = onScreen(w, cr.x, cr.y, cr.z, scr);
            if (!p || p[0] < 0 || p[0] > 1344 || p[1] < 0 || p[1] > 756) return;
            seen.add(cr.kind);
            progress.emit({ kind: 'seen', id: `animal:${cr.kind}`, title: TITLES[cr.kind] ?? cr.kind });
          });
      }
    }
  }
}
