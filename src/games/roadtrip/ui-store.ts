// What the tablet remembers between trips: stats, earned badges and the journal, in
// localStorage under road-trip-* keys.

import type { Stat } from './ui-achievements';

const KEY = 'road-trip-progress-v1';

export interface JournalEntry {
  id: string;
  title: string;
  /** How many trips it has been seen on. */
  n: number;
  /** When first seen (ms since epoch). */
  first: number;
}

export interface Saved {
  stats: Partial<Record<Stat, number>>;
  /** Achievement id -> when earned. */
  earned: Record<string, number>;
  journal: Record<string, JournalEntry>;
}

function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null;
    if (s && s.stats && s.earned && s.journal) return s;
  } catch {}
  return { stats: {}, earned: {}, journal: {} };
}

export const store = {
  data: load(),
  dirty: false,
  stat(k: Stat): number {
    return this.data.stats[k] ?? 0;
  },
  add(k: Stat, n: number): void {
    this.data.stats[k] = this.stat(k) + n;
    this.dirty = true;
  },
  max(k: Stat, n: number): void {
    if (n > this.stat(k)) {
      this.data.stats[k] = n;
      this.dirty = true;
    }
  },
  set(k: Stat, n: number): void {
    this.data.stats[k] = n;
    this.dirty = true;
  },
  /** Note something seen this trip. Returns true the first time ever. */
  see(id: string, title: string, firstThisTrip: boolean): boolean {
    const j = this.data.journal[id];
    if (j) {
      if (firstThisTrip) {
        j.n++;
        j.title = title;
        this.dirty = true;
      }
      return false;
    }
    this.data.journal[id] = { id, title, n: 1, first: Date.now() };
    this.dirty = true;
    return true;
  },
  save(): void {
    if (!this.dirty) return;
    this.dirty = false;
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {}
  },
};
