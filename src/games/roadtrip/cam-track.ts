// The camera and the hand tracker behind camera control (cam-input.ts), fetched only when it is first
// turned on. The camera's picture goes into a video element that is never put on the page, from there a
// frame at a time to the tracker (a worker, or this thread where that can't be), and is dropped; the 21
// points it answers become a reading of the hand (cam-hand.ts) and are dropped too. Nothing is kept or
// sent. The approach (one frame in flight, the newest wins; the camera's own time stamps; GPU, then
// CPU; the errors in plain words) is from the owner's Air Synth.
import { cam, camClock, camMenu, camRead, setCam } from './cam-input';
import { HandReader, type TrackResult } from './cam-hand';

const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const SOURCES = {
  bundle: `${MP}/vision_bundle.mjs`,
  wasm: `${MP}/wasm`,
  model: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
};

// ---- The camera ----
const WHY: Record<string, string> = {
  NotAllowedError: 'The camera is blocked for this page. Click the camera icon in the address bar and choose Allow. On a Mac, also look in System Settings → Privacy & Security → Camera.',
  NotFoundError: 'No camera was found.',
  NotReadableError: 'The camera is busy. Close other apps that use it (Teams, Zoom, Photo Booth) and try again.',
  SecurityError: "The browser blocked the camera because this page isn't secure. Open it over https.",
};
async function openCamera(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser can't use a camera here. Try a current Chrome, Edge, Safari or Firefox, over https.");
  try {
    // (A small picture: the tracker looks at a couple of hundred pixels. Frames a second matter more.)
    return await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 } } });
  } catch (e) {
    const { name, message } = e as DOMException;
    throw new Error(WHY[name] || `The camera didn't start (${name || 'unknown'}). ${message || ''}`.trim());
  }
}

// ---- The tracker: a worker when possible, this thread otherwise ----
interface Meta {
  t: number;
}
interface Detector {
  where: string;
  onresult: ((r: TrackResult, meta: Meta, ms: number) => void) | null;
  detect(video: HTMLVideoElement, ts: number, meta: Meta): void;
}
let detector: Promise<Detector> | null = null;
function loadDetector(): Promise<Detector> {
  // (The tests put a detector of their own here, so they need no network and no real hand.)
  const fake = (window as unknown as { __camDetector?: Detector }).__camDetector;
  if (fake) return Promise.resolve(fake);
  return (detector ??= inWorker()
    .catch((e: Error) => {
      console.warn('hand tracker: no worker, using the main thread:', e.message);
      return onMain();
    })
    .catch((e: Error) => {
      detector = null;
      throw new Error("The hand tracker didn't load. Check your connection, or whether a VPN or an ad blocker is stopping cdn.jsdelivr.net or storage.googleapis.com.", { cause: e });
    }));
}
function inWorker(): Promise<Detector> {
  return new Promise((ok, no) => {
    if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') return no(new Error('not supported'));
    const w = new Worker(new URL('./cam-worker.ts', import.meta.url));
    // One frame at a time. If the camera outruns the tracker, frames in between are skipped and the newest
    // goes next: queued, they would fall further and further behind.
    type Frame = { video: HTMLVideoElement; ts: number; meta: Meta };
    let flying = false;
    let latest: Frame | null = null;
    const landed = () => {
      flying = false;
      const f = latest;
      latest = null;
      if (f) send(f);
    };
    const send = (f: Frame) => {
      flying = true;
      createImageBitmap(f.video)
        .then((bitmap) => w.postMessage({ type: 'frame', bitmap, ts: f.ts, meta: f.meta }, [bitmap]))
        .catch(landed);
    };
    const d: Detector = {
      where: 'worker',
      onresult: null,
      detect(video, ts, meta) {
        if (flying) latest = { video, ts, meta };
        else send({ video, ts, meta });
      },
    };
    const give = (e: Error) => {
      clearTimeout(timer);
      w.terminate();
      no(e);
    };
    const timer = setTimeout(() => give(new Error('timed out')), 60000);
    w.onerror = (e) => give(new Error(e.message || 'worker error'));
    w.onmessage = ({ data }) => {
      if (data.type === 'ready') {
        clearTimeout(timer);
        d.where = `worker, ${data.delegate}`;
        ok(d);
      } else if (data.type === 'failed') give(new Error(data.message));
      else if (data.type === 'result') {
        landed();
        d.onresult?.(data.res, data.meta, data.ms);
      } else if (data.type === 'error') {
        landed();
        console.warn('hand tracker:', data.message);
      }
    };
    w.postMessage({ type: 'init', ...SOURCES });
  });
}
async function onMain(): Promise<Detector> {
  const { HandLandmarker, FilesetResolver } = await import(/* @vite-ignore */ SOURCES.bundle);
  const files = await FilesetResolver.forVisionTasks(SOURCES.wasm);
  const make = (delegate: string) =>
    HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: SOURCES.model, delegate },
      runningMode: 'VIDEO',
      numHands: 1,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.4,
      minTrackingConfidence: 0.4,
    });
  const lm = await make('GPU').catch(() => make('CPU'));
  const d: Detector = {
    where: 'main thread',
    onresult: null,
    detect(video, ts, meta) {
      const t0 = performance.now();
      const r = lm.detectForVideo(video, ts);
      d.onresult?.({ landmarks: r.landmarks, worldLandmarks: r.worldLandmarks, handedness: r.handedness || r.handednesses }, meta, performance.now() - t0);
    },
  };
  return d;
}

