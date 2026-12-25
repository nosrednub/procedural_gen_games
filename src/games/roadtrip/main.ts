// Road Trip: the back seat of the family car on an endless drive through the
// country, a hand out toward the window riding the lines going by.
//
// Two ways to be here:
// - Ride along: the hand follows the lines on its own (a screensaver, really).
// - Play: up and down move the hand; points for staying on the line, more the
//   longer you stay close.
//
// The pieces: route.ts plans the endless road and everything by it; land.ts
// streams the ground and what stands on it; strips.ts the road, poles, wires and
// fences; car.ts the inside of the car and the hand; sky.ts the light; drive.ts
// the driving; track.ts finds where the line crosses the hand's column.
// The world moves past the car: the car sits at the scene origin, and the world
// is shifted by the car's position, so numbers stay small however far it drives.
import '../../engine/mobile';
import * as THREE from 'three';
import { RNG, clamp, smoothstep } from '../../engine/rng';
import { Ambience, Volumes } from '../../engine/audio';
import type { HandIntent } from './hand-intent';
import type { Mood } from '../../engine/scene';
import { wireBack } from '../../engine/home';
import { Route } from './route';
import { Land, CarView } from './land';
import { Strips } from './strips';
import { Car, LOOK } from './car';
import { Compose } from './compose';
import { ui } from './ui';
import { touch, touchStep } from './touch-input';
import { pocket } from './pocket';
import { prefs } from './ui-prefs';
import { cam, camStep, toggleCam } from './cam-input';
import { paintInterior, paintLight, paintGlow } from './interior';
import { MIRROR } from './cabin-front';
import { Head } from './head';
import { Hand3D, SKIN_LIT, REST_TIP, REST_LIFT, handAngle as aim } from './hand3d';
import { HandAir } from './hand-air';
import { tunnelLight } from './tunnel-light';
import { OutsideView } from './outside-view';
import { setFloraCamera } from './tree-pool';
import { REF_W, REF_H } from './paint';
import { Sky } from './sky';
import { Hours } from './hours';
import { choices } from './choices';
import { Drive, CRUISE, limitSpeed } from './drive';
import { roadTracks, crossings, Track, Hit } from './track';
import { visibleHits } from './sight';
import { sightAim } from './sights';
import { decorations } from './decor';
import { Play } from './score';
import { Feedback } from './feedback';
import { radio } from './stories';
import { env } from './env';
import { progress } from './progress';
import { animalsNear } from './animals';
import type { StyleId } from '../../engine/audio';
import type { Sfx, Cue } from '../../engine/world';
import { warmShaders, warmSights } from './warm';
import { paintFloraAside } from './flora-load';
import * as perf from './perf';
import { Quality, type Picture, type Work } from './quality';
import { setGrass, easeGrass } from './grass-blades';
import { setTreeCaps } from './tree-pool';
import { drawTreeCards } from './tree-cards';
import { floraU } from './flora-mat';
import { coarse } from '../../engine/mobile';
import { tripChosen, stretchKey, stretchName, type Ground, type TripWorld } from './trips';
import { side } from './side';
import { looks } from './looks';
import { Hold, holdNext } from './hold';
import { cars } from './cars';
import { loadCar } from './cars-load';
import { looksDraw, looksReady } from './ui-looks';
import { carAt, carCurve } from './lane';

wireBack();

const MOOD: Mood = { scale: 'major', roots: [48, 50, 53, 55], bpm: [62, 72], lead: 'kalimba', bed: 'road', padCutoff: 1100, density: 0.4 };
const VOL_KEY = 'pixel-scenes-volume-v2';
const BEST_KEY = 'road-trip-best';

// ---- What the address asks for (every option there is: options.ts) ----
const params = new URLSearchParams(location.search);
let seed = parseInt(params.get('seed') ?? '', 10);
if (Number.isNaN(seed)) {
  seed = Math.floor(Math.random() * 1e6);
  params.set('seed', String(seed));
  history.replaceState(null, '', `?${params}`);
}
const num = (k: string) => {
  const v = parseFloat(params.get(k) ?? '');
  return Number.isNaN(v) ? undefined : v;
};
const $ = (id: string) => document.getElementById(id)!;

// ---- Sound ----
const audio = new Ambience(seed, tripChosen?.mood ?? MOOD);
audio.turnSides(side.left);
side.on(() => audio.turnSides(side.left));
let vols: Volumes = { master: 0.2, music: 0.8, ambience: 0.8 };
try {
  vols = { ...vols, ...JSON.parse(localStorage.getItem(VOL_KEY) ?? '{}') };
} catch {}
audio.setVolumes(vols);
radio.attach(audio, (text, secs) => tipFor(text, secs));
radio.mount($('snd'));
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

let tipT = 0;
/** A line at the foot of the picture for so many seconds; `card`: on a card of its own, to be read and not only noticed. */
function tipFor(text: string, secs: number, card = false) {
  $('tip').textContent = text;
  $('tip').classList.toggle('card', card);
  $('tip').classList.toggle('now', card);
  $('tip').style.opacity = card ? '1' : '0.85';
  tipT = secs;
}

// ---- The title card comes first; the world is built behind it ----
// Building the world takes a while (most on a phone), so the card is up and answers at once, and
// the building goes in steps with a breath between them, so the page can paint and take taps.
// Ride along or Play pressed before the world is ready waits, calmly, and starts the moment it is.
type Mode = 'title' | 'ride' | 'play';
/** The world is built and has drawn its first frame. */
let ready = false;
/** A choice made on the card before the world was ready. */
let pending: Mode | null = null;
const waitNote = document.createElement('p');
waitNote.style.cssText = 'font-size:12px;letter-spacing:0.06em;margin:12px 0 0;opacity:0;transition:opacity 0.4s';
$('modes').after(waitNote);
function choose(m: Mode) {
  if (ready) return begin(m);
  // (Sound can only start inside the tap itself, so it starts now.)
  audio.start().catch((e: unknown) => console.warn('audio start failed', e));
  pending = m;
  waitNote.textContent = 'getting the car ready…';
  waitNote.style.opacity = '0.8';
}
$('ride').addEventListener('click', () => choose('ride'));
$('play').addEventListener('click', () => choose('play'));
/** A breath between building steps: the browser paints (the card, the waiting note) and takes taps. */
const breathe = () =>
  new Promise<void>((r) => {
    requestAnimationFrame(() => setTimeout(r, 0));
    setTimeout(r, 50); // (a hidden tab gets no animation frames: it builds on anyway)
  });
// A special trip's own code (trips.ts) is fetched only when one was chosen; the open road is the game as it always is.
const tripReady = tripChosen?.load();
// The plant paintings are painted off the main thread meanwhile (flora-load.ts), ready for the decorations (a trip has none of them).
const flora = tripChosen ? { started: Promise.resolve(), done: Promise.resolve() } : paintFloraAside(seed);
// The arm's ready-made shape (baked at build time) downloads meanwhile too.
const armReady = Hand3D.preload();
const carReady = loadCar();
await breathe();
// (The worker needs the main thread free for a moment to get going; not long.)
await Promise.race([flora.started, new Promise((r) => setTimeout(r, 400))]);

