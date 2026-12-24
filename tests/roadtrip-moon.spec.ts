// The third special trip (trips.ts), "On the moon": chosen on the start card, the same moon for the same seed, up
// through the cloud and among the stars with the Earth below, every place reached with nothing in the road, a car
// and a hand that weigh little, lamps that light one another, a town that goes about its day, the Luna on the far
// side; and nothing of it fetched on the open road.
import type { Page } from '@playwright/test';
import { test, expect, openRoadTrip, worldReady, start, tap, watchErrors, isTouchProject, limit } from './helpers';

const TRIP = 'seed=7&manual&trip=moon';
const PLACES = ['up', 'plain', 'landing', 'town', 'canyon', 'far'];

/** The same moon: its road, its places, and the ground and all that stands on it round s, as one hash. */
const fingerprint = (page: Page, s: number) =>
  page.evaluate((s) => {
    const w = window as any;
    w.__rt.goTo(s);
    w.__rt.buildAll();
    const { plan, land } = w.__rtMoon;
    let h = 2166136261;
    const mix = (v: number) => (h = Math.imul(h ^ (Math.round(v * 100) | 0), 16777619));
    for (const p of plan.places.slice(0, 6)) for (const v of [p.s0, p.s1, p.seed]) mix(v);
    for (const p of land.round(s)) for (let i = 0; i < p.solid.pos.n; i += 7) mix(p.solid.pos.a[i]);
    return (h >>> 0).toString(16);
  }, s);

test('the start card: "On the moon" can be picked, and speaks for itself; the open road fetches none of it', async ({ page }) => {
  test.setTimeout(limit(240_000));
  const asked: string[] = [];
  page.on('request', (r) => asked.push(r.url()));
  await openRoadTrip(page, 'seed=7&manual');
  await worldReady(page);
  expect(asked.filter((u) => /\/trip-[a-z]/.test(u)), 'the open road fetches none of any trip').toEqual([]);
  expect(await page.evaluate(() => (window as any).__rtMoon), 'and runs none of it').toBeUndefined();
  await tap(page, page.getByRole('button', { name: 'On the moon' }));
  await page.waitForURL(/trip=moon/);
  await worldReady(page);
  expect(asked.some((u) => /trip-moon/.test(u)), 'the trip is fetched when it is chosen').toBe(true);
  expect(asked.filter((u) => /trip-(sea|cavern)/.test(u)), 'and neither of the others with it').toEqual([]);
  const card = page.locator('#card');
  await expect(card).toContainText('down onto the moon');
  expect(await card.innerText()).not.toMatch(/power lines|fence post|wire hums|bridge/i);
});

test('the same seed is the same moon at any hour, and another seed another one', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the planning is the same on every device');
  test.setTimeout(limit(240_000));
  const at = async (q: string) => {
    await openRoadTrip(page, `manual&trip=moon&${q}`);
    await worldReady(page);
    return fingerprint(page, 1300);
  };
  const dusk = await at('seed=7&time=0.3');
  expect(await at('seed=7&time=0.8')).toBe(dusk);
  expect(await at('seed=12345')).not.toBe(dusk);
});

test('the way up: into the cloud and out among the stars in the first forty seconds; no shader is compiled on the way', async ({ page }) => {
  test.setTimeout(limit(240_000));
  const w = watchErrors(page);
  await openRoadTrip(page, TRIP);
  await worldReady(page);
  await start(page, 'ride');
  const r = await page.evaluate(() => {
    const w = window as any;
    const { light } = w.__rtMoon;
    const programs = () => w.__rt.pass.renderer?.info.programs.length ?? 0;
    w.__rt.step(2, 1 / 30);
    const n0 = programs();
    const first = { space: light.space, rise: w.__rt.hand.air.rise };
    let t = 0, out = 0;
    for (; t < 60 && !out; t += 0.2) {
      w.__rt.run(6, 1 / 30);
      if (light.space > 0.98) out = t;
    }
    w.__rt.step(1, 1 / 30);
    return { first, out, rise: w.__rt.hand.air.rise, n0, n1: programs() };
  });
  expect(r.first, 'on the mountain there is air, and things have their weight').toEqual({ space: 0, rise: 0 });
  expect(r.out, 'above the cloud, soon').toBeGreaterThan(0);
  expect(r.out).toBeLessThan(40);
  expect(r.rise, 'and the hand floats').toBeGreaterThan(0.95);
  expect(r.n1, 'no new shader once the ride has begun').toBe(r.n0);
  w.check();
});

