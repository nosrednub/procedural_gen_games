// Every page loads without errors and actually draws something that moves.
import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { watchErrors, limit } from './helpers';

/** The page's picture changes between two looks (something is animating). */
async function animates(page: Page, sel = '#view') {
  const canvas = page.locator(sel);
  const first = await canvas.screenshot();
  await expect
    .poll(async () => !(await canvas.screenshot()).equals(first), { message: 'the canvas never changed', timeout: limit(20_000), intervals: [400] })
    .toBe(true);
}

for (const scene of ['winter', 'fall', 'village', 'workshop', 'seafloor']) {
  test(`scenes page: ${scene} loads, begins on a tap and animates`, { tag: scene === 'winter' ? '@webkit' : [] }, async ({ page }) => {
    const w = watchErrors(page);
    await page.goto(`/?scene=${scene}&silent`);
    await expect(page.locator('#start')).toBeVisible();
    await page.locator('#start').click();
    await expect(page.locator('#start')).toHaveClass(/gone/);
    await animates(page);
    w.check();
  });
}

test('gallery: tap to begin, a box opens', { tag: '@webkit' }, async ({ page }) => {
  const w = watchErrors(page);
  await page.goto('/gallery.html?silent');
  await page.locator('#start').click();
  await expect(page.locator('#start')).toHaveClass(/gone/);
  await animates(page);
  await page.locator('#boxes .tile').nth(2).click();
  await expect(page.locator('body')).toHaveClass(/opened/);
  await expect(page.locator('#open-title')).toContainText('3');
  await expect(page.locator('#back')).toBeVisible();
  await page.locator('#back').click();
  await expect(page.locator('body')).not.toHaveClass(/opened/);
  w.check();
});

test('screens page loads and offers to fill the screens', { tag: '@webkit' }, async ({ page }) => {
  const w = watchErrors(page);
  await page.goto('/screens.html?silent');
  await expect(page.locator('#note h1')).toHaveText('All Screens');
  await expect(page.locator('#msg')).toContainText('click to fill your screens');
  await page.waitForFunction(() => !!(window as any).__pixelHost);
  w.check();
});

test('screens page: a simulated layout lists one slice per screen', async ({ page }) => {
  const w = watchErrors(page);
  await page.goto('/screens.html?silent&sim=1280x720%2B0%2B0,1280x720%2B1280%2B0');
  await page.waitForFunction(() => !!(window as any).__screens);
  await expect(page.locator('#sim canvas')).toHaveCount(2);
  w.check();
});
