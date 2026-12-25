// The tablet in the pocket of the seat in front, pressed: it lifts into view, as P and the corner button do. A mouse
// moved over the picture shows its pointer for a moment (while riding it is hidden), and over the tablet the pointer
// is a hand and the tablet's screen glows. Under a finger it is a tap that counts: a drag that begins there is the
// child's hand's, as everywhere (touch-input.ts).
//
// The tablet is painted on the seat, and the picture moves with the child's head: where it is on the screen now is
// worked out as the painting itself is moved (view-warp.ts), and only when something is pressed or the mouse moves.
import * as THREE from 'three';
import { REF_W, REF_H } from './paint';
import { TABLET_SCREEN } from './cabin-seat';
import { paintedAt, restRay } from './view-warp';
import { side } from './side';
import { touch } from './touch-input';

/** Room round it that counts too (px): a mouse is exact; a finger has at least this much to hit. */
const MOUSE_PAD = 4;
const FINGER = 46;
/** A mouse at rest is out of the picture again after this long (s). */
const REST = 3;

export interface Pocket {
  /** 0..1: how brightly the mouse over it lights the screen; call each frame. */
  glow(dt: number): number;
  /** Whether enough of it is in the picture to send a player to it (on an upright screen it may be half off the side, or all). */
  inView(): boolean;
  /** Its four corners on the screen, for testing. */
  corners(): [number, number][];
}

export function pocket(canvas: HTMLCanvasElement, rest: THREE.PerspectiveCamera, view: THREE.PerspectiveCamera, body: THREE.Object3D, open: () => void): Pocket {
  const cam = new THREE.PerspectiveCamera();
  const inv = new THREE.Matrix4();
  const u = new THREE.Vector3();
  const X = new THREE.Vector3();
  function corners(): [number, number][] {
    const r = canvas.getBoundingClientRect();
    rest.updateMatrix();
    inv.copy(rest.projectionMatrix).invert();
    // (The whole picture's lens: the one drawn with may be cut to what is on the screen.)
    cam.fov = view.fov;
    cam.aspect = view.aspect;
    cam.near = view.near;
    cam.far = view.far;
    cam.updateProjectionMatrix();
    return TABLET_SCREEN.map(([x, y]) => {
      paintedAt(rest.position, restRay(rest, inv, x, y, u), X).applyMatrix4(body.matrixWorld).applyMatrix4(view.matrixWorldInverse).applyMatrix4(cam.projectionMatrix);
      return [r.left + (side.x(((X.x + 1) / 2) * REF_W) / REF_W) * r.width, r.top + ((1 - X.y) / 2) * r.height];
    });
  }
  /** What of it is on the screen: left, top, right, bottom. */
  function box(): [number, number, number, number] {
    const c = corners();
    const xs = c.map((p) => p[0]);
    const ys = c.map((p) => p[1]);
    return [Math.max(0, Math.min(...xs)), Math.max(0, Math.min(...ys)), Math.min(innerWidth, Math.max(...xs)), Math.min(innerHeight, Math.max(...ys))];
  }
  /** Enough of it shows to know it for a tablet. */
  const shows = ([x0, y0, x1, y1]: number[]) => x1 - x0 > 20 && y1 - y0 > 20;
  /** Whether (x, y) is on it, with some room round it. */
  function on(x: number, y: number, finger: boolean): boolean {
    const b = box();
    if (!shows(b)) return false;
    const [x0, y0, x1, y1] = b;
    const px = finger ? Math.max(MOUSE_PAD, (FINGER - (x1 - x0)) / 2) : MOUSE_PAD;
    const py = finger ? Math.max(MOUSE_PAD, (FINGER - (y1 - y0)) / 2) : MOUSE_PAD;
    return x > x0 - px && x < x1 + px && y > y0 - py && y < y1 + py;
  }

  // ---- A mouse ----
  let over = false;
  let still = 0;
  let down: { x: number; y: number } | null = null;
  const mouse = (e: PointerEvent) => e.pointerType === 'mouse';
  const free = (e: PointerEvent) => e.target === canvas && touch.enabled();
  const show = (hand: boolean, seen: boolean) => {
    over = hand;
    document.body.classList.toggle('pocket', hand);
    document.body.classList.toggle('mouse', seen);
  };
  addEventListener('pointermove', (e) => {
    if (!mouse(e)) return;
    still = 0;
    show(free(e) && on(e.clientX, e.clientY, false), true);
  });
  addEventListener('pointerdown', (e) => {
    down = mouse(e) && e.button === 0 && free(e) && on(e.clientX, e.clientY, false) ? { x: e.clientX, y: e.clientY } : null;
  });
  addEventListener('pointerup', (e) => {
    const d = down;
    down = null;
    if (!d || !mouse(e) || !free(e) || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) return;
    show(false, true);
    open();
  });
  document.documentElement.addEventListener('pointerleave', () => show(false, false));

  // ---- A finger ----
  touch.press = (x, y) => (on(x, y, true) ? open : null);

  let k = 0;
  return {
    glow(dt) {
      dt = Math.min(dt, 0.1); // (a frame long in coming is no mouse at rest)
      if (document.body.classList.contains('mouse') && (still += dt) > REST) show(false, false);
      const want = over && touch.enabled() ? 1 : 0;
      return (k += (want - k) * (1 - Math.exp(-dt * 9)));
    },
    inView() {
      const xs = corners().map((p) => p[0]);
      const b = box();
      return shows(b) && b[2] - b[0] > (Math.max(...xs) - Math.min(...xs)) / 2;
    },
    corners,
  };
}
