// The title card's start choices: where to start (the part of the world, the landscape), the season, the weather
// and the time of day. A choice reloads the page with ?region= ?biome= ?season= ?weather= ?time= (the route
// and the sky read them when they are built), and the card is waiting again, showing the choice. Ride along and
// Play then begin in it. The card always waits: ?play is dropped when a choice is made.

import { mountPrefs } from './ui-prefs';
import { mountCam } from './ui-cam';
import { BIOMES, BIOME_NAMES } from './ui-achievements';
import { TRIPS, tripChosen } from './trips';
import { side, type Side } from './side';
import { looks } from './looks';
import { choices, type Choice } from './choices';
import { TIMES, SEASONS, WEATHERS, nearest, type Chip } from './options';
import { REGIONS } from './terrain-regions';
import type { Biome } from './route';
import { mountLooks } from './ui-looks';

/** An address about to be gone to, brought in step with what was chosen since the page loaded: the seat, the looks, the trip as it is. */
export function carry(q: URLSearchParams): void {
  if (q.has('side')) q.set('side', side.now);
  looks.keep(q);
  choices.keep(q);
}

const slug = (name: string) => name.toLowerCase().replace(/[\s_-]+/g, '-');
/** The landscapes a part of the world has. */
const landscapes = (region: string): Biome[] => [...new Set(REGIONS.find((r) => slug(r.name) === slug(region))?.seq ?? BIOMES)];

export function installStart(): void {
  const host = document.getElementById('start');
  if (!host || host.childElementCount) return;
  const q = new URLSearchParams(location.search);
  const choose = (key: string, value: string, current: string) => {
    if (value === current) return;
    // (The side, the looks and the trip itself may have been changed, here or on the tablet, since the page loaded.)
    carry(q);
    if (value) q.set(key, value);
    else q.delete(key);
    // (A landscape that part of the world hasn't got is let go of.)
    if (key === 'region' && value && !landscapes(value).some((b) => b === q.get('biome'))) q.delete('biome');
    q.delete('play');
    location.search = `?${q}`;
  };
  const row = (title: string, options: readonly Chip[], current: () => string, pick: (v: string) => void) => {
    const r = document.createElement('div');
    r.className = 'srow';
    const h = document.createElement('span');
    h.textContent = title;
    r.appendChild(h);
    const c = document.createElement('div');
    c.className = 'chips';
    const bs = options.map(([v, label]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('click', () => pick(v));
      c.appendChild(b);
      return [v, b] as const;
    });
    const draw = () => bs.forEach(([v, b]) => ((b.className = v === current() ? 'on' : ''), b.setAttribute('aria-pressed', String(v === current()))));
    draw();
    r.appendChild(c);
    host.appendChild(r);
    return draw;
  };
  /** A row whose choice is in the address, and reloads the page. */
  const asked = (title: string, key: string, options: readonly Chip[], current: string) => row(title, options, () => current, (v) => choose(key, v, current));
  /** The same for what the tablet changes too, as the ride goes on (choices.ts): it shows what is chosen now. (An address may name any hour or season: the nearest is shown.) */
  const askedNow = (title: string, key: Choice, options: readonly Chip[], round = 0) => {
    const is = () => nearest(options, choices.get(key), round);
    choices.on(row(title, options, is, (v) => choose(key, v, is())));
  };
  /** The row just made, shut to the choice made and a button for the others: the card is no longer for it. */
  const fold = (draw: () => void) => {
    const c = host.lastElementChild!.querySelector<HTMLElement>('.chips')!;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'more';
    b.textContent = 'Choose\u2026';
    b.setAttribute('aria-expanded', 'false');
    c.classList.add('shut');
    c.appendChild(b);
    b.addEventListener('click', () => (c.classList.remove('shut'), c.querySelector<HTMLElement>('.on')?.focus()));
    draw();
  };
  if (tripChosen) {
    // (Its own two sentences, and nothing about wires and fence posts it hasn't got: roadtrip.html `.open-only`.)
    const intro = document.querySelector<HTMLElement>('#card > p');
    if (intro) intro.textContent = tripChosen.intro;
    document.body.classList.add('on-trip');
  }
  // A special trip is a world of its own (trips.ts): the landscapes, seasons and weather are the open road's.
  asked('Special trip', 'trip', [['', 'The open road'], ...TRIPS.map((t): [string, string] => [t.id, t.name])], tripChosen?.id ?? '');
  if (!tripChosen) {
    const region = REGIONS.find((r) => slug(r.name) === slug(q.get('region') ?? ''));
    const here = q.get('biome') ?? '';
    const names = region ? landscapes(slug(region.name)) : BIOMES;
    asked('Start in', 'biome', [['', region ? 'Where it begins' : 'Somewhere gentle'], ...names.map((b): [string, string] => [b, BIOME_NAMES[b]])], (names as string[]).includes(here) ? here : '');
    fold(asked('Part of the world', 'region', [['', 'Anywhere'], ...REGIONS.map((r): [string, string] => [slug(r.name), r.name])], region ? slug(region.name) : ''));
    askedNow('Season', 'season', SEASONS, 4);
    askedNow('Weather', 'weather', WEATHERS);
    askedNow('Time of day', 'time', TIMES, 1);
  }
  // Which side of the car the child sits on (saved; at once, no reload).
  const SIDES: [Side, string][] = [['right', 'Right side'], ['left', 'Left side']];
  side.on(row('Sit on', SIDES, () => side.now, (v) => side.set(v as Side)));
  // The child's skin and clothes and the car's paint: a button beside the seats, and a part that unfolds under them.
  mountLooks(host.lastElementChild!.querySelector<HTMLElement>('.chips')!, host);
  // How much is written over the picture, and whether touches glint (saved; no reload needed).
  mountPrefs(host, 'srow-prefs');
  mountCam(host, 'srow-prefs');
  const later = document.createElement('p');
  later.className = 'later';
  later.textContent = 'All of this, and more, can also be changed on the tablet as you ride.';
  host.prepend(later);
}
