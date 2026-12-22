// Powder Run.
import { test, expect, watchErrors, isTouchProject, tap, limit } from './helpers';

test('ski: loads without errors, begins on a tap and steers when the left side is held', { tag: '@webkit' }, async ({ page }, info) => {
  const w = watchErrors(page);
  await page.goto('/ski.html?silent');
  await page.waitForFunction(() => !!(window as any).__ski);
  const st = () => page.evaluate(() => (window as any).__ski.state as { state: string; heading: number; x: number; metres: number });
  expect((await st()).state).toBe('title');
  await tap(page, page.locator('#card'));
  await expect.poll(async () => (await st()).state, { timeout: limit(15_000) }).toBe('play');
  // Hold the left of the picture (a finger) or the left arrow (a keyboard): the skier turns that way.
  const h0 = (await st()).heading;
  if (isTouchProject(info)) {
    await page.evaluate(() => {
      const c = document.getElementById('view')!;
      const o = { pointerType: 'touch', pointerId: 3, isPrimary: true, bubbles: true, cancelable: true, clientX: 10, clientY: innerHeight / 2 };
      c.dispatchEvent(new PointerEvent('pointerdown', o));
      (window as any).__lift = () => c.dispatchEvent(new PointerEvent('pointerup', o));
    });
  } else await page.keyboard.down('ArrowLeft');
  await expect.poll(async () => (await st()).heading, { timeout: limit(15_000) }).toBeLessThan(h0);
  await expect.poll(async () => (await st()).x, { timeout: limit(15_000) }).toBeLessThan(-0.5);
  w.check();
});
