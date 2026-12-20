// The app shell: picks a scene from the URL, renders it through the low-res
// pixel pipeline, runs audio, and handles keys, HUD and volume.
import { coarse, canFullscreen, toggleFullscreen } from './mobile';
import * as THREE from 'three';
import { ENTRIES, SCENES } from '../scenes';
import { rememberHome } from './home';
import { Ambience, Volumes, STYLES, StyleId } from './audio';
import { PixelPass } from './pixel';
import { zip } from './zip';
import { Interact } from './interact';
import { saverMode, rotate, present } from './saver';

// ---- Where we start: what the viewer was looking at, never the start screen ----------
// Two things can reload the page under the viewer: a new version of the
// artifact being published (the claude.ai viewer hands us a `hot` snapshot to
// resume from), and our own scene/seed switches (carried in sessionStorage,
// since artifact frames don't keep query strings). The URL is the fallback.
type Boot = { scene?: string; seed?: number; time?: number; cycle?: number; moving?: boolean; x?: number; z?: number; ppu?: number; started?: boolean };
type Hot = { data?: Boot; ready?(start: (d?: Boot) => void): void; snapshot?(take: () => Boot): void };
const NEXT_KEY = 'pixel-scenes-next';
const hot = (window as unknown as { claude?: { hot?: Hot } }).claude?.hot;
const restored: Boot = await new Promise((res) => {
  if (!hot?.ready) return res(hot?.data ?? {});
  const t = setTimeout(() => res(hot.data ?? {}), 1500);
  hot.ready((d) => (clearTimeout(t), res(d ?? hot.data ?? {})));
});
let carried: Boot = {};
try {
  carried = JSON.parse(sessionStorage.getItem(NEXT_KEY) ?? '{}');
  sessionStorage.removeItem(NEXT_KEY);
} catch {}
const boot: Boot = { ...restored, ...carried };

const params = new URLSearchParams(location.search);
const setUrl = () => {
  try {
    history.replaceState(null, '', `?${params}`);
  } catch {}
};
let seed = boot.seed ?? parseInt(params.get('seed') ?? '', 10);
if (Number.isNaN(seed)) seed = Math.floor(Math.random() * 1e6);
params.set('seed', String(seed));
const num = (k: string) => {
  const v = parseFloat(params.get(k) ?? '');
  return Number.isNaN(v) ? undefined : v;
};
const saver = saverMode(params, SCENES.map((s) => s.id), boot.scene);
const entry = SCENES.find((s) => s.id === (boot.scene ?? params.get('scene'))) ?? SCENES[0];
params.set('scene', entry.id);
setUrl();
const $ = (id: string) => document.getElementById(id)!;

const canvas = $('view') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(1); // we pick the resolution ourselves
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.BasicShadowMap; // hard-edged shadows suit pixel art
const pass = new PixelPass(renderer, params.get('dither') === '0' ? 0 : 1);

// Integer upscale so the low-res image is roughly 300 px tall.
let lowW = 1;
let lowH = 1;
let scale = 1;
function measure() {
  const px = num('px');
  scale = px && px > 0 ? Math.round(px) : Math.min(8, Math.max(2, Math.round(innerHeight / 300)));
  lowW = Math.ceil(innerWidth / scale);
  lowH = Math.ceil(innerHeight / scale);
}
measure();

const def = (await entry.load()).default;
document.title = def.title;
$('title').textContent = def.title;
// The app owns the clock of the day: it always hands the scene an explicit
// time (0..1), advancing it itself unless the viewer froze it. Scenes read
// opts.time every frame, so changing it here takes effect live.
// Vegetation: the "trees" slider (0 open .. 1 wooded), remembered per browser; `?trees=` overrides.
const FLORA_KEY = 'pixel-scenes-trees';
let flora = 0.5;
try {
  flora = +(localStorage.getItem(FLORA_KEY) ?? 0.5);
} catch {}
flora = Math.min(1, Math.max(0, num('trees') ?? flora));
const opts = { time: boot.time ?? num('time') ?? 0, cycle: boot.cycle ?? num('cycle') ?? 360, lowW, lowH, flora };
let timeMoving = boot.moving ?? num('time') === undefined;
const handle = def.create(seed, opts);
const audio = new Ambience(seed, def.mood);
handle.world.onSfx = (kind, pan) => audio.sfx(kind, pan);
handle.world.onCue = (name, pan) => audio.cue(name, pan);
handle.world.shared.onMotif = (seed, trait, kind, pan) => audio.motif(seed, trait, kind, pan);
// Click a character and it reacts; standing characters do small things of their own.
const interact = new Interact({ scene: handle.scene, camera: handle.camera, view: handle.view, world: handle.world, seed, mood: def.mood });

