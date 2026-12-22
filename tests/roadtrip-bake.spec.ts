// The arm's mesh comes from the build's bake (arm-bake.ts), small, and matches the one sculpted at runtime.
import { test, expect, QUERY, openRoadTrip, worldReady, watchErrors, patch } from './helpers';

test('Road Trip: the arm comes from the bake, a small file, within tolerance of a fresh sculpt', async ({ page }, info) => {
  patch(page);
  const w = watchErrors(page);
  await openRoadTrip(page, QUERY);
  await worldReady(page);
  expect(await page.evaluate(() => (window as any).__hand.state().baked), 'the arm was baked, not sculpted').toBe(true);

  // The download: well under the 2 MB the lossless bake took (about 0.5 MB now).
  const bytes = await page.evaluate(async () => {
    const e = performance.getEntriesByType('resource').find((r) => /roadtrip-arm[^/]*\.bin$/.test(r.name));
    return e ? (await (await fetch(e.name)).arrayBuffer()).byteLength : -1;
  });
  expect(bytes, 'baked arm file size').toBeGreaterThan(100_000);
  expect(bytes, 'baked arm file size').toBeLessThan(600_000);

  // The same mesh as a fresh sculpt, to the quantization (positions m, normals degrees; arm-bake.ts TOLERANCE).
  const r = await page.evaluate(() => (window as any).__hand.bakeErrors() as Promise<{ diffs: string[]; maxErr: Record<string, number> }>);
  expect(r, 'the bake loaded').not.toBeNull();
  info.annotations.push({ type: 'bake', description: `${bytes} bytes; max errors ${JSON.stringify(r.maxErr)}` });
  expect(r.diffs).toEqual([]);
  expect(r.maxErr.position).toBeGreaterThan(0); // (it is quantized, not a lossless copy by accident)
  expect(r.maxErr.position).toBeLessThan(2.5e-5);
  expect(r.maxErr.normal).toBeLessThan(0.4);
  expect(await page.evaluate(() => (window as any).__hand.checkBake())).toEqual([]);
  w.check();
});
