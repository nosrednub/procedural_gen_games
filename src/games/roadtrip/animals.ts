// Cows, sheep, horses and goats in the fields. Herds live in the near land
// tiles: holsteins, jerseys and herefords and horses in the pastures, sheep (and
// their lambs) and goats in the meadows, a few on the farms and by the lakes.
// They stay beyond the fence, off the road and out of the water, each inside
// its own tile.
//
// Everything has a flow: an animal grazes, takes a step, looks up, wanders to
// where the herd is going (sometimes the water trough), lies down for a while
// and gets up again. Lambs keep near their mothers. Horses close to the road
// sometimes canter along the fence with the car as it passes, then settle.
// At night most of them lie down.
//
// Each animal is a lit 3D animal (beast-geo.ts) that faces and walks the way it's
// going, its feet stepping on the slope, its head down to graze or up to watch the
// car go by, lying down with its legs folded (beast-pose.ts), with a soft shadow on
// the grass; a herd's species in one instanced mesh per tile (beast-mesh.ts).
import * as THREE from 'three';
import { RNG, clamp } from '../../engine/rng';
import type { DecorCtx, Decor, Warm } from './decor';
import type { TileCtx, CarView } from './land';
import { WATER, Route, FenceRun } from './route';
import { Beast } from './beast-pose';
import { SPECS } from './beast-geo';
import { BeastMesh, BREED_ROW, beastEye, beastFrame, beastLight, Species, FarmBreed, animalPerf } from './beast-mesh';

/** Tiles further than this from the car are left alone (metres). */
const AWAKE = 330;
const GRID = 4;

type State = 'graze' | 'stand' | 'walk' | 'lie' | 'canter';

interface Herd {
  sp: Species;
  cx: number;
  cz: number;
  R: number;
  /** Road coordinates of the herd (for the horses' canter). */
  s: number;
  d: number;
  trough: { x: number; z: number } | null;
  next: number;
  cantered: number;
  members: Animal[];
}

interface Animal {
  breed: FarmBreed;
  sp: Species;
  herd: Herd;
  mother: Animal | null;
  x: number;
  z: number;
  h: number;
  scale: number;
  state: State;
  timer: number;
  tx: number;
  tz: number;
  speed: number;
  walked: number;
  flick: number;
  tail: boolean;
  sleepy: boolean;
  sleeper: boolean;
  wander: boolean;
  delay: number;
  rng: RNG;
  /** A water trough: never moves. */
  fixed?: boolean;
  /** Its 3D pose (not for a trough). */
  b: Beast | null;
  seed: number;
}

const SPEED: Record<Species, number> = { cow: 0.8, horse: 1.1, sheep: 0.7, lamb: 0.9, goat: 0.8 };
const LIE: Record<Species, number> = { cow: 0.16, horse: 0.04, sheep: 0.13, lamb: 0.13, goat: 0.07 };

// ---- A water trough (shared) ----------------------------------------------------------------