test('every place is reached, holds what it should, and leaves the road clear', async ({ page }) => {
  test.setTimeout(limit(240_000));
  const w = watchErrors(page);
  await openRoadTrip(page, TRIP);
  await worldReady(page);
  await start(page, 'ride');
  const seen: string[] = [];
  let programs = 0;
  for (let i = 0; i < PLACES.length; i++) {
    const r = await page.evaluate((i) => {
      const w = window as any;
      const { route, drive } = w.__rt;
      if (i) w.__rt.skip();
      w.__rt.run(5, 1 / 30);
      const { plan, land } = w.__rtMoon;
      const here = plan.placeAt(drive.s + 40);
      w.__rt.goTo(here.kind === 'up' ? 60 : (here.s0 + here.s1) / 2);
      w.__rt.buildAll();
      w.__rt.run(5, 1 / 30);
      w.__rt.step(1, 1 / 30);
      const bad: string[] = [], things: Record<string, number> = {};
      let n = 0, broken = 0;
      for (const p of land.pieces) {
        for (const t of p.things) things[t.kind] = (things[t.kind] ?? 0) + 1;
        // (A normal of no length is drawn black.)
        const g = p.solid.geometry().getAttribute('normal');
        for (let k = 0; k < g.count; k++) if (!(Math.abs(g.getX(k)) + Math.abs(g.getY(k)) + Math.abs(g.getZ(k)) > 0.01)) broken++;
        const pts: number[][] = [];
        for (let s = p.s0 - 4; s <= p.s1 + 4; s += 2) {
          const q = route.at(Math.max(0, s));
          pts.push([q.x - p.ox, q.z - p.oz, Math.cos(q.h), Math.sin(q.h), route.roadY(Math.max(0, s)), s]);
        }
        const a = p.solid.pos.a, f = p.solid.face.a;
        for (let k = 0; k < p.solid.pos.n; k += 3) {
          n++;
          const o = (k / 3) * 4;
          // (The car goes through the cloud; nothing else may be in its way.)
          if (f[o + 2] === 0 && f[o + 3] === 2) continue;
          for (const c of pts) {
            const dx = a[k] - c[0], dz = a[k + 2] - c[1];
            const along = dx * c[2] + dz * c[3];
            if (along < -1.01 || along > 1.01) continue;
            const d = -dx * c[3] + dz * c[2], y = a[k + 1] - route.roadY(Math.max(0, c[5] + along));
            if (d > -5.6 && d < 3.8 && y > 0.25 && y < 4.2 && bad.length < 5) bad.push(`${here.kind} s=${c[5]} d=${d.toFixed(2)} y=${y.toFixed(2)}`);
          }
        }
      }
      return { kind: here.kind, bad, n, broken, things, programs: w.__rt.pass.renderer?.info.programs.length ?? 0 };
    }, i);
    seen.push(r.kind);
    expect(r.n, `${r.kind} is built`).toBeGreaterThan(15_000);
    expect(r.bad, `nothing stands in the road in ${r.kind}`).toEqual([]);
    expect(r.broken, `every face in ${r.kind} knows which way it faces`).toBe(0);
    if (r.kind === 'plain') expect(r.things.lamp, 'lamps along the cable').toBeGreaterThan(3);
    if (r.kind === 'canyon') expect(r.things.crystal, 'crystals in reach').toBeGreaterThan(3);
    if (i === 0) programs = r.programs;
    else expect(r.programs, `no new shader in ${r.kind}`).toBe(programs);
  }
  expect(seen).toEqual(PLACES);
  w.check();
});

