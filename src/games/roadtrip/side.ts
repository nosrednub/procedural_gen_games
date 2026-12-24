// Which side of the car the child sits on, chosen on the title card: the right (as the game is
// made), or the left, holding the left arm out of the left window. `?side=left` in the address
// wins; otherwise the last choice is remembered on the device.
//
// On the left the world is the same, and so is the right arm: the finished picture is turned over, left
// to right, by one CSS rule on its canvas (roadtrip.html, body.rt-left). Turned over, a car that keeps
// to the right keeps to the left; so for this seat the game drives in the other lane, with its traffic,
// signs and wheel to match, and in the picture everyone still drives on the right (all decided in
// lane.ts). This file turns over what must not be turned, or what comes in from the player:
// - a place across the picture (`x`: a finger, a spot for a word) and a way across it (`dir`: an
//   arrow key, a drag), on their way between the screen and the game;
// - lettering out in the world (`lettering`), painted backwards so that it reads forwards.
// The sound is turned over once, on its way out (engine/audio.ts turnSides).
// Everything asks here (what is about the road or the driver asks lane.ts); nothing else needs to know which side it is. No imports, so anything may use it.

export type Side = 'right' | 'left';
const KEY = 'rt.side';
const is = (s: unknown): s is Side => s === 'right' || s === 'left';

function read(): Side {
  if (typeof location === 'undefined') return 'right';
  const asked = new URLSearchParams(location.search).get('side');
  if (is(asked)) return asked;
  try {
    const kept = localStorage.getItem(KEY);
    if (is(kept)) return kept;
  } catch {}
  return 'right';
}

let now = read();
const subs = new Set<() => void>();

export const side = {
  get now(): Side {
    return now;
  },
  get left(): boolean {
    return now === 'left';
  },
  /** A place across something `w` wide (the picture, 1344 reference px), from the screen to the game or back. */
  x: (x: number, w = 1344): number => (now === 'left' ? w - x : x),
  /** A way across (right is above 0), from the screen to the game or back. */
  dir: (d: number): number => (now === 'left' ? -d : d),
  /** The other side of the car, at once; remembered. */
  set(s: Side): void {
    try {
      localStorage.setItem(KEY, s);
    } catch {}
    if (s === now) return;
    now = s;
    // (An address that names a side would win over this choice the next time the page loads.)
    const q = new URLSearchParams(location.search);
    if (q.has('side')) {
      q.set('side', s);
      history.replaceState(history.state, '', `?${q}${location.hash}`);
    }
    apply();
    for (const f of subs) f();
  },
  on(f: () => void): void {
    subs.add(f);
  },
};

function apply(): void {
  document.body.classList.toggle('rt-left', now === 'left');
}
if (typeof document !== 'undefined') {
  if (document.body) apply();
  else addEventListener('DOMContentLoaded', apply);
}

/** A canvas texture (three.js), as much of it as is needed here. */
interface CanvasTex {
  image: HTMLCanvasElement;
  needsUpdate: boolean;
  addEventListener(type: 'dispose', f: () => void): void;
}
/**
 * Paints a texture with words on it, so that they read forwards from either seat; and again if the
 * child changes seats. All lettering in the world goes through here.
 */
export function lettering(tex: CanvasTex, paint: (g: CanvasRenderingContext2D) => void): void {
  const draw = () => {
    const { width } = tex.image;
    const g = tex.image.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, width, tex.image.height);
    if (now === 'left') g.setTransform(-1, 0, 0, 1, width, 0);
    paint(g);
    tex.needsUpdate = true;
  };
  draw();
  subs.add(draw);
  tex.addEventListener('dispose', () => subs.delete(draw));
}
