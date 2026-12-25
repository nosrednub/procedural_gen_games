// Every option there is, on the tablet (ui-tablet.ts, ui-pages.ts): found without knowing any of them, changed there,
// and doing what they say. And the ways to the tablet: the painted one in the seat pocket (pocket.ts), the first ride's line.
import { test, expect, openRoadTrip, worldReady, start, limit, isTouchProject, watchErrors, QUERY } from './helpers';
import type { Page } from '@playwright/test';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { OPTIONS } from '../src/games/roadtrip/options';

type W = any;
const NOON = `${QUERY}&time=0.12`;
/** Quick to draw, where the picture itself is not looked at. */
const PLAIN = `${NOON}&quality=low`;
/** A page of its own, riding (these change what the shared page's tests count on). */
async function ride(page: Page, query = PLAIN) {
  const errors = watchErrors(page);
  if (page.viewportSize()!.width > 1000) await page.setViewportSize({ width: 1000, height: 640 });
  await openRoadTrip(page, query);
  await worldReady(page);
  await start(page, 'ride');
  await page.evaluate(() => {
    (window as W).__same = true;
    (window as W).__rt.run(5);
  });
  return errors;
}
/** The tablet up on a page, by its tab, and that page there. */
async function open(page: Page, id: string) {
  if (!(await page.evaluate(() => !!document.querySelector('.rtui-tab.open')))) await page.keyboard.press('p');
  await page.evaluate((k) => document.querySelector<HTMLButtonElement>(`.rtui-tabs [data-page="${k}"]`)!.click(), id);
  if (['you', 'trip', 'settings'].includes(id)) await page.waitForSelector('.rtui-page [data-opt]', { state: 'attached', timeout: limit(20_000) });
}
/** Press a chip of an option's row on the tablet. */
const choose = (page: Page, opt: string, value: string) =>
  page.evaluate(
    ([o, v]) => {
      const row = document.querySelector(`.rtui-page [data-opt="${o}"]`)!;
      const b = row.querySelector<HTMLButtonElement>(`[data-v="${v}"], [data-look="${o}:${v}"]`)!;
      b.click();
    },
    [opt, value],
  );
/** What a row says is chosen. */
const chosen = (page: Page, opt: string, root = '.rtui-page') =>
  page.evaluate(([o, r]) => [...document.querySelectorAll<HTMLElement>(`${r} [data-opt="${o}"] [aria-pressed="true"]`)].map((b) => b.dataset.v ?? b.dataset.look!.split(':')[1]).join(), [opt, root]);
/** What was chosen comes over the land, the ride still waiting. */
const come = (page: Page, n = 160) => page.evaluate((k) => (window as W).__rt.wait(k, 1 / 60), n);
const world = (page: Page) =>
  page.evaluate(() => {
    const { env, sky, drive } = (window as W).__rt;
    return { night: +sky.night.toFixed(3), rain: +env.rain.toFixed(3), snow: +env.snow.toFixed(3), season: +env.season.toFixed(3), weather: env.weather as string, s: drive.s as number, same: !!(window as W).__same };
  });
/** The view, drawn afresh, small. */
const picture = (page: Page) =>
  page.evaluate(() => {
    (window as W).__rt.wait(1, 0);
    const v = document.getElementById('view') as HTMLCanvasElement;
    const c = Object.assign(document.createElement('canvas'), { width: 32, height: 18 });
    const g = c.getContext('2d')!;
    g.drawImage(v, 0, 0, 32, 18);
    const d = g.getImageData(0, 0, 32, 18).data;
    return [...d];
  });
/** How far apart two small pictures are, a colour of a point of them (0..255). */
const apart = (a: number[], b: number[]) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / (a.length * 0.75);