// ---- Renderer ----
const canvas = $('view') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const pass = new Compose(renderer);
perf.useGL(renderer.getContext());
const interior = document.createElement('canvas');
/** The same cabin without its lowered glass: the frame draws the pane itself once the window moves. */
const interiorBare = document.createElement('canvas');
// The picture is always 16:9, like the reference, and covers the window (cropping
// whatever doesn't fit). Pixels: 2 screen pixels each on a big screen, 1 on a small one.
let lowW = 1;
let lowH = 1;
let scale = 1;
/** The look: full resolution with a painted grade (default), or chunky pixel art (?pixel, or K). */
let pixelLook = choices.get('pixel') === '1';
function measure() {
  const px = num('px');
  scale = px && px > 0 ? Math.round(px) : pixelLook ? (innerHeight >= 900 ? 2 : 1) : 1;
  const cssW = Math.max(innerWidth, (innerHeight * 16) / 9);
  lowW = Math.round(cssW / scale);
  lowH = Math.round((lowW * 9) / 16);
}
/** The fingertips' column on screen (normalised x, -1..1) and its speed: the line under them is the one that counts. */
let handX = (REST_TIP[0] / REF_W) * 2 - 1;
let handVX = 0;

// ---- The world ----
const rng = new RNG(seed);
const scene = new THREE.Scene();
const trip = (await tripReady)?.trip ?? null;
const route = new Route(seed, trip?.plan(seed));
const world = new THREE.Group(); // shifted by minus the car's position every frame
scene.add(world);
if (trip?.finish) pass.finishWith(trip.finish);
if (trip?.mirror) Object.assign(MIRROR, trip.mirror);
const land: Ground = trip ? trip.ground(route, seed) : new Land(route, seed);
const strips = new Strips(route, seed);
world.add(land.root, strips.root);
const sky = new Sky(scene);
measure();
const car = new Car(rng.fork(), lowW / lowH);
scene.add(car.group);
await breathe();
// The child's arm: a lit 3D arm in the car (hand3d.ts), drawn in its own pass and laid in by compose.ts.
// (The arm's mesh is baked at build time: fetched here, or sculpted in the constructor if that fails.)
await Promise.all([armReady, carReady]);
const arm = new Hand3D(seed);
// The child's head: the view rides the body (head.ts); the painting is kept on the car (view-warp.ts).
const head = new Head(seed);
/** Points were won since the head last looked (it gets excited). */
let awarded = false;
car.body.add(arm.root);
pass.hand = arm;
// O: the view from outside the car (outside-view.ts); its body also casts the car's shadow from inside.
/** The seat the car and the road are built for. */
let seatBuilt = side.now;
const outside = new OutsideView({ group: car.group, inside: car.camera, paint: car.paint });
outside.settle = trip?.outside ?? null;
const drive = new Drive(route, num('s') ?? 30);
const view: CarView = { x: 0, z: 0, s: drive.s, h: 0, speed: 0, night: 0 };
await breathe();
await flora.done;
// Everything else by the road and in the fields plugs in here (decor.ts).
const decorCtx = { route, land: land as Land, strips, scene, world, car, rng: rng.fork(), sound: (k: Sfx, pan: number) => audio.sfx(k, pan), cue: (c: Cue) => audio.cue(c, 0.5) };
const tripWorld: TripWorld | null = trip?.build(decorCtx, land) ?? null;
const extra = await decorations(decorCtx, breathe, tripWorld?.decor);
// The top, left as it comes, is what a child would be put in for the weather the trip starts in (weather.ts has just
// set it): a jumper if there is snow, a jacket if it rains, else the T-shirt. It stays on whatever the sky does later.
if (!trip) arm.sleeveComes = env.snow > 0.05 || env.snowCover > 0.3 ? 'jumper' : env.rain > 0.05 ? 'jacket' : 'tee';
await arm.wear();
// How much each frame draws, kept to what the device manages (quality.ts): ?quality=high|med|low|auto.
const quality = new Quality({ level: params.get('quality') ?? choices.get('quality'), coarse: coarse(), manual: params.has('manual') });
/** ms of each frame the land may build in (the work's rung; more when the ground near the car is behind). */
let buildMs = 6;
function applyQuality(p: Picture, w: Work) {
  pass.setQuality(p.scale, p.msaa, p.armMsaa, p.lowerFloat);
  floraU.uMsaa.value = p.msaa ? 1 : 0;
  const sh = sky.light.sun.shadow;
  if (sh.mapSize.x !== p.shadow) {
    sh.mapSize.set(p.shadow, p.shadow);
    sh.map?.dispose();
    sh.map = null;
  }
  setGrass(p.grass, p.grassFade, !started);
  setTreeCaps(w.trees, w.shrubs);
  buildMs = w.build;
}
/** (Before the drive, settings go in at once; after, the grass eases into a change.) */
let started = false;
quality.onChange = applyQuality;
applyQuality(...quality.settings);
started = true;
// (On battery and running low, where the browser tells (Chromium's Battery API): the middle rungs, no higher.)
(navigator as Navigator & { getBattery?: () => Promise<EventTarget & { charging: boolean; level: number }> })
  .getBattery?.()
  .then((b) => {
    const check = () => quality.saver(!b.charging && b.level <= 0.2);
    check();
    b.addEventListener('levelchange', check);
    b.addEventListener('chargingchange', check);
  })
  .catch(() => {});
await breathe();

/** The bare cabin needs painting (paintBare). */
let bareStale = true;
function paintBare() {
  if (!bareStale) return;
  bareStale = false;
  paintInterior(interiorBare, seed, { glass: false, paint: car.paint });
}
function resize() {
  measure();
  const cssW = lowW * scale;
  const cssH = lowH * scale;
  // (Only the part of the picture inside the window is rendered.)
  pass.setSize(lowW, lowH, cssW, cssH, Math.ceil(innerWidth / scale) + 2, Math.ceil(innerHeight / scale) + 2);
  pass.setLook(pixelLook);
  canvas.style.left = `${(innerWidth - cssW) / 2}px`;
  canvas.style.top = `${(innerHeight - cssH) / 2}px`;
  car.resize(16 / 9);
  outside.resize(innerWidth / innerHeight);
  for (const cv of [interior, interiorBare]) {
    cv.width = lowW;
    cv.height = lowH;
  }
  paintInterior(interior, seed, { paint: car.paint });
  // (The bare cabin only shows once the window moves: at the start it is painted a moment after the first frame.)
  bareStale = true;
  if (ready) paintBare();
  paintGlow(pass.gctx, interior);
  pass.glowChanged();
  pass.setWide(seed, car.paint);
}
resize();
addEventListener('resize', resize);
await breathe();

// ---- Matrices: once a frame where they can be ----
// The world moves past the car, so every object's matrix is worked out again each frame: once in the
// step (the lines and what the child sees need them) and once more as the renderer starts. The land,
// the road and the trees don't change in between, so the renderer's own pass leaves them as the step
// left them (`fresh`: set by the step's update, used up by the next).
const held3d = [land.root, strips.root, ...world.children.filter((o) => o.name === 'trees3d')].map((o) => {
  const full = o.updateMatrixWorld.bind(o);
  const h = { fresh: false };
  o.updateMatrixWorld = (force?: boolean) => {
    if (h.fresh) return void (h.fresh = false);
    full(force);
  };
  return h;
});

