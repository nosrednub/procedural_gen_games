// All Screens: one world across every monitor, from one browser window.
//
// The world runs once, in a frame (the normal app in screensaver mode) sized
// to the bounding box of all the screens at once, so to the scene it is simply
// one very wide view: people walk off one monitor and onto the next, snow and
// weather carry across, and nothing has to be kept in sync. After each frame
// the app hands its canvas to this page (saver.ts `present`), which copies each
// monitor's slice into a canvas on that monitor: this window for the screen it's
// on, and a small window opened on each other screen.
//
// Chrome and Edge only (the Window Management API); elsewhere it fills one screen.
// Rotating scenes reloads only the frame, so full screen survives it.
// `?sim=1920x1080+0+0,1920x1080+1920+0` simulates a layout in one page, for testing.
import { wireBack } from './home';

interface Screen { left: number; top: number; width: number; height: number; current: boolean; avail?: { left: number; top: number; width: number; height: number } }
interface Slice { ox: number; oy: number; w: number; h: number; ctx: CanvasRenderingContext2D; canvas: HTMLCanvasElement; win: Window | null }
type Details = EventTarget & { screens: (Screen & { availLeft: number; availTop: number; availWidth: number; availHeight: number; isPrimary: boolean })[]; currentScreen: unknown };

wireBack();
const params = new URLSearchParams(location.search);
const num = (k: string) => (params.has(k) && !Number.isNaN(parseFloat(params.get(k)!)) ? parseFloat(params.get(k)!) : undefined);
const $ = (id: string) => document.getElementById(id)!;
const world = $('world') as HTMLIFrameElement;
const note = $('note');
const msg = $('msg');
const say = (text: string, show = true) => ((msg.textContent = text), note.classList.toggle('gone', !show));
const PEOPLE_KEY = 'pixel-scenes-people-v2';
const sim = params.get('sim');

let S = 4; // CSS pixels per world pixel, the same on every screen so things line up
let slices: Slice[] = [];
let popups: Window[] = [];

// ---- Layout: every screen as a rectangle of one shared low-res picture ----------------
function layout(screens: Screen[]) {
  const cur = screens.find((s) => s.current) ?? screens[0];
  S = Math.round(num('px') ?? Math.min(8, Math.max(2, Math.round(cur.height / 300))));
  const minL = Math.min(...screens.map((s) => s.left));
  const minT = Math.min(...screens.map((s) => s.top));
  const rects = screens.map((s) => ({
    s,
    ox: Math.round((s.left - minL) / S),
    oy: Math.round((s.top - minT) / S),
    w: Math.ceil(s.width / S),
    h: Math.ceil(s.height / S),
  }));
  const W = Math.max(...rects.map((r) => r.ox + r.w));
  const H = Math.max(...rects.map((r) => r.oy + r.h));
  // People: the viewer's number is for one screen; more screens, more people (up to the usual 30).
  let people = 6;
  try {
    people = +(localStorage.getItem(PEOPLE_KEY) ?? 6);
  } catch {}
  const area = screens.reduce((a, s) => a + s.width * s.height, 0) / (cur.width * cur.height);
  return { rects, W, H, people: Math.min(30, Math.round(people * area)) };
}

/** (Re)starts the world frame at W x H world pixels; does nothing if it's already that size. */
function startWorld(W: number, H: number, people: number) {
  const q = new URLSearchParams({ saver: params.get('minutes') ?? '', px: String(S), people: String(people) });
  for (const k of ['seed', 'scene', 'trees']) if (params.has(k)) q.set(k, params.get(k)!);
  const src = `index.html?${q}`;
  world.style.width = `${W * S}px`;
  world.style.height = `${H * S}px`;
  if (world.dataset.size !== `${W}x${H}x${S}`) {
    world.dataset.size = `${W}x${H}x${S}`;
    world.src = src;
  }
}

function makeSlice(r: { ox: number; oy: number; w: number; h: number }, canvas: HTMLCanvasElement, win: Window | null): Slice {
  canvas.width = r.w;
  canvas.height = r.h;
  canvas.style.width = `${r.w * S}px`;
  canvas.style.height = `${r.h * S}px`;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return { ...r, canvas, ctx, win };
}

// ---- Each frame: copy every screen's slice out of the world --------------------------
let fade = '';
(window as unknown as { __pixelHost: unknown }).__pixelHost = {
  present(src: HTMLCanvasElement) {
    // The world fades between scenes with CSS opacity, which a copy doesn't carry: mirror it.
    const op = src.ownerDocument.defaultView!.getComputedStyle(src).opacity;
    for (const s of slices) {
      if (s.win?.closed) continue;
      s.ctx.drawImage(src, s.ox, s.oy, s.w, s.h, 0, 0, s.w, s.h);
      if (op !== fade) s.canvas.style.opacity = op;
    }
    fade = op;
  },
};

