// Hidden things to find over many runs. Each secret is found once, ever, and
// remembered in this browser (localStorage, wrapped in try/catch because it can
// be unavailable). The game-over card shows how many have been found.

export const SECRETS: Record<string, string> = {
  'perfect-slalom': 'Clean sweep: every gate of a slalom',
  glade: 'The hidden glade of lights',
  rainbow: 'Rainbow powder',
  cave: "Through the yeti's cave",
  waterfall: 'Frozen waterfall jump',
  reindeer: 'Ran with the reindeer',
  balloon: 'Caught a balloon',
  fort: 'Smashed a snow fort',
  aurora: 'Midnight aurora',
  cones: 'Pine cone collector (25 in a run)',
  snowflake: 'The golden snowflake',
  waver: 'Someone waving from a peak',
  snowman: 'Snowman bowling',
  'yeti-wall': 'Yeti, meet wall',
  'yeti-picnic': 'The yeti stopped for a picnic',
  roof: 'Jumped a whole lodge',
  'ski-jump': 'Flew off the ski jump',
  spin: 'Spin cycle (a 1080)',
  rail: 'Rail rider (3 seconds)',
  far: 'The long way down (5 km)',
};
export const TOTAL = Object.keys(SECRETS).length;
const KEY = 'powder-run-secrets';

export class Secrets {
  found = new Set<string>();
  /** Found during this run, in order. */
  thisRun: string[] = [];
  /** Called with the name when something new is found. */
  onFind: ((id: string, name: string) => void) | null = null;

  constructor() {
    try {
      for (const id of JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]) if (SECRETS[id]) this.found.add(id);
    } catch {}
  }

  /** Mark a secret found. Returns true only the first time ever. */
  find(id: string): boolean {
    if (!SECRETS[id] || this.thisRun.includes(id)) return false;
    this.thisRun.push(id);
    const first = !this.found.has(id);
    this.found.add(id);
    if (first) {
      try {
        localStorage.setItem(KEY, JSON.stringify([...this.found]));
      } catch {}
    }
    this.onFind?.(id, SECRETS[id]);
    return first;
  }

  newRun(): void {
    this.thisRun.length = 0;
  }
}