test('every option the address can carry is in the list, and every one of a player\'s is on the tablet', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the source is the same for both');
  // Everything the page loads, from its own script on.
  const root = 'src/games/roadtrip';
  const files = new Map<string, string>();
  const walk = (f: string) => {
    if (files.has(f)) return;
    const text = readFileSync(f, 'utf8');
    files.set(f, text);
    for (const m of text.matchAll(/(?:from|import)\s*\(?\s*'(\.[^']+)'/g)) {
      const to = join(dirname(f), m[1]);
      const at = [to, `${to}.ts`, `${to}/index.ts`].find((x) => /\.ts$/.test(x) && existsSync(x));
      if (at) walk(at);
    }
  };
  walk(`${root}/main.ts`);
  expect(files.size, 'the files the game is made of are found').toBeGreaterThan(60);
  const read = new Map<string, string>();
  // (Read by a name that is not written out: only where the names are listed, and those lists are read here too.)
  const lists = [`${root}/looks.ts`, `${root}/choices.ts`, `${root}/main.ts`, `${root}/ui-pages.ts`];
  for (const [f, text] of files) {
    if (!text.includes('URLSearchParams')) continue;
    const names = new Set([...text.matchAll(/(\w+)(?:: URLSearchParams)?(?:\s*=\s*|\s*\)\s*\{|: )new URLSearchParams\(/g)].map((m) => m[1]));
    for (const m of text.matchAll(/(\w+)\s*:\s*URLSearchParams/g)) names.add(m[1]);
    const by = [...names].map((n) => `\\b${n}`).concat('URLSearchParams\\([^)]*\\)');
    for (const m of text.matchAll(new RegExp(`(?:${by.join('|')})\\.(?:get|has)\\(([^)]*)\\)`, 'g'))) {
      const lit = /^'(\w+)'$/.exec(m[1]);
      if (lit) read.set(lit[1], f);
      else expect(lists, `${f} reads an option by a name this test can't see: ${m[0]}`).toContain(f);
    }
  }
  for (const m of files.get(`${root}/main.ts`)!.matchAll(/\bnum\('(\w+)'/g)) read.set(m[1], 'main.ts');
  for (const m of /const KEYS[^=]*= \[([^\]]*)\]/.exec(files.get(`${root}/choices.ts`)!)![1].matchAll(/'(\w+)'/g)) read.set(m[1], 'choices.ts');
  for (const m of /export type Look = ([^;]*);/.exec(files.get(`${root}/looks.ts`)!)![1].matchAll(/'(\w+)'/g)) read.set(m[1], 'looks.ts');
  expect(read.size).toBeGreaterThan(20);
  const listed = OPTIONS.map((o) => o.name);
  expect([...read].filter(([k]) => !listed.includes(k)), 'options read from the address and missing from options.ts').toEqual([]);
  expect(listed.filter((k) => !read.has(k)), 'options in options.ts that nothing reads').toEqual([]);

  await ride(page);
  for (const id of ['you', 'trip', 'settings'] as const) {
    await open(page, id);
    const there = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.rtui-page [data-opt]')].map((e) => e.dataset.opt!));
    for (const o of OPTIONS.filter((x) => x.tablet === id)) expect(there, `${o.name} (${o.what}) on the page "${id}"`).toContain(o.name);
  }
});

