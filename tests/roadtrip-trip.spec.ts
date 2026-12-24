// Special trips (trips.ts), and the first of them, "Under the mountain": chosen on the start card, the same
// cavern for the same seed whatever the hour, every place reached with nothing in the road, things to touch
// beside it, and none of it fetched on the open road.
import type { Page } from '@playwright/test';
import { test, expect, openRoadTrip, worldReady, start, tap, watchErrors, isTouchProject, limit } from './helpers';

const TRIP = 'seed=744106&manual&trip=cavern';
const PLACES = ['down', 'hall', 'city', 'crystal', 'lake', 'garden'];

/** What the cavern is like: the road, the places, and the rock and all that stands in it round s, as one hash. */
async function fingerprint(page: Page, s: number) {
  return page.evaluate((s) => {
    const w = window as any;
    w.__rt.goTo(s);
    w.__rt.buildAll();
    const { plan, land } = w.__rtCavern;
    let h = 2166136261;
    const mix = (v: number) => (h = Math.imul(h ^ (Math.round(v * 100) | 0), 16777619));
    for (const p of plan.places.slice(0, 6)) for (const v of [p.s0, p.s1, p.a, p.b, p.level]) mix(v);
    for (const c of [...p6(land)]) {
      const a = c.array;
      for (let i = 0; i < a.length; i += 7) mix(a[i]);
    }
    function* p6(land: any) {
      for (const p of land.round(s)) yield p.solid.pos.a.length ? { array: p.solid.pos.a.subarray(0, p.solid.pos.n) } : { array: [] };
    }
    return (h >>> 0).toString(16);
  }, s);
}

