// Road Trip's frame budget: what a frame draws, how long the script's parts of it take, how the land is
// built (a step at a time, never a whole tile at once), and the frame governor (quality.ts) settling
// without pumping. Software WebGL draws slowly, so nothing here times the drawing itself: the counts
// are exact, the script's own times are generous (limit(): three times as long on GitHub's runners).
import type { Page } from '@playwright/test';
import { test, expect, openRoadTrip, worldReady, isTouchProject, limit } from './helpers';

/** At a fixed place, driven a moment, with everything around built. */
async function settleAt(page: Page, s: number) {
  await page.evaluate((s) => {
    const rt = (window as any).__rt;
    rt.goTo(s);
    rt.buildAll();
    rt.run(30, 1 / 30);
    rt.buildAll();
    rt.step(1, 1 / 30);
  }, s);
}

/** One measured frame's draw calls and triangles, by pass. */
async function drawn(page: Page) {
  return page.evaluate(() => {
    const rt = (window as any).__rt;
    rt.perf.reset();
    rt.step(1, 1 / 30);
    const r = rt.perf.report();
    let calls = 0;
    let tris = 0;
    for (const k in r.draws) (calls += r.draws[k].calls), (tris += r.draws[k].tris);
    return { calls, tris, byPass: r.draws, info: rt.pass.rendererInfo() };
  });
}

test('a frame stays within its draw calls and triangles, and the script within its time', async ({ page }, info) => {
  test.setTimeout(limit(300_000));
  const touch = isTouchProject(info);
  await openRoadTrip(page, 'seed=744106&weather=clear&manual&biome=forest&time=0.15');
  await worldReady(page);
  // In a forest (the most trees, the most grass): the heaviest landscape to draw.
  await settleAt(page, 600);
  const d = await drawn(page);
  console.log(`${info.project.name}: ${d.calls} draw calls, ${Math.round(d.tris / 1000)}k triangles ${JSON.stringify(d.byPass)}`);
  // (Measured at about 430 calls and 2.1M triangles on a desktop, 300 calls and 1.9M on a phone:
  // a third more is room for the world to grow, past it something is drawing far too much.)
  expect(d.calls, 'draw calls in one frame').toBeLessThan(touch ? 450 : 600);
  expect(d.tris, 'triangles in one frame').toBeLessThan(2_900_000);
  // The render targets are the visible part of the picture, never bigger than the canvas.
  expect(d.info.world.w).toBeLessThanOrEqual(d.info.canvas[0]);
  expect(d.info.world.h).toBeLessThanOrEqual(d.info.canvas[1]);

  // Driving on: the land ahead is built a step at a time (a few rows of ground, or one decorator), so no
  // frame waits on a whole tile; and the script's parts of a frame stay small.
  const r = await page.evaluate(() => {
    const rt = (window as any).__rt;
    rt.perf.reset();
    // (Five seconds of road at 30 frames a second, a hundred metres and more, tiles to build: run, not drawn.)
    rt.run(150, 1 / 30);
    return { rep: rt.perf.report(), counts: rt.land.counts };
  });
  console.log(`${info.project.name}: tiles ${JSON.stringify(r.rep.tiles)}, max ms ${JSON.stringify(r.rep.max)}`);
  expect(r.rep.tiles.built, 'tiles built while driving').toBeGreaterThan(0);
  // (A step is a few ms on a desktop: the slowest decorator, or a few rows of ground.)
  expect(r.rep.tiles.step, 'the longest single step of building').toBeLessThan(limit(30));
  // The script's parts other than building and drawing, in the slowest of these frames.
  const parts = ['drive', 'strips', 'scenery', 'animals', 'crossings', 'skylife', 'traffic', 'wildlife', 'soundscape', 'sky', 'matrices', 'lines', 'play'];
  const worst = Math.max(...parts.map((k) => r.rep.max[k] ?? 0));
  expect(worst, `the slowest part of the frame (${JSON.stringify(r.rep.max)})`).toBeLessThan(limit(40));
  // The child's arm and head, posed (hand3d.ts, head.ts): the rig's share of a frame.
  expect(r.rep.avg.rig, 'posing the arm and head (ms a frame)').toBeLessThan(limit(25));
});

