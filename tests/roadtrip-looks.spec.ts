// "You and the car" (looks.ts, ui-looks.ts): the skin, the top, the paint chosen on the title card.
import { test, expect, openRoadTrip, worldReady, start, frames, limit, isTouchProject, watchErrors, QUERY } from './helpers';
import type { Page } from '@playwright/test';

const fold = (page: Page) => page.evaluate(() => document.querySelector<HTMLButtonElement>('#looks-fold')!.click());
const pick = (page: Page, look: string) => page.evaluate((k) => document.querySelector<HTMLButtonElement>(`[data-look="${k}"]`)!.click(), look);
/** What the arm, the left arm, the legs and the car are coloured with. */
const worn = (page: Page) =>
  page.evaluate(() => {
    const { arm, car, outside } = (window as any).__rt;
    const hex = (c: any) => c.getHexString();
    const paint = outside.body.mesh.material.map((m: any) => hex(m.userData.u.uPaint.value));
    return {
      skin: [arm.mat, arm.left.mat, arm.body3d.mat].map((m: any) => m.uniforms.uSkin.value.toArray().map((v: number) => +v.toFixed(3)).join()),
      ink: [arm.mesh.material[1], arm.left.mesh.material[1], arm.body3d.inkMat].map((m: any) => m.uniforms.uSkin.value.toArray().map((v: number) => +v.toFixed(3)).join()),
      cloth: [arm.mat, arm.left.mat, arm.body3d.mat].map((m: any) => hex(m.uniforms.uCloth.value)),
      paint: [car.paint.toString(16), ...paint],
    };
  });
/** Another top, its shape there and on both arms. */
async function wear(page: Page, sleeve: string) {
  await pick(page, `sleeve:${sleeve}`);
  const kind = ['tee', 'long', 'striped', 'jumper', 'jacket'].indexOf(sleeve || 'tee');
  await page.waitForFunction((k) => (window as any).__rt.arm.mat.uniforms.uKind.value === k, kind, { timeout: limit(20_000) });
}
/** The car as it is built: its body's points, and the lower cabin's colours. */
const built = (page: Page) =>
  page.evaluate(() => {
    const { outside, arm } = (window as any).__rt;
    const sum = (a: ArrayLike<number>) => Array.from(a).reduce((s, v, i) => s + v * (1 + (i % 7)), 0);
    return { body: +sum(outside.body.mesh.geometry.getAttribute('position').array).toFixed(1), lower: +sum(arm.lower.mesh.geometry.getAttribute('aCol').array).toFixed(1) };
  });
/** Another car, there. */
async function drive(page: Page, car: string) {
  const was = await built(page);
  await pick(page, `car:${car}`);
  await expect.poll(async () => (await built(page)).body, { timeout: limit(20_000) }).not.toBe(was.body);
}
const all = (v: string, n = 3) => Array(n).fill(v);
/** The middling colour of the card's two small pictures. */
const pics = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLCanvasElement>('#looks canvas')].map((c) => {
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      const s = [0, 0, 0];
      for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) s[k] += d[i + k];
      return s.map((v) => v / (d.length / 4));
    }),
  );
/** A page of its own, always at noon: the shared one is at whatever hour the tests before it left, and at night every picture is dark. */
async function noon(page: Page) {
  const errors = watchErrors(page);
  await openRoadTrip(page, `${QUERY}&time=0.12`);
  await worldReady(page);
  return errors;
}
const apart = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]));

