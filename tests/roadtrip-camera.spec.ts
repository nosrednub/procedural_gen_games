// Camera control: the player's own hand on their webcam moves the child's. Never a real camera, and no
// network: getUserMedia is replaced in the page by a canvas's stream (a real track, so its stopping can be
// seen), and the hand tracker by made-up hands handed to the game at made-up times (window.__camDetector,
// __cam.clock), stepped together with the game's own clock.
import type { Page } from '@playwright/test';
import { test, expect, start, tap, isTouchProject, openRoadTrip, QUERY, limit } from './helpers';

/** Installs the stand-ins. `deny`: the player says no to the camera. */
async function fakeCamera(page: Page, deny = false) {
  await page.evaluate((deny) => {
    const w = window as any;
    w.__asked = 0;
    w.__tracks = [];
    navigator.mediaDevices.getUserMedia = async () => {
      w.__asked++;
      if (deny) throw new DOMException('no', 'NotAllowedError');
      const c = document.createElement('canvas');
      c.getContext('2d')!.fillRect(0, 0, 9, 9);
      const s = (c as any).captureStream(0) as MediaStream;
      w.__tracks.push(...s.getTracks());
      return s;
    };
    const det = (w.__camDetector = { where: 'test', onresult: null as any, detect() {} });

    /**
     * A right hand as the tracker would answer it: `curl` per finger (0 straight .. 1 closed), `spread`, `thumb` 'side' | 'pinch' | 'tuck',
     * `turn` of the forearm (radians: 0 palm to the camera), `lean` toward the player's right, held up at x, y of the
     * camera's own picture (0..1, unmirrored). Its own small skeleton: nothing of the game's.
     */
    w.__mkHand = (o: any) => {
      const { curl = [0, 0, 0, 0], spread = 0, thumb = 'side', turn = 0, lean = 0, x = 0.4, y = 0.55, size = 0.16, left = false } = o;
      const P: number[][] = [[0, 0, 0]];
      const F: number[][][] = [];
      for (let k = 0; k < 4; k++) {
        // Hand frame: x along the fingers, y out of the back, z to the little finger (metres).
        let p = [0.09 - Math.abs(k - 1) * 0.004, 0, -0.027 + k * 0.018];
        const f = [p];
        const fan = (k - 1.5) * (0.06 + spread);
        let a = 0.12;
        [0.045, 0.028, 0.022].forEach((l, j) => {
          a += curl[k] * [1.25, 1.6, 1.0][j];
          p = [p[0] + l * Math.cos(a) * Math.cos(fan), p[1] - l * Math.sin(a), p[2] + l * Math.cos(a) * Math.sin(fan)];
          f.push(p);
        });
        F.push(f);
      }
      const tip = F[0][3];
      const to = thumb === 'pinch' ? [tip[0], tip[1] - 0.008, tip[2]] : thumb === 'tuck' ? [0.07, -0.04, 0.0] : [0.085, -0.01, -0.06 - spread * 0.05];
      const base = [0.02, -0.01, -0.02];
      const T = [0, 0.4, 0.72, 1].map((u) => base.map((b, i) => b + (to[i] - b) * u));
      P.push(...T, ...F.flat());
      const world = P.map(([hx, hy, hz]) => {
        // Held up, palm to the camera, as the player sees it (right, up, back to them); then turned and leaned.
        let v = [hz * Math.cos(turn) + hy * Math.sin(turn), hx, hy * Math.cos(turn) - hz * Math.sin(turn)];
        v = [v[0] * Math.cos(lean) + v[1] * Math.sin(lean), v[1] * Math.cos(lean) - v[0] * Math.sin(lean), v[2]];
        if (left) v[0] = -v[0];
        return { x: -v[0], y: -v[1], z: v[2] };
      });
      const s = size / 0.09;
      const mid = [0, 5, 9, 13, 17].reduce((a, i) => [a[0] + world[i].x / 5, a[1] + world[i].y / 5], [0, 0]);
      return {
        landmarks: [world.map((p) => ({ x: x + (p.x - mid[0]) * s, y: y + ((p.y - mid[1]) * s) / 0.5, z: p.z * s }))],
        worldLandmarks: [world],
        handedness: [[{ categoryName: left ? 'Left' : 'Right', score: 0.95 }]],
      };
    };
    w.__now = 1e6;
    /** Runs the game `secs` with the camera at 30 pictures a second, each `hand(u)` for u 0..1 (null: no hand). Returns the hand each game frame. */
    w.__show = (hand: any, secs: number) => {
      const log: any[] = [];
      const n = Math.round(secs * 60);
      for (let i = 0; i < n; i++) {
        w.__now += 1000 / 60;
        const h = typeof hand === 'function' ? hand((i + 1) / n) : hand;
        // (Each picture answered 40 ms after it was taken.)
        if (i % 2 === 0) det.onresult?.(h ? w.__mkHand(h) : { landmarks: [], worldLandmarks: [], handedness: [] }, { t: w.__now - 40 }, 12);
        w.__rt.run(1, 1 / 60);
        const D = w.__rt.arm.motion.draw;
        log.push({ tip: [...w.__rt.hand.tip], drawn: [...w.__rt.hand.drawn], ch: Array.from(D), k: w.__cam.cam.live.k });
      }
      return log;
    };
    let seed = 7;
      const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
      const g = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(6.2831853 * rnd());
      // A webcam as they are: pictures `fps` a second, unevenly, each answered `lat` ms late, the points shaking.
      w.__real = (hand: any, secs: number, { fps = 30, lat = 60, noise = 1 } = {}) => {
        const log: any[] = [];
        const n = Math.round(secs * 60);
        const t0 = w.__now;
        let next = w.__now;
        const fly: any[] = [];
        for (let i = 0; i < n; i++) {
          w.__now += 1000 / 60;
          while (next <= w.__now) {
            const T = (next - t0) / 1000;
            const r = w.__mkHand(hand(T));
            for (const p of r.landmarks[0]) (p.x += g() * 0.0022 * noise), (p.y += g() * 0.003 * noise);
            for (const p of r.worldLandmarks[0]) (p.x += g() * 0.0015 * noise), (p.y += g() * 0.0015 * noise), (p.z += g() * 0.0025 * noise);
            fly.push({ r, t: next, at: next + lat * (0.75 + 0.5 * rnd()) });
            next += (1000 / fps) * (0.7 + 0.6 * rnd());
          }
          while (fly.length && fly[0].at <= w.__now) { const f = fly.shift(); det.onresult?.(f.r, { t: f.t }, 12); }
          w.__rt.run(1, 1 / 60);
            log.push({ drawn: [...w.__rt.hand.drawn], ch: Array.from(w.__rt.arm.motion.draw) });
        }
        return log;
      };
  }, deny);
}

