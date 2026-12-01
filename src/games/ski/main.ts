// Powder Run: an endless downhill ski run with an avalanche at your heels.
// This file is the shell: renderer, game states, input, camera, light and
// sound. The mountain is in slope.ts, the skiers in skier.ts, the chaser in
// avalanche.ts.
import * as THREE from 'three';
import { RNG, makeNoise2D, smoothstep, clamp, lerp } from '../../engine/rng';
import { PixelCamera, DayCycle, Glows, Lamps, LightKey, OFF } from '../../engine/kit';
import { PixelPass } from '../../engine/pixel';
import { Ambience, Volumes } from '../../engine/audio';
import type { Mood } from '../../engine/scene';
import type { Sfx } from '../../engine/world';
import { SnowField } from './snowfield';
import { Shapes } from './props';
import { Slope, density } from './slope';
import { Player, Riders } from './skier';
import { Avalanche } from './avalanche';
import { Snowfall, Puffs } from './fx';

const MOOD: Mood = { scale: 'mixolydian', roots: [50, 52, 55], bpm: [88, 100], lead: 'marimba', bed: 'wind' };
/** Metres for one full day: morning at the top, sunset ~1.8 km, moonlit night from ~2.2 km. */
const DAY_M = 5000;
const BEST_KEY = 'powder-run-best';
const VOL_KEY = 'pixel-scenes-volume';

// Morning, midday, sunset, a moonlit night, dawn. Shadows sweep from right to
// left as the sun crosses; the moon sits off to one side.
const KEYS: LightKey[] = [
  { t: 0.0, el: 24, az: -105, sun: [0.62, 0.5, 0.32], amb: [0.3, 0.3, 0.56], night: 0.05 },
  { t: 0.1, el: 40, az: -130, sun: [0.62, 0.58, 0.46], amb: [0.34, 0.37, 0.6], night: 0 },
  // Midday the sun is high, so shadows stay short while it swings past straight
  // up-screen (long shadows pointing at the camera read as reflections).
  { t: 0.2, el: 58, az: -178, sun: [0.62, 0.6, 0.5], amb: [0.36, 0.39, 0.62], night: 0 },
  { t: 0.28, el: 36, az: -228, sun: [0.6, 0.5, 0.33], amb: [0.33, 0.31, 0.58], night: 0 },
  { t: 0.36, el: 13, az: -255, sun: [0.66, 0.32, 0.14], amb: [0.3, 0.22, 0.48], night: 0.15 },
  { t: 0.42, el: 8, az: -262, sun: OFF, amb: [0.15, 0.13, 0.36], night: 0.8 },
  { t: 0.44, el: 45, az: -130, sun: OFF, amb: [0.1, 0.11, 0.3], night: 1 },
  { t: 0.5, el: 46, az: -130, sun: [0.1, 0.14, 0.28], amb: [0.07, 0.09, 0.24], night: 1 },
  { t: 0.8, el: 40, az: -150, sun: [0.1, 0.14, 0.28], amb: [0.07, 0.09, 0.24], night: 1 },
  { t: 0.86, el: 38, az: -152, sun: OFF, amb: [0.12, 0.12, 0.32], night: 0.8 },
  { t: 0.88, el: 9, az: -95, sun: OFF, amb: [0.18, 0.16, 0.38], night: 0.6 },
  { t: 0.94, el: 14, az: -98, sun: [0.5, 0.3, 0.25], amb: [0.26, 0.22, 0.48], night: 0.15 },
  { t: 1.0, el: 24, az: -105, sun: [0.62, 0.5, 0.32], amb: [0.3, 0.3, 0.56], night: 0.05 },
];

// ---- URL options: ?seed= the mountain, ?time= freeze the light (0..1), ?start= begin further down (testing) ----
const params = new URLSearchParams(location.search);
let seed = parseInt(params.get('seed') ?? '', 10);
if (Number.isNaN(seed)) {
  seed = Math.floor(Math.random() * 1e6); // choosing a seed is the only unseeded randomness
  params.set('seed', String(seed));
  history.replaceState(null, '', `?${params}`);
}
const num = (k: string) => {
  const v = parseFloat(params.get(k) ?? '');
  return Number.isNaN(v) ? undefined : v;
};
const fixedTime = num('time');
const startZ = num('start') ?? 0;
const $ = (id: string) => document.getElementById(id)!;

