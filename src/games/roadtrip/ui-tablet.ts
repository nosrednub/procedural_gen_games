// The tablet the child lifts into view: score, everything there is to choose (you and the car, the trip), the map,
// badges, the trip journal and the settings. A teal foam kid's case, two thumbs holding it, big friendly tabs.
// All of it goes by keyboard: ←/→ or 1–7 change page; ↓ and ↑ go into the page and from row to row, ←/→ then along
// the row (or move a slider), Enter chooses. The row gone to is simply the one with the focus in it, so a screen
// reader and the eye are always at the same place.

import { ACHIEVEMENTS, BIOMES, BIOME_NAMES } from './ui-achievements';
import { iconEl, type Icon } from './ui-icons';
import { store } from './ui-store';
import { mountStrip } from './stories';
import { TRIPS } from './trips';
import { mountPrefs } from './ui-prefs';
import { mountCam } from './ui-cam';
import type { Shown } from './ui-pages';
import { drawMap, mapFacts, type MapData } from './ui-map';

export type Page = 'score' | 'you' | 'trip' | 'map' | 'badges' | 'journal' | 'settings';
const PAGES: { id: Page; label: string; icon: Icon }[] = [
  { id: 'score', label: 'Score', icon: 'star' },
  { id: 'you', label: 'You and the car', icon: 'car' },
  { id: 'trip', label: 'The trip', icon: 'trip' },
  { id: 'map', label: 'Map', icon: 'map' },
  { id: 'badges', label: 'Badges', icon: 'medal' },
  { id: 'journal', label: 'Journal', icon: 'journal' },
  { id: 'settings', label: 'Settings', icon: 'gear' },
];
const VOLS: { id: string; label: string }[] = [
  { id: 'v-master', label: 'Volume' },
  { id: 'v-music', label: 'Music' },
  { id: 'v-ambience', label: 'Road' },
];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', parent?: HTMLElement, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  parent?.appendChild(e);
  return e;
}
const km = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`);

/** The pages of choices (ui-pages.ts), once fetched; null where that failed, and it is tried again on the next opening. */
let pages: typeof import('./ui-pages') | null = null;
let coming: Promise<void> | null = null;
/** Fetch them (ui.ts does, when the ride has settled; else the first of them to be opened). */
export const fetchPages = (): Promise<void> =>
  (coming ??= import('./ui-pages').then(
    (m) => void (pages = m),
    () => void (coming = null),
  ));

/** What can be gone to with the keys: these, inside a page or the radio's strip under it, each a row. */
const ROWS = '.chips, .rtui-prefs-chips, .rtui-row, .rtui-reset, .rtui-link, .rtui-go, .rt-strip';

export class Tablet {
  /** The page of choices that is up, if one is. */
  shown: Shown | null = null;
  /** Called each time it is lifted. */
  onOpen = () => {};
  private screen: HTMLDivElement;
  private name: HTMLElement;
  private away = 0;
  open = false;
  private wrap: HTMLDivElement;
  private tabs: HTMLButtonElement[] = [];
  private body: HTMLDivElement;
  private page = 0;
  private live = 0;
  private armed = false;
  private armT = 0;
  /** Settings: the reset's row again. */
  private reset: (() => void) | null = null;

  constructor(root: HTMLElement, private score: () => { score: number; best: number; streak: number; mode: string; tripM: number }, private trip: () => MapData | null = () => null, private save: () => void = () => {}) {
    this.wrap = el('div', 'rtui-tab', root);
    this.wrap.setAttribute('aria-hidden', 'true');
    this.wrap.inert = true;
    this.wrap.addEventListener('pointerdown', (e) => {
      if (e.target === this.wrap) this.toggle(false);
    });
    const dev = el('div', 'rtui-dev', this.wrap);
    dev.setAttribute('role', 'dialog');
    dev.setAttribute('aria-label', 'Tablet');
    const bezel = el('div', 'rtui-bezel', dev);
    const screen = (this.screen = el('div', 'rtui-screen', bezel));
    const bar = el('div', 'rtui-tabs', screen);
    PAGES.forEach((p, i) => {
      const b = el('button', '', bar);
      b.type = 'button';
      b.appendChild(iconEl(p.icon));
      el('span', 'lab', b, p.label);
      b.title = p.label;
      b.dataset.page = p.id;
      b.addEventListener('click', () => this.go(i));
      this.tabs.push(b);
    });
    // (Where there is no room for the names, the page's own stands under the icons.)
    this.name = el('b', 'rtui-name', bar);
    this.name.ariaHidden = 'true';
    const x = el('button', 'rtui-x', bar);
    x.type = 'button';
    x.textContent = '\u2715';
    x.title = x.ariaLabel = 'Put the tablet away';
    x.addEventListener('click', () => this.toggle(false));
    this.body = el('div', 'rtui-page', screen);
    // The radio, on every page: so the sound can be started, paused or turned down without leaving the tablet.
    mountStrip(el('div', 'rtui-radio', screen));
    // Stickers on the case, and the child's thumbs holding it.
    const s1 = el('img', 'rtui-sticker', dev);
    s1.src = iconEl('star', '', 24).src;
    Object.assign(s1.style, { right: 'calc(4px * var(--u))', top: 'calc(-8px * var(--u))', transform: 'rotate(14deg)' });
    const s2 = el('img', 'rtui-sticker car', dev);
    s2.src = iconEl('car', '', 24).src;
    Object.assign(s2.style, { left: 'calc(-6px * var(--u))', top: 'calc(40px * var(--u))', transform: 'rotate(-12deg)' });
    el('div', 'rtui-thumb l', dev);
    el('div', 'rtui-thumb r', dev);
    this.go(0);
  }

  /**
   * Sized by the room there is, not only by the picture (`u`, its scale): on an upright phone the picture is far wider
   * than the screen. `slim`: no room for the names on the tabs; `low`: little height;
   * `wide`: wider than high, so pictures go beside the rows.
   */
  fit(w: number, h: number, u: number): void {
    const s = this.wrap.style;
    const tu = Math.min(u, (w * 0.96) / 800, Math.max((h * 0.94) / 560, 0.62));
    s.setProperty('--u', tu.toFixed(4));
    this.wrap.classList.toggle('slim', w < 700);
    this.wrap.classList.toggle('low', h < 520 && w > h);
    this.wrap.classList.toggle('tall', h > w);
    this.wrap.classList.toggle('wide', w > h && w >= 700);
  }

  /** Open on a page (by id), or put the tablet away if it is already showing that page. */
  openTo(id: Page): void {
    const i = PAGES.findIndex((p) => p.id === id);
    if (this.open && this.page === i) return this.toggle(false);
    this.page = i;
    if (this.open) this.go(i);
    else this.toggle(true);
  }

  get pageId(): Page {
    return PAGES[this.page].id;
  }

  toggle(open = !this.open): void {
    this.armed = false;
    this.open = open;
    this.wrap.classList.toggle('open', open);
    this.wrap.setAttribute('aria-hidden', String(!open));
    this.wrap.inert = !open;
    clearTimeout(this.away);
    if (open) {
      this.onOpen();
      this.go(this.page);
    } else {
      // (Its page is taken down once it is out of sight: nothing of it is left running, or in the page.)
      this.leave();
      this.away = window.setTimeout(() => this.body.replaceChildren(), 900);
    }
  }
  private leave(): void {
    this.shown?.gone();
    this.shown = null;
  }

  go(i: number): void {
    this.page = (i + PAGES.length) % PAGES.length;
    this.armed = false;
    this.tabs.forEach((b, k) => (b.classList.toggle('on', k === this.page), b.setAttribute('aria-pressed', String(k === this.page))));
    this.name.textContent = PAGES[this.page].label;
    this.render();
    this.body.scrollTop = 0;
  }

  /** The rows there are now, each with what can be pressed or moved in it. */
  private rows(): HTMLElement[][] {
    return [...this.screen.querySelectorAll<HTMLElement>(ROWS)]
      .filter((r) => !r.closest('[hidden]'))
      .map((r) => [...r.querySelectorAll<HTMLElement>('button, input')].filter((x) => !x.hidden && !(x as HTMLButtonElement).disabled && x.clientWidth > 0))
      .filter((r) => r.length);
  }

  /** Keys while open. Returns true if used. */
  key(k: string): boolean {
    if (k >= '1' && k <= String(PAGES.length)) return this.go(+k - 1), true;
    const at = document.activeElement as HTMLElement | null;
    const rows = this.rows();
    const y = rows.findIndex((r) => at && r.includes(at));
    const to = (e: HTMLElement | undefined) => {
      e?.focus();
      // (In the middle, clear of the pictures that stay at the top.)
      if (e && this.body.contains(e)) e.scrollIntoView({ block: 'center' });
    };
    if (k === 'ArrowDown' || k === 'ArrowUp') {
      const b = this.body;
      // (A page with nothing to choose is read: it scrolls, and the radio under it comes after its end.)
      if (y < 0 && !rows.some((x) => b.contains(x[0])) && (k === 'ArrowUp' || b.scrollTop + b.clientHeight < b.scrollHeight - 2)) return b.scrollBy({ top: k === 'ArrowDown' ? 60 : -60, behavior: 'smooth' }), true;
      const next = y + (k === 'ArrowDown' ? 1 : -1);
      if (next < 0) at?.blur(), (this.body.scrollTop = 0);
      // (Into a row at what is chosen in it.)
      else if (next < rows.length) to(rows[next].find((e) => e.getAttribute('aria-pressed') === 'true') ?? rows[next][0]);
      return true;
    }
    if (k === 'ArrowLeft' || k === 'ArrowRight') {
      const d = k === 'ArrowRight' ? 1 : -1;
      if (y < 0) this.go(this.page + d);
      else if (at instanceof HTMLInputElement && at.type === 'range') {
        at.value = String(Math.max(0, Math.min(1, +at.value + d * 0.05)));
        at.dispatchEvent(new Event('input', { bubbles: true }));
      } else to(rows[y][rows[y].indexOf(at!) + d]);
      return true;
    }
    if ((k === 'Enter' || k === ' ') && at && this.wrap.contains(at)) return at.click(), true;
    return false;
  }

  /** Refresh the live numbers now and then while it's open. */
  update(dt: number): void {
    if (!this.open) return;
    if (this.armed && (this.armT -= dt) <= 0) {
      this.armed = false;
      this.reset?.();
    }
    if ((this.live += dt) > 1 && PAGES[this.page].id === 'score') {
      this.live = 0;
      this.render();
    }
  }

  private render(): void {
    const b = this.body;
    this.leave();
    b.replaceChildren();
    b.classList.remove('map');
    const id = PAGES[this.page].id;
    if (id === 'score') this.scorePage(b);
    else if (id === 'map') this.mapPage(b);
    else if (id === 'badges') this.badgesPage(b);
    else if (id === 'journal') this.journalPage(b);
    else if (id === 'settings') this.settingsPage(b);
    else this.chosen(b, (m) => (id === 'you' ? m.youPage(b) : m.tripPage(b, this.save)));
  }

  /** Part of a page that is in ui-pages.ts, into `b`: at once if that is here, else when it has come. */
  private chosen(b: HTMLElement, make: (m: NonNullable<typeof pages>) => Shown): void {
    if (pages) return void (this.shown = make(pages));
    const wait = el('div', 'rtui-hint', b, 'One moment\u2026');
    void fetchPages().then(() => {
      if (!wait.isConnected || !this.open) return;
      if (!pages) return void (wait.textContent = 'This could not be fetched. Go online, then open this page again.');
      wait.remove();
      this.shown = make(pages);
    });
  }

  private scorePage(b: HTMLElement): void {
    const s = this.score();
    const big = el('div', 'rtui-big', b);
    big.appendChild(iconEl('star', 'rtui-ico', 40));
    const col = el('div', '', big);
    el('div', 'num', col, String(Math.floor(s.score)));
    el('div', 'lbl', col, s.mode === 'play' ? 'points this trip' : s.mode === 'ride' ? 'trip points (riding along; Play scores more)' : 'points this trip');
    const g = el('div', 'rtui-stats', b);
    const stat = (v: string, l: string) => {
      const d = el('div', 'rtui-stat', g);
      el('b', '', d, v);
      el('span', '', d, l);
    };
    const earned = ACHIEVEMENTS.filter((a) => store.data.earned[a.id]).length;
    stat(String(Math.floor(s.best)), 'best ever');
    stat(km(s.tripM), 'driven this trip');
    stat(`${earned} / ${ACHIEVEMENTS.length}`, 'badges');
    stat(String(Math.floor(s.streak)), 'streak');
    stat(km(store.stat('lifeM')), 'driven, all trips');
    stat(String(Object.keys(store.data.journal).length), 'things in the journal');
    const wait = el('div', 'rtui-hint', b, 'The trip waits while you look.');
    el('span', 'kb', wait, ' P, Tab or Esc to put the tablet away.');
  }

  private mapPage(b: HTMLElement): void {
    const d = this.trip();
    b.classList.add('map');
    if (!d) return void el('div', 'rtui-hint', b, 'The map fills in once the road trip starts.');
    const f = mapFacts(d);
    const top = el('div', 'rtui-mapbar', b);
    el('b', '', top, f.here);
    el('span', '', top, `Next: ${f.next}`);
    el('span', '', top, f.far);
    const cv = el('canvas', 'rtui-map', b);
    const u = parseFloat(getComputedStyle(this.wrap.parentElement ?? this.wrap).getPropertyValue('--u')) || 1;
    requestAnimationFrame(() => drawMap(cv, d, u));
  }

  private badgesPage(b: HTMLElement): void {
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
  }

  private journalPage(b: HTMLElement): void {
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
    el('span', 'rtui-chip', d, `${km(this.score().tripM)} this trip`);
    el('span', 'rtui-chip', d, `${km(store.stat('lifeM'))} all trips`);
  }

  private settingsPage(b: HTMLElement): void {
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
    const pic = el('div', '', b);
    this.chosen(pic, (m) => m.pictureRows(pic));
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
    this.reset = () => {
      const had = rs.contains(document.activeElement);
      rs.replaceChildren();
      const arm = (on: boolean) => ((this.armed = on), (this.armT = 8), this.reset?.());
      let first: HTMLElement;
      if (!this.armed) {
        first = btn('Reset progress', () => arm(true));
        el('span', '', rs, 'clears score, best, badges, journal and trip stats. What you have chosen stays.');
      } else {
        el('span', 'warn', rs, 'Really start from nothing?');
        btn('Yes, reset it all', resetProgress, ' danger');
        first = btn('Keep it', () => arm(false));
      }
      if (had) first.focus();
    };
    this.reset();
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
  }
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
