// The tablet the child lifts into view: score, badges, the trip journal and the volume.
// A teal foam kid's case, two thumbs holding it, big friendly tabs. Keyboard first:
// ←/→ or 1–4 change page; on Settings ↑/↓ choose a slider and ←/→ move it.

import { ACHIEVEMENTS, BIOMES, BIOME_NAMES } from './ui-achievements';
import { iconEl, type Icon } from './ui-icons';
import { store } from './ui-store';
import { mountStrip } from './stories';
import { TRIPS } from './trips';
import { mountPrefs } from './ui-prefs';
import { mountCam } from './ui-cam';
import { drawMap, mapFacts, type MapData } from './ui-map';

type Page = 'score' | 'map' | 'badges' | 'journal' | 'settings';
const PAGES: { id: Page; label: string; icon: Icon }[] = [
  { id: 'score', label: 'Score', icon: 'star' },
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

export class Tablet {
  open = false;
  private wrap: HTMLDivElement;
  private tabs: HTMLButtonElement[] = [];
  private body: HTMLDivElement;
  private page = 0;
  private row = -1;
  private live = 0;
  private armed = false;
  private armT = 0;

  constructor(root: HTMLElement, private score: () => { score: number; best: number; streak: number; mode: string; tripM: number }, private trip: () => MapData | null = () => null) {
    this.wrap = el('div', 'rtui-tab', root);
    this.wrap.setAttribute('aria-hidden', 'true');
    this.wrap.addEventListener('pointerdown', (e) => {
      if (e.target === this.wrap) this.toggle(false);
    });
    const dev = el('div', 'rtui-dev', this.wrap);
    dev.setAttribute('role', 'dialog');
    dev.setAttribute('aria-label', 'Tablet');
    const bezel = el('div', 'rtui-bezel', dev);
    const screen = el('div', 'rtui-screen', bezel);
    const bar = el('div', 'rtui-tabs', screen);
    PAGES.forEach((p, i) => {
      const b = el('button', '', bar);
      b.type = 'button';
      b.appendChild(iconEl(p.icon));
      el('span', 'lab', b, p.label);
      b.addEventListener('click', () => this.go(i));
      this.tabs.push(b);
    });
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

  /** Open on a page (by id), or put the tablet away if it is already showing that page. */
  openTo(id: Page): void {
    const i = PAGES.findIndex((p) => p.id === id);
    if (this.open && this.page === i) return this.toggle(false);
    this.open = true;
    this.wrap.classList.add('open');
    this.wrap.setAttribute('aria-hidden', 'false');
    this.go(i);
  }

  get pageId(): Page {
    return PAGES[this.page].id;
  }

  toggle(open = !this.open): void {
    this.armed = false;
    this.open = open;
    this.wrap.classList.toggle('open', open);
    this.wrap.setAttribute('aria-hidden', String(!open));
    if (open) this.render();
  }

  go(i: number): void {
    this.page = (i + PAGES.length) % PAGES.length;
    this.row = -1;
    this.armed = false;
    this.tabs.forEach((b, k) => b.classList.toggle('on', k === this.page));
    this.render();
  }

  /** Keys while open. Returns true if used. */
  key(k: string): boolean {
    const settings = PAGES[this.page].id === 'settings';
    if (k >= '1' && k <= String(PAGES.length)) return this.go(+k - 1), true;
    if (settings && (k === 'ArrowDown' || k === 'ArrowUp')) {
      this.row = Math.max(-1, Math.min(VOLS.length - 1, this.row + (k === 'ArrowDown' ? 1 : -1)));
      this.render();
      return true;
    }
    if (k === 'ArrowLeft' || k === 'ArrowRight') {
      const d = k === 'ArrowRight' ? 1 : -1;
      if (settings && this.row >= 0) this.nudge(VOLS[this.row].id, d * 0.05);
      else this.go(this.page + d);
      return true;
    }
    if (k === 'ArrowUp' || k === 'ArrowDown') {
      this.body.scrollBy({ top: k === 'ArrowDown' ? 60 : -60, behavior: 'smooth' });
      return true;
    }
    return false;
  }

  /** Refresh the live numbers now and then while it's open. */
  update(dt: number): void {
    if (!this.open) return;
    if (this.armed && (this.armT -= dt) <= 0) {
      this.armed = false;
      if (PAGES[this.page].id === 'settings') this.render();
    }
    if ((this.live += dt) > 1 && PAGES[this.page].id === 'score') {
      this.live = 0;
      this.render();
    }
  }

  private nudge(id: string, d: number): void {
    const inp = document.getElementById(id) as HTMLInputElement | null;
    if (!inp) return;
    inp.value = String(Math.max(0, Math.min(1, +inp.value + d)));
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    this.render();
  }

  private render(): void {
    const b = this.body;
    const top = b.scrollTop;
    b.replaceChildren();
    b.classList.remove('map');
    const id = PAGES[this.page].id;
    if (id === 'score') this.scorePage(b);
    else if (id === 'map') this.mapPage(b);
    else if (id === 'badges') this.badgesPage(b);
    else if (id === 'journal') this.journalPage(b);
    else this.settingsPage(b);
    b.scrollTop = top;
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
    el('div', 'rtui-hint', b, 'The trip waits while you look. P, Tab or Esc to put the tablet away.');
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
    VOLS.forEach((v, i) => {
      const src = document.getElementById(v.id) as HTMLInputElement | null;
      const r = el('div', `rtui-row${i === this.row ? ' sel' : ''}`, b);
      el('label', '', r, v.label);
      const inp = el('input', '', r);
      inp.type = 'range';
      inp.min = '0';
      inp.max = '1';
      inp.step = '0.01';
      inp.value = src?.value ?? '0.5';
      inp.disabled = !src;
      const out = el('output', '', r, `${Math.round(+inp.value * 100)}%`);
      inp.addEventListener('input', () => {
        if (!src) return;
        src.value = inp.value;
        src.dispatchEvent(new Event('input', { bubbles: true }));
        out.textContent = `${Math.round(+inp.value * 100)}%`;
      });
    });
    // (Music / Stories / Quiet live in the radio strip below, on every page.)
    el('h3', '', b, 'What shows');
    mountPrefs(b, 'rtui-prefs');
    el('div', 'rtui-hint', b, 'Words and scores: the +N points, combos, goals, place cards and badge pop-ups. Touch effects: the glints and sparks over things you touch. Wires still swing and birds still fly either way.');
    el('h3', '', b, 'Your own hand');
    mountCam(b, 'rtui-prefs');
    el('h3', '', b, 'Progress');
    const rs = el('div', 'rtui-reset', b);
    if (!this.armed) {
      const btn = el('button', 'rtui-btn', rs, 'Reset progress');
      btn.type = 'button';
      btn.addEventListener('click', () => {
        this.armed = true;
        this.armT = 8;
        this.render();
      });
      el('span', '', rs, 'clears score, best, badges, journal and trip stats. Volume and look stay.');
    } else {
      el('span', 'warn', rs, 'Really start from nothing?');
      const yes = el('button', 'rtui-btn danger', rs, 'Yes, reset it all');
      yes.type = 'button';
      yes.addEventListener('click', () => resetProgress());
      const no = el('button', 'rtui-btn', rs, 'Keep it');
      no.type = 'button';
      no.addEventListener('click', () => {
        this.armed = false;
        this.render();
      });
    }
    const k = el('div', 'rtui-keys', b);
    const line = (keys: string[], text: string) => {
      const d = el('div', '', k);
      for (const x of keys) el('span', 'rtui-key', d, x);
      d.append(` ${text}`);
    };
    line(['P', 'Tab'], 'bring up or put away the tablet');
    line(['M'], 'the map');
    line(['R'], 'the radio: music or stories');
    line(['H'], 'your own hand, on camera');
    line(['←', '→'], 'change page (or move a chosen slider)');
    line(['↑', '↓'], 'choose a slider');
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
