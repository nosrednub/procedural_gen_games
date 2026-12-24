// Things held out of the window (hold.ts, held.ts): choosing them, the hand round them, the wind on them, the window.
import { test, expect, openRoadTrip, worldReady, start, tap, limit, isTouchProject, watchErrors, QUERY } from './helpers';
import type { Page } from '@playwright/test';

const pick = (page: Page, id: string) => page.evaluate((k) => document.querySelector<HTMLButtonElement>(`[data-look="hold:${k}"]`)!.click(), id);
/** The shared trip, riding along with a thing in the hand (nothing resting, no glance down, the window down). */
async function ride(page: Page, id: string, mode: 'ride' | 'play' = 'ride') {
  // (The test before may have told the arm of another window than the car's, a shut one.)
  await page.evaluate(() => (window as any).__hand.env(null));
  await pick(page, id);
  await page.waitForFunction((id) => (window as any).__rt.hold.held?.want === id, id, { timeout: limit(30_000) });
  await start(page, mode);
  await page.evaluate(() => {
    const w = window as any;
    w.__head.head.lookUntil = -1;
    w.__head.head.lookNext = w.__head.head.lastT + 900;
    w.__hand.rest(false);
    w.__hand.tip([760, 300]);
    w.__rt.run(150);
    // (The test before may have left the car standing, for hours of its time: only a jump along the road lets it go. So
    // does one past a red light, a level crossing or road works, where the car is right to be slow.)
    for (let go = 0; go < 6 && w.__rt.drive.v < 15; go++) {
      if (go || w.__rt.drive.v < 1) w.__rt.jump(w.__rt.drive.s + 300);
      for (let i = 0; i < 40 && w.__rt.drive.v < 15; i++) w.__rt.run(30);
    }
  });
}
/** Runs `n` frames and says how the thing is. */
const go = (page: Page, n: number, dt = 1 / 60) =>
  page.evaluate(([n, dt]) => {
    const w = window as any;
    w.__rt.run(n, dt);
    return { ...w.__rt.hold.held.state, v: w.__rt.drive.v, window: w.__rt.env.window };
  }, [n, dt] as const);

test('chosen by key, card, menu and address; remembered; its files fetched only then', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every screen (the button under a thumb has its own test)');
  test.setTimeout(limit(150_000));
  const errors = watchErrors(page);
  await openRoadTrip(page, `${QUERY}&hold=nonsense`);
  await worldReady(page);
  const held = () => page.evaluate(() => (window as any).__rt.hold.held?.have ?? null);
  const fetched = () => page.evaluate(() => performance.getEntriesByType('resource').filter((r) => /\/held/.test(r.name)).length);
  expect([await held(), await fetched()], 'nothing of it is fetched for an empty hand').toEqual([null, 0]);
  await start(page, 'ride');
  await page.keyboard.press('g');
  await page.waitForFunction(() => (window as any).__rt.hold.held?.want === 'pinwheel');
  expect(await fetched()).toBeGreaterThan(0);
  expect(await held(), 'it has to be fetched from its place first').toBe('');
  expect((await go(page, 260)).have).toBe('pinwheel');
  // The menu's row says what it is, and goes on to the next.
  const row = page.locator('.rtui-quick button', { hasText: 'In the hand' });
  // (The corner button opens it on a touch layout.)
  await page.evaluate(() => (document.body.classList.add('touch'), document.querySelector<HTMLElement>('.rtui-corner')!.click()));
  await expect(row).toHaveText('In the hand: Pinwheel');
  await row.evaluate((b: HTMLElement) => b.click());
  await expect(row).not.toHaveText('In the hand: Pinwheel');
  await page.evaluate(() => document.querySelector('.rtui-quick')!.classList.remove('open'));
  // Round to an empty hand, which costs nothing again.
  const all = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-look^="hold:"]')].map((b) => b.dataset.look!.slice(5)));
  for (let i = 0; i < all.length && (await page.evaluate(() => (window as any).__rt.hold.held.want)) !== ''; i++) await page.keyboard.press('g');
  await go(page, 300);
  expect(await page.evaluate(() => [(window as any).__rt.arm.grip, (window as any).__rt.env.windowWait])).toEqual([null, false]);
  // On the card it is in the hand at once; the next visit has it still; the address wins over that.
  await page.keyboard.press('Escape');
  await pick(page, 'pinwheel');
  expect(await held()).toBe('pinwheel');
  await openRoadTrip(page, QUERY);
  await worldReady(page);
  await page.waitForFunction(() => (window as any).__rt.hold.held?.have === 'pinwheel');
  await expect(page.locator('[data-look="hold:pinwheel"]')).toHaveAttribute('aria-pressed', 'true');
  errors.check();
});