function resize() {
  measure();
  pass.setSize(lowW, lowH, scale);
  handle.resize(lowW, lowH);
}
addEventListener('resize', resize);
resize();

// ---- Volume panel (remembered per browser) --------------------------------------
const VOL_KEY = 'pixel-scenes-volume-v2';
let vols: Volumes = { master: 0.2, music: 0.8, ambience: 0.8 }; // starts quiet until the viewer changes it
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

// ---- People: how many characters the viewer wants on screen ------------------------
// The director moves toward this gradually: people walk in or finish up and leave.
const PEOPLE_KEY = 'pixel-scenes-people-v2';
const people = $('v-people') as HTMLInputElement;
let wanted = 6; // start calm: a handful of people
try {
  wanted = +(localStorage.getItem(PEOPLE_KEY) ?? 6);
} catch {}
wanted = num('people') ?? wanted; // a host (several screens) may ask for more
people.value = String(wanted);
handle.world.shared.population = wanted;
people.addEventListener('input', () => {
  handle.world.shared.population = +people.value;
  try {
    localStorage.setItem(PEOPLE_KEY, people.value);
  } catch {}
});

// ---- HUD and idle hiding ----------------------------------------------------------
// ---- Controls panel (bottom left) ---------------------------------------------------
const uis = [$('ctl'), $('vol')];
let hudHidden = false;
/** Switch scene or seed: carry the viewer's settings across the reload. */
const go = (changes: { scene?: string; seed?: string }) => {
  const next: Boot = { scene: changes.scene ?? entry.id, seed: changes.seed ? +changes.seed : seed, time: opts.time, cycle: opts.cycle, moving: timeMoving, started };
  // Same scene and seed (a setting changed): come back to the same spot and zoom.
  if (!changes.scene && !changes.seed && view) Object.assign(next, { x: view.target.x, z: view.target.z, ppu: view.ppu });
  try {
    sessionStorage.setItem(NEXT_KEY, JSON.stringify(next));
  } catch {}
  for (const [k, v] of Object.entries(changes)) params.set(k, v!);
  setUrl();
  location.reload();
};
const sceneSel = $('c-scene') as HTMLSelectElement;
for (const e of ENTRIES) sceneSel.add(new Option(e.title, e.id, false, e === entry));
sceneSel.addEventListener('change', () => {
  const e = ENTRIES.find((x) => x.id === sceneSel.value)!;
  if ('page' in e) {
    rememberHome();
    location.href = `${e.page}?seed=${seed}`;
  }
  else go({ scene: e.id });
});
const seedIn = $('c-seed') as HTMLInputElement;
seedIn.value = String(seed);
seedIn.addEventListener('change', () => {
  const v = parseInt(seedIn.value, 10);
  if (Number.isNaN(v) || v === seed) return void (seedIn.value = String(seed));
  go({ seed: String(Math.max(0, v)) });
});
const newSeed = () => go({ seed: String(Math.floor(Math.random() * 1e6)) });
const treesIn = $('c-trees') as HTMLInputElement;
treesIn.value = String(flora);
if (!def.uses?.flora) for (const el of [treesIn.closest('span'), document.querySelector('label[for=c-trees]')]) el?.setAttribute('hidden', '');
treesIn.addEventListener('change', () => {
  try {
    localStorage.setItem(FLORA_KEY, treesIn.value);
  } catch {}
  params.delete('trees');
  go({});
});
$('c-new').addEventListener('click', newSeed);
const timeIn = $('c-time') as HTMLInputElement;
const autoIn = $('c-auto') as HTMLInputElement;
autoIn.checked = timeMoving;
timeIn.value = String(opts.time);
const saveTime = () => {
  if (timeMoving) params.delete('time');
  else params.set('time', opts.time.toFixed(3));
  params.set('cycle', String(opts.cycle));
  setUrl();
};
timeIn.addEventListener('input', () => {
  opts.time = +timeIn.value;
  timeMoving = autoIn.checked = false;
  saveTime();
});
autoIn.addEventListener('change', () => {
  timeMoving = autoIn.checked;
  saveTime();
});
const cycleSel = $('c-cycle') as HTMLSelectElement;
if (![...cycleSel.options].some((o) => +o.value === opts.cycle)) cycleSel.add(new Option(`${opts.cycle} s`, String(opts.cycle)));
cycleSel.value = String(opts.cycle);
cycleSel.addEventListener('change', () => {
  opts.cycle = +cycleSel.value;
  saveTime();
});
$('c-vol').addEventListener('click', () => document.body.classList.toggle('showvol'));
const muteBtn = $('c-mute');
const toggleMute = () => (muteBtn.textContent = audio.toggleMute() ? 'unmute' : 'mute');
muteBtn.addEventListener('click', toggleMute);

