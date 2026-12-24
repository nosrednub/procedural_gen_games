// Which side of the car the child sits on (side.ts). From the left the finished picture is turned over by CSS
// and the car drives in the other lane (roadtrip-lane.spec.ts): what these check is all the rest, that the player's
// right is still right, and words still read. Places are measured on the screen, by the canvas's own box and transform.
import type { Page } from '@playwright/test';
import { test, expect, start, tap, isTouchProject, openRoadTrip, worldReady, limit, QUERY } from './helpers';

type Side = 'right' | 'left';
const SIDES: Side[] = ['right', 'left'];

/** Changes seats at once, whatever is on (the card's own button). */
const sit = (page: Page, s: Side) =>
  page.evaluate((s) => [...document.querySelectorAll<HTMLButtonElement>('#start button')].find((b) => b.textContent === (s === 'left' ? 'Left side' : 'Right side'))!.click(), s);

/** Where a point of the game's picture (1344 x 756) is on the screen, px. */
const onScreen = (page: Page, at: number[]) =>
  page.evaluate(([x, y]) => {
    const v = document.getElementById('view')!;
    const b = v.getBoundingClientRect();
    const over = new DOMMatrix(getComputedStyle(v).transform).a < 0;
    return [b.left + (over ? 1 - x / 1344 : x / 1344) * b.width, b.top + (y / 756) * b.height];
  }, at);
const tip = (page: Page) => page.evaluate(() => [...(window as any).__rt.hand.tip] as number[]);
const run = (page: Page, n: number, dt = 1 / 60) => page.evaluate(([n, dt]) => (window as any).__rt.run(n, dt), [n, dt]);
const chosen = (page: Page) => page.locator('#start button.on', { hasText: /^(Right|Left) side$/ });

test.afterEach(async ({ trip }) => {
  await sit(trip, 'right');
  await trip.evaluate(() => localStorage.removeItem('rt.side'));
});

test('the card offers both sides: the choice is made at once and remembered, an address wins, and other choices keep it', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every device');
  const side = () => page.evaluate(() => (document.body.classList.contains('rt-left') ? 'left' : 'right'));
  await openRoadTrip(page, QUERY);
  await expect(chosen(page)).toHaveText('Right side');
  expect(await side()).toBe('right');
  await page.getByRole('button', { name: 'Left side' }).click();
  await expect(chosen(page)).toHaveText('Left side');
  expect(await side()).toBe('left');
  for (const id of ['view', 'rtfx']) {
    await page.waitForSelector(`#${id}`, { state: 'attached', timeout: limit(60_000) });
    expect(await page.evaluate((id) => new DOMMatrix(getComputedStyle(document.getElementById(id)!).transform).a, id), `#${id} turned over`).toBe(-1);
  }
  // Remembered; an address that says otherwise wins, but isn't what is remembered.
  await openRoadTrip(page, QUERY);
  expect(await side()).toBe('left');
  await openRoadTrip(page, `${QUERY}&side=right`);
  expect(await side()).toBe('right');
  await openRoadTrip(page, QUERY);
  expect(await side()).toBe('left');
  // Chosen on a page whose address names a side: that changes too, and a choice that loads the page again keeps it.
  await openRoadTrip(page, `${QUERY}&side=left`);
  await page.getByRole('button', { name: 'Right side' }).click();
  expect(new URL(page.url()).searchParams.get('side')).toBe('right');
  await page.getByRole('button', { name: 'Winter' }).click();
  await page.waitForURL(/season=3/);
  await page.waitForSelector('#ride');
  expect(await side()).toBe('right');
  await openRoadTrip(page, 'trip=cavern&manual&side=left');
  await expect(chosen(page)).toHaveText('Left side');
});

