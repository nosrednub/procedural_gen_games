// The title card's start choices: where to start (the landscape), the season and the weather.
// A choice reloads the page with ?biome= ?season= ?weather= (the route and the sky read them
// when they are built), and the card is waiting again, showing the choice. Ride along and
// Play then begin in it. The card always waits: ?play is dropped when a choice is made.

import { mountPrefs } from './ui-prefs';
import { mountCam } from './ui-cam';
import { BIOMES, BIOME_NAMES } from './ui-achievements';
import { TRIPS, tripChosen } from './trips';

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
    location.search = `?${q}`;
  };
  const row = (title: string, key: string, options: [string, string][], current: string) => {
    const r = document.createElement('div');
    r.className = 'srow';
    const h = document.createElement('span');
    h.textContent = title;
    r.appendChild(h);
    const c = document.createElement('div');
    c.className = 'chips';
    for (const [v, label] of options) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.className = v === current ? 'on' : '';
      b.setAttribute('aria-pressed', String(v === current));
      b.addEventListener('click', () => choose(key, v, current));
      c.appendChild(b);
    }
    r.appendChild(c);
    host.appendChild(r);
  };
  // A special trip is a world of its own (trips.ts): the landscapes, seasons and weather are the open road's.
  row('Special trip', 'trip', [['', 'The open road'], ...TRIPS.map((t): [string, string] => [t.id, t.name])], tripChosen?.id ?? '');
  if (!tripChosen) {
    row('Start in', 'biome', [['', 'Somewhere gentle'], ...BIOMES.map((b): [string, string] => [b, BIOME_NAMES[b]])], q.get('biome') && (BIOMES as string[]).includes(q.get('biome')!) ? q.get('biome')! : '');
    row('Season', 'season', SEASONS, seasonNow);
    row('Weather', 'weather', WEATHERS, q.get('weather') ?? '');
  }
  // How much is written over the picture, and whether touches glint (saved; no reload needed).
  mountPrefs(host, 'srow-prefs');
  mountCam(host, 'srow-prefs');
}