const camOn = (page: Page) => page.locator('#start [data-cam="on"]');
const say = (page: Page) => page.locator('#start .rt-camnow');

/** Camera on from the card, then the trip, the car standing still (no new land to build). */
async function follow(page: Page, mode: 'ride' | 'play') {
  await fakeCamera(page);
  await tap(page, camOn(page));
  await expect(say(page)).toContainText('Hold it up');
  await page.evaluate(() => ((window as any).__cam.clock.now = () => (window as any).__now));
  await start(page, mode);
  await page.evaluate(() => {
    (window as any).__rt.stop();
    (window as any).__rt.run(60, 1 / 30);
  });
}

/** What the last frame of showing this hand looks like. */
const shown = (page: Page, hand: object | null, secs = 1.5) =>
  page.evaluate(([h, s]) => (((window as any).__show(h, s) as any[]).at(-1)), [hand, secs] as const) as Promise<{ tip: number[]; drawn: number[]; ch: number[]; k: number }>;

/** The largest step between two frames in a log of numbers. */
const leap = (a: number[]) => a.reduce((m, v, i) => (i ? Math.max(m, Math.abs(v - a[i - 1])) : 0), 0);

test.afterEach(async ({ trip }) => {
  await trip.evaluate(() => {
    const w = window as any;
    if (document.querySelector('#start [data-cam="on"].on')) document.querySelector<HTMLButtonElement>('#start [data-cam="off"]')!.click();
    if (w.__cam) w.__cam.clock.now = () => performance.now();
  });
});

