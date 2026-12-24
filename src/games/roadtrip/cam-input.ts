// The player's own hand, on their webcam, moving the child's (camera control: H, the title card, the
// tablet's settings). Nothing here for anyone who doesn't turn it on: this file is only the state the
// game reads and the easing, and the camera and the hand tracker (cam-track.ts) are fetched on the
// first click. It is an input source like touch-input.ts:
//
// - `cam.target` is where the child's hand goes (main.ts moveHand), from where the player's hand is in
//   a comfortable box in the camera's view (cam-hand.ts), mirrored: right is right;
// - `cam.live` is the hand itself, in the game's own joint channels (hand-motion.ts), laid over what
//   the hand would do by itself with the eased `weight`;
// - `cam.pose` is a gesture made on camera, which counts in Play as its key does (score.ts);
// - a fist held for a moment opens the menu (`camMenu`, ui.ts) and closes it again: while it's open the
//   hand points at its buttons, and a pinch, held for a moment, presses the one it is on.
//
// The camera's picture is never shown, saved or sent: frames go from the browser's camera to the
// tracker in this page and are dropped, and only this moment's joint angles are kept.
import { REF_W } from './paint';
import type { HandPose } from './hand-intent';
import type { LiveHand } from './hand-motion';
import { N } from './hand-motion';
import { side } from './side';

export type CamStatus = 'off' | 'ask' | 'load' | 'seek' | 'follow' | 'lost' | 'error';

/** One moment of the player's hand, as cam-hand.ts reads it (filtered, in the game's units). */
export interface HandReading {
  /** When the camera took the picture (ms, the performance.now clock). */
  t: number;
  /** Where the palm is in the comfortable box (0..1 each way, may run a little over), and how fast it goes (a second). */
  u: number;
  v: number;
  du: number;
  dv: number;
  /** The joint channels (hand-motion.ts). */
  ch: Float32Array;
  /** The gesture held, if any. ('space' pinches, or grips a rail, as the key does.) */
  pose: HandPose | 'space' | null;
  /** 0..1 how sure the tracker is. */
  confidence: number;
}

export interface CamState {
  /** The camera is on (or being asked for). */
  on: boolean;
  status: CamStatus;
  /** What went wrong, in words (status 'error'). */
  error: string;
  /** The hand is in view. */
  present: boolean;
  /** Where the hand should go (reference px, 1344 x 756), while it is followed. */
  target: [number, number] | null;
  /** The hand's joints and how much they count (0..1, eased in and out). */
  live: LiveHand;
  pose: HandPose | 'space' | null;
  confidence: number;
  /** 0..1 how closely the child's hand goes after the target (rises gently when the hand is found: no jump to it). */
  grip: number;
}

export const cam: CamState = {
  on: false,
  status: 'off',
  error: '',
  present: false,
  target: null,
  live: { ch: new Float32Array(N), k: 0 },
  pose: null,
  confidence: 0,
  grip: 0,
};

/** The menu a held fist opens. ui.ts shows it and says when it's `open` for the hand; what the hand does there is told to `act`. */
export const camMenu = {
  /** 0..1 how long the fist has been held, of what it takes. */
  hold: 0,
  open: false,
  /** 0..1 how long the pinch on a button has been held, of the `need` (seconds) that button asks. */
  press: 0,
  need: 0.3,
  /** Where the hand points while it's open (0..1 of the comfortable box). */
  u: 0.5,
  v: 0.5,
  act: null as ((what: 'open' | 'close' | 'move' | 'pick') => void) | null,
};
/** Seconds: a fist this short is only a fist; then the ring fills for so long; a hand open this long may do the next thing. */
const FIST_WAIT = 0.25;
const FIST_FILL = 0.75;
const LET_GO = 0.12;
/** The hand has been seen open since it last did something here. */
let ready = false;
/** That closed hand was for the menu: it is no gesture in the game until it opens. */
let spent = false;
let shutT = 0;
let openT = 0;
let was: HandReading['pose'] = null;