// ---- Renderer: the engine's low-res pixel pipeline, exactly as the screensaver uses it ----
const canvas = $('view') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.BasicShadowMap;
const pass = new PixelPass(renderer, params.get('dither') === '0' ? 0 : 1);
let lowW = 1;
let lowH = 1;
let scale = 1;
function measure() {
  const px = num('px');
  scale = px && px > 0 ? Math.round(px) : Math.min(8, Math.max(2, Math.round(innerHeight / 300)));
  lowW = Math.ceil(innerWidth / scale);
  lowH = Math.ceil(innerHeight / scale);
}

// ---- The world ----
const rng = new RNG(seed);
const noise = makeNoise2D(rng.fork());
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xdfe6f5);
const cam = new PixelCamera(58);
// Shadow box just bigger than the view; it follows the camera (sky.follow).
const SHADOW_EXT = 62;
const SHADOW_MAP = 2048;
const sky = new DayCycle(scene, KEYS, SHADOW_EXT, SHADOW_MAP);
const glows = new Glows();
const lampMat = glows.add(0xffd890, 0.25);
const windowMat = glows.add(0xffc46a, 0.45);
// Four warm point lights, made now and only ever moved (adding lights later
// would force every material to recompile). Each frame the four lamp "spots"
// hop to the pylons and lodges nearest the view.
const lamps = new Lamps(scene, 4);
const spots = [0, 1, 2, 3].map(() => lamps.add(0, -50, 0, 16, 16));
const field = new SnowField(scene, 6, noise, rng.fork());
const shapes = new Shapes(rng.fork(), noise);
const slope = new Slope(scene, seed, noise, shapes, field, cam, lampMat, windowMat);
const puffs = new Puffs(scene, rng.fork());
const audio = new Ambience(seed, MOOD);
const target = cam.target;
const sound = (kind: Sfx, x: number) => audio.sfx(kind, clamp((x - target.x) / cam.hx, -1, 1));
const player = new Player(scene, rng.fork(), cam, field, slope, puffs, sound);
const riders = new Riders(scene, rng.fork(), cam, field, slope);
const avalanche = new Avalanche(scene, rng.fork(), noise);
const heavy = rng.range(0.25, 0.6); // how snowy this seed's day is; night is always thick
const snow = [new Snowfall(scene, rng.fork(), 1500, 1), new Snowfall(scene, rng.fork(), 260, 2)];

// ---- Game state ----
type State = 'title' | 'play' | 'paused' | 'caught' | 'over';
let state: State = 'title';
let stateT = 0;
let best = 0;
/** Best before this run started, so the card can say "a new best". */
let bestBefore = 0;
let savedTens = 0;
try {
  best = parseFloat(localStorage.getItem(BEST_KEY) ?? '0') || 0;
} catch {}
savedTens = Math.floor(best / 10);
let metres = 0;
let gap = 40;
let close = 0;
let offX = 0;
let offZ = 0;
let t = 0;
const dbg = { autopilot: false, freeze: false };
let wasDark = false;
let km = 0;

function saveBest() {
  savedTens = Math.floor(best / 10);
  try {
    localStorage.setItem(BEST_KEY, String(Math.floor(best)));
  } catch {}
}

function reset() {
  bestBefore = best;
  slope.reset();
  riders.reset();
  puffs.clear();
  player.reset(startZ);
  avalanche.reset(startZ - 40);
  metres = 0;
  km = 0;
  close = 0;
  offX = 0;
  offZ = cam.hz * 0.42;
  follow(0);
  slope.ensure(target.z - cam.hz - 6, target.z + cam.hz + 12, cam.hx);
}

/**
 * The camera rig: aim at the skier plus a smoothed look-ahead (more room
 * downhill, less when the avalanche is close so you can see it), then snap to
 * whole screen pixels. Everything else is snapped too, so nothing shimmers.
 */
function follow(dt: number) {
  const k = dt ? Math.min(1, dt * 1.6) : 1;
  offZ += (cam.hz * lerp(0.42, 0.02, close) + Math.min(4, player.speed * 0.12) - offZ) * k;
  offX += (-player.x * 0.62 - offX) * k;
  cam.lookAt(player.x + offX, player.z + offZ); // snaps to whole pixels
}

