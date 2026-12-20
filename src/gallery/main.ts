// Twelve Little Scenes: an advent calendar of tiny living Christmas dioramas.
// Each box is its own small world (see diorama.ts); all twelve are drawn into
// one low-res frame with PixelPass.renderCells, so they share one pixel grid,
// palette and dither. Click a box to open it large; Esc or "back" returns.
import { coarse, canFullscreen, toggleFullscreen } from '../engine/mobile';
import * as THREE from 'three';
import { Ambience, Volumes, STYLES, StyleId } from '../engine/audio';
import { PixelPass } from '../engine/pixel';
import type { Mood } from '../engine/scene';
import type { Sfx, Cue } from '../engine/world';
import { RNG, clamp } from '../engine/rng';
import { Diorama } from './diorama';
import { specs } from './boxes';
import { wireBack } from '../engine/home';
wireBack(); // first, before anything that waits (the start screen)

// ---- Where we start: the viewer's place survives reloads -------------------------------------
// A republished artifact hands us a `hot` snapshot; our own reloads (new seed,
// or a plain refresh) carry the state in sessionStorage; the URL is the fallback.
type Boot = { seed?: number; open?: number; clock?: number; moving?: boolean; started?: boolean };
type Hot = { data?: Boot; ready?(start: (d?: Boot) => void): void; snapshot?(take: () => Boot): void };
const KEY = 'pixel-scenes-gallery-next';
const hot = (window as unknown as { claude?: { hot?: Hot } }).claude?.hot;
const restored: Boot = await new Promise((res) => {
  if (!hot?.ready) return res(hot?.data ?? {});
  const t = setTimeout(() => res(hot.data ?? {}), 1500);
  hot.ready((d) => (clearTimeout(t), res(d ?? hot.data ?? {})));
});
let carried: Boot = {};
try {
  carried = JSON.parse(sessionStorage.getItem(KEY) ?? '{}');
  sessionStorage.removeItem(KEY);
} catch {}
const params = new URLSearchParams(location.search);
const urlSeed = parseInt(params.get('seed') ?? '', 10);
// A seed typed into the URL wins over a carried one (it is a deliberate choice).
if (!Number.isNaN(urlSeed) && carried.seed !== undefined && carried.seed !== urlSeed) carried = {};
const boot: Boot = { ...restored, ...carried };
let seed = boot.seed ?? urlSeed;
if (Number.isNaN(seed)) seed = Math.floor(Math.random() * 1e6);
params.set('seed', String(seed));
const setUrl = () => {
  try {
    history.replaceState(null, '', `?${params}`);
  } catch {}
};
setUrl();
const $ = (id: string) => document.getElementById(id)!;

// ---- Renderer and the pixel pipeline -------------------------------------------------------------
const canvas = $('view') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.BasicShadowMap;
renderer.info.autoReset = false;
const pass = new PixelPass(renderer, params.get('dither') === '0' ? 0 : 1);

const FRAME = 0x2a1018; // the calendar's deep wine-red board
const GOLD = new THREE.Scene();
GOLD.background = new THREE.Color(0xb08a3a);
const goldCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

// ---- The twelve dioramas -------------------------------------------------------------------------
const boxes = specs().map((s, i) => new Diorama(s, seed, i));
type R = { x: number; y: number; w: number; h: number };
const rects: R[] = boxes.map(() => ({ x: 0, y: 0, w: 1, h: 1 }));
let open = boot.open !== undefined && boot.open >= 0 && boot.open < 12 ? boot.open : -1;

// renderCells sets the viewport and scissor on the renderer, but each diorama's
// shadow pass re-binds the render target afterwards, which restores the
// target's OWN viewport (full frame). So each scene also puts its box on the
// target itself just before it renders, and takes it off again after.
boxes.forEach((d, i) => {
  d.scene.onBeforeRender = (r) => {
    const rt = r.getRenderTarget();
    if (!rt) return;
    const b = open === i ? { x: 0, y: 0, w: rt.width, h: rt.height } : rects[i];
    rt.viewport.set(b.x, rt.height - b.y - b.h, b.w, b.h);
    rt.scissor.copy(rt.viewport);
    rt.scissorTest = true;
  };
  d.scene.onAfterRender = (r) => {
    const rt = r.getRenderTarget();
    if (!rt) return;
    rt.viewport.set(0, 0, rt.width, rt.height);
    rt.scissor.set(0, 0, rt.width, rt.height);
    rt.scissorTest = false;
  };
});

