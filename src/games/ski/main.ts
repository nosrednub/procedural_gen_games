// Powder Run: an endless downhill ski run with an avalanche at your heels (and,
// if you get too good, a yeti). This file is the shell: renderer, game states,
// input, camera, light, sound, score, tricks feedback and the HUD. The
// mountain is in slope.ts, the skiers in skier.ts, the chasers in
// avalanche.ts and yeti.ts, hill life in folk.ts, secrets in secrets.ts.
import { canFullscreen, toggleFullscreen } from '../../engine/mobile';
import * as THREE from 'three';
import { RNG, makeNoise2D, smoothstep, clamp, lerp } from '../../engine/rng';
import { PixelCamera, DayCycle, Glows, Lamps, LightKey, OFF, PPU } from '../../engine/kit';
import { PixelPass } from '../../engine/pixel';
import { Ambience, Volumes } from '../../engine/audio';
import type { Mood } from '../../engine/scene';
import type { Sfx } from '../../engine/world';
import { SnowField } from './snowfield';
import { Shapes } from './props';
import { Slope, density, SECTION } from './slope';
import { Player, Riders, SkierEvent, cruise } from './skier';
import { Avalanche } from './avalanche';
import { Yeti, YetiEvent } from './yeti';
import { Secrets, SECRETS, TOTAL } from './secrets';
import { Snowfall, Puffs } from './fx';
import type { Ctx } from './folk';
import { wireBack } from '../../engine/home';
wireBack(); // first, before anything that waits (the start screen)

const MOOD: Mood = { scale: 'mixolydian', roots: [50, 52, 55], bpm: [88, 100], lead: 'marimba', bed: 'wind' };
/** Metres for one full day: morning at the top, sunset ~2.3 km, a moonlit night from ~2.9 km. */
const DAY_M = 6500;
const BEST_KEY = 'powder-run-best';
const VOL_KEY = 'pixel-scenes-volume-v2';
/** Trick points that fill the style meter once. */
const STYLE_FULL = 1500;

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
const sky = new DayCycle(scene, KEYS, 62, 2048);
const glows = new Glows();
const mats = {
  lamp: glows.add(0xffd890, 0.25),
  window: glows.add(0xffc46a, 0.45),
  lights: [glows.add(0xff6a5a, 0.85, [1.6, 0]), glows.add(0x6ad0ff, 0.85, [2.1, 1]), glows.add(0xb08aff, 0.85, [1.3, 2]), glows.add(0xffe06a, 0.85, [1.8, 3])],
  gold: glows.add(0xffd24a, 0.95, [5, 0]),
  cone: glows.add(0xffe08a, 0.7),
};
// Four warm point lights, made now and only ever moved (adding lights later
// would force every material to recompile). Each frame the four lamp "spots"
// hop to the pylons and lodges nearest the view.
const lamps = new Lamps(scene, 4);
const spots = [0, 1, 2, 3].map(() => lamps.add(0, -50, 0, 16, 16));
const field = new SnowField(scene, 6, noise, rng.fork());
const shapes = new Shapes(rng.fork(), noise);
const slope = new Slope(scene, seed, noise, shapes, field, cam, mats);
const puffs = new Puffs(scene, rng.fork(), 320);
const audio = new Ambience(seed, MOOD);
audio.setStyle('groove');
const target = cam.target;
const sound = (kind: Sfx, x: number) => audio.sfx(kind, clamp((x - target.x) / cam.hx, -1, 1));
const player = new Player(scene, rng.fork(), cam, field, slope, puffs, sound);
const riders = new Riders(scene, rng.fork(), cam, field, slope);
const avalanche = new Avalanche(scene, rng.fork(), noise);
const yeti = new Yeti(scene, rng.fork(), cam, slope, field, puffs);
const secrets = new Secrets();
const heavy = rng.range(0.25, 0.6); // how snowy this seed's day is; night is always thick
const snow = [new Snowfall(scene, rng.fork(), 1500, 1), new Snowfall(scene, rng.fork(), 260, 2)];