test('the card: folded away in the seats\' own line, then rows of named swatches, the chosen one ticked', async ({ trip: page }) => {
  const at = await page.evaluate(() => {
    const top = (e: Element) => Math.round(e.getBoundingClientRect().top);
    const b = document.querySelector('#looks-fold')!;
    return { hidden: getComputedStyle(document.querySelector('#looks')!).display, said: b.getAttribute('aria-expanded'), same: top(b) === top(b.parentElement!.firstElementChild!) };
  });
  // (The card is no longer for it, on a phone either: the button is on a line that was there.)
  expect(at).toEqual({ hidden: 'none', said: 'false', same: true });
  await fold(page);
  const rows = await page.evaluate(() =>
    [...document.querySelectorAll('#looks .srow')].map((r) => ({
      name: document.getElementById(r.querySelector('.chips')!.getAttribute('aria-labelledby')!)!.textContent,
      buttons: [...r.querySelectorAll('button')].map((b) => {
        const q = b.getBoundingClientRect();
        const tick = b.querySelector('svg');
        return { name: b.getAttribute('aria-label') ?? b.textContent, on: b.getAttribute('aria-pressed'), small: Math.min(q.width, q.height) < 39.9, out: q.right > innerWidth || q.left < 0, tick: !!tick && getComputedStyle(tick).display !== 'none' };
      }),
    })),
  );
  expect(rows.map((r) => r.name)).toEqual(['Skin', 'Sleeves', 'Colour', 'In the hand', 'The car', 'Paint']);
  for (const r of rows) {
    expect(r.buttons[0], `${r.name}: as it comes is first, and is how it starts`).toMatchObject({ name: r.name === 'In the hand' ? 'Nothing' : 'As it comes', on: 'true' });
    expect(r.buttons.filter((b) => b.on === 'true').length).toBe(1);
    expect(new Set(r.buttons.map((b) => b.name)).size, 'every one has its own name').toBe(r.buttons.length);
    expect(r.buttons.filter((b) => b.small || b.out || !b.name)).toEqual([]);
  }
  await pick(page, 'skin:8');
  const b = page.locator('[data-look="skin:8"]');
  await expect(b).toHaveAttribute('aria-pressed', 'true');
  await expect(b.locator('svg')).toHaveCSS('display', 'block');
  await expect(page.locator('[data-look="skin:"]')).toHaveAttribute('aria-pressed', 'false');
});

test('each choice reaches every part it should, at once, and the small pictures show it', async ({ page }) => {
  test.setTimeout(limit(120_000));
  const errors = await noon(page);
  const was = await worn(page);
  await fold(page);
  const p0 = await pics(page);
  expect(Math.min(...p0.map((c) => c[0] + c[1] + c[2])), 'the pictures are drawn').toBeGreaterThan(30);
  await pick(page, 'skin:10');
  let w = await worn(page);
  expect(w.skin[0]).not.toBe(was.skin[0]);
  expect(w.skin).toEqual(all(w.skin[0]));
  expect(w.ink).toEqual(w.skin);
  const p1 = await pics(page);
  expect(apart(p0[0], p1[0]), 'the arm in the picture').toBeGreaterThan(1.5);
  await pick(page, 'cloth:navy');
  w = await worn(page);
  expect(w.cloth).toEqual(all('34456e'));
  await pick(page, 'paint:yellow');
  w = await worn(page);
  expect(w.paint).toEqual(all('d9a227'));
  const p2 = await pics(page);
  expect(apart(p1[1], p2[1]), 'the car in the picture').toBeGreaterThan(3);
  // (The outside view is put away again: the ride goes on from the seat.)
  expect(await page.evaluate(() => (window as any).__rt.outside.active)).toBe(false);
  // Back as it comes, all as the seed gave it.
  for (const k of ['skin', 'cloth', 'paint']) await pick(page, `${k}:`);
  expect(await worn(page)).toEqual(was);
  errors.check();
});