// ---- The hand ----
let mode: Mode = 'title';
/** Hand height on screen (normalised, -1 bottom .. 1 top) and its speed. */
let handY = 0.05;
let handV = 0;
/**
 * The hand in the air (hand3d.ts aero): its tilt, −1 leading edge down (it dives) .. 1 up (it climbs),
 * and the palm turned square to the wind (0..1). Held Q / E tilt it and F turns the palm; a finger
 * dragged up or down tilts it with its speed; riding along it surfs by itself. Eased.
 */
let handTilt = 0;
let handPalm = 0;
let fingerY = -1;
let fingerVY = 0;
const airKeys = new Set<string>();
const handAir = new HandAir();
/** The line being followed, and since when a better one has been on offer. */
let following: Hit | null = null;
let betterFor = 0;
/** Seconds since the player last touched up/down (ride mode lends the hand back after a while). */
let idle = 99;
const held = new Set<string>();
const play = new Play();
/** What the fingertips feel on the lines (feedback.ts): the plucked wire, the posts ticking past, the light on the rail. */
const feel = new Feedback({ route, world, play, sound: (k, pan) => (audio.sfx(k, pan), hold.held?.touched(k)) });
let best = 0;
let prompt = '';
try {
  best = parseFloat(localStorage.getItem(BEST_KEY) ?? '0') || 0;
} catch {}
let tracks: Track[] = [];
let hits: Hit[] = [];
const handTip: [number, number] = [REST_TIP[0], REST_TIP[1]];
let handLift = REST_LIFT;
let intent: HandIntent | undefined;

/**
 * The band of heights (normalised screen y) the autopilot keeps the hand in: out of the window at a
 * comfortable reach (above it the child would be straining up at the roof, below it the arm can't get
 * out over the glass's lip). Lines outside it (treetops high above) are left alone. Within it, lines in
 * the lower, restful band (the arm low along the door, ref/roadtrip/5.webp) are ridden when there are any.
 */
const AUTO_TOP = 0.44;
// (The bottom of the arm's clean reach, hand3d.ts REACH_OPEN, is about y 378 of 756: 0 here.)
const AUTO_BOTTOM = 0;
const COMFY_TOP = 0.22;
const COMFY_BOTTOM = 0.01;
function chooseLine(dt: number, auto: boolean): Hit | null {
  const wide = auto ? hits.filter((h) => h.y <= AUTO_TOP && h.y >= AUTO_BOTTOM) : hits;
  // (Not the treeline, which riding along is traced in miniature down in that band anyway.)
  const low = auto ? wide.filter((h) => h.kind !== 'trees' && h.y <= COMFY_TOP && h.y >= COMFY_BOTTOM) : wide;
  const pool = low.length ? low : wide;
  if (!pool.length) return (following = null);
  const top = pool.reduce((a, b) => (b.rank < a.rank || (b.rank === a.rank && b.dist < a.dist) ? b : a));
  const cur = following && pool.find((h) => h.id === following!.id);
  if (cur) {
    // Stay with the line we're on unless a better kind has been there a moment.
    betterFor = top.rank < cur.rank ? betterFor + dt : 0;
    if (betterFor < 0.8) return (following = cur);
  }
  betterFor = 0;
  return (following = top);
}

/** How closely the hand rides a line (0 none .. 1 on it): the painted hand tightens its fingers. */
let handOn = 0;
/** Riding along with nothing to reach for: the drawn arm may rest on the door (hand-rest.ts). */
let handFree = false;

function moveHand(dt: number, t: number) {
  const steering = mode === 'play' || idle < 5;
  const line = chooseLine(dt, !steering);
  handFree = !steering && !line && sightAim() === null;
  if (handFree) for (const x of play.targets) if (x.err < x.reach) handFree = false;
  if (steering && touch.target) {
    // A finger on the picture (touch-input.ts): the hand goes to it, quick and without overshoot.
    const w = 9;
    handVX += (w * w * ((touch.target[0] / REF_W) * 2 - 1 - handX) - 2 * w * handVX) * dt;
    handV += (w * w * (1 - (touch.target[1] / REF_H) * 2 - handY) - 2 * w * handV) * dt;
  } else if (steering && cam.target) {
    // The player's own hand on camera (cam-input.ts): already smooth, so it is followed closely
    // (gently at first, as the hand is found: a short glide over to it).
    const k = 1 - Math.exp(-dt * (3 + 117 * cam.grip * cam.grip));
    const to = arm.clampTip([cam.target[0], cam.target[1]]);
    handVX = (((to[0] / REF_W) * 2 - 1 - handX) * k) / Math.max(dt, 1e-3);
    handV = ((1 - (to[1] / REF_H) * 2 - handY) * k) / Math.max(dt, 1e-3);
  } else if (steering) {
    const has = (a: string, b: string) => held.has(a) || held.has(b);
    const dy = (has('arrowup', 'w') ? 1 : 0) - (has('arrowdown', 's') ? 1 : 0);
    const dx = side.dir((has('arrowright', 'd') ? 1 : 0) - (has('arrowleft', 'a') ? 1 : 0));
    // (Tilted into the air, the hand climbs or dives with the air's lift: surfing it, Q / E.)
    const surf = airKeys.has('e') || airKeys.has('q') ? clamp(arm.climb, -1.2, 1.2) * 0.75 : 0;
    handV += (dy * 1.25 + surf - handV) * Math.min(1, dt * 9);
    handVX += (dx * 0.8 - handVX) * Math.min(1, dt * 7);
  } else {
    // Autopilot: a child's hand, a little behind the line and a little loose.
    // (Not above the middle of the window: a child's arm held up high for long looks strained.)
    // (No line: reach for the nearest thing coming that can be touched, a mailbox, a fisherman, the smoke: sights.ts.)
    const reach = line ? null : tripWorld ? tripWorld.aim() : sightAim();
    const target = clamp(line ? line.y + Math.sin(t * 1.7) * 0.006 : reach ?? 1 - (REST_TIP[1] / REF_H) * 2 + Math.sin(t * 0.8) * 0.05, AUTO_BOTTOM, AUTO_TOP);
    const w = line ? 7 : reach !== null ? 4 : 2.5;
    handV += (w * w * (target - handY) - 2 * 0.85 * w * handV) * dt;
    // ...and drifting slowly about a comfortable column.
    const cx = REST_TIP[0] + Math.sin(t * 0.05) * 70 + Math.sin(t * 0.13 + 1) * 30;
    const wx = 1.2;
    handVX += (wx * wx * ((cx / REF_W) * 2 - 1 - handX) - 2 * 0.9 * wx * handVX) * dt;
  }
  handX += handVX * dt;
  handY += handV * dt;
  // The arm's reach: past it the hand stops where the stretched arm put it (hand3d.ts).
  const [rx, ry] = arm.reachAt;
  const gap = Math.hypot(rx - handTip[0], ry - handTip[1]);
  if (arm.stretched && gap > 8) {
    const k = Math.min(1, (gap - 8) / gap);
    handX += ((rx / REF_W) * 2 - 1 - handX) * k;
    handY += (1 - (ry / REF_H) * 2 - handY) * k;
    handV *= 0.5;
    handVX *= 0.5;
  }
  // Keep the fingertips where the arm reaches cleanly (hand3d.ts REACH: inside the window, never
  // through its frame or the door, never straining): at the edge the motion that pushes out stops,
  // and along a slanting edge the hand slides.
  const want: [number, number] = [((handX + 1) / 2) * REF_W, ((1 - handY) / 2) * REF_H];
  const [tx, ty] = arm.clampTip(want);
  const ox = want[0] - tx;
  const oy = want[1] - ty;
  const od = Math.hypot(ox, oy);
  if (od > 1e-6) {
    // (Of the velocity, only the part pushing out through the edge is taken away; handV is up-positive.)
    const nx = ox / od;
    const ny = oy / od;
    const vx = handVX * (REF_W / 2);
    const vy = -handV * (REF_H / 2);
    const out = Math.max(0, vx * nx + vy * ny);
    handVX = (vx - out * nx) / (REF_W / 2);
    handV = -(vy - out * ny) / (REF_H / 2);
  }
  handX = (tx / REF_W) * 2 - 1;
  handY = 1 - (ty / REF_H) * 2;
  // The painted hand: fingertips on the line, tilted a little with it.
  const near = line ? Math.abs(line.y - handY) : 9;
  handOn = clamp(1 - (near * REF_H) / 2 / 40, 0, 1);
  const slope = line && near < 0.15 ? line.slope : 0;
  handTip[0] = tx;
  handTip[1] = ty;
  // The hand points left (forward), so a line rising to the left (negative slope) lifts the fingers.
  handLift += (REST_LIFT + clamp(-Math.atan(slope) * 0.6, -0.25, 0.25) + clamp(handV * 0.1, -0.08, 0.08) - handLift) * Math.min(1, dt * 6);
  // The hand's tilt into the air and the palm: the keys, a finger's speed, or (riding along, left to
  // itself) a slow surf up and down the air.
  let tiltTo = 0;
  if (airKeys.has('e')) tiltTo += 1;
  if (airKeys.has('q')) tiltTo -= 1;
  if (touch.target) {
    const y = touch.target[1];
    if (fingerY >= 0 && dt > 0) fingerVY += ((y - fingerY) / dt - fingerVY) * Math.min(1, dt * 8);
    fingerY = y;
    // (Dragged up, the leading edge goes up: a hand climbing the air; down, it dives.)
    tiltTo = clamp(-fingerVY / 320, -1, 1);
  } else (fingerY = -1), (fingerVY = 0);
  if (!airKeys.size && !touch.target && mode === 'ride' && idle >= 5) tiltTo = 0.3 * Math.sin(t * 0.55) + 0.12 * Math.sin(t * 1.43 + 1.1);
  handTilt += (tiltTo - handTilt) * Math.min(1, dt * 9);
  handPalm += ((airKeys.has('f') ? 1 : 0) - handPalm) * Math.min(1, dt * 6);
}