// ---- Game state ----
type State = 'title' | 'play' | 'paused' | 'caught' | 'over';
let state: State = 'title';
let stateT = 0;
let caughtBy: 'avalanche' | 'yeti' = 'avalanche';
let best = 0;
/** Best before this run started, so the card can say "a new best". */
let bestBefore = 0;
let savedTens = 0;
try {
  best = parseFloat(localStorage.getItem(BEST_KEY) ?? '0') || 0;
} catch {}
savedTens = Math.floor(best / 10);
let metres = 0;
/** Trick points this run; score = metres + tricks. */
let tricks = 0;
/** Style meter 0..1: fills with trick points; when full, a short speed boost. */
let style = 0;
/** Recent trick points (decays): show off too much and the yeti hears about it. */
let heat = 0;
let bestTrick = { pts: 0, label: '' };
let gap = 40;
let close = 0;
let offX = 0;
let offZ = 0;
let t = 0;
/** Slow-motion at the top of a big jump (real seconds left). */
let slowT = 0;
let zoomed = false;
/** Time of the player's latest jump (the photographer's flash). */
let launchT = -99;
/** A restart in progress: the screen whitens, then the world is rebuilt behind it. */
let restartT = 0;
let fadeIn = 0;
/** What the folk on the hill can see of the player and the avalanche (one object, refilled every frame). */
const ctx: Ctx = { px: 0, py: 0, pz: 0, speed: 0, air: false, launchT: -99, avZ: 0, avSpeed: 0, avOn: false, cam };
const passedGates = new Map<number, number>();
const dbg = { autopilot: false as boolean | 'straight', freeze: false };
let wasDark = false;
let km = 0;
let aurora = 0;
const score = () => Math.floor(metres) + tricks;

function saveBest() {
  savedTens = Math.floor(best / 10);
  try {
    localStorage.setItem(BEST_KEY, String(Math.floor(best)));
  } catch {}
}

function setZoom(out: boolean) {
  if (out === zoomed) return;
  zoomed = out;
  cam.setZoom(out ? PPU - 1 : PPU);
}

function reset() {
  bestBefore = best;
  slope.reset();
  riders.reset();
  puffs.clear();
  player.reset(startZ);
  player.dist = startZ;
  avalanche.reset(startZ - 13); // the cornice at the top of the first screen: it lets go when the run starts
  yeti.reset();
  yeti.nextAt = 2500;
  secrets.newRun();
  passedGates.clear();
  metres = tricks = style = heat = 0;
  bestTrick = { pts: 0, label: '' };
  km = 0;
  close = 0;
  slowT = 0;
  aurora = 0;
  setZoom(false);
  offX = 0;
  offZ = cam.hz * 0.42;
  follow(0);
  slope.ensure(target.z - cam.hz - 6, target.z + cam.hz + 12, cam.hx);
}

/**
 * The camera rig: aim at the skier plus a smoothed look-ahead (more room
 * downhill the faster you go, less when a chaser is close so you can see it),
 * then snap to whole screen pixels. Everything else is snapped too, so nothing
 * shimmers. The smoothing gives a little lag on turns, a sense of momentum.
 */
