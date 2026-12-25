// The view from outside the car: O steps out of the back seat to a camera following
// the family car (car-body.ts). Stepping out, the child's arm draws back in and the rear
// window winds up; going back in, the window winds down and the arm goes out again.
//
// Controls (a small label in the corner lists them; it fades and comes back when the
// mouse moves): drag or the arrow keys orbit, the wheel or a pinch zooms, 1-4 glide to
// set angles (side, rear quarter, front quarter, high above), O or Escape (or a
// double tap) goes back in. On touch screens a small button steps in and out.
//
// The camera is a child of car.group (it turns with the road), so the car stays put in
// the picture while the world streams past. In between, the view eases along a path
// from the child's eye out to the orbit, so stepping out reads as one move.
import * as THREE from 'three';
import { buildCarBody, type CarBody } from './car-body';
import { cars } from './cars';
import { lane } from './lane';
import { HAND_LAYER } from './hand3d';
import { env } from './env';
import { side } from './side';
import { BORE } from './route';

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (k: number) => k * k * (3 - 2 * k);
/** Where the orbit looks (car coordinates: the middle of the car, a little forward). */
const AIM = new THREE.Vector3(0.6, 1.0, 0.1);
export type Orbit = { yaw: number; pitch: number; dist: number };
/** Where the view steps out to: behind and to the right (the child's side), near enough to see the window wind up. */
const CHASE: Orbit = { yaw: 2.3, pitch: 0.2, dist: 8.2 };
/** 1-4: the child's side, the rear quarter, the front quarter, high above. */
const PRESETS: Orbit[] = [
  { yaw: Math.PI / 2, pitch: 0.1, dist: 7.6 },
  { yaw: 2.45, pitch: 0.2, dist: 8.4 },
  { yaw: 0.62, pitch: 0.16, dist: 8.6 },
  { yaw: 2.75, pitch: 1.12, dist: 15 },
];
const PITCH = [-0.05, 1.3] as const;
const DIST = [4.5, 26] as const;
/** How far (m) the arm is drawn in, toward the middle of the car, before the glass comes up. */
const TUCK = 0.9;

/** What the view needs of a vehicle on the road (traffic.ts). */
interface Passing {
  s: number;
  d: number;
  v: number;
  dir: 1 | -1;
  len: number;
  built: { geometry: THREE.BufferGeometry };
  tow: { geometry: THREE.BufferGeometry } | null;
}
/** How tall a vehicle is (m), and what it pulls, by its own shape (measured once: shapes are shared and kept). */
const top = (g: THREE.BufferGeometry) => {
  if (!g.boundingBox) g.computeBoundingBox();
  return g.boundingBox!.max.y;
};
const tallOf = (v: Passing) => Math.max(top(v.built.geometry), v.tow ? top(v.tow.geometry) : 0);
/** Half the width of a lorry (m), and how much (s) sooner than it is there the view begins to rise. */
const HALF = 1.25;
const AHEAD = 1.7;

export interface OutsideHost {
  /** car.group: the camera and the body hang off it. */
  group: THREE.Object3D;
  /** The back seat's camera (the view eases from and to it). */
  inside: THREE.PerspectiveCamera;
  paint: number;
}

const touchy = () => typeof matchMedia !== 'undefined' && (matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);

const CSS = `
#rt-out-hint { position: fixed; right: 18px; bottom: 18px; z-index: 21; pointer-events: none; font: 500 12px/1.5 ui-sans-serif, system-ui, -apple-system, sans-serif;
  color: rgba(255,255,255,.9); background: rgba(22,18,26,.38); backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px); padding: 8px 12px; border-radius: 10px;
  opacity: 0; transition: opacity .6s; text-shadow: 0 1px 2px rgba(0,0,0,.35); }
#rt-out-hint.on { opacity: .92; }
#rt-out-hint div { white-space: nowrap; }
#rt-out-hint b { display: inline-block; min-width: 0; font-weight: 600; color: #fff; margin-right: 6px; }
#rt-out-btn { position: fixed; right: max(18px, env(safe-area-inset-right)); bottom: max(18px, env(safe-area-inset-bottom)); z-index: 21; width: 52px; height: 52px; border-radius: 50%; border: 0; padding: 0;
  background: rgba(22,18,26,.42); backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px); color: #fff; font: 600 10px/1.1 ui-sans-serif, system-ui, sans-serif;
  display: none; align-items: center; justify-content: center; flex-direction: column; gap: 2px; cursor: pointer; touch-action: manipulation; box-shadow: 0 2px 8px rgba(0,0,0,.2); }
#rt-out-btn.show { display: flex; }
body.rt-left #rt-out-hint { right: auto; left: 18px; }
body.rt-left #rt-out-btn { right: auto; left: max(18px, env(safe-area-inset-left)); }
#rt-out-btn svg { width: 22px; height: 22px; }
body.rt-touch #rt-out-hint { bottom: 82px; }
`;
const CAR_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 15h18v-3l-2-1-2-4H8L6 11l-3 1z"/><circle cx="7.5" cy="15.5" r="1.8"/><circle cx="16.5" cy="15.5" r="1.8"/></svg>';
const SEAT_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3h5v9H8zM6 12h10l2 6H8zM9 18v3M16 18v3"/></svg>';