test('the frame governor steps down when frames are late, back up when there is room, and settles', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the governor is the same code on every device');
  test.setTimeout(limit(240_000));
  // (?manual: no real frames reach the governor; ?quality=auto: it's on, fed made-up frames below.)
  await openRoadTrip(page, 'seed=744106&weather=clear&manual&quality=auto');
  await worldReady(page);
  const q = (fn: string, ...a: number[]) => page.evaluate(([fn, a]) => {
    const Q = (window as any).__rt.quality;
    if (fn !== 'state') Q[fn](...a);
    return Q.state;
  }, [fn, a] as const);
  const start = await q('state');
  expect(start.mode).toBe('auto');
  expect(start.picture).toBe(4);
  // A GPU that can't keep up: every frame two beats long, the script's work small. The picture steps down.
  let s = await q('feed', 16.7, 3, 60);
  expect(s.picture, 'steady frames change nothing').toBe(4);
  s = await q('feed', 33.4, 3, 300);
  expect(s.picture, 'late frames lower the picture').toBeLessThan(4);
  expect(s.work, 'the work is not to blame').toBe(3);
  const low = await page.evaluate(() => (window as any).__rt.pass.rendererInfo());
  expect(low.world.w, 'the world is drawn smaller').toBeLessThan(low.canvas[0]);
  // A device that manages rungs 0..2 on time and is late above: it must settle, not pump. (Ten minutes of
  // frames, each as long as the rung it's drawn at makes it; the level noted every five seconds.)
  const changes0 = (await q('state')).changes;
  const levels = await page.evaluate(() => {
    const Q = (window as any).__rt.quality;
    const seen: number[] = [];
    let ms = 0;
    for (let f = 0; ms < 600_000; f++) {
      const st = Q.state;
      if (f % 300 === 0) seen.push(st.picture);
      const iv = st.picture <= 2 ? 16.7 : 30;
      Q.feed(iv, 3);
      ms += iv;
    }
    return seen;
  });
  const end = await q('state');
  console.log(`governor: ${end.changes - changes0} changes over ten minutes, levels ${levels.join('')}, last: ${end.last}`);
  expect(end.picture, 'it settles on the best rung that keeps time').toBe(2);
  expect(end.changes - changes0, 'it tries the rung above now and then, ever more rarely').toBeLessThan(12);
  // (Over the last five minutes it held its level nearly all the time.)
  const tail = levels.slice(-60);
  expect(tail.filter((l) => l === 2).length).toBeGreaterThan(54);
  // A 120 Hz screen on a machine managing 80 to 110 frames a second: frames of 8.3 and 16.7 ms are all on
  // time (the beat is 60 a second, never faster), so nothing steps down.
  await q('set', 4, 3);
  s = await page.evaluate(() => {
    const Q = (window as any).__rt.quality;
    for (let i = 0; i < 3000; i++) Q.feed(i % 3 ? 8.3 : 16.7, 4);
    return Q.state;
  });
  expect([s.picture, s.work], 'a fast screen is no reason to step down').toEqual([4, 3]);
  // CPU-bound: the frames late with the script's own work filling them: the work's ladder goes down, not the picture.
  await q('set', 4, 3);
  s = await q('feed', 33.4, 30, 300);
  expect(s.work, 'the work steps down').toBeLessThan(3);
  // With room again, it comes back up.
  s = await q('feed', 16.7, 3, 60 * 120);
  expect(s.picture).toBe(4);
  expect(s.work).toBe(3);
});