test('a button for a thumb: there while riding, big enough, goes to the next thing', async ({ trip: page }, info) => {
  test.skip(!isTouchProject(info), 'touch screens');
  const b = page.locator('#rt-hold');
  await expect(b).toBeHidden();
  await start(page, 'ride');
  await page.evaluate(() => document.body.classList.add('touch'));
  await expect(b).toBeVisible();
  const q = await b.evaluate((e) => {
    const r = e.getBoundingClientRect();
    return { w: r.width, h: r.height, on: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('#rt-hold') === e };
  });
  expect(Math.min(q.w, q.h)).toBeGreaterThanOrEqual(44);
  expect(q.on, 'nothing lies over it').toBe(true);
  await tap(page, b);
  await page.waitForFunction(() => (window as any).__rt.hold.held?.want === 'pinwheel', null, { timeout: limit(30_000) });
});

test('with an empty hand the arm moves just as if there were nothing to hold', async ({ browser }, info) => {
  test.skip(isTouchProject(info), 'the same on every screen');
  test.setTimeout(limit(200_000));
  // The same drive twice: once nothing was ever chosen, once a thing was, and was put away on the card.
  const run = async (chosen: boolean) => {
    const page = await (await browser.newContext()).newPage();
    await openRoadTrip(page, `${QUERY}${chosen ? '&hold=pinwheel' : ''}`);
    await worldReady(page);
    if (chosen) {
      await page.waitForFunction(() => (window as any).__rt.hold.held?.have === 'pinwheel', null, { polling: 100 });
      await pick(page, '');
    }
    await page.evaluate(() => document.querySelector<HTMLButtonElement>('#ride')!.click());
    const r = await page.evaluate(() => {
      const { arm, run } = (window as any).__rt;
      // (The fingers it closed round it on the card have opened by now.)
      run(120);
      const out: number[][] = [];
      for (let i = 0; i < 12; i++) {
        run(30);
        out.push([...arm.W.toArray(), ...arm.handQ.toArray(), ...arm.bones[8].matrix.elements.slice(12, 15)]);
      }
      return { out, grip: arm.grip };
    });
    await page.context().close();
    return r;
  };
  const a = await run(false);
  const b = await run(true);
  expect([a.grip, b.grip]).toEqual([null, null]);
  // (Not to the last digit: the fidgets are drawn by lot, and on the card the hand had moved. A hand closed or turned is 7 cm off.)
  a.out.forEach((f, i) => f.forEach((v, k) => expect(Math.abs(v - b.out[i][k]), `half second ${i}`).toBeLessThan(0.03)));
});

