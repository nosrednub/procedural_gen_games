// Same seed, same world; and the offline cache takes over on the second visit.
import type { Page } from '@playwright/test';
import { test, expect, openRoadTrip, worldReady, isTouchProject, patch, limit } from './helpers';

/** What the road, the poles and the junctions are like: a fingerprint of the planned world. */
async function load(page: Page, seed: number) {
  await openRoadTrip(page, `seed=${seed}&weather=clear`);
  await worldReady(page);
  return summary(page);
}
async function summary(page: Page) {
  return page.evaluate(() => {
    const r = (window as any).__rt.route;
    r.ensure(6000);
    const n = (v: number) => Math.round(v * 100) / 100;
    const road: number[] = [];
    for (let s = 0; s <= 5000; s += 125) {
      const p = r.at(s);
      road.push(n(p.x), n(p.z), n(p.h), n(r.roadY(s)));
    }
    const sum = {
      road,
      stretches: r.stretches.filter((s: any) => s.s0 < 6000).map((s: any) => [s.biome, s.region, Math.round(s.s0), Math.round(s.s1), Math.round(s.level)]),
      junctions: r.junctions.filter((j: any) => j.s < 6000).map((j: any) => [j.kind, Math.round(j.s)]),
      poles: r.poles.filter((p: any) => p.s0 < 6000).map((p: any) => [Math.round(p.s0), Math.round(p.s1), p.poles.length]),
      crossings: r.crossings.filter((c: any) => c.s0 < 6000).map((c: any) => [c.size, Math.round(c.s0), Math.round(c.s1)]),
    };
    // A plain string hash (FNV-1a) of the whole thing.
    const text = JSON.stringify(sum);
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return { hash: (h >>> 0).toString(16), sizes: [sum.stretches.length, sum.junctions.length, sum.poles.length, sum.crossings.length], text };
  });
}

test('the same seed makes the same world, and a different seed a different one', async ({ trip, browser }, info) => {
  test.skip(isTouchProject(info), 'the planning is the same on every device');
  test.setTimeout(limit(240_000)); // (two more whole loads of Road Trip)
  // (The shared trip page was loaded with seed 744106; two more loads: that seed again, and another.)
  const a = await summary(trip);
  const ctx = await browser.newContext();
  const b = await load(patch(await ctx.newPage()), 744106);
  await ctx.close();
  const ctx2 = await browser.newContext();
  const c = await load(patch(await ctx2.newPage()), 12345);
  await ctx2.close();
  expect(a.sizes[0], 'the summary has stretches in it').toBeGreaterThan(0);
  expect(b.hash).toBe(a.hash);
  expect(c.hash).not.toBe(a.hash);
});

test('offline cache: the second load of Road Trip is run by the service worker', { tag: '@webkit' }, async ({ page }, info) => {
  await openRoadTrip(page);
  await page.waitForFunction(() => navigator.serviceWorker?.ready.then(() => true), null, { timeout: limit(30_000) });
  await page.reload();
  await page.waitForSelector('#ride', { state: 'visible' });
  const controlled = await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: limit(15_000) }).then(() => true, () => false);
  expect(controlled, `service worker controls the page (${info.project.name})`).toBe(true);
  const url = await page.evaluate(() => navigator.serviceWorker.controller!.scriptURL);
  expect(url).toMatch(/sw\.js$/);
});
