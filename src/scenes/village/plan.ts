// The village plan: one whole, bounded village laid out from the seed before
// anything is built. Chunks then only read it (plan.inChunk) and build what
// falls inside them, so chunk edges never show and panning back finds the
// same village.
//
// The village "grows" the way real ones do: the square comes first; a few main
// lanes wander out of it, curving; side lanes branch off them, some ending in
// little greens; houses line the lanes at varied setbacks, turned to face
// them; each neighbourhood has its own character (palette, sizes, spacing,
// what gets built); the gaps fill with gardens, trees, groves, allotments and
// ponds; and the whole thing thins out into a ring of fenced fields, outlying
// farms and open snow, with the road leaving through a gate.
import { RNG, Noise2D, fbm, hash3, smoothstep } from '../../engine/rng';
import { houseSize, type Kind, type Palette2, type Style } from './houses';
import { specialSize, type Special } from './specials';
import { SHOP_KINDS } from './shops';

export type Pt = { x: number; z: number };
/** The camera opens here, on the town square. */
export const HEART = { x: 24, z: 26 };
/** The square: plaza from C.z - 1.3 to C.z + 11, x within ±12 (see square.ts). */
export const C = { x: 24, z: 21 };
export const CHUNK = 48;

export type DistrictType = 'high' | 'cottage' | 'canal' | 'hill' | 'craft' | 'farm' | 'stables';

export interface District {
  type: DistrictType;
  name: string;
  x: number;
  z: number;
  palette: Palette2;
  storeys: number[];
  scale: number;
  setback: [number, number];
  gap: [number, number];
  /** Chance a spot along the lane gets a house (the rest become gardens). */
  density: number;
  terrace: number;
}

export interface Lane {
  pts: Pt[];
  w: number;
  kind: 'main' | 'branch' | 'road' | 'track' | 'tow';
}

export interface Plot {
  x: number;
  z: number;
  rot: number;
  w: number;
  d: number;
  kind: Kind | Special;
  seed: number;
  district: District;
  storeys: number;
  /** Where its front path meets the lane (null when it turns its back to the lane). */
  path: Pt | null;
  bare: boolean;
}

export interface Field {
  x: number;
  z: number;
  w: number;
  d: number;
  rot: number;
  kind: 'furrow' | 'allot' | 'pasture';
  fence: 'rail' | 'stone' | 'hedge' | null;
  seed: number;
}

export type ItemKind = 'tree' | 'lamp' | 'prop' | 'fence' | 'hedge' | 'wall' | 'rail' | 'garland' | 'gap' | 'bridge' | 'gate' | 'sign' | 'haystack' | 'scarecrow' | 'well';
/** Small things placed by the plan: a tree, a lamp post, a fence run, a bridge... */
export interface Item {
  kind: ItemKind;
  x: number;
  z: number;
  /** A second point (fence runs, garlands) or a heading in `rot`. */
  x2?: number;
  z2?: number;
  y?: number;
  y2?: number;
  rot?: number;
  s?: number;
  seed: number;
}

export interface Area {
  x: number;
  z: number;
  r: number;
}

// ---- Little geometry helpers --------------------------------------------------------------

/** Corners of a w x d rectangle centred at (x, z), turned by rot (door side is local +z). */
function corners(x: number, z: number, w: number, d: number, rot: number, grow = 0): Pt[] {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const hw = w / 2 + grow;
  const hd = d / 2 + grow;
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([a, b]) => ({ x: x + a * c + b * s, z: z - a * s + b * c }));
}

/** Do two turned rectangles overlap? (Separating axis test on their four edge normals.) */
function overlap(a: Pt[], b: Pt[]): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < 2; i++) {
      const p = poly[i];
      const q = poly[i + 1];
      const nx = -(q.z - p.z);
      const nz = q.x - p.x;
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (const v of a) (a0 = Math.min(a0, v.x * nx + v.z * nz)), (a1 = Math.max(a1, v.x * nx + v.z * nz));
      for (const v of b) (b0 = Math.min(b0, v.x * nx + v.z * nz)), (b1 = Math.max(b1, v.x * nx + v.z * nz));
      if (a1 < b0 || b1 < a0) return false;
    }
  }
  return true;
}

