// Road Trip under a finger (phones, tablets). Nothing here for a mouse: desktop keeps its keys.
//
// - One finger on the picture: the child's hand goes where it is (main.ts springs the hand
//   toward `touch.target`, through the same steering as the arrow keys, so the arm's reach and
//   the window's edges still hold it). With the window up and fogged, the finger draws on the
//   glass (glass.ts reads `touch.down`). Let go and the hand stays a moment, then (riding
//   along) goes back to following the lines on its own.
// - In Play the gestures come by themselves while the finger is down (score.ts `auto`): the
//   hand pinches the wire, grips the rail, points, turns over for the rain, as fits what it's on.
// - Two fingers tapped together: a wave.
// - A tap on the tablet in the seat pocket lifts it (pocket.ts).
//
// Taps on the interface (the corner button, the tablet, the cards) never reach this: only
// presses that land on the picture itself (the canvas) count.
import { REF_W, REF_H } from './paint';
import { side } from './side';

export interface TouchState {
  /** A finger is on the picture now. */
  down: boolean;
  /** Where the hand should go (reference px, 1344 x 756), while a finger is down. */
  target: [number, number] | null;
  /** Seconds since the finger lifted (gestures linger a moment after a tap). */
  since: number;
  /** A two-finger tap happened (cleared by whoever acts on it). */
  wave: boolean;
  /** Turned off while the view is outside the car, on the title card or with the tablet up. */
  enabled: () => boolean;
  /** Something in the car that a tap at this place on the screen would press (pocket.ts), if there is: what the tap does. */
  press: (x: number, y: number) => (() => void) | null;
}

export const touch: TouchState = { down: false, target: null, since: 99, wave: false, enabled: () => true, press: () => null };

/** `press`: what its tap would do, until it moves. */
const fingers = new Map<number, { x: number; y: number; t: number; moved: boolean; press: (() => void) | null }>();
let primary = -1;
let twoAt = 0;

function toRef(cx: number, cy: number): [number, number] | null {
  const c = document.getElementById('view');
  const r = c?.getBoundingClientRect();
  if (!r || r.width < 10) return null;
  return [side.x(((cx - r.left) / r.width) * REF_W), ((cy - r.top) / r.height) * REF_H];
}

function lift(): void {
  if (touch.down) touch.since = 0;
  touch.down = false;
  touch.target = null;
  primary = -1;
}

if (typeof window !== 'undefined') {
  addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    if ((e.target as Element | null)?.tagName !== 'CANVAS' || !touch.enabled()) return;
    const press = fingers.size ? null : touch.press(e.clientX, e.clientY);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now(), moved: false, press });
    if (fingers.size === 2) {
      // A second finger: a wave if both lift soon without moving; the hand stops following.
      twoAt = performance.now();
      for (const f of fingers.values()) f.press = null;
      lift();
      return;
    }
    if (fingers.size > 2) return;
    primary = e.pointerId;
    // (On something to press, the hand waits to see whether it is a tap or a drag.)
    if (press) return;
    touch.down = true;
    touch.target = toRef(e.clientX, e.clientY);
  });
  addEventListener(
    'pointermove',
    (e) => {
      const f = fingers.get(e.pointerId);
      if (!f) return;
      if (Math.hypot(e.clientX - f.x, e.clientY - f.y) > 12) {
        f.moved = true;
        if (f.press && e.pointerId === primary) touch.down = true;
        f.press = null;
      }
      if (e.pointerId === primary && touch.down) touch.target = toRef(e.clientX, e.clientY);
    },
    { passive: true },
  );
  const up = (e: PointerEvent) => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    fingers.delete(e.pointerId);
    if (twoAt && fingers.size === 0) {
      if (e.type === 'pointerup' && !f.moved && performance.now() - twoAt < 450) touch.wave = true;
      twoAt = 0;
    }
    if (e.pointerId === primary) lift();
    if (f.press && e.type === 'pointerup' && performance.now() - f.t < 700 && touch.enabled()) f.press();
  };
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
  addEventListener('blur', () => (fingers.clear(), lift()));
}

/** Each step: lets the "just lifted" clock run, and drops the finger when touch isn't wanted. */
export function touchStep(dt: number): void {
  touch.since += dt;
  if (!touch.enabled() && (touch.down || fingers.size)) {
    fingers.clear();
    twoAt = 0;
    lift();
  }
}