// Each box drifts slowly through its own stretch of the day, so the grid keeps its mix.
const drift = boxes.map((_, i) => {
  const r = new RNG(seed * 31 + i * 977 + 5);
  return { period: r.range(540, 900), phase: r.range(0, Math.PI * 2), swing: boxes[i].spec.swing ?? 0.035 };
});
let clock = boot.clock ?? 0;
let moving = boot.moving ?? true;
const setTimes = () =>
  boxes.forEach((d, i) => {
    const s = drift[i];
    d.time = d.spec.time + s.swing * Math.sin((clock / s.period) * Math.PI * 2 + s.phase);
  });
setTimes();

// ---- Layout: 4x3 landscape, 3x4 portrait, 2x6 narrow phones ------------------------------------------
let lowW = 1;
let lowH = 1;
let scale = 1;
let cols = 4;
let rows = 3;
const overlay = $('boxes');
const tiles = boxes.map((d, i) => {
  const el = document.createElement('div');
  el.className = 'tile';
  el.innerHTML = `<span class="num">${i + 1}</span><span class="label">${d.spec.title}</span>`;
  el.addEventListener('click', () => setOpen(i));
  overlay.appendChild(el);
  return el;
});

const GROW = 1.3; // an opened box shows a bit more of its surroundings
function layout() {
  const px = parseFloat(params.get('px') ?? '');
  scale = px > 0 ? Math.round(px) : clamp(Math.round(innerHeight / 340), 2, 8);
  if (innerWidth < 520 && innerHeight > innerWidth) scale = Math.min(scale, 2);
  lowW = Math.ceil(innerWidth / scale);
  lowH = Math.ceil(innerHeight / scale);
  pass.setSize(lowW, lowH, scale);
  const aspect = innerWidth / innerHeight;
  [cols, rows] = aspect >= 1 ? [4, 3] : innerWidth < 560 ? [2, 6] : [3, 4];
  const F = Math.min(lowW, lowH) > 260 ? 4 : 3; // the board between windows, in low-res pixels
  const bw = Math.floor((lowW - (cols + 1) * F) / cols);
  const bh = Math.floor((lowH - (rows + 1) * F) / rows);
  const ox = Math.floor((lowW - (cols * bw + (cols - 1) * F)) / 2);
  const oy = Math.floor((lowH - (rows * bh + (rows - 1) * F)) / 2);
  boxes.forEach((d, i) => {
    const r = rects[i];
    r.x = ox + (i % cols) * (bw + F);
    r.y = oy + Math.floor(i / cols) * (bh + F);
    r.w = bw;
    r.h = bh;
    if (open !== i) d.fit(bw, bh);
    const el = tiles[i];
    Object.assign(el.style, { left: `${r.x * scale}px`, top: `${r.y * scale}px`, width: `${r.w * scale}px`, height: `${r.h * scale}px` });
  });
  if (open >= 0) boxes[open].fit(lowW, lowH, GROW);
}

function setOpen(i: number) {
  const was = open;
  open = i;
  document.body.classList.toggle('opened', open >= 0);
  $('open-title').textContent = open >= 0 ? `${open + 1} · ${boxes[open].spec.title}` : '';
  if (was >= 0 && was !== open) boxes[was].fit(rects[was].w, rects[was].h);
  if (open >= 0) boxes[open].fit(lowW, lowH, GROW);
  params.set('open', String(open + 1));
  if (open < 0) params.delete('open');
  setUrl();
}
if (params.has('open')) {
  // An open box named in the URL wins (on a plain reload the two agree anyway).
  const o = parseInt(params.get('open') ?? '', 10);
  if (o >= 1 && o <= 12) open = o - 1;
}
addEventListener('resize', layout);
layout();
setOpen(open);
$('back').addEventListener('click', () => setOpen(-1));