function follow(dt: number) {
  const k = dt ? Math.min(1, dt * 1.8) : 1;
  const lead = cam.hz * lerp(0.42, 0.02, close) + Math.min(9, player.speed * 0.24) * (1 - close);
  offZ += (lead - offZ) * k;
  offX += (-player.x * 0.62 - offX) * Math.min(1, dt * 1.2 || 1);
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
      else if (it.kind === 'lodge' || it.kind === 'hut') offer(it.x, 1.8, it.z + 5);
      else if (it.kind === 'waver' && Math.abs(it.z - target.z) < cam.hz) secrets.find('waver');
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

// ---- What happens: tricks, secrets, crashes, chasers ----------------------------------
function addPoints(pts: number, label: string) {
  if (state !== 'play') return;
  tricks += pts;
  heat += pts;
  if (pts > bestTrick.pts) bestTrick = { pts, label };
  style += pts / STYLE_FULL;
  combo(label, pts);
  sound('tap', player.x); // a little beat accent
  if (style >= 1) {
    style = 0;
    player.boost = 3.5;
    puffs.burst(player.x, 1, player.z, 24, 2, 4);
    sound('chime', player.x);
    toast('Style boost!');
  }
}

player.on = (ev: SkierEvent) => {
  switch (ev.e) {
    case 'trick':
      addPoints(ev.pts, ev.label);
      break;
    case 'secret':
      secrets.find(ev.id);
      break;
    case 'launch':
      launchT = t;
      if (ev.vy >= 13) setZoom(true);
      break;
    case 'apex':
      slowT = 0.9;
      break;
    case 'land':
      setZoom(false);
      if (ev.big) sound('wood', player.x);
      break;
    case 'crash':
      setZoom(false);
      slowT = 0;
      avalanche.lurch(player.dist);
      break;
    case 'cone':
      addPoints(ev.gold ? 500 : 25, ev.gold ? 'Golden snowflake' : 'Pine cone');
      break;
    case 'gate': {
      // Every gate in a slalom section: a clean sweep, and a hidden glade further down.
      const n = (passedGates.get(ev.sec) ?? 0) + 1;
      passedGates.set(ev.sec, n);
      const all = slope.gatesInSection.get(ev.sec) ?? 99;
      const complete = slope.live.some((c) => c.k === ev.sec * SECTION + SECTION - 1);
      if (n === all && complete && all >= 6) {
        secrets.find('perfect-slalom');
        addPoints(500, `Clean sweep: ${all} gates`);
        style = 1;
        slope.pendingGlade = true;
      }
      break;
    }
    case 'style':
      style += ev.amt;
      break;
  }
};

const onYeti = (e: YetiEvent, x: number) => {
  switch (e) {
    case 'appear':
      toast('Thump... thump... something big is coming');
      sound('puff', x);
      break;
    case 'thump':
      sound('puff', x);
      break;
    case 'wall':
      secrets.find('yeti-wall');
      addPoints(250, 'Yeti, meet wall');
      break;
    case 'tree':
      addPoints(100, 'Yeti tangled in a tree');
      break;
    case 'slip':
      addPoints(120, 'Yeti on ice');
      break;
    case 'picnic':
      secrets.find('yeti-picnic');
      addPoints(150, 'Yeti stopped for a snack');
      break;
    case 'gone':
      toast('The yeti gave up... for now');
      audio.cue('finish', 0);
      break;
    case 'caught':
      if (state === 'play') catchPlayer('yeti');
      break;
  }
};

secrets.onFind = (id, name) => {
  toast(`Secret found: ${name} (${secrets.found.size} of ${TOTAL})`, true);
  sound('chime', player.x);
  audio.cue('finish', 0);
  void id;
};

function catchPlayer(by: 'avalanche' | 'yeti') {
  state = 'caught';
  caughtBy = by;
  stateT = 0;
  // The skier is not hidden: the beast scoops them up and carries them off, or the snow rolls over them.
  setZoom(false);
  slowT = 0;
  puffs.burst(player.x, 0.5, player.z, 34, 3, 5, 0, by === 'yeti' ? 2 : avalanche.speed);
  sound('puff', player.x);
}

// ---- The frame -------------------------------------------------------------------
function simulate(dt: number) {
  t += dt;
  stateT += dt;
  const playing = state === 'play';
  const d = Math.max(0, player.z);
  player.dist = d;
  if (playing) {
    steerRepeat(dt);
    if (dbg.autopilot) autopilot();
    player.update(dt, t);
    metres = Math.max(metres, d - startZ);
    // Keep the best up to date during the run (saved every 10 m), so closing the tab loses nothing.
    if (score() > best) {
      best = score();
      if (Math.floor(best / 10) > savedTens) saveBest();
    }
    if (metres >= 5000) secrets.find('far');
    // Show off too much and the yeti comes early.
    heat *= Math.exp(-dt / 40);
    if (heat > 3500 && metres > 1500 && !yeti.active) {
      yeti.nextAt = metres;
      heat = 0;
    }
    yeti.update(dt, t, player.x, player.z, player.y, player.speed, metres, cruise(d), onYeti);
  } else if (state === 'caught' || state === 'over') {
    yeti.update(dt, t, player.x, player.z, 0, 0, metres, cruise(d), () => {});
    if (caughtBy === 'yeti') {
      if (yeti.carrying) player.heldAt(yeti.carryX, yeti.carryY, yeti.carryZ, t);
      else player.show(false); // carried out of sight
    } else {
      player.rolledBy(avalanche.z, t, smoothstep(0, 1.2, stateT));
      if (avalanche.z > player.z + 3) player.show(false); // under the mass
    }
  }
  if (playing || state === 'caught' || state === 'over') {
    riders.update(dt, t, target.z, d, density(d), avalanche.z, avalanche.speed, player, sound);
  }
  const night = sky.night;
  const shade = 1 - night * 0.55;
  gap = avalanche.update(dt, t, player.z, d, playing || state === 'caught' || state === 'over', cam, target.x, shade);
  const yetiClose = yeti.active && yeti.state !== 'leaving' ? 1 - smoothstep(4, 40, player.z - yeti.z) : 0;
  close = Math.max(avalanche.closeness(player.z), yetiClose * 0.8);
  if (playing && gap < 0.6) catchPlayer('avalanche');
  if (state !== 'caught' && state !== 'over') follow(dt);
  slope.ensure(target.z - cam.hz - 6, target.z + cam.hz + 12, cam.hx);
  ctx.px = player.x;
  ctx.py = player.y;
  ctx.pz = player.z;
  ctx.speed = player.speed;
  ctx.air = player.air;
  ctx.launchT = launchT;
  ctx.avZ = avalanche.z;
  ctx.avSpeed = avalanche.speed;
  ctx.avOn = playing || state === 'caught' || state === 'over';
  slope.update(dt, t, ctx);
  puffs.update(dt, shade);

  // Light: the time of day comes from how far you've skied.
  const p = fixedTime ?? (((d - startZ) / DAY_M + 0.02 + startZ / DAY_M) % 1);
  sky.apply(p);
  // The midnight aurora: deep in the night, far down the mountain, the sky glows green and violet.
  aurora += ((metres >= 5000 && sky.night > 0.8 ? 1 : 0) - aurora) * Math.min(1, dt * 0.3);
  if (aurora > 0.01) {
    const a = aurora * Math.PI;
    sky.ambient.color.r += a * 0.05 * (0.5 + 0.5 * Math.sin(t * 0.3));
    sky.ambient.color.g += a * 0.12 * (0.6 + 0.4 * Math.sin(t * 0.21 + 1));
    sky.ambient.color.b += a * 0.08;
    if (aurora > 0.5) secrets.find('aurora');
  }
  sky.follow(target, Math.max(cam.hx, cam.hz) + 14); // the shadow box follows the view
  glows.update(sky.night, t);
  placeLamps();
  lamps.update(sky.night, t, target);
  const gust = smoothstep(0.3, 0.85, noise(t * 0.07, 3.3));
  for (const s of snow) s.update(dt, t, cam, target, 1 + gust * 4, lerp(heavy, 1, sky.night), 1 - sky.night * 0.45);

  // Sound: the wind bed swells into a low rumble as a chaser closes in.
  audio.setIntensity(Math.max(gust * 0.3, close));
  audio.setNight(sky.night);
  audio.setEnergy(playing ? Math.min(1, player.speed / 26) : 0.2);
  // Musical moments: sunset and sunrise, and every kilometre skied.
  const dark = sky.night > 0.5;
  if (dark !== wasDark) {
    wasDark = dark;
    audio.cue(dark ? 'dusk' : 'dawn', 0);
  }
  if (playing && Math.floor(metres / 1000) > km) {
    km = Math.floor(metres / 1000);
    audio.cue('finish', 0);
    toast(`${km} km`);
  }
}

let last = performance.now();
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  // Slow motion at the top of a big jump: the world runs at half speed for a moment.
  slowT = Math.max(0, slowT - dt);
  if (state !== 'paused' && !dbg.freeze) simulate(dt * (slowT > 0 ? 0.45 : 1));
  if (restartT > 0) {
    restartT -= dt;
    if (restartT <= 0) {
      restartT = 0;
      reset(); // the screen is opaque white by now
      state = 'play';
      stateT = 0;
      fadeIn = 1;
    }
  }
  ui(dt);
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
    repeatT = 0.12;
  }
}
function press(want: number) {
  player.turn(want);
  repeatT = 0.2; // a pause before repeating, like a keyboard
}