test('camera control is off by default: no camera asked for, nothing downloaded, before the click', async ({ page }) => {
  const urls: string[] = [];
  page.on('request', (r) => urls.push(r.url()));
  await page.addInitScript(() => {
    (window as any).__asked = 0;
    navigator.mediaDevices.getUserMedia = async () => ((window as any).__asked++, Promise.reject(new DOMException('no', 'NotAllowedError')));
  });
  await openRoadTrip(page, QUERY);
  await start(page, 'ride');
  await page.evaluate(() => (window as any).__rt.run(30, 1 / 30));
  expect(await page.evaluate(() => (window as any).__asked)).toBe(0);
  expect(await page.evaluate(() => !!(window as any).__cam)).toBe(false);
  expect(urls.filter((u) => /jsdelivr|googleapis|cam-track|cam-worker/.test(u))).toEqual([]);
  await expect(page.locator('#start [data-cam="off"]')).toHaveClass(/on/);
  await expect(page.locator('.rtui-cam')).not.toHaveClass(/on/);
});

test('the note says the picture stays here and where the tracker comes from', async ({ trip: page }) => {
  const note = page.locator('#start .rt-camnote');
  await expect(note).toContainText('never shown, saved or sent');
  await expect(note).toContainText('Google and jsDelivr');
});

test('permission denied: says so in words, and stays off', async ({ trip: page }) => {
  await fakeCamera(page, true);
  await tap(page, camOn(page));
  await expect(say(page)).toContainText('The camera is blocked for this page');
  await expect(page.locator('#start [data-cam="off"]')).toHaveClass(/on/);
});

for (const mode of ['ride', 'play'] as const) {
  test(`the hand goes where the player's goes, right to right and up to up (${mode})`, async ({ trip: page }) => {
    await follow(page, mode);
    const mid = await shown(page, { x: 0.4, y: 0.55 }, 2);
    // (The camera's own picture is not mirrored: the player's right is its left, a smaller x.)
    const right = await shown(page, { x: 0.25, y: 0.55 });
    expect(right.tip[0]).toBeGreaterThan(mid.tip[0] + 60);
    expect(right.drawn[0]).toBeGreaterThan(mid.drawn[0] + 40);
    const left = await shown(page, { x: 0.55, y: 0.55 });
    expect(left.tip[0]).toBeLessThan(mid.tip[0] - 60);
    const up = await shown(page, { x: 0.4, y: 0.3 });
    expect(up.tip[1]).toBeLessThan(mid.tip[1] - 60);
    const down = await shown(page, { x: 0.4, y: 0.7 });
    expect(down.tip[1]).toBeGreaterThan(up.tip[1] + 100);
    expect(await page.evaluate(() => (window as any).__cam.cam.status)).toBe('follow');
  });
}

// (Channels as hand-motion.ts numbers them.)
const FLEX = 11;
const PINCH = 23;
const ROLL = 1;
const YAW = 2;
const bent = (ch: number[], k: number) => ch[FLEX + k * 3] + ch[FLEX + k * 3 + 1] + ch[FLEX + k * 3 + 2];

test('fist, open, point and pinch reach the fingers, and count in Play as their keys do', async ({ trip: page }) => {
  await follow(page, 'play');
  const pose = () => page.evaluate(() => (window as any).__rt.hand.pose as string);
  const open = await shown(page, { spread: 0.22 }, 2);
  for (let k = 0; k < 4; k++) expect(Math.abs(bent(open.ch, k)), `finger ${k} straight`).toBeLessThan(0.5);
  expect(open.ch[10] - open.ch[7], 'fingers spread').toBeGreaterThan(0.4);
  expect(await pose()).toBe('open');

  // (Not so long that it opens the menu.)
  const fist = await shown(page, { curl: [1, 1, 1, 1], thumb: 'tuck' }, 0.8);
  for (let k = 0; k < 4; k++) expect(bent(fist.ch, k), `finger ${k} closed`).toBeGreaterThan(3.2);
  expect(['fist', 'grip']).toContain(await pose());

  const point = await shown(page, { curl: [0, 1, 1, 1], thumb: 'tuck' });
  expect(Math.abs(bent(point.ch, 0)), 'index straight').toBeLessThan(0.5);
  for (let k = 1; k < 4; k++) expect(bent(point.ch, k), `finger ${k} closed`).toBeGreaterThan(3.2);
  expect(await pose()).toBe('point');

  const pinch = await shown(page, { curl: [0.45, 0.15, 0.1, 0.1], thumb: 'pinch' });
  expect(pinch.ch[PINCH]).toBeGreaterThan(0.8);
  expect(bent(pinch.ch, 0)).toBeGreaterThan(bent(pinch.ch, 2) + 0.5);
  expect(['pinch', 'grip']).toContain(await pose());

  const rest = await shown(page, {});
  expect(rest.ch[PINCH]).toBeLessThan(0.2);
  expect(await pose()).toBe('flat');
});