test('the pinwheel turns as the air that meets it: with the car, less edge on, and rocks to a stop', async ({ trip: page }) => {
  test.setTimeout(limit(90_000));
  await ride(page, 'pinwheel', 'play');
  const fast = await go(page, 60);
  expect(fast.v).toBeGreaterThan(10);
  expect(fast.thing.spin, 'it whirrs').toBeGreaterThan(60);
  expect(fast.thing.blur, 'and the vanes run together').toBe(1);
  expect(fast.sound.level).toBeGreaterThan(0.4);
  // The palm turned to the wind turns the wheel edge on.
  await page.evaluate(() => dispatchEvent(new KeyboardEvent('keydown', { key: 'f' })));
  const edge = await go(page, 180);
  await page.evaluate(() => dispatchEvent(new KeyboardEvent('keyup', { key: 'f' })));
  expect(Math.abs(edge.thing.spin)).toBeLessThan(0.45 * fast.thing.spin);
  // A post ticks against it: it is held up a moment.
  await go(page, 180);
  const [was, is, ticks] = await page.evaluate(() => {
    const { held } = (window as any).__rt.hold;
    const a = held.state.thing.spin;
    held.touched('wood');
    (window as any).__rt.run(1);
    return [a, held.state.thing.spin, held.state.sound.heard.tick];
  });
  expect(is).toBeLessThan(0.75 * was);
  expect(ticks).toBeGreaterThan(0);
  // The car slows: so does the wheel, in step with it, and it is still at the end.
  const slow = await page.evaluate(() => {
    const rt = (window as any).__rt;
    rt.stop(22);
    const out: number[][] = [];
    for (let i = 0; i < 40; i++) {
      rt.run(30);
      out.push([rt.drive.v, rt.hold.held.state.thing.spin]);
    }
    return out;
  });
  const half = slow.find(([v]) => v < 0.55 * fast.v)!;
  expect(half[1]).toBeGreaterThan(0.25 * fast.thing.spin);
  expect(half[1]).toBeLessThan(0.75 * fast.thing.spin);
  // (Coming to rest it goes back a little, the heavy vane down.)
  expect(Math.min(...slow.map(([, w]) => w)), 'a little rock back').toBeLessThan(-0.05);
  expect(Math.abs(slow.at(-1)![1])).toBeLessThan(1.5);
});

test('the hand stays closed round the stick, whatever it does and however far it reaches', async ({ trip: page }) => {
  test.setTimeout(limit(90_000));
  await ride(page, 'pinwheel');
  const worst = await page.evaluate(() => {
    const { arm, hold, run } = (window as any).__rt;
    const hand = (window as any).__hand;
    let far = 0;
    let near = 9;
    let off = 0;
    const P = arm.W.clone(), Q = P.clone(), O = P.clone(), U = P.clone(), G = P.clone();
    const look = (n: number) => {
      for (let i = 0; i < n; i++) {
        run(1);
        const m = hold.held.mount;
        O.setFromMatrixPosition(m);
        m.extractBasis(P, U, Q);
        // Where the stick crosses the palm, seen from the wrist: always the same place in the hand.
        G.copy(O).sub(arm.W).applyQuaternion(arm.handQ.clone().invert());
        off = Math.max(off, Math.hypot(G.x - 0.056, G.y + 0.025, G.z));
        for (let b = 6; b < 18; b++) {
          // (The middle of each of the four fingers' twelve bones: hand3d-mesh.ts B_FINGER.)
          const e = arm.bones[b].matrix.elements;
          P.set(e[12] + e[0] * 0.012, e[13] + e[1] * 0.012, e[14] + e[2] * 0.012).sub(O);
          const d = P.addScaledVector(U, -P.dot(U)).length();
          far = Math.max(far, d);
          near = Math.min(near, d);
        }
      }
    };
    for (const tip of [[470, 110], [760, 60], [1060, 120], [1080, 360], [760, 380], [430, 370], [640, 240]]) {
      hand.tip(tip);
      look(40);
    }
    for (const pose of ['point', 'palmUp', 'wave', 'fist', 'open', 'pinch']) {
      hand.force({ pose, strength: 1 });
      look(40);
    }
    hand.release();
    for (const k of ['hang', 'top']) {
      hand.rest(k);
      look(90);
    }
    return { far, near, off };
  });
  expect(worst.off, 'the stick never slides in the palm').toBeLessThan(0.002);
  expect(worst.far, 'every finger is round it').toBeLessThan(0.024);
  expect(worst.near, 'and not through it').toBeGreaterThan(0.006);
});