// ---- Input ----
addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'o' && !e.repeat && mode !== 'title') {
    outside.toggle();
    tipFor('', 0.01); // (the outside view lists its own controls in a corner: outside-view.ts)
    return;
  }
  if (outside.want && k === 'escape') return void outside.toggle(false);
  if (outside.key(k, true)) return void e.preventDefault();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 's', 'a', 'd'].includes(k)) {
    held.add(k);
    idle = 0;
    e.preventDefault();
  }
  if (mode !== 'title' && play.key(k, true)) e.preventDefault(); // (the gesture keys work riding along too)
  if (mode !== 'title' && (k === 'q' || k === 'e' || k === 'f')) {
    airKeys.add(k);
    idle = 0;
    e.preventDefault();
  }
  if (k === 'escape' && mode !== 'title') showCard();
  if (k === 'n' && mode !== 'title' && !e.repeat) skipLandscape();
  if (k === 'l' && mode !== 'title' && !e.repeat) head.glance(); // a look down at the legs, when asked (they come by themselves only rarely)
  if (k === 'g' && mode !== 'title' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) holdNext(); // the next thing to hold out of the window
  if (k === 'r' && !e.repeat) radio.toggle();
  if (k === 'h' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) toggleCam(); // your own hand, on camera
  if (radio.choice === 'stories' && (k === ',' || k === '.') && !e.repeat) k === ',' ? radio.prev() : radio.next();
  if (k === 'k') {
    choices.set('pixel', pixelLook ? '' : '1');
    tipFor(pixelLook ? 'pixel art look' : 'full resolution look', 3);
  }
});
addEventListener('keyup', (e) => {
  outside.key(e.key.toLowerCase(), false);
  held.delete(e.key.toLowerCase());
  airKeys.delete(e.key.toLowerCase());
  play.key(e.key.toLowerCase(), false);
});
addEventListener('blur', () => (held.clear(), airKeys.clear(), play.clearKeys()));
touch.enabled = () => mode !== 'title' && !outside.want && !ui.paused;
/** The painted tablet in front of the child, pressed, is the tablet lifted. */
const seatPocket = pocket(canvas, car.camera, car.view, car.body, () => ui.toggleTablet(true));
/** The first ride on a device: once the line about the controls has gone, one about the tablet, never again. Seconds of riding till then. */
let pointOut = 10.5;
function pointOutTablet(dt: number) {
  if (ui.known || prefs.words === 'off' || mode === 'title' || ui.paused || outside.want || (pointOut -= dt) > 0) return;
  ui.knows();
  const seen = seatPocket.inView();
  const what = 'change the car, the weather, what you hold\u2026';
  tipFor(document.body.classList.contains('touch') ? (seen ? `Tap the tablet in the seat pocket: ${what}` : `Tap, then the button in the corner: ${what}`) : `P${seen ? ', or the tablet in the seat pocket' : ' for your tablet'}: ${what}`, 10, true);
  // (Its screen lights while the line is up.)
  tabWake = 1.7;
}

function begin(m: Mode) {
  pending = null;
  waitNote.style.opacity = '0';
  audio.start().catch((e: unknown) => console.warn('audio start failed', e));
  mode = m;
  hold.held?.now();
  $('card').classList.add('gone');
  $('hud').classList.toggle('gone', m !== 'play');
  document.body.classList.toggle('riding', true);
  if (m === 'play') play.reset();
  styleDue = true;
  if (document.body.classList.contains('touch')) return void tipFor(m === 'play' ? 'drag to move your hand · drag up or down to surf the wind · two fingers wave' : 'the hand follows on its own; drag to take it, up and down to surf the wind · the pinwheel button gives you something to hold', 9);
  tipFor(m === 'play' ? 'arrows move your hand · Q E tilt it into the wind · F palm to the wind · space pinch or grip · Z point · X turn over · C fist · V wave · G hold something · L look down' : 'the hand follows on its own; arrow keys to take it · Q E tilt into the wind · F palm to the wind · Z point · X turn over · C fist · V wave · G hold something · L look down', 9);
}
function showCard() {
  if (mode === 'play') saveBest();
  play.clearKeys();
  airKeys.clear();
  toggleCam(false);
  mode = 'title';
  titleT = 99;
  $('card').classList.remove('gone');
  $('hud').classList.add('gone');
  document.body.classList.remove('riding');
}
function saveBest() {
  if (play.score <= best) return;
  best = play.score;
  try {
    localStorage.setItem(BEST_KEY, String(Math.floor(best)));
  } catch {}
}

