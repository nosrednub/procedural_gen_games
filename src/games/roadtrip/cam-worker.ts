// Runs the hand tracker (MediaPipe HandLandmarker) off the main thread, so finding the hand never
// holds up the drawing. Deliberately a classic (not a module) worker: MediaPipe's WebAssembly loader
// needs importScripts(), which module workers don't have. The library itself is an ES module on the
// CDN, fetched here when the mode is first turned on. (No import or export in this file: the dev server
// hands it over as it is, and a classic worker can't read one. The braces keep its names its own.)
{
interface Tracker {
  close(): void;
  detectForVideo(image: ImageBitmap | ImageData, ts: number): { landmarks: unknown; worldLandmarks: unknown; handedness?: unknown; handednesses?: unknown };
}
let tracker: Tracker | null = null;
const post = (m: object) => (self as unknown as { postMessage(m: object): void }).postMessage(m);
/** import() left alone by the bundler and the dev server (which would add an import of its own, and this worker can't have any). */
const load = new Function('url', 'return import(url)') as (url: string) => Promise<any>;

async function init(d: { bundle: string; wasm: string; model: string }): Promise<string> {
  const { HandLandmarker, FilesetResolver } = await load(d.bundle);
  const files = await FilesetResolver.forVisionTasks(d.wasm);
  const make = (delegate: string) =>
    HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: d.model, delegate },
      runningMode: 'VIDEO',
      numHands: 1,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.4,
      minTrackingConfidence: 0.4,
    });
  /** How long one look takes (ms), after a first that compiles the shaders. */
  const time = (t: Tracker) => {
    t.detectForVideo(new ImageData(64, 64), 1);
    const t0 = performance.now();
    t.detectForVideo(new ImageData(64, 64), 2);
    return performance.now() - t0;
  };
  let gpu = Infinity;
  try {
    tracker = await make('GPU');
    gpu = time(tracker!);
  } catch {
    tracker = null;
  }
  if (tracker && gpu < 60) return 'GPU';
  // (No GPU, or one only in name, drawn in software: the plain processor is quicker.)
  const cpu: Tracker = await make('CPU');
  if (time(cpu) >= gpu) return cpu.close(), 'GPU';
  tracker?.close();
  tracker = cpu;
  return 'CPU';
}

self.onmessage = async ({ data }: MessageEvent) => {
  if (data.type === 'init') {
    try {
      post({ type: 'ready', delegate: await init(data) });
    } catch (e) {
      post({ type: 'failed', message: String((e as Error)?.message || e) });
    }
  } else if (data.type === 'frame') {
    // (One at a time: the page sends the next when this one is answered.)
    const t0 = performance.now();
    try {
      const r = tracker!.detectForVideo(data.bitmap, data.ts);
      post({ type: 'result', res: { landmarks: r.landmarks, worldLandmarks: r.worldLandmarks, handedness: r.handedness || r.handednesses }, meta: data.meta, ms: performance.now() - t0 });
    } catch (e) {
      post({ type: 'error', message: String((e as Error)?.message || e) });
    }
    data.bitmap.close();
  }
};
}
