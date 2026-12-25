// The tablet's pages, all but the score: a file of their own, fetched when the ride has settled (ui.ts) or the first of
// them is opened. "You and the car" (the seat, and the rows of ui-looks.ts); "The trip" (what the hour, the weather and
// the season are now, at once; and a new trip, which begins only when "Set off" is pressed); Settings; and those that
// only show: the map (ui-map.ts), the badges, the journal. What each option is and what it can be: options.ts; what is
// chosen: choices.ts, looks.ts, side.ts. A row marks itself again when its choice changes, wherever that was made, so
// the page is never built anew under a finger.
import { choices, type Choice } from './choices';
import { looks } from './looks';
import { side, type Side } from './side';
import { env } from './env';
import { copyView, looksRows, HEAD } from './ui-looks';
import { ACHIEVEMENTS, BIOMES, BIOME_NAMES } from './ui-achievements';
import { iconEl } from './ui-icons';
import { store } from './ui-store';
import { mountPrefs } from './ui-prefs';
import { mountCam } from './ui-cam';
import { REGIONS } from './terrain-regions';
import { TRIPS, tripChosen } from './trips';
import { TIMES, DAYS, SEASONS, WEATHERS, QUALITIES, PICTURES, nearest, type Chip } from './options';
import { drawMap, mapFacts, type MapData } from './ui-map';