function begin() {
  audio.start().catch((e: unknown) => console.warn('audio start failed', e));
  if (state === 'title') {
    state = 'play';
    stateT = 0;
  } else if (state === 'over' && stateT > 0.6) startRestart();
}
function startRestart() {
  if (!restartT) restartT = 0.4;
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
const isGrab = (k: string) => k === 'x' || k === 'shift' || k === 'k';
const isUp = (k: string) => k === 'arrowup' || k === 'w';

addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  const steer = k === 'arrowleft' || k === 'a' ? -1 : k === 'arrowright' || k === 'd' ? 1 : 0;
  const down = k === 'arrowdown' || k === 's';
  if (steer || down || k === ' ' || isUp(k)) e.preventDefault();
  if (state === 'title' || state === 'over') {
    if (steer || down || k === ' ' || k === 'enter' || (k === 'r' && state === 'over')) begin();
    if (k === 'n') newSeed();
    if (k === 'm') audio.toggleMute();
    return;
  }
  if (isGrab(k)) player.grab = true;
  if (isUp(k)) player.flipKey = true;
  if (e.repeat) return;
  if (steer < 0) held.left = true;
  if (steer > 0) held.right = true;
  if (down) held.down = true;
  if (state === 'play') {
    if (steer) press(steer);
    if (down && player.heading) press(-Math.sign(player.heading));
    if (k === ' ' || (isUp(k) && !player.air)) player.jump();
  }
  switch (k) {
    case 'p':
    case 'escape':
      pause(state === 'play');
      break;
    case 'r':
      startRestart();
      break;
    case 'n':
      newSeed();
      break;
    case 'm':
      audio.toggleMute();
      break;
    case 'f':
      toggleFullscreen();
      break;
  }
});
addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'arrowleft' || k === 'a') held.left = false;
  if (k === 'arrowright' || k === 'd') held.right = false;
  if (k === 'arrowdown' || k === 's') held.down = false;
  if (isGrab(k)) player.grab = false;
  if (isUp(k)) player.flipKey = false;
});
const away = () => {
  held.left = held.right = held.down = false;
  player.grab = player.flipKey = false;
  pause(true);
};
addEventListener('blur', away);
document.addEventListener('visibilitychange', () => document.hidden && away());