// Lamp candidates: pylon lamps and lodge porches near the view get the 4 lights.
const lx = new Float32Array(4);
const ly = new Float32Array(4);
const lz = new Float32Array(4);
const ld = new Float32Array(4);
function offer(x: number, y: number, z: number) {
  const d = (x - target.x) ** 2 + (z - target.z) ** 2;
  if (d > 70 * 70) return;
  // Keep the 4 nearest: insert into a tiny sorted list.
  for (let i = 0; i < 4; i++) {
    if (d < ld[i]) {
      for (let j = 3; j > i; j--) {
        ld[j] = ld[j - 1];
        lx[j] = lx[j - 1];
        ly[j] = ly[j - 1];
        lz[j] = lz[j - 1];
      }
      ld[i] = d;
      lx[i] = x;
      ly[i] = y;
      lz[i] = z;
      return;
    }
  }
}
function placeLamps() {
  ld.fill(1e9);
  for (const c of slope.live) {
    for (const it of c.items) {
      if (it.kind === 'pylon') offer(it.x, 7.6, it.z + 0.9);
      else if (it.kind === 'lodge') offer(it.x, 1.8, it.z + 5);
    }
  }
  for (let i = 0; i < 4; i++) {
    const s = spots[i];
    s.x = lx[i];
    s.y = ly[i];
    s.z = lz[i];
    s.power = ld[i] < 1e9 ? 16 : 0;
  }
}

// ---- The frame -------------------------------------------------------------------
function simulate(dt: number) {
  t += dt;
  stateT += dt;
  const playing = state === 'play';
  const d = Math.max(0, player.z);
  if (playing) {
    steerRepeat(dt);
    if (dbg.autopilot) autopilot();
    player.update(dt, t);
    metres = Math.max(metres, d - startZ);
    // Keep the best up to date during the run (saved every 10 m), so closing the tab loses nothing.
    if (metres > best) {
      best = metres;
      if (Math.floor(best / 10) > savedTens) saveBest();
    }
  }
  if (playing || state === 'caught' || state === 'over') {
    riders.update(dt, t, target.z, d, density(d), avalanche.z, avalanche.speed, player, sound);
  }
  const night = sky.night;
  const shade = 1 - night * 0.55;
  gap = avalanche.update(dt, t, player.z, d, playing || state === 'caught' || state === 'over', cam, target.x, shade);
  close = avalanche.closeness(player.z);
  if (playing && gap < 0.6) {
    // Caught: the snow washes over softly and the screen fades to white.
    state = 'caught';
    stateT = 0;
    player.show(false);
    puffs.burst(player.x, 0.5, player.z, 30, 3, 5, 0, avalanche.speed);
    sound('puff', player.x);
  }
  if (state !== 'caught' && state !== 'over') follow(dt);
  slope.ensure(target.z - cam.hz - 6, target.z + cam.hz + 12, cam.hx);
  slope.update(dt, t);
  puffs.update(dt, shade);

  // Light: the time of day comes from how far you've skied.
  const p = fixedTime ?? (((d - startZ) / DAY_M + 0.02 + startZ / DAY_M) % 1);
  sky.apply(p);
  sky.follow(target, Math.max(cam.hx, cam.hz) + 14); // the shadow box follows the view
  glows.update(sky.night, t);
  placeLamps();
  lamps.update(sky.night, t, target);
  const gust = smoothstep(0.3, 0.85, noise(t * 0.07, 3.3));
  for (const s of snow) s.update(dt, t, cam, target, 1 + gust * 4, lerp(heavy, 1, sky.night), 1 - sky.night * 0.45);

  // Sound: the wind bed swells into a low rumble as the avalanche closes in.
  audio.setIntensity(Math.max(gust * 0.3, close));
  audio.setNight(sky.night);
  audio.setEnergy(playing ? Math.min(1, player.speed / 22) : 0.2);
  // Musical moments: sunset and sunrise, and every kilometre skied.
  const dark = sky.night > 0.5;
  if (dark !== wasDark) {
    wasDark = dark;
    audio.cue(dark ? 'dusk' : 'dawn', 0);
  }
  if (playing && Math.floor(metres / 1000) > km) {
    km = Math.floor(metres / 1000);
    audio.cue('finish', 0);
  }
}