test('closing the fingers leaves the hand where it is', async ({ trip: page }) => {
  await follow(page, 'play');
  const wrist = () => page.evaluate(() => (window as any).__hand.state().joints.wrist as number[]);
  await shown(page, {}, 3);
  const a = await wrist();
  await shown(page, { curl: [1, 1, 1, 1], thumb: 'tuck' }, 2);
  const b = await wrist();
  expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])).toBeLessThan(0.025);
});

test('each finger bends by itself, in proportion, and never past the joints', async ({ trip: page }) => {
  await follow(page, 'ride');
  const half = await shown(page, { curl: [0, 0.5, 0, 0] }, 2);
  expect(bent(half.ch, 1)).toBeGreaterThan(1.2);
  expect(bent(half.ch, 1)).toBeLessThan(3);
  for (const k of [0, 2, 3]) expect(Math.abs(bent(half.ch, k))).toBeLessThan(0.5);
  await shown(page, { curl: [1.4, 1.4, 1.4, 1.4], thumb: 'tuck' });
  const f = await page.evaluate(() => (window as any).__hand.state().joints.fingers as number[][]);
  for (const [fan, m, p, d] of f) {
    expect(Math.abs(fan)).toBeLessThanOrEqual(0.5);
    expect(m).toBeLessThanOrEqual(1.6);
    expect(p).toBeLessThanOrEqual(1.75);
    expect(d).toBeLessThanOrEqual(1.35);
  }
});

test('turning the forearm over turns the palm up; leaning the hand swings the wrist', async ({ trip: page }) => {
  await follow(page, 'play');
  const flat = await shown(page, {}, 2);
  expect(flat.ch[ROLL]).toBeLessThan(0.1);
  // (Turned by moving, as a hand does.)
  const over = await page.evaluate(() => ((window as any).__show((u: number) => ({ turn: Math.min(1, u * 1.5) * 2.9 }), 1.5) as any[]).at(-1));
  expect(over.ch[ROLL]).toBeGreaterThan(0.85);
  expect(await page.evaluate(() => (window as any).__rt.hand.pose)).toBe('palmUp');
  const rig = await page.evaluate(() => (window as any).__hand.rig());
  expect(rig.roll, 'the forearm as the arm model has it (degrees)').toBeGreaterThan(110);
  await shown(page, {}, 2);
  const right = await shown(page, { lean: 0.4 }, 0.6);
  expect(right.ch[YAW]).toBeGreaterThan(0.12);
  const left = await shown(page, { lean: -0.4 }, 0.6);
  expect(left.ch[YAW]).toBeLessThan(-0.12);
});

test('a wave on camera waves; a hand only moved along does not', async ({ trip: page }) => {
  await follow(page, 'play');
  const poses = (wave: boolean) =>
    page.evaluate((wave) => {
      const w = window as any;
      const seen = new Set<string>();
      for (let i = 0; i < 12; i++) {
        w.__show((u: number) => (wave ? { lean: 0.4 * Math.sin((i + u) * 0.2 * 2 * Math.PI * 2) } : { x: 0.45 - (i + u) * 0.012 }), 0.2);
        seen.add(w.__rt.hand.pose);
      }
      return [...seen];
    }, wave);
  expect(await poses(false)).not.toContain('wave');
  expect(await poses(true)).toContain('wave');
});

test('a half-closed hand at rest is not a pinch', async ({ trip: page }) => {
  await follow(page, 'play');
  const h = await shown(page, { curl: [0.45, 0.45, 0.45, 0.45] }, 2);
  expect(h.ch[PINCH]).toBeLessThan(0.3);
  expect(await page.evaluate(() => (window as any).__rt.hand.pose)).toBe('flat');
});