/** One step of the hand and the menu. `busy`: the hand is on something a fist holds (Play). */
function menuStep(dt: number, pose: HandReading['pose'], busy: boolean): void {
  const M = camMenu;
  if (pose !== was) shutT = M.hold = M.press = 0;
  was = pose;
  if (pose !== 'fist' && pose !== 'space') {
    if ((openT += dt) >= LET_GO) (ready = true), (spent = false);
    // (While the hand closes it stays on the button it was on.)
    if (M.open) (M.u = place.u), (M.v = place.v), M.act?.('move');
    return;
  }
  openT = 0;
  if (!ready) return;
  shutT += dt;
  let done: 'open' | 'close' | 'pick';
  if (pose === 'fist') {
    if (!M.open && busy) return void (shutT = 0);
    M.hold = Math.min(1, Math.max(0, (shutT - FIST_WAIT) / FIST_FILL));
    if (M.hold < 1) return;
    done = M.open ? 'close' : 'open';
  } else {
    if (!M.open) return;
    M.press = Math.min(1, shutT / M.need);
    if (M.press < 1) return;
    done = 'pick';
  }
  (ready = false), (spent = true);
  shutT = M.hold = M.press = 0;
  M.act?.(done);
}

/** Unseen this long (ms, by the pictures' own times), the hand is held where it was; after that it is let go. */
const HOLD_MS = 300;
/** No answer from the tracker at all for this long (ms): let go too. (Longer: a slow computer may take a while over each picture.) */
const SILENT_MS = 1500;
/**
 * Pictures come unevenly, some way behind the hand, and only 10 to 30 a second. Between them the hand is taken
 * to carry on at its speed, less and less so (this time constant, seconds), and what is shown is pulled after
 * that by a spring that keeps its own speed: a new picture bends its path, it never makes it step.
 */
const CARRY = 0.09;
/** The springs' stiffness (1/s): as stiff as the pictures come often enough for (this over the time between two), within these. */
const STIFF = 1.4;
const PLACE = [15, 28];
const JOINT = [20, 36];
/** The part of the picture the box covers: the window's opening, and the whole pane when the glass is up (main.ts clamps to the exact reach). */
const OPEN = [585, 36, 1115, 545];
const SHUT = [600, 40, 1312, 690];

/** The clock everything here is timed by (ms). The tests put their own in its place. */
export const camClock = { now: () => performance.now() };

let last: HandReading | null = null;
/** When the newest picture was taken, with a hand in it or not, and when its answer came. */
let newest = 0;
let heard = 0;
/** The joints shown now have taken a first reading (then they ease from one to the next). */
let shown = false;
const jointV = new Float32Array(N);
/** The hand's place as shown (0..1 of the box) and its speed; and whether there is one to go on from. */
const place = { u: 0, v: 0, du: 0, dv: 0, on: false };
/** The usual time between two pictures (s). */
let every = 1 / 30;
const subs = new Set<() => void>();
/** Called when the status changes (ui-cam.ts). */
export const onCam = (f: () => void): void => void subs.add(f);

export function setCam(status: CamStatus, error = ''): void {
  if (cam.status === status && cam.error === error) return;
  cam.status = status;
  cam.error = error;
  for (const f of subs) f();
}

/** From the tracker (cam-track.ts): a reading of the hand in the picture taken at t, or null for one without a hand. */
export function camRead(r: HandReading | null, t: number): void {
  if (!cam.on) return;
  if (newest && t > newest) every += (Math.min(0.25, (t - newest) / 1000) - every) * 0.12;
  newest = t;
  heard = camClock.now();
  if (r) last = r;
  look();
}
/** Is the hand in view, and what the status says of it. (Told by every picture too: on the title card and with the tablet up the game doesn't step.) */
function look(): boolean {
  const seen = cam.on && !!last && (newest === last.t || newest - last.t < HOLD_MS) && camClock.now() - heard < SILENT_MS;
  if (cam.on && (cam.status === 'seek' || cam.status === 'follow' || cam.status === 'lost')) setCam(seen ? 'follow' : last ? 'lost' : 'seek');
  return (cam.present = seen);
}

/** Forget the hand (the camera stopped). The child's hand eases back by itself (camStep). */
function forget(): void {
  last = null;
  cam.present = false;
  cam.target = null;
  cam.pose = null;
  cam.confidence = 0;
  camMenu.hold = camMenu.press = shutT = openT = 0;
  camMenu.open = ready = spent = false;
}

type Track = typeof import('./cam-track');
let track: Promise<Track> | null = null;
/** Turned on or off since: an answer that comes back late (the camera, the model) is for nobody. */
let turn = 0;

