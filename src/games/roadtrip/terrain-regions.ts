// Regions: the journey. A long drive crosses whole parts of the world, one after
// another: the American West (prairie, desert, red-rock canyon, a mountain pass),
// the Alps, the Mediterranean, the rice country of southern China... Each region is
// a sequence of related landscapes; which region comes next is chosen from the
// seed, favouring landscapes not seen for a while, so every landscape turns up
// within a reasonable drive.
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

/**
 * An endless stream of landscapes, region after region. `start` (a landscape's
 * name, from `?biome=`) begins the drive there, inside a region that has it.
 */
export class Journey {
  private queue: { biome: Biome; region: string }[] = [];
  /** Stretches since each landscape was last queued. */
  private since = new Map<Biome, number>();
  private count = 0;
  private last: Biome | null = null;

  constructor(private rng: RNG, start?: Biome | null, region?: string | null) {
    const byName = region ? REGIONS.find((r) => r.name.toLowerCase().replace(/\s+/g, '') === region.toLowerCase().replace(/[\s_-]+/g, '')) : undefined;
    if (start) {
      const options = REGIONS.filter((r) => r.seq.includes(start) && (!byName || r === byName));
      const reg = options.length ? rng.pick(options) : byName ?? REGIONS[0];
      const k = Math.max(0, reg.seq.indexOf(start));
      this.queue.push({ biome: start, region: reg.name });
      this.push(reg, k + 1);
    } else if (byName) this.push(byName, 0);
    else {
      // Begin somewhere gentle: a region that opens on farmland, fields or woods.
      const gentle = REGIONS.filter((r) => ['farm', 'meadow', 'pasture', 'forest', 'vineyard', 'prairie'].includes(r.seq[0]));
      this.push(rng.pick(gentle), 0);
    }
  }

  /** The landscape after next, without taking it. */
  peek(k = 0): { biome: Biome; region: string } {
    while (this.queue.length <= k) this.next();
    return this.queue[k];
  }

  take(): { biome: Biome; region: string } {
    this.peek(0);
    const q = this.queue.shift()!;
    this.count++;
    for (const [b, n] of this.since) this.since.set(b, n + 1);
    this.since.set(q.biome, 0);
    return q;
  }

  private push(reg: Region, from: number): void {
    for (let k = from; k < reg.seq.length; k++) {
      const b = reg.seq[k];
      if (reg.maybe?.includes(k) && this.rng.chance(0.4)) continue;
      const prev = this.queue.length ? this.queue[this.queue.length - 1].biome : this.last;
      if (b === prev) continue;
      this.queue.push({ biome: b, region: reg.name });
    }
    this.last = this.queue.length ? this.queue[this.queue.length - 1].biome : this.last;
  }

  /** Choose the next region: the one whose landscapes have gone longest unseen (with a little chance). */
  private next(): void {
    const tail = this.queue.length ? this.queue[this.queue.length - 1].biome : this.last;
    const queued = new Set(this.queue.map((q) => q.biome));
    const unseen = (b: Biome) => (queued.has(b) ? 0 : this.since.get(b) ?? 40 + this.count);
    let best: Region = REGIONS[0];
    let bestScore = -Infinity;
    for (const reg of REGIONS) {
      // Favour the region with the landscape gone longest unseen, then the freshest overall.
      const stale = Math.max(...reg.seq.map((b) => Math.min(80, unseen(b))));
      const fresh = reg.seq.reduce((a, b) => a + Math.min(60, unseen(b)), 0) / reg.seq.length;
      const score = stale * 1.5 + fresh + this.rng.range(0, 12) - (reg.seq[0] === tail ? 30 : 0);
      if (score > bestScore) (bestScore = score), (best = reg);
    }
    this.push(best, 0);
  }
}
