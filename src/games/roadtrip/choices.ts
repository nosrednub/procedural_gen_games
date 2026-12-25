// What the player has chosen of the trip as it is now (the hour, the length of a day, the weather, the season) and of
// the picture (its quality, pixel art). '' is "as it comes", the same as if there were nothing to choose. As in
// looks.ts the address wins when the page loads, and a later choice changes an address that names the same thing and
// otherwise leaves it alone. The picture is remembered on the device; the rest belongs to the trip, and a new visit
// starts fresh. No imports, so anything may use it.

export type Choice = 'time' | 'cycle' | 'weather' | 'season' | 'quality' | 'pixel';
const KEYS: Choice[] = ['time', 'cycle', 'weather', 'season', 'quality', 'pixel'];
/** Kept on the device under these names. */
const KEPT: Partial<Record<Choice, string>> = { quality: 'rt.quality', pixel: 'rt.pixel' };

const now = Object.fromEntries(KEYS.map((k) => [k, ''])) as Record<Choice, string>;
if (typeof location !== 'undefined') {
  const q = new URLSearchParams(location.search);
  for (const k of KEYS) {
    let v = q.get(k);
    // (`?pixel` alone means pixel art; `auto` is the quality left to itself.)
    if (k === 'pixel' && v !== null) v = '1';
    // (An hour, a day or a season that is no number asks for nothing.)
    if (v !== null && (k === 'time' || k === 'cycle' || k === 'season')) v = Number.isNaN(parseFloat(v)) ? '' : String(parseFloat(v));
    if (v === null && KEPT[k])
      try {
        v = localStorage.getItem(KEPT[k]!);
      } catch {}
    now[k] = !v || (k === 'pixel' && v === '0') || (k === 'quality' && v === 'auto') ? '' : v;
  }
}
const subs = new Set<(k: Choice) => void>();

export const choices = {
  get: (k: Choice): string => now[k],
  /** Its number, or nothing when it is left as it comes. */
  num: (k: Choice): number | undefined => (now[k] === '' ? undefined : parseFloat(now[k])),
  /** Choose ('' as it comes): everyone is told, at once. */
  set(k: Choice, v: string): void {
    if (KEPT[k])
      try {
        if (v) localStorage.setItem(KEPT[k]!, v);
        else localStorage.removeItem(KEPT[k]!);
      } catch {}
    const q = new URLSearchParams(location.search);
    if (q.has(k)) {
      if (v) q.set(k, v);
      else q.delete(k);
      history.replaceState(history.state, '', `?${q}${location.hash}`);
    }
    if (v === now[k]) return;
    now[k] = v;
    for (const f of subs) f(k);
  },
  on(f: (k: Choice) => void): void {
    subs.add(f);
  },
  /** An address about to be gone to, given what belongs to the trip (it is not kept anywhere else), and the picture if it names it. */
  keep(q: URLSearchParams): void {
    for (const k of KEYS)
      if (!KEPT[k] || q.has(k)) {
        if (now[k]) q.set(k, now[k]);
        else q.delete(k);
      }
  },
};