// ---- Simulated layouts, for checking alignment and speed on one monitor ---------------
if (sim) {
  const screens = sim.split(',').map((t, i) => {
    const m = t.trim().replace(/ /g, '+').match(/^(\d+)x(\d+)([+-]\d+)([+-]\d+)$/);
    if (!m) throw new Error(`bad screen "${t}": use WxH+X+Y`);
    return { width: +m[1], height: +m[2], left: +m[3], top: +m[4], current: i === 0 };
  });
  const { rects, W, H, people } = layout(screens);
  startWorld(W, H, people);
  const box = $('sim');
  box.style.display = 'block';
  const minL = Math.min(...screens.map((s) => s.left));
  const minT = Math.min(...screens.map((s) => s.top));
  const k = Math.min((innerWidth - 40) / (W * S), (innerHeight - 40) / (H * S));
  slices = rects.map((r) => {
    const c = document.createElement('canvas');
    box.append(c);
    const sl = makeSlice(r, c, null);
    // Scaled to fit, each at its place, with a small gap so the seams show.
    Object.assign(c.style, { left: `${20 + (r.s.left - minL) * k}px`, top: `${20 + (r.s.top - minT) * k}px`, width: `${r.w * S * k - 3}px`, height: `${r.h * S * k - 3}px` });
    return sl;
  });
  say(`simulating ${screens.length} screens: ${W}×${H} world pixels at ${S}×, ${people} people`, false);
  (window as unknown as { __screens: unknown }).__screens = { W, H, S, rects: rects.map(({ s, ...r }) => r) };
} else {
  // Before the click: just this screen, so the page isn't empty.
  show([{ left: 0, top: 0, width: screen.width, height: screen.height, current: true }]);
  say('click to fill your screens');
  note.addEventListener('click', () => void fill());
}

function show(screens: Screen[]) {
  const { rects, W, H, people } = layout(screens);
  startWorld(W, H, people);
  const here = rects.find((r) => r.s.current)!;
  slices = [makeSlice(here, $('slice') as HTMLCanvasElement, null)];
  return rects;
}

// ---- Filling the screens ----------------------------------------------------------
async function fill() {
  const getDetails = (window as unknown as { getScreenDetails?: () => Promise<Details> }).getScreenDetails;
  if (!getDetails) {
    // Safari, Firefox: one screen.
    await document.documentElement.requestFullscreen().catch(() => {});
    return say('This browser can only fill one screen. Chrome or Edge can fill them all.', !document.fullscreenElement);
  }
  let state = 'prompt';
  try {
    state = (await navigator.permissions.query({ name: 'window-management' as PermissionName })).state;
  } catch {}
  if (state !== 'granted') {
    // The first time, Chrome asks to "manage windows on all your displays". Asking uses up the click.
    const ok = await getDetails.call(window).then(() => true, () => false);
    return say(ok ? 'Thanks. Click once more to fill your screens.' : 'Chrome isn\'t allowed to place windows on your other screens. Allow "Window management" for this site (address bar, right side), then click again.');
  }
  const details = await getDetails.call(window);
  const screens: Screen[] = details.screens.map((s) => ({
    left: s.left, top: s.top, width: s.width, height: s.height, current: s === details.currentScreen,
    avail: { left: s.availLeft, top: s.availTop, width: s.availWidth, height: s.availHeight },
  }));
  const rects = show(screens);
  await document.documentElement.requestFullscreen({ screen: details.currentScreen } as FullscreenOptions).catch(() => {});
  // One window on each other screen. Named, so clicking again reuses them.
  let blocked = 0;
  rects.forEach((r, i) => {
    if (r.s.current) return;
    const a = r.s.avail ?? r.s;
    const win = window.open('', `pixel-screen-${i}`, `popup,left=${a.left},top=${a.top},width=${a.width},height=${a.height}`);
    if (!win) return void blocked++;
    slices.push(makeSlice(r, screenCanvas(win), win));
    if (!popups.includes(win)) popups.push(win);
  });
  details.addEventListener('screenschange', () => (stop(), say('Your screens changed. Click to fill them again.')), { once: true });
  document.body.classList.add('on');
  if (blocked) say(`${blocked} screen${blocked > 1 ? 's' : ''} still empty: Chrome blocked the window. Allow pop-ups for this site (address bar, right side), then click again.`);
  else say('', false);
}

/** Sets up an opened window as a bare screen: just the slice canvas, full screen on a click. */
function screenCanvas(win: Window): HTMLCanvasElement {
  const d = win.document;
  const old = d.getElementById('slice') as HTMLCanvasElement | null;
  if (old) return old;
  d.title = 'All Screens';
  d.body.style.cssText = 'margin:0;background:#000;overflow:hidden;cursor:none';
  const c = d.createElement('canvas');
  c.id = 'slice';
  c.style.cssText = 'position:fixed;left:0;top:0;image-rendering:pixelated';
  const tip = d.createElement('div');
  tip.textContent = 'click to fill this screen';
  tip.style.cssText = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;font:13px ui-monospace,Menlo,monospace;color:#eef2ff;background:rgba(18,20,38,.55);cursor:pointer';
  d.body.append(c, tip);
  // Full screen needs a click in that window itself; afterwards the tip goes away.
  d.addEventListener('click', () => void d.documentElement.requestFullscreen().catch(() => {}));
  d.addEventListener('fullscreenchange', () => (tip.style.display = d.fullscreenElement ? 'none' : 'flex'));
  d.addEventListener('keydown', onKey);
  return c;
}

// ---- Stopping: Esc on the main screen (or Q anywhere) ends it everywhere ----------------
function stop() {
  for (const w of popups) if (!w.closed) w.close();
  popups = [];
  slices = slices.filter((s) => !s.win);
  document.body.classList.remove('on');
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' || e.key.toLowerCase() === 'q') (stop(), say('click to fill your screens'));
}
addEventListener('keydown', onKey);
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && popups.length) (stop(), say('click to fill your screens'));
});
addEventListener('pagehide', stop);