let troughGeo: THREE.BufferGeometry | null = null;
let troughMat: THREE.MeshLambertMaterial | null = null;
/** A galvanised trough on the grass, full of water: one mesh, coloured per vertex. */
function trough(): THREE.Mesh {
  if (!troughGeo) {
    const parts: [THREE.BufferGeometry, string][] = [];
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, col: string) => parts.push([new THREE.BoxGeometry(w, h, d).translate(x, y, z), col]);
    box(1.9, 0.08, 0.66, 0, 0.04, 0, '#7e8486');
    box(1.9, 0.5, 0.05, 0, 0.29, 0.31, '#9aa0a2');
    box(1.9, 0.5, 0.05, 0, 0.29, -0.31, '#9aa0a2');
    box(0.05, 0.5, 0.62, 0.93, 0.29, 0, '#8e9496');
    box(0.05, 0.5, 0.62, -0.93, 0.29, 0, '#8e9496');
    box(1.82, 0.02, 0.58, 0, 0.44, 0, '#4a5a62');
    const c = new THREE.Color();
    const geos = parts.map(([g, col]) => {
      const n = g.attributes.position.count;
      const cols = new Float32Array(n * 3);
      c.set(col);
      for (let i = 0; i < n; i++) cols.set([c.r, c.g, c.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      return g.index ? g.toNonIndexed() : g;
    });
    const pos: number[] = [];
    const nrm: number[] = [];
    const col: number[] = [];
    for (const g of geos) {
      pos.push(...(g.attributes.position.array as Float32Array));
      nrm.push(...(g.attributes.normal.array as Float32Array));
      col.push(...(g.attributes.color.array as Float32Array));
    }
    troughGeo = new THREE.BufferGeometry();
    troughGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    troughGeo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    troughGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    troughGeo.userData.shared = true;
    troughMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  }
  const m = new THREE.Mesh(troughGeo, troughMat!);
  m.receiveShadow = true;
  return m;
}

// ---- Placing herds ---------------------------------------------------------------------

function fenceAt(r: Route, s: number): FenceRun | null {
  for (const f of r.fences) if (s >= f.s0 - 4 && s <= f.s1 + 4) return f;
  return null;
}

class TileHerds {
  readonly animals: Animal[] = [];
  readonly herds: Herd[] = [];
  private hgt: Float32Array;
  private n: number;
  /** The 3D animals, a mesh per species. */
  meshes = new Map<string, BeastMesh>();

  constructor(readonly t: TileCtx) {
    this.n = Math.round(t.size / GRID) + 1;
    this.hgt = new Float32Array(this.n * this.n);
    for (let j = 0; j < this.n; j++) for (let i = 0; i < this.n; i++) this.hgt[j * this.n + i] = t.route.ground(t.x0 + i * GRID, t.z0 + j * GRID);
  }

  ground(x: number, z: number): number {
    const fx = clamp((x - this.t.x0) / GRID, 0, this.n - 1.001);
    const fz = clamp((z - this.t.z0) / GRID, 0, this.n - 1.001);
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const u = fx - i;
    const v = fz - j;
    const H = this.hgt;
    const n = this.n;
    return (H[j * n + i] * (1 - u) + H[j * n + i + 1] * u) * (1 - v) + (H[(j + 1) * n + i] * (1 - u) + H[(j + 1) * n + i + 1] * u) * v;
  }

  /** Somewhere an animal may stand: in this tile, beyond the fence, off the road, out of the water. */
  valid(x: number, z: number): boolean {
    const t = this.t;
    if (x < t.x0 + 1 || x > t.x0 + t.size - 1 || z < t.z0 + 1 || z > t.z0 + t.size - 1) return false;
    const q = t.route.near(x, z);
    const dist = q.dist;
    const d = q.d;
    const s = q.s;
    if (dist < 6 || dist > 270) return false;
    if (d > 0) {
      const f = fenceAt(t.route, s);
      if (f ? d < f.d + 2 : dist < 12) return false;
    } else if (dist < 10) return false;
    return this.ground(x, z) > WATER + 0.9;
  }
}

function spawn(t: TileCtx): TileHerds | null {
  const r = t.route;
  const rng = t.rng;
  const cx = t.x0 + t.size / 2;
  const cz = t.z0 + t.size / 2;
  const q = r.near(cx, cz);
  const dist = q.dist;
  const d0 = q.d;
  const s = Math.max(0, q.s);
  if (!(dist < 280)) return null;
  const pasture = r.amount(s, 'pasture');
  const meadow = r.amount(s, 'meadow');
  const farm = r.amount(s, 'farm');
  const lake = r.amount(s, 'lake');
  let p = pasture * 0.3 + meadow * 0.26 + farm * 0.06 + lake * 0.025;
  if (d0 > 0 && dist < 80) p *= 1.8;
  else if (dist > 160) p *= 0.6;
  if (!rng.chance(Math.min(0.85, p))) return null;
  const th = new TileHerds(t);
  const herds = rng.chance(p * 0.25) ? 2 : 1;
  for (let k = 0; k < herds; k++) {
    // What kind of herd: by the landscape.
    const w = Math.max(pasture, meadow, farm, lake);
    const pick = (opts: [Species, number][]) => {
      let x = rng.next() * opts.reduce((a, o) => a + o[1], 0);
      for (const [sp, wt] of opts) if ((x -= wt) <= 0) return sp;
      return opts[0][0];
    };
    const sp: Species =
      w === pasture ? pick([['cow', 0.6], ['horse', 0.4]]) : w === meadow ? pick([['sheep', 0.85], ['goat', 0.15]]) : w === farm ? pick([['cow', 0.4], ['horse', 0.25], ['goat', 0.2], ['sheep', 0.15]]) : pick([['cow', 0.5], ['horse', 0.3], ['sheep', 0.2]]);
    const count = sp === 'cow' ? rng.int(3, 12) : sp === 'horse' ? rng.int(3, 7) : sp === 'sheep' ? rng.int(5, 15) : rng.int(3, 8);
    // The herd's middle: somewhere valid in the tile.
    let hx = 0;
    let hz = 0;
    let ok = false;
    // Near the road on the passenger side, often right behind the fence, where they read well.
    // (Not behind a dry stone wall: it's taller than the child's eye, and would hide them.)
    const wall = fenceAt(r, s)?.kind === 'stone';
    const close = d0 > 0 && dist < 90 && !wall && rng.chance(0.65);
    let best = Infinity;
    for (let tries = 0; tries < (close ? 18 : 10); tries++) {
      const x = t.x0 + rng.range(6, t.size - 6);
      const z = t.z0 + rng.range(6, t.size - 6);
      if (!th.valid(x, z)) continue;
      const dd = close ? r.near(x, z).d : 0;
      if (dd < best) {
        best = dd;
        hx = x;
        hz = z;
        ok = true;
      }
      if (!close) break;
    }
    if (!ok) continue;
    const hq = r.near(hx, hz);
    const herd: Herd = { sp, cx: hx, cz: hz, R: 5 + Math.sqrt(count) * 2.6, s: hq.s, d: hq.d, trough: null, next: rng.range(40, 160), cantered: -999, members: [] };
    const breedRow = (): FarmBreed => {
      if (sp === 'cow') {
        const main = rng.pick(['holstein', 'holstein', 'jersey', 'hereford', 'belted', 'angus'] as const);
        return rng.chance(0.8) ? main : rng.pick(['holstein', 'jersey', 'hereford', 'angus'] as const);
      }
      if (sp === 'horse') return rng.pick(['bay', 'bay', 'chestnut', 'grey', 'black', 'palomino'] as const);
      if (sp === 'goat') return rng.pick(['goat', 'pied'] as const);
      return 'sheep';
    };
    const herdBreed = breedRow();
    for (let i = 0; i < count; i++) {
      let x = 0;
      let z = 0;
      let placed = false;
      for (let tries = 0; tries < 5 && !placed; tries++) {
        const a = rng.next() * Math.PI * 2;
        const rr = Math.sqrt(rng.next()) * herd.R;
        x = hx + Math.cos(a) * rr;
        z = hz + Math.sin(a) * rr;
        placed = th.valid(x, z);
      }
      if (!placed) continue;
      const row = sp === 'cow' || sp === 'goat' ? (rng.chance(0.75) ? herdBreed : breedRow()) : breedRow();
      const an = animal(row, sp, herd, x, z, rng);
      herd.members.push(an);
      th.animals.push(an);
      // Lambs at their mothers' sides.
      if (sp === 'sheep' && rng.chance(0.4)) {
        const lamb = animal('lamb', 'lamb', herd, x + rng.range(-1.2, 1.2), z + rng.range(-1.2, 1.2), rng);
        lamb.mother = an;
        lamb.scale = rng.range(0.58, 0.68);
        th.animals.push(lamb);
      }
    }
    if (!herd.members.length) continue;
    // A water trough for some herds of cows and horses.
    if ((sp === 'cow' || sp === 'horse') && rng.chance(0.4)) {
      for (let tries = 0; tries < 6; tries++) {
        const x = hx + rng.range(-10, 10);
        const z = hz + rng.range(-10, 10);
        if (th.valid(x, z)) {
          herd.trough = { x, z };
          const tr = animal('holstein', 'cow', herd, x, z, rng);
          tr.fixed = true;
          tr.scale = 1;
          th.animals.push(tr);
          break;
        }
      }
    }
    th.herds.push(herd);
  }
  return th.animals.length ? th : null;
}

function animal(breed: FarmBreed, sp: Species, herd: Herd, x: number, z: number, rng: RNG): Animal {
  const r = rng.fork();
  const lying = r.chance(LIE[sp] * 1.5);
  const a: Animal = {
    breed,
    sp,
    herd,
    mother: null,
    x,
    z,
    h: r.next() * Math.PI * 2,
    scale: r.range(0.9, 1.08),
    state: lying ? 'lie' : r.chance(0.8) ? 'graze' : 'stand',
    timer: r.range(2, 30),
    tx: x,
    tz: z,
    speed: SPEED[sp] * r.range(0.85, 1.15),
    walked: r.next() * 10,
    flick: r.range(1, 4),
    tail: false,
    sleepy: false,
    sleeper: r.chance(0.82),
    wander: false,
    delay: 0,
    rng: r,
    b: null,
    seed: r.next(),
  };
  return a;
}

// ---- Behaviour --------------------------------------------------------------------------

function goTo(th: TileHerds, a: Animal, x: number, z: number, state: State = 'walk'): boolean {
  for (let k = 0; k < 4; k++) {
    const px = a.x + (x - a.x) * (1 - k * 0.3);
    const pz = a.z + (z - a.z) * (1 - k * 0.3);
    if (th.valid(px, pz)) {
      a.tx = px;
      a.tz = pz;
      a.state = state;
      return true;
    }
  }
  return false;
}

/** What to do next, when the current thing is done. */
function choose(th: TileHerds, a: Animal, night: boolean): void {
  const r = a.rng;
  const H = a.herd;
  if (night && a.sleeper) {
    a.state = 'lie';
    a.sleepy = true;
    a.timer = r.range(40, 140);
    return;
  }
  if (a.state === 'lie') {
    // Getting up: stand a moment first.
    a.state = 'stand';
    a.sleepy = false;
    a.timer = r.range(2, 6);
    return;
  }
  if (a.wander) {
    a.wander = false;
    const ang = r.next() * Math.PI * 2;
    const rr = Math.sqrt(r.next()) * H.R;
    if (goTo(th, a, H.cx + Math.cos(ang) * rr, H.cz + Math.sin(ang) * rr)) return;
  }
  const x = r.next();
  if (x < 0.42) {
    a.state = 'graze';
    a.timer = r.range(8, 26);
  } else if (x < 0.64) {
    // A step or two to fresh grass.
    const ang = a.h + r.range(-1, 1);
    const step = r.range(1, 3.5);
    if (!goTo(th, a, a.x + Math.cos(ang) * step, a.z + Math.sin(ang) * step)) a.state = 'graze';
    a.timer = r.range(6, 16);
  } else if (x < 0.78) {
    a.state = 'stand';
    a.timer = r.range(3, 9);
  } else if (x < 0.78 + LIE[a.sp]) {
    a.state = 'lie';
    a.sleepy = r.chance(0.3);
    a.timer = r.range(25, 90);
  } else {
    a.wander = true;
    choose(th, a, night);
  }
}

function tickAnimal(th: TileHerds, a: Animal, dt: number, night: boolean): void {
  if (a.fixed) return;
  if (a.delay > 0) {
    a.delay -= dt;
    if (a.delay > 0) return;
  }
  const m = a.mother;
  if (m) {
    // A lamb: never far from its mother; does what she does.
    const dx = m.x - a.x;
    const dz = m.z - a.z;
    const dd = Math.hypot(dx, dz);
    if (dd > 2.4 && a.state !== 'walk') {
      const side = a.rng.range(-1, 1);
      goTo(th, a, m.x - Math.cos(m.h) * 0.9 - Math.sin(m.h) * side, m.z - Math.sin(m.h) * 0.9 + Math.cos(m.h) * side);
      a.speed = Math.max(SPEED.lamb, m.speed * 1.3);
    } else if (a.state !== 'walk' && (a.timer -= dt) <= 0) {
      a.state = m.state === 'lie' ? 'lie' : m.state === 'walk' || m.state === 'canter' ? 'stand' : a.rng.chance(0.7) ? 'graze' : 'stand';
      a.sleepy = m.sleepy;
      a.timer = a.rng.range(2, 8);
    }
  }
  if (a.state === 'walk' || a.state === 'canter') {
    const dx = a.tx - a.x;
    const dz = a.tz - a.z;
    const dd = Math.hypot(dx, dz);
    let v = a.speed;
    if (a.state === 'canter' && dd < 7) {
      // Coming back down to a walk.
      v = Math.max(SPEED.horse * 1.4, a.speed * (dd / 7));
      if (v < 2.2) {
        a.state = 'walk';
        a.speed = v;
      }
    }
    const step = Math.min(dd, v * dt);
    if (dd > 1e-3) {
      a.h = Math.atan2(dz, dx);
      a.x += (dx / dd) * step;
      a.z += (dz / dd) * step;
      a.walked += step;
    }
    if (dd - step < 0.05) {
      const fast = a.state === 'canter' || a.speed > 2;
      a.speed = SPEED[a.sp] * a.rng.range(0.85, 1.15);
      if (m) {
        a.state = m.state === 'lie' ? 'lie' : 'graze';
        a.timer = a.rng.range(2, 6);
      } else {
        a.state = fast ? 'stand' : a.rng.chance(0.8) ? 'graze' : 'stand';
        a.timer = a.rng.range(4, 14);
      }
    }
    return;
  }
  if (a.state === 'graze') {
    // The tail flicks now and then.
    if ((a.flick -= dt) <= 0) {
      a.tail = !a.tail;
      a.flick = a.tail ? a.rng.range(0.25, 0.6) : a.rng.range(1.5, 5);
    }
  }
  if (m) return;
  // Night comes: the sleepers lie down soon.
  if (night && a.sleeper && a.state !== 'lie') a.timer = Math.min(a.timer, a.rng.range(0, 12));
  if (!night && a.state === 'lie' && a.sleepy) a.timer = Math.min(a.timer, a.rng.range(0, 30));
  if ((a.timer -= dt) <= 0) choose(th, a, night);
}

/** The herd moves on now and then (sometimes to the trough); horses canter with a passing car. */
function tickHerd(th: TileHerds, H: Herd, dt: number, t: number, car: CarView, night: boolean): void {
  const r = H.members[0].rng;
  if ((H.next -= dt) <= 0) {
    H.next = r.range(60, 200);
    if (!night) {
      let moved = false;
      if (H.trough && r.chance(0.4)) {
        H.cx = H.trough.x;
        H.cz = H.trough.z;
        H.R = 2.5 + Math.sqrt(H.members.length) * 1.2;
        moved = true;
      }
      for (let k = 0; k < 6 && !moved; k++) {
        const x = H.cx + r.range(-22, 22);
        const z = H.cz + r.range(-22, 22);
        if (th.valid(x, z)) {
          H.cx = x;
          H.cz = z;
          H.R = 5 + Math.sqrt(H.members.length) * 2.6;
          moved = true;
        }
      }
      if (moved)
        for (const a of H.members) {
          a.wander = true;
          if (a.state !== 'walk') a.timer = Math.min(a.timer, r.range(0, 14));
        }
    }
  }
  // Horses by the road: the car comes past, and off they go alongside it.
  if (H.sp === 'horse' && !night && t - H.cantered > 90 && car.speed > 8 && H.s - car.s < 45 && H.s - car.s > -5 && H.d > 0 && H.d < 90) {
    H.cantered = t;
    if (r.chance(0.6)) {
      const h = th.t.route.at(H.s).h;
      const fx = Math.cos(h);
      const fz = Math.sin(h);
      for (const a of H.members) {
        const run = r.range(26, 48);
        if (goTo(th, a, a.x + fx * run + r.range(-2, 2), a.z + fz * run + r.range(-2, 2), 'canter')) {
          a.speed = r.range(5.5, 7.5);
          a.delay = r.range(0, 1.4);
          a.sleepy = false;
        }
      }
    }
  }
}

// ---- Drawing ---------------------------------------------------------------------------

/** The child's eye (world), for the animals that turn to watch the car. */
const eye = new THREE.Vector3();

/** Pose each animal from what it's doing, and fill its species' mesh. */
function draw(th: TileHerds, dt: number): void {
  for (const m of th.meshes.values()) m.begin();
  const gr = (x: number, z: number) => th.ground(x, z);
  for (const a of th.animals) {
    const b = a.b;
    if (!b) continue;
    b.x = a.x;
    b.z = a.z;
    b.y = th.ground(a.x, a.z);
    b.heading = a.h;
    b.graze = a.state === 'graze' ? 1 : 0;
    b.lie = a.state === 'lie' ? 1 : 0;
    b.sleep = a.state === 'lie' && a.sleepy ? 1 : 0;
    b.swish = a.state === 'graze' || a.state === 'stand' ? (a.tail ? 1 : 0.35) : 0;
    // Standing by the road: it watches the car.
    const near = (a.x - eye.x) ** 2 + (a.z - eye.z) ** 2 < 70 * 70;
    b.look = a.state === 'stand' && near ? eye : null;
    b.alert = a.state === 'canter' ? -0.4 : 0;
    b.update(dt, gr, 0.15);
    th.meshes.get(a.sp)?.add(b, BREED_ROW[a.breed] ?? 0, a.seed);
  }
  for (const m of th.meshes.values()) m.end();
}

/** Tiles whose animals are awake, and when they were last ticked (for the read-only accessor below). */
const awake = new Map<TileHerds, number>();
let awakeNow = 0;
/** Read-only: animals within r metres of (x, z), with their ground height and species. For the game's scoring. */
export function animalsNear(x: number, z: number, r: number): { x: number; y: number; z: number; sp: string }[] {
  const out: { x: number; y: number; z: number; sp: string }[] = [];
  for (const [th, tm] of awake) {
    if (tm < awakeNow - 1) {
      awake.delete(th);
      continue;
    }
    for (const a of th.animals) {
      const dx = a.x - x;
      const dz = a.z - z;
      if (dx * dx + dz * dz < r * r) out.push({ x: a.x, y: th.ground(a.x, a.z), z: a.z, sp: a.sp });
    }
  }
  return out;
}

/** Where the car was last (for the animals' look). */
const carAt = { x: 0, z: 0, h: 0 };
/**
 * The hand waved at them: the animals within r metres of (x, z) that are up lift their heads
 * from the grass and turn to watch the car go by, a few seconds, nearest first, then go back
 * to what they were doing. (A moment: feedback.ts shows it.)
 */
export function animalsLook(x: number, z: number, r: number): number {
  let n = 0;
  for (const [th] of awake)
    for (const a of th.animals) {
      if (a.fixed || a.state === 'lie' || a.state === 'canter') continue;
      const d = Math.hypot(a.x - x, a.z - z);
      if (d > r) continue;
      // Facing the car, turned a little the way it's going (they watch it pass).
      const cd = Math.hypot(carAt.x - a.x, carAt.z - a.z) || 1;
      a.h = Math.atan2((carAt.z - a.z) / cd + Math.sin(carAt.h), (carAt.x - a.x) / cd + Math.cos(carAt.h));
      a.state = 'stand';
      a.tx = a.x;
      a.tz = a.z;
      a.delay = d * 0.08;
      a.timer = a.rng.range(3, 6);
      n++;
    }
  return n;
}

/** One animal's 3D self: its species' build, its size (a lamb is already built small). */
function beastFor(a: Animal): Beast {
  const b = new Beast(SPECS[a.sp], a.seed);
  b.scale = a.sp === 'lamb' ? 0.8 + (a.scale - 0.58) * 1.5 : a.scale;
  b.place(a.x, 0, a.z, a.h);
  return b;
}

export default function animals(c: DecorCtx): Decor {
  c.land.decorate((t: TileCtx) => {
    const th = spawn(t);
    if (!th) return;
    const count = new Map<string, number>();
    for (const a of th.animals) if (!a.fixed) count.set(a.sp, (count.get(a.sp) ?? 0) + 1);
    const centre = new THREE.Vector3(t.x0 + t.size / 2, th.ground(t.x0 + t.size / 2, t.z0 + t.size / 2), t.z0 + t.size / 2);
    for (const [sp, n] of count) {
      const m = new BeastMesh(sp, n);
      // (Culled with the tile: the herd stays inside it.)
      for (const im of [m.mesh, m.shadow]) {
        im.frustumCulled = true;
        im.boundingSphere = new THREE.Sphere(centre.clone(), t.size * 0.75 + 4);
      }
      th.meshes.set(sp, m);
      t.group.add(m.group);
    }
    for (const a of th.animals) {
      if (a.fixed) {
        const tr = trough();
        tr.position.set(a.x, th.ground(a.x, a.z), a.z);
        tr.rotation.y = -a.h;
        t.group.add(tr);
      } else a.b = beastFor(a);
    }
    let primed = false;
    t.tick((dt, time, car) => {
      const dx = t.x0 + t.size / 2 - car.x;
      const dz = t.z0 + t.size / 2 - car.z;
      if (primed && dx * dx + dz * dz > AWAKE * AWAKE) return;
      const t0 = performance.now();
      const night = car.night > 0.55;
      awake.set(th, time);
      for (const H of th.herds) tickHerd(th, H, dt, time, car, night);
      for (const a of th.animals) tickAnimal(th, a, dt, night);
      draw(th, primed ? dt : 0);
      primed = true;
      animalPerf.herds += performance.now() - t0;
    });
  });

  return {
    update(_dt, t, car) {
      awakeNow = t;
      beastLight(car.night);
      carAt.x = car.x;
      carAt.z = car.z;
      carAt.h = car.h;
      const e = c.car.camera.matrixWorld.elements;
      eye.set(e[12], e[13], e[14]).sub(c.world.position);
      beastEye.copy(eye);
      beastFrame();
    },
    /** One of each kind, so the shaders compile under the title card (warm.ts). */
    warm(): Warm {
      const roots: THREE.Object3D[] = [];
      const meshes: BeastMesh[] = [];
      for (const sp of ['cow', 'horse', 'sheep', 'lamb', 'goat']) {
        const m = new BeastMesh(sp, 1);
        const b = new Beast(SPECS[sp], 0.5);
        b.place(0, 0, 0, 0);
        b.update(0.016, null);
        m.begin();
        m.add(b, BREED_ROW.holstein, 0.5);
        m.end();
        meshes.push(m);
        roots.push(m.group);
      }
      roots.push(trough());
      return {
        roots,
        done() {
          // (Not disposed: a disposed material lets its program go.)
          for (const r of roots) r.removeFromParent();
          meshes.length = 0;
        },
      };
    },
  };
}