const STYLE = `
#rtui .n .rtui-key { margin-left: 6px; font-size: .85em; }
#rtui .rtui-page [hidden] { display: none !important; }
#rtui .rtui-lead { margin: 4px 0 8px; font-size: .8em; line-height: 1.35; color: #6a4e34; }
#rtui .rtui-pick, #rtui .rt-looks .srow { display: grid; grid-template-columns: 7.2em 1fr; gap: 4px 12px; align-items: start; margin: 0 0 11px; }
#rtui .rtui-pick > .n, #rtui .rt-looks .srow > span { font-weight: 600; font-size: .88em; padding-top: 9px; line-height: 1.2; }
#rtui .slim .rtui-pick, #rtui .slim .rt-looks .srow { grid-template-columns: 1fr; }
#rtui .slim .rtui-pick > .n, #rtui .slim .rt-looks .srow > span { padding-top: 0; }
#rtui .rtui-page .chips { display: flex; flex-wrap: wrap; gap: 7px; min-width: 0; }
#rtui .rtui-page .chips button:not(.swatch) { font: inherit; font-weight: 700; font-size: max(13px, .78em); color: #4b3a2a; background: #fff7e2; border: 0; border-radius: 12px; min-height: 40px; min-width: 40px; padding: 0 13px; cursor: pointer;
  box-shadow: 0 2px 0 rgba(90,67,48,.25); touch-action: manipulation; }
#rtui .rtui-page .chips button.on:not(.swatch) { background: #e3a24f; color: #2a1c10; box-shadow: 0 2px 0 #b07a30; }
#rtui .rtui-page .chips button.on:not(.swatch)::before { content: '\\2713\\00a0'; }
#rtui .rtui-page .chips .swatch { border: 2px solid rgba(90,67,48,.4); cursor: pointer; touch-action: manipulation; }
#rtui .rtui-page .chips .swatch.on { border-color: #fffaf0; box-shadow: 0 0 0 3px #e3a24f, 0 0 0 4.5px #8a5a24; }
#rtui .rt-looks i { border-color: rgba(90,67,48,.5); }
#rtui .rtui-page .chips input, #rtui .rtui-link input { font: inherit; font-weight: 600; font-size: max(16px, .8em); color: #4b3a2a; width: 8.4em; min-height: 40px; padding: 0 12px; border: 2px dashed rgba(122,92,58,.5); border-radius: 12px; background: rgba(255,255,255,.7); user-select: text; -webkit-user-select: text; }
#rtui .rtui-link input { flex: 1 1 100%; width: auto; min-width: 0; }
#rtui .rtui-note { flex: 1 1 100%; font-size: .76em; line-height: 1.35; font-weight: 600; color: #a04a22; } #rtui .rtui-note:not(:empty) { margin: 2px 0 10px; }
#rtui .rt-looks .pics, #rtui .rtui-view { position: sticky; top: calc(-8px * var(--u)); z-index: 2; }
#rtui .rt-looks .pics { grid-template-columns: repeat(2, minmax(0, 210px)); justify-content: center; margin: 0 0 10px; padding: 6px; border-radius: 14px; background: #cfe6ec; box-shadow: 0 3px 8px rgba(70,46,22,.18); }
#rtui .rtui-view { display: block; box-sizing: border-box; width: 100%; aspect-ratio: 5 / 2; max-height: 26vh; margin: 2px 0 10px; border-radius: 14px; border: 5px solid #cfe6ec; box-shadow: 0 3px 8px rgba(70,46,22,.18); }
#rtui .rtui-next { margin-top: 18px; padding: 4px 14px 14px; border-radius: 18px 21px 17px 20px; background: rgba(255,255,255,.5); box-shadow: inset 0 0 0 2px rgba(122,92,58,.16); }
#rtui .slim .rtui-next { margin-left: -6px; margin-right: -6px; padding: 2px 8px 12px; }
#rtui .rtui-link, #rtui .rtui-go { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; font-size: .78em; line-height: 1.35; color: #6a4e34; margin-bottom: 14px; }
#rtui .rtui-link > span:first-child, #rtui .rtui-go > span { flex: 1 1 12em; }
#rtui .rtui-go { margin: 0; }
#rtui .rtui-btn.go { font-size: 1.35em; padding: 6px 30px; min-height: 48px; color: #fff; background: #35897e; box-shadow: 0 3px 0 #1f5a53; }
/* Where the tablet is wider than high the pictures stand beside the rows, not over them. */
#rtui .wide .rt-looks { display: grid; grid-template-columns: 10.5em minmax(0, 1fr); column-gap: 18px; align-items: start; }
#rtui .wide .rt-looks > .srow, #rtui .wide .rt-looks > .rtui-pick { grid-column: 2; }
#rtui .wide .rt-looks .pics { grid-row: 1 / span 8; grid-template-columns: 1fr; justify-content: normal; gap: 6px; width: auto; margin: 0; padding: 5px; }
#rtui .wide .rtui-now { display: grid; grid-template-columns: 11.5em minmax(0, 1fr); column-gap: 18px; align-items: start; }
#rtui .wide .rtui-now > h3, #rtui .wide .rtui-now > .rtui-lead { grid-column: 1 / -1; }
#rtui .wide .rtui-now .rtui-view { aspect-ratio: 1; max-height: none; margin: 0; }
#rtui .wide .rtui-pick, #rtui .wide .rt-looks .srow { grid-template-columns: 5.4em minmax(0, 1fr); }
#rtui .low .rt-looks { grid-template-columns: 128px minmax(0, 1fr); }
#rtui .low .rtui-now { grid-template-columns: 170px minmax(0, 1fr); }
#rtui .low .rtui-lead { margin: 0 0 3px; }
#rtui .rtui-mapbar { display: flex; gap: calc(14px * var(--u)); align-items: baseline; flex-wrap: wrap; font-size: .8em; padding: calc(4px * var(--u)) 0 calc(6px * var(--u)); color: #7a6450; }
#rtui .rtui-mapbar b { color: #b8642e; font-size: 1.1em; margin-right: auto; }
#rtui .rtui-map { flex: 1; min-height: 0; width: 100%; border-radius: calc(14px * var(--u)) calc(17px * var(--u)) calc(13px * var(--u)) calc(16px * var(--u));
  background: radial-gradient(110% 90% at 30% 10%, #fffaf0, #f6e9c8 70%, #ecd9ae); box-shadow: inset 0 0 0 calc(1.5px * var(--u)) rgba(122,92,58,.3), inset 0 0 calc(24px * var(--u)) rgba(190,150,90,.25); }
`;
const st = document.createElement('style');
st.textContent = STYLE;
document.head.appendChild(st);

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