test('the arrow keys move the hand the way they point, from either side', async ({ trip: page }) => {
  await start(page, 'play');
  await page.evaluate(() => (window as any).__rt.stop());
  for (const s of SIDES) {
    await sit(page, s);
    for (const [key, way] of [['ArrowRight', 1], ['ArrowLeft', -1], ['d', 1], ['a', -1]] as const) {
      const [x0] = await onScreen(page, await tip(page));
      await page.keyboard.down(key);
      await run(page, 20);
      await page.keyboard.up(key);
      const [x1] = await onScreen(page, await tip(page));
      expect((x1 - x0) * way, `${key}, sitting on the ${s}`).toBeGreaterThan(8);
      await run(page, 30);
    }
  }
});

test('the hand goes under the finger, and draws there with the window up, from either side', async ({ trip: page }) => {
  await start(page, 'play');
  await page.evaluate(() => (window as any).__rt.stop());
  for (const up of [0, 1]) {
    await page.evaluate((up) => ((window as any).__rt.env.windowUser = up), up);
    await run(page, 240);
    for (const s of SIDES) {
      await sit(page, s);
      for (const ref of up ? [[640, 330], [800, 300]] : [[600, 250], [820, 300]]) {
        const at = await onScreen(page, ref);
        await page.evaluate(([x, y]) => {
          const ev = (type: string) => document.getElementById('view')!.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'touch', isPrimary: true, bubbles: true, clientX: x, clientY: y }));
          ev('pointerdown');
          ev('pointermove');
          (window as any).__finger = ev;
        }, at);
        await run(page, 120);
        const hand = await onScreen(page, await page.evaluate(() => [...(window as any).__rt.hand.tip]));
        const pen = await onScreen(page, await page.evaluate(() => [...(window as any).__rt.arm.penAt]));
        const u = await page.evaluate(() => document.getElementById('view')!.getBoundingClientRect().width / 1344);
        await page.evaluate(() => (window as any).__finger('pointerup'));
        expect(Math.abs(hand[0] - at[0]) / u, `the hand under the finger, sitting on the ${s}, window ${up}`).toBeLessThan(25);
        if (up) expect(Math.abs(pen[0] - at[0]) / u, `the fingertip that draws, sitting on the ${s}`).toBeLessThan(40);
      }
    }
  }
});

test('outside the car, the arrows and a drag look round the same way as seen', async ({ trip: page }, info) => {
  test.skip(isTouchProject(info), 'the same on every device');
  await start(page, 'ride');
  await page.keyboard.press('o');
  await run(page, 120);
  /** How far across the screen the car's front goes, against its back, as the view is turned. */
  const turned = async (act: () => Promise<void>) => {
    const nose = () => page.evaluate(() => {
      const w = window as any;
      const over = new DOMMatrix(getComputedStyle(document.getElementById('view')!).transform).a;
      return w.__rt.outside.yaw * over;
    });
    const a = await nose();
    await act();
    return (await nose()) - a;
  };
  const by: Record<string, number[]> = {};
  for (const s of SIDES) {
    await sit(page, s);
    by[s] = [
      await turned(async () => {
        await page.keyboard.down('ArrowLeft');
        await run(page, 30);
        await page.keyboard.up('ArrowLeft');
      }),
      await turned(() =>
        page.evaluate(() => {
          const v = document.getElementById('view')!;
          const ev = (type: string, x: number) => v.dispatchEvent(new PointerEvent(type, { pointerId: 9, pointerType: 'mouse', bubbles: true, clientX: x, clientY: 300 }));
          ev('pointerdown', 500);
          ev('pointermove', 600);
          ev('pointerup', 600);
        }),
      ),
    ];
  }
  await page.keyboard.press('o');
  await run(page, 120);
  for (const i of [0, 1]) {
    expect(Math.abs(by.right[i])).toBeGreaterThan(0.2);
    expect(by.left[i], ['arrows', 'a drag'][i]).toBeCloseTo(by.right[i], 3);
  }
});