for (const id of ['pinwheel', 'ribbon', 'bubbles'])
  test(`the window going up: the ${id} comes in first, and is fetched again when it is down`, async ({ trip: page }) => {
    test.setTimeout(limit(90_000));
    await ride(page, id);
    const r = await page.evaluate(() => {
      const w = window as any;
      const rt = w.__rt;
      w.__hand.tip(null);
      const h = rt.hold.held;
      let through = 0;
      const go = (n: number) => {
        for (let i = 0; i < n; i++) {
          rt.run(1);
          const s = h.state;
          // (Any glass showing while any of it is out past the pane.)
          if (s.have && rt.env.window > 0.02 && s.bounds.some((p: number[]) => p[2] > 0.86)) through++;
          const p: number[] = s.thing?.points ?? [];
          if (s.have && rt.env.window > 0.02) for (let k = 2; k < p.length; k += 3) if (p[k] > 0.872) through++;
        }
      };
      rt.env.windowUser = 1;
      go(420);
      const up = { window: rt.env.window, have: h.have };
      rt.env.windowUser = 0;
      go(600);
      return { through, up, down: { window: rt.env.window, have: h.have } };
    });
    expect(r).toEqual({ through: 0, up: { window: 1, have: '' }, down: { window: 0, have: id } });
  });

test('the same at 30 and 120 frames a second, and a long pause upsets nothing', async ({ trip: page }) => {
  test.setTimeout(limit(90_000));
  await ride(page, 'pinwheel');
  // (A chime or a post touched in one of the two and not the other would hold it up.)
  await page.evaluate(() => ((window as any).__rt.hold.held.touched = () => {}));
  // (From rest, a quarter of a second: how fast it gathers speed.)
  const up = async (n: number, dt: number) => {
    await page.evaluate(() => {
      const h = (window as any).__rt.hold.held;
      h.things.get('pinwheel').spin = 0;
      // (The same moment of the gusts for both.)
      h.t = 10;
      h.lag = 0;
    });
    return (await go(page, n, dt)).thing.spin;
  };
  const a = await up(8, 1 / 30);
  const b = await up(32, 1 / 120);
  expect(a).toBeGreaterThan(30);
  expect(Math.abs(a - b) / a).toBeLessThan(0.15);
  const c = (await go(page, 3, 5)).thing.spin;
  expect(Number.isFinite(c) && Math.abs(c) < 130).toBe(true);
  await page.evaluate(() => delete (window as any).__rt.hold.held.touched);
});

test('seen from outside too: it stands in the window, the glass up to it, and is in the hand again after', async ({ trip: page }) => {
  test.setTimeout(limit(120_000));
  await ride(page, 'pinwheel');
  const r = await page.evaluate(() => {
    const rt = (window as any).__rt;
    const key = () => dispatchEvent(new KeyboardEvent('keydown', { key: 'o' }));
    key();
    rt.run(200);
    rt.step(2);
    const h = rt.hold.held;
    const out = { clip: h.clip, stop: rt.outside.stop, z: h.state.bounds[0][2], spin: h.state.thing.spin };
    const mesh = h.arm.root.children.find((c: any) => c.userData.alone);
    // (What the picture loses without it.)
    const cv = document.querySelector<HTMLCanvasElement>('#view')!;
    const c = document.createElement('canvas');
    (c.width = cv.width), (c.height = cv.height);
    const g = c.getContext('2d', { willReadFrequently: true })!;
    const shot = () => (rt.step(1, 1e-6), g.drawImage(cv, 0, 0), g.getImageData(0, 0, c.width, c.height).data);
    const a = shot();
    mesh.visible = false;
    const b = shot();
    mesh.visible = true;
    const back = shot();
    // (Gone without it and there again with it; little is enough, it may be night. The grass moves too, but does not come back.)
    const d = (p: Uint8ClampedArray, q: Uint8ClampedArray, i: number) => Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]);
    let n = 0;
    for (let i = 0; i < a.length; i += 4) if (d(a, back, i) < 6 && d(a, b, i) > 15) n++;
    const seen = (n / (c.width * c.height)) * 1e6;
    key();
    rt.run(240);
    rt.step(2);
    return { ...out, seen, after: [h.clip, h.have, rt.outside.active] };
  });
  expect(r.clip).toBe(1);
  expect(r.stop).toBeLessThan(1);
  expect(r.z, 'out past the car').toBeGreaterThan(0.98);
  expect(r.spin).toBeGreaterThan(20);
  expect(r.seen, 'of a million parts of the picture').toBeGreaterThan(80);
  expect(r.after).toEqual([0, 'pinwheel', false]);
});