let idleTimer = 0;
const setIdle = (on: boolean) => {
  document.body.classList.toggle('idle', on);
  if (on) canvas.style.cursor = '';
  uis.forEach((u) => u.classList.toggle('idle', on || hudHidden));
};
// Whether the panels were faded away just before a press: a tap on empty ground then
// brings them back, and otherwise hides them (the touch stand-in for the H key).
let panelsWereHidden = false;
const activity = () => {
  setIdle(false);
  clearTimeout(idleTimer);
  idleTimer = window.setTimeout(() => setIdle(true), document.body.classList.contains('touch') ? 5000 : 2500);
};
addEventListener('pointermove', activity);
addEventListener('keydown', activity);
// A finger never "moves" before it touches: any press or release counts as activity.
addEventListener('pointerdown', () => { panelsWereHidden = uis[0].classList.contains('idle'); activity(); }, { capture: true, passive: true });
addEventListener('pointerup', activity, { passive: true });
activity();

// ---- Input ------------------------------------------------------------------------
// After a menu or button is used, give the keyboard back to the scene, so the
// arrow keys pan instead of changing that control.
for (const el of document.querySelectorAll<HTMLElement>('.panel select, .panel button, .panel input[type=checkbox], .panel input[type=range]'))
  el.addEventListener(el instanceof HTMLButtonElement ? 'click' : 'change', () => el.blur());
if (!canFullscreen) $('c-full').hidden = true;
const touchWords = () => coarse() || document.body.classList.contains('touch');
if (touchWords()) startText();
function startText() {
  const p = document.querySelector('#start p');
  if (p) p.textContent = 'tap to begin · sound on';
}
let pickedAt = -1e9; // a click that hit a character isn't half of a fullscreen double-click
canvas.addEventListener('dblclick', () => {
  if (performance.now() - pickedAt > 600) toggleFullscreen();
});
let started = false;
const begin = () => {
  // Browsers only allow audio after a user gesture, hence the click overlay.
  started = true;
  audio.start().catch((e: unknown) => console.warn('audio start failed', e));
  $('start').classList.add('gone');
};
// iOS only unlocks audio on a finished gesture (touchend / click), so begin on click, not on press.
$('start').addEventListener('click', begin);
if (boot.started) {
  // Coming back from a reload the viewer didn't ask for (or a scene switch):
  // no start screen; sound resumes on their next click or key.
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
/** Keys typed into a control (the seed box, a menu, a slider) belong to that control. */
const inControl = (e: Event) => e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLButtonElement;
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || inControl(e)) return;
  const i = SCENES.indexOf(entry);
  switch (e.key.toLowerCase()) {
    case 'f': toggleFullscreen(); break;
    case 'm': toggleMute(); break;
    case 'h': hudHidden = !hudHidden; setIdle(document.body.classList.contains('idle')); break;
    case 'n': newSeed(); break;
    case ']': go({ scene: SCENES[(i + 1) % SCENES.length].id }); break;
    case '[': go({ scene: SCENES[(i + SCENES.length - 1) % SCENES.length].id }); break;
  }
});

// ---- Music style: the scene's own, or any style the viewer picks (remembered) ----------
const STYLE_KEY = 'pixel-scenes-style';
const styleSel = $('c-style') as HTMLSelectElement;
styleSel.add(new Option(`scene default (${STYLES.find((x) => x.id === (def.mood.style ?? 'ambient'))?.label})`, ''));
for (const st of STYLES) styleSel.add(new Option(st.label, st.id));
try {
  styleSel.value = localStorage.getItem(STYLE_KEY) ?? '';
} catch {}
const applyStyle = () => audio.setStyle((styleSel.value || def.mood.style || 'ambient') as StyleId);
applyStyle();
styleSel.addEventListener('change', () => {
  applyStyle();
  try {
    localStorage.setItem(STYLE_KEY, styleSel.value);
  } catch {}
});