test('the hour, the weather and the season change at once, the ride waiting where it was; "as it comes" gives them back', async ({ page }) => {
  test.setTimeout(limit(150_000));
  const errors = await ride(page, `${QUERY}&quality=low`);
  await open(page, 'trip');
  const was = await world(page);
  const day = await picture(page);
  expect(was.night).toBeLessThan(0.2);
  await choose(page, 'time', '0.6');
  expect(await chosen(page, 'time')).toBe('0.6');
  // (Over the land, not in one frame.)
  await come(page, 10);
  expect((await world(page)).night).toBeLessThan(0.9);
  await come(page);
  expect((await world(page)).night, 'night').toBeGreaterThan(0.95);
  expect(apart(await picture(page), day), 'the picture is another').toBeGreaterThan(20);
  await choose(page, 'time', '0.12');
  await come(page);
  expect((await world(page)).night).toBe(0);
  const noon = await picture(page);
  // The weather: the address named one, and says the new one.
  expect(await chosen(page, 'weather')).toBe('clear');
  await choose(page, 'weather', 'heavyrain');
  await come(page, 200);
  expect(await world(page)).toMatchObject({ weather: 'heavyrain' });
  expect((await world(page)).rain).toBeGreaterThan(0.8);
  expect(apart(await picture(page), noon)).toBeGreaterThan(4);
  expect(new URL(page.url()).searchParams.get('weather')).toBe('heavyrain');
  expect(new URL(page.url()).searchParams.has('time'), 'the address named no hour, and still names none').toBe(false);
  await choose(page, 'weather', 'clear');
  await come(page, 200);
  expect((await world(page)).rain).toBeLessThan(0.05);
  await choose(page, 'season', '3');
  await come(page, 200);
  expect((await world(page)).season).toBeCloseTo(3, 1);
  expect(apart(await picture(page), noon), 'snow').toBeGreaterThan(4);
  // Back as they would have been.
  for (const k of ['time', 'season', 'weather']) await choose(page, k, '');
  await come(page, 260);
  const back = await world(page);
  expect(back.season).toBeCloseTo(was.season, 1);
  expect(back.night).toBeCloseTo(was.night, 1);
  expect(back.s, 'the car stood still all the while').toBe(was.s);
  expect(back.same, 'the page was never loaded again').toBe(true);
  expect(new URL(page.url()).searchParams.has('weather')).toBe(false);
  // Chosen, and the tablet put away at once: the change goes on coming as the ride does.
  for (const [k, v] of [['time', '0.6'], ['weather', 'heavyrain'], ['season', '1']]) await choose(page, k, v);
  await come(page, 3);
  await page.keyboard.press('p');
  await page.evaluate(() => (window as W).__rt.run(300));
  const went = await world(page);
  expect(went).toMatchObject({ night: 1, weather: 'heavyrain' });
  expect(went.rain).toBeGreaterThan(0.8);
  expect(went.season).toBeCloseTo(1, 1);
  expect((await world(page)).s).toBeGreaterThan(was.s + 5);
  expect(await page.evaluate(() => Object.entries((window as W).__rt.env).filter(([, v]) => typeof v === 'number' && !Number.isFinite(v)).map(([k]) => k))).toEqual([]);
  errors.check();
});

test('you and the car: the seat and every look change at once and are kept, and the pictures over the rows show it', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on both');
  test.setTimeout(limit(150_000));
  const errors = await ride(page);
  await open(page, 'you');
  const pics = () =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLCanvasElement>('.rtui-page .pics canvas')].map((c) => {
        const g = Object.assign(document.createElement('canvas'), { width: 24, height: 18 }).getContext('2d')!;
        g.drawImage(c, 0, 0, 24, 18);
        return [...g.getImageData(0, 0, 24, 18).data];
      }),
    );
  await expect.poll(async () => (await pics()).length).toBe(2);
  const before = await pics();
  const last = await page.evaluate(() =>
    ['skin', 'sleeve', 'cloth', 'hold', 'car', 'paint'].map((k) => {
      const b = [...document.querySelectorAll<HTMLButtonElement>(`.rtui-page [data-opt="${k}"] button`)].pop()!;
      b.click();
      return [k, b.dataset.look!.split(':')[1]] as const;
    }),
  );
  for (const [k, v] of last) expect(await chosen(page, k), k).toBe(v);
  const now = Object.fromEntries(last);
  // (Another top and another car are fetched and built.)
  await expect.poll(async () => page.evaluate(() => (window as W).__rt.arm.mat.uniforms.uKind.value), { timeout: limit(20_000) }).toBeGreaterThan(0);
  await expect.poll(async () => apart((await pics())[1], before[1]), { timeout: limit(20_000) }).toBeGreaterThan(3);
  expect(apart((await pics())[0], before[0])).toBeGreaterThan(3);
  expect(await page.evaluate(() => (window as W).__rt.hold.held?.kind ?? (window as W).__rt.hold.held)).toBeTruthy();
  await choose(page, 'side', 'left');
  expect(await page.evaluate(() => document.body.classList.contains('rt-left'))).toBe(true);
  expect(await chosen(page, 'side')).toBe('left');
  expect((await world(page)).same).toBe(true);
  // Kept on the device, and shown by the card the next time.
  await openRoadTrip(page, PLAIN);
  await worldReady(page);
  for (const [k, v] of Object.entries(now)) expect(await page.evaluate((s) => document.querySelector(`#looks [data-look="${s}"]`)!.getAttribute('aria-pressed'), `${k}:${v}`), k).toBe('true');
  expect(await page.evaluate(() => document.body.classList.contains('rt-left'))).toBe(true);
  errors.check();
});