for (const [name, o] of Object.entries({ quick: { fps: 30, lat: 50 }, usual: { fps: 22, lat: 80 }, slow: { fps: 12, lat: 130 } }))
  test(`a real webcam's shaky, uneven pictures still move the hand smoothly: a ${name} one`, async ({ trip: page }) => {
    await follow(page, 'ride');
    const r = await page.evaluate((o) => {
      const w = window as any;
      const rms = (a: number[]) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
      const steps = (l: any[]) => l.slice(1).map((q, i) => [q.drawn[0] - l[i].drawn[0], q.drawn[1] - l[i].drawn[1]]);
      /** How much a step differs from the one before (px): what the eye sees as jerks. */
      const shake = (l: any[]) => steps(l).slice(1).map((s, i, _, p = steps(l)) => Math.hypot(s[0] - p[i][0], s[1] - p[i][1]));
      const still = () => ({ x: 0.42, y: 0.55 });
      const sweep = (T: number) => ({ x: 0.42 + 0.07 * Math.sin(T * 2.2), y: 0.55 + 0.05 * Math.sin(T * 1.5) });
      w.__real(still, 2.5, o);
      const a = w.__real(still, 2, o);
      const b = w.__real(sweep, 5, o).slice(60);
      const x = b.map((q: any) => q.drawn[0]);
      return {
        still: rms(steps(a).map((s) => Math.hypot(s[0], s[1]))),
        fingers: rms(a.slice(2).flatMap((q: any, i: number) => q.ch.map((v: number, c: number) => v - 2 * a[i + 1].ch[c] + a[i].ch[c]))),
        shake: rms(shake(b)),
        worst: Math.max(...shake(b)),
        wide: Math.max(...x) - Math.min(...x),
      };
    }, o);
    expect(r.still, 'a hand held still, px a frame').toBeLessThan(0.45);
    expect(r.fingers, 'its fingers').toBeLessThan(0.008);
    expect(r.shake, 'a slow sweep').toBeLessThan(0.65);
    expect(r.worst, 'its worst jerk').toBeLessThan(2.3);
    expect(r.wide, 'it goes all the way').toBeGreaterThan(140);
  });

test('a quick move of the hand, a grab and a turn of the wrist show at once, not a moment later', async ({ trip: page }) => {
  await follow(page, 'ride');
  const late = await page.evaluate(() => {
    const w = window as any;
    const o = { fps: 30, lat: 50 };
    /** 0 to 1 over `d` seconds, half a second in. */
    const s = (T: number, d: number) => ((k) => k * k * (3 - 2 * k))(Math.min(1, Math.max(0, (T - 0.5) / d)));
    /** ms between the player's hand and the child's, at half way and nearly there (90%). */
    const behind = (hand: (T: number) => any, d: number, of: (q: any) => number) => {
      w.__real(() => hand(0), 2, o);
      const y = (w.__real(hand, 1.3, o) as any[]).map(of);
      const mean = (a: number[]) => a.reduce((p, v) => p + v, 0) / a.length;
      const a = mean(y.slice(18, 28));
      const b = mean(y.slice(-8));
      const at = (f: number) => ((y.findIndex((v, i) => i > 27 && (v - a) / (b - a) >= f) + 1) / 60 - 0.5) * 1000;
      return [at(0.5) - 500 * d, at(0.9) - 804 * d];
    };
    return {
      move: behind((T) => ({ x: 0.52 - 0.2 * s(T, 0.2), y: 0.55 }), 0.2, (q) => q.drawn[0]),
      wrist: behind((T) => ({ x: 0.42, y: 0.55, lean: 0.4 * s(T, 0.2) }), 0.2, (q) => q.ch[2]),
      grab: behind((T) => ((c) => ({ x: 0.42, y: 0.55, curl: [c, c, c, c] }))(s(T, 0.15)), 0.15, (q) => q.ch[12]),
    };
  });
  // (50 ms of it is this camera's and tracker's own, and up to 33 the wait for the next picture.)
  for (const [what, [half, most]] of Object.entries(late)) {
    expect(half, `${what}: half way`).toBeLessThan(145);
    expect(most, `${what}: nearly there`).toBeLessThan(185);
  }
});

test('a left hand works too: same way round, its palm the right way', async ({ trip: page }) => {
  await follow(page, 'play');
  const mid = await shown(page, { left: true, x: 0.5 }, 2);
  expect(mid.ch[ROLL]).toBeLessThan(0.1);
  const right = await shown(page, { left: true, x: 0.38 });
  expect(right.tip[0]).toBeGreaterThan(mid.tip[0] + 50);
  const fist = await shown(page, { left: true, x: 0.38, curl: [1, 1, 1, 1], thumb: 'tuck' }, 0.8);
  for (let k = 0; k < 4; k++) expect(bent(fist.ch, k)).toBeGreaterThan(3.2);
});