// ---- Download the skill -------------------------------------------------------------
// The skill (a guide plus this whole engine as a template) is published next
// to the page as a JSON bundle of text files; the zip is assembled here on
// click. Inside a claude.ai artifact it's offered through the `downloads`
// capability; anywhere else an ordinary download link works. The button only
// shows when the bundle is there (`npm run package`).
const SKILL_URL = 'pixel-scenes-skill.json';
const skillBtn = $('c-skill');
const skillRow = skillBtn.parentElement!;
const skillLabel = skillRow.previousElementSibling as HTMLElement;
const showSkill = (on: boolean) => ((skillRow.hidden = !on), (skillLabel.hidden = !on));
showSkill(false);
fetch(SKILL_URL, { method: 'HEAD' })
  .then((r) => showSkill(r.ok && (r.headers.get('content-type') ?? '').includes('json')))
  .catch(() => {});
skillBtn.addEventListener('click', async () => {
  const files = (await (await fetch(SKILL_URL)).json()) as Record<string, string>;
  const blob = zip(files);
  const claude = (window as unknown as { claude?: { use(n: string): Promise<{ save(r: { filename: string; data: Blob }): Promise<unknown> } | null> } }).claude;
  const downloads = claude ? await claude.use('downloads') : null;
  if (downloads) {
    await downloads.save({ filename: 'pixel-scenes-skill.zip', data: blob }).catch(() => {});
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'pixel-scenes-skill.zip';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});

// ---- Reset: the scene's opening view, moving time, default day and people -----------
// Volumes are deliberately not touched: they are the viewer's own setting.
const startView = handle.view;
const home = startView ? { ppu: startView.ppu, x: startView.target.x, z: startView.target.z } : null;
$('c-reset').addEventListener('click', () => {
  if (startView && home) {
    zoomGoal = home.ppu;
    anchor = null;
    startView.setZoom(home.ppu);
    startView.lookAt(home.x, home.z);
  }
  timeMoving = autoIn.checked = true;
  opts.cycle = 360;
  cycleSel.value = '360';
  people.value = '6';
  handle.world.shared.population = 6;
  try {
    localStorage.setItem(PEOPLE_KEY, '6');
  } catch {}
  for (const k of ['time', 'cycle', 'px']) params.delete(k);
  setUrl();
});

// ---- Moving around: arrows/WASD or drag to pan, wheel/pinch or +/- to zoom -----------
// Zoom is continuous: the camera eases toward a goal, keeping the point under
// the cursor fixed. Screen pixels stay whole squares at any zoom (the canvas is
// always scaled by a whole number); only the world's size on screen changes.
const ZOOM_MIN = 3;
const ZOOM_MAX = 20;
const view = handle.view;
const held = new Set<string>();
let idleFor = saver.on ? 45 : 0; // as a screensaver, drift from the first frame
let drift = 0;
// Idle drift can be switched off to watch one spot; remembered per browser.
const DRIFT_KEY = 'pixel-scenes-drift';
const driftIn = $('c-drift') as HTMLInputElement;
let drifting = !params.has('still');
try { drifting = drifting && localStorage.getItem(DRIFT_KEY) !== 'off'; } catch { /* no storage */ }
drifting ||= saver.on;
driftIn.checked = drifting;
function setDrift(on: boolean) {
  drifting = driftIn.checked = on;
  try { localStorage.setItem(DRIFT_KEY, on ? 'on' : 'off'); } catch { /* no storage */ }
}
driftIn.addEventListener('change', () => { setDrift(driftIn.checked); driftIn.blur(); });
addEventListener('keydown', (e) => { if (!inControl(e) && e.key.toLowerCase() === 'p') setDrift(!drifting); });
if (view && boot.x !== undefined && boot.z !== undefined) {
  if (boot.ppu) view.setZoom(boot.ppu);
  view.lookAt(boot.x, boot.z);
}
let zoomGoal = view?.ppu ?? 8;
// Hand the viewer what to restore if a new version of the page is published.
hot?.snapshot?.(() => ({ scene: entry.id, seed, time: opts.time, cycle: opts.cycle, moving: timeMoving, x: view?.target.x, z: view?.target.z, ppu: view?.ppu, started }));
let anchor: { sx: number; sy: number } | null = null; // screen point to zoom around
addEventListener('keydown', (e) => {
  if (inControl(e)) return;
  held.add(e.key.toLowerCase());
  idleFor = 0;
  if (e.key === '+' || e.key === '=') zoomBy(1.25);
  if (e.key === '-' || e.key === '_') zoomBy(0.8);
});
function zoomBy(f: number, sx?: number, sy?: number) {
  zoomGoal = Math.max(ZOOM_MIN, view?.minPpu ?? 0, Math.min(ZOOM_MAX, zoomGoal * f));
  anchor = sx === undefined ? null : { sx, sy: sy! };
  idleFor = 0;
}
$('c-in').addEventListener('click', () => zoomBy(1.25));
$('c-out').addEventListener('click', () => zoomBy(0.8));
$('c-full').addEventListener('click', toggleFullscreen);
addEventListener('keyup', (e) => held.delete(e.key.toLowerCase()));
addEventListener('blur', () => held.clear());
// A press becomes a pan only once it has moved a few pixels; a press that
// lets go before that (and soon) is a click, which may pick a character.
// So a drag never makes anyone react, and a click never nudges the view.
const DRAG_PX = 5;
canvas.style.touchAction = 'none';
let drag: { x: number; y: number; x0: number; y0: number; at: number; panning: boolean; drawing: boolean } | null = null;
// Draw mode: a drag draws into the ground (SceneHandle.touch) instead of panning.
// The checkbox turns it on; holding Shift while pressing does it for one stroke.
const drawIn = $('c-draw') as HTMLInputElement;
drawIn.hidden = (drawIn.parentElement!.hidden = !handle.touch);
drawIn.addEventListener('change', () => drawIn.blur());
const touchAt = (phase: 'tap' | 'start' | 'move' | 'end', sx: number, sy: number) => {
  if (handle.touch && view) handle.touch({ phase, ...screenToWorld(sx, sy) });
};
// Fingers on the glass: two of them are a pinch (zoom around their midpoint), never a pan or a tap.
const fingers = new Map<number, { x: number; y: number }>();
let pinch: { d: number } | null = null;
const pinchDist = () => {
  const [a, b] = [...fingers.values()];
  return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
};
canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  if (e.pointerType === 'touch') {
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size >= 2) {
      if (drag?.drawing) touchAt('end', drag.x, drag.y);
      drag = null;
      pinch = { d: pinchDist().d };
      return;
    }
  }
  const drawing = !!handle.touch && (drawIn.checked || e.shiftKey);
  drag = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, at: performance.now(), panning: false, drawing };
  canvas.setPointerCapture(e.pointerId);
  if (drawing) touchAt('start', e.clientX, e.clientY);
});
canvas.addEventListener('pointermove', (e) => {
  const f = fingers.get(e.pointerId);
  if (f) {
    f.x = e.clientX;
    f.y = e.clientY;
  }
  if (pinch && fingers.size >= 2) {
    const n = pinchDist();
    if (Math.abs(n.d - pinch.d) > 0.5) zoomBy(n.d / pinch.d, n.mx, n.my);
    pinch.d = n.d;
    return;
  }
  if (!drag) {
    if (e.pointerType === 'touch') return;
    // Hovering: a hand cursor over anyone who can be clicked.
    if (!document.body.classList.contains('idle'))
      canvas.style.cursor = interact.hover(e.clientX, e.clientY, canvas.getBoundingClientRect()) ? 'pointer' : drawIn.checked && handle.touch ? 'crosshair' : '';
    return;
  }
  if (!view) return;
  if (drag.drawing) {
    touchAt('move', e.clientX, e.clientY);
    idleFor = 0;
    return;
  }
  if (!drag.panning) {
    if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < DRAG_PX) return;
    // From here on it's a pan, measured from where the press began (so the
    // ground stays under the pointer).
    drag.panning = true;
    canvas.style.cursor = '';
  }
  // Screen pixels to world units: x directly, z stretched by the camera tilt.
  const k = 1 / (scale * view.ppu);
  view.lookAt(view.target.x - (e.clientX - drag.x) * k, view.target.z - ((e.clientY - drag.y) * k) / view.sin);
  drag.x = e.clientX;
  drag.y = e.clientY;
  idleFor = 0;
});
canvas.addEventListener('pointerup', (e) => {
  fingers.delete(e.pointerId);
  if (fingers.size < 2) pinch = null;
  const d = drag;
  drag = null;
  if (d?.drawing) {
    touchAt('move', e.clientX, e.clientY); // finish the line where the pointer lets go
    touchAt('end', e.clientX, e.clientY);
  }
  if (!d || d.panning || performance.now() - d.at > 600) return;
  if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) >= DRAG_PX) return; // a drawn stroke, not a click
  if (interact.click(e.clientX, e.clientY, canvas.getBoundingClientRect())) pickedAt = performance.now();
  else {
    touchAt('tap', e.clientX, e.clientY); // empty ground: the scene may answer
    // Under a finger, a tap on empty ground shows the panels (when faded) or hides them (the H key).
    if (e.pointerType === 'touch') {
      hudHidden = !panelsWereHidden;
      setIdle(hudHidden || document.body.classList.contains('idle'));
      if (!hudHidden) activity();
    }
  }
});
canvas.addEventListener('pointercancel', (e) => {
  fingers.delete(e.pointerId);
  if (fingers.size < 2) pinch = null;
  if (drag?.drawing) touchAt('end', e.clientX, e.clientY);
  drag = null;
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  // Mouse wheels send big steps, trackpads (and pinch, which arrives as ctrl+wheel) small ones.
  zoomBy(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX, e.clientY);
}, { passive: false });

