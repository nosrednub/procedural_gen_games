// The second special trip (trips.ts), "Under the sea": chosen on the start card, the same sea for the same seed,
// the way in through the surface, every place reached with nothing in the road, things for the hand by the
// window, animals that come and go, and nothing of it fetched or changed on the open road.
import type { Page } from '@playwright/test';
import { test, expect, openRoadTrip, worldReady, start, tap, watchErrors, isTouchProject, limit } from './helpers';

const TRIP = 'seed=744106&manual&trip=sea';
const PLACES = ['beach', 'coral', 'kelp', 'city', 'wreck', 'edge', 'jelly'];

/** What the sea is like: the road, the places, and the sea bed and all that stands on it round s, as one hash. */
const fingerprint = (page: Page, s: number) =>
  page.evaluate((s) => {
    const w = window as any;
    w.__rt.goTo(s);
    w.__rt.buildAll();
    const { plan, land } = w.__rtSea;
    let h = 2166136261;
    const mix = (v: number) => (h = Math.imul(h ^ (Math.round(v * 100) | 0), 16777619));
    for (const p of plan.places.slice(0, 6)) for (const v of [p.s0, p.s1, p.seed]) mix(v);
    for (const p of land.round(s)) {
      const a = p.solid.pos.a;
      for (let i = 0; i < p.solid.pos.n; i += 7) mix(a[i]);
      for (const q of p.shoals) for (const v of [...q.home, q.phase, q.n]) mix(v);
    }
    return (h >>> 0).toString(16);
  }, s);

test('the start card: "Under the sea" can be picked, and speaks for itself; the open road fetches none of it', async ({ page }) => {
  test.setTimeout(limit(240_000)); // (three whole loads)
  const asked: string[] = [];
  page.on('request', (r) => asked.push(r.url()));
  await openRoadTrip(page, 'seed=744106&manual');
  await worldReady(page);
  const card = page.locator('#card');
  await expect(card).toContainText('power lines, fences, bridges');
  await expect(card).toContainText('bridge rail slides');
  expect(asked.filter((u) => /\/trip-[a-z]/.test(u)), 'the open road fetches none of any trip').toEqual([]);
  expect(await page.evaluate(() => (window as any).__rtSea), 'and runs none of it').toBeUndefined();
  await tap(page, page.getByRole('button', { name: 'Under the sea' }));
  await page.waitForURL(/trip=sea/);
  await worldReady(page);
  expect(asked.some((u) => /trip-sea/.test(u)), 'the trip is fetched when it is chosen').toBe(true);
  await expect(card).toContainText('along the bottom of the sea');
  // (What the open road's card says of wires, posts and bridges is not to be read here.)
  expect(await card.innerText()).not.toMatch(/power lines|fence post|wire hums|bridge/i);
  await tap(page, page.getByRole('button', { name: 'Under the mountain' }));
  await page.waitForURL(/trip=cavern/);
  await worldReady(page);
  await expect(card).toContainText('cavern as big as a valley');
  expect(await card.innerText()).not.toMatch(/power lines|fence post|wire hums|bridge/i);
});

test('the same seed is the same sea at any hour, and another seed another one', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the planning is the same on every device');
  test.setTimeout(limit(240_000));
  const at = async (q: string) => {
    await openRoadTrip(page, `manual&trip=sea&${q}`);
    await worldReady(page);
    return fingerprint(page, 900);
  };
  const noon = await at('seed=744106&time=0.3');
  expect(await at('seed=744106&time=0.8')).toBe(noon);
  expect(await at('seed=12345')).not.toBe(noon);
});