test('found, lost and found again: eased, never a jump, and the ride takes the hand back', async ({ trip: page }) => {
  await follow(page, 'ride');
  const r = await page.evaluate(() => {
    const w = window as any;
    const fist = { x: 0.3, y: 0.35, curl: [1, 1, 1, 1], thumb: 'tuck' };
    const a = w.__show(null, 0.5);
    const b = w.__show(fist, 2); // comes in away from where the hand is, closed
    const blink = w.__show(null, 0.2); // a lost picture or two
    const c = w.__show(fist, 0.5);
    const gone = w.__show(null, 3);
    const back = w.__show({ x: 0.5, y: 0.6 }, 2);
    return { all: [...a, ...b, ...blink, ...c, ...gone, ...back], inK: b.at(-1).k, blinkK: blink.at(-1).k, goneK: gone.at(-1).k, backK: back.at(-1).k, at: a.length + b.length + blink.length + c.length };
  });
  expect(r.inK).toBe(1);
  expect(r.blinkK, 'a short loss is bridged').toBe(1);
  expect(r.goneK, 'then the hand is the ride\'s again').toBe(0);
  expect(r.backK).toBe(1);
  // (Per frame: reference px of 1344, radians; a hand closing in a third of a second moves a joint 0.1 a frame.)
  expect(leap(r.all.map((f: any) => f.tip[0])), 'across').toBeLessThan(28);
  expect(leap(r.all.map((f: any) => f.tip[1])), 'up and down').toBeLessThan(28);
  for (let c = FLEX; c < FLEX + 12; c++) expect(leap(r.all.map((f: any) => f.ch[c])), `joint ${c}`).toBeLessThan(0.2);
  // (Held where it was for a moment first.)
  const h = r.all.slice(r.at, r.at + 14).map((f: any) => f.tip);
  expect(Math.hypot(h.at(-1)![0] - h[0][0], h.at(-1)![1] - h[0][1])).toBeLessThan(6);
});

test('a jittery tracker does not make the fingers or the hand flicker', async ({ trip: page }) => {
  await follow(page, 'play');
  await shown(page, { x: 0.4, y: 0.5 }, 2);
  const log = await page.evaluate(() => {
    let s = 7;
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
    return (window as any).__show(() => ({ x: 0.4 + r() * 0.004, y: 0.5 + r() * 0.004, curl: [r() * 0.08 + 0.1, 0.1 + r() * 0.08, 0.1, 0.1] }), 2);
  });
  const late = log.slice(30);
  expect(leap(late.map((f: any) => f.tip[0]))).toBeLessThan(3);
  expect(leap(late.map((f: any) => f.ch[FLEX + 1]))).toBeLessThan(0.05);
});

test('the window up: a finger pointed on camera goes to the glass and draws', async ({ trip: page }) => {
  await follow(page, 'play');
  await page.evaluate(() => {
    const rt = (window as any).__rt;
    rt.env.windowUser = 1;
    for (let i = 0; i < 60 && rt.env.window < 0.98; i++) rt.run(15, 1 / 30);
  });
  const r = await page.evaluate(() => {
    const w = window as any;
    const point = { curl: [0, 1, 1, 1], thumb: 'tuck' };
    w.__show({ x: 0.4, y: 0.5 }, 1);
    const open = !!w.__rt.pass.glass.lastTip;
    w.__show({ ...point, x: 0.4, y: 0.5 }, 1.5);
    const from = [...w.__rt.pass.glass.lastTip];
    w.__show((u: number) => ({ ...point, x: 0.4 - u * 0.1, y: 0.5 }), 1.5);
    return { open, from, to: [...w.__rt.pass.glass.lastTip], point: w.__hand.state().w.point };
  });
  // (The window down again for the next test: they share the page.)
  await page.evaluate(() => {
    const rt = (window as any).__rt;
    rt.env.windowUser = 0;
    for (let i = 0; i < 80 && rt.env.window > 0.01; i++) rt.run(15, 1 / 30);
  });
  expect(r.open, 'an open hand draws nothing').toBe(false);
  expect(r.point).toBeGreaterThan(0.8);
  expect(r.to[0], 'the line runs with the hand').toBeGreaterThan(r.from[0] + 60);
});