/** Ease the zoom toward its goal, keeping the anchored screen point over the same ground. */
function easeZoom(dt: number) {
  if (view) zoomGoal = Math.max(zoomGoal, view.minPpu);
  if (!view || Math.abs(view.ppu - zoomGoal) < 0.002) return;
  const before = anchor && screenToWorld(anchor.sx, anchor.sy);
  view.setZoom(view.ppu + (zoomGoal - view.ppu) * Math.min(1, dt * 10));
  if (before && anchor) {
    const after = screenToWorld(anchor.sx, anchor.sy);
    view.lookAt(view.target.x + before.x - after.x, view.target.z + before.z - after.z);
  }
}
function screenToWorld(sx: number, sy: number) {
  const k = 1 / (scale * view!.ppu);
  return { x: view!.target.x + (sx - innerWidth / 2) * k, z: view!.target.z + ((sy - innerHeight / 2) * k) / view!.sin };
}

function steer(dt: number) {
  if (!view) return;
  easeZoom(dt);
  idleFor += dt;
  const speed = 28 / (view.ppu / 8) * dt;
  let dx = 0;
  let dz = 0;
  if (held.has('arrowleft') || held.has('a')) dx -= 1;
  if (held.has('arrowright') || held.has('d')) dx += 1;
  if (held.has('arrowup') || held.has('w')) dz -= 1;
  if (held.has('arrowdown') || held.has('s')) dz += 1;
  if (dx || dz) view.lookAt(view.target.x + dx * speed, view.target.z + dz * speed);
  else if (idleFor > 45 && drifting) {
    // Screensaver drift: after 45 s untouched, wander slowly in a lazy curve.
    drift += dt * 0.02;
    const a = Math.sin(drift) * 1.3 + Math.sin(drift * 0.37) * 2;
    view.lookAt(view.target.x + Math.cos(a) * 0.8 * dt, view.target.z + Math.sin(a) * 0.5 * dt);
  }
}

