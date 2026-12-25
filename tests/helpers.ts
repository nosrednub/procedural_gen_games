import { test as base, expect, type Locator, type Page, type TestInfo } from '@playwright/test';

/** A time limit (ms), three times as long on GitHub's slower runners (as playwright.config.ts does for the defaults). */
export const limit = (ms: number) => ms * (process.env.CI ? 3 : 1);

/** Collects page errors and console errors; call `.check()` at the end of a test. */
export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const text = m.text();
    const url = m.location().url;
    // A missing favicon is harmless; pixel-scenes-skill.json is only made by `npm run package`
    // (the scenes page fetches it when "download the skill" is clicked, never at load).
    if (/favicon\.ico/.test(url + text) || /pixel-scenes-skill\.json/.test(url + text)) return;
    // (The browser words a failed fetch without the address: the response handler below names it.)
    errors.push(`console.error: ${text} ${url}`);
  });
  page.on('response', (r) => {
    if (r.status() >= 400 && !/favicon\.ico|pixel-scenes-skill\.json/.test(r.url())) errors.push(`HTTP ${r.status()}: ${r.url()}`);
  });
  return { errors, check: () => expect(errors, 'page and console errors').toEqual([]) };
}

/** A phone-shaped project (touch): chromium-mobile locally, webkit in CI. */
export const isTouchProject = (info: TestInfo) => info.project.name !== 'chromium';

/**
 * Software WebGL draws a frame in seconds on a busy machine, and Playwright's checks wait on animation
 * frames: so no waiting on frames anywhere (polling by timer, no actionability waits: `force`).
 */
export function patch(page: Page): Page {
  const orig = page.waitForFunction.bind(page) as any;
  (page as any).waitForFunction = (fn: any, arg?: any, opts?: any) => orig(fn, arg, { polling: 100, ...opts });
  return page;
}

/** A tap on a phone, a click on a desktop. */
export async function tap(page: Page, loc: Locator) {
  if ((await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) || (await page.evaluate(() => navigator.maxTouchPoints > 0))) await loc.tap({ force: true });
  else await loc.click({ force: true });
}

/** Opens Road Trip silently with a fixed seed and waits for the title card to answer. */
export async function openRoadTrip(page: Page, query = 'seed=744106') {
  await page.goto(`/roadtrip.html?silent&${query}`);
  await page.waitForSelector('#ride', { state: 'visible' });
}

/** True once the world has drawn its first frame (the title card then starts at once). */
export async function worldReady(page: Page) {
  await page.waitForFunction(() => !!(window as any).__rt && !!(window as any).__hand?.state(), null, { timeout: limit(90_000) });
}

/** Ride along or Play from the title card; waits until the mode is live. */
export async function start(page: Page, mode: 'ride' | 'play') {
  await tap(page, page.locator(`#${mode}`));
  await page.waitForFunction((m) => (window as any).__rt?.hand.mode === m, mode, { timeout: limit(90_000) });
}

export async function press(page: Page, key: string, ms = 0) {
  if (ms) {
    await page.keyboard.down(key);
    await page.waitForTimeout(ms);
    await page.keyboard.up(key);
  } else await page.keyboard.press(key);
}

/** (`manual`: the page draws only when the test steps it: see main.ts.) */
export const QUERY = 'seed=744106&weather=clear&manual';

/**
 * Loading Road Trip takes a while, so the tests that only need a running trip share one loaded page per
 * worker (`trip`), put back to the title card with everything let go between tests (`resetTrip`).
 * Tests that are about loading itself, or need a clean world, use the plain `page`.
 */
export const test = base.extend<{ trip: Page; page: Page }, { tripShared: { page: Page; errors: string[] } }>({
  page: async ({ page }, use) => use(patch(page)),
  tripShared: [
    async ({ browser }, use, workerInfo) => {
      const ctx = await browser.newContext(workerInfo.project.use as any);
      const page = patch(await ctx.newPage());
      const w = watchErrors(page);
      await openRoadTrip(page, QUERY);
      await worldReady(page);
      await use({ page, errors: w.errors });
      await ctx.close();
    },
    { scope: 'worker', timeout: limit(180_000) },
  ],
  trip: async ({ tripShared }, use) => {
    await resetTrip(tripShared.page);
    await use(tripShared.page);
    expect(tripShared.errors, 'page and console errors during the trip').toEqual([]);
  },
});
export { expect };

/** Back to the title card, every test aid released. */
export async function resetTrip(page: Page) {
  await page.evaluate(() => {
    const w = window as any;
    w.__hand.release();
    w.__head.mood(null);
    w.__head.hold(null);
    w.__rt.env.windowUser = 0;
    w.__finger?.('pointerup');
    w.__finger = undefined;
    document.querySelector('.rtui-quick')?.classList.remove('open');
    document.querySelector<HTMLButtonElement>('.rtui-tab.open .rtui-x')?.click();
    // (The child and the car as the seed gives them, the part of the card that changes them folded.)
    document.querySelectorAll<HTMLButtonElement>('[data-look$=":"]:not(.on)').forEach((b) => b.click());
    document.querySelector<HTMLButtonElement>('#looks-fold[aria-expanded="true"]')?.click();
    // (A desktop only fakes the touch layout for the quick menu; on a phone the class is the page's own.)
    if (!matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints === 0) document.body.classList.remove('touch');
  });
  // (Every key a test may hold, let go: a held gesture key steers the hand toward its target.)
  for (const k of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'z', 'x', 'c', 'v', ' ']) await page.keyboard.up(k).catch(() => {});
  await page.evaluate(() => (window as any).__rt.play?.clearKeys?.());
  for (let i = 0; i < 3; i++) {
    const m = await page.evaluate(() => (window as any).__rt.hand.mode);
    if (m === 'title') break;
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
  }
  await page.waitForFunction(() => (window as any).__rt.hand.mode === 'title');
  // (Touch projects keep their touch class: it is set again on the first touch.)
}

/**
 * Runs the game n frames of `dt` seconds each, drawing each. (Software WebGL draws a frame in about half a
 * second, so waiting for real frames is far too slow and not repeatable; this is the game's own test aid.)
 */
export const frames = (page: Page, n: number, dt = 0.1) =>
  page.evaluate(([n, dt]) => { for (let i = 0; i < n; i++) (window as any).__rt.step(1, dt); }, [n, dt] as const);

