// Road Trip's title card and the way into (and out of) a trip.
import { test, expect, watchErrors, openRoadTrip, worldReady, start, tap, isTouchProject, limit } from './helpers';

test('road trip loads with no errors; its card answers within 1.5 s and the ride moves the world', { tag: '@webkit' }, async ({ page }) => {
  const w = watchErrors(page);
  await openRoadTrip(page);
  await expect(page.locator('#card')).toBeVisible();
  await expect(page.locator('#play')).toBeVisible();
  const t0 = Date.now();
  await tap(page, page.locator('#ride'));
  // Either the trip has begun, or the card says it is getting the car ready.
  await page.waitForFunction(
    () => (window as any).__rt?.hand.mode === 'ride' || /getting the car ready/.test(document.querySelector('#modes + p')?.textContent ?? ''),
    null,
    { timeout: 1500 },
  );
  expect(Date.now() - t0).toBeLessThan(2500);
  await page.waitForFunction(() => (window as any).__rt?.hand.mode === 'ride', null, { timeout: limit(90_000) });
  // The car is driving: the road goes by, and the world has drawn.
  const s0 = await page.evaluate(() => (window as any).__rt.drive.s as number);
  await expect.poll(() => page.evaluate(() => (window as any).__rt.drive.s as number), { timeout: limit(90_000) }).toBeGreaterThan(s0 + 2);
  expect(await page.evaluate(() => (window as any).__rt.pass.renderer?.info?.render?.frame ?? 1)).toBeGreaterThan(0);
  w.check();
});

test('a tap before the world is ready shows "getting the car ready" and the ride then starts by itself', { tag: '@webkit' }, async ({ page }) => {
  // Hold back the arm's ready-made shape (the world waits for it), so the card is certainly up before the world is.
  await page.route('**/roadtrip-arm-*.bin', async (route) => {
    await new Promise((r) => setTimeout(r, 4000));
    await route.continue();
  });
  const w = watchErrors(page);
  await openRoadTrip(page);
  expect(await page.evaluate(() => !!(window as any).__rt)).toBe(false);
  await tap(page, page.locator('#ride'));
  await expect(page.getByText('getting the car ready')).toBeVisible({ timeout: 1500 });
  await page.waitForFunction(() => (window as any).__rt?.hand.mode === 'ride', null, { timeout: limit(90_000) });
  await expect(page.getByText('getting the car ready')).toHaveCSS('opacity', '0');
  await expect(page.locator('#card')).toHaveClass(/gone/);
  w.check();
});

test('Ride along starts a ride, Escape returns to the card, Ride again works', { tag: '@webkit' }, async ({ trip }) => {
  await expect(trip.locator('#card')).not.toHaveClass(/gone/);
  await start(trip, 'ride');
  await expect(trip.locator('#card')).toHaveClass(/gone/);
  await trip.keyboard.press('Escape');
  await trip.waitForFunction(() => (window as any).__rt.hand.mode === 'title');
  await expect(trip.locator('#card')).not.toHaveClass(/gone/);
  await start(trip, 'ride');
  await expect(trip.locator('#card')).toHaveClass(/gone/);
});

test('Play starts play, and Escape returns to the card', async ({ trip }) => {
  await start(trip, 'play');
  await expect(trip.locator('#card')).toHaveClass(/gone/);
  await trip.keyboard.press('Escape');
  await trip.waitForFunction(() => (window as any).__rt.hand.mode === 'title');
  await expect(trip.locator('#play')).toBeVisible();
});

test('card buttons work on the first tap under a finger', { tag: '@webkit' }, async ({ trip }, info) => {
  test.skip(!isTouchProject(info), 'touch projects only');
  await trip.locator('#play').tap();
  await trip.waitForFunction(() => (window as any).__rt?.hand.mode === 'play');
});