test('settings: pixel art and the picture\'s quality change at once and are kept', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on both');
  const errors = await ride(page, NOON);
  await open(page, 'settings');
  /** How many shades the picture is drawn in (fewer as pixel art; its pixels are larger too, on a large screen). */
  const shades = () => page.evaluate(() => ((window as W).__rt.wait(1, 0), (window as W).__rt.pass.u.levels.value as number));
  const full = await shades();
  expect(await chosen(page, 'pixel')).toBe('');
  await choose(page, 'pixel', '1');
  expect(await shades(), 'pixel art').toBeLessThan(full * 0.8);
  await page.keyboard.press('p');
  // K, the key for the same thing, changes what the row says.
  await page.keyboard.press('k');
  expect(await shades()).toBe(full);
  await open(page, 'settings');
  expect(await chosen(page, 'pixel')).toBe('');
  const scale = () => page.evaluate(() => (window as W).__rt.quality.settings);
  const high = JSON.stringify(await scale());
  await choose(page, 'quality', 'low');
  expect(JSON.stringify(await scale())).not.toBe(high);
  expect(await chosen(page, 'quality')).toBe('low');
  const low = JSON.stringify(await scale());
  await openRoadTrip(page, NOON);
  await worldReady(page);
  expect(JSON.stringify(await scale()), 'the next visit too').toBe(low);
  errors.check();
});

test('a new trip begins only with "Set off", with what was asked for, and keeps what else was chosen', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on both');
  test.setTimeout(limit(150_000));
  const errors = await ride(page, 'manual&weather=clear&quality=low&biome=farm');
  await open(page, 'trip');
  // (A visit that asked for no world has one all the same, and says which.)
  const seed = await page.evaluate(() => (window as W).__rt.route.seed as number);
  await expect(page.locator('.rtui-link')).toContainText(`This trip is number ${seed}.`);
  await choose(page, 'season', '2');
  // A part of the world without this landscape: said in words, not refused.
  await choose(page, 'region', 'Alps');
  await expect(page.locator('.rtui-next')).toContainText('There is no farmland in the Alps');
  expect(await chosen(page, 'biome')).toBe('');
  const offered = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.rtui-page [data-opt="biome"] button')].filter((b) => b.offsetParent).map((b) => b.dataset.v));
  expect(offered).not.toContain('farm');
  expect(offered).toContain('mountain');
  await choose(page, 'biome', 'mountain');
  await page.evaluate(() => document.querySelector<HTMLButtonElement>('.rtui-page [data-opt="tunnel"]')!.click());
  // A special trip has none of these, and says so.
  await choose(page, 'trip', 'moon');
  expect(await page.evaluate(() => document.querySelector<HTMLElement>('.rtui-page [data-opt="region"]')!.offsetParent)).toBeNull();
  await choose(page, 'trip', '');
  expect((await world(page)).same, 'nothing has left the ride').toBe(true);
  expect(new URL(page.url()).searchParams.has('region')).toBe(false);
  await page.evaluate(() => document.querySelector<HTMLButtonElement>('.rtui-go .go')!.click());
  await page.waitForFunction(() => !(window as W).__same && !!document.getElementById('ride'), null, { timeout: limit(60_000) });
  const q = new URL(page.url()).searchParams;
  expect(Object.fromEntries([...q].filter(([k]) => ['region', 'biome', 'tunnel', 'weather', 'season', 'town', 'trip'].includes(k)))).toEqual({ region: 'alps', biome: 'mountain', tunnel: '1', weather: 'clear', season: '2' });
  expect(q.get('seed'), 'another world').not.toBe(String(seed));
  await worldReady(page);
  // The card shows the same.
  const on = await page.evaluate(() => [...document.querySelectorAll('#start .chips button.on')].map((b) => b.textContent));
  for (const t of ['Mountain pass', 'Alps', 'Autumn', 'Clear']) expect(on).toContain(t);
  expect(await page.evaluate(() => (window as W).__rt.route.stretchAt((window as W).__rt.drive.s).biome)).toBe('mountain');
  errors.check();
});