test('at night the two small pictures are lit as by day, and the ride behind the card stays as dark as it was', async ({ page }) => {
  test.setTimeout(limit(150_000));
  const errors = watchErrors(page);
  await openRoadTrip(page, `${QUERY}&time=0.6`);
  await worldReady(page);
  /** The ride's own picture, drawn again now (small), and its light. */
  const ride = () =>
    page.evaluate(() => {
      const rt = (window as any).__rt;
      rt.step(0);
      const c = document.createElement('canvas');
      c.width = 48;
      c.height = 27;
      const g = c.getContext('2d')!;
      g.drawImage(document.getElementById('view') as HTMLCanvasElement, 0, 0, 48, 27);
      const sky = rt.sky;
      return { px: [...g.getImageData(0, 0, 48, 27).data], light: [sky.night, sky.light.sun.intensity, ...sky.light.sun.color.toArray(), ...sky.light.sun.position.toArray(), ...sky.light.ambient.color.toArray(), sky.fog.near, sky.fog.far] };
    });
  const was = await ride();
  await fold(page);
  const sum = (c: number[]) => c[0] + c[1] + c[2];
  const p = await pics(page);
  expect(Math.min(...p.map(sum)), 'the pictures by day (by night they came to about 100)').toBeGreaterThan(270);
  const now = await ride();
  expect(now.light).toEqual(was.light);
  const off = was.px.reduce((a, v, i) => a + Math.abs(v - now.px[i]), 0) / was.px.length;
  expect(off, 'the ride itself, a value of 255').toBeLessThan(0.6);
  errors.check();
});

test('on a phone the pictures stay in view beside every row, over none that is gone to, in a quarter of the height', async ({ page }) => {
  test.setTimeout(limit(120_000));
  await page.setViewportSize({ width: 390, height: 844 });
  await openRoadTrip(page, QUERY);
  await fold(page);
  for (const [width, height] of [[390, 844], [844, 390]]) {
    await page.setViewportSize({ width, height });
    const rows = await page.evaluate(async () => {
      const out: { row: string; top: number; end: number; tall: number; on: boolean }[] = [];
      const pics = document.querySelector('#looks .pics')!;
      const all = [...document.querySelectorAll<HTMLElement>('#looks .srow')];
      // (Down through the rows, each as high up as it goes, then back up to them.)
      for (const [i, r] of [...all, ...all.slice().reverse()].entries()) {
        const b = r.querySelector('button')!;
        b.scrollIntoView({ block: i < all.length ? 'start' : 'nearest' });
        await new Promise((f) => setTimeout(f, 60));
        const p = pics.getBoundingClientRect();
        const q = b.getBoundingClientRect();
        out.push({ row: b.dataset.look!, top: Math.round(p.top), end: Math.round(p.bottom), tall: p.height / innerHeight, on: document.elementFromPoint(q.left + q.width / 2, q.top + 4) === b || b.contains(document.elementFromPoint(q.left + q.width / 2, q.top + 4)) });
      }
      return out;
    });
    for (const r of rows) {
      expect(r.top, `${width}x${height}, at ${r.row}: the pictures in view`).toBeGreaterThanOrEqual(0);
      expect(r.end).toBeLessThanOrEqual(height);
      expect(r.tall).toBeLessThan(0.26);
      expect(r.on, `${width}x${height}: ${r.row} is not under the pictures`).toBe(true);
    }
  }
});

test('the skins: ten, evenly from very fair to very deep, and each drawn on the arm as its swatch', async ({ trip: page }) => {
  await fold(page);
  const L = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-look^="skin:"].swatch')].map((b) => {
      const c = getComputedStyle(b).backgroundColor.match(/\d+/g)!.map((v) => +v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 116 * Math.cbrt(0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) - 16;
    }),
  );
  expect(L.length).toBe(10);
  expect(L[0]).toBeGreaterThan(86);
  expect(L[9]).toBeLessThan(30);
  const steps = L.slice(1).map((v, i) => L[i] - v);
  expect(Math.min(...steps)).toBeGreaterThan(5);
  expect(Math.max(...steps)).toBeLessThan(9);
  // The lit tone the shader makes of `uSkin` (ink.ts skinTones) is the swatch's colour.
  for (const id of ['2', '6', '10']) {
    await pick(page, `skin:${id}`);
    const [lit, css] = await page.evaluate((id) => {
      const c = (window as any).__rt.arm.mat.uniforms.uSkin.value.toArray().map((v: number) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) ** 0.72));
      return [`rgb(${c.join(', ')})`, getComputedStyle(document.querySelector(`[data-look="skin:${id}"]`)!).backgroundColor];
    }, id);
    expect(lit).toBe(css);
  }
});

