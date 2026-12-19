// Which kind of bridge a crossing gets: seeded by the crossing, chosen to suit its
// size (a creek gets a stone arch or a slab, a wide river a suspension or a viaduct).
// The driving reads it too (some bridges are narrow and old: slow over them).
import { RNG, hash3 } from '../../engine/rng';
import type { Crossing, Route } from './route';
import type { Style } from './crossings-lib';
import { SMALL } from './crossings-small';
import { TRUSS } from './crossings-truss';
import { SPAN } from './crossings-span';
import { CABLE } from './crossings-cable';

const [stoneArch, slab, trestle, culvert] = SMALL;

const TABLE: Record<Crossing['size'], [Style, number][]> = {
  creek: [[stoneArch, 3], [slab, 3], [trestle, 2], [culvert, 2]],
  river: [[TRUSS.pony, 3], [TRUSS.through, 3], [SPAN.concreteArch, 2], [SPAN.girder, 3]],
  wide: [[TRUSS.through, 2], [CABLE.suspension, 2], [SPAN.viaduct, 2], [CABLE.stayed, 2]],
};

/** ?bridge=<style name> (spaces as dashes) forces one style everywhere, for looking at it. */
const FORCE = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('bridge');
const ALL = [...Object.values(TABLE).flat().map(([s]) => s)];
const cache = new Map<number, Style>();
export function styleOf(route: Route, i: number): Style {
  const key = route.seed * 131 + i;
  let st = cache.get(key);
  if (st) return st;
  const c = route.crossings[i];
  const forced = FORCE && ALL.find((s) => s.name.replace(/ /g, '-') === FORCE);
  if (forced) return forced;
  const list = TABLE[c.size];
  const rng = new RNG(hash3(route.seed, i, 9137));
  let w = rng.next() * list.reduce((a, [, k]) => a + k, 0);
  st = list[list.length - 1][0];
  for (const [s, k] of list) {
    if ((w -= k) < 0) {
      st = s;
      break;
    }
  }
  cache.set(key, st);
  return st;
}
