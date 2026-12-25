// The tablet's pages of choices, a file of their own fetched when the ride has settled (ui.ts) or the first of them is
// opened: "You and the car" (the seat, and the rows of ui-looks.ts), "The trip" (what the hour, the weather and the
// season are now, at once; and a new trip, which begins only when "Set off" is pressed), and the picture's two rows in
// Settings. What each option is and what it can be: options.ts; what is chosen: choices.ts, looks.ts, side.ts. A row
// marks itself again when its choice changes, wherever that was made, so the page is never built anew under a finger.
import { choices, type Choice } from './choices';
import { looks } from './looks';
import { side, type Side } from './side';
import { env } from './env';
import { copyView, looksRows, HEAD } from './ui-looks';
import { BIOMES, BIOME_NAMES } from './ui-achievements';
import { REGIONS } from './terrain-regions';
import { TRIPS, tripChosen } from './trips';
import { TIMES, DAYS, SEASONS, WEATHERS, QUALITIES, PICTURES, nearest, type Chip } from './options';
import { carry } from './ui-start';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', parent?: HTMLElement, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  parent?.appendChild(e);
  return e;
}
/** A page of the tablet, shown: what to do with each frame drawn behind it, and when it goes. */
export interface Shown {
  drawn?(view: HTMLCanvasElement): void;
  gone(): void;
}

let ids = 0;
/**
 * A row: its name (with the key that does the same, where there is a keyboard) and its chips. `many`: several may be
 * on. Returns its marking, and its element. Pressed again, a chip of a row of one stays on.
 */
function row(into: HTMLElement, name: string, opt: string, list: readonly Chip[], on: (v: string) => boolean, pick: (v: string) => void, key = ''): { mark(): void; root: HTMLElement } {
  const r = el('div', 'rtui-pick', into);
  const h = el('span', 'n', r, name);
  h.id = `rtui-pick-${++ids}`;
  if (key) el('span', 'rtui-key kb', h, key);
  const c = el('div', 'chips', r);
  c.dataset.opt = opt;
  c.setAttribute('role', 'group');
  c.setAttribute('aria-labelledby', h.id);
  const bs = list.map(([v, label]) => {
    const b = el('button', '', c, label);
    b.type = 'button';
    b.dataset.v = v;
    b.addEventListener('click', () => pick(v));
    return [v, b] as const;
  });
  const mark = () => bs.forEach(([v, b]) => (b.classList.toggle('on', on(v)), b.setAttribute('aria-pressed', String(on(v)))));
  mark();
  return { mark, root: r };
}
/** A row of choices.ts. */
const rowOf = (into: HTMLElement, name: string, k: Choice, list: readonly Chip[], round = 0, key = '') => row(into, name, k, list, (v) => nearest(list, choices.get(k), round) === v, (v) => choices.set(k, v), key);

/** Calls that end with the page. (The stores have no way to stop listening: a page gone is simply not told.) */
const live = new Set<() => void>();
const told = () => live.forEach((f) => f());
choices.on(told);
looks.on(told);
side.on(told);

export function youPage(b: HTMLElement): Shown {
  el('div', 'rtui-lead', b, 'Everything here changes at once, and is remembered on this device.');
  const rows = looksRows(b);
  const seats = row(rows.host, 'Sit on', 'side', [['right', 'Right side'], ['left', 'Left side']], (v) => side.now === v, (v) => side.set(v as Side));
  // (The seat after the pictures, before the skin.)
  rows.host.insertBefore(seats.root, rows.host.children[1]);
  const hold = [...rows.host.querySelectorAll<HTMLElement>('.srow')].find((r) => r.firstElementChild!.textContent === HEAD.hold)!;
  el('span', 'rtui-key kb', hold.firstElementChild as HTMLElement, 'G');
  const note = el('div', 'rtui-note', hold.lastElementChild as HTMLElement);
  note.setAttribute('role', 'status');
  const mark = () => {
    seats.mark();
    note.textContent = looks.get('hold') && (env.windowWant > 0.5 || env.window > 0.02) ? 'The window is up, so it waits in the door\u2019s pocket until the window is down again.' : '';
  };
  mark();
  live.add(mark);
  rows.open();
  return { gone: () => live.delete(mark) };
}

/** The address of a part of the world: "New England" is new-england. */
const slug = (name: string) => name.toLowerCase().replace(/\s+/g, '-');
const MORE: readonly Chip[] = [['town', 'Towns'], ['train', 'Railways'], ['tunnel', 'Tunnels']];
/** "the Alps", "New England". */
const THE = new Set(['American West', 'Midwest', 'Pacific Northwest', 'Alps', 'Mediterranean', 'Tibetan plateau', 'Southwest']);
const inWords = (region: string) => (THE.has(region) ? `the ${region}` : region);

