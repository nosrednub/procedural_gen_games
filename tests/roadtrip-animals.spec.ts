// The animals and birds: every kind can be placed and drawn; small birds on the ground hop (and go
// when the car comes); ducks leave rings on the water; a heron folds its neck to fly; tails never
// go into the ground; far ones are drawn with their light meshes. (window.__wild: wildlife.ts.)
import type { Page } from '@playwright/test';
import { test, expect, start, limit } from './helpers';

/** Ride along, the wildlife cleared, the car held nearly still (it creeps back up to speed from 0). */
async function quiet(page: Page) {
  await start(page, 'ride');
  await page.evaluate(() => {
    const w = window as any;
    w.__rt.step(4, 1 / 30);
    w.__wild.clear();
    w.__rt.drive.v = 0;
  });
}

test('every kind of animal and bird can be placed and drawn', async ({ trip: page }) => {
  test.setTimeout(limit(180_000));
  await quiet(page);
  const seen = await page.evaluate(() => {
    const w = window as any;
    const W = w.__wild;
    const ground = ['doe', 'stag', 'fox', 'rabbit', 'marmot', 'crow', 'mallard', 'hen', 'heron', 'egret', 'roadrunner', 'sparrow', 'starling'];
    ground.forEach((k, i) => W.place(k, 20 + i * 3, 8 + (i % 4) * 3, 'idle'));
    for (const k of ['goose', 'owl', 'swallow', 'bat', 'hawk', 'gull', 'crows', 'wire']) W.spawn(k, 60);
    w.__rt.drive.v = 0;
    w.__rt.step(6, 1 / 30);
    const kinds = new Set(W.where().map((o: any) => o.kind));
    return { kinds: [...kinds].sort(), birds: W.birdCounts() };
  });
  // (Creatures go by their journal names: a doe is a deer, a mallard a duck.)
  for (const k of ['deer', 'fox', 'rabbit', 'marmot', 'crow', 'duck', 'heron', 'egret', 'roadrunner', 'sparrow', 'starling']) expect(seen.kinds, `a ${k} is out`).toContain(k);
  const drawn = Object.keys(seen.birds).join(' ');
  for (const shape of ['small', 'crow', 'duck', 'heron', 'roadrunner']) expect(drawn, `a ${shape} bird is drawn`).toContain(`birds:${shape}`);
});

test('a sparrow on the ground hops: little jumps with pauses between', async ({ trip: page }) => {
  test.setTimeout(limit(180_000));
  await quiet(page);
  const r = await page.evaluate(() => {
    const w = window as any;
    // Far enough ahead that the car, creeping up from a standstill, doesn't put it up.
    const f = w.__wild.place('sparrow', 45, 3.5, '1', undefined, 0, 11);
    // (Nothing to put it up: no car, no passing truck, no hand.)
    f.calm = true;
    const b = f.birds[0];
    const xs: number[][] = [];
    let high = 0;
    // (A third of a second between looks: each step draws once, slow on a software renderer.)
    for (let k = 0; k < 24; k++) {
      w.__rt.drive.v = 0;
      w.__rt.step(10, 1 / 30);
      xs.push([b.x, b.z]);
      high = Math.max(high, b.y - b.gy);
    }
    let moved = 0;
    let still = 0;
    for (let k = 1; k < xs.length; k++) {
      const d = Math.hypot(xs[k][0] - xs[k - 1][0], xs[k][1] - xs[k - 1][1]);
      if (d > 0.01) moved++;
      else if (d < 1e-6) still++;
    }
    return { hops: b.hops, moved, still, high, mode: b.mode };
  });
  expect(r.mode, 'still feeding').toBe('feed');
  expect(r.hops, 'hops it made in eight seconds').toBeGreaterThanOrEqual(3);
  expect(r.moved, 'samples where it had moved').toBeGreaterThan(1);
  expect(r.still, 'samples where it stayed put (pausing, pecking)').toBeGreaterThan(2);
  // (A hop is a few centimetres off the ground, never a leap.)
  expect(r.high).toBeLessThan(0.08);
});

