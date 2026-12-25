// Road Trip's interface. Self-installing: importing this module builds its own layer and
// styles over the game canvas, listens to progress.ts, and watches the drive (window.__rt)
// for the journal and the badges. Nothing stays on screen: pop-ups appear for a moment and
// fade, and the tablet (P or Tab) is lifted into view only when asked for.
//
// main.ts cooperates by one check in frame(): `if (ui.paused) return void draw();`

import { progress, type GameEvent } from './progress';
import { env } from './env';
import { holdName, holdNext } from './hold';
import { ACHIEVEMENTS, BIOMES, type AchievementDef } from './ui-achievements';
import { stretchName, stretchKey, tripChosen } from './trips';
import { store } from './ui-store';
import { CSS } from './ui-style';
import { Popups } from './ui-popups';
import { Tablet, fetchPages, type Page } from './ui-tablet';
import { choices } from './choices';
import { iconEl } from './ui-icons';
import { installStart } from './ui-start';
import type { Route } from './route';
import { inWindow } from './sight';
import { prefs, WORDS_LABEL } from './ui-prefs';
import { cam, camMenu } from './cam-input';
import { installCamChip } from './ui-cam';
import { side } from './side';

const REF_W = 1344;
const REF_H = 756;

/** What the interface tells the game. */
export const ui = {
  /** True while the tablet is up: the game should stop stepping (but keep drawing). */
  paused: false,
  /** Open or close the tablet from code. */
  toggleTablet: (_open?: boolean) => {},
  /** Open the tablet on the map (M). */
  openMap: () => {},
  /** main.ts hands over each frame it has drawn while the tablet is up (its page may show a picture of it). */
  drawn: null as ((view: HTMLCanvasElement) => void) | null,
  /** The tablet has been lifted on this device before, or pointed out (main.ts): no need to again. */
  known: false,
  knows: () => {},
};
const K_KNOWN = 'rt.tablet';
try {
  ui.known = !!localStorage.getItem(K_KNOWN);
} catch {}

// What main.ts exposes for testing; read loosely, so the interface never breaks the game.
interface Rt {
  drive?: { s: number };
  route?: Route & { stretchAt(s: number): { biome: string; region?: string; i?: number }; crossingAt(s: number, pad?: number): object | null };
  sky?: { night: number };
  hand?: { tip: [number, number]; score: number; mode: string };
  audio?: { sfx(k: string, pan?: number): void };
}
const rt = (): Rt | undefined => (window as unknown as { __rt?: Rt }).__rt;

/** The game's mode: progress.mode, else what __rt reports (refreshed four times a second). */
let modeSeen = 'title';
const mode = () => (progress.mode !== 'title' ? progress.mode : modeSeen);

declare global {
  interface Window {
    __rtui?: typeof ui;
  }
}