let last = performance.now();
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (state !== 'paused' && !dbg.freeze) simulate(dt);
  ui();
  // Send changed ground pixels to the GPU right before drawing (once per drawn
  // frame: a repainted tile must go up whole before any partial row updates).
  field.upload();
  pass.render(scene, cam.camera);
}

// ---- Input -------------------------------------------------------------------------
const held = { left: false, right: false, down: false };
let repeatT = 0;
/** Holding a steer key keeps turning, one notch at a time. Down steers back toward straight. */
function steerRepeat(dt: number) {
  player.walk = held.left === held.right ? 0 : held.left ? -1 : 1;
  player.tuck = held.down;
  const want = held.left !== held.right ? (held.left ? -1 : 1) : held.down && player.heading ? -Math.sign(player.heading) : 0;
  if (!want) return;
  repeatT -= dt;
  if (repeatT <= 0) {
    player.turn(want);
    repeatT = 0.14;
  }
}
function press(want: number) {
  player.turn(want);
  repeatT = 0.24; // a pause before repeating, like a keyboard
}

function begin() {
  audio.start().catch((e: unknown) => console.warn('audio start failed', e));
  if (state === 'title') {
    state = 'play';
    stateT = 0;
  } else if (state === 'over' && stateT > 0.6) {
    reset();
    state = 'play';
    stateT = 0;
  }
}
function pause(on: boolean) {
  if (on && state === 'play') state = 'paused';
  else if (!on && state === 'paused') {
    state = 'play';
    last = performance.now();
  }
}
const newSeed = () => {
  params.set('seed', String(Math.floor(Math.random() * 1e6)));
  location.search = params.toString();
};

addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  const steer = k === 'arrowleft' || k === 'a' ? -1 : k === 'arrowright' || k === 'd' ? 1 : 0;
  const down = k === 'arrowdown' || k === 's';
  if (steer || down || k === ' ' || k === 'arrowup' || k === 'w') e.preventDefault();
  if (state === 'title' || state === 'over') {
    if (steer || down || k === ' ' || k === 'enter' || (k === 'r' && state === 'over')) begin();
    if (k === 'n') newSeed();
    if (k === 'm') audio.toggleMute();
    return;
  }
  if (e.repeat) return;
  if (steer < 0) held.left = true;
  if (steer > 0) held.right = true;
  if (down) held.down = true;
  if (state === 'play') {
    if (steer) press(steer);
    if (down && player.heading) press(-Math.sign(player.heading));
    if (k === ' ' || k === 'arrowup' || k === 'w') player.jump();
  }
  switch (k) {
    case 'p':
    case 'escape':
      pause(state === 'play');
      break;
    case 'r':
      reset();
      state = 'play';
      break;
    case 'n':
      newSeed();
      break;
    case 'm':
      audio.toggleMute();
      break;
    case 'f':
      (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
      break;
  }
});
addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'arrowleft' || k === 'a') held.left = false;
  if (k === 'arrowright' || k === 'd') held.right = false;
  if (k === 'arrowdown' || k === 's') held.down = false;
});
const away = () => {
  held.left = held.right = held.down = false;
  pause(true);
};
addEventListener('blur', away);
document.addEventListener('visibilitychange', () => document.hidden && away());

// Touch (and mouse): hold the left or right half to steer that way; drag
// sideways for finer steps; drag down to tuck; flick up to jump.
let touch: { id: number; x: number; y: number; ax: number; t: number } | null = null;
canvas.addEventListener('pointerdown', (e) => {
  if (state !== 'play') return begin();
  touch = { id: e.pointerId, x: e.clientX, y: e.clientY, ax: e.clientX, t: performance.now() };
  const side = e.clientX < innerWidth / 2 ? -1 : 1;
  held.left = side < 0;
  held.right = side > 0;
  press(side);
});
addEventListener('pointermove', (e) => {
  if (!touch || e.pointerId !== touch.id) return;
  const dx = e.clientX - touch.ax;
  if (Math.abs(dx) > 28) {
    // Dragging takes over from holding: one notch per 28 px.
    held.left = held.right = false;
    player.turn(Math.sign(dx));
    touch.ax = e.clientX;
  }
  held.down = e.clientY - touch.y > 30;
});
addEventListener('pointerup', (e) => {
  if (!touch || e.pointerId !== touch.id) return;
  if (touch.y - e.clientY > 40 && performance.now() - touch.t < 350) player.jump();
  touch = null;
  held.left = held.right = held.down = false;
});
$('card').addEventListener('pointerdown', (e) => {
  if ((e.target as HTMLElement).closest('#vol')) return;
  if (state === 'paused') pause(false);
  else begin();
});