test('on the moon no wind turns it, a flick of the hand does, and it goes on turning', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every screen');
  test.setTimeout(limit(120_000));
  await openRoadTrip(page, 'seed=744106&manual&trip=moon&hold=pinwheel&side=left');
  await worldReady(page);
  await start(page, 'ride');
  await page.waitForFunction(() => (window as any).__rt.hold.held?.have === 'pinwheel');
  await page.evaluate(() => {
    const w = window as any;
    w.__rt.goTo(1500);
    w.__hand.rest(false);
    w.__hand.tip([760, 300]);
    w.__rt.run(240);
    // (Whatever turn it still has from the air it left.)
    w.__rt.hold.held.things.get('pinwheel').spin = 0;
  });
  const still = await go(page, 240);
  expect(still.v).toBeGreaterThan(5);
  expect(Math.abs(still.thing.spin), 'it only rocks').toBeLessThan(7);
  const spun = await page.evaluate(() => {
    const w = window as any;
    w.__hand.force({ pose: 'wave', strength: 1 });
    w.__rt.run(60);
    w.__hand.release();
    w.__hand.tip([760, 300]);
    w.__rt.run(20);
    const a = Math.abs(w.__rt.hold.held.state.thing.spin);
    w.__rt.run(120);
    return [a, Math.abs(w.__rt.hold.held.state.thing.spin)];
  });
  expect(spun[0], 'waved about, it turns').toBeGreaterThan(12);
  expect(spun[1], 'and coasts').toBeGreaterThan(0.5 * spun[0]);
});

test('the ribbon streams back along the car, ripples, never stretches, and hangs down when the car stands', async ({ trip: page }) => {
  test.setTimeout(limit(120_000));
  await ride(page, 'ribbon', 'play');
  const r = await page.evaluate(() => {
    const rt = (window as any).__rt;
    const h = rt.hold.held;
    const out = { ends: [] as number[][], stretch: 0, long: h.state.thing.long, snaps: 0, level: 0, rest: [] as number[][] };
    const look = (n: number, to?: number[][]) => {
      for (let i = 0; i < n; i++) {
        rt.run(1);
        const s = h.state.thing;
        out.stretch = Math.max(out.stretch, s.most / s.least - 1);
        to?.push(s.end);
      }
    };
    look(150, out.ends);
    out.snaps = h.state.sound.heard.snap;
    out.level = h.state.sound.level;
    // Rustling through leaves shakes it.
    h.touched('leaf');
    rt.run(1);
    const stir = h.state.thing.stir;
    // A pause of minutes, then as if nothing had been.
    rt.run(3, 100);
    look(60);
    rt.stop(22);
    look(700);
    look(120, out.rest);
    return { ...out, stir, rustle: h.state.sound.heard.rustle };
  });
  expect(r.stretch).toBeLessThan(0.001);
  expect(r.long).toBeCloseTo(0.66, 2);
  for (const [x] of r.ends) expect(x, 'it trails behind the hand').toBeLessThan(-0.5);
  const ys = r.ends.map((e) => e[1]);
  expect(Math.max(...ys) - Math.min(...ys), 'its end goes up and down').toBeGreaterThan(0.04);
  expect(r.level).toBeGreaterThan(0.2);
  expect([r.stir > 0.8, r.rustle > 0]).toEqual([true, true]);
  for (const [x, y] of r.rest) {
    expect(y, 'limp').toBeLessThan(-0.55);
    expect(Math.abs(x)).toBeLessThan(0.2);
  }
});

