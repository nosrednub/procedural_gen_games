// The tablet the child lifts into view: score, everything there is to choose (you and the car, the trip), the map,
// badges, the trip journal and the settings. A teal foam kid's case, two thumbs holding it, big friendly tabs.
// All of it goes by keyboard: ←/→ or 1–7 change page; ↓ and ↑ go into the page and from row to row, ←/→ then along
// the row (or move a slider), Enter chooses. The row gone to is simply the one with the focus in it, so a screen
// reader and the eye are always at the same place.

import { ACHIEVEMENTS } from './ui-achievements';
import { iconEl, type Icon } from './ui-icons';
import { store } from './ui-store';
import { mountStrip } from './stories';
import { carry } from './ui-start';
import type { Shown } from './ui-pages';
import type { MapData } from './ui-map';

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

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', parent?: HTMLElement, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  parent?.appendChild(e);
  return e;
}
const km = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`);

/** Every page but the score (ui-pages.ts), once fetched; null where that failed, and it is tried again on the next opening. */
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
    else if (id === 'badges') this.chosen(b, (m) => m.badgesPage(b));
    else if (id === 'journal') this.chosen(b, (m) => m.journalPage(b, this.score().tripM));
    else if (id === 'settings') this.chosen(b, (m) => m.settingsPage(b));
    else this.chosen(b, (m) => (id === 'you' ? m.youPage(b) : m.tripPage(b, this.save, carry)));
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
    const u = parseFloat(getComputedStyle(this.wrap.parentElement ?? this.wrap).getPropertyValue('--u')) || 1;
    this.chosen(b, (m) => m.mapPage(b, d, u));
  }
}