test('small birds on the ground fly up as the car comes', async ({ trip: page }) => {
  test.setTimeout(limit(180_000));
  await start(page, 'ride');
  const r = await page.evaluate(() => {
    const w = window as any;
    w.__rt.step(4, 1 / 30);
    w.__wild.clear();
    const f = w.__wild.place('sparrow', 70, 3.4, '5', undefined, 0, 5);
    // (Until the car is level with them: it may have to wait at a junction on the way.)
    let modes = '';
    let speed = 0;
    for (let k = 0; k < 100 && w.__rt.drive.s < f.spot.s; k++) {
      w.__rt.step(12, 1 / 30);
      speed = Math.max(speed, w.__rt.drive.v);
    }
    // (A second more: the last of them may still be about to go.)
    w.__rt.step(30, 1 / 30);
    modes = f.birds.map((b: any) => b.mode).join(',');
    return { last: modes, speed, passed: w.__rt.drive.s >= f.spot.s };
  });
  expect(r.passed, 'the car came by').toBe(true);
  expect(r.speed, 'the car was driving').toBeGreaterThan(5);
  expect(r.last.split(','), 'every one has gone up').not.toContain('feed');
});

test('ground flocks are put where they can be seen: the shoulder, or a field over the fence', async ({ trip: page }) => {
  await quiet(page);
  const ds = await page.evaluate(() => {
    const w = window as any;
    const out: number[] = [];
    for (let a = 40; a < 400; a += 50) {
      w.__wild.clear();
      w.__wild.spawn('sparrow', a);
      for (const g of w.__wild.live()) if (g.birds) out.push(g.spot.d);
    }
    return out;
  });
  expect(ds.length).toBeGreaterThan(3);
  // (Never in the long grass of the verge, between the shoulder and the fields.)
  for (const d of ds) expect(d < 4.2 || d > 6, `a flock at ${d.toFixed(1)} m from the lane`).toBe(true);
});

test('a duck on the water leaves rings', async ({ trip: page }) => {
  await quiet(page);
  const n = await page.evaluate(() => {
    const w = window as any;
    w.__wild.place('mallard', 30, 20, 'idle');
    w.__wild.place('hen', 32, 21, 'idle');
    w.__rt.drive.v = 0;
    w.__rt.step(45, 1 / 30);
    return w.__wild.ripples();
  });
  expect(n).toBeGreaterThan(0);
});

test('a heron folds its neck into an S to fly, and holds it out stalking', async ({ trip: page }) => {
  test.setTimeout(limit(180_000));
  await quiet(page);
  const r = await page.evaluate(() => {
    const w = window as any;
    const g = w.__wild.place('heron', 40, 15, 'walk', [41, 16], 0.35);
    const m = g.mobs[0];
    w.__rt.step(30, 1 / 30);
    const stalk = { tk: m.tk, nk: m.nk, st: m.st };
    m.st = 'alert';
    m.timer = 0.05;
    w.__rt.step(90, 1 / 30);
    return { stalk, fly: { tk: m.tk, st: m.st } };
  });
  if (r.stalk.st === 'walk') {
    expect(r.stalk.nk, 'neck stretched out while stalking').toBeGreaterThan(0.3);
    expect(r.stalk.tk).toBeLessThan(0.3);
  }
  expect(r.fly.st).toBe('fly');
  expect(r.fly.tk, 'neck tucked in flight').toBeGreaterThan(0.8);
});