test('as it comes is what the seed gave before there was anything to choose', async ({ page, trip }, info) => {
  test.skip(isTouchProject(info), 'the same on every screen');
  test.setTimeout(limit(120_000));
  const skin = all('0.7,0.38,0.25');
  expect(await worn(trip)).toEqual({ skin, ink: skin, cloth: all('e8e4dc'), paint: all('6a5a8a') });
  await openRoadTrip(page, 'seed=2&weather=clear&manual');
  await worldReady(page);
  expect(await worn(page)).toEqual({ skin, ink: skin, cloth: all('e8d06a'), paint: all('8a2a2a') });
});

test('remembered on the device; the address wins; another season or trip keeps them all', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every screen');
  test.setTimeout(limit(150_000));
  const errors = watchErrors(page);
  await openRoadTrip(page, `${QUERY}&skin=8&paint=nonsense`);
  // (The card answers before the world is built.)
  const on = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#looks .on')].map((b) => b.dataset.look));
  expect(await on()).toEqual(['skin:8', 'sleeve:', 'cloth:', 'hold:', 'car:', 'paint:']);
  await worldReady(page);
  // (A long sleeve's shape is fetched only once one is worn.)
  const fetched = (what = 'roadtrip-sleeve') => page.evaluate((w) => performance.getEntriesByType('resource').filter((r) => r.name.includes(w)).length, what);
  expect(await fetched()).toBe(0);
  // (Nor are the other cars.)
  expect([await fetched('car-round'), await fetched('car-camper')]).toEqual([0, 0]);
  await wear(page, 'long');
  expect(await fetched()).toBe(1);
  await drive(page, 'round');
  expect([await fetched('car-round'), await fetched('car-camper')]).toEqual([1, 0]);
  const round = await built(page);
  await pick(page, 'cloth:navy');
  await pick(page, 'paint:mint');
  await pick(page, 'skin:3');
  // (The address named a skin: it names the new one now, or the old would be back at the next visit.)
  expect(await page.evaluate(() => new URLSearchParams(location.search).get('skin'))).toBe('3');
  await Promise.all([page.waitForNavigation(), page.evaluate(() => [...document.querySelectorAll<HTMLButtonElement>('#start button')].find((b) => b.textContent === 'Winter')!.click())]);
  await page.waitForSelector('#ride', { state: 'visible' });
  expect(await page.evaluate(() => location.search)).toContain('season=3');
  expect(await on()).toEqual(['skin:3', 'sleeve:long', 'cloth:navy', 'hold:', 'car:round', 'paint:mint']);
  await worldReady(page);
  const w = await worn(page);
  expect([w.cloth[2], w.paint[0], w.paint[1]]).toEqual(['34456e', '86bfa2', '86bfa2']);
  expect(w.skin[0]).not.toBe('0.7,0.38,0.25');
  expect(await built(page), 'the round car again, from its first frame').toEqual(round);
  expect(await page.evaluate(() => (window as any).__rt.arm.mat.uniforms.uKind.value)).toBe(1);
  errors.check();
});

test('chosen while riding, the arm changes and the ride goes on', async ({ trip: page }) => {
  await start(page, 'ride');
  await frames(page, 2);
  await pick(page, 'skin:9');
  await frames(page, 2);
  expect(await page.evaluate(() => (window as any).__rt.hand.mode)).toBe('ride');
});