const km = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`);
/** A page that only shows. */
const STILL: Shown = { gone: () => {} };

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

/** `save`: keep the score; `carry`: bring an address in step with what is chosen (ui-start.ts). */
export function tripPage(b: HTMLElement, save: () => void, carry: (q: URLSearchParams) => void): Shown {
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
function pictureRows(b: HTMLElement): Shown {
  const rs = [rowOf(b, 'Drawn as', 'pixel', PICTURES, 0, 'K'), rowOf(b, 'Picture quality', 'quality', QUALITIES)];
  el('div', 'rtui-hint', b, 'Automatic keeps the ride smooth by itself. Pick a lower one if it stutters, or the device gets hot.');
  const mark = () => rs.forEach((r) => r.mark());
  live.add(mark);
  return { gone: () => live.delete(mark) };
}

/** The map of the road so far and ahead (ui-map.ts). `u`: the picture's scale. */
export function mapPage(b: HTMLElement, d: MapData, u: number): Shown {
  const f = mapFacts(d);
  const top = el('div', 'rtui-mapbar', b);
  el('b', '', top, f.here);
  el('span', '', top, `Next: ${f.next}`);
  el('span', '', top, f.far);
  const cv = el('canvas', 'rtui-map', b);
  requestAnimationFrame(() => drawMap(cv, d, u));
  return STILL;
}

/** Badges earned, and those still to earn. */
export function badgesPage(b: HTMLElement): Shown {
  const earned = ACHIEVEMENTS.filter((a) => store.data.earned[a.id]).length;
  const h = el('h3', '', b);
  h.append('Badges');
  el('span', '', h, `${earned} of ${ACHIEVEMENTS.length}`);
  const g = el('div', 'rtui-grid', b);
  for (const a of ACHIEVEMENTS) {
    const got = !!store.data.earned[a.id];
    const d = el('div', `rtui-badge${got ? '' : ' locked'}`, g);
    d.title = a.text;
    d.appendChild(iconEl(a.icon, 'rtui-ico', 40, !got));
    if (!got) d.appendChild(iconEl('lock', 'lock', 24));
    el('b', '', d, a.title);
    el('span', '', d, got ? new Date(store.data.earned[a.id]).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : a.text);
    if (!got && a.goal > 1) {
      const m = el('div', 'mini', d);
      const i = el('i', '', m);
      i.style.width = `${Math.min(100, (store.stat(a.stat) / a.goal) * 100).toFixed(0)}%`;
    }
  }
  // Badges the game hands out itself, beyond the starter set.
  const extra = Object.keys(store.data.earned).filter((k) => k.startsWith('game:'));
  if (extra.length) {
    el('h3', '', b, 'Special');
    const c = el('div', 'rtui-chips', b);
    for (const k of extra) el('span', 'rtui-chip', c, store.data.journal[k]?.title ?? k.slice(5));
  }
  return STILL;
}

/** Everything seen, on this trip and all. `tripM`: how far this one has gone. */
export function journalPage(b: HTMLElement, tripM: number): Shown {
  const j = store.data.journal;
  const section = (title: string, count: string) => {
    const h = el('h3', '', b);
    h.append(title);
    el('span', '', h, count);
    return el('div', 'rtui-chips', b);
  };
  const seenB = BIOMES.filter((x) => j[`biome:${x}`]);
  const lc = section('Landscapes', `${seenB.length} of ${BIOMES.length}`);
  for (const x of BIOMES) {
    const e = j[`biome:${x}`];
    const c = el('span', `rtui-chip${e ? '' : ' no'}`, lc, e ? BIOME_NAMES[x] : '?');
    if (e && e.n > 1) el('i', '', c, `×${e.n}`);
  }
  // A special trip's places, once one has been taken.
  for (const t of TRIPS) {
    const ids = Object.keys(t.places);
    const been = ids.filter((k) => j[`place:${k}`]);
    if (!been.length) continue;
    const c = section(t.name, `${been.length} of ${ids.length}`);
    for (const k of ids) el('span', `rtui-chip${been.includes(k) ? '' : ' no'}`, c, been.includes(k) ? t.places[k].name : '?');
  }
  const list = (prefix: string, title: string, empty: string) => {
    const items = Object.values(j).filter((e) => e.id.startsWith(prefix));
    const c = section(title, String(items.length));
    if (!items.length) el('span', 'rtui-chip no', c, empty);
    for (const e of items) {
      const s = el('span', 'rtui-chip', c, e.title);
      if (e.n > 1) el('i', '', s, `×${e.n}`);
    }
  };
  list('animal:', 'Animals', 'none yet — watch the fields');
  const br = section('Bridges', `${store.stat('bridges')} crossed`);
  const kinds = Object.values(j).filter((e) => e.id.startsWith('bridge:'));
  if (!kinds.length) el('span', 'rtui-chip no', br, 'none yet');
  for (const e of kinds) el('span', 'rtui-chip', br, e.title);
  list('time:', 'Sky', 'keep driving');
  list('junction:', 'Along the road', 'nothing yet');
  const other = Object.values(j).filter((e) => !/^(biome|animal|bridge|time|junction|game):/.test(e.id));
  if (other.length) {
    const c = section('Other things', String(other.length));
    for (const e of other) el('span', 'rtui-chip', c, e.title);
  }
  const d = section('Distance', '');
  el('span', 'rtui-chip', d, `${km(tripM)} this trip`);
  el('span', 'rtui-chip', d, `${km(store.stat('lifeM'))} all trips`);
  return STILL;
}

const VOLS: { id: string; label: string }[] = [
  { id: 'v-master', label: 'Volume' },
  { id: 'v-music', label: 'Music' },
  { id: 'v-ambience', label: 'Road' },
];
/** Settings: the sound, the picture, what shows, your own hand, starting over, and the keys. */
export function settingsPage(b: HTMLElement): Shown {
  el('h3', '', b, 'Sound');
  VOLS.forEach((v) => {
    const src = document.getElementById(v.id) as HTMLInputElement | null;
    const r = el('div', 'rtui-row', b);
    el('label', '', r, v.label);
    const inp = el('input', '', r);
    inp.type = 'range';
    inp.min = '0';
    inp.max = '1';
    inp.step = '0.01';
    inp.value = src?.value ?? '0.5';
    inp.disabled = !src;
    inp.setAttribute('aria-label', v.label);
    const out = el('output', '', r, `${Math.round(+inp.value * 100)}%`);
    inp.addEventListener('input', () => {
      if (!src) return;
      src.value = inp.value;
      src.dispatchEvent(new Event('input', { bubbles: true }));
      out.textContent = `${Math.round(+inp.value * 100)}%`;
    });
  });
  // (Music / Stories / Quiet live in the radio strip below, on every page.)
  el('h3', '', b, 'The picture');
  const pic = pictureRows(el('div', '', b));
  el('h3', '', b, 'What shows');
  mountPrefs(b, 'rtui-prefs');
  el('div', 'rtui-hint', b, 'Words and scores: the +N points, combos, goals, place cards and badge pop-ups. Touch effects: the glints and sparks over things you touch. Wires still swing and birds still fly either way.');
  el('h3', '', b, 'Your own hand');
  mountCam(b, 'rtui-prefs');
  el('h3', '', b, 'Progress');
  const rs = el('div', 'rtui-reset', b);
  const btn = (text: string, act: () => void, cls = '') => {
    const x = el('button', `rtui-btn${cls}`, rs, text);
    x.type = 'button';
    x.addEventListener('click', act);
    return x;
  };
  /** Asked once more, for a few seconds. */
  let armed = false;
  let timer = 0;
  const draw = () => {
    const had = rs.contains(document.activeElement);
    rs.replaceChildren();
    const arm = (on: boolean) => {
      armed = on;
      clearTimeout(timer);
      if (on) timer = window.setTimeout(() => arm(false), 8000);
      draw();
    };
    let first: HTMLElement;
    if (!armed) {
      first = btn('Reset progress', () => arm(true));
      el('span', '', rs, 'clears score, best, badges, journal and trip stats. What you have chosen stays.');
    } else {
      el('span', 'warn', rs, 'Really start from nothing?');
      btn('Yes, reset it all', resetProgress, ' danger');
      first = btn('Keep it', () => arm(false));
    }
    if (had) first.focus();
  };
  draw();
  const k = el('div', 'rtui-keys kb', b);
  const line = (keys: string[], text: string) => {
    const d = el('div', '', k);
    for (const x of keys) el('span', 'rtui-key', d, x);
    d.append(` ${text}`);
  };
  line(['P', 'Tab'], 'bring up or put away the tablet');
  line(['M'], 'the map');
  line(['R'], 'the radio: music or stories');
  line(['H'], 'your own hand, on camera');
  line(['G'], 'the next thing to hold');
  line(['K'], 'pixel art, or full resolution');
  line(['←', '→'], 'change page; or go along the row you are on');
  line(['↑', '↓'], 'go from row to row');
  line(['Enter'], 'choose');
  line(['Esc'], 'put it away');
  return { gone: () => (clearTimeout(timer), pic.gone()) };
}

/** Forget score, best, badges, journal and trip stats (not the volume or the look), then start fresh. */
function resetProgress(): void {
  try {
    localStorage.removeItem('road-trip-progress-v1');
    localStorage.removeItem('road-trip-best');
  } catch {}
  store.data = { stats: {}, earned: {}, journal: {} };
  store.dirty = false;
  location.reload();
}