test('keeps to the hand in use when another comes into view', async ({ trip: page }) => {
  await follow(page, 'play');
  const mid = await shown(page, { x: 0.4, y: 0.55 }, 2);
  const two = await page.evaluate(() => {
    const w = window as any;
    const mk = w.__mkHand;
    w.__mkHand = (o: any) => {
      const [a, b] = [mk({ x: 0.85, y: 0.3, size: 0.24, left: true }), mk(o)];
      return { landmarks: [...a.landmarks, ...b.landmarks], worldLandmarks: [...a.worldLandmarks, ...b.worldLandmarks], handedness: [...a.handedness, ...b.handedness] };
    };
    const r = w.__show({ x: 0.4, y: 0.55 }, 1).at(-1);
    w.__mkHand = mk;
    return r;
  });
  expect(Math.abs(two.tip[0] - mid.tip[0])).toBeLessThan(10);
});

// ---- The menu a held fist opens ----
const FIST = { curl: [1, 1, 1, 1], thumb: 'tuck' };
const quick = (page: Page) => page.locator('.rtui-quick');
const lit = (page: Page) => page.locator('.rtui-quick button.lit');
/** An open hand, then a fist held long enough. */
async function fistMenu(page: Page) {
  await shown(page, {}, 0.8);
  await shown(page, FIST, 1.4);
  await expect(quick(page)).toHaveClass(/open/);
}
/** Moves the open hand (over the camera's own picture, unmirrored) until this button is lit. */
async function pointAt(page: Page, text: string) {
  for (const y of [0.25, 0.35, 0.42, 0.46, 0.5, 0.54, 0.58, 0.62, 0.66, 0.7, 0.8])
    for (const x of [0.5, 0.3]) {
      await shown(page, { x, y }, 0.6);
      if ((await lit(page).textContent())?.includes(text)) return { x, y };
    }
  throw new Error(`the hand never reached "${text}"`);
}

const PINCHED = { curl: [0.45, 0.15, 0.1, 0.1], thumb: 'pinch' };
const menu = (page: Page) => page.evaluate(() => ({ ...(window as any).__cam.menu }));

test('a fist held for a moment opens the menu, a short one does not, and holding it again closes it, once a fist', async ({ trip: page }) => {
  await follow(page, 'ride');
  await shown(page, {}, 0.8);
  await shown(page, FIST, 0.7);
  expect((await menu(page)).hold, 'the ring fills').toBeGreaterThan(0.2);
  await shown(page, {}, 0.5);
  expect((await menu(page)).hold).toBe(0);
  await expect(quick(page)).not.toHaveClass(/open/);
  await shown(page, FIST, 1.4);
  await expect(quick(page)).toHaveClass(/open/);
  // Still closed: nothing happens until the hand has opened.
  await shown(page, FIST, 2);
  await expect(quick(page)).toHaveClass(/open/);
  await shown(page, {}, 0.5);
  // A short fist closes nothing; a held one fills the ring and does.
  await shown(page, FIST, 0.7);
  expect((await menu(page)).hold).toBeGreaterThan(0.2);
  await expect(quick(page)).toHaveClass(/open/);
  await shown(page, {}, 0.5);
  await shown(page, FIST, 1.4);
  await expect(quick(page)).not.toHaveClass(/open/);
  await shown(page, FIST, 2);
  await expect(quick(page)).not.toHaveClass(/open/);
});