/** The arm somewhere, settled, and drawn. (No glance down at the feet meanwhile: it comes when it likes, and moves the whole picture.) */
const settle = (page: Page, how: { tip?: [number, number]; pose?: string; roll?: number; rest?: string; shut?: boolean }) =>
  page.evaluate((h) => {
    const w = window as any;
    const head = w.__head.head;
    head.lookUntil = -1;
    head.lookNext = head.lastT + 120;
    w.__hand.release();
    w.__hand.env({ window: h.shut ? 1 : 0, windowWant: h.shut ? 1 : 0 });
    if (h.pose) w.__hand.force({ pose: h.pose, strength: 1 });
    if (h.roll !== undefined) w.__hand.roll(h.roll);
    if (h.tip) w.__hand.tip(h.tip);
    w.__hand.rest(h.rest ?? false);
    w.__rt.run(h.rest ? 260 : 130);
    w.__rt.step(2);
  }, how);

test('a long sleeve covers the arm to the wrist however it bends and turns: no skin through it, no gap at the cuff', async ({ trip: page }, info) => {
  test.skip(isTouchProject(info), 'most of the arm is off a phone\'s screen');
  test.setTimeout(limit(180_000));
  await start(page, 'ride');
  await wear(page, 'jumper');
  // Pure colours for the arm: green skin, magenta cloth.
  await page.evaluate(() => {
    const u = (window as any).__rt.arm.mat.uniforms;
    u.uSkin.value.setRGB(0.02, 0.9, 0.02);
    u.uCloth.value.setRGB(0.9, 0.0, 0.9);
    u.uCloth2.value.setRGB(0.9, 0.0, 0.9);
  });
  for (const how of [{ tip: [640, 260] }, { tip: [900, 330] }, { tip: [760, 480] }, { tip: [700, 400], pose: 'palmUp', roll: 1 }, { rest: 'top' }, { rest: 'hang' }, { tip: [760, 300], pose: 'point', shut: true }] as const) {
    await settle(page, how as any);
    const r = await page.evaluate(() => {
      const { arm, car } = (window as any).__rt;
      const view = document.querySelector<HTMLCanvasElement>('#view')!;
      const c = document.createElement('canvas');
      (c.width = view.width), (c.height = view.height);
      const g = c.getContext('2d', { willReadFrequently: true })!;
      (window as any).__rt.step(1, 1e-6);
      g.drawImage(view, 0, 0);
      const px = g.getImageData(0, 0, c.width, c.height);
      const at = (b: number, along = 0) => {
        const e = arm.bones[b].matrixWorld.elements;
        const p = car.view.position.clone().set(e[12] + e[0] * along, e[13] + e[1] * along, e[14] + e[2] * along).project(car.view);
        return [((p.x + 1) / 2) * c.width, ((1 - p.y) / 2) * c.height];
      };
      const E = at(1), K = at(5, -0.021), T = at(5, 0.03);
      const is = (x: number, y: number) => {
        const i = (Math.round(y) * c.width + Math.round(x)) * 4;
        if (x < 1 || y < 1 || x >= c.width - 1 || y >= c.height - 1) return 'off';
        const [r, gr, b] = [px.data[i], px.data[i + 1], px.data[i + 2]];
        return gr > 1.6 * Math.max(r, b) && gr > 25 ? 'skin' : r > 1.6 * gr && b > 1.6 * gr ? 'cloth' : r + gr + b < 190 ? 'ink' : 'other';
      };
      const count: Record<string, number> = { skin: 0, cloth: 0, ink: 0, other: 0, off: 0 };
      // Down the forearm from the elbow to the cuff, and either side of its middle.
      const dx = K[0] - E[0], dy = K[1] - E[1], l = Math.hypot(dx, dy);
      const side = Math.min(14, l * 0.1);
      for (let t = 0.04; t < 0.9; t += 0.01) for (const s of [-1, 0, 1]) count[is(E[0] + dx * t - (dy / l) * side * s, E[1] + dy * t + (dx / l) * side * s)]++;
      // Over the cuff to the back of the hand: cloth, then skin, and nothing else between.
      const over: string[] = [];
      for (let t = 0; t <= 1; t += 0.02) over.push(is(K[0] - dx * 0.12 + (T[0] - K[0] + dx * 0.12) * t, K[1] - dy * 0.12 + (T[1] - K[1] + dy * 0.12) * t));
      return { count, over };
    });
    const said = JSON.stringify(how);
    // (Of what is in the picture: in a bend the body sways, and near by all but the cuff may be past its edge.)
    const there = r.count.skin + r.count.cloth + r.count.ink + r.count.other;
    expect(there, `${said}: some of the forearm is in the picture ${JSON.stringify(r.count)}`).toBeGreaterThan(8);
    expect(r.count.cloth / there, `${said}: the forearm is in the sleeve ${JSON.stringify(r.count)}`).toBeGreaterThan(0.9);
    expect(r.count.skin, `${said}: skin above the cuff`).toBe(0);
    // (Up to the skin; past it the line may run on off the hand's edge. One point may be the edge itself, half cloth and half skin.)
    expect(r.over.slice(0, r.over.indexOf('skin') + 3).filter((k) => k === 'other').length, `${said}: something through the cuff: ${r.over}`).toBeLessThan(2);
  }
});