export class OutsideView {
  readonly camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 6000);
  readonly body: CarBody;
  /** 0 in the back seat .. 1 outside (eased). */
  k = 0;
  /** Wanted: outside or in. */
  want = false;
  /** 0..1 the arm drawn back in (it goes in before the glass comes up, out after it's down). */
  pull = 0;
  /** 0..1 the child's window wound up for the outside view. */
  win = 0;
  /** How far up it goes (1: shut). Something held stands in it, over the edge of the glass (held.ts). */
  stop = 1;
  private yaw = CHASE.yaw;
  private pitch = CHASE.pitch;
  private dist = CHASE.dist;
  /** A set angle being glided to (1-4), or null. */
  private goal: Orbit | null = null;
  private keys = new Set<string>();
  private pts = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  private tap = { t: 0, x: 0, y: 0, moved: false };
  private orbitP = new THREE.Vector3();
  private orbitQ = new THREE.Quaternion();
  private m = new THREE.Matrix4();
  private qIn = new THREE.Quaternion();
  private pIn = new THREE.Vector3();
  private hint: HTMLDivElement;
  private btn: HTMLButtonElement;
  private hintT = 0;
  private lastV = 0;
  private brake = 0;
  private touch = touchy();
  private cardT = 0;
  /** How far (m) the view is lifted over a lorry about to drive through it (eased). */
  private lift = 0;
  private liftV = 0;

  /** Where a special trip has the view settle (trips.ts): it still steps out on the child's side, then goes round to there. */
  settle: Orbit | null = null;

  constructor(private host: OutsideHost) {
    host.group.add(this.camera);
    this.body = buildCarBody({ paint: host.paint, driver: lane.driver, shape: cars.now?.shape });
    host.group.add(this.body.group);
    // From the back seat the body only casts the car's shadow on the road.
    this.body.setMode('shadow');
    // The corner label and the touch button (their own small elements, over the picture).
    const st = document.createElement('style');
    st.textContent = CSS;
    document.head.appendChild(st);
    this.hint = document.createElement('div');
    this.hint.id = 'rt-out-hint';
    const touch = this.touch;
    this.hint.innerHTML = (
      touch
        ? [['drag', 'look round'], ['pinch', 'zoom'], ['double-tap', 'back in']]
        : [['drag / arrows', 'look round'], ['wheel', 'zoom'], ['1 2 3 4', 'side · rear · front · above'], ['O / Esc', 'back in']]
    )
      .map(([k, v]) => `<div><b>${k}</b>${v}</div>`)
      .join('');
    document.body.appendChild(this.hint);
    this.btn = document.createElement('button');
    this.btn.id = 'rt-out-btn';
    this.btn.setAttribute('aria-label', 'Step outside the car');
    this.btn.innerHTML = CAR_ICON + '<span>outside</span>';
    document.body.appendChild(this.btn);
    if (touch) document.body.classList.add('rt-touch');
    // (As if O were pressed: the game decides whether the view may open now.)
    this.btn.addEventListener('click', () => dispatchEvent(new KeyboardEvent('keydown', { key: 'o' })));
    this.btn.addEventListener('pointerdown', (e) => e.stopPropagation());

    const onView = (e: PointerEvent) => (e.target as Element | null)?.tagName === 'CANVAS';
    addEventListener('pointerdown', (e) => {
      if (!this.want || !onView(e)) return;
      this.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.goal = null;
      if (this.pts.size === 2) this.pinch = this.spread();
      if (e.pointerType !== 'mouse' && this.pts.size === 1) {
        const now = performance.now();
        if (now - this.tap.t < 320 && Math.hypot(e.clientX - this.tap.x, e.clientY - this.tap.y) < 40 && !this.tap.moved) {
          this.toggle(false);
          this.tap.t = 0;
          return;
        }
        this.tap = { t: now, x: e.clientX, y: e.clientY, moved: false };
      }
    });
    addEventListener('pointermove', (e) => {
      if (this.want && e.pointerType === 'mouse') this.showHint(3.5);
      const p = this.pts.get(e.pointerId);
      if (!p) return;
      if (this.pts.size >= 2) {
        p.x = e.clientX;
        p.y = e.clientY;
        const d = this.spread();
        if (this.pinch > 0 && d > 0) this.dist = clamp(this.dist * (this.pinch / d), DIST[0], DIST[1]);
        this.pinch = d;
        this.tap.moved = true;
        return;
      }
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      if (Math.abs(dx) + Math.abs(dy) > 6) this.tap.moved = true;
      this.yaw += side.dir(dx) * 0.006;
      this.pitch = clamp(this.pitch + dy * 0.004, PITCH[0], PITCH[1]);
      p.x = e.clientX;
      p.y = e.clientY;
    });
    const up = (e: PointerEvent) => {
      this.pts.delete(e.pointerId);
      this.pinch = this.pts.size >= 2 ? this.spread() : 0;
    };
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    addEventListener(
      'wheel',
      (e) => {
        if (!this.want) return;
        this.goal = null;
        this.dist = clamp(this.dist * Math.exp(e.deltaY * 0.0012), DIST[0], DIST[1]);
      },
      { passive: true },
    );
  }

  /**
   * How much higher (m) the view must be for what is on the road there, or soon will be (traffic.ts's
   * own list): over it, if it goes under the view; and high enough to see our car over its top, if it
   * goes between the two close by. (Only just above a lorry's roof, there was nothing but roof to see
   * until it was past.) One that passes well off from the view is left to pass before our car. `back`: how
   * many times further off the view stands on a narrow screen, where the same lorry fills it from as much further.
   */
  private toClear(p: THREE.Vector3, s: number, speed: number, curve: number, tunnel: boolean, back: number): number {
    const road = (globalThis as unknown as { __rtTraffic?: { road?: Passing[] } }).__rtTraffic?.road;
    let y = p.y;
    if (road)
      for (const v of road) {
        const close = Math.abs(v.v * v.dir - speed) * AHEAD * Math.sqrt(back) + v.len / 2 + 2;
        const at = v.s - s;
        if (at - close > Math.max(p.x, AIM.x) || at + close < Math.min(p.x, AIM.x)) continue;
        // Across the road from its middle to the view, away from our car (the lane bends with the road).
        const off = v.d - lane.d + (curve * p.x * p.x) / 2;
        const z = off < 0 ? -p.z : p.z;
        const c = Math.abs(off);
        const tall = tallOf(v);
        if (Math.abs(z - c) < HALF + 0.65 && at - close < p.x && at + close > p.x) y = Math.max(y, tall + 0.6);
        const inner = c - HALF;
        if (inner < 1 || z <= inner) continue;
        const near = 1 - smooth(clamp(((z - c - HALF) / back - 4) / 4, 0, 1));
        y = Math.max(y, p.y + near * (AIM.y + ((tall - AIM.y) * z) / inner - p.y));
      }
    // (Under a tunnel's crown there is only just room over a lorry.)
    return Math.max(0, (tunnel ? Math.min(y, BORE.crown - 0.9) : y) - p.y);
  }

  /** The child changed seats: the wheel is on the other side of the child (lane.ts). */
  reseat(): void {
    this.body.setDriver(lane.driver);
  }

  /**
   * One picture of the car from its side, the arm out of the window, for "You and the car" (ui-looks.ts): `draw`
   * draws the frame with the view stood there, and all is as it was afterwards. (The view itself may be out here,
   * with the tablet up and the ride waiting: the camera is put back too.)
   */
  still(draw: () => void): void {
    const { k, pull } = this;
    const c = this.camera;
    const was = { p: c.position.clone(), q: c.quaternion.clone(), fov: c.fov, near: c.near, mask: c.layers.mask };
    this.k = 1;
    this.pull = 0;
    const back = clamp(1.5 / this.camera.aspect, 1, 3);
    this.camera.position.set(AIM.x + 2.2 * back, AIM.y + 0.75 * back, AIM.z + 6.4 * back);
    this.camera.lookAt(this.host.group.localToWorld(this.pIn.copy(AIM)));
    this.camera.fov = 44;
    this.camera.near = 0.1;
    this.camera.updateProjectionMatrix();
    this.camera.layers.enable(HAND_LAYER);
    this.body.setMode('outside');
    this.body.setWindow(env.window);
    draw();
    this.k = k;
    this.pull = pull;
    c.position.copy(was.p);
    c.quaternion.copy(was.q);
    c.fov = was.fov;
    c.near = was.near;
    c.layers.mask = was.mask;
    c.updateProjectionMatrix();
    this.body.setMode(smooth(k) > 0.02 ? 'outside' : 'shadow');
    this.body.setWindow(Math.max(smooth(this.win) * this.stop, env.window));
  }
  /** One picture from the child's seat, wherever the view is just now. */
  seat(draw: () => void): void {
    const { k } = this;
    if (!this.active) return draw();
    this.k = 0;
    this.body.setMode('shadow');
    draw();
    this.k = k;
    this.body.setMode(smooth(k) > 0.02 ? 'outside' : 'shadow');
  }

  /** The distance between the first two fingers down. */
  private spread(): number {
    const [a, b] = [...this.pts.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  private showHint(sec: number): void {
    this.hintT = Math.max(this.hintT, sec);
  }

  /** True while any part of the outside view shows (the frame is drawn from `camera`). */
  get active(): boolean {
    return this.k > 0.001;
  }

  /** How far the arm reaches out as seen from outside (hand3d's outsideK): none once it's drawn in. */
  get reachK(): number {
    return this.k * (1 - this.pull);
  }

  toggle(on = !this.want): void {
    this.want = on;
    if (on) {
      Object.assign(this, { yaw: CHASE.yaw, pitch: CHASE.pitch, dist: CHASE.dist });
      this.goal = this.settle;
      this.showHint(5);
    } else this.hintT = 0;
    this.keys.clear();
    this.pts.clear();
  }

  /** Arrow keys orbit while outside, 1-4 glide to set angles; returns true if it took the key. */
  key(k: string, down: boolean): boolean {
    if (!this.want) return false;
    const n = ['1', '2', '3', '4'].indexOf(k);
    if (n >= 0) {
      if (down) {
        this.goal = PRESETS[n];
        this.showHint(2);
      }
      return true;
    }
    if (!['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 's', 'a', 'd'].includes(k)) return false;
    if (down) {
      this.keys.add(k);
      this.goal = null;
    } else this.keys.delete(k);
    return true;
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Seen from outside, the arm (hand3d's root, already placed by its viewFrom) is drawn back in
   * toward the middle of the car while the window comes up; once in, it's not drawn at all.
   */
  tuck(arm: THREE.Object3D): void {
    if (!this.active) return;
    const p = smooth(this.pull);
    arm.position.z -= p * TUCK;
    arm.position.y -= p * 0.06;
  }

  update(dt: number, speed: number, brake: number, curve = 0, s = 0, tunnel = false): void {
    // ---- The sequence: the arm draws in as the view steps out, then the glass winds up (seen from out here);
    // going back: the glass winds down, the arm goes out, then the view steps back in ----
    const want = this.want;
    // (The arm goes in at once, while the view is still leaving the seat: never a lone arm out in the air.)
    if (want) this.pull = Math.min(1, this.pull + dt * 2.4);
    else if (this.win < 0.3) this.pull = Math.max(0, this.pull - dt * 2.6);
    const winTo = want && this.k > 0.8 && this.pull > 0.6 ? 1 : 0;
    this.win = clamp(this.win + clamp(winTo - this.win, -dt / 0.9, dt / 1.0), 0, 1);
    const target = want || this.win > 0.1 || this.pull > 0.5 ? 1 : 0;
    this.k += clamp(target - this.k, -dt * 1.4, dt * 0.9);
    const e = smooth(this.k);
    this.body.setMode(e > 0.02 ? 'outside' : 'shadow');
    // In rain or snow the window's up anyway (the back seat's glass: env.window).
    this.body.setWindow(Math.max(smooth(this.win) * this.stop, env.window));
    // The arm is drawn only while it's out (the camera sees its layer).
    if (this.pull < 0.98) this.camera.layers.enable(HAND_LAYER);
    else this.camera.layers.disable(HAND_LAYER);
    // Brake lamps: the driver's brake, or the car slowing noticeably.
    const decel = dt > 0 ? (this.lastV - speed) / dt : 0;
    this.lastV = speed;
    this.brake += (Math.max(brake, clamp((decel - 0.6) / 1.5, 0, 1)) - this.brake) * Math.min(1, dt * 6);
    this.body.update(dt, speed, this.brake, { curve, cabin: this.host.inside.parent ?? undefined, eye: this.camera.position });

    // ---- The orbit: keys, a glide to a set angle ----
    const has = (a: string, b: string) => this.keys.has(a) || this.keys.has(b);
    this.yaw += side.dir((has('arrowleft', 'a') ? 1 : 0) - (has('arrowright', 'd') ? 1 : 0)) * dt * 1.1;
    this.pitch = clamp(this.pitch + ((has('arrowup', 'w') ? 1 : 0) - (has('arrowdown', 's') ? 1 : 0)) * dt * 0.7, PITCH[0], PITCH[1]);
    if (this.goal) {
      const f = 1 - Math.exp(-dt * 2.6);
      let dy = (this.goal.yaw - this.yaw) % (Math.PI * 2);
      if (dy > Math.PI) dy -= Math.PI * 2;
      if (dy < -Math.PI) dy += Math.PI * 2;
      this.yaw += dy * f;
      this.pitch += (this.goal.pitch - this.pitch) * f;
      this.dist += (this.goal.dist - this.dist) * f;
      if (Math.abs(dy) < 1e-3 && Math.abs(this.goal.pitch - this.pitch) < 1e-3 && Math.abs(this.goal.dist - this.dist) < 1e-2) this.goal = null;
    }

    // ---- The corner label and the button ----
    this.hintT = want ? Math.max(0, this.hintT - dt) : 0;
    this.hint.classList.toggle('on', want && this.hintT > 0 && this.k > 0.6);
    if (this.touch && (this.cardT -= dt) <= 0) {
      // (Hidden under the title card; looked at a few times a second, not every frame.)
      this.cardT = 0.25;
      const card = document.getElementById('card');
      const ready = (!card || card.style.display === 'none' || getComputedStyle(card).opacity === '0') && !document.querySelector('.rtui-tab.open');
      // (Stepping out is in the corner's quick menu (ui.ts); the round button is only the way back in.)
      this.btn.classList.toggle('show', ready && want);
      const label = want ? 'inside' : 'outside';
      if (this.btn.dataset.k !== label) {
        this.btn.dataset.k = label;
        this.btn.innerHTML = (want ? SEAT_ICON : CAR_ICON) + `<span>${label}</span>`;
        this.btn.setAttribute('aria-label', want ? 'Back inside the car' : 'Step outside the car');
      }
    }

    // ---- The camera: from the child's eye out to the orbit ----
    const cp = Math.cos(this.pitch);
    // (On a narrow, upright screen stand further back, so the whole car still fits across it.)
    const back = clamp(0.95 / this.camera.aspect, 1, 2.4);
    const dist = this.dist * back;
    this.orbitP.set(AIM.x + Math.cos(this.yaw) * cp * dist, AIM.y + Math.sin(this.pitch) * dist, AIM.z + Math.sin(this.yaw) * cp * dist);
    this.orbitP.y = Math.max(0.35, this.orbitP.y);
    // A lorry in the lane the view stands over goes under it, never through it, and doesn't hide our car.
    const over = this.k > 0.5 ? this.toClear(this.orbitP, s, speed, curve, tunnel, back) : 0;
    // (Up in good time and down at leisure, always from rest to rest: nothing starts with a jerk. Further to go, more time for it.)
    const w = (over > this.lift ? 3.2 : 1.5) / Math.sqrt(back);
    this.liftV += ((over - this.lift) * w * w - 2 * w * this.liftV) * Math.min(dt, 0.05);
    this.lift = Math.max(0, this.lift + this.liftV * Math.min(dt, 0.05));
    this.orbitP.y += this.lift;
    this.m.lookAt(this.orbitP, AIM, new THREE.Vector3(0, 1, 0));
    this.orbitQ.setFromRotationMatrix(this.m);
    // The back seat's eye, in the same coordinates (its camera rides in car.body, which barely moves).
    const ins = this.host.inside;
    ins.updateMatrixWorld();
    this.m.copy(this.host.group.matrixWorld).invert().multiply(ins.matrixWorld);
    this.m.decompose(this.pIn, this.qIn, new THREE.Vector3());
    // Out of the side of the car first, then round to the orbit: lift the path a little in the middle.
    this.camera.position.lerpVectors(this.pIn, this.orbitP, e);
    this.camera.position.y += Math.sin(Math.PI * e) * 1.2;
    this.camera.quaternion.slerpQuaternions(this.qIn, this.orbitQ, e);
    this.camera.fov = 60 + (50 - 60) * e;
    this.camera.near = 0.03 + (0.1 - 0.03) * e;
    this.camera.updateProjectionMatrix();
  }
}