// Touch (and mouse): hold the left or right half to steer that way (or spin in
// the air); drag sideways for finer steps; drag down to tuck; flick up to jump;
// a second finger grabs.
let touch: { id: number; x: number; y: number; ax: number; t: number; jumped: boolean } | null = null;
canvas.addEventListener('pointerdown', (e) => {
  if (state !== 'play') return begin();
  if (touch) {
    player.grab = true;
    return;
  }
  touch = { id: e.pointerId, x: e.clientX, y: e.clientY, ax: e.clientX, t: performance.now(), jumped: false };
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
  // A quick flick up jumps at once; keeping the finger up in the air is the flip key.
  const up = touch.y - e.clientY > 40;
  if (up && !player.air && !touch.jumped && performance.now() - touch.t < 350) {
    touch.jumped = true;
    player.jump();
  }
  player.flipKey = up && player.air;
});
addEventListener('pointerup', (e) => {
  if (!touch || e.pointerId !== touch.id) {
    player.grab = false;
    return;
  }
  if (!touch.jumped && touch.y - e.clientY > 40 && performance.now() - touch.t < 350) player.jump();
  touch = null;
  held.left = held.right = held.down = false;
  player.grab = false;
  player.flipKey = false;
});
// The card begins on click (the end of a tap), not on press: iOS only unlocks audio on a finished gesture.
$('card').addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  const act = t.closest<HTMLElement>('[data-act]')?.dataset.act;
  if (act) {
    if (act === 'restart') startRestart();
    else if (act === 'new') newSeed();
    else if (act === 'mute') audio.toggleMute();
    else if (act === 'full') toggleFullscreen();
    return;
  }
  if (t.closest('#vol, a')) return;
  if (state === 'paused') pause(false);
  else begin();
});
// While skiing, a small button (touch only) is the Esc key.
$('pausebtn').addEventListener('click', () => pause(state === 'play'));