test('the way in: within the first half minute the surface climbs past the child, slowly, with a splash of bubbles after; no shader is compiled on the way', async ({ page }) => {
  test.setTimeout(limit(240_000));
  const w = watchErrors(page);
  await openRoadTrip(page, TRIP);
  await worldReady(page);
  await start(page, 'ride');
  const r = await page.evaluate(() => {
    const w = window as any;
    const { light, stream } = w.__rtSea;
    const programs = () => w.__rt.pass.renderer?.info.programs.length ?? 0;
    w.__rt.step(2, 1 / 30);
    const n0 = programs();
    const dry = { under: light.under, bubbles: stream.made, water: w.__rt.hand.air.water };
    let t = 0, first = 0, all = 0;
    for (; t < 60 && !all; t += 0.1) {
      w.__rt.run(3, 1 / 30);
      if (!first && light.under > 0.02) first = t;
      if (light.under > 0.98) all = t;
    }
    w.__rt.step(1, 1 / 30);
    w.__rt.run(60, 1 / 30);
    w.__rt.step(1, 1 / 30);
    return { dry, first, all, s: w.__rt.drive.s, v: w.__rt.drive.v, made: stream.made, water: w.__rt.hand.air.water, n0, n1: programs() };
  });
  expect(r.dry, 'on the beach it is air').toEqual({ under: 0, bubbles: 0, water: 0 });
  expect(r.all, 'right under').toBeGreaterThan(0);
  expect(r.all).toBeLessThan(30);
  expect(r.all - r.first, 'the climb is long enough to be seen').toBeGreaterThan(3.5);
  expect(r.water, 'and the hand is in water').toBeGreaterThan(0.95);
  expect(r.made, 'bubbles from the fingers and the pipe').toBeGreaterThan(8);
  expect(r.n1, 'no new shader once the ride has begun').toBe(r.n0);
  w.check();
});

test('every place is reached, holds what it should, and leaves the road clear', async ({ page }) => {
  test.setTimeout(limit(240_000));
  const w = watchErrors(page);
  await openRoadTrip(page, TRIP);
  await worldReady(page);
  await start(page, 'ride');
  const seen: string[] = [];
  let programs = 0;
  for (let i = 0; i < PLACES.length; i++) {
    const r = await page.evaluate((i) => {
      const w = window as any;
      const { route, drive } = w.__rt;
      if (i) w.__rt.skip();
      w.__rt.run(5, 1 / 30);
      const { plan, land } = w.__rtSea;
      const here = plan.placeAt(drive.s + 40);
      w.__rt.goTo(here.kind === 'beach' ? 150 : (here.s0 + here.s1) / 2);
      w.__rt.buildAll();
      w.__rt.run(5, 1 / 30);
      w.__rt.step(1, 1 / 30);
      const bad: string[] = [];
      let n = 0, fish = 0, vents = 0, jellies = 0, loose = 0;
      for (const p of land.pieces) {
        for (const q of p.shoals) fish += q.n;
        vents += p.vents.length;
        jellies += p.jellies.length;
        // (Bubbles go all the way up: what is under the surface has a surface to go to.)
        for (const v of p.vents) if (!(v.deep > 0.5)) loose++;
        const pts: number[][] = [];
        for (let s = p.s0 - 4; s <= p.s1 + 4; s += 2) {
          const q = route.at(Math.max(0, s));
          pts.push([q.x - p.ox, q.z - p.oz, Math.cos(q.h), Math.sin(q.h), route.roadY(Math.max(0, s)), s]);
        }
        const a = p.solid.pos.a, f = p.solid.face.a;
        for (let k = 0; k < p.solid.pos.n; k += 3) {
          n++;
          const o = (k / 3) * 4;
          // Leaves may hang toward the road (they give way); nothing else may.
          const soft = f[o + 2] === 0 && f[o + 3] === 2;
          for (const c of pts) {
            const dx = a[k] - c[0], dz = a[k + 2] - c[1];
            const along = dx * c[2] + dz * c[3];
            if (along < -1.01 || along > 1.01) continue;
            const d = -dx * c[3] + dz * c[2], y = a[k + 1] - c[4];
            if (d > -5.6 && d < (soft ? 2.2 : 3.8) && y > 0.25 && y < 4.2 && bad.length < 5) bad.push(`${here.kind} s=${c[5]} d=${d.toFixed(2)} y=${y.toFixed(2)}`);
          }
        }
      }
      return { kind: here.kind, bad, n, fish, vents, jellies, loose, programs: w.__rt.pass.renderer?.info.programs.length ?? 0 };
    }, i);
    seen.push(r.kind);
    expect(r.n, `${r.kind} is built`).toBeGreaterThan(20_000);
    expect(r.bad, `nothing stands in the road in ${r.kind}`).toEqual([]);
    expect(r.loose, `every bubble has a way up in ${r.kind}`).toBe(0);
    if (r.kind === 'coral') expect(r.fish, 'the reef is full of fish').toBeGreaterThan(400);
    if (r.kind === 'jelly') expect(r.jellies).toBeGreaterThan(60);
    programs = Math.max(programs, r.programs);
    if (i === 0) programs = r.programs;
    else expect(r.programs, `no new shader in ${r.kind}`).toBe(programs);
  }
  expect(seen).toEqual(PLACES);
  w.check();
});

