// The game's news: score and what just happened. Gameplay (score.ts, main.ts)
// writes here; the interface (ui.ts) listens and decides what to show, briefly.
// Neither imports the other.

export type GameEvent =
  /** A short note that pops up and fades: "Fence post plucked", "+12". */
  | { kind: 'toast'; text: string; sub?: string; at?: [number, number] }
  /** An ongoing objective with progress: "Tracing the wires" 320 / 500 (m). */
  | { kind: 'objective'; id: string; title: string; value: number; goal: number; unit?: string; done?: boolean }
  /** A key prompt for an action available right now: "Glide", key "A"; `off` hides it. */
  | { kind: 'prompt'; id: string; key: string; label: string; off?: boolean }
  /** A combo or streak: "Wind Riding", x18. */
  | { kind: 'combo'; name: string; n: number }
  /** An achievement unlocked (kept in the tablet's list). */
  | { kind: 'achievement'; id: string; title: string; text?: string }
  /** Something seen along the way, for the journal (a landscape, an animal, a bridge type). */
  | { kind: 'seen'; id: string; title: string };

type Listener = (e: GameEvent) => void;
const listeners: Listener[] = [];

export const progress = {
  score: 0,
  best: 0,
  streak: 0,
  /** Metres driven this trip. */
  distance: 0,
  mode: 'title' as 'title' | 'ride' | 'play',
  emit(e: GameEvent): void {
    for (const f of listeners) f(e);
  },
  on(f: Listener): () => void {
    listeners.push(f);
    return () => listeners.splice(listeners.indexOf(f), 1);
  },
};