function install(): typeof ui {
  if (window.__rtui) return window.__rtui;
  window.__rtui = ui;

  const style = document.createElement('style');
  style.id = 'rtui-style';
  style.textContent = CSS;
  document.head.appendChild(style);
  const root = document.createElement('div');
  root.id = 'rtui';
  document.body.appendChild(root);

  installCamChip(root);

  const chime = () => {
    try {
      rt()?.audio?.sfx('chime', 0);
    } catch {}
  };
  const pops = new Popups(root, chime);
  store.set('tripM', 0);
  const tripSeen = new Set<string>();
  const tripStats = { nightSeenFull: false, prevNight: -1, dark: false, cross: null as object | null, lastS: NaN, place: '' };
  const objLast = new Map<string, number>();

  const scoreNow = () => ({
    score: Math.max(progress.score, rt()?.hand?.score ?? 0),
    best: Math.max(progress.best, progress.score, +(localStorage.getItem('road-trip-best') ?? 0) || 0),
    streak: progress.streak,
    mode: mode(),
    tripM: store.stat('tripM'),
  });
  const tablet = new Tablet(root, scoreNow, () => {
    const r = rt();
    return r?.route && r.drive ? { route: r.route, s: r.drive.s, tripM: store.stat('tripM') } : null;
  }, () => store.save());
  ui.knows = () => {
    ui.known = true;
    try {
      localStorage.setItem(K_KNOWN, '1');
    } catch {}
  };
  tablet.onOpen = () => ui.known || ui.knows();
  // (An hour chosen is not a night sat through, or a sunrise watched.)
  choices.on((k) => k === 'time' && Object.assign(tripStats, { dark: false, nightSeenFull: false }));

  // The corner affordance: shows while the mouse moves, fades after 2 s.
  const corner = document.createElement('button');
  corner.type = 'button';
  corner.className = 'rtui-corner';
  corner.title = 'Tablet (P)';
  corner.appendChild(iconEl('tablet'));
  const ck = document.createElement('span');
  ck.className = 'rtui-key';
  ck.textContent = 'P';
  corner.appendChild(ck);
  // (Under a finger the corner opens the quick menu instead: everything the keys do.)
  const touchUI = () => document.body.classList.contains('touch');
  corner.addEventListener('click', () => (touchUI() ? quickToggle() : toggle()));
  root.appendChild(corner);
  let cornerT = 0;
  // (A real mouse only: iOS Safari sends a fake mouse move with every tap, and anything that
  // appears on it makes Safari treat the tap as a hover and drop the click.)
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    cornerT = 2;
    corner.classList.add('on');
  });
  // Touch screens have no keyboard and no hovering: any touch brings the button back for a few
  // seconds (longer when setting off), and it fades again so nothing stays over the view.
  addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'mouse' || tablet.open) return;
      // Only a touch on the picture itself: a button appearing under a tap on another button
      // makes iOS Safari take the tap as a hover and drop the click (the title card's buttons).
      if ((e.target as Element | null)?.tagName !== 'CANVAS') return;
      cornerT = Math.max(cornerT, 4);
      corner.classList.add('on');
    },
    { passive: true },
  );

  // ---- The quick menu: a short list under the corner button (touch), or in the middle, opened by a fist on camera ----
  const quick = document.createElement('div');
  quick.className = 'rtui-quick';
  quick.setAttribute('role', 'menu');
  root.appendChild(quick);
  let quickT = 0;
  /** As if the key were pressed: main.ts and the tablet decide what it does now. */
  const press = (key: string) => dispatchEvent(new KeyboardEvent('keydown', { key }));
  const outsideNow = () => document.body.classList.contains('outside') || !!document.querySelector('#rt-out-btn.show[data-k="inside"]');
  const QUICK: { label: () => string; act: () => void }[] = [
    { label: () => '✕  Close', act: () => {} },
    { label: () => 'Tablet', act: () => toggle(true) },
    { label: () => 'You and the car', act: () => openPage('you') },
    { label: () => 'The trip: weather, time, places', act: () => openPage('trip') },
    { label: () => 'Map', act: () => openMap() },
    { label: () => 'Radio: music / stories', act: () => press('r') },
    { label: () => (env.window > 0.5 ? 'Wind the window down' : 'Wind the window up'), act: () => (env.windowUser = env.window > 0.5 ? 0 : 1) },
    { label: () => (outsideNow() ? 'Back inside the car' : 'Step outside the car'), act: () => press('o') },
    { label: () => (cam.on ? 'Stop following your hand' : 'Follow your hand on camera'), act: () => press('h') },
    { label: () => `In the hand: ${holdName()}`, act: holdNext },
    { label: () => 'Next landscape', act: () => press('n') },
    { label: () => 'Look down at your feet', act: () => press('l') },
    { label: () => (choices.get('pixel') ? 'Full resolution look' : 'Pixel art look'), act: () => press('k') },
    {
      label: () => `Words and scores: ${WORDS_LABEL.find(([k]) => k === prefs.words)?.[1] ?? ''}`,
      act: () => prefs.setWords(WORDS_LABEL[(WORDS_LABEL.findIndex(([k]) => k === prefs.words) + 1) % WORDS_LABEL.length][0]),
    },
    { label: () => 'Back to the start', act: () => press('Escape') },
  ];
  const qbtns = QUICK.map((q) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    b.addEventListener('click', () => {
      q.act();
      // (Words, and what the hand holds, cycle in place; the rest close the menu.)
      if (/^(Words|In the hand)/.test(q.label())) return void quickDraw();
      quickToggle(false);
    });
    quick.appendChild(b);
    return b;
  });
  const how = document.createElement('div');
  how.className = 'rtui-how';
  how.textContent = 'Point at one, then pinch and hold to choose it. Or hold a fist to close.';
  quick.appendChild(how);
  function quickDraw() {
    QUICK.forEach((q, i) => (qbtns[i].textContent = q.label()));
  }
  /** `byHand`: opened by a fist on camera. The hand then points at the buttons, so they are larger and in the middle. */
  function quickToggle(open = !quick.classList.contains('open'), byHand = false) {
    if (open) quickDraw();
    quick.classList.toggle('open', open);
    quick.classList.toggle('hand', open && byHand);
    camMenu.open = open && byHand;
    point(-1);
    rects = null;
    quickT = 10;
    if (open && !byHand) cornerT = Math.max(cornerT, 10);
  }
  // The hand on camera (cam-input.ts): the button nearest to where it points is lit; closing the hand presses it.
  let lit = -1;
  function point(i: number) {
    if (i === lit) return;
    qbtns[lit]?.classList.remove('lit');
    qbtns[(lit = i)]?.classList.add('lit');
  }
  /** The menu's and its buttons' boxes, measured when it opens or changes (not every frame). */
  let rects: { box: DOMRect; b: DOMRect[] } | null = null;
  addEventListener('resize', () => (rects = null));
  /** Where the hand points (px). */
  const spot: [number, number] = [0, 0];
  camMenu.act = (what) => {
    if (what === 'open') return tablet.open || mode() === 'title' ? undefined : quickToggle(true, true);
    if (what === 'close') return quickToggle(false);
    if (what === 'pick') return (rects = null), qbtns[lit]?.click();
    quickT = 10;
    // (The middle of the hand's box covers the whole menu: no need to stretch for the corners.)
    rects ??= { box: quick.getBoundingClientRect(), b: qbtns.map((b) => b.getBoundingClientRect()) };
    const { box } = rects;
    const mid = (k: number) => Math.min(1, Math.max(0, (k - 0.22) / 0.56));
    const x = box.left + box.width * mid(camMenu.u);
    const y = box.top + box.height * mid(camMenu.v);
    const far = rects.b.map((r) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom)));
    (spot[0] = x), (spot[1] = y);
    const near = far.indexOf(Math.min(...far));
    // (A little past the edge before the next one lights: a trembling hand doesn't flicker between two.)
    if (lit < 0 || far[lit] > far[near] + 7) point(near);
    // (Closing takes as long as opening did: never by a slip.)
    camMenu.need = lit === 0 ? 0.8 : 0.35;
  };
  /** Where the hand points while the menu is open. */
  const dot = document.createElement('div');
  dot.className = 'rtui-point';
  root.appendChild(dot);
  /** Fills round the child's hand, or that dot, while the fist or the pinch is held. */
  const ring = document.createElement('div');
  ring.className = 'rtui-fist';
  root.appendChild(ring);
  function drawRing() {
    if (!cam.on) return void (dot.classList.remove('on'), ring.classList.remove('on'));
    const open = camMenu.open && lit >= 0;
    const full = Math.max(camMenu.hold, camMenu.press);
    const base = root.getBoundingClientRect();
    const at = open ? [spot[0] - base.left, spot[1] - base.top] : handXY() ?? [frame.w / 2, frame.h * 0.6];
    dot.classList.toggle('on', open);
    dot.classList.toggle('shut', camMenu.press > 0);
    if (open) dot.style.transform = `translate(${at[0].toFixed(1)}px, ${at[1].toFixed(1)}px)`;
    ring.classList.toggle('on', full > 0);
    if (!full) return;
    ring.style.transform = `translate(${at[0].toFixed(1)}px, ${at[1].toFixed(1)}px)`;
    ring.style.setProperty('--p', `${(full * 360).toFixed(0)}deg`);
  }
  // A touch anywhere else puts it away.
  addEventListener(
    'pointerdown',
    (e) => {
      if (!quick.classList.contains('open')) return;
      const t = e.target as Node | null;
      if (t && (quick.contains(t) || corner.contains(t))) return void (quickT = 10);
      quickToggle(false);
    },
    { capture: true, passive: true },
  );

  function toggle(open = !tablet.open) {
    tablet.toggle(open);
    lifted(open);
    if (open) quickToggle(false);
    root.classList.toggle('hush', open || mode() === 'title');
    corner.classList.toggle('on', !open && (corner.classList.contains('stay') || corner.classList.contains('on')));
  }
  /** The ride waits while it is up, and its page may want each frame drawn meanwhile. */
  function lifted(open: boolean) {
    ui.paused = open;
    ui.drawn = open ? (v) => tablet.shown?.drawn?.(v) : null;
  }
  ui.toggleTablet = toggle;
  /** M: the map. Opens the tablet on it (and so pauses the trip); M again puts it away. */
  function openMap() {
    if (tablet.open && tablet.pageId === 'map') return toggle(false);
    openPage('map');
  }
  function openPage(id: Page) {
    if (tablet.open && tablet.pageId === id) return;
    tablet.openTo(id);
    lifted(true);
    quickToggle(false);
    root.classList.add('hush');
    corner.classList.remove('on');
  }
  ui.openMap = openMap;

  // Keys: in the capture phase, before main.ts sees them. While the tablet is up it keeps the keys.
  addEventListener(
    'keydown',
    (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      const k = e.key;
      if (t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && (t as HTMLInputElement).type === 'text'))) {
        // (Typing into the tablet is nobody else's; only the keys that leave the box are the tablet's.)
        if (tablet.open) e.stopImmediatePropagation();
        if (!tablet.open || !['ArrowUp', 'ArrowDown', 'Escape', 'Tab'].includes(k)) return;
        e.preventDefault();
        return void (k === 'Escape' || k === 'Tab' ? toggle(false) : tablet.key(k));
      }
      const toggleKey = k === 'p' || k === 'P' || (k === 'Tab' && (tablet.open || mode() !== 'title'));
      if (k === 'm' || k === 'M') {
        if (e.repeat) return void e.preventDefault();
        openMap();
      } else if (toggleKey) {
        if (e.repeat) return void e.preventDefault();
        toggle();
      } else if (tablet.open) {
        if (k === 'Escape') toggle(false);
        else tablet.key(k);
      } else if (k === 'Escape' && quick.classList.contains('open') && e.isTrusted) quickToggle(false);
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    { capture: true },
  );

  // ---- Achievements ----
  const iconFor = (id: string) => ACHIEVEMENTS.find((a) => a.id === id)?.icon ?? 'medal';
  function earn(a: AchievementDef | { id: string; title: string; text?: string }) {
    if (store.data.earned[a.id]) return;
    store.data.earned[a.id] = Date.now();
    store.dirty = true;
    store.save();
    if (prefs.words !== 'off') pops.achievement(a.title, a.text, iconFor(a.id));
  }
  function check() {
    for (const a of ACHIEVEMENTS) if (!store.data.earned[a.id] && store.stat(a.stat) >= a.goal) earn(a);
  }

  // ---- Seen things go in the journal ----
  function see(id: string, title: string) {
    const first = !tripSeen.has(id);
    tripSeen.add(id);
    const ever = store.see(id, title, first);
    if (id.startsWith('biome:')) store.max('biomes', BIOMES.filter((b) => store.data.journal[`biome:${b}`]).length);
    if (id === 'time:sunrise') store.max('sunrises', 1);
    if (id.includes('snow')) store.max('snow', 1);
    // A quiet note the first time ever, for landscapes and animals.
    if (ever && /^(biome|place|animal|bridge):/.test(id) && mode() !== 'title' && prefs.words !== 'off') pops.note('New in the journal', title, 'journal');
  }

  // ---- Events from the game ----
  progress.on((e: GameEvent) => {
    const quiet = tablet.open || mode() === 'title';
    switch (e.kind) {
      case 'toast': {
        if (quiet || prefs.words !== 'all') break; // (scoring goes on; only the words are hidden)
        // Points sit on what earned them, in a window: one with no place, or a place outside the
        // window openings, is dropped (logged for testing), never parked somewhere else.
        if (frame.cw < 100 || !e.at || !Number.isFinite(e.at[0]) || !Number.isFinite(e.at[1]) || !inWindow(e.at[0] * REF_W, e.at[1] * REF_H)) {
          strayToast(e.text, e.sub, e.at, 'no place in a window');
          break;
        }
        const xy: [number, number] = [side.x(e.at[0], 1) * frame.cw + frame.ox, e.at[1] * frame.ch + frame.oy];
        // (Where it ended up, after stepping clear of the others, must still be in a window.)
        const inWin = (x: number, y: number) => frame.u > 0 && inWindow(side.x((x - frame.ox) / frame.u), (y - frame.oy) / frame.u);
        const end = pops.toast(e.text, e.sub, xy, undefined, inWin);
        if (!end || !inWin(end[0], end[1])) strayToast(e.text, e.sub, end ? [side.x((end[0] - frame.ox) / frame.cw, 1), (end[1] - frame.oy) / frame.ch] : undefined, 'placed outside the windows');
        break;
      }
      case 'objective': {
        const kind = /^[a-z]+/.exec(e.id)?.[0] ?? '';
        // A value lower than last time means the objective started over.
        const prev = objLast.get(e.id) ?? 0;
        const d = e.value >= prev ? e.value - prev : e.value;
        objLast.set(e.id, e.value);
        if (kind === 'post') store.add('posts', d);
        else if (kind === 'animal') store.add('waves', d);
        else if (kind === 'wire') store.max('wireBest', e.value);
        if (!quiet && (prefs.words === 'all' || (prefs.words === 'milestones' && e.done))) pops.objective(e);
        break;
      }
      case 'combo':
        if (!quiet && prefs.words === 'all') pops.comboEvent(e.name, e.n);
        break;
      case 'prompt':
        if ((!quiet && prefs.words !== 'off') || e.off) pops.promptEvent(e as typeof e & { value?: number });
        break;
      case 'achievement':
        earn({ id: e.id.startsWith('game:') || ACHIEVEMENTS.some((a) => a.id === e.id) ? e.id : `game:${e.id}`, title: e.title, text: e.text });
        break;
      case 'seen':
        see(e.id, e.title);
        break;
    }
    check();
  });

  // ---- Watching the drive: distance, landscapes, bridges, night and morning, snow ----
  function watch() {
    const r = rt();
    modeSeen = r?.hand?.mode ?? 'title';
    if (mode() === 'title' || !r?.drive) {
      tripStats.lastS = NaN;
      tripStats.place = '';
      return;
    }
    const s = r.drive.s;
    const d = s - tripStats.lastS;
    // Only real driving counts (a debug jump moves far in one look).
    if (d > 0 && d < 200) {
      store.add('tripM', d);
      store.add('lifeM', d);
      const n = r.sky?.night ?? 0;
      if (n > 0.9) tripStats.nightSeenFull = true;
    }
    tripStats.lastS = s;
    if (r.route) {
      const st = r.route.stretchAt(s);
      const name = stretchName(st);
      see(stretchKey(st), name);
      // Into a new landscape (or setting off): where we are, for a moment.
      const place = `${st.region ?? ''}|${stretchKey(st)}`;
      if (place !== tripStats.place) {
        tripStats.place = place;
        if (prefs.words !== 'off') pops.placeCard(st.place ? tripChosen!.region : st.region ?? '', name);
      }
      const c = r.route.crossingAt(s);
      if (tripStats.cross && c !== tripStats.cross) store.add('bridges', 1);
      tripStats.cross = c;
    }
    if (r.sky) {
      const n = r.sky.night;
      // Sunrise: from dark back to light. Through the night: a full night first.
      if (n > 0.6) tripStats.dark = true;
      else if (n < 0.3 && tripStats.dark) {
        tripStats.dark = false;
        store.add('sunrises', 1);
        if (tripStats.nightSeenFull) store.max('throughNight', 1);
      }
    }
    if (env.snow > 0.25 || env.snowCover > 0.6) store.max('snow', 1);
    check();
    store.save();
  }

  /** Toasts that had nowhere in a window to go (window.__toastStray, for testing; a console warning too). */
  const strays: { t: number; text: string; sub?: string; at?: [number, number]; why: string }[] = [];
  // (And the events themselves, so that a test can send one.)
  Object.assign(window, { __toastStray: strays, __progress: progress });
  function strayToast(text: string, sub: string | undefined, at: [number, number] | undefined, why: string): void {
    strays.push({ t: Math.round(performance.now()), text, sub, at, why });
    if (strays.length > 100) strays.shift();
    console.warn(`[toast] ${why}: ${text} ${sub ?? ''} at ${at ? at.map((v) => v.toFixed(3)).join(',') : 'none'}`);
  }

  // ---- The frame we draw over: the game canvas's box on screen ----
  // The layer covers the part of the canvas that is on screen (the canvas may be cropped to
  // cover the window); ox/oy is where the canvas's own corner sits relative to the layer.
  const frame = { w: innerWidth, h: innerHeight, u: 1, ox: 0, oy: 0, cw: innerWidth, ch: innerHeight };
  function measure() {
    const c = document.getElementById('view');
    const b = c?.getBoundingClientRect();
    const box = b && b.width > 10 ? b : { left: 0, top: 0, width: innerWidth, height: (innerWidth * REF_H) / REF_W };
    const l = Math.max(0, box.left);
    const t = Math.max(0, box.top);
    const r = Math.min(innerWidth, box.left + box.width);
    const btm = Math.min(innerHeight, box.top + box.height);
    root.style.left = `${l}px`;
    root.style.top = `${t}px`;
    root.style.width = `${r - l}px`;
    root.style.height = `${btm - t}px`;
    frame.w = r - l;
    frame.h = btm - t;
    frame.ox = box.left - l;
    frame.oy = box.top - t;
    frame.cw = box.width;
    frame.ch = box.height;
    frame.u = box.width / REF_W;
    root.style.setProperty('--u', frame.u.toFixed(4));
    tablet.fit(frame.w, frame.h, frame.u);
  }
  function handXY(): [number, number] | null {
    const tip = rt()?.hand?.tip;
    return tip ? [side.x(tip[0]) * frame.u + frame.ox, tip[1] * frame.u + frame.oy] : null;
  }
  measure();
  addEventListener('resize', measure);

  let last = performance.now();
  let modeWas = 'title';
  let watchT = 0;
  let measureT = 0;
  /** Seconds of riding till then. */
  let settled = 12;
  function tick(now: number) {
    requestAnimationFrame(tick);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if ((measureT -= dt) <= 0) {
      measureT = 0.5;
      measure();
    }
    pops.quiet = tablet.open || mode() === 'title';
    root.classList.toggle('hush', pops.quiet);
    pops.update(dt, handXY, frame);
    tablet.update(dt);
    drawRing();
    // (The tablet put away by its own ✕ or a tap beside it: the trip goes on.)
    if (ui.paused && !tablet.open) toggle(false);
    if (quick.classList.contains('open') && (quickT -= dt) <= 0) quickToggle(false);
    // Setting off (from the title card) under a finger: the corner shows a while, so it's found.
    const m = mode();
    if (m !== modeWas && modeWas === 'title' && touchUI()) (cornerT = 8), corner.classList.add('on');
    // The tablet's pages of choices are fetched once the ride has settled, out of everything's way: there when first wanted, and offline.
    if (m !== 'title' && settled > 0 && (settled -= dt) <= 0) void fetchPages();
    modeWas = m;
    if ((cornerT -= dt) <= 0 && corner.classList.contains('on') && !corner.classList.contains('stay') && document.activeElement !== corner) corner.classList.remove('on');
    if ((watchT -= dt) <= 0) {
      watchT = 0.25;
      if (!ui.paused) watch();
    }
  }
  requestAnimationFrame(tick);
  addEventListener('pagehide', () => store.save());
  return ui;
}

install();
installStart();