test('the start card: "Under the mountain" is chosen and put back, and the rows it has no use for go away', async ({ page }) => {
  test.setTimeout(limit(240_000)); // (three whole loads)
  const asked: string[] = [];
  page.on('request', (r) => asked.push(r.url()));
  await openRoadTrip(page, 'seed=744106&manual');
  await worldReady(page);
  const under = page.getByRole('button', { name: 'Under the mountain' });
  await expect(under).toBeVisible();
  await expect(page.getByText('Season', { exact: true })).toBeVisible();
  expect(asked.filter((u) => /\/trip-[a-z]/.test(u)), 'the open road fetches none of the trip').toEqual([]);
  expect(await page.evaluate(() => (window as any).__rtCavern), 'and runs none of it').toBeUndefined();
  await tap(page, under);
  await page.waitForURL(/trip=cavern/);
  await worldReady(page);
  expect(asked.some((u) => /trip-cavern/.test(u)), 'the trip is fetched when it is chosen').toBe(true);
  await expect(page.getByText('Season', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Weather', { exact: true })).toHaveCount(0);
  await tap(page, page.getByRole('button', { name: 'The open road' }));
  await page.waitForURL((u) => !u.searchParams.has('trip'));
  await page.waitForSelector('#ride', { state: 'visible' });
  await expect(page.getByText('Season', { exact: true })).toBeVisible();
});

test('the same seed is the same cavern at any hour, and another seed another one', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the planning is the same on every device');
  test.setTimeout(limit(240_000));
  const at = async (q: string) => {
    await openRoadTrip(page, `manual&trip=cavern&${q}`);
    await worldReady(page);
    const f = await fingerprint(page, 2100);
    const look = await page.evaluate(() => {
      const w = window as any;
      w.__rt.run(2, 1 / 30);
      const v = w.__rtCavern.light.now;
      return [v.horizon.getHex(), v.up.getHex()];
    });
    return { f, look };
  };
  const noon = await at('seed=744106&time=0.3');
  const night = await at('seed=744106&time=0.8');
  const other = await at('seed=12345');
  expect(night.f).toBe(noon.f);
  expect(night.look, 'no day or night down there').toEqual(noon.look);
  expect(other.f).not.toBe(noon.f);
});

test('N goes on from place to place: every one is reached, named, and leaves the road clear', async ({ page }, info) => {
  test.setTimeout(limit(240_000));
  const w = watchErrors(page);
  await openRoadTrip(page, TRIP);
  await worldReady(page);
  await start(page, 'ride');
  const seen: string[] = [];
  for (let i = 0; i < 6; i++) {
    const r = await page.evaluate((i) => {
      const w = window as any;
      const { route, drive } = w.__rt;
      if (i) w.__rt.skip();
      w.__rt.run(20, 1 / 30);
      const { plan, land } = w.__rtCavern;
      const here = plan.placeAt(drive.s + 40);
      // To the middle of it, with all of it that is near built.
      w.__rt.goTo(here.kind === 'down' ? 250 : (here.a + here.b) / 2);
      w.__rt.buildAll();
      w.__rt.run(10, 1 / 30);
      // Every corner of everything solid, by the road: none over the asphalt below the height of a lorry.
      const bad: string[] = [];
      let n = 0;
      for (const p of land.pieces) {
        const pts: number[][] = [];
        for (let s = p.s0 - 4; s <= p.s1 + 4; s += 2) {
          const q = route.at(Math.max(0, s));
          pts.push([q.x - p.ox, q.z - p.oz, Math.cos(q.h), Math.sin(q.h), route.roadY(Math.max(0, s)), s]);
        }
        const a = p.solid.pos.a;
        for (let k = 0; k < p.solid.pos.n; k += 3) {
          n++;
          for (const c of pts) {
            const dx = a[k] - c[0], dz = a[k + 2] - c[1];
            const along = dx * c[2] + dz * c[3];
            if (along < -1.01 || along > 1.01) continue;
            const d = -dx * c[3] + dz * c[2], y = a[k + 1] - c[4];
            if (d > -5.6 && d < 3.8 && y > 0.25 && y < 4.2 && bad.length < 5) bad.push(`${here.kind} s=${c[5]} d=${d.toFixed(2)} y=${y.toFixed(2)}`);
          }
        }
      }
      return { kind: here.kind, bad, n };
    }, i);
    seen.push(r.kind);
    expect(r.n, `${r.kind} is built`).toBeGreaterThan(20_000);
    expect(r.bad, `nothing stands in the road in ${r.kind}`).toEqual([]);
  }
  expect(seen).toEqual(PLACES);
  if (!isTouchProject(info)) {
    await page.keyboard.press('m');
    await page.evaluate(() => (window as any).__rt.step(10, 1 / 30));
    await expect(page.getByText('The glowing garden').first()).toBeVisible();
  }
  w.check();
});

test('riding along, the hand traces the rope, the rail and the cable, and meets crystals, mushrooms and the falling water', async ({ page }) => {
  test.setTimeout(limit(240_000));
  await openRoadTrip(page, TRIP);
  await worldReady(page);
  await start(page, 'ride');
  const r = await page.evaluate(() => {
    const w = window as any;
    const { plan, touch, land } = w.__rtCavern;
    w.__rt.route.ensure(7000);
    const lines = new Set<string>();
    const go = (s: number, secs: number) => {
      w.__rt.goTo(s);
      w.__rt.buildAll();
      for (let i = 0; i < secs * 2; i++) {
        w.__rt.run(15, 1 / 30);
        const id = w.__rt.hand.following?.id;
        if (id) lines.add(id.split(':')[1]);
      }
    };
    const find = (k: string) => plan.places.find((p: any) => p.kind === k);
    go(120, 5);
    // (The waterfall by the road: from a little before it.)
    const hall = find('hall');
    w.__rt.goTo(hall.a + 420);
    w.__rt.buildAll();
    let fall = 0;
    for (const p of land.pieces) for (const t of p.things) if (t.kind === 'fall' && !fall) fall = t.s;
    go(fall - 40, 5);
    go(find('city').a + 60, 14);
    go(find('crystal').a + 30, 14);
    go(find('garden').a + 30, 14);
    return { lines: [...lines], count: touch.count };
  });
  expect(r.lines).toContain('rope');
  expect(r.lines).toContain('rail');
  expect(r.lines).toContain('cable');
  expect(r.count.crystal, 'crystals rung').toBeGreaterThan(3);
  expect(r.count.mushroom, 'mushrooms puffed').toBeGreaterThan(3);
  expect(r.count.fall, 'the waterfall').toBeGreaterThan(0);
});

test('what moves has somewhere to go: the lift stops at its stations, the boats and the cable car go over and come back', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every device');
  test.setTimeout(limit(240_000));
  await openRoadTrip(page, TRIP);
  await worldReady(page);
  const r = await page.evaluate(() => {
    const w = window as any;
    const { plan, land } = w.__rtCavern;
    w.__rt.route.ensure(4000);
    const city = plan.places.find((p: any) => p.kind === 'city');
    w.__rt.goTo((city.a + city.b) / 2);
    w.__rt.buildAll();
    const out: Record<string, { rests: number; far: number; back: number }> = {};
    for (const p of land.pieces)
      for (const m of p.movers) {
        const o = { x: 0, y: 0, z: 0, yaw: 0 };
        const at = (t: number) => (m.at(t, o), [o.x, o.y, o.z]);
        const d = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        const rests: number[][] = [];
        const home = at(0);
        let far = 0;
        let back = 1e9;
        for (let t = 0; t < 900; t += 0.5) {
          const a = at(t), b = at(t + 0.5);
          // (A boat rocks at its mooring.)
          if (d(a, b) < 0.06 && !rests.some((q) => d(q, a) < 1)) rests.push(a);
          far = Math.max(far, d(a, home));
          if (far > 20 && t > 30) back = Math.min(back, d(a, home));
        }
        out[m.id] = { rests: rests.length, far, back };
      }
    return out;
  });
  for (const id of ['lift', 'cable car', 'boat']) {
    expect(r[id], id).toBeTruthy();
    expect(r[id].rests, `${id}: stations it stops at`).toBeGreaterThanOrEqual(2);
    expect(r[id].far, `${id}: how far it goes`).toBeGreaterThan(20);
    expect(r[id].back, `${id}: and it comes back`).toBeLessThan(6);
  }
  expect(r.lift.rests, 'the hill lift stops on the way too').toBeGreaterThan(2);
});