test('riding along, the hand traces the ramp, the cable, the rail and the dust; lamps light one another, stones drift off, crystals ring', async ({ page }) => {
  test.setTimeout(limit(240_000));
  await openRoadTrip(page, TRIP);
  await worldReady(page);
  await start(page, 'ride');
  const r = await page.evaluate(() => {
    const w = window as any;
    const { plan, touch, dust } = w.__rtMoon;
    w.__rt.route.ensure(7000);
    const lines = new Set<string>();
    const go = (s: number, secs: number) => {
      w.__rt.goTo(s);
      w.__rt.buildAll();
      for (let i = 0; i < secs * 2; i++) {
        w.__rt.run(15, 1 / 30);
        const id = w.__rt.hand.following?.id;
        if (id) lines.add(id.split(':')[1]);
      }
    };
    const find = (k: string) => plan.places.find((p: any) => p.kind === k);
    // Where along the quiet plain each thing to touch begins.
    const plain = find('plain'), where = (k: string) => {
      for (let s = plain.s0; s < plain.s1; s += 4) if (plan.along(s) === k && (k !== 'dust' || plan.bank(s) > 0.95)) return s;
      return -1;
    };
    go(200, 5);
    const cable = where('cable'), bank = where('dust'), stones = where('stones');
    go(cable + 10, 10);
    const lamp = touch.count.lamp, lit = touch.count.lit;
    go(bank, 0);
    const m0 = dust.made;
    go(bank - 10, 5);
    const spilt = dust.made - m0;
    go(stones, 12);
    go(find('town').s0 + 250, 4);
    go(find('canyon').s0 + 60, 25);
    return { lines: [...lines], bank, stones, lamp, lit, spilt, count: { ...touch.count } };
  });
  for (const k of ['ramp', 'cable', 'dust', 'rail']) expect(r.lines).toContain(k);
  expect(r.lamp, 'lamps brushed').toBeGreaterThan(0);
  expect(r.lit, 'and each has lit those on either side of it').toBeGreaterThan(r.lamp + 10);
  expect(r.spilt, 'dust off the fingers').toBeGreaterThan(200);
  expect(r.count.stone, 'floating stones flicked').toBeGreaterThan(0);
  expect(r.count.crystal, 'crystals rung').toBeGreaterThan(1);
});

test('the car floats a little over the crests and comes down slowly, never higher than a knee; under the sky it does not', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every device');
  test.setTimeout(limit(240_000));
  await openRoadTrip(page, TRIP);
  await worldReady(page);
  await start(page, 'ride');
  const r = await page.evaluate(() => {
    const w = window as any, { lift } = w.__rtMoon;
    const ride = (s: number, secs: number) => {
      w.__rt.goTo(s);
      let top = 0, jump = 0, was = lift.y, air = 0;
      for (let i = 0; i < secs * 30; i++) {
        w.__rt.run(1, 1 / 30);
        top = Math.max(top, lift.y);
        jump = Math.max(jump, Math.abs(lift.y - was));
        if (lift.y > 0.02) air++;
        was = lift.y;
      }
      return { top, jump, air: air / 30 };
    };
    return { earth: ride(20, 10), moon: ride(1200, 60) };
  });
  expect(r.earth.top).toBeLessThan(0.01);
  expect(r.moon.top, 'off the road').toBeGreaterThan(0.06);
  expect(r.moon.top).toBeLessThan(0.55);
  expect(r.moon.air, 'for seconds, not a bump').toBeGreaterThan(1);
  expect(r.moon.jump, 'and smoothly').toBeLessThan(0.05);
});

test('the town goes about its day: a train runs and stops, one ship goes up and another comes down', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every device');
  test.setTimeout(limit(240_000));
  await openRoadTrip(page, TRIP);
  await worldReady(page);
  await start(page, 'ride');
  const r = await page.evaluate(() => {
    const w = window as any, { plan, folk } = w.__rtMoon;
    w.__rt.route.ensure(6000);
    const town = plan.places.find((p: any) => p.kind === 'town');
    w.__rt.goTo(town.s0 + 20);
    let up = 0, down = 0, stopped = 0, gone = false, landed = false;
    const at = new Set<number>();
    while (w.__rt.drive.s < town.s1 - 60) {
      w.__rt.run(6, 1 / 30);
      const n = folk.now;
      up = Math.max(up, n.up);
      down = Math.max(down, n.down);
      if (n.stopped) stopped++;
      gone ||= n.gone;
      landed ||= n.landed;
      at.add(Math.round(n.trainAt / 20));
    }
    return { up, down, stopped, gone, landed, at: at.size };
  });
  expect(r.at, 'the train gets about').toBeGreaterThan(5);
  expect(r.stopped, 'and waits at its station').toBeGreaterThan(0);
  expect(r.up).toBeGreaterThan(0);
  expect(r.down).toBeGreaterThan(0);
  expect(r.gone, 'one ship has gone').toBe(true);
  expect(r.landed, 'and one has come').toBe(true);
});