test('a sleeve lies on the door and against the glass, never through them; and changing it moves nothing of the arm', async ({ trip: page }, info) => {
  test.skip(isTouchProject(info), 'the same shader on every screen');
  test.setTimeout(limit(180_000));
  await start(page, 'ride');
  await settle(page, { rest: 'hang' });
  const bones = () => page.evaluate(() => ((window as any).__rt.step(1, 0), (window as any).__rt.arm.bones.flatMap((b: any) => [...b.matrix.elements]) as number[]));
  const was = await bones();
  await wear(page, 'jacket');
  const now = await bones();
  expect(Math.max(...now.map((v, i) => Math.abs(v - was[i]))), 'the same arm in another sleeve').toBeLessThan(1e-4);
  // Paint red what of the cloth is inside the door's section, or out through the glass when it is up.
  await page.evaluate(() => {
    const m = (window as any).__rt.arm.mat;
    (window as any).__frag = m.fragmentShader;
    m.fragmentShader = m.fragmentShader.replace(
      'col = toLinear(clamp(col, 0.0, 1.0)) * uDim;',
      `float inDoor = step(uWinZ - 0.037, vPos.z) * step(vPos.z, uWinZ + 0.027) * step(vPos.y, uWinY.z + uWinY.w * vPos.x - 0.018);
      float out_ = step(uWinZ + 0.0005, vPos.z) * uTestGlass;
      col = vMat.y > 0.5 ? mix(vec3(0.0, 0.0, 1.0), vec3(1.0, 0.0, 0.0), max(inDoor * (1.0 - uTestGlass), out_)) : vec3(0.0, 1.0, 0.0);
      col = toLinear(clamp(col, 0.0, 1.0)) * uDim;`,
    ).replace('uniform float uWinZ;', 'uniform float uWinZ; uniform float uTestGlass;');
    m.uniforms.uTestGlass = { value: 0 };
    m.needsUpdate = true;
  });
  /** Red pixels of the arm's own (not the scenery's): fewer with the arm hidden. `puff`: the sleeve blown up this much (m). */
  const red = (puff?: number) =>
    page.evaluate((puff) => {
      const rt = (window as any).__rt;
      const u = rt.arm.mat.uniforms.uPuff;
      const keep = u.value;
      if (puff !== undefined) u.value = puff;
      const view = document.querySelector<HTMLCanvasElement>('#view')!;
      const c = document.createElement('canvas');
      (c.width = view.width), (c.height = view.height);
      const g = c.getContext('2d', { willReadFrequently: true })!;
      const shot = (on: boolean) => {
        rt.arm.mesh.visible = on;
        rt.step(1, 1e-6);
        g.drawImage(view, 0, 0);
        return g.getImageData(0, 0, c.width, c.height).data;
      };
      const a = shot(true), b = shot(false);
      rt.arm.mesh.visible = true;
      u.value = keep;
      const is = (d: Uint8ClampedArray, i: number, k: number) => d[i + k] > 90 && d[i + k] > 2.6 * d[i + ((k + 1) % 3)] && d[i + k] > 2.6 * d[i + ((k + 2) % 3)];
      let n = 0, blue = 0;
      for (let i = 0; i < a.length; i += 4) {
        // (Changed by the arm, and by much: a brown cow in the field is nearly red too.)
        if (is(a, i, 0) && a[i] > b[i] + 40) n++;
        if (is(a, i, 2)) blue++;
      }
      return { n, blue };
    }, puff);
  try {
    for (const how of [{ rest: 'hang' }, { rest: 'top' }, { tip: [900, 470] }, { tip: [700, 520] }] as const) {
      await settle(page, how as any);
      const r = await red();
      expect(r.blue, 'the sleeve is in the picture').toBeGreaterThan(300);
      expect(r.n, `${JSON.stringify(how)}: cloth in the door`).toBeLessThan(10);
      // (And cloth that is in the door is seen by this: a sleeve far too wide for the arm.)
      if ('rest' in how && how.rest === 'hang') expect((await red(0.05)).n).toBeGreaterThan(60);
    }
    await settle(page, { tip: [760, 300], pose: 'point', shut: true });
    await page.evaluate(() => ((window as any).__rt.arm.mat.uniforms.uTestGlass.value = 1));
    expect((await red()).n, 'cloth out through the glass').toBeLessThan(10);
  } finally {
    await page.evaluate(() => {
      const m = (window as any).__rt.arm.mat;
      m.fragmentShader = (window as any).__frag;
      delete m.uniforms.uTestGlass;
      m.needsUpdate = true;
    });
  }
});