// ---- Main loop ----------------------------------------------------------------------
let last = performance.now();
let t = 0;
let wasDark = false;
let lastCast = -9;
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); // clamp so tab switches don't jump
  last = now;
  t += dt;
  const w = handle.world;
  w.t = t;
  steer(dt);
  if (timeMoving) {
    opts.time = (opts.time + dt / opts.cycle) % 1;
    if (Math.floor(t * 4) !== Math.floor((t - dt) * 4)) timeIn.value = String(opts.time);
  }
  interact.before(); // put back last frame's reaction poses, so the scene sees its own
  handle.update(dt, t);
  interact.after(dt, t); // then play reactions on top of this frame's poses
  w.settle(dt);
  // Crossing into night or day is a musical moment too.
  const dark = w.night > 0.5;
  if (dark !== wasDark) {
    wasDark = dark;
    w.cue(dark ? 'dusk' : 'dawn');
  }
  audio.setIntensity(w.gust);
  audio.setNight(w.night);
  audio.setEnergy(w.energy);
  // Music from the cast: who is on screen (about once a second), how close the view is, the weather's mood.
  audio.setWeather(w.shared.storm, w.shared.sparkle);
  if (view) audio.setZoom(Math.log2(view.ppu / 8) / 2 + 0.5);
  if (t - lastCast > 1) {
    lastCast = t;
    audio.setCast(interact.cast());
  }
  pass.render(handle.scene, handle.camera);
  present(canvas); // a host page (all screens) copies the frame out now, while it's drawn
}
requestAnimationFrame(frame);
rotate(saver, canvas, SCENES.map((s) => s.id), entry.id, (scene, seed) => go({ scene, seed: String(seed) }));

Object.assign(window, { __dbg: { renderer, handle, audio, interact, get low() { return { lowW, lowH, scale }; } } });