function inPoly(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

/** A bucket grid so "anything near here?" questions stay cheap. */
class Grid<T extends Pt> {
  private cells = new Map<string, T[]>();
  constructor(private size: number) {}
  private key(x: number, z: number) {
    return `${Math.floor(x / this.size)},${Math.floor(z / this.size)}`;
  }
  add(t: T): void {
    const k = this.key(t.x, t.z);
    const l = this.cells.get(k);
    if (l) l.push(t);
    else this.cells.set(k, [t]);
  }
  near(x: number, z: number, r: number, fn: (t: T) => boolean | void): boolean {
    const s = this.size;
    for (let cx = Math.floor((x - r) / s); cx <= Math.floor((x + r) / s); cx++)
      for (let cz = Math.floor((z - r) / s); cz <= Math.floor((z + r) / s); cz++)
        for (const t of this.cells.get(`${cx},${cz}`) ?? []) if (fn(t) === true) return true;
    return false;
  }
}

// ---- Neighbourhood characters ----------------------------------------------------------------

const NAMES: Record<DistrictType, [string[], string[]]> = {
  high: [['Market', 'Lantern', 'Tinsel', 'Candle', 'Ribbon'], ['Street', 'Row', 'Parade']],
  cottage: [['Holly', 'Mistletoe', 'Snowdrop', 'Gumdrop', 'Robin'], ['Green', 'Close', 'Corner']],
  canal: [['Icewater', 'Frostbank', 'Willow', 'Skater', 'Glass'], ['Wharf', 'Row', 'Bank']],
  hill: [['Pine', 'Juniper', 'Fir', 'Larch', 'Spruce'], ['Hill', 'Rise', 'Heights']],
  craft: [['Hammer', 'Ribbon', 'Spindle', 'Paintpot', 'Tinker'], ['Quarter', 'Yards', 'Works']],
  farm: [['Haystack', 'Clover', 'Barley', 'Furrow', 'Meadow'], ['End', 'Farm', 'Fields']],
  stables: [['Antler', 'Sleighbell', 'Hoof', 'Bridle', 'Prancer'], ['Stables', 'Paddocks', 'Mews']],
};

function district(rng: RNG, type: DistrictType, x: number, z: number): District {
  const roofsAll = [0xa83a32, 0x3a6a4a, 0x5a3a2e, 0x4a4e66, 0x3a5a8a, 0x6a4a7a, 0x8a5a3a, 0x2e4a44, 0x7a2a2a, 0xd85a6a];
  const wallsAll = [0xa8d8c0, 0xf0b8c0, 0xa8c8f0, 0xf4dc8a, 0xc8b0e0, 0xe86a5a, 0x6aa0c8, 0xf0a868, 0xeee2c8, 0xf2e8d0, 0xe8d8b0];
  const pick = <T>(arr: T[], n: number) => {
    const out: T[] = [];
    while (out.length < n) {
      const v = rng.pick(arr);
      if (!out.includes(v)) out.push(v);
    }
    return out;
  };
  const styles: Record<DistrictType, Style[]> = {
    high: ['painted', 'brick', 'timber', 'stone'],
    cottage: ['ginger', 'painted', 'timber', 'ginger'],
    canal: ['brick', 'stone', 'painted'],
    hill: ['timber', 'log', 'timber', 'stone'],
    craft: ['brick', 'log', 'timber'],
    farm: ['log', 'timber'],
    stables: ['log', 'timber', 'stone'],
  };
  const base: Omit<District, 'type' | 'name' | 'x' | 'z' | 'palette'> = {
    high: { storeys: [2, 3, 3], scale: 1, setback: [0.6, 1.0], gap: [0, 1.2], density: 0.95, terrace: 0.6 },
    cottage: { storeys: [1, 1, 2], scale: 0.85, setback: [1.6, 3.2], gap: [1.4, 3.5], density: 0.9, terrace: 0 },
    canal: { storeys: [2, 3, 3], scale: 0.9, setback: [0.8, 1.4], gap: [0, 1], density: 0.9, terrace: 0.6 },
    hill: { storeys: [2, 2, 3], scale: 1.15, setback: [2.6, 4.6], gap: [2.5, 5], density: 0.75, terrace: 0 },
    craft: { storeys: [1, 2], scale: 1, setback: [1.2, 2.4], gap: [1.4, 3], density: 0.88, terrace: 0.2 },
    farm: { storeys: [1, 2], scale: 1.05, setback: [3, 6], gap: [4, 8], density: 0.55, terrace: 0 },
    stables: { storeys: [1, 2], scale: 1, setback: [2, 4], gap: [2.5, 5], density: 0.72, terrace: 0 },
  }[type] as Omit<District, 'type' | 'name' | 'x' | 'z' | 'palette'>;
  const [a, b] = NAMES[type];
  return {
    type,
    name: `${rng.pick(a)} ${rng.pick(b)}`,
    x,
    z,
    palette: { styles: pick(styles[type], Math.min(styles[type].length, rng.int(2, 3))), roofs: pick(roofsAll, rng.int(2, 3)), walls: pick(wallsAll, 3) },
    ...base,
  };
}

const TOWN_SHOPS = SHOP_KINDS.filter((s) => s !== 'feed' && s !== 'repair');

function kindFor(rng: RNG, d: District, placed: Set<string>): Kind | Special {
  const k = rng.next();
  const once = (s: Special, p: number) => (!placed.has(s) && k < p ? s : null);
  switch (d.type) {
    case 'high':
      return k < 0.85 ? rng.pick(TOWN_SHOPS) : 'cottage';
    case 'cottage':
      return once('church', 0.08) ?? (k < 0.14 ? rng.pick(['bakery', 'candles', 'sweets'] as const) : 'cottage');
    case 'canal':
      return k < 0.15 ? rng.pick(['cocoa', 'books', 'hats'] as const) : 'cottage';
    case 'hill':
      return once('church', 0.08) ?? once('tower', 0.14) ?? 'cottage';
    case 'craft':
      return once('factory', 0.22) ?? (k < 0.45 ? 'workshop' : k < 0.6 ? 'repair' : k < 0.68 ? 'toys' : 'cottage');
    case 'farm':
      return once('windmill', 0.12) ?? (k < 0.2 ? 'greenhouse' : k < 0.55 ? 'feed' : 'cottage');
    case 'stables':
      return k < 0.35 ? 'feed' : 'cottage';
  }
}

const SPECIALS = ['townhall', 'church', 'tower', 'factory', 'greenhouse', 'windmill'];
export const isSpecial = (k: string) => SPECIALS.includes(k);

// ---- The plan ---------------------------------------------------------------------------------

export type Village = ReturnType<typeof makeVillage>;

export function makeVillage(seed: number, noise: Noise2D, flora = 0.5) {
  // The trees slider (0 open .. 1 wooded; 0.5 = as designed) scales tree odds, and nudges
  // hedges against fences. Both use no extra rng draws, so 0.5 keeps every seed as it was.
  const woods = 0.1 + 1.8 * flora;
  const hedgy = (kind: 'fence' | 'hedge' | 'rail' | 'stone' | null, seed: number, plain: 'fence' | 'rail' = 'fence') => {
    const u = ((seed >>> 5) & 1023) / 1024;
    const swing = Math.abs(flora - 0.5) * 1.6;
    if (flora > 0.5 && (kind === 'fence' || kind === 'rail') && u < swing) return 'hedge';
    if (flora < 0.5 && kind === 'hedge' && u < swing) return plain;
    return kind;
  };
  const rng = new RNG(hash3(seed, 911, 4242));
  const sub = () => hash3(seed, rng.int(0, 1e9), 17);
  // Size and outline: an egg-ish ellipse, wider than deep, wobbling with angle.
  const R = rng.range(44, 52);
  const ZS = 0.78;
  const e1 = rng.range(0, 6.28);
  const e2 = rng.range(0, 6.28);
  const edgeR = (a: number) => R * (1 + 0.13 * Math.sin(2 * a + e1) + 0.08 * Math.sin(3 * a + e2));
  /** 0 at the square, 1 at the village edge. */
  const rel = (x: number, z: number) => Math.hypot(x - C.x, (z - C.z) / ZS) / edgeR(Math.atan2((z - C.z) / ZS, x - C.x));
  const bounds = { x0: Math.floor(C.x - R * 1.45 - 14), x1: Math.ceil(C.x + R * 1.45 + 14), z0: Math.floor(C.z - R * ZS * 1.45 - 14), z1: Math.ceil(C.z + R * ZS * 1.45 + 16) };
  const inBounds = (p: Pt, m = 0) => p.x > bounds.x0 + m && p.x < bounds.x1 - m && p.z > bounds.z0 + m && p.z < bounds.z1 - m;

  const lanes: Lane[] = [];
  const lanePts = new Grid<Pt & { lane: number }>(6);
  const addLane = (l: Lane) => {
    const i = lanes.push(l) - 1;
    for (const p of l.pts) lanePts.add({ ...p, lane: i });
    return i;
  };
  /** Distance from p to the nearest lane centreline, and that lane's half-width. */
  const laneGap = (x: number, z: number, skip = -1, r = 8): number => {
    let best = Infinity;
    lanePts.near(x, z, r, (p) => {
      if (p.lane === skip) return;
      best = Math.min(best, Math.hypot(p.x - x, p.z - z) - lanes[p.lane].w / 2);
    });
    return best;
  };
  const why: Record<string, number> = {};
  const no = (k: string) => ((why[k] = (why[k] ?? 0) + 1), false);
  const reserved: Area[] = [];
  const blockedArea = (x: number, z: number, m = 0) => reserved.some((a) => Math.hypot(a.x - x, a.z - z) < a.r + m);
  // The square and the buildings round it (built by square.ts).
  const plaza = { x0: C.x - 20, x1: C.x + 20, z0: C.z - 10, z1: C.z + 12 };
  const inPlaza = (x: number, z: number, m = 0) => x > plaza.x0 - m && x < plaza.x1 + m && z > plaza.z0 - m && z < plaza.z1 + m;

  // ---- Lanes: a few main lanes wander out of the square; side lanes branch off ----------------
  const march = (start: Pt, h0: number, max: number, stop: (p: Pt, s: number) => boolean, curve = 0.35): Pt[] => {
    const p1 = rng.range(0, 6.28);
    const p2 = rng.range(0, 6.28);
    const L1 = rng.range(14, 26);
    const L2 = rng.range(6, 11);
    const A1 = curve * rng.range(0.6, 1.2);
    const A2 = curve * 0.35;
    const drift = rng.range(-0.01, 0.01);
    const pts = [start];
    let p = start;
    for (let s = 1; s < max; s++) {
      const h = h0 + A1 * (Math.sin(s / L1 + p1) - Math.sin(p1)) + A2 * (Math.sin(s / L2 + p2) - Math.sin(p2)) + drift * s;
      p = { x: p.x + Math.cos(h), z: p.z + Math.sin(h) };
      pts.push(p);
      if (stop(p, s)) break;
    }
    return pts;
  };
  const heading = (pts: Pt[], i: number) => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    return Math.atan2(b.z - a.z, b.x - a.x);
  };
  const exits: { p: Pt; h: number; tag: string }[] = [
    { p: { x: C.x - 12, z: C.z + 2 }, h: Math.PI, tag: 'W' },
    { p: { x: C.x + 12, z: C.z + 2 }, h: 0, tag: 'E' },
    { p: { x: C.x, z: C.z + 11 }, h: Math.PI / 2, tag: 'S' },
  ];
  const extra = [
    { p: { x: C.x - 20, z: C.z - 2 }, h: -2.5, tag: 'NW' },
    { p: { x: C.x + 20, z: C.z - 2 }, h: -0.65, tag: 'NE' },
    { p: { x: C.x - 9, z: C.z + 11 }, h: 2.3, tag: 'SW' },
    { p: { x: C.x + 9, z: C.z + 11 }, h: 0.85, tag: 'SE' },
  ];
  for (let n = rng.int(2, 3); n > 0; n--) exits.push(extra.splice(rng.int(0, extra.length - 1), 1)[0]);
  exits.sort((a, b) => (a.tag === 'S' ? -1 : 0) - (b.tag === 'S' ? -1 : 0)); // the long straight ones first
  const road = rng.int(0, exits.length - 1); // this one leaves the village through the gate
  const high = rng.chance(0.5) ? 0 : 1; // the high street runs west or east from the square
  const mains: number[] = [];
  exits.forEach((ex, i) => {
    const limit = rng.range(0.9, 1.05);
    // A main lane ends at the edge, or where it would run alongside another (it joins it there).
    const pts = march(ex.p, ex.h + rng.range(-0.25, 0.25), 400, (p, s) => (i === road ? !inBounds(p, 1) : rel(p.x, p.z) > limit || (s > 12 && laneGap(p.x, p.z, -1, 8) < 4.5)), i === high ? 0.18 : 0.38);
    mains.push(addLane({ pts, w: i === road ? 2.8 : 2.6, kind: i === road ? 'road' : 'main' }));
  });
  const highLane = mains[high];
  // Side lanes: off the main lanes at an angle, curving; they stop where they meet another lane.

  // ---- A frozen stream (sometimes), with a towpath and bridges where lanes cross ----------------
  let stream: { pts: Pt[]; w: number; vertical: boolean; at: (v: number) => number } | null = null;
  if (rng.chance(0.65)) {
    const vertical = rng.chance(0.6);
    const off = rng.pick([-1, 1]) * (vertical ? rng.range(32, 44) : rng.range(26, 34));
    const A = rng.range(3, 7);
    const L = rng.range(14, 26);
    const ph = rng.range(0, 6.28);
    const at = (v: number) => (vertical ? C.x : C.z) + off + A * Math.sin(v / L + ph) + 1.2 * Math.sin(v / 6.7);
    const pts: Pt[] = [];
    if (vertical) for (let z = bounds.z0 - 4; z <= bounds.z1 + 4; z++) pts.push({ x: at(z), z });
    else for (let x = bounds.x0 - 4; x <= bounds.x1 + 4; x++) pts.push({ x, z: at(x) });
    stream = { pts, w: rng.range(3.2, 4.6), vertical, at };
  }
  const inStream = (x: number, z: number, m = 0) => !!stream && Math.abs((stream.vertical ? x : z) - stream.at(stream.vertical ? z : x)) < stream.w / 2 + m;
  const items: Item[] = [];

  // ---- Neighbourhoods: the high street, the stables, and three or four others round the square ----
  const types: DistrictType[] = ['cottage', 'hill', 'craft', 'farm'];
  if (stream) types.push('canal');
  const nOther = rng.int(3, 4);
  const chosen: DistrictType[] = [];
  while (chosen.length < nOther) {
    const t = rng.pick(types);
    if (!chosen.includes(t)) chosen.push(t);
  }
  const districts: District[] = [district(rng, 'high', C.x + (high ? 30 : -30), C.z + 2)];
  const around = [...chosen, 'stables' as DistrictType];
  const a0 = rng.range(0, 6.28);
  around.forEach((t, i) => {
    let a = a0 + (i / around.length) * Math.PI * 2 + rng.range(-0.3, 0.3);
    let r = (t === 'farm' ? rng.range(0.7, 0.85) : rng.range(0.45, 0.7)) * edgeR(a);
    if (t === 'canal' && stream) {
      // The canal quarter sits on the stream, as near the square as it comes.
      const p = stream.pts.reduce((b, q) => (Math.hypot(q.x - C.x, q.z - C.z) < Math.hypot(b.x - C.x, b.z - C.z) ? q : b));
      a = Math.atan2((p.z - C.z) / ZS, p.x - C.x);
      r = Math.hypot(p.x - C.x, (p.z - C.z) / ZS);
    }
    districts.push(district(rng, t, C.x + Math.cos(a) * r, C.z + Math.sin(a) * r * ZS));
  });
  const byType = (t: DistrictType) => districts.find((d) => d.type === t);
  const districtAt = (x: number, z: number, lane: number, s: number): District => {
    if (lane === highLane && s < 52) return districts[0];
    const canal = byType('canal');
    if (canal && inStream(x, z, 14)) return canal;
    let best = districts[1];
    let bd = Infinity;
    for (const d of districts.slice(1)) {
      if (d.type === 'canal') continue;
      const dd = Math.hypot(d.x - x, (d.z - z) / ZS);
      if (dd < bd) [best, bd] = [d, dd];
    }
    return best;
  };
  // The canal quarter's houses line a towpath along the bank.
  const canalD = byType('canal');
  if (stream && canalD) {
    const s = stream;
    const sideToC = Math.sign((s.vertical ? C.x : C.z) - s.at(s.vertical ? C.z : C.x));
    const pts: Pt[] = [];
    for (const p of s.pts) {
      const q = s.vertical ? { x: p.x + sideToC * (s.w / 2 + 2.6), z: p.z } : { x: p.x, z: p.z + sideToC * (s.w / 2 + 2.6) };
      if (rel(q.x, q.z) < 0.88 && Math.hypot(q.x - canalD.x, q.z - canalD.z) < 36) pts.push(q);
    }
    if (pts.length > 12) addLane({ pts, w: 1.8, kind: 'tow' });
  }

  // ---- Special grounds reserved before houses: stables, sleigh yard, ponds, sledding slope ----------
  const spotNear = (x: number, z: number, r: number, tries = 60): Pt | null => {
    for (let k = 0; k < tries; k++) {
      const p = { x: x + rng.range(-1, 1) * (8 + k * 0.4), z: z + rng.range(-1, 1) * (6 + k * 0.3) };
      if (laneGap(p.x, p.z, -1, r + 6) > r + 1.5 && !inPlaza(p.x, p.z, r + 2) && !inStream(p.x, p.z, r + 1.5) && !blockedArea(p.x, p.z, r) && rel(p.x, p.z) < 0.95 && inBounds(p, r + 4))
        return p;
    }
    return null;
  };
  const sd = byType('stables')!;
  const stable = spotNear(sd.x, sd.z, 9);
  if (stable) reserved.push({ ...stable, r: 9.5 });
  const sleighD = byType('craft') ?? sd;
  const sleigh = spotNear(sleighD.x, sleighD.z, 5.5);
  if (sleigh) reserved.push({ x: sleigh.x + 2, z: sleigh.z, r: 6 });
  const ponds: { x: number; z: number; rx: number; rz: number }[] = [];
  for (const d of districts.filter((q) => q.type === 'cottage' || q.type === 'hill' || q.type === 'farm').slice(0, 2)) {
    const big = rng.chance(0.4);
    const rx = big ? rng.range(6, 8) : rng.range(3, 5);
    const p = spotNear(d.x, d.z, rx);
    if (p) {
      ponds.push({ ...p, rx, rz: rx * rng.range(0.5, 0.65) });
      reserved.push({ ...p, r: rx + 1.5 });
    }
  }
  const hill = byType('hill');
  let slope: Pt | null = null;
  if (hill) {
    const a = Math.atan2((hill.z - C.z) / ZS, hill.x - C.x);
    const r = edgeR(a) * 0.98;
    const p = { x: C.x + Math.cos(a) * r, z: C.z + Math.sin(a) * r * ZS };
    if (laneGap(p.x, p.z, -1, 10) > 7 && !inStream(p.x, p.z, 7) && inBounds(p, 10)) {
      slope = p;
      reserved.push({ ...p, r: 8 });
    }
  }

  // ---- Houses: walk every lane, both sides, placing plots that face the lane -------------------------
  const plots: Plot[] = [];
  const plotGrid = new Grid<Plot & { poly: Pt[] }>(10);
  const placed = new Set<string>();
  const clearFor = (poly: Pt[], own: number) => {
    for (const p of [...poly, { x: (poly[0].x + poly[2].x) / 2, z: (poly[0].z + poly[2].z) / 2 }]) {
      if (laneGap(p.x, p.z, -1, 6) < 0.15) return no('lane');
      if (inPlaza(p.x, p.z, 1)) return no('plaza');
      if (inStream(p.x, p.z, 1)) return no('stream');
      if (blockedArea(p.x, p.z, 0.5)) return no('area');
      if (!inBounds(p, 2)) return no('bounds');
    }
    void own;
    return !plotGrid.near(poly[0].x, poly[0].z, 16, (q) => overlap(q.poly, poly)) || no('plot');
  };
  const addPlot = (pl: Plot) => {
    const poly = corners(pl.x, pl.z, pl.w, pl.d, pl.rot, 0.25);
    plots.push(pl);
    plotGrid.add({ ...pl, poly });
    if (isSpecial(pl.kind)) placed.add(pl.kind);
  };
  const gaps: Item[] = [];
  const onPlot = (x: number, z: number, m: number) => plotGrid.near(x, z, 12, (q) => inPoly({ x, z }, corners(q.x, q.z, q.w, q.d, q.rot, m)));
  const placeAlong = (li: number) => {
    const L = lanes[li];
    if (L.kind === 'track') return;
    for (const side of [-1, 1]) {
      if (L.kind === 'tow' && stream) {
        // Only the side away from the water.
        const p = L.pts[Math.floor(L.pts.length / 2)];
        const toward = Math.sign((stream.vertical ? p.x : p.z) - stream.at(stream.vertical ? p.z : p.x));
        const n = heading(L.pts, Math.floor(L.pts.length / 2));
        const nx = -Math.sin(n) * side;
        const nz = Math.cos(n) * side;
        if (Math.sign(stream.vertical ? nx : nz) !== toward) continue;
      }
      let s = rng.range(1, 4);
      let prev: { pl: Plot; front: Pt[] } | null = null;
      while (s < L.pts.length - 2) {
        const i = Math.floor(s);
        const p = L.pts[i];
        const d = districtAt(p.x, p.z, li, s);
        const r = rel(p.x, p.z);
        if (r > 1.02 || inPlaza(p.x, p.z, 3)) {
          s += 3;
          prev = null;
          continue;
        }
        const kind = kindFor(rng, d, placed);
        const sz = isSpecial(kind) ? specialSize(kind as Special) : houseSize(rng, kind as Kind);
        const k = isSpecial(kind) ? 1 : d.scale;
        const w = sz.w * k;
        const dd = sz.d * (isSpecial(kind) ? 1 : Math.min(1.15, k));
        const h = heading(L.pts, i);
        // The lane's normal on this side; the house faces back along it (toward the lane).
        const nx = -Math.sin(h) * side;
        const nz = Math.cos(h) * side;
        const terrace = prev && rng.chance(d.terrace);
        const setback = terrace ? prev!.pl.d / 2 - dd / 2 + d.setback[0] : rng.range(d.setback[0], d.setback[1]);
        let rot = Math.atan2(-nx, -nz);
        let path: Pt | null = { x: p.x + nx * (L.w / 2), z: p.z + nz * (L.w / 2) };
        // We only see fronts that face us: a house that would face away turns its back to the lane;
        // one that would face sideways turns part way round toward us.
        if (Math.cos(rot) < -0.2) (rot = rng.range(-0.15, 0.15)), (path = null);
        else rot = Math.max(-0.95, Math.min(0.95, rot)) + rng.range(-0.06, 0.06);
        if (isSpecial(kind)) rot = 0;
        // How far the (possibly turned) footprint reaches toward the lane decides how far back it sits.
        const ext = Math.abs((w / 2) * (nx * Math.cos(rot) - nz * Math.sin(rot))) + Math.abs((dd / 2) * (nx * Math.sin(rot) + nz * Math.cos(rot)));
        const off = L.w / 2 + setback + ext;
        const x = p.x + nx * off;
        const z = p.z + nz * off;
        const keep = rng.next() < d.density * smoothstep(1.08, 0.85, r) || no('garden');
        const poly = corners(x, z, w, dd, rot, 0.25);
        if (keep && clearFor(poly, li)) {
          const pl: Plot = { x, z, rot, w, d: dd, kind, seed: sub(), district: d, storeys: rng.pick(d.storeys), path, bare: kind === 'cottage' && rng.chance(0.08) };
          addPlot(pl);
          // A garland across the gap to the neighbour, now and then left for elves to hang.
          if (prev && !isSpecial(kind) && !isSpecial(prev.pl.kind)) {
            const fa = corners(prev.pl.x, prev.pl.z, prev.pl.w, prev.pl.d + 0.7, prev.pl.rot);
            const fb = corners(x, z, w, dd + 0.7, rot);
            const [a, b] = [fa[2], fa[3]].flatMap((u) => [fb[2], fb[3]].map((v) => [u, v] as const)).reduce((m, q) => (Math.hypot(q[0].x - q[1].x, q[0].z - q[1].z) < Math.hypot(m[0].x - m[1].x, m[0].z - m[1].z) ? q : m));
            const gap = Math.hypot(a.x - b.x, a.z - b.z);
            if (gap > 1 && gap < 4.5 && rng.chance(0.5)) {
              const it: Item = { kind: rng.chance(0.2) ? 'gap' : 'garland', x: a.x, z: a.z, x2: b.x, z2: b.z, y: prev.pl.storeys * 1.5 - 0.3, y2: pl.storeys * 1.5 - 0.3, seed: sub() };
              (it.kind === 'gap' ? gaps : items).push(it);
            }
          }
          prev = { pl, front: poly };
          // Villages grow backwards too: sometimes a second house stands behind the first, up its own path.
          if (!isSpecial(kind) && d.type !== 'high' && d.type !== 'canal' && rng.chance(0.35)) {
            const k2 = kindFor(rng, d, placed);
            if (!isSpecial(k2)) {
              const s2 = houseSize(rng, k2 as Kind);
              const w2 = s2.w * d.scale;
              const d2 = s2.d * Math.min(1.15, d.scale);
              const back = dd / 2 + rng.range(2, 4) + d2 / 2;
              const along = rng.range(-1.5, 1.5);
              const x2 = x + nx * back + Math.cos(h) * along;
              const z2 = z + nz * back + Math.sin(h) * along;
              const rot2 = path ? Math.max(-0.95, Math.min(0.95, rot + rng.range(-0.35, 0.35))) : rot + rng.range(-0.2, 0.2);
              const poly2 = corners(x2, z2, w2, d2, rot2, 0.25);
              if (rel(x2, z2) < 0.95 && clearFor(poly2, li)) addPlot({ x: x2, z: z2, rot: rot2, w: w2, d: d2, kind: k2, seed: sub(), district: d, storeys: rng.pick(d.storeys), path: null, bare: false });
            }
          }
          s += (w + (terrace ? 0 : rng.range(d.gap[0], d.gap[1]))) * 1.0;
        } else {
          s += keep ? rng.range(0.8, 1.6) : rng.range(3, 6); // a garden is a real gap; a misfit just shuffles on
          prev = null;
        }
      }
    }
  };
  const greens: Area[] = [];
  const branch = (parent: number, depth: number) => {
    const P = lanes[parent].pts;
    const count = Math.max(0, Math.round(((depth === 0 ? rng.range(3.5, 6) : depth === 1 ? rng.range(1.5, 3.5) : rng.range(0, 2)) * P.length) / 36));
    for (let k = 0; k < count; k++) {
      const i = Math.floor(((k + rng.range(0.3, 0.7)) / count) * (P.length - 10)) + 6; // spread along the parent
      const st = P[i];
      // Side lanes find their way out through a gap between the houses already standing.
      if (!st || inPlaza(st.x, st.z, 4) || rel(st.x, st.z) > 0.88) continue;
      const h = heading(P, i) + rng.pick([-1, 1]) * rng.range(0.9, 1.45);
      let joined = false;
      const pts = march(st, h, rng.int(16, 34), (p, s) => {
        if (rel(p.x, p.z) > 0.95 || inPlaza(p.x, p.z, 2)) return true;
        if (s > 5 && laneGap(p.x, p.z, parent, 8) < 5.5) return (joined = true);
        return false;
      });
      if (pts.length < 14) continue;
      const li = addLane({ pts, w: 2.0, kind: 'branch' });
      const end = pts[pts.length - 1];
      if (!joined && rng.chance(0.55) && rel(end.x, end.z) < 0.9 ) greens.push({ x: end.x, z: end.z, r: rng.range(4, 5.5) });
      if (depth < 2) branch(li, depth + 1);
    }
  };
  mains.forEach((m) => branch(m, 0));
  for (const g of greens) reserved.push({ ...g, r: g.r + 0.5 });
  lanes.forEach((_, i) => placeAlong(i)); // houses along every lane, main lanes first
  // Infill: houses tucked into the gaps between lanes, each with a footpath to the nearest lane.
  const target = Math.round(R * 2.8);
  for (let tries = 0; plots.length < target && tries < 3000; tries++) {
    const a = rng.range(0, 6.28);
    const rr = Math.sqrt(rng.next()) * 0.88 * edgeR(a);
    const x = C.x + Math.cos(a) * rr;
    const z = C.z + Math.sin(a) * rr * ZS;
    const g = laneGap(x, z, -1, 14);
    if (g < 4.5 || g > 13 || inPlaza(x, z, 6)) continue;
    let q: Pt | null = null;
    let bd = Infinity;
    lanePts.near(x, z, 14, (p) => {
      const dd = Math.hypot(p.x - x, p.z - z);
      if (dd < bd && lanes[p.lane].kind !== 'track') [bd, q] = [dd, p];
    });
    if (!q) continue;
    const t = q as Pt;
    const d = districtAt(x, z, -1, 99);
    if (d.type === 'farm' && rng.chance(0.6)) continue;
    const kind = kindFor(rng, d, placed);
    if (isSpecial(kind)) continue;
    const sz = houseSize(rng, kind as Kind);
    const w = sz.w * d.scale;
    const dd = sz.d * Math.min(1.15, d.scale);
    let rot = Math.atan2(t.x - x, t.z - z);
    let path: Pt | null = t;
    if (Math.cos(rot) < -0.2) (rot = rng.range(-0.2, 0.2)), (path = null);
    else rot = Math.max(-0.95, Math.min(0.95, rot)) + rng.range(-0.1, 0.1);
    const poly = corners(x, z, w, dd, rot, 0.25);
    if (!clearFor(poly, -1)) continue;
    // The footpath must not run through anyone else's house.
    if (path && [0.3, 0.55, 0.8].some((u) => onPlot(x + (t.x - x) * u, z + (t.z - z) * u, 0.3))) path = null;
    addPlot({ x, z, rot, w, d: dd, kind, seed: sub(), district: d, storeys: rng.pick(d.storeys), path, bare: kind === 'cottage' && rng.chance(0.06) });
  }
  // Bridges wherever a lane crosses the stream.
  if (stream) {
    const s = stream;
    lanes.forEach((l) => {
      for (let i = 1; i < l.pts.length; i++) {
        const side = (p: Pt) => Math.sign((s.vertical ? p.x : p.z) - s.at(s.vertical ? p.z : p.x));
        if (side(l.pts[i]) !== side(l.pts[i - 1])) items.push({ kind: 'bridge', x: l.pts[i].x, z: l.pts[i].z, rot: heading(l.pts, i), s: s.w, seed: sub() });
      }
    });
  }
  items.push(...gaps);

  // ---- Outlying farms beyond the edge, each with a track back to the nearest lane --------------------
  for (let n = rng.int(2, 4), tries = 0; n > 0 && tries < 60; tries++) {
    const a = rng.range(0, 6.28);
    const r = edgeR(a) * rng.range(1.1, 1.32);
    const p = { x: C.x + Math.cos(a) * r, z: C.z + Math.sin(a) * r * ZS };
    if (!inBounds(p, 10) || inStream(p.x, p.z, 8) || laneGap(p.x, p.z, -1, 10) < 6) continue;
    const farmD = district(rng, 'farm', p.x, p.z);
    const barn = { ...houseSize(rng, 'feed') };
    const home = houseSize(rng, 'cottage');
    const hx = p.x - barn.w / 2 - 1.5;
    const bx = p.x + home.w / 2 + 1.5;
    const pa = corners(hx, p.z, home.w, home.d, 0, 0.25);
    const pb = corners(bx, p.z - 0.5, barn.w, barn.d, 0, 0.25);
    if (!clearFor(pa, -1) || !clearFor(pb, -1)) continue;
    addPlot({ x: hx, z: p.z, rot: 0, w: home.w, d: home.d, kind: 'cottage', seed: sub(), district: farmD, storeys: rng.pick([1, 2]), path: null, bare: false });
    addPlot({ x: bx, z: p.z - 0.5, rot: 0, w: barn.w, d: barn.d, kind: 'feed', seed: sub(), district: farmD, storeys: 1, path: null, bare: false });
    for (let k = 0; k < 3; k++) items.push({ kind: 'haystack', x: bx + rng.range(-3, 3), z: p.z + barn.d / 2 + rng.range(2, 4), seed: sub() });
    // The track: from the farmyard toward the nearest lane point, wandering a little.
    let target: Pt | null = null;
    let bd = Infinity;
    lanes.forEach((l) => l.kind !== 'track' && l.pts.forEach((q) => {
      const dd = Math.hypot(q.x - p.x, q.z - p.z);
      if (dd < bd) [bd, target] = [dd, q];
    }));
    if (target && bd < 60) {
      const t = target as Pt;
      const start = { x: p.x, z: p.z + home.d / 2 + 2 };
      const pts: Pt[] = [];
      const n2 = Math.ceil(Math.hypot(t.x - start.x, t.z - start.z));
      const wob = rng.range(0, 6.28);
      for (let k = 0; k <= n2; k++) {
        const u = k / n2;
        const bend = Math.sin(u * Math.PI) * 3 * Math.sin(wob);
        const dx = t.x - start.x;
        const dz = t.z - start.z;
        const l = Math.hypot(dx, dz) || 1;
        pts.push({ x: start.x + dx * u - (dz / l) * bend, z: start.z + dz * u + (dx / l) * bend });
      }
      addLane({ pts, w: 1.6, kind: 'track' });
    }
    n--;
  }

  // ---- Fields: a ring round the edge and a few allotments in the gaps, fenced or walled -----------
  const fields: Field[] = [];
  const fieldOk = (f: Field) => {
    const poly = corners(f.x, f.z, f.w, f.d, f.rot, 1.2);
    const mids = [...poly, { x: f.x, z: f.z }, { x: (poly[0].x + poly[1].x) / 2, z: (poly[0].z + poly[1].z) / 2 }, { x: (poly[2].x + poly[3].x) / 2, z: (poly[2].z + poly[3].z) / 2 }, { x: (poly[1].x + poly[2].x) / 2, z: (poly[1].z + poly[2].z) / 2 }, { x: (poly[0].x + poly[3].x) / 2, z: (poly[0].z + poly[3].z) / 2 }];
    for (const p of mids) if (laneGap(p.x, p.z, -1, 8) < 1 || inStream(p.x, p.z, 1) || blockedArea(p.x, p.z) || inPlaza(p.x, p.z, 2) || !inBounds(p, 3)) return false;
    if (plotGrid.near(f.x, f.z, Math.max(f.w, f.d) + 8, (q) => overlap(q.poly, poly))) return false;
    return !fields.some((g) => overlap(corners(g.x, g.z, g.w, g.d, g.rot, 1), poly));
  };
  const fieldAt = (rMin: number, rMax: number, w: [number, number], d: [number, number], want: number) => {
    for (let tries = 0, made = 0; made < want && tries < want * 40; tries++) {
      const a = rng.range(0, 6.28);
      const r = edgeR(a) * rng.range(rMin, rMax);
      const f: Field = {
        x: C.x + Math.cos(a) * r,
        z: C.z + Math.sin(a) * r * ZS,
        w: rng.range(w[0], w[1]),
        d: rng.range(d[0], d[1]),
        rot: rng.range(-0.3, 0.3),
        kind: rng.pick(['furrow', 'furrow', 'pasture', 'allot']),
        fence: rng.pick(['rail', 'rail', 'stone', 'hedge', null]),
        seed: sub(),
      };
      if (fieldOk(f)) {
        f.fence = hedgy(f.fence, f.seed, 'rail') as Field['fence'];
        fields.push(f);
        reserved.push({ x: f.x, z: f.z, r: Math.hypot(f.w, f.d) / 2 });
        made++;
      }
    }
  };
  fieldAt(1.0, 1.35, [12, 22], [8, 13], rng.int(7, 11));
  fieldAt(0.4, 0.9, [7, 12], [5, 8], rng.int(2, 4));
  for (const f of fields) {
    const fr = new RNG(f.seed);
    if (f.kind === 'pasture') for (let k = 0; k < fr.int(1, 3); k++) items.push({ kind: 'haystack', x: f.x + fr.range(-0.35, 0.35) * f.w, z: f.z + fr.range(-0.3, 0.3) * f.d, seed: sub() });
    if (f.kind === 'furrow' && fr.chance(0.5)) items.push({ kind: 'scarecrow', x: f.x + fr.range(-0.3, 0.3) * f.w, z: f.z + fr.range(-0.2, 0.2) * f.d, seed: sub() });
  }

  // ---- The gate where the road leaves the village, and a signpost ----------------------------------
  {
    const L = lanes[mains[road]].pts;
    const i = L.findIndex((p) => rel(p.x, p.z) > 1.0);
    if (i > 0) {
      const p = L[i];
      const h = heading(L, i);
      items.push({ kind: 'gate', x: p.x, z: p.z, rot: h, s: lanes[mains[road]].w, seed: sub() });
      items.push({ kind: 'sign', x: p.x - Math.sin(h) * 3.2, z: p.z + Math.cos(h) * 3.2, rot: h, seed: sub() });
    }
  }

  // ---- Lamp posts along the lanes inside the village ----------------------------------------------
  lanes.forEach((L, li) => {
    if (L.kind === 'track') return;
    let side = 1;
    for (let s = rng.range(3, 8); s < L.pts.length - 1; s += rng.range(8, 12)) {
      const i = Math.floor(s);
      const p = L.pts[i];
      if (rel(p.x, p.z) > 0.97 || inPlaza(p.x, p.z, 2)) continue;
      const h = heading(L.pts, i);
      side = -side;
      const x = p.x - Math.sin(h) * side * (L.w / 2 + 0.9);
      const z = p.z + Math.cos(h) * side * (L.w / 2 + 0.9);
      if (laneGap(x, z, li, 6) < 0.6 || onPlot(x, z, 0.5) || inStream(x, z, 0.8) || blockedArea(x, z)) continue;
      items.push({ kind: 'lamp', x, z, seed: sub(), s: rng.int(0, 2) });
    }
  });

  // ---- Yards: side fences or hedges, clutter beside houses ---------------------------------------
  for (const pl of plots) {
    if (isSpecial(pl.kind)) continue;
    const pr = new RNG(pl.seed ^ 0x5a5a);
    const t = pl.district.type;
    if (pl.path && (t === 'cottage' || t === 'hill' || t === 'farm' || t === 'stables') && pr.chance(0.55)) {
      // Fences down both sides of the front yard, from the house corners toward the lane.
      const cs = corners(pl.x, pl.z, pl.w + 0.6, pl.d, pl.rot);
      const reach = Math.max(0.8, Math.hypot(pl.path.x - (cs[2].x + cs[3].x) / 2, pl.path.z - (cs[2].z + cs[3].z) / 2) - 0.6);
      const fx = Math.sin(pl.rot);
      const fz = Math.cos(pl.rot);
      const kind = hedgy(t === 'cottage' ? pr.pick(['fence', 'hedge'] as const) : t === 'hill' ? 'hedge' : 'rail', pl.seed) as 'fence' | 'hedge' | 'rail';
      for (const c of [cs[2], cs[3]]) items.push({ kind, x: c.x, z: c.z, x2: c.x + fx * reach, z2: c.z + fz * reach, seed: sub() });
    }
    if (pr.chance(0.35)) {
      const sx = pr.pick([-1, 1]) * (pl.w / 2 + 1.1);
      const sz = pr.range(-pl.d / 2, pl.d / 2);
      const x = pl.x + sx * Math.cos(pl.rot) + sz * Math.sin(pl.rot);
      const z = pl.z - sx * Math.sin(pl.rot) + sz * Math.cos(pl.rot);
      if (laneGap(x, z, -1, 6) > 1 && !onPlot(x, z, 0.6) && !inStream(x, z, 1) && !blockedArea(x, z)) items.push({ kind: 'prop', x, z, seed: sub() });
    }
  }
  for (const g of greens) items.push({ kind: 'well', x: g.x, z: g.z, seed: sub() });

  // ---- Trees: between and behind houses, in groves, thickening beyond the fields --------------------
  const groves: Area[] = [];
  for (let k = 0, n = rng.int(4, 7), tries = 0; k < n && tries < 80; tries++) {
    const a = rng.range(0, 6.28);
    const r = edgeR(a) * rng.range(0.45, 1.3);
    const g = { x: C.x + Math.cos(a) * r, z: C.z + Math.sin(a) * r * ZS, r: rng.range(5, 10) };
    if (inPlaza(g.x, g.z, g.r) || plotGrid.near(g.x, g.z, g.r + 2, (q) => Math.hypot(q.x - g.x, q.z - g.z) < g.r)) continue;
    groves.push(g);
    k++;
  }
  const treeGrid = new Grid<Pt>(4);
  for (let x = bounds.x0 + 1; x < bounds.x1 - 1; x += 2.3)
    for (let z = bounds.z0 + 1; z < bounds.z1 - 1; z += 2.3) {
      const p = { x: x + rng.range(-1, 1), z: z + rng.range(-1, 1) };
      const r = rel(p.x, p.z);
      const grove = groves.some((g) => Math.hypot(g.x - p.x, g.z - p.z) < g.r);
      const nearHouse = plotGrid.near(p.x, p.z, 7, (q) => Math.hypot(q.x - p.x, q.z - p.z) < Math.max(q.w, q.d) / 2 + 4.5);
      const wild = smoothstep(0.35, 0.7, fbm(noise, p.x / 40 + 7, p.z / 40, 3));
      const odds = grove ? 0.75 : r < 0.95 ? (nearHouse ? 0.3 : 0.12) : r < 1.3 ? 0.06 + wild * 0.3 : 0.12 + wild * 0.7;
      if (rng.next() > Math.min(1, odds * woods)) continue;
      if (laneGap(p.x, p.z, -1, 6) < 1.6 || inPlaza(p.x, p.z, 3) || inStream(p.x, p.z, 1.5) || blockedArea(p.x, p.z, 1) || onPlot(p.x, p.z, 1.0)) continue;
      if (fields.some((f) => inPoly(p, corners(f.x, f.z, f.w, f.d, f.rot, 1.2)))) continue;
      if (treeGrid.near(p.x, p.z, 2, (q) => Math.hypot(q.x - p.x, q.z - p.z) < 1.9)) continue;
      treeGrid.add(p);
      items.push({ kind: 'tree', x: p.x, z: p.z, s: r < 0.95 && !grove ? 0.75 : 1, seed: sub() });
    }

  // ---- Index everything by chunk, so a chunk can ask for its own share --------------------------
  const key = (x: number, z: number) => `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
  const bucket = <T extends Pt>(list: T[]) => {
    const m = new Map<string, T[]>();
    for (const t of list) {
      const k = key(t.x, t.z);
      const l = m.get(k);
      if (l) l.push(t);
      else m.set(k, [t]);
    }
    return (cx: number, cz: number) => m.get(`${cx},${cz}`) ?? [];
  };
  return {
    R,
    bounds,
    rel,
    lanes,
    stream,
    districts,
    plots,
    fields,
    ponds,
    greens,
    stable,
    sleigh,
    slope,
    highLane,
    plotsIn: bucket(plots),
    itemsIn: bucket(items),
    inPlaza,
    inStream,
    onPlot,
    laneGap,
    /** Why plots were turned down (a tuning aid). */
    why,
  };
}