test('the hand points at the menu and presses by a held pinch, Close the longest', async ({ trip: page }) => {
  await follow(page, 'ride');
  await fistMenu(page);
  // A pointer shows where the hand is, on the button it lights.
  let at = await pointAt(page, 'Close');
  await expect(page.locator('.rtui-point')).toHaveClass(/on/);
  const inside = await page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const d = document.querySelector('.rtui-point')!.getBoundingClientRect();
    const b = document.querySelector('.rtui-quick button.lit')!.getBoundingClientRect();
    const x = d.x + d.width / 2;
    const y = d.y + d.height / 2;
    return x > b.left - 14 && x < b.right + 14 && y > b.top - 14 && y < b.bottom + 14;
  });
  expect(inside).toBe(true);
  // A quick pinch doesn't close it, nor does closing the whole hand; a held pinch does, its ring filling.
  await shown(page, { ...at, ...PINCHED }, 0.5);
  expect((await menu(page)).press).toBeGreaterThan(0.2);
  const apart = await page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const [d, f] = ['.rtui-point', '.rtui-fist'].map((q) => document.querySelector(q)!.getBoundingClientRect());
    return Math.hypot(d.x + d.width / 2 - f.x - f.width / 2, d.y + d.height / 2 - f.y - f.height / 2);
  });
  expect(apart, 'the ring is round the pointer').toBeLessThan(2);
  await expect(quick(page)).toHaveClass(/open/);
  await shown(page, at, 0.4);
  expect((await menu(page)).press).toBe(0);
  await shown(page, { ...at, ...FIST }, 0.5);
  await expect(quick(page)).toHaveClass(/open/);
  await shown(page, at, 0.4);
  await shown(page, { ...at, ...PINCHED }, 1.2);
  await expect(quick(page)).not.toHaveClass(/open/);
  await expect(page.locator('.rtui-point')).not.toHaveClass(/on/);
  // The hand is the child's again.
  await shown(page, {}, 1.5);
  expect(await page.evaluate(() => (window as any).__cam.cam.live.k)).toBe(1);

  await fistMenu(page);
  const label = (await page.locator('.rtui-quick button', { hasText: 'Wind the window' }).textContent())!;
  at = await pointAt(page, 'Wind the window');
  await shown(page, { ...at, ...PINCHED }, 0.7);
  await expect(quick(page)).not.toHaveClass(/open/);
  await shown(page, {}, 4);
  await fistMenu(page);
  expect(await page.locator('.rtui-quick button', { hasText: 'Wind the window' }).textContent()).not.toBe(label);
});

test('in Play the fist and pinch for the menu are no gestures, and a fist on a line opens nothing', async ({ trip: page }) => {
  await follow(page, 'play');
  await fistMenu(page);
  const pose = () => page.evaluate(() => (window as any).__cam.cam.pose);
  expect(await pose()).toBeNull();
  const at = await pointAt(page, 'Close');
  await shown(page, { ...at, ...PINCHED }, 1.2);
  await expect(quick(page)).not.toHaveClass(/open/);
  expect(await pose(), 'the pinch that pressed').toBeNull();
  // Something under the hand, all the while.
  await shown(page, {}, 0.5);
  await page.evaluate(() => {
    const w = window as any;
    w.__rt.play.update = () => ({ intent: undefined, prompt: '' });
    w.__rt.play.targets = [{ err: 0, reach: 20 }];
  });
  await shown(page, FIST, 2.5);
  await expect(quick(page)).not.toHaveClass(/open/);
  expect(await pose()).toBe('fist');
  await page.evaluate(() => {
    const play = (window as any).__rt.play;
    delete play.update;
    play.targets = [];
  });
});

test('Escape puts the menu away first, and it goes with the camera', async ({ trip: page }, info) => {
  test.skip(isTouchProject(info), 'a keyboard');
  await follow(page, 'ride');
  await fistMenu(page);
  await page.keyboard.press('Escape');
  await expect(quick(page)).not.toHaveClass(/open/);
  expect(await page.evaluate(() => (window as any).__rt.hand.mode), 'still on the trip').toBe('ride');
  await fistMenu(page);
  await page.locator('.rtui-quick button', { hasText: 'Stop following' }).click();
  await expect(quick(page)).not.toHaveClass(/open/);
  expect(await page.evaluate(() => [(window as any).__cam.menu.open, (window as any).__cam.cam.on])).toEqual([false, false]);
});

test('H turns it on and off, off stops the camera, and so does going back to the title', async ({ trip: page }, info) => {
  test.skip(isTouchProject(info), 'a keyboard');
  await fakeCamera(page);
  await start(page, 'ride');
  const tracks = () => page.evaluate(() => (window as any).__tracks.map((t: MediaStreamTrack) => t.readyState) as string[]);
  const status = () => page.evaluate(() => (window as any).__cam?.cam.status);
  await page.keyboard.press('h');
  await expect.poll(status).toBe('seek');
  await expect(page.locator('.rtui-cam')).toHaveClass(/on/);
  expect(await tracks()).toEqual(['live']);
  await page.keyboard.press('h');
  await expect.poll(status).toBe('off');
  await expect.poll(tracks).toEqual(['ended']);
  await page.keyboard.press('h');
  await expect.poll(status).toBe('seek');
  await page.keyboard.press('Escape');
  await expect.poll(tracks, { timeout: limit(10_000) }).toEqual(['ended', 'ended']);
  // No video of the player is ever on the page.
  expect(await page.locator('video').count()).toBe(0);
});