// ---- Running ----
let stream: MediaStream | null = null;
let video: HTMLVideoElement | null = null;
let live: Detector | null = null;
const reader = new HandReader();
/** Pictures a second, ms to find the hand in one, ms from the camera's picture to its reading, ms a reading takes this thread. */
export const stats = { where: '', fps: 0, detect: 0, age: 0, read: 0 };

/** Camera, tracker, go. `wanted`: still turned on; `fail`: say what went wrong and turn off. */
export async function start(wanted: () => boolean, fail: (e: unknown) => void): Promise<void> {
  // (Asked first: nothing is downloaded unless the player lets the camera on.)
  let s: MediaStream | null = null;
  try {
    s = await openCamera();
    if (!wanted()) return void s.getTracks().forEach((t) => t.stop());
    stream = s;
    s.getVideoTracks()[0]?.addEventListener('ended', () => {
      if (stream === s && wanted()) stop(), fail(new Error('The camera stopped. Turn it on again to carry on.'));
    });
    setCam('load');
    const v = (video = document.createElement('video')); // (never on the page)
    v.muted = true;
    v.playsInline = true;
    v.srcObject = s;
    const [d] = await Promise.all([loadDetector(), v.play().catch(() => {})]);
    if (!wanted() || stream !== s) return;
    live = d;
    reader.reset();
    run(v, d, s);
    stats.where = d.where;
    setCam('seek');
  } catch (e) {
    if (s && s === stream) stop();
    fail(e);
  }
}

/** The camera off (its light goes out); the tracker is kept for the next time. */
export function stop(): void {
  if (live) live.onresult = null;
  live = null;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  if (video) video.srcObject = null;
  video = null;
}

/** Every new picture to the tracker, once, while the page is showing. */
function run(v: HTMLVideoElement, d: Detector, s: MediaStream): void {
  const on = () => stream === s;
  let lastKey: unknown = null;
  let lastTs = 0;
  let lastT = 0;
  let called = -1e9;
  let n = 0;
  let n0 = performance.now();
  const feed = (key: unknown, taken?: number) => {
    if (!on() || document.hidden || v.readyState < 2 || key === lastKey) return;
    lastKey = key;
    const now = performance.now();
    lastTs = Math.max(now, lastTs + 1);
    // (When the camera took it, where the browser says; else a camera's usual delay.)
    const real = taken !== undefined && now - taken >= 0 && now - taken < 250;
    d.detect(v, lastTs, { t: real ? taken : now - 25 });
  };
  d.onresult = (r, meta, ms) => {
    if (!on()) return;
    const t0 = performance.now();
    lastT = Math.max(meta.t, lastT + 1);
    camRead(reader.read(r, lastT, (v.videoHeight || 3) / (v.videoWidth || 4)), lastT);
    const t1 = performance.now();
    const mix = (a: number, b: number) => (a ? a + (b - a) * 0.1 : b);
    stats.detect = mix(stats.detect, ms);
    stats.age = mix(stats.age, camClock.now() - meta.t);
    stats.read = mix(stats.read, t1 - t0);
    n++;
    if (t1 - n0 >= 1000) (stats.fps = Math.round((n * 1000) / (t1 - n0))), (n = 0), (n0 = t1);
  };
  const vfc = typeof v.requestVideoFrameCallback === 'function';
  const onFrame = (_: number, m: VideoFrameCallbackMetadata) => {
    if (!on()) return;
    called = performance.now();
    feed(m.presentedFrames ?? m.mediaTime, m.captureTime);
    v.requestVideoFrameCallback(onFrame);
  };
  if (vfc) v.requestVideoFrameCallback(onFrame);
  // (Only where frame callbacks are missing, or stall.)
  const backup = () => {
    if (!on()) return;
    if (performance.now() - called > 200) feed(`t${v.currentTime}`);
    requestAnimationFrame(backup);
  };
  requestAnimationFrame(backup);
}

// ---- Testing aids: window.__cam ----
Object.assign(window, { __cam: { cam, menu: camMenu, clock: camClock, stats, reader } });