// Awards go to the interface (ui.ts) as toasts, with a quiet chime.
let hintId = '';
play.onEvent = (e) => progress.emit(e);
play.onAward = (pts, x, y, label, id) => {
  awarded = true;
  // (Shown on the thing that earned them, with its name: feedback.ts.)
  feel.point(pts, label, x, y, id);
  if (pts >= 12) audio.sfx('chime', clamp((x / REF_W) * 2 - 1, -1, 1) * 0.6);
};

// ---- Each frame ----
let t = 0;
/** Where the shadows matter: where the child looks. */
const sunAt = new THREE.Vector3();
let last = performance.now();
let wasDark = false;
let lastBiome: string = route.stretchAt(drive.s).place ?? route.stretchAt(drive.s).biome;
let poleIndex = new Map<object, number>();

function step(dt: number) {
  // (The land and the road move this step: no update of their matrices is skipped until the step's own.)
  for (const h of held3d) h.fresh = false;
  t += dt;
  idle += dt;
  // Touch screens: a finger down steers like a held arrow key; in Play the gestures come by themselves; two fingers wave.
  touchStep(dt);
  if (touch.down) idle = 0;
  // Camera control: the player's own hand steers while it is seen; a moment after it's gone the ride takes the hand back.
  const camHad = !!cam.target;
  camStep(dt, env.window, play.holding, mode === 'play' && play.targets.some((x) => x.err < x.reach));
  if (cam.target) idle = 0;
  else if (camHad) idle = Math.max(idle, 4);
  play.camPose = cam.pose;
  play.autoGesture = touch.down || touch.since < 0.8;
  if (touch.wave) {
    touch.wave = false;
    if (mode === 'play') (play.key('v', true), setTimeout(() => play.key('v', false), 900));
    else arm.poke('wave');
  }
  let pt = perf.now();
  drive.update(dt, t);
  handAir.water = tripWorld?.water ?? 0;
  handAir.rise = tripWorld?.rise ?? 0;
  handAir.update(dt, drive.s, drive.v, tunnelLight.k, !!route.crossingAt(drive.s));
  // Plan the road well past the farthest land, so no hill is ever built over where the road will go.
  route.ensure(drive.s + 7000);
  // (Where the car is across the road is its lane's business: lane.ts. From here on it is `view`.)
  const p = carAt(route, drive.s);
  const bend = carCurve(route, drive.s);
  Object.assign(view, { x: p.x, z: p.z, s: drive.s, h: p.h, speed: drive.v, night: sky.night });
  world.position.set(-p.x, -route.roadY(drive.s), -p.z);
  car.group.rotation.y = -p.h;
  // Nose up on a climb, down on a descent (a touch less than the true grade: it reads better).
  car.group.rotation.z = Math.atan(route.grade(drive.s)) * 0.8;
  car.update(dt, t, drive.v, bend, drive.brake, extra.bump(drive.s));
  // (From the back seat the land behind is let go; outside, it's kept all round: land.ts FAR_BEHIND.)
  land.wide = outside.want || outside.active;
  pt = perf.lap('drive', pt);
  // (The near ground falling behind the car gets more time, so it never runs out.)
  land.update(dt, t, view, land.behind > 2 ? Math.max(buildMs, 6) : buildMs);
  pt = perf.lap('land', pt);
  strips.update(dt, t, view);
  pt = perf.lap('strips', pt);
  extra.update(dt, t, view);
  easeGrass(dt);
  pt = perf.now();
  // Light: the day goes on, and the shadow box sits where the child is looking.
  hours.tick(dt);
  const look = p.h + LOOK;
  // (The shadows matter where the child looks, or round the car when seen from outside.)
  outside.update(dt, drive.v, drive.brake, bend, drive.s, !!route.tunnelAt(drive.s, 60));
  const near = 14 * (1 - outside.k);
  sunAt.set(Math.cos(look) * near, 0, Math.sin(look) * near);
  light();
  tripWorld?.light(sky, view, t);
  pt = perf.lap('sky', pt);
  setFloraCamera(outside.active ? outside.camera : null);
  scene.updateMatrixWorld();
  for (const h of held3d) h.fresh = true;
  pt = perf.lap('matrices', pt);
  // The lines in view, and the hand on them.
  tracks = [...roadTracks(route, drive.s, p.x, p.z), ...extra.tracks(view)];
  // (Only what the child can see: in a window, near enough, not behind the land.)
  hits = visibleHits(crossings(tracks, car.camera, handX, lowW / lowH), car.camera, handX, route, world);
  // Riding along, the treetops (high above the hand's restful band) are traced in miniature
  // along the top of that band: the hand follows the treeline's rise and fall below it.
  if (mode === 'ride' && idle >= 5) hits = hits.map((h) => (h.kind === 'trees' && h.y > COMFY_TOP ? { ...h, y: COMFY_TOP - 0.12 + clamp((h.y - COMFY_TOP) / 0.5, 0, 1) * 0.12, slope: h.slope * 0.25 } : h));
  moveHand(dt, t);
  pt = perf.lap('lines', pt);
  const out = play.update({
    dt,
    t,
    play: mode === 'play',
    ride: mode === 'ride',
    auto: mode === 'ride' && idle >= 5,
    shut: env.window > 0.3 || (env as { windowWant?: number }).windowWant === 1,
    hits,
    following,
    tip: handTip,
    camera: car.camera,
    carX: p.x,
    carZ: p.z,
    roadY: route.roadY(drive.s),
    s: drive.s,
    water: waterNear(drive.s),
    night: sky.night,
  });
  intent = mode === 'title' ? undefined : out.intent;
  // The window up and fogged: one finger draws on the glass (Z in Play; now and then on its own riding along: glass.ts).
  const pen = pass.glass.pen({ dt, t, mode, auto: mode === 'ride' && idle >= 5, tip: arm.penAt, outside: outside.active, finger: touch.down || cam.pose === 'point' });
  if (pen) {
    intent = pen.intent;
    if (pen.goto) {
      [handTip[0], handTip[1]] = pen.goto;
      handX = (pen.goto[0] / REF_W) * 2 - 1;
      handY = 1 - (pen.goto[1] / REF_H) * 2;
      handV = handVX = 0;
    }
    if (pen.pts && pen.at) {
      play.score += pen.pts;
      feel.point(pen.pts, 'drew on the window', pen.at[0], pen.at[1]);
    }
  }
  feel.update({ dt, t, mode, shut: env.window > 0.3, hits, tracks, tip: handTip, handX, camera: car.camera, view: car.view, pose: play.pose, night: sky.night, outside: outside.active });
  prompt = out.prompt;
  const hint = mode === 'play' ? play.hint : null;
  const hid = hint ? hint.id : '';
  if (hid !== hintId) {
    if (hintId) progress.emit({ kind: 'prompt', id: hintId, key: '', label: '', off: true });
    if (hint) progress.emit({ kind: 'prompt', id: hint.id, key: hint.key, label: hint.label });
    hintId = hid;
  }
  trackSun();
  seen();
  progress.score = play.score;
  progress.streak = play.streak;
  progress.best = Math.max(best, play.score);
  progress.distance = drive.s;
  progress.mode = mode;
  sounds(dt);
  hud(dt);
  perf.lap('play', pt);
}