test('words land on what earned them and the prompt beside the hand, reading forwards, from either side', async ({ trip: page }) => {
  await start(page, 'play');
  await page.evaluate(() => (window as any).__rt.stop());
  await run(page, 30);
  await page.waitForFunction(() => !document.getElementById('rtui')!.classList.contains('hush'));
  const off: Record<string, number> = {};
  for (const s of SIDES) {
    await sit(page, s);
    // (In the side window, where the same place turned over is no window: the seat back.)
    const at = [0.8, 0.5];
    const got = await page.evaluate((at) => {
      const w = window as any;
      document.querySelectorAll('.rtui-toast').forEach((t) => t.remove());
      const n = w.__toastStray.length;
      w.__progress.emit({ kind: 'toast', text: '+7', sub: 'side test', at });
      const t = [...document.querySelectorAll<HTMLElement>('.rtui-toast')].find((e) => /side test/.test(e.textContent!));
      if (!t) return null;
      // (Where it is put: its middle; the float up is only drawn.)
      let m = new DOMMatrix();
      for (let e: Element | null = t; e; e = e.parentElement) {
        const c = getComputedStyle(e).transform;
        if (c !== 'none') m = new DOMMatrix(c).multiply(m);
      }
      const root = document.getElementById('rtui')!.getBoundingClientRect();
      return { x: root.left + parseFloat(t.style.left), a: m.a, stray: w.__toastStray.length - n };
    }, at);
    const [x] = await onScreen(page, [at[0] * 1344, at[1] * 756]);
    expect(got, `a toast, sitting on the ${s}`).not.toBeNull();
    expect(Math.abs(got!.x - x), `the toast's place, sitting on the ${s}`).toBeLessThan(2);
    expect(got!.a, 'not mirrored').toBeGreaterThan(0);
    expect(got!.stray).toBe(0);
    // The prompt.
    await page.evaluate(() => (window as any).__progress.emit({ kind: 'prompt', id: 'side', key: 'v', label: 'side test', value: 0.5 }));
    const [hx] = await onScreen(page, await tip(page));
    await expect.poll(() => page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.rtui-prompt')!).transform).m41)).toBeGreaterThan(-1e4);
    await page.waitForTimeout(700);
    const box = await page.evaluate(() => {
      const b = document.querySelector('.rtui-prompt')!.getBoundingClientRect();
      const m = document.querySelector('.rtui-prompt svg')!.getBoundingClientRect();
      return { l: b.left, r: b.right, meter: (m.left + m.right) / 2 };
    });
    // How far its near edge is from the hand, away from the hand's own side: the same from either seat.
    off[s] = s === 'left' ? hx - box.r : box.l - hx;
    expect(s === 'left' ? box.meter > box.r : box.meter < box.l, 'its meter on the near side').toBe(true);
    await page.evaluate(() => (window as any).__progress.emit({ kind: 'prompt', id: 'side', key: 'v', label: '', off: true }));
  }
  expect(Math.abs(off.left - off.right)).toBeLessThan(6);
});

test('a note rises from the front seat\'s back, on whichever side that is', async ({ trip: page }) => {
  await start(page, 'play');
  await page.evaluate(() => (window as any).__rt.stop());
  await page.waitForFunction(() => !document.getElementById('rtui')!.classList.contains('hush'));
  const at: Record<string, number> = {};
  for (const s of SIDES) {
    await sit(page, s);
    await page.evaluate((s) => {
      (window as any).__progress.emit({ kind: 'seen', id: `animal:test-${s}`, title: `test ${s}` });
    }, s);
    const get = (s: string) => {
      const t = [...document.querySelectorAll<HTMLElement>('.rtui-toast.note')].find((e) => e.textContent!.includes(`test ${s}`));
      return t ? parseFloat(t.style.left) / document.getElementById('rtui')!.clientWidth : null;
    };
    at[s] = (await (await page.waitForFunction(get, s, { timeout: limit(30_000) })).jsonValue()) as number;
  }
  expect(at.right).toBeLessThan(0.45);
  expect(at.left + at.right).toBeCloseTo(1, 2);
});

test('what lies in the corners of the picture changes sides with it; none of it is mirrored', async ({ trip: page }) => {
  await start(page, 'play');
  const mid = () =>
    page.evaluate(() =>
      Object.fromEntries(
        ['.rtui-obj', '.rtui-place', '.rtui-combo', '.rtui-corner', '#hud', '#rt-out-hint'].map((q) => {
          const e = document.querySelector<HTMLElement>(q)!;
          const was = e.style.cssText;
          e.style.display = 'block';
          e.style.transition = 'none';
          const b = e.getBoundingClientRect();
          const out = { x: (b.left + b.right) / 2 / innerWidth, a: new DOMMatrix(getComputedStyle(e).transform).a };
          e.style.cssText = was;
          return [q, out];
        }),
      ),
    );
  const r = await mid();
  await sit(page, 'left');
  const l = await mid();
  for (const q of Object.keys(r)) {
    expect(l[q].a, q).toBeGreaterThan(0);
    // (To within a gap at the edge.)
    expect(Math.abs(l[q].x + r[q].x - 1), `${q} on the other side`).toBeLessThan(0.08);
    expect(Math.abs(r[q].x - 0.5), q).toBeGreaterThan(0.04);
  }
});

test('lettering out in the world is painted backwards for the left seat, so it reads: town and store signs, trains, tunnels', async ({ trip: page }, info) => {
  test.skip(isTouchProject(info), 'the same on every device');
  test.setTimeout(limit(200_000));
  await start(page, 'ride');
  await page.evaluate(() => {
    const w = window as any;
    const P = CanvasRenderingContext2D.prototype;
    const was = P.fillText;
    w.__said = [] as { text: string; a: number }[];
    w.__unspy = () => (P.fillText = was);
    P.fillText = function (this: CanvasRenderingContext2D, text: string, ...rest: any[]) {
      // (Canvases that are not on the page: the world's own.)
      if (!this.canvas.isConnected) w.__said.push({ text, a: Math.sign(this.getTransform().a) });
      return (was as any).call(this, text, ...rest);
    };
  });
  const said = async (s: Side, to: () => Promise<void>) => {
    await page.evaluate(() => ((window as any).__said.length = 0));
    await to();
    const l = (await page.evaluate(() => (window as any).__said)) as { text: string; a: number }[];
    for (const t of l) expect(t.a, `"${t.text}", sitting on the ${s}`).toBe(s === 'left' ? -1 : 1);
    return l.map((t) => t.text).join('|');
  };
  const SIGN = /GENERAL STORE|HARDWARE|GROCERY|FEED & SEED|MERCANTILE/;
  try {
    // A town built with the child on the left; then the child moves over with it there, and back.
    await sit(page, 'left');
    const visit = (kind: string) => async () => {
      await page.evaluate((kind) => {
        const w = window as any;
        const f = w.__sights.find(kind, kind === 'town' ? 60000 : 0); // (this seed's first town is 70 km along)
        w.__rt.goTo(kind === 'town' ? f.plan.s0 - 60 : kind === 'railway' ? f.plan.rail.sa + 60 : f.plan.t.s0 - 60);
        w.__rt.run(90); // (a sight is built a moment after it is due)
      }, kind);
    };
    const town = await said('left', visit('town'));
    expect(town).toContain('Welcome to');
    expect(town).toMatch(SIGN);
    const over = await said('right', () => sit(page, 'right'));
    expect(over).toContain('Welcome to');
    expect(over).toMatch(SIGN);
    const back = await said('left', () => sit(page, 'left'));
    expect(back).toContain('Welcome to');
    // The trains' names (one canvas for them all, painted once: again here because the seat changes).
    await visit('railway')();
    expect(await said('right', () => sit(page, 'right'))).toContain('RAILWAY');
    expect(await said('left', () => sit(page, 'left'))).toContain('RAILWAY');
    // A tunnel's date stone.
    expect(await said('left', visit('tunnel'))).toMatch(/\b(18|19|20)\d\d\b/);
    // Gone from the world, gone from what is painted again.
    await page.evaluate(() => (window as any).__rt.goTo(300));
    await run(page, 120);
    expect(await said('right', () => sit(page, 'right'))).not.toContain('Welcome to');
  } finally {
    await page.evaluate(() => (window as any).__unspy());
  }
});

test('"hi" drawn in the fog reads "hi", from either side', async ({ trip: page }, info) => {
  test.skip(isTouchProject(info), 'the same on every device');
  for (const s of SIDES) {
    await sit(page, s);
    // (All fogged, and drawings planned until it is "hi": the h's stem first, the dot of the i last.)
    const [h, i] = await page.evaluate(() => {
      const g = (window as any).__rt.pass.glass;
      g.fogAt = () => 1;
      try {
        for (let n = 0; n < 200; n++) {
          const p = g.plan([700, 300]);
          if (p && g.lastDoodle === 'hi') return [p.pts[1], p.pts.at(-1)] as number[][];
        }
      } finally {
        delete g.fogAt;
      }
      throw new Error('never drew hi');
    });
    expect((await onScreen(page, h))[0], `h before i, sitting on the ${s}`).toBeLessThan((await onScreen(page, i))[0] - 5);
  }
});

test('the map turns with the view, and its words read', async ({ trip: page }, info) => {
  test.skip(isTouchProject(info), 'the same on every device');
  await start(page, 'ride');
  const ends: Record<string, { x: number; w: number }> = {};
  for (const s of SIDES) {
    await sit(page, s);
    ends[s] = await page.evaluate(async () => {
      const P = CanvasRenderingContext2D.prototype;
      const was = P.arc;
      let at = null as { x: number; w: number } | null;
      // (The halo round the car on the map: the widest round thing drawn.)
      let R = 0;
      P.arc = function (this: CanvasRenderingContext2D, x: number, y: number, r: number, ...rest: any[]) {
        if (this.canvas.isConnected && r > R && r !== 15) (R = r), (at = { x, w: this.canvas.clientWidth });
        return (was as any).call(this, x, y, r, ...rest);
      };
      dispatchEvent(new KeyboardEvent('keydown', { key: 'm' }));
      await new Promise((r) => setTimeout(r, 400));
      P.arc = was;
      dispatchEvent(new KeyboardEvent('keydown', { key: 'm' }));
      return at!;
    });
  }
  expect(Math.abs(ends.right.x / ends.right.w - 0.5)).toBeGreaterThan(0.05);
  expect(Math.abs(ends.left.x + ends.right.x - ends.right.w)).toBeLessThan(6);
});

test('the player\'s left hand on camera moves the left hand as the right does the right, and points where it points', async ({ trip: page }, info) => {
  test.skip(isTouchProject(info), 'the same on every device');
  // (Never a real camera: see roadtrip-camera.spec.ts.)
  await page.evaluate(() => {
    (window as any).__camDetector = { where: 'test', onresult: null, detect() {} };
    navigator.mediaDevices.getUserMedia = async () => {
      const c = document.createElement('canvas');
      c.getContext('2d')!.fillRect(0, 0, 9, 9);
      return (c as any).captureStream(0);
    };
  });
  try {
    await tap(page, page.locator('#start [data-cam="on"]'));
    await expect(page.locator('#start .rt-camnow')).toContainText('Hold it up');
    await start(page, 'ride');
    await page.evaluate(() => {
      const w = window as any;
      w.__cam.clock.now = () => w.__sideNow;
      w.__sideNow = 5e6;
      w.__rt.stop();
      w.__rt.run(60, 1 / 30);
    });
    /** An open hand held `x` across (0 the player's left .. 1 right), for `secs`; `wave` swings it. */
    const show = (left: boolean, x: number, secs: number, wave = false) =>
      page.evaluate(([left, x, secs, wave]) => {
        const w = window as any;
        const P: number[][] = [[0, 0]];
        // Wrist, thumb (toward the player's left on a right hand), and four straight fingers, up.
        for (const [bx, len] of [[-0.05, 0.05], [-0.027, 0.09], [-0.009, 0.095], [0.009, 0.09], [0.027, 0.08]] as const) for (let j = 0; j < 4; j++) P.push([bx * (j ? 1.05 + j * 0.05 : 1), bx === -0.05 ? 0.02 + j * 0.02 : len + j * 0.026]);
        const poses = new Set<string>();
        const n = Math.round(secs * 60);
        for (let i = 0; i < n; i++) {
          w.__sideNow += 1000 / 60;
          // (A wave from the elbow: leaning a little and going across together.)
          const lean = wave ? Math.sin((i / 60) * 14) * 0.09 : 0;
          const X = x + (wave ? Math.sin((i / 60) * 14) * 0.06 : 0);
          const pts = P.map(([a, b]) => [left ? -a : a, b]).map(([a, b]) => [a * Math.cos(lean) + b * Math.sin(lean), b * Math.cos(lean) - a * Math.sin(lean)]);
          if (i % 2 === 0)
            w.__camDetector.onresult(
              {
                landmarks: [pts.map(([a, b]) => ({ x: 1 - (X + (a - 0) * 1.2), y: 0.62 - b * 2, z: 0 }))],
                worldLandmarks: [pts.map(([a, b]) => ({ x: -a, y: -b, z: 0 }))],
                handedness: [[{ categoryName: left ? 'Left' : 'Right', score: 0.95 }]],
              },
              { t: w.__sideNow - 40 },
              12,
            );
          w.__rt.run(1, 1 / 60);
          if (w.__cam.cam.pose) poses.add(w.__cam.cam.pose);
        }
        return { u: w.__cam.menu.u as number, at: [...w.__rt.hand.tip] as number[], ch: Array.from(w.__rt.arm.motion.draw as Float32Array), poses: [...poses] };
      }, [left, x, secs, wave] as const);
    const got: Record<string, any> = {};
    for (const s of SIDES) {
      await sit(page, s);
      const left = s === 'left';
      // Held up in the middle (as if for the first time since the page loaded), then moved to the player's right.
      const from = 0.5;
      await page.evaluate(() => ((window as any).__cam.reader.cx = NaN));
      await show(left, from, 1.2);
      const a = await show(left, from, 0.4);
      await show(left, from + 0.06, 1);
      const b = await show(left, from + 0.06, 0.4);
      const [xa] = await onScreen(page, a.at);
      const [xb] = await onScreen(page, b.at);
      expect(xb - xa, `moved to the right, sitting on the ${s}`).toBeGreaterThan(30);
      const w = await show(left, from, 2.2, true);
      expect(w.poses, `a wave, sitting on the ${s}`).toContain('wave');
      got[s] = a;
      // With the menu open the hand points at the screen itself: right is right from either seat.
      await page.evaluate(() => (window as any).__cam.menu.act('open'));
      const m0 = (await show(left, from, 0.8)).u;
      const m1 = (await show(left, from + 0.06, 0.8)).u;
      await page.evaluate(() => (window as any).__cam.menu.act('close'));
      expect(m1 - m0, `the menu's pointer, sitting on the ${s}`).toBeGreaterThan(0.1);
      // Out of sight, so the other hand starts afresh.
      await page.evaluate(() => {
        const w = window as any;
        for (let i = 0; i < 120; i++) (w.__sideNow += 1000 / 60), i % 2 || w.__camDetector.onresult({ landmarks: [], worldLandmarks: [], handedness: [] }, { t: w.__sideNow - 40 }, 12), w.__rt.run(1, 1 / 60);
      });
    }
    // The left hand on the left holds the child's as the right hand does on the right: every joint of it.
    expect(Math.abs(got.left.at[0] - got.right.at[0]), 'and is as easily reached with').toBeLessThan(12);
    got.right.ch.forEach((v: number, i: number) => expect(Math.abs(v - got.left.ch[i]), `joint ${i}`).toBeLessThan(0.12));
  } finally {
    await page.evaluate(() => {
      const w = window as any;
      document.querySelector<HTMLButtonElement>('#start [data-cam="off"]')!.click();
      if (w.__cam) w.__cam.clock.now = () => performance.now();
    });
  }
});

test('sounds with a place change ears on the left; speech does not, and nothing goes quiet in one ear', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every device');
  // (The one test with the sound on: headless, so nothing is heard.)
  await page.goto(`/roadtrip.html?sound&${QUERY}&side=left`);
  await page.waitForSelector('#ride');
  await worldReady(page);
  await start(page, 'ride');
  await page.waitForFunction(() => !!(window as any).__rt.audio.radioRig());
  const heard = (bus: string, pan: number | null) =>
    page.evaluate(async ([bus, pan]) => {
      const a = (window as any).__rt.audio;
      a.setVolumes({ master: 1, music: 0.8, ambience: 0.8 });
      const ctx = a.ctx as AudioContext;
      const F = 4600;
      const split = ctx.createChannelSplitter(2);
      a.master.connect(split);
      const an = [0, 1].map((c) => {
        const n = ctx.createAnalyser();
        n.fftSize = 2048;
        n.smoothingTimeConstant = 0;
        split.connect(n, c);
        return n;
      });
      const o = ctx.createOscillator();
      o.frequency.value = F;
      const p = pan === null ? null : ctx.createStereoPanner();
      if (p) p.pan.value = pan as number;
      const to = bus === 'speech' ? a.radioRig().out : a[bus as string];
      (p ? o.connect(p) : o).connect(to);
      o.start();
      await new Promise((r) => setTimeout(r, 350));
      const db = an.map((n) => {
        const d = new Float32Array(n.frequencyBinCount);
        n.getFloatFrequencyData(d);
        const k = Math.round((F / ctx.sampleRate) * n.fftSize);
        return Math.max(...d.slice(k - 1, k + 2));
      });
      o.stop();
      a.master.disconnect(split);
      await new Promise((r) => setTimeout(r, 50));
      return db[1] - db[0];
    }, [bus, pan] as const);
  // (The page loaded on the left, then the seats changed while it plays.)
  for (const s of ['left', 'right'] as const) {
    await sit(page, s);
    const way = s === 'left' ? -1 : 1;
    for (const bus of ['sfxBus', 'dryBus', 'musicBus']) expect((await heard(bus, 1)) * way, `${bus}, panned right, sitting on the ${s}: right over left, dB`).toBeGreaterThan(6);
    // (The road's own sounds can only fill the quiet ear, for a moment: listen again if they did.)
    await expect.poll(() => heard('speech', 1), { message: 'speech stays where it is', timeout: limit(8000) }).toBeGreaterThan(20);
    expect(Math.abs(await heard('dryBus', null)), 'a sound with one channel: both ears').toBeLessThan(1);
  }
  await sit(page, 'left');
  await expect.poll(() => heard('dryBus', 1), { message: 'and back', timeout: limit(8000) }).toBeLessThan(-20);
});

