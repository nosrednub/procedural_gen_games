// What each frame costs, by part (a testing aid, always on: a few clock reads a frame).
// main.ts and compose.ts mark where each part of the frame ends (`lap`); the totals are kept over the
// last frames and read through __rt.perf (tests/perf.spec.ts, scripts/perf.mjs). Nothing here
// allocates per frame.

/** The parts of a frame, in the order they run. */
export const PARTS = [
  'drive', 'land', 'tiles', 'strips', 'scenery', 'animals', 'crossings', 'skylife', 'traffic', 'wildlife', 'soundscape',
  'sky', 'matrices', 'lines', 'play', 'interior', 'rig', 'world', 'warp', 'arm', 'glass', 'finish',
] as const;
export type Part = (typeof PARTS)[number];

const N = PARTS.length;
const index = new Map<string, number>(PARTS.map((p, i) => [p, i]));
/** This frame's ms per part. */
const cur = new Float64Array(N);
/** Sums and maxima over the window. */
const sum = new Float64Array(N);
const max = new Float64Array(N);
let frames = 0;
/** The rig's ms in each of the last RIG_N frames (its spikes: p99 and max). */
const RIG_N = 1200;
const rigMs = new Float32Array(RIG_N);
const rigIx = index.get('rig')!;
let rigN = 0;
/** The slowest single tile built this window, and how many were built. */
let tileMax = 0;
let tilesBuilt = 0;
/** The longest single step of building (a few rows of ground, or one decorator): the hitch it can cause. */
let stepMax = 0;
/** Draw calls and triangles per pass, this frame (the renderer's counters read between passes). */
const passes = { world: [0, 0], arm: [0, 0], glass: [0, 0], finish: [0, 0] } as Record<string, [number, number]>;
const passSum = { world: [0, 0], arm: [0, 0], glass: [0, 0], finish: [0, 0] } as Record<string, [number, number]>;

export const now = (): number => performance.now();

/** Add the time since `since` to `part`; returns now, for the next part. */
export function lap(part: Part, since: number): number {
  const t = performance.now();
  cur[index.get(part)!] += t - since;
  return t;
}

/** One tile built in `ms`. */
export function tile(ms: number): void {
  tilesBuilt++;
  if (ms > tileMax) tileMax = ms;
}

/** One step of building a tile took `ms`. */
export function tileStep(ms: number): void {
  if (ms > stepMax) stepMax = ms;
}

/** A pass drew `calls` draw calls and `tris` triangles this frame. */
export function passDrew(name: keyof typeof passes, calls: number, tris: number): void {
  passes[name][0] += calls;
  passes[name][1] += tris;
}

/** The frame is over: fold it into the window. */
export function endFrame(): void {
  rigMs[frames % RIG_N] = cur[rigIx];
  rigN = Math.min(RIG_N, rigN + 1);
  for (let i = 0; i < N; i++) {
    sum[i] += cur[i];
    if (cur[i] > max[i]) max[i] = cur[i];
    cur[i] = 0;
  }
  for (const k in passes) {
    passSum[k][0] += passes[k][0];
    passSum[k][1] += passes[k][1];
    passes[k][0] = passes[k][1] = 0;
  }
  frames++;
  gpuFrame();
}

/** The averages (and maxima) since the last reset, ms per frame; and the passes' draw calls and triangles per frame. */
export function report() {
  const f = Math.max(1, frames);
  const avg: Record<string, number> = {};
  const top: Record<string, number> = {};
  for (let i = 0; i < N; i++) {
    avg[PARTS[i]] = +(sum[i] / f).toFixed(3);
    top[PARTS[i]] = +max[i].toFixed(2);
  }
  const draws: Record<string, { calls: number; tris: number }> = {};
  for (const k in passSum) draws[k] = { calls: Math.round(passSum[k][0] / f), tris: Math.round(passSum[k][1] / f) };
  const rs = Array.from(rigMs.subarray(0, rigN)).sort((a, b) => a - b);
  const rig = { avg: avg.rig, p99: +(rs[Math.min(rs.length - 1, Math.floor(rs.length * 0.99))] ?? 0).toFixed(2), max: +(rs[rs.length - 1] ?? 0).toFixed(2) };
  return { frames, avg, max: top, rig, tiles: { built: tilesBuilt, slowest: +tileMax.toFixed(2), step: +stepMax.toFixed(2) }, draws, gpu: gpuReport() };
}

export function reset(): void {
  sum.fill(0);
  max.fill(0);
  cur.fill(0);
  frames = 0;
  rigN = 0;
  tileMax = 0;
  tilesBuilt = 0;
  stepMax = 0;
  for (const k in passSum) passSum[k][0] = passSum[k][1] = 0;
  gpuReset();
}

// ---- GPU time per pass (EXT_disjoint_timer_query_webgl2; off unless asked: __rt.perf.gpu(true)) ----
// One query per pass per frame, read back a few frames later when the GPU has finished them.
type GL = WebGL2RenderingContext;
let gl: GL | null = null;
let ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null = null;
let gpuOn = false;
const pool: WebGLQuery[] = [];
const inFlight: { q: WebGLQuery; pass: string }[] = [];
let open: { q: WebGLQuery; pass: string } | null = null;
const gpuSum: Record<string, number> = {};
let gpuFrames = 0;

/** The renderer's context (main.ts, once). */
export function useGL(context: WebGLRenderingContext | WebGL2RenderingContext): void {
  gl = context as GL;
}

/** Start or stop timing the passes on the GPU; true if it can. */
export function gpu(on: boolean): boolean {
  if (on && gl && !ext) ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  gpuOn = on && !!ext;
  return gpuOn;
}

export function gpuBegin(pass: string): void {
  if (!gpuOn || !gl || open) return;
  const q = pool.pop() ?? gl.createQuery();
  if (!q) return;
  gl.beginQuery(ext!.TIME_ELAPSED_EXT, q);
  open = { q, pass };
}

export function gpuEnd(): void {
  if (!open || !gl) return;
  gl.endQuery(ext!.TIME_ELAPSED_EXT);
  inFlight.push(open);
  open = null;
}

/** Collect the passes the GPU has finished (each frame). */
function gpuCollect(): void {
  if (!gl || !ext) return;
  const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
  while (inFlight.length) {
    const f = inFlight[0];
    if (!gl.getQueryParameter(f.q, gl.QUERY_RESULT_AVAILABLE)) break;
    const ns = gl.getQueryParameter(f.q, gl.QUERY_RESULT) as number;
    if (!disjoint) gpuSum[f.pass] = (gpuSum[f.pass] ?? 0) + ns / 1e6;
    if (f.pass === 'finish') gpuFrames++;
    inFlight.shift();
    pool.push(f.q);
  }
}

/** GPU ms per frame by pass since the last reset (empty unless gpu(true)). */
export function gpuReport(): Record<string, number> {
  const f = Math.max(1, gpuFrames);
  const out: Record<string, number> = {};
  for (const k in gpuSum) out[k] = +(gpuSum[k] / f).toFixed(3);
  return out;
}

export function gpuFrame(): void {
  if (gpuOn) gpuCollect();
}

export function gpuReset(): void {
  for (const k in gpuSum) delete gpuSum[k];
  gpuFrames = 0;
}
