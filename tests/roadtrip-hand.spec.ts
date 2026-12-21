// The hand: gestures (Z X C V space), arrow keys, touch drag, and the arm's joint limits.
import type { Page } from '@playwright/test';
import { test, expect, start, isTouchProject, frames } from './helpers';

// Clear weather (no rain: the window stays down and the hand is free to gesture).
const tip = (page: Page) => page.evaluate(() => (window as any).__hand.state().tipAt as [number, number]);

async function ready(page: Page, mode: 'ride' | 'play') {
  await start(page, mode);
}

const GESTURES: [string, string][] = [
  ['z', 'point'],
  ['x', 'palmUp'],
  ['c', 'fist'],
  ['v', 'wave'],
];

for (const [key, pose] of GESTURES) {
  test(`Play: ${key.toUpperCase()} makes the hand ${pose}`, async ({ trip: page }, info) => {
    test.skip(isTouchProject(info), 'keyboard gestures; touch has its own');
    await ready(page, 'play');
    const weight = () => page.evaluate((p) => (window as any).__hand.state().w[p] as number, pose);
    expect(await weight()).toBeLessThan(0.3);
    await page.keyboard.down(key);
    await frames(page, 2);
    expect(await page.evaluate(() => (window as any).__rt.hand.pose)).toBe(pose);
    await expect.poll(async () => (await frames(page, 3), await weight()), { timeout: 60_000 }).toBeGreaterThan(0.6);
    await page.keyboard.up(key);
    await expect.poll(async () => (await frames(page, 3), await weight()), { timeout: 60_000 }).toBeLessThan(0.3);
    expect(await page.evaluate(() => (window as any).__rt.hand.pose)).toBe('flat');
  });
}

test('Play: X turns the forearm over (roll changes)', async ({ trip: page }, info) => {
  test.skip(isTouchProject(info), 'keyboard gestures');
  await ready(page, 'play');
  const roll = () => page.evaluate(() => (window as any).__hand.state().roll as number);
  const before = await roll();
  await page.keyboard.down('x');
  await expect.poll(async () => (await frames(page, 3), await roll()), { timeout: 60_000 }).toBeGreaterThan(before + 0.3);
  await page.keyboard.up('x');
});

test('Play: space pinches (or grips on a rail), and the pose follows', async ({ trip: page }, info) => {
  test.skip(isTouchProject(info), 'keyboard gestures');
  await ready(page, 'play');
  await page.keyboard.down(' ');
  await frames(page, 2);
  const p = await page.evaluate(() => (window as any).__rt.hand.pose as string);
  expect(['pinch', 'grip']).toContain(p);
  await expect.poll(async () => (await frames(page, 3), await page.evaluate((k) => (window as any).__hand.state().w[k] as number, p)), { timeout: 60_000 }).toBeGreaterThan(0.6);
  await page.keyboard.up(' ');
});

for (const mode of ['play', 'ride'] as const) {
  test(`arrow keys move the hand left, right, up and down (${mode})`, async ({ trip: page }, info) => {
    test.skip(isTouchProject(info), 'arrow keys');
    await ready(page, mode);
    const hold = async (key: string, ms: number) => {
      await page.keyboard.down(key);
      await page.evaluate((n) => (window as any).__rt.step(n, 1 / 30), Math.round(ms / 33));
      await page.keyboard.up(key);
      await frames(page, 4);
    };
    // (Each direction is checked from where the last move left the hand, so the reach's edge never gets in the way.)
    let a = await tip(page);
    await hold('ArrowLeft', 700);
    let b = await tip(page);
    expect(b[0], 'left').toBeLessThan(a[0] - 15);
    await hold('ArrowRight', 1400);
    a = await tip(page);
    expect(a[0], 'right').toBeGreaterThan(b[0] + 15);
    await hold('ArrowUp', 600);
    b = await tip(page);
    expect(b[1], 'up (screen y falls)').toBeLessThan(a[1] - 15);
    await hold('ArrowDown', 1200);
    a = await tip(page);
    expect(a[1], 'down').toBeGreaterThan(b[1] + 15);
  });
}

test('touch: a one-finger drag on the picture moves the hand', async ({ trip: page }, info) => {
  await ready(page, 'ride');
  // Synthesised touch pointer events on the canvas (the same events a finger makes, in any engine).
  const drag = (toRef: [number, number]) =>
    page.evaluate(
      ([x, y]) => {
        const c = document.getElementById('view')!;
        const r = c.getBoundingClientRect();
        const at = (rx: number, ry: number) => ({ clientX: r.left + (rx / 1344) * r.width, clientY: r.top + (ry / 756) * r.height });
        const ev = (type: string, p: object) => c.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: 7, isPrimary: true, bubbles: true, cancelable: true, ...p }));
        const w = window as any;
        const [cx, cy] = w.__hand.state().tipAt;
        ev('pointerdown', at(cx, cy));
        ev('pointermove', at(x, y));
        w.__finger = (type: string) => ev(type, at(x, y));
      },
      toRef,
    );
  const lift = () => page.evaluate(() => (window as any).__finger('pointerup'));
  const [x0, y0] = await tip(page);
  await drag([x0 - 140, y0]);
  await expect.poll(async () => (await frames(page, 3), (await tip(page))[0]), { timeout: 60_000 }).toBeLessThan(x0 - 40);
  await lift();
  const [x1] = await tip(page);
  await drag([x1 + 140, y0]);
  await expect.poll(async () => (await frames(page, 3), (await tip(page))[0]), { timeout: 60_000 }).toBeGreaterThan(x1 + 40);
  await lift();
});

test('arm limits: no joint bends past its limit (when the arm has a stress test)', async ({ trip: page }) => {
  await ready(page, 'ride');
  const has = await page.evaluate(() => typeof (window as any).__hand.stress === 'function');
  test.skip(!has, '__hand.stress() does not exist yet: this lights up when the arm rework adds its randomized stress test');
  const res = await page.evaluate(() => (window as any).__hand.stress());
  // Accept a few shapes: an array of violations, or { violations: [...] } / { ok }.
  const bad = Array.isArray(res) ? res : res?.violations ?? (res?.ok === false ? [res] : []);
  expect(bad, 'joints bent past their limits').toEqual([]);
});