/** The hour, as it comes or held (hours.ts); a special trip has its own. */
const hours = new Hours();
function light() {
  sky.turned = hours.turning;
  sky.apply(trip?.day ?? hours.at(t), sunAt, t);
}
/** Something chosen on the tablet that shows in the world outside is still coming on. */
let coming = false;
choices.on((k) => {
  if (k === 'pixel') {
    pixelLook = choices.get('pixel') === '1';
    if (ready) resize();
  } else if (k === 'quality') quality.choose(choices.get('quality'));
  else {
    if (k === 'time' || k === 'cycle') hours.changed(t);
    coming = true;
  }
});
/** The ride waits (the tablet is up), but another hour, weather or season comes over the land all the same, to be seen. */
function comeOn(dt: number) {
  if (!coming || trip) return;
  hours.tick(dt);
  const more = extra.glide(dt, view);
  view.night = sky.night;
  // (The car stands where it stood: only what the light, the snow and the wet are laid on is told of them.)
  extra.shows(t, view);
  strips.update(0, t, view);
  land.update(0, t, view, 2);
  light();
  coming = more || hours.turning;
}

const WET = ['lake', 'wetland', 'coast', 'paddy'] as const;
function waterNear(s: number): number {
  return Math.min(1, WET.reduce((a, b) => a + route.amount(s, b), 0));
}

// ---- Music: the style follows the landscape and the hour, never more often than every few minutes ----
const STYLE_GAP = 200;
let styleDue = true; // evaluate at the next landscape or day change
let styleAt = -999;
let sunUp = -999; // when the sun last came up
let curStyle: StyleId = tripChosen?.mood.style ?? 'ambient';
let styleN = 0;
const DRY: string[] = ['mountain', 'desert', 'canyon'];
const TOWN: string[] = ['farm', 'pasture', 'meadow', 'prairie', 'vineyard', 'paddy'];
function wantedStyle(biome: string): StyleId {
  const hour = Math.floor(route.stretchAt(drive.s).i);
  if (sky.night > 0.5) return DRY.includes(biome) || hour % 2 ? 'drone' : 'ambient';
  if (t - sunUp < 260) return 'musicbox';
  if (DRY.includes(biome)) return 'ambient';
  if (TOWN.includes(biome)) return hour % 2 ? 'groove' : 'lofi';
  return biome === 'forest' || biome === 'pine' || biome === 'birch' || biome === 'bamboo' ? 'ambient' : 'lofi';
}
function pickStyle(biome: string) {
  if (!styleDue || t - styleAt < STYLE_GAP) return;
  styleDue = false;
  styleAt = t;
  const w = wantedStyle(biome);
  if (w === curStyle) return;
  curStyle = w;
  styleN++;
  audio.setStyle(w);
}

// ---- Things seen, for the journal: each landscape, animal kind, bridge size, junction kind, and the hour ----
const seenIds = new Set<string>();
const ANIMALS: Record<string, string> = { cow: 'Cows', sheep: 'Sheep', lamb: 'Lambs', horse: 'Horses', goat: 'Goats' };
let seenN = 0;
function see(id: string, title: string) {
  if (seenIds.has(id)) return;
  seenIds.add(id);
  progress.emit({ kind: 'seen', id, title });
}
function seen() {
  if (mode === 'title' || ++seenN % 6) return;
  const s = drive.s;
  const st = route.stretchAt(s);
  see(stretchKey(st), st.place ? stretchName(st) : st.biome[0].toUpperCase() + st.biome.slice(1));
  if (st.place) return; // (a trip has no hours, bridges or herds of the open road)
  const near = route.crossings.find((c) => s > c.s0 - 250 && s < c.s1);
  if (near) see(`bridge:${near.size}`, near.size === 'creek' ? 'A creek bridge' : near.size === 'wide' ? 'A wide river bridge' : 'A river bridge');
  const j = route.junctions.find((q) => q.s > s - 5 && q.s < s + 150);
  if (j) see(`junction:${j.kind}`, j.kind === 'light' ? 'A traffic light' : 'A stop sign');
  for (const a of animalsNear(view.x, view.z, 70)) see(`animal:${a.sp}`, ANIMALS[a.sp] ?? a.sp);
  const n = sky.night;
  if (n > 0.9) see('time:night', 'Night');
  else if (n < 0.1) return;
  else if (n > 0.3 && n < 0.7) see(sunRising ? 'time:sunrise' : 'time:sunset', sunRising ? 'Sunrise' : 'Sunset');
}
let sunRising = false;
let prevNight = 0;
function trackSun() {
  const d = sky.night - prevNight;
  if (Math.abs(d) > 1e-5) sunRising = d < 0;
  prevNight = sky.night;
}

function sounds(_dt: number) {
  const dark = sky.night > 0.5;
  if (dark !== wasDark) {
    wasDark = dark;
    audio.cue(dark ? 'dusk' : 'dawn', 0);
    if (!dark) sunUp = t;
    styleDue = true;
  }
  const st = route.stretchAt(drive.s);
  const biome = st.place ?? st.biome;
  if (biome !== lastBiome) {
    lastBiome = biome;
    audio.cue('arrive', 0.4);
    styleDue = true;
  }
  if (mode !== 'title' && !tripChosen) pickStyle(biome);
  // A soft whoosh as each pole goes past the window.
  for (const run of route.poles) {
    if (run.s1 < drive.s - 10 || run.s0 > drive.s + 10) continue;
    const k = run.poles.findIndex((s) => s > drive.s - 6);
    if (k >= 0 && poleIndex.get(run) !== k && run.poles[k] < drive.s + 2) {
      poleIndex.set(run, k);
      if (drive.v > 6) audio.sfx('swish', 0.8);
    }
  }
  audio.setIntensity(clamp(drive.v / CRUISE, 0, 1.2));
  // (The air on the hand out of the window: none when it's in, or the view is outside the car.)
  audio.setHandAir(outside.active ? 0 : arm.airK * (1 - handAir.water), arm.buffetK);
  audio.setNight(sky.night);
  audio.setEnergy(0.25 + 0.2 * (drive.v / CRUISE));
}

function hud(dt: number) {
  if (tipT > 0 && (tipT -= dt) <= 0) ($('tip').style.opacity = '0'), $('tip').classList.remove('now');
  pointOutTablet(dt);
  if (false as boolean) {
    $('score').textContent = String(Math.floor(play.score));
    $('mult').textContent = play.mult > 1 ? `×${play.mult}` : best ? `best ${Math.floor(best)}` : '';
  }
  ($('line') as HTMLElement).textContent = '';
}