test('the ribbon is the same at 30 and 120 frames a second', async ({ trip: page }) => {
  await ride(page, 'ribbon');
  // (Let go from hanging, how far back it has blown soon after.)
  const back = async (n: number, dt: number) => {
    await page.evaluate(() => {
      const h = (window as any).__rt.hold.held;
      const r = h.things.get('ribbon');
      r.reset(h);
      r.speed = 17;
      r.wave = 0;
      h.t = 10;
      h.lag = 0;
    });
    return (await go(page, n, dt)).thing.end as number[];
  };
  const a = await back(3, 1 / 30);
  const b = await back(12, 1 / 120);
  expect(a[0], 'on its way back').toBeLessThan(-0.3);
  expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), 'the two ends (m)').toBeLessThan(0.12);
});

test('under the sea the ribbon goes slowly with the current; on the moon it hangs, and follows only the hand', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every screen');
  test.setTimeout(limit(200_000));
  const at = async (trip: string) => {
    await openRoadTrip(page, `seed=744106&manual&trip=${trip}&hold=ribbon&side=left`);
    await worldReady(page);
    await start(page, 'ride');
    await page.waitForFunction(() => (window as any).__rt.hold.held?.have === 'ribbon', null, { polling: 100 });
    return page.evaluate(() => {
      const w = window as any;
      w.__rt.goTo(1500);
      w.__hand.rest(false);
      w.__hand.tip([760, 300]);
      w.__rt.run(400);
      const m = [0, 0, 0];
      const quick: number[] = [];
      let was: number[] | null = null;
      for (let i = 0; i < 300; i++) {
        w.__rt.run(1);
        const e = w.__rt.hold.held.state.thing.end;
        e.forEach((v: number, k: number) => (m[k] += v / 300));
        if (was) quick.push(60 * Math.hypot(e[0] - was[0], e[1] - was[1], e[2] - was[2]));
        was = e;
      }
      return { m, quick: quick.sort((a, b) => a - b)[150], v: w.__rt.drive.v };
    });
  };
  const sea = await at('sea');
  expect(sea.m[0], 'back along the car').toBeLessThan(-0.35);
  // (How fast its end mostly goes, m/s: in the open air 3.)
  expect(sea.quick, 'softly').toBeLessThan(1);
  const moon = await at('moon');
  expect(moon.v).toBeGreaterThan(5);
  expect(Math.abs(moon.m[0]), 'no wind to stream it').toBeLessThan(0.2);
  expect(moon.m[1], 'it hangs, lightly').toBeLessThan(-0.1);
  expect(moon.quick, 'and hardly moves with a hand that rests').toBeLessThan(1);
});

const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