// ---- Audio: one cosy ambience for the page; every box's little sounds, very quiet ---------------
const MOOD: Mood = { scale: 'lydian', roots: [50, 52, 53, 55], bpm: [66, 78], lead: 'celesta', bed: 'village', density: 0.4, padCutoff: 1300, style: 'musicbox' };
const audio = new Ambience(seed, MOOD);
const FOOT: Sfx[] = ['snow', 'paw', 'wood', 'stone', 'leaf'];
let sfxN = 0;
let lastCue = -99;
let t = 0;
boxes.forEach((d, i) => {
  // Pan by where the box sits on screen (a little of the in-box position on top).
  const at = () => ((rects[i].x + rects[i].w / 2) / lowW) * 2 - 1;
  d.shared.onSfx = (kind: Sfx, pan: number) => {
    if (open >= 0) {
      if (open === i) audio.sfx(kind, pan); // the open box: its own sounds, as in the scenes
      return;
    }
    // In the grid: thin them out a lot (footsteps most), so twelve boxes stay a murmur.
    sfxN++;
    if (FOOT.includes(kind) ? sfxN % 7 : sfxN % 3) return;
    audio.sfx(kind, clamp(at() * 0.85 + pan * 0.15, -1, 1));
  };
  d.shared.onCue = (name: Cue, pan: number) => {
    if (open >= 0 && open !== i) return;
    if (open < 0 && t - lastCue < 8) return;
    lastCue = t;
    audio.cue(name, open >= 0 ? pan : at());
  };
});

const VOL_KEY = 'pixel-scenes-volume-v2';
let vols: Volumes = { master: 0.2, music: 0.8, ambience: 0.8 };
try {
  vols = { ...vols, ...JSON.parse(localStorage.getItem(VOL_KEY) ?? '{}') };
} catch {}
audio.setVolumes(vols);
for (const k of ['master', 'music', 'ambience'] as const) {
  const input = $(`v-${k}`) as HTMLInputElement;
  input.value = String(vols[k]);
  input.addEventListener('input', () => {
    vols[k] = +input.value;
    audio.setVolumes(vols);
    try {
      localStorage.setItem(VOL_KEY, JSON.stringify(vols));
    } catch {}
  });
}

const STYLE_KEY = 'pixel-scenes-style';
const styleSel = $('c-style') as HTMLSelectElement;
styleSel.add(new Option(`page default (${STYLES.find((x) => x.id === MOOD.style)?.label})`, ''));
for (const st of STYLES) styleSel.add(new Option(st.label, st.id));
try {
  styleSel.value = localStorage.getItem(STYLE_KEY) ?? '';
} catch {}
const applyStyle = () => audio.setStyle((styleSel.value || MOOD.style || 'ambient') as StyleId);
applyStyle();
styleSel.addEventListener('change', () => {
  applyStyle();
  try {
    localStorage.setItem(STYLE_KEY, styleSel.value);
  } catch {}
});

// ---- Controls --------------------------------------------------------------------------------------
let started = false;
const state = (): Boot => ({ seed, open, clock, moving, started });
hot?.snapshot?.(state);
// A plain reload keeps the place too (and a new seed is a reload with the rest carried over).
addEventListener('pagehide', () => {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(state()));
  } catch {}
});
const go = (next: number) => {
  seed = next;
  params.set('seed', String(seed));
  setUrl();
  location.reload(); // pagehide carries open box, clock and the started state
};
const seedIn = $('c-seed') as HTMLInputElement;
seedIn.value = String(seed);
seedIn.addEventListener('change', () => {
  const v = parseInt(seedIn.value, 10);
  if (Number.isNaN(v) || v === seed) return void (seedIn.value = String(seed));
  go(Math.max(0, v));
});
const newSeed = () => go(Math.floor(Math.random() * 1e6));
$('c-new').addEventListener('click', newSeed);
const autoIn = $('c-auto') as HTMLInputElement;
autoIn.checked = moving;
autoIn.addEventListener('change', () => (moving = autoIn.checked));
const muteBtn = $('c-mute');
const toggleMute = () => (muteBtn.textContent = audio.toggleMute() ? 'unmute' : 'mute');
muteBtn.addEventListener('click', toggleMute);
if (!canFullscreen) $('c-full').hidden = true;
if (coarse()) {
  const p = document.querySelector('#start p');
  if (p) p.textContent = 'tap to begin · sound on';
}
$('c-full').addEventListener('click', toggleFullscreen);
for (const el of document.querySelectorAll<HTMLElement>('.panel select, .panel button, .panel input[type=checkbox], .panel input[type=range]'))
  el.addEventListener(el instanceof HTMLButtonElement ? 'click' : 'change', () => el.blur());