// ---- UI: HUD, cards, combo text, secrets, chaser warnings ----------------------------
const hud = $('hud');
const card = $('card');
const msg = $('msg');
const haze = $('haze');
const white = $('white');
const comboEl = $('combo');
const toastEl = $('toast');
const yetiEl = $('yeti');
const streaks = $('streaks');
const styleBar = $('stylebar');
let comboT = 0;
let toastT = 0;
let shown = '';
let hudText = '';
function combo(label: string, pts: number) {
  comboEl.textContent = `${label}  +${pts}`;
  comboEl.classList.remove('pop');
  void comboEl.offsetWidth; // restart the CSS pop animation
  comboEl.classList.add('pop');
  comboT = 1.6;
}
function toast(text: string, secret = false) {
  toastEl.textContent = text;
  toastEl.classList.toggle('secret', secret);
  toastT = secret ? 3.5 : 2.2;
}
// Touch-only buttons on the cards: the keys that have no gesture.
const act = (a: string, label: string) => `<button data-act="${a}">${label}</button>`;
const ACTS = `<p class="acts">${act('new', 'new mountain')}${act('mute', 'mute')}${canFullscreen ? act('full', 'fullscreen') : ''}</p>`;
const ACTS_PAUSED = `<p class="acts">${act('restart', 'restart')}${act('new', 'new mountain')}${act('mute', 'mute')}${canFullscreen ? act('full', 'fullscreen') : ''}</p>`;
function ui(dt = 0) {
  const view = state === 'caught' ? '' : state;
  if (view !== shown) {
    shown = view;
    document.body.classList.toggle('playing', view === 'play');
    card.classList.toggle('gone', view === 'play' || view === '');
    if (view === 'title')
      msg.innerHTML = `<h1>Powder Run</h1><p class="sub">An endless mountain. An avalanche behind you. Keep moving, and show off a little.</p>
        <p class="keys"><span class="k">← → steer &nbsp;·&nbsp; ↓ tuck &nbsp;·&nbsp; space jump<br>in the air: ← → spin &nbsp;·&nbsp; X grab &nbsp;·&nbsp; ↑ flip (big jumps)<br>
        land on benches, rails and logs to slide them<br>P pause &nbsp;·&nbsp; R restart &nbsp;·&nbsp; N new mountain &nbsp;·&nbsp; M mute</span>
        <span class="t">hold the left or right side to steer<br>drag down to tuck &nbsp;·&nbsp; flick up to jump<br>in the air: hold a side to spin<br>keep your finger up to flip<br>a second finger grabs<br>slide benches, rails and logs<br>the II button pauses</span></p>
        <p class="sub">${secrets.found.size} of ${TOTAL} secrets found</p>
        <p class="go"><span class="k">press a key or tap to start</span><span class="t">tap to start</span></p>${ACTS}`;
    else if (view === 'paused') msg.innerHTML = `<h1>Paused</h1><p class="go"><span class="k">P or tap to carry on</span><span class="t">tap to carry on</span></p>${ACTS_PAUSED}`;
    else if (view === 'over') {
      const s = score();
      const record = s > bestBefore;
      saveBest();
      const found = secrets.thisRun.map((id) => SECRETS[id]).join(' · ');
      msg.innerHTML = `<h1>${caughtBy === 'yeti' ? 'Scooped up' : 'Swept away'}</h1>
        <p class="sub">${caughtBy === 'yeti' ? 'The yeti caught you in a big, soft, snowy hug.' : 'The powder caught up and carried you gently to a stop.'}</p>
        <p class="big">${s}</p><p class="sub">${Math.floor(metres)} m + ${tricks} trick points · ${record ? 'a new best!' : `best ${Math.floor(best)}`}</p>
        ${bestTrick.pts ? `<p class="sub">best trick: ${bestTrick.label} (+${bestTrick.pts})</p>` : ''}
        <p class="sub">${secrets.found.size} of ${TOTAL} secrets found${found ? `<br>this run: ${found}` : ''}</p>
        <p class="go"><span class="k">R or tap to ski again &nbsp;·&nbsp; N new mountain</span><span class="t">tap to ski again</span></p>${ACTS}`;
    }
  }
  const txt = `${Math.floor(metres)} m · ★ ${score()}${best ? ` · best ${Math.floor(best)}` : ''}`;
  if (txt !== hudText) hud.textContent = hudText = txt;
  styleBar.style.width = `${Math.round(style * 100)}%`;
  styleBar.parentElement!.classList.toggle('boost', player.boost > 0);
  haze.style.opacity = String(state === 'play' || state === 'caught' ? avalanche.closeness(player.z) ** 1.5 * 0.9 : 0);
  streaks.style.opacity = String(state === 'play' ? smoothstep(24, 33, player.speed) * 0.7 : 0);
  comboT = Math.max(0, comboT - dt);
  comboEl.style.opacity = String(Math.min(1, comboT * 2));
  toastT = Math.max(0, toastT - dt);
  toastEl.style.opacity = String(Math.min(1, toastT * 2));
  // The yeti warning: a little marker at the top edge, brighter as it closes in.
  if (yeti.active && yeti.state !== 'leaving' && state === 'play') {
    const behind = player.z - yeti.z;
    const sx = clamp(0.5 + (yeti.x - target.x) / (cam.hx * 2), 0.04, 0.96);
    yetiEl.style.left = `${sx * 100}%`;
    yetiEl.style.opacity = String(behind > 0 ? 0.35 + 0.65 * (1 - smoothstep(4, 50, behind)) : 0);
    yetiEl.textContent = `▲ yeti ${Math.max(0, Math.round(behind))} m${yeti.state === 'dazed' ? ' (dazed)' : yeti.state === 'distracted' ? ' (snacking)' : ''}`;
  } else yetiEl.style.opacity = '0';
  // The beast's carry stays in view (a softer wash); the avalanche takes the whole screen.
  const peak = caughtBy === 'yeti' ? 0.6 : 1;
  fadeIn = Math.max(0, fadeIn - dt * 1.6);
  let wv = 0;
  if (state === 'caught') {
    wv = smoothstep(0.2, 1.6, stateT) * peak;
    if (stateT > 2) {
      state = 'over';
      stateT = 0;
    }
  } else if (state === 'over') wv = caughtBy === 'yeti' ? 0.6 : 0.55;
  if (restartT > 0) wv = Math.max(wv, 1 - restartT / 0.4);
  white.style.opacity = String(Math.max(wv, fadeIn));
}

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