test('bubbles: little ones fast, big ones slow, never too many, and every one comes to an end', async ({ trip: page }) => {
  test.setTimeout(limit(120_000));
  await ride(page, 'bubbles');
  const r = await page.evaluate(() => {
    const rt = (window as any).__rt;
    const h = rt.hold.held;
    const th = h.things.get('bubbles');
    const mid = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1];
    const watch = (n: number) => {
      const size: number[] = [];
      let most = 0, back = 0, made = th.made;
      for (let i = 0; i < n; i++) {
        rt.run(1);
        const s = th.state;
        most = Math.max(most, s.each.length);
        if (s.made > made) size.push(s.size);
        made = s.made;
        for (const b of s.each) if (b[7] > 0.4 && b[3] < 0) back++;
      }
      return { size: mid(size), n: size.length, most, back };
    };
    th.dip(h);
    // (No hedge along the way.)
    h.touched = () => {};
    const fast = watch(480);
    delete h.touched;
    // What the hand brushes goes on back through them.
    const touch = th.ends.touch;
    h.touched('tap');
    rt.run(40);
    const popped = th.ends.touch - touch;
    rt.stop(22);
    while (rt.drive.v > 6) rt.run(5);
    const slow = watch(120);
    // Put away: those in the air go on by themselves until they have ended, and then nothing of it runs.
    h.want = '';
    rt.run(170);
    const st = th.state;
    const later = { have: h.have, left: th.left };
    rt.run(900);
    return { fast, slow, popped, later, st, made: th.made, ends: { ...th.ends }, left: th.left, grip: rt.arm.grip };
  });
  expect(r.fast.n, 'one after another').toBeGreaterThan(16);
  expect(r.slow.n).toBeGreaterThan(0);
  // (Only a few, each its own size: the least of them is still a quarter bigger than most of the fast ones.)
  expect(r.slow.size, 'bigger in a light wind').toBeGreaterThan(1.2 * r.fast.size);
  expect(Math.max(r.fast.most, r.slow.most)).toBeLessThanOrEqual(40);
  expect(r.fast.back, 'away behind').toBeGreaterThan(100);
  expect(r.popped, 'on the wire').toBeGreaterThan(0);
  expect(r.made).toBe(sum(r.ends));
  expect([r.left, r.grip]).toEqual([false, null]);
});

test('bubbles in the air when the ride is left with an empty hand are not in the next one', async ({ trip: page }) => {
  await ride(page, 'bubbles');
  // (Until one is in the air: a tree close by takes them all now and then.)
  await page.evaluate(() => {
    const rt = (window as any).__rt;
    for (let i = 0; i < 900 && !rt.hold.held.things.get('bubbles').left; i++) rt.run(1);
  });
  await pick(page, '');
  const seen = () =>
    page.evaluate(() => {
      const { held } = (window as any).__rt.hold;
      const th = held.things.get('bubbles');
      return { some: th.state.each.length > 0, drawn: th.loose.visible, grip: !!(window as any).__rt.arm.grip };
    });
  expect(await seen()).toEqual({ some: true, drawn: true, grip: true });
  await page.keyboard.press('Escape');
  await start(page, 'ride');
  await page.evaluate(() => (window as any).__rt.step(3));
  expect(await seen()).toEqual({ some: false, drawn: false, grip: false });
});

test('the wand is dipped again when its soap is gone, in the pot in the door, and goes on', async ({ trip: page }) => {
  test.setTimeout(limit(90_000));
  await ride(page, 'bubbles');
  const r = await page.evaluate(() => {
    const rt = (window as any).__rt;
    const h = rt.hold.held;
    const th = h.things.get('bubbles');
    const pot = th.stays.matrix.elements;
    th.soap = 1e-4;
    const dips = h.state.sound.heard.dip ?? 0;
    let near = 9, down = 1, wait = 0;
    const seen = new Set<string>();
    for (let i = 0; i < 700 && !(seen.has('swap') && h.phase === 'rest'); i++) {
      rt.run(1);
      seen.add(h.phase);
      if (th.dry) wait++;
      // (The ring's middle, from the pot's.)
      const m = h.mount.elements;
      const d = Math.hypot(m[12] + m[4] * 0.158 - pot[12], m[13] + m[5] * 0.158 - pot[13], m[14] + m[6] * 0.158 - pot[14]);
      if (d < near) (near = d), (down = m[5]);
    }
    const made = th.made;
    // (Two or more in the first two seconds, by how the air comes past the hand: the third a little later.)
    for (let i = 0; i < 300 && th.made - made < 3; i++) rt.run(1);
    return { near, down, wait, seen: [...seen], soap: th.soap, have: h.have, more: th.made - made, heard: h.state.sound.heard.dip - dips };
  });
  expect(r.near, 'right down in it').toBeLessThan(0.05);
  expect(r.down, 'ring first').toBeLessThan(-0.8);
  expect(r.seen).toEqual(expect.arrayContaining(['in', 'down', 'swap', 'up', 'out', 'rest']));
  expect(r.wait, 'soon (frames)').toBeLessThan(600);
  expect(r.soap).toBeGreaterThan(0.8);
  expect([r.have, r.more > 2, r.heard]).toEqual(['bubbles', true, 1]);
});