test('riding along, the hand traces the rope and the stone rail and meets kelp, anemones and bubbles; the turtle turns away from it', async ({ page }) => {
  test.setTimeout(limit(240_000));
  await openRoadTrip(page, TRIP);
  await worldReady(page);
  await start(page, 'ride');
  const r = await page.evaluate(() => {
    const w = window as any;
    const { plan, touch, guests, land } = w.__rtSea;
    w.__rt.route.ensure(7000);
    const lines = new Set<string>();
    const find = (k: string) => plan.places.find((p: any) => p.kind === k);
    // Things of each kind come by the window's side of the road, in reach.
    const by: Record<string, number> = {};
    const go = (s: number, secs: number) => {
      w.__rt.goTo(s);
      w.__rt.buildAll();
      for (const p of land.pieces) for (const t of p.things) by[t.kind] = (by[t.kind] ?? 0) + 1;
      for (let i = 0; i < secs * 2; i++) {
        w.__rt.run(15, 1 / 30);
        const id = w.__rt.hand.following?.id;
        if (id) lines.add(id.split(':')[1]);
      }
    };
    go(80, 6);
    go(find('coral').s0 + 80, 40);
    go(find('kelp').s0 + 200, 20);
    go(find('city').s0 + 200, 14);
    // The turtle: beside the hand, then a finger on her.
    const coral = find('coral'), g = guests.list.find((q: any) => q.id === 'turtle');
    const b = guests.begins(g, coral);
    w.__rt.goTo(b + g.long * 0.4);
    w.__rt.run(4, 1 / 30);
    const near = () => { const p = guests.at('turtle'), q = w.__rt.route.worldOf(w.__rt.drive.s, 0); return p ? Math.hypot(p.x - q.x, p.z - q.z) : 99; };
    const beside = near();
    guests.shoo('turtle');
    w.__rt.run(200, 1 / 30);
    return { lines: [...lines], count: touch.count, by, beside, after: near() };
  });
  expect(r.lines).toContain('rope');
  expect(r.lines).toContain('rail');
  for (const k of ['kelp', 'anemone', 'bubble']) expect(r.by[k], `${k} by the road`).toBeGreaterThan(2);
  expect(r.count.kelp, 'trailed through kelp').toBeGreaterThan(5);
  expect(r.count.anemone, 'anemones').toBeGreaterThan(2);
  expect(r.count.bubble, 'bubbles').toBeGreaterThan(0);
  expect(r.beside, 'the turtle swims along by the window').toBeLessThan(8);
  expect(r.after, 'and is off').toBeGreaterThan(10);
});

test('the whale and her calf come up out of the deep, keep company and leave, wherever the car stops', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every device');
  test.setTimeout(limit(240_000));
  await openRoadTrip(page, TRIP);
  await worldReady(page);
  const r = await page.evaluate(() => {
    const w = window as any;
    const { plan, guests } = w.__rtSea;
    w.__rt.route.ensure(6000);
    const edge = plan.places.find((p: any) => p.kind === 'edge');
    const g = guests.list.find((q: any) => q.id === 'whale');
    const car = (s: number) => ({ s, x: 0, z: 0, h: 0, speed: 12 });
    const far: number[] = [], low: number[] = [];
    let gap = 1e9;
    for (let u = 0.01; u < 1; u += 0.01) {
      const s = guests.begins(g, edge) + u * g.long;
      guests.update(0.1, car(s));
      const a = guests.at('whale').clone(), b = guests.at('calf');
      const q = w.__rt.route.worldOf(s, 0);
      far.push(Math.hypot(a.x - q.x, a.z - q.z));
      low.push(a.y - w.__rt.route.roadY(s));
      if (b) gap = Math.min(gap, a.distanceTo(b));
    }
    guests.update(0.1, car(edge.s0 + 5));
    return { far, low, gap, gone: guests.at('whale') === null };
  });
  const n = r.far.length;
  expect(Math.min(...r.far), 'she comes close').toBeLessThan(40);
  expect(Math.min(...r.far), 'and never too close').toBeGreaterThan(15);
  expect(r.far[0], 'from far off').toBeGreaterThan(80);
  expect(r.low[0], 'and from below').toBeLessThan(-15);
  expect(r.far[n - 1], 'and goes').toBeGreaterThan(80);
  expect(r.gap, 'the calf keeps by her, clear of her').toBeGreaterThan(3);
  expect(r.gone).toBe(true);
});