// ---- Testing aids: window.__ski.step(n) runs n frames instantly ----
// dbg.autopilot = true follows the passable lane; 'straight' points straight down and tucks.
function autopilot() {
  if (dbg.autopilot === 'straight') {
    player.heading = 0;
    held.down = true;
    return;
  }
  const ahead = 4 + player.speed * 0.18;
  let tx = slope.lane(player.z + ahead);
  // Swerve around people and animals in the way, like a careful skier would.
  for (const c of slope.live)
    for (const it of c.items)
      if (it.kind === 'folk' && it.z > player.z && it.z < player.z + 14 && Math.abs(it.x + it.vx * 0.8 - tx) < it.rx + 2) tx += (tx > it.x ? 1 : -1) * (it.rx + 2.5);
  const want = Math.round(Math.atan2(tx - player.x, ahead) / (30 * (Math.PI / 180)));
  player.heading = clamp(want, -2, 2);
  held.down = Math.abs(player.heading) <= 1;
}
Object.assign(window, {
  __ski: {
    renderer,
    player,
    avalanche,
    yeti,
    slope,
    secrets,
    dbg,
    get state() {
      return {
        state, metres: Math.round(metres), score: score(), tricks, gap: +gap.toFixed(1), speed: +player.speed.toFixed(1), x: +player.x.toFixed(1),
        heading: player.heading, crashes: player.crashes, lastHit: player.lastHit, yeti: yeti.state, caughtBy,
        biome: slope.live.find((c) => player.z >= c.z0 && player.z < c.z0 + 32)?.biome, night: +sky.night.toFixed(2),
      };
    },
    step(n: number, dt = 1 / 60) {
      for (let i = 0; i < n; i++) simulate(dt);
      ui(dt * n);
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