test('the card and the tablet say the same of the trip, whichever changed it; a special trip has no weather to choose', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on both');
  test.setTimeout(limit(150_000));
  await ride(page, `${QUERY}&time=0.6&season=3`);
  await open(page, 'trip');
  expect([await chosen(page, 'time'), await chosen(page, 'season'), await chosen(page, 'weather')]).toEqual(['0.6', '3', 'clear']);
  await choose(page, 'time', '0.345');
  await choose(page, 'weather', 'fog');
  await page.keyboard.press('p');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => (window as W).__rt.hand.mode === 'title');
  const on = await page.evaluate(() => [...document.querySelectorAll('#start .chips button.on')].map((b) => b.textContent));
  for (const t of ['Sunset', 'Fog', 'Winter']) expect(on).toContain(t);
  await openRoadTrip(page, 'seed=744106&manual&trip=moon');
  await worldReady(page);
  await start(page, 'ride');
  await open(page, 'trip');
  expect(await page.evaluate(() => ['time', 'weather', 'season'].filter((k) => document.querySelector(`.rtui-page [data-opt="${k}"]`)))).toEqual([]);
  await expect(page.locator('.rtui-now')).toContainText('nothing to choose');
  expect(await chosen(page, 'trip')).toBe('moon');
});

test('the whole tablet by the keyboard alone: every row reached, a choice made, the page turned', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on both');
  await ride(page);
  await page.keyboard.press('p');
  const at = () =>
    page.evaluate(() => {
      const a = document.activeElement as HTMLElement;
      const r = a?.closest('.chips, .rtui-prefs-chips, .rtui-row, .rtui-reset, .rtui-link, .rtui-go, .rt-strip');
      const rows = [...document.querySelectorAll('.rtui-page .chips, .rtui-page .rtui-prefs-chips, .rtui-page .rtui-row, .rtui-page .rtui-reset, .rtui-page .rtui-link, .rtui-page .rtui-go, .rtui-radio .rt-strip')].filter((x) => (x as HTMLElement).offsetParent);
      return { row: r ? rows.indexOf(r) : -1, of: rows.length, outline: a ? getComputedStyle(a).outlineStyle : '', v: a?.dataset?.v };
    });
  for (const [key, id] of [['2', 'you'], ['3', 'trip'], ['7', 'settings']]) {
    await page.keyboard.press(key);
    await page.waitForSelector('.rtui-page [data-opt]', { state: 'attached' });
    expect(await page.evaluate(() => document.querySelector<HTMLElement>('.rtui-tabs [aria-pressed="true"]')!.dataset.page)).toBe(id);
    const { of } = await at();
    expect(of).toBeGreaterThan(6);
    for (let i = 0; i < of; i++) {
      await page.keyboard.press('ArrowDown');
      const a = await at();
      expect(a.row, `row ${i} of ${id}`).toBe(i);
      expect(a.outline, 'it is seen where the keys are').not.toBe('none');
    }
    for (let i = 0; i <= of; i++) await page.keyboard.press('ArrowUp');
    expect((await at()).row).toBe(-1);
  }
  await page.keyboard.press('3');
  await page.keyboard.press('ArrowDown');
  expect((await at()).v, 'into the row at what is chosen').toBe('0.12');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  expect(await chosen(page, 'time')).toBe('0.345');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowRight');
  expect(await page.evaluate(() => document.querySelector<HTMLElement>('.rtui-tabs [aria-pressed="true"]')!.dataset.page), 'no row gone to: the page turns').toBe('map');
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => [document.querySelector('.rtui-tab')!.classList.contains('open'), (window as W).__rt.hand.mode])).toEqual([false, 'ride']);
});

