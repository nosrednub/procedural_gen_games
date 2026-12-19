// Road Trip's achievements, as data. Each one watches a stat (ui-store.ts keeps the stats,
// ui.ts feeds them from progress events and from watching the drive) and unlocks when
// the stat reaches its goal. Add one here and it appears in the tablet's badge grid.

import type { Biome } from './route';

export type Stat =
  /** Metres driven this trip (ride or play). */
  | 'tripM'
  /** Metres driven, all trips together. */
  | 'lifeM'
  /** The longest single "Tracing the wires" run, in metres. */
  | 'wireBest'
  /** Fence posts plucked, all trips. */
  | 'posts'
  /** Animals waved at, all trips. */
  | 'waves'
  /** Bridges crossed, all trips. */
  | 'bridges'
  /** Different landscapes seen, all trips. */
  | 'biomes'
  /** 1 once a trip has gone from full night through to morning. */
  | 'throughNight'
  /** Sunrises seen, all trips. */
  | 'sunrises'
  /** 1 once you've driven while it snows (or through snow lying deep). */
  | 'snow';

export type IconName =
  | 'road' | 'flag' | 'wire' | 'post' | 'wave' | 'bridge' | 'map' | 'moon' | 'sunrise' | 'snow';

export interface AchievementDef {
  id: string;
  title: string;
  text: string;
  icon: IconName;
  stat: Stat;
  goal: number;
  /** How to show progress toward it on a locked badge. */
  unit?: 'km' | 'm' | '';
}

/** Every landscape the road can pass through, with the journal's name for it. Typed against
 *  route.ts's Biome, so a new landscape there fails the type check here until it's named. */
export const BIOME_NAMES: Record<Biome, string> = {
  farm: 'Farmland',
  pasture: 'Pasture',
  meadow: 'Meadow',
  prairie: 'Prairie',
  forest: 'Forest',
  pine: 'Pine woods',
  birch: 'Birch woods',
  lake: 'Lakeside',
  wetland: 'Wetland',
  coast: 'Coast',
  desert: 'Desert',
  canyon: 'Canyon',
  mountain: 'Mountain pass',
  vineyard: 'Vineyards',
  paddy: 'Rice terraces',
  bamboo: 'Bamboo grove',
};
export const BIOMES = Object.keys(BIOME_NAMES) as Biome[];

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first-km', title: 'Are we there yet?', text: 'Drive your first kilometre', icon: 'road', stat: 'tripM', goal: 1000, unit: 'km' },
  { id: 'hundred-km', title: 'The long way round', text: 'Drive 100 km, all trips together', icon: 'flag', stat: 'lifeM', goal: 100000, unit: 'km' },
  { id: 'wire-500', title: 'Tightrope fingers', text: 'Ride a power line for 500 m', icon: 'wire', stat: 'wireBest', goal: 500, unit: 'm' },
  { id: 'posts-20', title: 'Picket plucker', text: 'Pluck 20 fence posts', icon: 'post', stat: 'posts', goal: 20 },
  { id: 'waves-10', title: 'Hello, cows!', text: 'Wave at 10 animals', icon: 'wave', stat: 'waves', goal: 10 },
  { id: 'bridges-5', title: 'Over the river', text: 'Cross 5 bridges', icon: 'bridge', stat: 'bridges', goal: 5 },
  { id: 'all-biomes', title: 'Seen it all', text: 'See every kind of landscape', icon: 'map', stat: 'biomes', goal: BIOMES.length },
  { id: 'night-drive', title: 'Night owl', text: 'Stay up through the whole night', icon: 'moon', stat: 'throughNight', goal: 1 },
  { id: 'sunrise', title: 'Early bird', text: 'Watch the sun come up', icon: 'sunrise', stat: 'sunrises', goal: 1 },
  { id: 'snow', title: 'Snow day', text: 'Drive while it snows', icon: 'snow', stat: 'snow', goal: 1 },
];