test('the cuff rides up as the arm reaches, and settles back', async ({ trip: page }) => {
  await start(page, 'ride');
  await wear(page, 'long');
  const ride = () => page.evaluate(() => (window as any).__rt.arm.mat.uniforms.uRide.value * 1000);
  // (The body sways with the car, so an arm held in one place still bends and straightens a little: the cuff
  // is 1.4 to 5.6 mm up it near by, 7.7 to 8.5 mm reaching.)
  await settle(page, { tip: [760, 480] });
  expect(await ride(), 'mm, near by').toBeLessThan(6.5);
  await settle(page, { tip: [600, 230] });
  expect(await ride(), 'mm, reaching').toBeGreaterThan(7);
  await settle(page, { tip: [760, 480] });
  expect(await ride(), 'mm, near by again').toBeLessThan(6.5);
});

for (const [weather, top, kind] of [['heavyrain', 'a rain jacket', 4], ['snow', 'a jumper', 3]] as const)
  test(`as it comes, a trip that starts in ${weather} starts in ${top}, in the seed's colour`, async ({ page }, info) => {
    test.skip(isTouchProject(info), 'the same on every screen');
    test.setTimeout(limit(120_000));
    await openRoadTrip(page, `seed=744106&weather=${weather}&manual`);
    await worldReady(page);
    expect(await page.evaluate(() => (window as any).__rt.arm.mat.uniforms.uKind.value)).toBe(kind);
    expect((await worn(page)).cloth).toEqual(all('e8e4dc'));
  });

/** The arm's bones at a string of places, as one row of numbers. */
const track = (page: Page) =>
  page.evaluate(() => {
    const { __rt: rt, __hand: hand } = window as any;
    const out: number[] = [];
    for (const [tip, pose] of [[[640, 260], 'flat'], [[980, 420], 'fist'], [[760, 520], 'point']] as const) {
      hand.force({ pose, strength: 1 });
      hand.tip(tip);
      rt.run(90);
      rt.step(1);
      out.push(...rt.arm.bones.flatMap((b: any) => [...b.matrix.elements]));
    }
    hand.release();
    hand.rest('top');
    rt.run(200);
    rt.step(1);
    out.push(...rt.arm.bones.flatMap((b: any) => [...b.matrix.elements]));
    hand.rest(false);
    return out;
  });