test('bubbles are the same at 30 and 120 frames a second, and none goes through glass or door', async ({ trip: page }) => {
  test.setTimeout(limit(90_000));
  await ride(page, 'bubbles');
  await page.evaluate(() => ((window as any).__rt.hold.held.touched = () => {}));
  const blown = async (n: number, dt: number) => {
    await page.evaluate(() => {
      const h = (window as any).__rt.hold.held;
      const th = h.things.get('bubbles');
      th.clear();
      th.reset(h);
      th.lot = 7;
      h.t = 10;
      h.lag = 0;
    });
    const { thing } = await go(page, n, dt);
    return [thing.made, thing.each.reduce((a: number, b: number[]) => a + b[0], 0) / thing.each.length, thing.ends.touch];
  };
  const a = await blown(60, 1 / 30);
  const b = await blown(240, 1 / 120);
  expect(a[0]).toBeGreaterThan(5);
  expect(Math.abs(a[0] - b[0])).toBeLessThanOrEqual(2);
  expect(Math.abs(a[1] - b[1]), 'how far back they are (m)').toBeLessThan(0.5);
  expect([a[2], b[2]], 'none bursts on a thing that is not there').toEqual([0, 0]);
  const at = await page.evaluate(() => {
    delete (window as any).__rt.hold.held.touched;
    const { hold, env } = (window as any).__rt;
    const h = hold.held;
    const open = h.blocks(-0.2, 1.3, 0.85, 0.89, 0.02);
    const door = h.blocks(-0.5, 0.8, 0.8, 0.85, 0.02);
    const roof = h.blocks(-0.5, 1.6, 0.6, 0.61, 0.02);
    const was = env.window;
    env.window = 1;
    const glass = h.blocks(-0.2, 1.3, 0.85, 0.89, 0.02);
    env.window = was;
    return { open, door, roof, glass };
  });
  expect(at).toEqual({ open: false, door: true, roof: true, glass: true });
});

test('under the sea bubbles rise; on the moon they come off by the hand alone and float along with the car', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every screen');
  test.setTimeout(limit(200_000));
  const at = async (trip: string) => {
    await openRoadTrip(page, `seed=744106&manual&trip=${trip}&hold=bubbles`);
    await worldReady(page);
    await start(page, 'ride');
    await page.waitForFunction(() => (window as any).__rt.hold.held?.have === 'bubbles', null, { polling: 100 });
    return page.evaluate(() => {
      const w = window as any;
      const th = w.__rt.hold.held.things.get('bubbles');
      w.__rt.goTo(1500);
      w.__hand.rest(false);
      w.__hand.tip([760, 300]);
      w.__rt.run(300);
      th.clear();
      if (w.__rt.hold.held.thick <= 0) w.__hand.force({ pose: 'wave', strength: 1 });
      const old: number[][] = [];
      for (let i = 0; i < 300; i++) {
        w.__rt.run(1);
        for (const b of th.state.each) if (b[7] > 0.8 && !b[9]) old.push(b);
      }
      const mean = (k: number) => old.reduce((a, b) => a + b[k], 0) / old.length;
      return { n: old.length, vx: mean(3), vy: mean(4), v: w.__rt.drive.v };
    });
  };
  const sea = await at('sea');
  expect(sea.n).toBeGreaterThan(20);
  expect(sea.vy, 'up (m/s)').toBeGreaterThan(0.35);
  const moon = await at('moon');
  expect(moon.n).toBeGreaterThan(20);
  expect(moon.v).toBeGreaterThan(5);
  expect(Math.abs(moon.vx), 'nothing holds them back').toBeLessThan(1);
  expect(Math.abs(moon.vy)).toBeLessThan(0.7);
});
