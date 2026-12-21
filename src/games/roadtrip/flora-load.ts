// The flora atlas (flora-paint.ts) is the biggest single piece of painting before the drive can
// start: every tree, bush and rock, four seasons each. It is pure arithmetic on pixel arrays, so it
// is painted in a worker while the main thread builds the rest of the world, and handed over
// (primeFlora) for scenery.ts to put into canvases. The pixels are the same either way: if the
// worker can't run, scenery.ts paints them itself, as before.
import { primeFlora, type FloraData } from './flora-paint';

/**
 * Start painting the flora atlas off the main thread. `started` resolves once the worker is
 * painting (it needs the main thread free for a moment to get going), `done` once the pixels are
 * handed over, or given up on.
 */
export function paintFloraAside(seed: number): { started: Promise<void>; done: Promise<void> } {
  let up = () => {};
  const started = new Promise<void>((r) => (up = r));
  const done = new Promise<void>((done) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./flora-worker.ts', import.meta.url), { type: 'module' });
    } catch {
      up();
      return done();
    }
    let over = false;
    const finish = () => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      worker.terminate();
      up();
      done();
    };
    // (A worker that never answers: the main thread paints after all.)
    const timer = setTimeout(finish, 15000);
    worker.onmessage = (e: MessageEvent<FloraData | 'painting'>) => {
      if (e.data === 'painting') return up();
      if (!over) primeFlora(seed, e.data);
      finish();
    };
    worker.onerror = (e) => {
      e.preventDefault();
      finish();
    };
    worker.postMessage(seed);
  });
  return { started, done };
}