test('the world is the same from either side, and there is as much in it to touch', async ({ browser }, info) => {
  test.skip(isTouchProject(info), 'the same on every device');
  test.setTimeout(limit(180_000));
  const play = async (s: Side) => {
    const ctx = await browser.newContext(info.project.use as any);
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      let s = 12345;
      Math.random = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
    });
    await openRoadTrip(page, `${QUERY}&side=${s}`);
    await worldReady(page);
    await start(page, 'ride');
    const out = await page.evaluate(() => {
      const w = window as any;
      const R = w.__rt.route;
      const world = JSON.stringify([R.stretches.slice(0, 12), R.poles.slice(0, 200), R.crossings.slice(0, 20)]);
      const s0 = w.__rt.drive.s;
      w.__rt.run(1800);
      return { world, went: w.__rt.drive.s - s0, score: w.__rt.hand.score };
    });
    await ctx.close();
    return out;
  };
  const [r, l] = await Promise.all(SIDES.map(play));
  // (The car itself is in the other lane: roadtrip-lane.spec.ts.)
  expect(l.world === r.world, 'the same world').toBe(true);
  expect(Math.abs(l.went / r.went - 1), 'as far along it').toBeLessThan(0.15);
  expect(r.score).toBeGreaterThan(20);
  expect(l.score / r.score, 'the points from half a minute on either side').toBeGreaterThan(0.6);
});