test('on the far side the Earth has set; the Luna sleeps until the car is near, flies along by it, and goes away up', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every device');
  test.setTimeout(limit(240_000));
  await openRoadTrip(page, TRIP);
  await worldReady(page);
  await start(page, 'ride');
  const r = await page.evaluate(() => {
    const w = window as any, { plan, luna, light } = w.__rtMoon;
    w.__rt.route.ensure(8000);
    const far = plan.places.find((p: any) => p.kind === 'far'), wakes = luna.wakes(far);
    w.__rt.goTo(plan.places.find((p: any) => p.kind === 'plain').s0 + 200);
    w.__rt.run(5, 1 / 30);
    const high = light.earth;
    w.__rt.goTo(wakes - 25);
    w.__rt.run(5, 1 / 30);
    const asleep = { clock: luna.clock, on: luna.on }, low = light.earth;
    const path: number[] = [], still = luna.p.clone();
    let leap = 0;
    for (let i = 0; i < 60 * 30; i++) {
      w.__rt.run(1, 1 / 30);
      if (!luna.on) break;
      leap = Math.max(leap, luna.p.distanceTo(still));
      still.copy(luna.p);
      path.push(luna.far);
    }
    return { high, low, asleep, near: Math.min(...path), first: path[0], last: path[path.length - 1], leap };
  });
  expect(r.high, 'the Earth stands over the plain').toBeGreaterThan(8);
  expect(r.low, 'and has gone down here').toBeLessThan(0);
  expect(r.asleep.on, 'she lies on her hill').toBe(true);
  expect(r.asleep.clock, 'asleep').toBeLessThan(0);
  expect(r.near, 'she comes along by the car').toBeLessThan(170);
  expect(r.near, 'never close enough to frighten').toBeGreaterThan(70);
  expect(r.last, 'and away').toBeGreaterThan(900);
  expect(r.leap, 'and nowhere does she jump').toBeLessThan(4);
});

test('from outside the car the moon opens on what there is to see, and a frame of it draws far less than the open road', async ({ page }, info) => {
  test.setTimeout(limit(240_000));
  const w = watchErrors(page);
  await openRoadTrip(page, TRIP);
  await worldReady(page);
  await start(page, 'ride');
  const d = await page.evaluate(() => {
    const w = window as any;
    w.__rt.route.ensure(6000);
    w.__rt.goTo(3110);
    w.__rt.buildAll();
    const draw = () => {
      w.__rt.perf.reset();
      w.__rt.step(1, 1 / 30);
      const r = w.__rt.perf.report();
      let calls = 0, tris = 0;
      for (const q in r.draws) (calls += r.draws[q].calls), (tris += r.draws[q].tris);
      return { calls, tris };
    };
    w.__rt.run(5, 1 / 30);
    const inside = draw();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'o' }));
    w.__rt.run(150, 1 / 30);
    w.__rt.buildAll();
    const outside = draw();
    // Which side of the car the camera is on (+ the child's, where the sights are).
    const c = w.__rt.outside.camera.matrixWorld.elements, h = w.__rt.route.at(w.__rt.drive.s).h;
    return { inside, outside, side: -c[12] * Math.sin(h) + c[14] * Math.cos(h), look: c[8] * Math.sin(h) - c[10] * Math.cos(h) };
  });
  console.log(`${info.project.name}: moon: ${JSON.stringify(d)}`);
  expect(d.side, 'the camera stands on the far side of the car').toBeLessThan(-2);
  expect(d.look, 'and looks toward the child\'s side').toBeGreaterThan(0.4);
  for (const k of [d.inside, d.outside]) {
    expect(k.calls).toBeLessThan(300);
    expect(k.tris).toBeLessThan(1_200_000);
  }
  w.check();
});