test('?quality= fixes the level, and the low rung draws less', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every device');
  test.setTimeout(limit(240_000));
  await openRoadTrip(page, 'seed=744106&weather=clear&manual&quality=low&biome=forest&time=0.15');
  await worldReady(page);
  const st = await page.evaluate(() => (window as any).__rt.quality.state);
  expect(st.mode).toBe('fixed');
  expect([st.picture, st.work]).toEqual([1, 1]);
  // Fixed: late frames change nothing.
  const after = await page.evaluate(() => {
    const Q = (window as any).__rt.quality;
    Q.feed(50, 40, 600);
    return Q.state;
  });
  expect([after.picture, after.work]).toEqual([1, 1]);
  await settleAt(page, 600);
  const d = await drawn(page);
  expect(d.info.world.samples, 'no antialiasing on the low rung').toBe(0);
  expect(d.info.world.w).toBeLessThan(d.info.canvas[0] * 0.7);
  expect(d.info.shadows[0]?.w).toBe(1024);
});

test("the child's arm, head and body make little garbage a frame, driving and looking down at the legs", async ({ page }, info) => {
  test.skip(info.project.name === 'webkit', 'the heap sampler is Chromium (CDP)');
  test.setTimeout(limit(240_000));
  await openRoadTrip(page, 'seed=744106&weather=clear&manual&biome=farm&time=0.15');
  await worldReady(page);
  await page.click('#ride', { force: true });
  await page.waitForFunction(() => (window as any).__rt?.hand.mode === 'ride', null, { timeout: limit(90_000) });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('HeapProfiler.enable');
  /** KB the rig allocates a frame, the median of ten stretches of n frames run (not drawn): every sample under a function of the arm, head or body (hand3d.ts, hand-motion.ts, head.ts, body3d.ts, cabin-lower.ts: one chunk in the built site). */
  const kbPerFrame = async (n: number) => {
    await cdp.send('HeapProfiler.startSampling', { samplingInterval: 512, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    // (In stretches, the middle one taken: switching the sampler on makes the engine tune the code up all over again,
    // and now and then later on, and in those stretches every number is boxed whatever the code does.)
    const at = [0];
    for (let i = 0; i < 10; i++) {
      await page.evaluate((n) => (window as any).__rt.run(n, 1 / 30), n);
      at.push(armBytes((await cdp.send('HeapProfiler.getSamplingProfile')).profile));
    }
    await cdp.send('HeapProfiler.stopSampling');
    const each = at.slice(1).map((b, i) => (b - at[i]) / 1024 / n).sort((a, b) => a - b);
    return (each[4] + each[5]) / 2;
  };
  const armBytes = (profile: any) => {
    const ARM = /hand3d|arm-rig|hand-motion|head\.ts|body3d|cabin-lower/;
    let bytes = 0;
    const walk = (node: any, inArm: boolean) => {
      const here = inArm || ARM.test(node.callFrame.url);
      if (here) bytes += node.selfSize;
      for (const c of node.children) walk(c, here);
    };
    walk(profile.head, false);
    return bytes;
  };
  // (Warmed first: the engine runs everything slowly, and boxes every number, until it has tuned the code up, and
  // that starts over when the heap sampler is switched on or off. Run, not drawn, a minute of driving at 30 frames a
  // second takes a second or two. The look down is warmed again: its legs are a new path.)
  await page.evaluate(() => (window as any).__rt.run(1800, 1 / 30));
  const driving = await kbPerFrame(300);
  await page.evaluate(() => (window as any).__head.look(600, 55));
  await page.evaluate(() => (window as any).__rt.run(2400, 1 / 30));
  const looking = await kbPerFrame(300);
  console.log(`${info.project.name}: the rig makes ${driving.toFixed(1)} KB a frame driving, ${looking.toFixed(1)} KB looking down`);
  // (Measured before: about 200 KB a frame driving and 1.2 MB looking down at the legs; now under 10. Garbage is what
  // makes a phone stop for a clean-up now and then, so the bound is well below the old and some above the new.)
  expect(driving, 'KB of garbage a frame from the arm, head and body driving').toBeLessThan(20);
  expect(looking, 'KB of garbage a frame from the arm, head and body looking down').toBeLessThan(20);
});

test('no shader compiles mid-ride: the arm, the legs, the lower cabin and the glass are compiled under the title card', async ({ page }, info) => {
  test.setTimeout(limit(300_000));
  await openRoadTrip(page, 'seed=744106&weather=clear&manual&biome=farm&time=0.15');
  await worldReady(page);
  /** The programs the arm's pass and the glass have: for each of their materials, the ids of the programs made for it. */
  const programs = () =>
    page.evaluate(() => {
      const rt = (window as any).__rt;
      const R = rt.pass.renderer;
      const g = rt.pass.glass;
      const mats: Record<string, any> = { arm: rt.arm.mat, armInk: rt.arm.mesh.material[1], leftArm: rt.arm.left.mat, leftInk: rt.arm.left.mesh.material[1], legs: rt.arm.body3d.mat, legsInk: rt.arm.body3d.inkMat, lowerCabin: rt.arm.lower.mat, drops: g.dropMat, finger: g.stampMat, fogBack: g.decayMat };
      const out: Record<string, string> = {};
      for (const k in mats) out[k] = [...(R.properties.get(mats[k]).programs?.values() ?? [])].map((p: any) => p.id).join(',');
      return out;
    });
  await page.waitForFunction(() => !!(window as any).__rt.perf.first, null, { timeout: limit(90_000) });
  const ready = await programs();
  for (const k in ready) expect(ready[k], `${k}: compiled under the title card`).not.toBe('');
  const drawnArm = async () =>
    page.evaluate(() => {
      const rt = (window as any).__rt;
      rt.perf.reset();
      rt.step(1, 1 / 30);
      return rt.perf.report().draws.arm as { calls: number; tris: number };
    });
  await page.click('#ride', { force: true });
  await page.waitForFunction(() => (window as any).__rt?.hand.mode === 'ride', null, { timeout: limit(90_000) });
  const steps = (n: number) => page.evaluate((n) => (window as any).__rt.step(n, 1 / 30), n);
  await steps(60);
  const riding = await drawnArm();
  // The first look down at the legs (it was 120 to 190 ms of compiling on a desktop, several times that on a phone).
  await page.evaluate(() => (window as any).__head.look(30, 55));
  await steps(45);
  const looking = await drawnArm();
  await page.evaluate(() => (window as any).__head.look(30, 70));
  await steps(45);
  // The window up and the finger on the fogged glass, rain on it; then down again.
  await page.evaluate(() => Object.assign((window as any).__rt.env, { windowUser: 1, rain: 1 }));
  await steps(150);
  await page.evaluate(() => ((window as any).__rt.env.windowUser = 0));
  await steps(120);
  // The view from outside, and back in.
  await page.keyboard.press('o');
  await steps(60);
  await page.keyboard.press('o');
  await steps(30);
  const after = await programs();
  console.log(`${info.project.name}: programs at the title card ${JSON.stringify(ready)}, after the ride ${JSON.stringify(after)}; arm pass riding ${JSON.stringify(riding)}, looking down ${JSON.stringify(looking)}`);
  expect(after, 'none of their shaders compiled mid-ride').toEqual(ready);
  // Riding along the painting covers the whole picture: the lower cabin is left out too (only the view grid, the arm and its ink line).
  expect(riding.calls, 'the arm pass riding along: the view grid, the arm and its ink line, not the legs or the lower cabin').toBe(3);
  expect(looking.calls, '...and the lower cabin, the legs and chest and their ink line, and the left arm and its ink line when looking down').toBe(8);
  // The arm's layers: on the top rungs all half floats (exactly as before); a rung lower the lower cabin's is 8 bits,
  // 120 bytes a pixel with the depth where it was 140.
  const arm = (p: number) =>
    page.evaluate((p) => {
      const rt = (window as any).__rt;
      rt.quality.set(p, 3);
      rt.step(1, 1 / 30);
      return rt.pass.rendererInfo().arm;
    }, p);
  const top = await arm(4);
  expect(top.mb, `the arm's layers at the top rung, MB (${JSON.stringify(top)})`).toBeLessThanOrEqual(+((top.w * top.h * 140) / 1048576).toFixed(1));
  const mid = await arm(2);
  expect(mid.mb, `the arm's layers a rung lower, MB (${JSON.stringify(mid)})`).toBeLessThanOrEqual(+((mid.w * mid.h * 120) / 1048576).toFixed(1));
});