/** Seconds the title card has been up (the world runs this long behind it, then holds). */
let titleT = 0;
// The other seat is the other lane (lane.ts): what stands by our side of the road, and the driver's place in the
// car, are built again there, and the world runs on a moment behind the card to settle, as it did at first.
function settleSeat() {
  if (seatBuilt === side.now) return;
  seatBuilt = side.now;
  outside.reseat();
  strips.clear();
  extra.reseat();
  resize();
  titleT = Math.min(titleT, 0.8);
}
// (Changed while the world was still being built: seen to before the first frame.)
side.on(() => (ready && settleSeat(), looksDraw()));
// Another skin, top or paint (looks.ts): on at once, and the title card's small pictures of them drawn again.
looks.on((k) => {
  // (A long sleeve's shape is fetched the first time.)
  if (k === 'sleeve') return void arm.wear().then(looksDraw);
  // (So are the things to hold: on the card and the tablet in the hand at once, on the way fetched from the door's pocket.)
  if (k === 'hold') return void hold.sync(() => (atOnce() && ready && (handOver(), hold.held?.settle()), looksDraw()));
  // (So is another car.)
  if (k === 'car') return void otherCar();
  if (k === 'paint') {
    car.paint = looks.colour('paint', car.paintComes);
    outside.body.setPaint(car.paint);
    resize();
  } else arm.dress();
  looksDraw();
});
async function otherCar() {
  if (!(await loadCar())) return;
  outside.body.setShape(cars.now?.shape ?? null);
  arm.lower.restyle();
  resize();
  looksDraw();
}
// (One chosen while the world was still being built.)
void otherCar();
/** What the hand holds (hold.ts): nothing of it is here until something is chosen. */
const hold = new Hold(arm, seed, () => pass.warmArm(car.view), () => audio.scapeRig());
/** Behind the title card, and while the ride waits under the tablet, things change hands at once. */
const atOnce = () => mode === 'title' || ui.paused;
const handOver = () => hold.held && (hold.held.atOnce = atOnce());
void hold.sync();
/**
 * The two pictures of "You and the car" (ui-looks.ts): from the seat, and of the car from outside; then the card's own frame again.
 * By the light of noon, whatever the hour of the ride: at night there was hardly a colour to see. (A special trip has a light of its own.)
 */
function showLooks(take: (view: HTMLCanvasElement, which: 0 | 1) => void) {
  const both = () => {
    outside.seat(() => (draw(), take(canvas, 0)));
    outside.still(() => (draw(), take(canvas, 1)));
  };
  if (tripWorld) both();
  else sky.by(0.12, sunAt, t, both);
  draw();
}
/** `?manual` (for the tests): after the first frame the page draws only when __rt.step() is called, so a slow software renderer isn't kept busy between test commands. */
const manual = params.has('manual');
/** What the first frame took (ms): building what wasn't built yet, compiling, drawing (perf.ts). */
let firstFrameMs = 0;
let lastNow = 0;
function frame(now: number) {
  if (!manual) requestAnimationFrame(frame);
  const f0 = performance.now();
  const interval = now - lastNow;
  lastNow = now;
  // (Never below 0: a frame stamped before the last build step finished would run time backwards.)
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  if (!ready) settleSeat();
  // (The tablet up: the trip waits. The title card waits too: the world settles for a moment behind it, then holds still until a choice is made.)
  const going = !ui.paused && !(mode === 'title' && (titleT += dt) > 1.2);
  if (going) step(dt);
  // (Held behind the title card: the land around goes on being built meanwhile, the car standing still.)
  else if (mode === 'title' && !ui.paused) land.update(0, t, view, 10);
  if (!going) comeOn(dt);
  draw();
  ui.drawn?.(canvas);
  perf.endFrame();
  // (Only the drive's frames are judged: not hidden, not held behind the card or the tablet.)
  if (ready && !document.hidden && mode !== 'title' && !ui.paused) quality.frame(interval, performance.now() - f0);
  if (!ready) {
    // The first frame is drawn (behind the card): a choice made while waiting starts now.
    ready = true;
    firstFrameMs = Math.round(performance.now() - f0);
    setTimeout(paintBare, 300);
    if (pending) begin(pending);
    hold.held?.settle();
    looksReady({ skin: SKIN_LIT, cloth: arm.clothComes, paint: car.paintComes }, showLooks);
  }
}

const sunDir = new THREE.Vector3();
const cullP = new THREE.Matrix4();
const carQ = new THREE.Quaternion();
/** The painted car and hand over the world, the light inside for the time of day. */
/** The child's arm and head posed for this moment (each drawn frame; and each step of __rt.step, so a
 * test running many steps at once sees the arm follow as it would frame by frame). */
function pose() {
  handOver();
  hold.held?.from(outside);
  const n = sky.night;
  arm.update({ t, tip: handTip, lift: aim(handLift), speed: drive.v, vy: handV, onLine: handOn, steer: mode === 'play' || idle < 5, auto: mode === 'ride' && idle >= 5 && !play.holding, intent, night: n, glow: pass.u.glowK.value, tab: pass.u.tabK.value, sun: sky.light.sun, ambient: sky.light.ambient, camera: car.camera, view: car.view, outsideK: outside.reachK, tilt: handTilt, palm: handPalm, air: handAir, free: handFree, live: cam.live, swing: carCurve(route, drive.s) * drive.v * drive.v, event: awarded, beat: audio.beatNow });
  head.update({ t, body: arm.body, reach: arm.reachEye, lean: arm.lean, glass: arm.glassG, tip: arm.tipAt, event: awarded, busy: idle < 5, streak: play.mult > 1, night: n, outside: outside.active });
  awarded = false;
}

