// Regions: the journey. A long drive crosses whole parts of the world, one after
// another: the American West (prairie, desert, red-rock canyon, a mountain pass),
// the Alps, the Mediterranean, the rice country of southern China... Each region is
// a sequence of related landscapes. The drive keeps changing what you see: the
// next landscape always looks different from the last (open fields, woods,
// water, dry country, the high mountains), and every few landscapes there is a
// strong change (water, desert or canyon, a mountain pass). When a region has no
// such change left, the next region is chosen for one, favouring landscapes not
// seen for a while, so every landscape turns up within a reasonable drive.
import { RNG } from '../../engine/rng';
import type { Biome } from './route';

export interface Region {
  name: string;
  /** Landscapes in order. A `?` suffix (in `maybe`) marks ones that are sometimes skipped. */
  seq: Biome[];
  /** Indices into seq that may be skipped. */
  maybe?: number[];
}

export const REGIONS: Region[] = [
  { name: 'American West', seq: ['prairie', 'desert', 'canyon', 'desert', 'mountain', 'pine'], maybe: [3] },
  { name: 'Midwest', seq: ['farm', 'prairie', 'farm', 'wetland', 'lake'], maybe: [2] },
  { name: 'New England', seq: ['forest', 'birch', 'lake', 'pasture', 'coast'], maybe: [3] },
  { name: 'Pacific Northwest', seq: ['pine', 'lake', 'mountain', 'pine', 'coast'], maybe: [3] },
  { name: 'Alps', seq: ['meadow', 'pasture', 'pine', 'mountain', 'lake'], maybe: [1] },
  { name: 'Mediterranean', seq: ['vineyard', 'coast', 'vineyard', 'farm'], maybe: [3] },
  { name: 'Wine country', seq: ['farm', 'vineyard', 'meadow', 'forest'], maybe: [3] },
  { name: 'Scandinavia', seq: ['birch', 'lake', 'pine', 'coast', 'wetland'], maybe: [4] },
  { name: 'Southern China', seq: ['paddy', 'bamboo', 'paddy', 'wetland', 'mountain'], maybe: [2, 3] },
  { name: 'Tibetan plateau', seq: ['prairie', 'mountain', 'desert', 'paddy', 'bamboo'], maybe: [3] },
  { name: 'Southwest', seq: ['desert', 'canyon', 'mountain', 'pine'], maybe: [] },
];

/** Landscapes where the road runs at the water line (lakes, the sea, marsh, paddies). */
export const LOW: ReadonlySet<Biome> = new Set<Biome>(['lake', 'wetland', 'paddy']);

/** How a landscape reads from the back seat: the kind of change you notice. */
export type Look = 'fields' | 'woods' | 'water' | 'dry' | 'high';
export const LOOK: Record<Biome, Look> = {
  farm: 'fields', pasture: 'fields', meadow: 'fields', prairie: 'fields', vineyard: 'fields', paddy: 'fields',
  forest: 'woods', pine: 'woods', birch: 'woods', bamboo: 'woods',
  lake: 'water', wetland: 'water', coast: 'water',
  desert: 'dry', canyon: 'dry',
  mountain: 'high',
};
/** The looks that make a strong change after green country. */
const STRONG: ReadonlySet<Look> = new Set<Look>(['water', 'dry', 'high']);
/** At most this many landscapes in a row without a strong one. */
const MAX_MILD = 2;

type Item = { biome: Biome; region: string };

/**
 * An endless stream of landscapes, region after region. `start` (a landscape's
 * name, from `?biome=`) begins the drive there, inside a region that has it.
 * The queue only ever grows at its end (the road ahead is planned from peek()).
 */
export class Journey {
  private queue: Item[] = [];
  /** Stretches since each landscape was last queued. */
  private since = new Map<Biome, number>();
  /** Regions since each was last used. */
  private regionSince = new Map<string, number>();
  private count = 0;
  /** The region being crossed and the next place in its sequence. */
  private cur: Region | null = null;
  private k = 0;
  /** The tail of the queue: its landscape, how many mild ones in a row, how many of the same look. */
  private tail: Biome | null = null;
  private mild = 0;
  private same = 0;

