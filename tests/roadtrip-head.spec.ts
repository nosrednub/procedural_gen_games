// The look down at the feet (a rare surprise, or on request) and the corner quick menu.
import type { Page } from '@playwright/test';
import { test, expect, start, isTouchProject, tap, frames, openRoadTrip, worldReady, QUERY, limit } from './helpers';

const look = (page: Page) => page.evaluate(() => (window as any).__head.state().look as number);

async function ready(page: Page, mode: 'ride' | 'play' = 'ride') {
  await start(page, mode);
}

test('L looks down within 1.5 s, and comes back up', async ({ trip: page }, info) => {
  test.skip(isTouchProject(info), 'the L key');
  await ready(page);
  expect(await look(page)).toBeLessThan(0.1);
  await page.keyboard.press('l');
  // (1.5 s of game time: __rt.step poses the head every step and draws once at the end.)
  await page.evaluate(() => (window as any).__rt.step(15, 0.1));
  expect(await look(page), 'looking down 1.5 s after L').toBeGreaterThan(0.85);
  await expect.poll(async () => (await page.evaluate(() => (window as any).__rt.step(5, 0.1)), await look(page)), { timeout: limit(60_000) }).toBeLessThan(0.1);
});

test('a bored child still does not look at his feet by himself in the first 100 seconds', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'game-time logic, the same on every device');
  test.setTimeout(limit(240_000));
  await openRoadTrip(page, QUERY);
  await worldReady(page);
  await start(page, 'ride');
  // (The car held still: the look-down timing is the head's own, and 100 s of driving builds a lot of landscape, slow on GitHub.)
  await page.evaluate(() => ((window as any).__rt.stop(), (window as any).__head.mood({ bored: 1 })));
  const r = await page.evaluate(async () => {
    const w = window as any;
    const head = w.__head.head;
    let peak = 0;
    let glances = 0;
    let steps = 0;
    // (100 frames of 50 ms, 20 times, is 100 s: the head is posed every frame, and nothing is drawn, which is slow on GitHub.)
    for (let i = 0; i < 20; i++) {
      w.__rt.run(100, 0.05);
      steps += 100;
      peak = Math.max(peak, w.__head.state().look);
      if (head.lookUntil > head.lastT) glances++;
      await new Promise((r) => setTimeout(r, 0));
    }
    return { peak, glances, t: head.lastT as number, stepped: steps * 0.05 };
  });
  expect(r.stepped).toBe(100);
  expect(r.t, 'the head itself lived through it').toBeGreaterThan(95);
  expect(r.t, 'game time still inside the quiet first two minutes').toBeLessThan(119);
  expect(r.glances, 'automatic glances down').toBe(0);
  expect(r.peak).toBeLessThan(0.05);
});

// ---- the corner quick menu ----

const ITEMS = ['Tablet', 'You and the car', 'The trip: weather, time, places', 'Map', 'Radio: music / stories', 'Wind the window up', 'Step outside the car', 'Next landscape', 'Look down at your feet', 'Pixel art look', 'Words and scores', 'Back to the start'];

/** Brings the corner button and opens its quick menu (a tap on the picture under a finger; a desktop is made to act as touch). */
async function openMenu(page: Page, info: Parameters<Parameters<typeof test>[2]>[1]) {
  if (isTouchProject(info)) {
    // (On the screen, not from the canvas's own corner: on a phone the canvas is wider than the screen and starts off its left.)
    await page.touchscreen.tap(20, 200);
  } else {
    // (On a desktop the corner button opens the tablet; the quick menu is the touch layout, so ask for it.)
    await page.mouse.move(300, 300);
    await page.mouse.move(340, 320);
    await page.evaluate(() => document.body.classList.add('touch'));
  }
  const corner = page.locator('.rtui-corner');
  await expect(corner).toHaveClass(/on/);
  await corner.click({ force: true });
  await expect(page.locator('.rtui-quick')).toHaveClass(/open/);
}
const item = (page: Page, text: string) => page.locator('.rtui-quick button', { hasText: text });

test('corner menu opens and lists its items', async ({ trip: page }, info) => {
  await ready(page);
  await openMenu(page, info);
  for (const t of ITEMS) await expect(item(page, t)).toHaveCount(1);
});

test('corner menu: "Look down at your feet" makes the head look down', async ({ trip: page }, info) => {
  await ready(page);
  await openMenu(page, info);
  await item(page, 'Look down at your feet').click({ force: true });
  await expect(page.locator('.rtui-quick')).not.toHaveClass(/open/);
  await frames(page, 15, 0.1);
  expect(await look(page)).toBeGreaterThan(0.85);
});

test('corner menu: winding the window up and down', async ({ trip: page }, info) => {
  await ready(page);
  const win = () => page.evaluate(() => (window as any).__rt.env.window as number);
  await openMenu(page, info);
  await item(page, 'Wind the window up').click({ force: true });
  await page.evaluate(() => (window as any).__rt.step(600));
  await frames(page, 3);
  expect(await win()).toBeGreaterThan(0.9);
  await openMenu(page, info);
  await item(page, 'Wind the window down').click({ force: true });
  await page.evaluate(() => (window as any).__rt.step(600));
  await frames(page, 3);
  expect(await win()).toBeLessThan(0.1);
});

test('corner menu: "Back to the start" returns to the title card', async ({ trip: page }, info) => {
  await ready(page);
  await openMenu(page, info);
  await item(page, 'Back to the start').click({ force: true });
  await page.waitForFunction(() => (window as any).__rt.hand.mode === 'title');
  await expect(page.locator('#card')).not.toHaveClass(/gone/);
  await tap(page, page.locator('#ride'));
  await page.waitForFunction(() => (window as any).__rt.hand.mode === 'ride');
});