test('a frame of the cavern draws less than one of the open road, from inside the car and from outside', async ({ page }, info) => {
  test.setTimeout(limit(240_000));
  const w = watchErrors(page);
  await openRoadTrip(page, TRIP);
  await worldReady(page);
  await start(page, 'ride');
  for (const [k, u, out] of [['city', 0.35, false], ['hall', 0.5, false], ['hall', 0.5, true]] as const) {
    const d = await page.evaluate(([k, u, out]) => {
      const w = window as any;
      w.__rt.route.ensure(4000);
      const p = w.__rtCavern.plan.places.find((q: any) => q.kind === k);
      w.__rt.goTo(p.a + (p.b - p.a) * (u as number));
      if (out) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'o' }));
      w.__rt.run(60, 1 / 30);
      w.__rt.buildAll();
      w.__rt.perf.reset();
      w.__rt.step(1, 1 / 30);
      const r = w.__rt.perf.report();
      let calls = 0, tris = 0;
      for (const q in r.draws) (calls += r.draws[q].calls), (tris += r.draws[q].tris);
      const from = Math.min(...[...w.__rtCavern.land.pieces].map((q: any) => q.s0));
      return { calls, tris, outside: w.__rt.outside.want, behind: w.__rt.drive.s - from };
    }, [k, u, out] as const);
    console.log(`${info.project.name}: ${k}${out ? ' from outside' : ''}: ${d.calls} draw calls, ${Math.round(d.tris / 1000)}k triangles`);
    expect(!!d.outside).toBe(out);
    expect(d.tris, 'there is a cavern to see').toBeGreaterThan(30_000);
    if (out) expect(d.behind, 'and it is there behind the car too').toBeGreaterThan(400);
    // (Measured at up to 200 calls and 1M triangles.)
    expect(d.calls).toBeLessThan(300);
    expect(d.tris).toBeLessThan(1_600_000);
  }
  // Driving on, it is built a step at a time, and the script's own work stays small.
  const max = await page.evaluate(() => {
    const w = window as any;
    w.__rt.perf.reset();
    w.__rt.run(300, 1 / 30);
    return w.__rt.perf.report().max;
  });
  expect(Math.max(max.scenery ?? 0, max.lines ?? 0, max.sky ?? 0), JSON.stringify(max)).toBeLessThan(limit(30));
  w.check();
});

test('driving on into the next place, its card names it; Escape goes back to the start card and the trip goes on from there', async ({ page }) => {
  test.setTimeout(limit(240_000));
  await openRoadTrip(page, TRIP);
  await worldReady(page);
  await start(page, 'ride');
  // From a little before the city, over the line and on.
  await page.evaluate(() => {
    const w = window as any;
    w.__rt.route.ensure(4000);
    const city = w.__rtCavern.plan.places.find((p: any) => p.kind === 'city');
    w.__rt.goTo(city.s0 - 60);
    w.__rt.run(200, 1 / 30);
  });
  await expect.poll(() => page.evaluate(() => ((window as any).__rt.step(1, 1 / 30), document.querySelector('.rtui-place')?.textContent)), { timeout: limit(20_000) }).toMatch(/Under the mountain.*The lamplit city/i);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => (window as any).__rt.hand.mode === 'title', null, { timeout: limit(30_000) });
  await start(page, 'ride');
  const moved = await page.evaluate(() => {
    const w = window as any;
    const s = w.__rt.drive.s;
    w.__rt.run(60, 1 / 30);
    return w.__rt.drive.s - s;
  });
  expect(moved).toBeGreaterThan(5);
});

test('the ropes and cables of the cavern go by their own names in the points: there are no tunnel lamps in it', async ({ page }) => {
  test.setTimeout(limit(240_000));
  const w = watchErrors(page);
  await openRoadTrip(page, 'seed=744106&trip=cavern');
  await worldReady(page);
  await start(page, 'ride');
  const words = await page.evaluate(() => {
    const g = window as any;
    const seen = new Set<string>();
    for (const s of [300, 900, 1600, 2300]) {
      g.__rt.goTo(s);
      g.__rt.buildAll();
      for (let i = 0; i < 45; i++) {
        g.__rt.run(10, 1 / 30);
        document.querySelectorAll('.rtui-toast').forEach((e) => seen.add(e.textContent ?? ''));
      }
    }
    return [...seen].join(' | ');
  });
  expect(words).toMatch(/rope|handrail|lantern cable|city rooftops/);
  expect(words).not.toMatch(/tunnel lamps/);
  w.check();
});