/** Turn camera control on (only ever from a click or a key: the browser then asks for the camera) or off. */
export function toggleCam(on = !cam.on): void {
  if (on === cam.on) return;
  cam.on = on;
  const mine = ++turn;
  if (!on) {
    forget();
    setCam('off');
    track?.then((m) => m.stop(), () => {});
    return;
  }
  setCam('ask');
  const load = (track ??= import('./cam-track'));
  const fail = (e: unknown) => {
    if (mine !== turn) return;
    cam.on = false;
    turn++;
    forget();
    setCam('error', e instanceof Error ? e.message : String(e));
  };
  load.then(
    (m) => m.start(() => mine === turn && cam.on, fail),
    () => {
      track = null;
      fail(new Error("Camera control didn't load. Check your connection and try again."));
    },
  );
}

/** One step of a critically damped spring (stiffness w) after a goal that itself moves: exact, so steady at any frame rate. Returns the place and its speed. */
function spring(x: number, v: number, goal: number, goalV: number, w: number, dt: number): [number, number] {
  const e = x - (goal - goalV * dt);
  const n = (v - goalV + w * e) * dt;
  const k = Math.exp(-w * dt);
  return [goal + (e + n) * k, goalV + (v - goalV - w * n) * k];
}

/**
 * Each step of the game. `up`: 0..1 the window's glass is up (the box then covers the whole pane).
 * `keys`: a gesture key is held: the key's pose shows, not the camera's.
 * `busy`: the hand is on something a fist holds: a fist there opens no menu.
 */
export function camStep(dt: number, up: number, keys: boolean, busy = false): void {
  const L = cam.live;
  if (!cam.on && L.k === 0) return;
  const seen = look();
  const age = last ? camClock.now() - last.t : 0;
  if (seen && last) {
    // Where the hand is now, not where it was when the picture was taken.
    const left = Math.exp(-Math.max(0, age) / 1000 / CARRY);
    const a = CARRY * (1 - left);
    const u = last.u + last.du * a;
    const v = last.v + last.dv * a;
    if (!place.on) Object.assign(place, { u, v, du: 0, dv: 0, on: true });
    const w = Math.min(PLACE[1], Math.max(PLACE[0], STIFF / every));
    [place.u, place.du] = spring(place.u, place.du, u, last.du * left, w, dt);
    [place.v, place.dv] = spring(place.v, place.dv, v, last.dv * left, w, dt);
    menuStep(dt, last.pose, busy);
  } else {
    shutT = openT = camMenu.hold = camMenu.press = 0;
    place.on = false;
  }
  // (With the menu open the hand is the menu's: the ride has the child's.)
  const mine = seen && !camMenu.open;
  if (mine && last) {
    // (Sitting on the left the picture is turned over: the player's left is the game's right.)
    const x = side.x(Math.min(1, Math.max(0, place.u)), 1);
    const y = Math.min(1, Math.max(0, place.v));
    const e = (i: number) => OPEN[i] + (SHUT[i] - OPEN[i]) * up;
    (cam.target ??= [REF_W / 2, 0])[0] = e(0) + (e(2) - e(0)) * x;
    cam.target[1] = e(1) + (e(3) - e(1)) * y;
    cam.pose = spent ? null : last.pose;
    cam.confidence = last.confidence;
    // The joints: from one picture's to the next smoothly (the game draws more often than the camera looks).
    const wj = Math.min(JOINT[1], Math.max(JOINT[0], STIFF / every));
    for (let c = 0; c < N; c++) {
      if (shown) [L.ch[c], jointV[c]] = spring(L.ch[c], jointV[c], last.ch[c], 0, wj, dt);
      else (L.ch[c] = last.ch[c]), (jointV[c] = 0);
    }
    shown = true;
  } else {
    cam.target = null;
    cam.pose = null;
    cam.confidence = 0;
  }
  cam.grip = mine ? Math.min(1, cam.grip + dt * 1.8) : 0;
  // In over a third of a second, out over two thirds.
  const want = mine && !keys ? 1 : 0;
  L.k = want > L.k ? Math.min(want, L.k + dt * 3) : Math.max(want, L.k - dt * 1.5);
  if (L.k === 0) shown = false;
}

if (typeof window !== 'undefined') {
  // Leaving the page: the camera's light goes out at once.
  addEventListener('pagehide', () => toggleCam(false));
}