function draw() {
  let pt = perf.now();
  const o = pass.octx;
  // 'copy' replaces every pixel (the open windows too), so no separate clear is needed.
  o.globalCompositeOperation = 'copy';
  if (env.window > 0.01) paintBare();
  o.drawImage(env.window > 0.01 ? interiorBare : interior, 0, 0);
  o.globalCompositeOperation = 'source-over';
  // Light inside the car: sun patches through the windows (moving as the road turns), dust in the beams.
  const sunL = sky.light.sun;
  sunDir.copy(sunL.position).sub(sunL.target.position).normalize().applyQuaternion(carQ.copy(car.group.quaternion).invert());
  const blue = sunL.color.b / Math.max(1e-3, sunL.color.r);
  paintLight(o, { ahead: sunDir.x, up: sunDir.y, right: sunDir.z }, Math.min(1, Math.max(0, (0.8 - blue) / 0.55)), sky.night, t);
  // Inside the car the light follows the sky: warm in the evening, dim and blue at night.
  const n = sky.night;
  const h = sky.horizon;
  pass.u.tint.value.setRGB(
    (1 - n * 0.82) * (0.9 + h.r * 0.14),
    (1 - n * 0.8) * (0.9 + h.g * 0.1),
    (1 - n * 0.7) * (0.88 + h.b * 0.1),
  );
  // The cabin's own lights: the dash glows as night falls; the tablet's screen wakes for a while
  // when there's news (an achievement, something new seen) and while it's up.
  pass.u.glowK.value = smoothstep(0.35, 0.9, n);
  pass.u.shadowK.value = 0.55 * (1 - n * 0.7);
  tabWake = Math.max(ui.paused ? 1 : 0, tabWake - (performance.now() - tabLast) / 1000 / 6);
  pass.u.tabK.value = Math.max(Math.min(1, tabWake * 1.5) * (0.35 + 0.65 * n), 0.9 * seatPocket.glow((performance.now() - tabLast) / 1000));
  tabLast = performance.now();
  pt = perf.lap('interior', pt);
  pose();
  head.apply(car.camera, car.view, ...pass.visX);
  // From outside: the world through the outside camera, the arm in it (drawn back in as the window winds up), no cabin.
  pass.outside = outside.active;
  arm.viewFrom(outside.active ? outside.camera : null, outside.body.window);
  outside.tuck(arm.root);
  hold.held?.drawn(outside);
  const fx = document.getElementById('rtfx');
  if (fx) fx.style.visibility = outside.active ? 'hidden' : '';
  // (And the points and notes over the picture: seen from outside they'd sit on the car's glass.)
  document.body.classList.toggle('outside', outside.active);
  // Tiles out of view are left out before the renderer walks the scene (land.ts cull).
  const cam = outside.active ? outside.camera : car.view;
  cam.updateMatrixWorld();
  land.cull(pass.projectionFor(cam, cullP), cam.matrixWorld);
  perf.lap('rig', pt);
  // (The far trees' pictures, where one is missing or behind the season: tree-cards.ts.)
  drawTreeCards(renderer);
  pass.render(scene, outside.active ? outside.camera : car.view, outside.active ? null : { camera: car.camera, body: car.body });
}
let tabWake = 0;
let tabLast = performance.now();
progress.on((e) => {
  if (e.kind === 'achievement' || e.kind === 'seen') tabWake = 1;
});

// Build what's around the start before the first frame, so it doesn't appear piece by piece.
route.ensure(drive.s + 7000);
{
  // (In slices with a breath between: the title card answers meanwhile.)
  const at = { ...view, ...carAt(route, drive.s) };
  for (let k = 0; k < 400 && !land.settled; k++) {
    land.update(0, 0, at, 90);
    await breathe();
  }
}
await breathe();
// Every shader the drive will need, compiled under the title card (warm.ts): no hitch the first time a bridge, a bus or a town comes by.
// (Before the first frame, so that frame doesn't stop to compile them one by one.)
let warmed: { ms: number; programs: number } | null = null;
scene.updateMatrixWorld();
// (The throwaways are built first, with a breath before they are drawn.)
const warmSets = [...(await extra.warm(breathe)), ...(trip ? [] : [warmSights(decorCtx, drive.s + 4000), strips.warm()])];
await breathe();
drawTreeCards(renderer);
await breathe();
const warmMs = await warmShaders({ renderer, scene, camera: car.camera, target: pass.target, sets: warmSets });
// (And the arm's own pass: the legs and the lower cabin, hidden until the child looks down, and the glass's drops and finger.)
pass.warmArm(car.view);
warmed = { ms: Math.round(warmMs), programs: renderer.info.programs?.length ?? 0 };
requestAnimationFrame(frame);
if (params.has('autoplay')) choose('play'); // (only ?autoplay skips the title card; a stale ?play in the address must not)

/** N: on to the next landscape. The road is planned before the land is built, and the land and strips around the new spot are built at once. */
function skipLandscape() {
  const st = route.stretchAt(drive.s);
  route.ensure(st.s1 + 7000);
  const next = route.stretches[st.i + 1];
  if (!next) return;
  goTo(next.s0 + 60);
}
/** On to road position s at once, the land and strips around it built before the next frame. */
function goTo(s: number) {
  drive.s = s;
  drive.v = CRUISE;
  Object.assign(view, carAt(route, drive.s), { s: drive.s, speed: drive.v });
  route.ensure(drive.s + 7000);
  // (The first call queues the tiles around the new spot; then build until the near ones are done.)
  land.update(0, t, view, 50);
  for (let k = 0; k < 400 && !land.settled; k++) land.update(0, t, view, 50);
  strips.update(0, t, view, 1e9);
}

// ---- Testing aids: __rt.step(n) runs n frames at once; __rt.drive.s jumps along the road ----
Object.assign(window, {
  __rt: {
    audio,
    route,
    drive,
    car,
    pass,
    arm,
    outside,
    hold,
    pocket: seatPocket,
    land,
    strips,
    sky,
    play,
    radio,
    /** The weather and window state (read it; the tests also set env.windowUser). */
    env,
    /** What the frames cost, by part, since the last perf.reset() (perf.ts). */
    perf: { report: perf.report, reset: perf.reset, gpu: perf.gpu, get first() { return firstFrameMs; } },
    /** The frame governor (quality.ts): its state; set the rungs; feed it made-up frames (ms) to see what it does. */
    quality: {
      get state() {
        return quality.state;
      },
      get settings() {
        return quality.settings;
      },
      set: (picture: number, work: number) => quality.set(picture, work),
      feed: (interval: number, work: number, n = 1) => {
        for (let i = 0; i < n; i++) quality.frame(interval, work);
      },
    },
    get warmed() {
      return warmed;
    },
    get music() {
      return { style: curStyle, changes: styleN };
    },
    get hits() {
      return hits;
    },
    get hand() {
      return { handX, handY, tilt: handTilt, palm: handPalm, air: { buffet: handAir.buffet, gust: handAir.gust, tunnel: handAir.tunnel, bridge: handAir.bridge, water: handAir.water, rise: handAir.rise, k: arm.airK }, tip: [...handTip], drawn: arm.tipAt, ms: arm.ms, outside: arm.outside, gesture: (k: 'spread' | 'wave') => arm.poke(k), following, score: play.score, mode, intent, pose: play.pose, targets: play.targets.map((x) => `${x.name}:${Math.round(x.err)}`) };
    },
    step(n: number, dt = 1 / 60) {
      for (let k = 0; k < n; k++) (step(dt), k < n - 1 && pose());
      draw();
      perf.endFrame();
    },
    /**
     * Run n frames of the drive without drawing them (each its own frame in __rt.perf, the arm and head
     * posed as 'rig'): the script's own costs, quick even where WebGL is drawn in software.
     */
    run(n: number, dt = 1 / 60) {
      for (let k = 0; k < n; k++) {
        step(dt);
        const p0 = perf.now();
        pose();
        perf.lap('rig', p0);
        perf.endFrame();
      }
    },
    jump(s: number) {
      drive.s = s;
    },
    /** The ride waiting (the tablet up) for n frames: what was chosen comes on; drawn once at the end. */
    wait(n = 1, dt = 1 / 60) {
      for (let k = 0; k < n; k++) comeOn(dt);
      draw();
      ui.drawn?.(canvas);
    },
    skip: () => skipLandscape(),
    /** On to road position s, built at once (like N). */
    goTo: (s: number) => goTo(s),
    /** Build all the land still to build, at once (a test aid: then the frame's draw calls are what driving there draws). */
    buildAll: () => land.update(0, t, view, 1e9),
    /** Hold the car still for `secs` seconds (tests of things that don't need the road to go by: no new landscape to build). */
    stop: (secs = 9999) => limitSpeed('test', 0, secs, 0.1),
  },
});
