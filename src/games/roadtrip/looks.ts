// What the player has chosen of the child and the car, on the title card (ui-looks.ts): the skin, the
// sleeves and the top's colour, what the hand holds, the car and its paint. '' is "as it comes": what the trip's seed gives, the same as if
// there were nothing to choose. `?skin= ?sleeve= ?cloth= ?hold= ?car= ?paint=` in the address win; otherwise the last choice is
// remembered on the device (as the seat is: side.ts). No imports, so anything may use it.

export type Look = 'skin' | 'sleeve' | 'cloth' | 'hold' | 'car' | 'paint';
/** A choice: its name in the address, its name in words, its colour as drawn in full light (-1: it isn't a colour). */
export type Choice = readonly [id: string, name: string, colour: number];

/**
 * Skin, as it looks in the sun (ink.ts makes the shadows of it). Ten even steps of lightness from very
 * fair to very deep (CIE L* 90 down to 26, about 7 a step), the pinker and the more golden taking turns.
 */
export const SKINS: readonly Choice[] = [
  ['1', 'Very fair, rosy', 0xf8ddd5],
  ['2', 'Fair, golden', 0xe8caae],
  ['3', 'Light, rosy', 0xe2b09f],
  ['4', 'Light, golden', 0xd09f76],
  ['5', 'Medium, rosy', 0xc38a68],
  ['6', 'Medium, golden', 0xa87a50],
  ['7', 'Brown, rosy', 0x9b6046],
  ['8', 'Brown, golden', 0x825737],
  ['9', 'Deep brown, warm', 0x6a4433],
  ['10', 'Very deep brown', 0x523a2d],
];
/** The top (hand3d.ts wear; the order is hand3d-mat.ts `uKind`'s). */
export const SLEEVES: readonly Choice[] = [
  ['tee', 'T-shirt', -1],
  ['long', 'Long sleeves', -1],
  ['striped', 'Striped', -1],
  ['jumper', 'Knitted jumper', -1],
  ['jacket', 'Rain jacket', -1],
];
/** Tops' colours: the seed's own six (hand3d.ts SLEEVE), and more. */
export const CLOTHS: readonly Choice[] = [
  ['blue', 'Blue', 0x4a7ab0],
  ['coral', 'Coral', 0xd86a5a],
  ['yellow', 'Yellow', 0xe8d06a],
  ['green', 'Green', 0x6aa07a],
  ['cream', 'Cream', 0xe8e4dc],
  ['violet', 'Violet', 0x8a6ab0],
  ['orange', 'Orange', 0xe0923e],
  ['red', 'Red', 0xb23a38],
  ['pink', 'Pink', 0xe6a4b4],
  ['navy', 'Navy', 0x34456e],
];
/** What the child holds out of the window (held.ts); '' is an empty hand. */
export const HOLDS: readonly Choice[] = [
  ['pinwheel', 'Pinwheel', -1],
  ['ribbon', 'Ribbon', -1],
  ['bubbles', 'Bubbles', -1],
];
/** The car (cars.ts): the first is what every seed has had. */
export const CARS: readonly Choice[] = [
  ['wagon', 'Family wagon', -1],
  ['round', 'Little round car', -1],
  ['camper', 'Camper van', -1],
];
/** The car's paint: the seed's own five (car.ts), and more. */
export const PAINTS: readonly Choice[] = [
  ['red', 'Dark red', 0x8a2a2a],
  ['blue', 'Blue', 0x2e4a6a],
  ['green', 'Green', 0x4a6a3a],
  ['sand', 'Sand', 0xc8c0b0],
  ['violet', 'Violet', 0x6a5a8a],
  ['yellow', 'Yellow', 0xd9a227],
  ['orange', 'Orange', 0xc2571f],
  ['sky', 'Sky blue', 0x6fa9c4],
  ['mint', 'Mint', 0x86bfa2],
  ['black', 'Charcoal', 0x33363d],
];
export const LOOKS: Record<Look, readonly Choice[]> = { skin: SKINS, sleeve: SLEEVES, cloth: CLOTHS, hold: HOLDS, car: CARS, paint: PAINTS };
const KEYS = Object.keys(LOOKS) as Look[];
const is = (k: Look, v: string | null): v is string => v !== null && LOOKS[k].some((c) => c[0] === v);

const now = Object.fromEntries(KEYS.map((k) => [k, ''])) as Record<Look, string>;
if (typeof location !== 'undefined') {
  const q = new URLSearchParams(location.search);
  for (const k of KEYS) {
    let v = q.get(k);
    if (!is(k, v))
      try {
        v = localStorage.getItem(`rt.${k}`);
      } catch {}
    if (is(k, v)) now[k] = v;
  }
}
const subs = new Set<(k: Look) => void>();

export const looks = {
  /** The choice made ('' as it comes). */
  get: (k: Look): string => now[k],
  /** Its colour, or `comes` when it is left as it comes. */
  colour: (k: Look, comes: number): number => LOOKS[k].find((c) => c[0] === now[k])?.[2] ?? comes,
  /** Choose (''  as it comes): remembered, and everyone told. */
  set(k: Look, v: string): void {
    try {
      if (v) localStorage.setItem(`rt.${k}`, v);
      else localStorage.removeItem(`rt.${k}`);
    } catch {}
    // (An address that names one would win over this choice the next time the page loads.)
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
  on(f: (k: Look) => void): void {
    subs.add(f);
  },
  /** An address about to be gone to, brought in step with what was chosen since the page loaded. */
  keep(q: URLSearchParams): void {
    for (const k of KEYS)
      if (q.has(k)) {
        if (now[k]) q.set(k, now[k]);
        else q.delete(k);
      }
  },
};

/**
 * The arm's and the legs' `uSkin` (linear, r g b) for a skin that is `hex` in the sun: ink.ts skinTones
 * draws the lit tone as the display colour to the power 0.72, so this undoes both.
 */
export function skinLinear(hex: number): [number, number, number] {
  const c = (shift: number) => {
    const d = (((hex >> shift) & 255) / 255) ** (1 / 0.72);
    return d <= 0.04045 ? d / 12.92 : ((d + 0.055) / 1.055) ** 2.4;
  };
  return [c(16), c(8), c(0)];
}
