// Helpers for SceneHandle.touch: the viewer touching the world itself.
//
// `trace` turns a draw-mode stroke into a line pressed into the ground, using
// the same track texture footprints use, so it heals the way the scene's
// ground heals (a snow scene can heal faster while it snows). A scene wires it
// up in a couple of lines:
//
//   const draw = trace((x, z, amt, r) => chunks.at(x, z)?.ground.stamp(x, z, amt, r));
//   touch(t) { if (t.phase === 'tap') ...; else draw(t); }
import type { Touch } from './scene';

export type Stamp = (x: number, z: number, amt: number, r: number) => void;

export interface TraceOpts {
  /** Depth pressed in. Above 1 the line shows fully and lasts longer (see Ground.stamp). */
  depth?: number;
  /** Brush radius in texels (0 is a single texel). */
  radius?: number;
  /** World units between stamps along the stroke. */
  step?: number;
  /** Called every `every` world units of stroke, for a sound or a puff. */
  onStep?: (x: number, z: number) => void;
  every?: number;
}

/** Returns a function that presses draw-mode strokes into the ground. */
export function trace(stamp: Stamp, o: TraceOpts = {}): (t: Touch) => void {
  const depth = o.depth ?? 1.2;
  const r = o.radius ?? 1;
  const step = o.step ?? 0.15;
  const every = o.every ?? 1.6;
  let last: { x: number; z: number } | null = null;
  let walked = 0;
  return (t) => {
    if (t.phase === 'end' || t.phase === 'tap') {
      last = null;
      return;
    }
    if (t.phase === 'start' || !last) {
      stamp(t.x, t.z, depth, r);
      last = { x: t.x, z: t.z };
      o.onStep?.(t.x, t.z);
      walked = 0;
      return;
    }
    const dx = t.x - last.x;
    const dz = t.z - last.z;
    const len = Math.hypot(dx, dz);
    const n = Math.ceil(len / step);
    for (let i = 1; i <= n; i++) stamp(last.x + (dx * i) / n, last.z + (dz * i) / n, depth, r);
    walked += len;
    if (walked > every) {
      walked = 0;
      o.onStep?.(t.x, t.z);
    }
    last = { x: t.x, z: t.z };
  };
}