for (const car of ['round', 'camper'] as const)
  test(`the ${car} car: its own inside and outside, its paint, the window as open as ever; and the wagon back again`, async ({ page }, info) => {
    test.setTimeout(limit(150_000));
    const errors = await noon(page);
    const was = await built(page);
    await fold(page);
    const p0 = await pics(page);
    await drive(page, car);
    const now = await built(page);
    expect(now.lower, 'what is below the painting too').not.toBe(was.lower);
    const p1 = await pics(page);
    expect(apart(p0[0], p1[0]), 'the seat\'s picture').toBeGreaterThan(isTouchProject(info) ? 2 : 4);
    expect(apart(p0[1], p1[1]), 'the picture from outside').toBeGreaterThan(0.6);
    // The paint, before and after the change of car.
    await pick(page, 'paint:yellow');
    expect((await worn(page)).paint).toEqual(all('d9a227'));
    // Nothing of the car stands in the child's window, or beyond it where the arm goes; and the arm is measured from the same one.
    const w = await page.evaluate(() => {
      const { outside } = (window as any).__rt;
      const g = outside.body.mesh.geometry;
      const p = g.getAttribute('position').array;
      const ix = g.index.array;
      let hits = 0;
      for (let x = -1.45; x < 0; x += 0.1)
        for (let y = 1.1; y < 1.6; y += 0.05)
          for (let i = 0; i < ix.length; i += 3) {
            const [a, b, c] = [ix[i] * 3, ix[i + 1] * 3, ix[i + 2] * 3];
            const side = (m: number, n: number) => (p[n] - p[m]) * (y - p[m + 1]) - (p[n + 1] - p[m + 1]) * (x - p[m]);
            const [d, e, f] = [side(a, b), side(b, c), side(c, a)];
            if (!((d > 0 && e > 0 && f > 0) || (d < 0 && e < 0 && f < 0))) continue;
            // (Where this triangle is, straight out from the seat: from the leaning glass to half a metre from the car.)
            const s = d + e + f;
            const z = (e * p[a + 2] + f * p[b + 2] + d * p[c + 2]) / s;
            if (z > 0.95 - 0.27 * (y - 1.02) && z < 1.5) hits++;
          }
      return { hits, window: outside.body.window };
    });
    expect(w).toEqual({ hits: 0, window: { x0: -1.55, x1: 0.04, sill: 1.02, top: 1.62, z: 0.98 } });
    // On the road, outside and in again, looking down at the lap.
    await start(page, 'ride');
    await page.evaluate(() => {
      const rt = (window as any).__rt;
      rt.outside.toggle(true);
      rt.run(170);
      rt.step(2);
      rt.outside.toggle(false);
      rt.run(200);
      (window as any).__head.look(2.5);
      rt.run(60);
      rt.step(2);
    });
    await pick(page, 'paint:');
    await drive(page, '');
    expect(await built(page), 'the wagon as it was').toEqual(was);
    errors.check();
  });

test('the arm moves the same whatever the car', async ({ browser }, info) => {
  test.skip(isTouchProject(info), 'the same on every screen');
  test.setTimeout(limit(180_000));
  const rows: number[][] = [];
  for (const car of ['', 'round', 'camper']) {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const errors = watchErrors(page);
    await openRoadTrip(page, `${QUERY}&car=${car}`);
    await worldReady(page);
    await start(page, 'ride');
    rows.push(await track(page));
    errors.check();
    await ctx.close();
  }
  expect(rows[0].length).toBeGreaterThan(1000);
  for (const r of rows.slice(1)) expect(Math.max(...r.map((v, i) => Math.abs(v - rows[0][i])))).toBeLessThan(2e-3);
});

test('another car under the sea, on the left seat: chosen in the address, there from the first frame', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every screen');
  test.setTimeout(limit(120_000));
  const errors = watchErrors(page);
  await openRoadTrip(page, `${QUERY}&trip=sea&side=left&car=camper`);
  await worldReady(page);
  const now = await built(page);
  await drive(page, 'wagon');
  expect((await built(page)).lower).not.toBe(now.lower);
  errors.check();
});