const uis = [$('ctl'), $('vol'), $('back')];
let hudHidden = false;
let idleTimer = 0;
const setIdle = (on: boolean) => {
  document.body.classList.toggle('idle', on);
  uis.forEach((u) => u.classList.toggle('idle', on || hudHidden));
};
const activity = () => {
  setIdle(false);
  clearTimeout(idleTimer);
  idleTimer = window.setTimeout(() => setIdle(true), document.body.classList.contains('touch') ? 5000 : 2500);
};
addEventListener('pointermove', activity);
addEventListener('keydown', activity);
// A finger never "moves" before it touches: any press or release counts as activity.
addEventListener('pointerdown', activity, { capture: true, passive: true });
addEventListener('pointerup', activity, { passive: true });
activity();

const begin = () => {
  started = true;
  audio.start().catch((e: unknown) => console.warn('audio start failed', e));
  $('start').classList.add('gone');
};
// iOS only unlocks audio on a finished gesture, so begin on click, not on press.
$('start').addEventListener('click', begin);
if (boot.started) {
  started = true;
  $('start').classList.add('gone');
  const resume = () => {
    removeEventListener('click', resume);
    removeEventListener('touchend', resume);
    removeEventListener('keydown', resume);
    begin();
  };
  addEventListener('click', resume);
  addEventListener('touchend', resume);
  addEventListener('keydown', resume);
}
const inControl = (e: Event) => e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLButtonElement;
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || inControl(e)) return;
  switch (e.key.toLowerCase()) {
    case 'escape': setOpen(-1); break;
    case 'f': toggleFullscreen(); break;
    case 'm': toggleMute(); break;
    case 'h': hudHidden = !hudHidden; setIdle(document.body.classList.contains('idle')); break;
    case 'n': newSeed(); break;
    case 'arrowright': if (open >= 0) setOpen((open + 1) % 12); break;
    case 'arrowleft': if (open >= 0) setOpen((open + 11) % 12); break;
  }
});

// ---- Main loop ---------------------------------------------------------------------------------------
const cells: { scene: THREE.Scene; camera: THREE.Camera; x: number; y: number; w: number; h: number }[] = [];
const stats = { fps: 60, ms: 0, calls: 0, tris: 0 };
const statsEl = params.has('stats') ? $('stats') : null;
if (statsEl) statsEl.hidden = false;
let last = performance.now();
let wasDark = false;
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  t += dt;
  const t0 = performance.now();
  if (moving) clock += dt;
  setTimes();
  let night = 0;
  let energy = 0;
  let gust = 0;
  for (const d of boxes) {
    d.update(dt, t);
    night += d.shared.night;
    energy += d.shared.energy;
    gust += d.shared.gust;
  }
  const focus = open >= 0 ? boxes[open].shared : null;
  night = focus ? focus.night : night / 12;
  const dark = night > 0.5;
  if (dark !== wasDark) {
    wasDark = dark;
    audio.cue(dark ? 'dusk' : 'dawn', 0);
  }
  audio.setNight(night);
  audio.setEnergy(focus ? focus.energy : energy / 12);
  audio.setIntensity((focus ? focus.gust : gust / 12) * 0.6);

  cells.length = 0;
  if (open >= 0) cells.push({ scene: boxes[open].scene, camera: boxes[open].cam.camera, x: 0, y: 0, w: lowW, h: lowH });
  else
    boxes.forEach((d, i) => {
      const r = rects[i];
      cells.push({ scene: GOLD, camera: goldCam, x: r.x - 1, y: r.y - 1, w: r.w + 2, h: r.h + 2 }); // a thin gold edge round each window
      cells.push({ scene: d.scene, camera: d.cam.camera, x: r.x, y: r.y, w: r.w, h: r.h });
    });
  renderer.info.reset();
  pass.renderCells(cells, FRAME);
  const ms = performance.now() - t0;
  stats.ms += (ms - stats.ms) * 0.05;
  stats.fps += (1 / Math.max(dt, 1e-3) - stats.fps) * 0.05;
  stats.calls = renderer.info.render.calls;
  stats.tris = renderer.info.render.triangles;
  if (statsEl && Math.floor(t * 2) !== Math.floor((t - dt) * 2))
    statsEl.textContent = `${stats.fps.toFixed(0)} fps · ${stats.ms.toFixed(1)} ms · ${stats.calls} calls · ${lowW}x${lowH} @${scale}`;
}
requestAnimationFrame(frame);

Object.assign(window, { __dbg: { renderer, boxes, audio, stats, rects, frame, get low() { return { lowW, lowH, scale, cols, rows }; }, setOpen } });
