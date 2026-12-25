// Every option the page's address can carry, in one list: which are a player's, and where each is found on
// the tablet and the title card; and which are only for testing, and stay out of the menus. A test
// (tests/roadtrip-tablet.spec.ts) reads the source for options and fails if one is missing here, or is a
// player's and has no control on the tablet: nothing can be hidden in the address again.
// A new option: a line here, and (a player's) its control on the tablet, marked data-opt="its name".

/** The tablet's pages with choices on them (ui-tablet.ts). */
export type OptionPage = 'you' | 'trip' | 'settings';
export interface Option {
  name: string;
  /** What it is, in a few words. */
  what: string;
  /** Where a player finds it on the tablet. Without one it is for testing. */
  tablet?: OptionPage;
  /** It is on the title card too. */
  card?: true;
}

export const OPTIONS: readonly Option[] = [
  // The child, the seat and the car: remembered on the device.
  { name: 'side', what: 'the seat: right or left', tablet: 'you', card: true },
  { name: 'skin', what: "the child's skin", tablet: 'you', card: true },
  { name: 'sleeve', what: 'the top', tablet: 'you', card: true },
  { name: 'cloth', what: "the top's colour", tablet: 'you', card: true },
  { name: 'hold', what: 'the thing held out of the window', tablet: 'you', card: true },
  { name: 'car', what: 'which car', tablet: 'you', card: true },
  { name: 'paint', what: "the car's paint", tablet: 'you', card: true },
  // The trip as it is now: at once, for this trip only.
  { name: 'time', what: 'the hour, held (0..1)', tablet: 'trip', card: true },
  { name: 'cycle', what: 'the length of a day (seconds)', tablet: 'trip' },
  { name: 'weather', what: 'the weather, held', tablet: 'trip', card: true },
  { name: 'season', what: 'the time of year, held (0..4)', tablet: 'trip', card: true },
  // A new trip.
  { name: 'trip', what: 'a special trip', tablet: 'trip', card: true },
  { name: 'biome', what: 'the landscape it starts in', tablet: 'trip', card: true },
  { name: 'region', what: 'the part of the world', tablet: 'trip', card: true },
  { name: 'town', what: 'more towns', tablet: 'trip' },
  { name: 'train', what: 'more railways', tablet: 'trip' },
  { name: 'tunnel', what: 'more tunnels', tablet: 'trip' },
  { name: 'seed', what: "this trip's number: the same number, the same world", tablet: 'trip' },
  // The picture: remembered on the device.
  { name: 'pixel', what: 'pixel art instead of full resolution', tablet: 'settings' },
  { name: 'quality', what: 'how finely the picture is drawn', tablet: 'settings' },
  // For testing.
  { name: 'bridge', what: 'every bridge of one style' },
  { name: 'sight', what: 'one kind of roadside sight everywhere' },
  { name: 'nosights', what: 'no roadside sights' },
  { name: 's', what: 'start this far along the road (metres)' },
  { name: 'px', what: 'screen pixels to an art pixel' },
  { name: 'manual', what: 'the page draws only when stepped' },
  { name: 'silent', what: 'no sound at all' },
  { name: 'sound', what: 'sound on the development server' },
  { name: 'autoplay', what: 'skip the title card' },
  { name: 'boxes', what: "the car's inside as plain boxes" },
  { name: 'carbody', what: 'the car alone, to look at' },
  { name: 'camstats', what: "the camera hand's speed in numbers" },
];

/** A choice in a row: what the address says for it, and its name ('' is as it comes). */
export type Chip = readonly [value: string, name: string];
export const TIMES: readonly Chip[] = [['', 'As it comes'], ['0.93', 'Sunrise'], ['0.02', 'Morning'], ['0.12', 'Midday'], ['0.345', 'Sunset'], ['0.6', 'Night']];
export const DAYS: readonly Chip[] = [['', 'Half an hour'], ['300', '5 minutes'], ['900', '15 minutes'], ['3600', 'An hour']];
export const SEASONS: readonly Chip[] = [['', 'As it comes'], ['0', 'Spring'], ['1', 'Summer'], ['2', 'Autumn'], ['3', 'Winter']];
export const WEATHERS: readonly Chip[] = [['', 'As it comes'], ['clear', 'Clear'], ['overcast', 'Cloudy'], ['lightrain', 'Light rain'], ['heavyrain', 'Heavy rain'], ['storm', 'Storm'], ['fog', 'Fog'], ['snow', 'Snow']];
export const QUALITIES: readonly Chip[] = [['', 'Automatic'], ['high', 'High'], ['med', 'Medium'], ['low', 'Low']];
export const PICTURES: readonly Chip[] = [['', 'Full resolution'], ['1', 'Pixel art']];

/** Weathers the address may name that have no chip of their own, and the chip nearest to each. */
const NEAR: Record<string, string> = { fair: 'clear', clearing: 'clear', drizzle: 'lightrain', rain: 'heavyrain', blizzard: 'snow' };
/** The choice to show for what the address said, which may be anything between two of them (an hour, a season). */
export function nearest(row: readonly Chip[], value: string, round = 0): string {
  if (!value || row.some(([v]) => v === value)) return value;
  if (NEAR[value]) return NEAR[value];
  const n = parseFloat(value);
  if (Number.isNaN(n)) return '';
  const far = (v: string) => (round ? Math.abs(((((n - +v) % round) + round * 1.5) % round) - round / 2) : Math.abs(n - +v));
  return row.reduce((a, [v]) => (v && (!a || far(v) < far(a)) ? v : a), '');
}