test('lying and sitting animals keep their tails on the ground, never in it', async ({ trip: page }) => {
  const rows = await page.evaluate(() => {
    const W = (window as any).__wild;
    const out: [string, number][] = [];
    for (const sp of ['cow', 'horse', 'sheep', 'lamb', 'goat', 'deer', 'stag', 'fox'])
      for (const [slope, side] of [
        [0, 0],
        [0.3, 0],
        [-0.3, 0],
        [0, 0.3],
        [0, -0.3],
      ])
        for (const seed of [0.2, 0.8]) out.push([`${sp} lying ${slope},${side} ${seed}`, W.pose(sp, { lie: 1, slope, side, seed }).tailClear]);
    for (const [sp, sit] of [
      ['marmot', 1.45],
      ['rabbit', 0.8],
      ['fox', 1],
    ] as [string, number][])
      for (const slope of [0, 0.25, -0.25]) out.push([`${sp} sitting ${slope}`, W.pose(sp, { sit, slope }).tailClear]);
    return out;
  });
  for (const [what, clear] of rows) expect(clear, what).toBeGreaterThan(-0.005);
});

test('far birds are drawn with their light meshes, near ones with the full', async ({ trip: page }) => {
  await quiet(page);
  const counts = await page.evaluate(() => {
    const w = window as any;
    w.__wild.place('crow', 6, 5, 'idle');
    w.__wild.place('crow', 160, 90, 'idle');
    w.__rt.drive.v = 0;
    w.__rt.step(2, 1 / 30);
    return w.__wild.birdCounts();
  });
  expect(counts['birds:crow']).toBe(1);
  expect(counts['birds:crow:far']).toBe(1);
});

test("a marmot's face: a small nose at the end of a rounded snout, and eyes big enough to see", async ({ trip: page }) => {
  const f = await page.evaluate(() => (window as any).__wild.face('marmot'));
  // (Not a flat disc on the front of the face: the nose is a small part of the muzzle's end.)
  expect(f.nose / f.muzzle, 'nose against muzzle').toBeLessThan(0.4);
  expect(f.eye / f.head, 'eye against skull').toBeGreaterThan(0.18);
});

test("a heron's folded neck stays compact: a shallow bulge, the head back on its shoulders", async ({ trip: page }) => {
  const n = await page.evaluate(() => (window as any).__wild.neckFold('heron'));
  expect(n.drop, 'how far the bulge hangs below the neck base (m)').toBeGreaterThan(-0.07);
  expect(n.reach, 'how far forward it reaches (m)').toBeLessThan(0.13);
  expect(n.end[1], 'the head sits up above the base').toBeGreaterThan(0);
  expect(n.end[0], 'and back from the bulge').toBeLessThan(n.reach);
});

test('a rabbit crouches low: its hips near the ground, not up on stilts', async ({ trip: page }) => {
  const r = await page.evaluate(() => (window as any).__wild.pose('rabbit', {}));
  expect(r.hipY).toBeLessThan(0.11);
  expect(r.hipY).toBeGreaterThan(0.05);
  expect(r.shoulderY).toBeLessThan(0.115);
});

test('big birds have shaped wings: tapering to the tip, fingered primaries on herons, hawks and crows', async ({ trip: page }) => {
  const w = await page.evaluate(() => {
    const W = (window as any).__wild;
    return Object.fromEntries(['heron', 'hawk', 'crow', 'gull', 'owl', 'goose', 'duck', 'small'].map((s) => [s, W.wingChords(s)]));
  });
  for (const [shape, c] of Object.entries(w) as [string, { root: number; tip: number; fingers: number }][]) expect(c.tip, `${shape}: the tip narrower than the root`).toBeLessThan(c.root * 0.85);
  for (const shape of ['heron', 'hawk', 'crow']) expect(w[shape].fingers, `${shape}: separate primaries`).toBeGreaterThanOrEqual(3);
  // (A gull's wing comes to a point.)
  expect(w.gull.tip).toBeLessThan(w.gull.root * 0.25);
});

test("a rabbit's ears are long broad spoons, not sticks", async ({ trip: page }) => {
  const e = await page.evaluate(() => (window as any).__wild.ear('rabbit'));
  expect(e.width / e.head, 'ear breadth against head length').toBeGreaterThan(0.38);
  expect(e.length / e.head, 'ear length against head length').toBeGreaterThan(0.6);
});