// ---- UI: HUD, cards, haze, volume ---------------------------------------------------
const hud = $('hud');
const card = $('card');
const msg = $('msg');
const haze = $('haze');
const white = $('white');
let shown = '';
let hudText = '';
function ui() {
  const view = state === 'caught' ? '' : state;
  if (view !== shown) {
    shown = view;
    card.classList.toggle('gone', view === 'play' || view === '');
    if (view === 'title')
      msg.innerHTML = `<h1>Powder Run</h1><p class="sub">An endless mountain. An avalanche behind you. Keep moving.</p>
        <p class="keys">← → steer &nbsp;·&nbsp; ↓ tuck &nbsp;·&nbsp; space jump<br>P pause &nbsp;·&nbsp; R restart &nbsp;·&nbsp; N new mountain &nbsp;·&nbsp; M mute</p>
        <p class="go">press a key or tap to start</p>`;
    else if (view === 'paused') msg.innerHTML = `<h1>Paused</h1><p class="go">P or tap to carry on</p>`;
    else if (view === 'over') {
      const m = Math.floor(metres);
      const record = m > bestBefore;
      saveBest();
      msg.innerHTML = `<h1>Swept away</h1><p class="sub">The powder caught up and carried you gently to a stop.</p>
        <p class="big">${m} m</p><p class="sub">${record ? 'a new best run' : `best ${Math.floor(best)} m`}${player.gates ? ` · ${player.gates} gates` : ''}</p>
        <p class="go">R or tap to ski again &nbsp;·&nbsp; N new mountain</p>`;
    }
  }
  const txt = `${Math.floor(metres)} m${best ? ` · best ${Math.floor(best)} m` : ''}`;
  if (txt !== hudText) hud.textContent = hudText = txt;
  haze.style.opacity = String(state === 'play' || state === 'caught' ? close ** 1.5 * 0.9 : 0);
  if (state === 'caught') {
    white.style.opacity = String(smoothstep(0.2, 1.6, stateT));
    if (stateT > 2) {
      state = 'over';
      stateT = 0;
    }
  } else white.style.opacity = state === 'over' ? '0.55' : '0';
}

let vols: Volumes = { master: 0.8, music: 0.8, ambience: 0.8 };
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

// ---- Testing aids: window.__ski.step(n) runs n frames instantly; autopilot follows the lane ----
function autopilot() {
  const ahead = 9;
  const tx = slope.lane(player.z + ahead);
  const want = Math.round(Math.atan2(tx - player.x, ahead) / (30 * (Math.PI / 180)));
  player.heading = clamp(want, -2, 2);
  held.down = player.heading === 0;
}
Object.assign(window, {
  __ski: {
    renderer,
    player,
    avalanche,
    slope,
    dbg,
    get state() {
      return { state, metres: Math.round(metres), gap: +gap.toFixed(1), speed: +player.speed.toFixed(1), x: +player.x.toFixed(1), heading: player.heading, crashes: player.crashes, biome: slope.live.find((c) => player.z >= c.z0 && player.z < c.z0 + 32)?.biome, night: +sky.night.toFixed(2) };
    },
    step(n: number, dt = 1 / 60) {
      for (let i = 0; i < n; i++) simulate(dt);
      ui();
      field.upload();
      pass.render(scene, cam.camera); // draw now, even if this tab's animation frames are paused
      return this.state;
    },
    start() {
      pause(false);
      begin();
    },
  },
});

// ---- Go ----------------------------------------------------------------------------
function resize() {
  measure();
  pass.setSize(lowW, lowH, scale);
  cam.resize(lowW, lowH);
}
addEventListener('resize', resize);
resize();
reset();
simulate(0);
ui();
requestAnimationFrame(frame);