export function tripPage(b: HTMLElement, save: () => void): Shown {
  const marks: (() => void)[] = [];
  const mark = () => marks.forEach((f) => f());
  let drawn: Shown['drawn'];
  // ---- The trip as it is ----
  const now = el('section', 'rtui-now', b);
  const h = el('h3', '', now, 'Right now');
  if (tripChosen) el('p', 'rtui-lead', now, `${tripChosen.name} there is one light, and no weather or seasons, so there is nothing to choose here.`);
  else {
    el('span', '', h, 'changes at once');
    const pic = el('canvas', 'rtui-view', now);
    pic.setAttribute('role', 'img');
    pic.setAttribute('aria-label', 'The view from the window as it is now');
    const rows = el('div', '', now);
    const day = rowOf(rows, 'Time of day', 'time', TIMES, 1);
    const len = rowOf(rows, 'A day lasts', 'cycle', DAYS);
    const wx = rowOf(rows, 'Weather', 'weather', WEATHERS);
    const year = rowOf(rows, 'Season', 'season', SEASONS, 4);
    const note = el('div', 'rtui-note', rows);
    note.setAttribute('role', 'status');
    let busy = 2.5;
    let frame = 0;
    let last = performance.now();
    marks.push(day.mark, len.mark, wx.mark, year.mark, () => {
      busy = 3;
      const wet = ['lightrain', 'heavyrain', 'storm'].includes(nearest(WEATHERS, choices.get('weather')));
      const winter = nearest(SEASONS, choices.get('season'), 4) === '3';
      note.textContent = [
        choices.get('time') ? 'The clock stands still at this hour. \u201cAs it comes\u201d sets it going again.' : '',
        wet && winter ? 'In winter the rain falls as snow.' : '',
      ].filter(Boolean).join(' ');
    });
    // (The ride stands still under the tablet: its picture is only copied often while something is changing.)
    drawn = (view) => {
      const t = performance.now();
      busy -= (t - last) / 1000;
      last = t;
      if (busy > 0 || ++frame % 30 === 0) copyView(view, pic, 0.6, innerWidth > innerHeight ? 0.55 : 0.35);
    };
  }

  // ---- A new trip: nothing here leaves the ride until "Set off" ----
  const next = el('section', 'rtui-next', b);
  el('span', '', el('h3', '', next, 'A new trip'), 'nothing changes until you set off');
  const q = new URLSearchParams(location.search);
  const seed = q.get('seed') ?? '';
  const plain = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, '');
  const want = {
    trip: tripChosen?.id ?? '',
    region: REGIONS.find((r) => plain(r.name) === plain(q.get('region') ?? ''))?.name ?? '',
    biome: (BIOMES as string[]).includes(q.get('biome') ?? '') ? q.get('biome')! : '',
    more: new Set(MORE.map(([k]) => k).filter((k) => q.has(k))),
    seed: 'new' as 'new' | 'same' | 'typed',
  };
  const where = row(next, 'Where to', 'trip', [['', 'The open road'], ...TRIPS.map((t): Chip => [t.id, t.name])], (v) => want.trip === v, (v) => ((want.trip = v), mark()));
  const own = el('div', 'rtui-note', next);
  const open = el('div', '', next);
  const reg = row(open, 'Part of the world', 'region', [['', 'Anywhere'], ...REGIONS.map((r): Chip => [r.name, r.name])], (v) => want.region === v, (v) => {
    want.region = v;
    const has = REGIONS.find((r) => r.name === v);
    said.textContent = '';
    if (has && want.biome && !(has.seq as string[]).includes(want.biome)) {
      said.textContent = `There is no ${BIOME_NAMES[want.biome as keyof typeof BIOME_NAMES].toLowerCase()} in ${inWords(v)}, so the trip starts where ${inWords(v)} begins.`;
      want.biome = '';
    }
    mark();
  });
  const start = row(open, 'Start in', 'biome', [['', 'Somewhere gentle'], ...BIOMES.map((k): Chip => [k, BIOME_NAMES[k]])], (v) => want.biome === v, (v) => ((want.biome = v), (said.textContent = ''), mark()));
  const said = el('div', 'rtui-note', open);
  said.setAttribute('role', 'status');
  const more = row(open, 'See more of', 'more', MORE, (v) => want.more.has(v), (v) => (want.more.delete(v) || want.more.add(v), mark()));
  more.root.querySelectorAll('button').forEach((x) => (x.dataset.opt = x.dataset.v));
  // This very world: its number.
  const num = row(next, 'Which world', 'seed', [['new', 'A new one'], ['same', 'This one again']], (v) => want.seed === v, (v) => ((want.seed = v as 'new'), mark()));
  const typed = el('input', '', num.root.lastElementChild as HTMLElement);
  typed.type = 'text';
  typed.inputMode = 'numeric';
  typed.maxLength = 9;
  typed.placeholder = 'or its number';
  typed.setAttribute('aria-label', 'The number of the world to go to');
  typed.addEventListener('input', () => {
    typed.value = typed.value.replace(/\D/g, '');
    want.seed = typed.value ? 'typed' : 'new';
    mark();
  });
  const link = el('div', 'rtui-link', next);
  el('span', '', link, `This trip is number ${seed}. The same number is always the same world.`);
  const copy = el('button', 'rtui-btn', link, 'Copy a link to it');
  copy.type = 'button';
  const copied = el('span', '', link);
  copied.setAttribute('role', 'status');
  copy.addEventListener('click', () => {
    // (The world alone: what the child wears and the weather just now are nobody else's.)
    const u = new URLSearchParams({ seed });
    for (const k of ['trip', 'region', 'biome', ...MORE.map(([m]) => m)]) if (q.has(k)) u.set(k, q.get(k)!);
    const url = `${location.origin}${location.pathname}?${u}`;
    const byHand = () => {
      copied.textContent = '';
      let i = link.querySelector('input');
      if (!i) (i = el('input', '', link)), (i.type = 'text'), (i.readOnly = true), i.setAttribute('aria-label', 'The link, to copy');
      i.value = url;
      i.focus();
      i.select();
    };
    if (!navigator.clipboard) return byHand();
    navigator.clipboard.writeText(url).then(() => (copied.textContent = 'Copied.'), byHand);
  });
  const go = el('div', 'rtui-go', next);
  const off = el('button', 'rtui-btn go', go, 'Set off');
  off.type = 'button';
  const tells = el('span', '', go);
  marks.push(where.mark, reg.mark, start.mark, more.mark, num.mark, () => {
    const t = TRIPS.find((x) => x.id === want.trip);
    open.hidden = !!t;
    own.textContent = t ? `${t.name} is a world of its own: parts of the world, landscapes, weather and seasons belong to the open road.` : '';
    // Only the landscapes that part of the world has.
    const has = REGIONS.find((r) => r.name === want.region);
    start.root.querySelectorAll('button').forEach((x) => {
      const v = x.dataset.v!;
      x.hidden = !!has && !!v && !(has.seq as string[]).includes(v);
      if (!v) x.textContent = has ? 'Where it begins' : 'Somewhere gentle';
    });
    const kept = !t && (['time', 'cycle', 'weather', 'season'] as const).some((k) => choices.get(k));
    tells.textContent = `This ride ends and a new trip begins, from the start card. Badges and journal are kept${kept ? ', and so are the hour, weather and season you have chosen' : ''}.`;
  });
  off.addEventListener('click', () => {
    save();
    const to = new URLSearchParams(location.search);
    const put = (k: string, v: string | null) => (v === null ? to.delete(k) : to.set(k, v));
    const open = !want.trip;
    carry(to);
    put('trip', want.trip || null);
    put('region', open && want.region ? slug(want.region) : null);
    put('biome', open && want.biome ? want.biome : null);
    for (const [k] of MORE) put(k, open && want.more.has(k) ? '1' : null);
    // (What a special trip has no use for is left behind, and so is a place further along this road.)
    for (const k of ['s', 'play', 'autoplay', ...(open ? [] : ['time', 'cycle', 'weather', 'season'])]) to.delete(k);
    if (want.seed !== 'same') to.set('seed', want.seed === 'typed' ? String(+typed.value) : String(Math.floor(Math.random() * 1e6)));
    if (`?${to}` === location.search) location.reload();
    else location.search = `?${to}`;
  });
  mark();
  live.add(mark);
  return { drawn, gone: () => live.delete(mark) };
}

/** Settings: the picture. */
export function pictureRows(b: HTMLElement): Shown {
  const rs = [rowOf(b, 'Drawn as', 'pixel', PICTURES, 0, 'K'), rowOf(b, 'Picture quality', 'quality', QUALITIES)];
  el('div', 'rtui-hint', b, 'Automatic keeps the ride smooth by itself. Pick a lower one if it stutters, or the device gets hot.');
  const mark = () => rs.forEach((r) => r.mark());
  live.add(mark);
  return { gone: () => live.delete(mark) };
}