for (const [w, h] of [[390, 844], [844, 390]])
  test(`${w} x ${h}: every control of the tablet can be reached and is large enough for a thumb`, async ({ page }, info) => {
    test.skip(!isTouchProject(info), 'a phone');
    await page.setViewportSize({ width: w, height: h });
    const errors = await ride(page);
    for (const id of ['score', 'you', 'trip', 'map', 'badges', 'journal', 'settings']) {
      await open(page, id);
      await page.waitForTimeout(id === 'score' ? 900 : 50); // (lifted)
      const bad = await page.evaluate(() => {
        const out: string[] = [];
        for (const b of document.querySelectorAll<HTMLElement>('.rtui-screen button, .rtui-screen input')) {
          if (!b.offsetParent) continue;
          const name = b.getAttribute('aria-label') || b.textContent || b.title;
          if (!b.closest('.rtui-tabs, .rtui-radio')) b.scrollIntoView({ block: 'center' });
          const r = b.getBoundingClientRect();
          const x = (r.left + r.right) / 2;
          const y = (r.top + r.bottom) / 2;
          const top = document.elementFromPoint(x, y);
          if (r.left < 0 || r.right > innerWidth || y < 0 || y > innerHeight || !top || !(b === top || b.contains(top))) out.push(`${name}: covered or off the screen (${(top as HTMLElement)?.className})`);
          // (The radio's own little volume line is thin, and has its keys and the Settings page besides.)
          if (b.offsetHeight < 40 && !(b.closest('.rtui-radio') && b.tagName === 'INPUT')) out.push(`${name}: ${b.offsetHeight} px high`);
          if (b.offsetWidth < 40) out.push(`${name}: ${b.offsetWidth} px wide`);
        }
        return out;
      });
      expect(bad, id).toEqual([]);
    }
    errors.check();
  });

test('on an upright iPad the pictures that stay in view are as wide as the rows: none shows beside them', async ({ page }, info) => {
  test.skip(!isTouchProject(info), 'an iPad');
  await page.setViewportSize({ width: 820, height: 1180 });
  const errors = await ride(page);
  for (const [id, stays, rows] of [['you', '.pics', '.srow'], ['trip', '.rtui-view', '.rtui-now .chips']]) {
    await open(page, id);
    const [pic, row] = await page.evaluate(([a, b]) => [a, b].map((q) => {
      const page = document.querySelector('.rtui-page')!;
      const all = [...page.querySelectorAll<HTMLElement>(q)].map((e) => [e.offsetLeft, e.offsetLeft + e.offsetWidth]);
      return [Math.min(...all.map((v) => v[0])), Math.max(...all.map((v) => v[1]))];
    }), [stays, rows]);
    expect(pic[0], `${id}: from the left edge`).toBeLessThanOrEqual(row[0] + 2);
    expect(pic[1], `${id}: to the right one`).toBeGreaterThanOrEqual(row[1] - 2);
  }
  errors.check();
});

test('the tablet in the seat pocket opens it, from either seat: a click or a tap, not a drag', async ({ page }, info) => {
  const finger = isTouchProject(info);
  if (finger) await page.setViewportSize({ width: 844, height: 390 });
  const errors = await ride(page);
  const up = () => page.evaluate(() => document.querySelector('.rtui-tab')!.classList.contains('open'));
  /** Where it is seen, and whether what is drawn there is it: its glow changes the picture just there. */
  const spot = () =>
    page.evaluate(() => {
      const c = (window as W).__rt.pocket.corners() as [number, number][];
      const ys = c.map((p) => p[1]);
      return [c.reduce((a, p) => a + p[0], 0) / 4, (Math.min(...ys) + Math.min(innerHeight, Math.max(...ys))) / 2] as [number, number];
    });
  /** A finger from one place to another (synthetic: a drag that Playwright's touch has not got). */
  const drag = (from: [number, number], to: [number, number]) =>
    page.evaluate(
      ([a, b]) => {
        const v = document.getElementById('view')!;
        const ev = (type: string, [x, y]: number[]) => v.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y }));
        ev('pointerdown', a);
        for (let i = 1; i <= 5; i++) ev('pointermove', [a[0] + ((b[0] - a[0]) * i) / 5, a[1] + ((b[1] - a[1]) * i) / 5]);
        ev('pointerup', b);
      },
      [from, to],
    );
  for (const side of ['right', 'left']) {
    if (side === 'left') {
      await open(page, 'you');
      await choose(page, 'side', 'left');
      await page.keyboard.press('p');
      await page.waitForTimeout(700);
    }
    await page.evaluate(() => (window as W).__rt.step(3));
    const [x, y] = await spot();
    expect(side === 'right' ? x < 844 / 2 : x > 844 / 2 - 100, `${side}: in the seat in front`).toBe(true);
    const away: [number, number] = [x + (side === 'right' ? 90 : -90), y - 80];
    if (finger) {
      await drag([x, y], away);
      expect(await up(), 'a drag that begins there is the hand\'s').toBe(false);
      await page.touchscreen.tap(...away);
      expect(await up(), 'beside it').toBe(false);
      await page.touchscreen.tap(x, y);
    } else {
      await page.mouse.move(...away);
      expect(await page.evaluate(() => getComputedStyle(document.getElementById('view')!).cursor), 'a mouse moved is seen').not.toBe('none');
      await page.mouse.move(x, y);
      expect(await page.evaluate(() => getComputedStyle(document.getElementById('view')!).cursor)).toBe('pointer');
      // (By day the news alone lights it to a third.)
      await expect.poll(() => page.evaluate(() => ((window as W).__rt.step(1), (window as W).__rt.pass.u.tabK.value)), { message: 'its screen glows' }).toBeGreaterThan(0.7);
      await page.mouse.down();
      await page.mouse.move(...away);
      await page.mouse.up();
      expect(await up()).toBe(false);
      await page.mouse.click(x, y);
    }
    expect(await up(), side).toBe(true);
    await page.keyboard.press('p');
  }
  errors.check();
});