test('from outside the car both trips open on what there is to see, and a frame of the sea draws less than one of the open road', async ({ page }, info) => {
  test.setTimeout(limit(240_000));
  const w = watchErrors(page);
  for (const [trip, s] of [['sea', 2500], ['cavern', 2100]] as const) {
    await openRoadTrip(page, `seed=744106&manual&trip=${trip}`);
    await worldReady(page);
    await start(page, 'ride');
    const d = await page.evaluate((s) => {
      const w = window as any;
      w.__rt.route.ensure(4000);
      w.__rt.goTo(s);
      w.__rt.buildAll();
      const draw = () => {
        w.__rt.perf.reset();
        w.__rt.step(1, 1 / 30);
        const r = w.__rt.perf.report();
        let calls = 0, tris = 0;
        for (const q in r.draws) (calls += r.draws[q].calls), (tris += r.draws[q].tris);
        return { calls, tris };
      };
      w.__rt.run(5, 1 / 30);
      const inside = draw();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'o' }));
      w.__rt.run(150, 1 / 30);
      w.__rt.buildAll();
      const outside = draw();
      // Which side of the car the camera is on (+ the child's, where the sights are).
      const c = w.__rt.outside.camera.matrixWorld.elements, h = w.__rt.route.at(w.__rt.drive.s).h;
      return { inside, outside, side: -c[12] * Math.sin(h) + c[14] * Math.cos(h), look: c[8] * Math.sin(h) - c[10] * Math.cos(h) };
    }, s);
    console.log(`${info.project.name}: ${trip}: ${JSON.stringify(d)}`);
    expect(d.side, `${trip}: the camera stands on the far side of the car`).toBeLessThan(-2);
    expect(d.look, `${trip}: and looks toward the child's side`).toBeGreaterThan(0.4);
    for (const k of [d.inside, d.outside]) {
      expect(k.calls).toBeLessThan(300);
      expect(k.tris).toBeLessThan(1_600_000);
    }
  }
  w.check();
});

test('on the left seat, with the window up, the sea goes on without an error', async ({ page }) => {
  test.setTimeout(limit(240_000));
  const w = watchErrors(page);
  await openRoadTrip(page, `${TRIP}&side=left`);
  await worldReady(page);
  await start(page, 'play');
  const r = await page.evaluate(() => {
    const w = window as any;
    w.__rt.goTo(900);
    w.__rt.buildAll();
    w.__rt.run(30, 1 / 30);
    const open = w.__rtSea.stream.made;
    w.__rt.env.windowUser = 1;
    w.__rt.run(150, 1 / 30);
    w.__rt.step(1, 1 / 30);
    const shut = w.__rt.env.window, tip = w.__rtSea.touch.tip;
    return { open, shut, tip };
  });
  expect(r.open).toBeGreaterThan(0);
  expect(r.shut, 'the window goes up under water too').toBeGreaterThan(0.95);
  expect(r.tip, 'and the hand is in').toBeNull();
  w.check();
});

test('the points on the rope and the rail carry the sea\'s own words, and with the words off there are none', async ({ page }) => {
  test.setTimeout(limit(240_000));
  const w = watchErrors(page);
  await openRoadTrip(page, TRIP);
  await worldReady(page);
  await start(page, 'ride');
  const ride = (words: string) =>
    page.evaluate((words) => {
      const g = window as any;
      const all = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Just milestones')!;
      ([...all.parentElement!.querySelectorAll('button')].find((b) => b.textContent === words) as HTMLElement).click();
      const seen = new Set<string>();
      // (Points and cards go away by the page's own clock, which may stand still here: what was already up,
      // still saying the same, does not count.)
      const up = () => [...document.querySelectorAll('.rtui-toast, .rtui-pop.on')];
      const was = new Map(up().map((e) => [e, e.textContent]));
      const look = () => up().forEach((e) => was.get(e) === e.textContent || seen.add(e.textContent ?? ''));
      for (const s of [700, 2400]) {
        g.__rt.goTo(s);
        g.__rt.buildAll();
        for (let i = 0; i < 60; i++) {
          g.__rt.run(10, 1 / 30);
          look();
        }
      }
      return [...seen].join(' | ');
    }, words);
  const all = await ride('All');
  expect(all).toContain('old rope');
  expect(all).toContain('stone rail');
  expect(all).toMatch(/Rope runner|Rail glider/);
  expect(all, 'the open road\'s words').not.toMatch(/tunnel lamps|Lamplighter|bridge rail|bridges|Bridge glider/);
  expect(await ride('Off')).toBe('');
  w.check();
});
