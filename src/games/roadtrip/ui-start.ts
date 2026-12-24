// The title card's start choices: where to start (the landscape), the season and the weather.
// A choice reloads the page with ?biome= ?season= ?weather= (the route and the sky read them
// when they are built), and the card is waiting again, showing the choice. Ride along and
// Play then begin in it. The card always waits: ?play is dropped when a choice is made.

import { mountPrefs } from './ui-prefs';
import { mountCam } from './ui-cam';
import { BIOMES, BIOME_NAMES } from './ui-achievements';
import { TRIPS, tripChosen } from './trips';
import { side, type Side } from './side';
import { looks } from './looks';
import { mountLooks } from './ui-looks';

const SEASONS: [string, string][] = [
  ['', 'As it comes'],
  ['0', 'Spring'],
  ['1', 'Summer'],
  ['2', 'Autumn'],
  ['3', 'Winter'],
];
const WEATHERS: [string, string][] = [
  ['', 'As it comes'],
  ['clear', 'Clear'],
  ['overcast', 'Cloudy'],
  ['lightrain', 'Light rain'],
  ['heavyrain', 'Heavy rain'],
  ['storm', 'Storm'],
  ['fog', 'Fog'],
  ['snow', 'Snow'],
];

export function installStart(): void {
  const host = document.getElementById('start');
  if (!host || host.childElementCount) return;
  const q = new URLSearchParams(location.search);
  // The season in the address may be any number: show the nearest named one.
  const seasonNow = q.has('season') ? String(Math.floor(+(q.get('season') ?? 0)) % 4) : '';

  const choose = (key: string, value: string, current: string) => {
    if (value === current) return;
    if (value) q.set(key, value);
    else q.delete(key);
    q.delete('play');
    // (The side, and the looks, may have been changed here since the page loaded.)
    if (q.has('side')) q.set('side', side.now);
    looks.keep(q);
    location.search = `?${q}`;
  };
  const row = (title: string, options: [string, string][], current: () => string, pick: (v: string) => void) => {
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
  const asked = (title: string, key: string, options: [string, string][], current: string) => row(title, options, () => current, (v) => choose(key, v, current));
  if (tripChosen) {
    // (Its own two sentences, and nothing about wires and fence posts it hasn't got: roadtrip.html `.open-only`.)
    const intro = document.querySelector<HTMLElement>('#card > p');
    if (intro) intro.textContent = tripChosen.intro;
    document.body.classList.add('on-trip');
  }
  // A special trip is a world of its own (trips.ts): the landscapes, seasons and weather are the open road's.
  asked('Special trip', 'trip', [['', 'The open road'], ...TRIPS.map((t): [string, string] => [t.id, t.name])], tripChosen?.id ?? '');
  if (!tripChosen) {
    asked('Start in', 'biome', [['', 'Somewhere gentle'], ...BIOMES.map((b): [string, string] => [b, BIOME_NAMES[b]])], q.get('biome') && (BIOMES as string[]).includes(q.get('biome')!) ? q.get('biome')! : '');
    asked('Season', 'season', SEASONS, seasonNow);
    asked('Weather', 'weather', WEATHERS, q.get('weather') ?? '');
  }
  // Which side of the car the child sits on (saved; at once, no reload).
  const SIDES: [Side, string][] = [['right', 'Right side'], ['left', 'Left side']];
  side.on(row('Sit on', SIDES, () => side.now, (v) => side.set(v as Side)));
  // The child's skin and clothes and the car's paint: a button beside the seats, and a part that unfolds under them.
  mountLooks(host.lastElementChild!.querySelector<HTMLElement>('.chips')!, host);
  // How much is written over the picture, and whether touches glint (saved; no reload needed).
  mountPrefs(host, 'srow-prefs');
  mountCam(host, 'srow-prefs');
}