test('the first ride on a device points to the tablet once; not with the words off, nor once it has been lifted', async ({ page }) => {
  test.setTimeout(limit(150_000));
  const tip = () => page.evaluate(() => { const t = document.getElementById('tip')!; return t.classList.contains('now') ? t.textContent! : ''; });
  await ride(page);
  await page.evaluate(() => (window as W).__rt.run(300));
  expect(await tip(), 'the line about the controls first').toBe('');
  await page.evaluate(() => (window as W).__rt.run(360));
  expect(await tip()).toMatch(/tablet|corner/);
  expect(await tip()).toContain('the weather');
  await page.evaluate(() => (window as W).__rt.run(700));
  expect(await tip(), 'gone again').toBe('');
  expect(await page.evaluate(() => localStorage.getItem('rt.tablet')), 'the next ride knows').toBe('1');
  // Found without being told.
  await page.evaluate(() => localStorage.removeItem('rt.tablet'));
  await ride(page);
  // With the words off there is no such line, and it is not used up.
  const words = (label: string) =>
    page.evaluate((t) => {
      const row = [...document.querySelectorAll('#start > *')].find((r) => /^Words and scores/.test(r.textContent!))!;
      [...row.querySelectorAll('button')].find((b) => b.textContent!.trim() === t)!.click();
    }, label);
  await words('Off');
  await page.evaluate(() => (window as W).__rt.run(700));
  expect(await tip()).toBe('');
  expect(await page.evaluate(() => localStorage.getItem('rt.tablet'))).toBeNull();
  await words('All');
  await open(page, 'map');
  await page.keyboard.press('p');
  await page.evaluate(() => (window as W).__rt.run(700));
  expect(await tip()).toBe('');
});

test('left alone, the game is the one it was: the tablet\'s pages are not fetched before the ride has settled, nor looked at', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on both');
  const got: string[] = [];
  page.on('request', (r) => /ui-pages/.test(r.url()) && got.push(r.url()));
  await openRoadTrip(page, NOON);
  await worldReady(page);
  expect(got).toEqual([]);
  await start(page, 'ride');
  await page.keyboard.press('p');
  await page.evaluate(() => document.querySelector<HTMLButtonElement>('.rtui-tabs [data-page="trip"]')!.click());
  await page.waitForSelector('.rtui-page [data-opt]', { state: 'attached', timeout: limit(20_000) });
  expect(got.length).toBeGreaterThan(0);
  await page.keyboard.press('p');
  await expect.poll(() => page.evaluate(() => document.querySelector('.rtui-page')!.childElementCount), { message: 'put away, nothing of it is left running' }).toBe(0);
});