  constructor(private rng: RNG, start?: Biome | null, region?: string | null) {
    const byName = region ? REGIONS.find((r) => r.name.toLowerCase().replace(/\s+/g, '') === region.toLowerCase().replace(/[\s_-]+/g, '')) : undefined;
    if (start) {
      const options = REGIONS.filter((r) => r.seq.includes(start) && (!byName || r === byName));
      const reg = options.length ? rng.pick(options) : byName ?? REGIONS[0];
      this.enter(reg, Math.max(0, reg.seq.indexOf(start)), start);
    } else if (byName) this.enter(byName, 0, byName.seq[0]);
    else {
      // Begin somewhere gentle: a region that opens on farmland, fields or woods.
      const gentle = REGIONS.filter((r) => ['farm', 'meadow', 'pasture', 'forest', 'vineyard', 'prairie'].includes(r.seq[0]));
      const reg = rng.pick(gentle);
      this.enter(reg, 0, reg.seq[0]);
    }
  }

  /** The landscape k after the next, without taking it. */
  peek(k = 0): Item {
    while (this.queue.length <= k) this.next();
    return this.queue[k];
  }

  take(): Item {
    this.peek(0);
    const q = this.queue.shift()!;
    this.count++;
    for (const [b, n] of this.since) this.since.set(b, n + 1);
    this.since.set(q.biome, 0);
    return q;
  }

  /** Would `b` make a good next landscape after the tail? */
  private fits(b: Biome): boolean {
    const t = this.tail;
    if (!t) return true;
    if (b === t) return false;
    const look = LOOK[b];
    const strong = STRONG.has(look);
    // Too long in gentle country: only a strong change will do.
    if (this.mild >= MAX_MILD && !strong) return false;
    // A new look each time; two strong ones of a kind may follow (desert into canyon, lake to coast), not three.
    if (look === LOOK[t]) return strong && this.same < 2;
    return true;
  }

  private add(b: Biome, reg: Region): void {
    const same = this.tail !== null && LOOK[b] === LOOK[this.tail];
    this.same = same ? this.same + 1 : 1;
    this.mild = STRONG.has(LOOK[b]) ? 0 : this.mild + 1;
    this.tail = b;
    this.queue.push({ biome: b, region: reg.name });
  }

  private enter(reg: Region, k: number, b: Biome): void {
    for (const [n, v] of this.regionSince) this.regionSince.set(n, v + 1);
    this.regionSince.set(reg.name, 0);
    this.cur = reg;
    this.k = k + 1;
    this.add(b, reg);
  }

  /** Queue one more landscape: further on in this region if one fits, else into the region that changes the view most. */
  private next(): void {
    const reg = this.cur;
    if (reg) {
      for (let k = this.k; k < reg.seq.length; k++) {
        const b = reg.seq[k];
        if (reg.maybe?.includes(k) && this.rng.chance(0.4)) continue;
        if (!this.fits(b)) continue;
        this.k = k + 1;
        this.add(b, reg);
        return;
      }
    }
    const queued = new Set(this.queue.map((q) => q.biome));
    const unseen = (b: Biome) => (queued.has(b) ? 0 : this.since.get(b) ?? 40 + this.count);
    let best: [Region, number] | null = null;
    let bestScore = -Infinity;
    for (const r of REGIONS) {
      if (r === reg) continue;
      const away = Math.min(12, this.regionSince.get(r.name) ?? 12);
      r.seq.forEach((b, k) => {
        if (!this.fits(b)) return;
        // The landscape gone longest unseen, in a region not crossed for a while; entering near its start reads better.
        const score = Math.min(80, unseen(b)) * 1.5 + away * 3 - k * 4 + this.rng.range(0, 12);
        if (score > bestScore) (bestScore = score), (best = [r, k]);
      });
    }
    if (best) {
      const [r, k] = best as [Region, number];
      this.enter(r, k, r.seq[k]);
      return;
    }
    // Nothing fits (shouldn't happen): anything but the same again.
    const r = REGIONS.find((q) => q !== reg && q.seq[0] !== this.tail) ?? REGIONS[0];
    this.enter(r, 0, r.seq[0]);
  }
}