test('on the left seat, with the window up, the moon goes on without an error', async ({ page }) => {
  test.setTimeout(limit(240_000));
  const w = watchErrors(page);
  await openRoadTrip(page, `${TRIP}&side=left`);
  await worldReady(page);
  await start(page, 'play');
  const r = await page.evaluate(() => {
    const w = window as any;
    w.__rt.goTo(1300);
    w.__rt.buildAll();
    w.__rt.run(30, 1 / 30);
    const open = w.__rtMoon.touch.tip;
    w.__rt.env.windowUser = 1;
    w.__rt.run(150, 1 / 30);
    w.__rt.step(1, 1 / 30);
    return { open: !!open, shut: w.__rt.env.window, tip: w.__rtMoon.touch.tip };
  });
  expect(r.open, 'the hand is out').toBe(true);
  expect(r.shut, 'the window goes up').toBeGreaterThan(0.95);
  expect(r.tip, 'and the hand is in').toBeNull();
  w.check();
});

test('the mirrors show the moon\'s colours, not a summer\'s day', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every device, and small there');
  test.setTimeout(limit(240_000));
  // The sky in the door mirror's glass, as it is drawn.
  const glass = async (q: string, s: number) => {
    await openRoadTrip(page, q);
    await worldReady(page);
    await start(page, 'ride');
    return page.evaluate((s) => {
      const w = window as any;
      w.__rt.goTo(s);
      w.__rt.run(30, 1 / 30);
      w.__rt.step(2, 1 / 30);
      const v = document.getElementById('view') as HTMLCanvasElement, g = document.createElement('canvas');
      g.width = 1336;
      g.height = 760;
      const x = g.getContext('2d')!;
      x.drawImage(v, 0, 0, 1336, 760);
      const p = x.getImageData(466, 377, 16, 6).data;
      let r = 0, b = 0;
      for (let i = 0; i < p.length; i += 4) (r += p[i]), (b += p[i + 2]);
      return { r: r / (p.length / 4), b: b / (p.length / 4) };
    }, s);
  };
  const road = await glass('seed=7&manual&time=0.2', 60), moon = await glass(TRIP, 1300);
  console.log(`mirror: road ${JSON.stringify(road)}, moon ${JSON.stringify(moon)}`);
  expect(road.r, 'the road\'s: a light sky').toBeGreaterThan(moon.r + 30);
  expect(moon.b - moon.r, 'the moon\'s: a deep blue one').toBeGreaterThan(road.b - road.r + 12);
});

test('no weather gets up there; and what is heard: wind on the mountain, on the moon the car through its floor, a crystal now and then', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every device');
  test.setTimeout(limit(240_000));
  const w = watchErrors(page);
  await openRoadTrip(page, `${TRIP}&weather=rain`);
  await worldReady(page);
  await start(page, 'ride');
  const r = await page.evaluate(async () => {
    const w = window as any, { sound, plan } = w.__rtMoon;
    // (The page is silent: the trip is given somewhere to play that no one hears, and that can be looked at after.)
    const ctx = new OfflineAudioContext(2, 44100 * 2, 44100), out = ctx.createGain(), noise = ctx.createBuffer(1, 44100, 44100);
    out.connect(ctx.destination);
    noise.getChannelData(0).forEach((_, i, a) => (a[i] = ((i * 7919) % 1000) / 500 - 1));
    w.__rt.audio.scapeRig = () => ({ ctx, out, noise });
    const at = (s: number) => {
      w.__rt.goTo(s);
      w.__rt.run(2, 1 / 30);
      sound.mixAt = 0; // (that clock stands still)
      w.__rt.run(3, 1 / 30);
      return { ...sound.levels, rain: w.__rt.env.rain, snow: w.__rt.env.snow };
    };
    const up = at(20), moon = at(1200);
    at(plan.places.find((p: any) => p.kind === 'canyon').s0 + 200);
    w.__rt.run(300, 1 / 30);
    const rung = { met: sound.heard.crystal, heard: sound.heard['crystal heard'] };
    const d = (await ctx.startRendering()).getChannelData(0);
    let peak = 0;
    for (const v of d) peak = Math.max(peak, Math.abs(v));
    return { up, moon, rung, peak };
  });
  expect(r.up.wind, 'an evening wind').toBeGreaterThan(0.01);
  expect(r.moon.wind, 'none up there').toBeLessThan(0.001);
  expect(r.moon.hum).toBeGreaterThan(0.02);
  for (const q of [r.up, r.moon]) expect([q.rain, q.snow], 'no rain or snow').toEqual([0, 0]);
  expect(r.rung.met, 'crystals met').toBeGreaterThan(3);
  expect(r.rung.heard, 'and one of them heard, not all of them at once').toBe(1);
  expect(r.peak, 'it can be heard').toBeGreaterThan(0.005);
  expect(r.peak, 'and is quiet').toBeLessThan(0.5);
  w.check();
});

test('the points on the cable and the rails carry the moon\'s own words, and with the words off there are none', async ({ page }) => {
  test.setTimeout(limit(240_000));
  const w = watchErrors(page);
  await openRoadTrip(page, TRIP);
  await worldReady(page);
  await start(page, 'ride');
  const ride = (words: string) =>
    page.evaluate((words) => {
      const g = window as any;
      const all = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Just milestones')!;
      ([...all.parentElement!.querySelectorAll('button')].find((b) => b.textContent === words) as HTMLElement).click();
      const seen = new Set<string>();
      // (Points and cards go away by the page's own clock, which may stand still here: what was already up,
      // still saying the same, does not count.)
      const up = () => [...document.querySelectorAll('.rtui-toast, .rtui-pop.on')];
      const was = new Map(up().map((e) => [e, e.textContent]));
      const look = () => up().forEach((e) => was.get(e) === e.textContent || seen.add(e.textContent ?? ''));
      for (const s of [150, 1100, 1490, 3000]) {
        g.__rt.goTo(s);
        g.__rt.buildAll();
        for (let i = 0; i < 40; i++) {
          g.__rt.run(10, 1 / 30);
          look();
        }
      }
      return [...seen].join(' | ');
    }, words);
  const all = await ride('All');
  for (const k of ['ramp rail', 'lamp cable', 'bank of dust', 'town rail']) expect(all).toContain(k);
  expect(all, 'the open road\'s words').not.toMatch(/tunnel lamps|Lamplighter|bridge rail|bridges|Bridge glider/);
  expect(await ride('Off')).toBe('');
  w.check();
});

test('the goal card: its words and picture are the trip\'s own, and it stays in the picture on a phone', async ({ page }) => {
  await openRoadTrip(page, TRIP);
  await worldReady(page);
  await start(page, 'ride');
  // (The interface looks at the game's mode a few times a second: no cards until it has seen the ride.)
  await page.waitForFunction(() => !document.querySelector('#rtui')!.classList.contains('hush'));
  const size = page.viewportSize()!;
  // (As narrow as phones come.)
  await page.setViewportSize({ width: 360, height: 780 });
  const card = await page.evaluate(() => {
    const g = window as any;
    const ask = (id: string, title: string) => {
      g.__rt.play.onEvent({ kind: 'objective', id, title, value: 0, goal: 3 });
      const c = document.querySelector('.rtui-obj') as HTMLElement;
      const t = c.querySelector('.t') as HTMLElement;
      const big = c.querySelector('.rtui-ico.big') as HTMLElement;
      return { pic: (c.querySelector('.rtui-ico.big') as HTMLImageElement).src, left: c.offsetLeft, over: Math.max(t.scrollWidth - t.clientWidth, big.offsetLeft + big.offsetWidth - c.clientWidth) };
    };
    return { road: ask('bridge901', 'Cross bridges'), moon: ask('bridge902', 'Follow the moon’s rails'), long: ask('bridge903', 'Follow the rails and dust banks all the way round to the far side') };
  });
  expect(card.moon.pic === card.road.pic, 'a bridge beside a goal with none in it').toBe(false);
  for (const c of [card.moon, card.long]) {
    expect(c.left, 'its left edge in the picture').toBeGreaterThanOrEqual(0);
    expect(c.over, 'nothing sticks out of it').toBeLessThanOrEqual(1);
  }
  // (What the trip itself asks for.)
  const asked = await page.evaluate(() => {
    const g = window as any;
    const p = g.__rt.play;
    const seen: string[] = [];
    const on = p.onEvent;
    p.onEvent = (e: any) => (e.kind === 'objective' && seen.push(e.title), on(e));
    // (By the town's rail, with no goal asked for just before.)
    g.__rt.goTo(3000);
    g.__rt.buildAll();
    for (let n = 0; n < 5 && !seen.some((t) => t.includes('rails')); n++) {
      p.obj = p.lastObj = null;
      p.objWait = 0;
      g.__rt.run(90, 1 / 30);
    }
    p.onEvent = on;
    return seen;
  });
  expect(asked).toContain('Follow the moon’s rails');
  await page.setViewportSize(size);
});
