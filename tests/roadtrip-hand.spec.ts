// The hand: gestures (Z X C V space), arrow keys, touch drag, and the arm's joint limits.
import type { Page } from '@playwright/test';
import { test, expect, start, isTouchProject, frames, limit } from './helpers';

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
    await expect.poll(async () => (await frames(page, 3), await weight()), { timeout: limit(60_000) }).toBeGreaterThan(0.6);
    await page.keyboard.up(key);
    await expect.poll(async () => (await frames(page, 3), await weight()), { timeout: limit(60_000) }).toBeLessThan(0.3);
    expect(await page.evaluate(() => (window as any).__rt.hand.pose)).toBe('flat');
  });
}

// Riding along, the same keys work: the hand does what's held (score.ts, i.ride && held).
for (const [key, pose] of GESTURES) {
  test(`Ride along: ${key.toUpperCase()} makes the hand ${pose}`, async ({ trip: page }, info) => {
    test.skip(isTouchProject(info), 'keyboard gestures');
    await ready(page, 'ride');
    const weight = () => page.evaluate((p) => (window as any).__hand.state().w[p] as number, pose);
    await page.keyboard.down(key);
    try {
      await frames(page, 2);
      expect(await page.evaluate(() => (window as any).__rt.hand.pose)).toBe(pose);
      await expect.poll(async () => (await frames(page, 3), await weight()), { timeout: limit(60_000) }).toBeGreaterThan(0.6);
    } finally {
      await page.keyboard.up(key); // (a key left held would steer the hand in the next test)
    }
  });
}

test('Play: X turns the forearm over (roll changes)', async ({ trip: page }, info) => {
  test.skip(isTouchProject(info), 'keyboard gestures');
  await ready(page, 'play');
  const roll = () => page.evaluate(() => (window as any).__hand.state().roll as number);
  const before = await roll();
  await page.keyboard.down('x');
  await expect.poll(async () => (await frames(page, 3), await roll()), { timeout: limit(60_000) }).toBeGreaterThan(before + 0.3);
  await page.keyboard.up('x');
});

test('Play: space pinches (or grips on a rail), and the pose follows', async ({ trip: page }, info) => {
  test.skip(isTouchProject(info), 'keyboard gestures');
  await ready(page, 'play');
  await page.keyboard.down(' ');
  await frames(page, 2);
  const p = await page.evaluate(() => (window as any).__rt.hand.pose as string);
  expect(['pinch', 'grip']).toContain(p);
  await expect.poll(async () => (await frames(page, 3), await page.evaluate((k) => (window as any).__hand.state().w[k] as number, p)), { timeout: limit(60_000) }).toBeGreaterThan(0.6);
  await page.keyboard.up(' ');
});

for (const mode of ['play', 'ride'] as const) {
  test(`arrow keys move the hand left, right, up and down (${mode})`, async ({ trip: page }, info) => {
    test.skip(isTouchProject(info), 'arrow keys');
    await ready(page, mode);
    const hold = async (key: string, ms: number) => {
      await page.keyboard.down(key);
      // (__rt.step poses the arm every step and draws once at the end: quick, and the arm follows as it would.)
      await page.evaluate((n) => (window as any).__rt.step(n, 1 / 30), Math.round(ms / 33));
      await page.keyboard.up(key);
      await page.evaluate(() => (window as any).__rt.step(4, 1 / 30));
    };
    // (A second for the arm to reach out of the window as the ride begins: the arrows take it from there.)
    await page.evaluate(() => (window as any).__rt.step(30, 1 / 30));
    // (Up and down first, from the middle of the window; then left and right.)
    let a = await tip(page);
    await hold('ArrowUp', 500);
    let b = await tip(page);
    expect(b[1], 'up (screen y falls)').toBeLessThan(a[1] - 15);
    await hold('ArrowDown', 500);
    a = await tip(page);
    expect(a[1], 'down').toBeGreaterThan(b[1] + 15);
    await hold('ArrowLeft', 600);
    b = await tip(page);
    expect(b[0], 'left').toBeLessThan(a[0] - 15);
    await hold('ArrowRight', 600);
    a = await tip(page);
    expect(a[0], 'right').toBeGreaterThan(b[0] + 15);
  });
}

test('touch: a one-finger drag on the picture moves the hand', { tag: '@webkit' }, async ({ trip: page }, info) => {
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
  await expect.poll(async () => (await frames(page, 3), (await tip(page))[0]), { timeout: limit(60_000) }).toBeLessThan(x0 - 40);
  await lift();
  const [x1] = await tip(page);
  await drag([x1 + 140, y0]);
  await expect.poll(async () => (await frames(page, 3), (await tip(page))[0]), { timeout: limit(60_000) }).toBeGreaterThan(x1 + 40);
  await lift();
});

test('arm limits: no joint bends past its limit (when the arm has a stress test)', async ({ trip: page }) => {
  await ready(page, 'ride');
  const has = await page.evaluate(() => typeof (window as any).__hand.stress === 'function');
  test.skip(!has, '__hand.stress() does not exist yet: this lights up when the arm rework adds its randomized stress test');
  // 2000 random targets, speeds, poses and window states, read off the final bones (hand3d-check.ts).
  const r = await page.evaluate(() => (window as any).__hand.stress(2000, 7));
  // The elbow: never past straight (15° least bend), never folded past 145°, on its hinge, not wrung.
  expect(r.elbowMin, 'elbow bent past its least bend (toward or past straight)').toBeGreaterThanOrEqual(14.5);
  expect(r.elbowMax, 'elbow folded past its most').toBeLessThanOrEqual(145.5);
  expect(r.hingeOff, 'forearm off the elbow hinge (deg)').toBeLessThan(1);
  expect(r.elbowRoll, 'upper arm rolled against the forearm (deg)').toBeLessThan(1);
  // The wrist: within its range, the hand's roll matching the forearm.
  expect(r.extMin, 'wrist bent back past its limit').toBeGreaterThanOrEqual(-60.5);
  expect(r.extMax, 'wrist bent forward past its limit').toBeLessThanOrEqual(55.5);
  expect(r.devMax, 'wrist bent sideways past its limit').toBeLessThanOrEqual(25.5);
  expect(r.wristRoll, 'hand rolled against the forearm (deg)').toBeLessThan(1);
  // The fingers: on their hinges, within their ranges.
  expect(r.fingerOff + r.fingerBelow + r.fingerAbove, 'finger joints off hinge or out of range').toBe(0);
  // Seen from the eye the elbow never crosses to the far side of the arm (it would look bent the wrong way).
  expect(r.eyeFlips, 'elbow seen crossing the arm from the eye').toBe(0);
});

test('window down: the arm stays out of the door and the frame, and the elbow out of the chest', async ({ trip: page }) => {
  await ready(page, 'ride');
  // 4000 random frames (hand3d-check.ts stress), counted with the window down and the hand where the
  // game lets it go: how long the arm is more than 15 mm into the door or the frame, of some 21 s (in
  // seconds, the frames being anything from 7 to 100 ms: 1.6 s before the child sat by the posture
  // table, about 0.6 now).
  const r = await page.evaluate(() => (window as any).__hand.stress(4000, 7));
  expect(r.penDownSecs, 'seconds with the arm in the door or the frame').toBeLessThanOrEqual(0.95);
  // The elbow never swung in toward the child's middle (past 35° from straight down about the
  // shoulder-to-wrist line), the forearm folded back up across the chest: the arm bent the wrong way
  // round, as the player saw it. (Before the limit: about 1 in 9 bent poses across the window.)
  expect(r.fwd, 'frames with the elbow swung in toward the child (bent the wrong way)').toBe(0);
  expect(r.eyeFlips).toBe(0);
});

test('window down: the elbow never bends the wrong way where the player saw it (hand high, or low by the front of the window)', async ({ trip: page }) => {
  await ready(page, 'ride');
  // The spots where the elbow used to swing forward and in, toward the front seat, with the forearm
  // folded back up behind it (hand3d-check.ts elbowAt: degrees in from straight down).
  const spots = [[560, 340], [620, 340], [620, 400], [645, 280], [700, 460], [730, 360], [815, 360], [705, 140], [700, 190]];
  const bad: string[] = [];
  for (const pose of ['flat', 'wave', 'open'])
    for (const tip of spots) {
      const r = await page.evaluate(([pose, tip]) => (window as any).__hand.elbowAt({ pose, tip, window: 0 }), [pose, tip] as const);
      if (r.inboard > 35) bad.push(`${pose} at ${tip}: ${r.inboard}° in`);
    }
  expect(bad, 'elbow swung in toward the child').toEqual([]);
});

// ---- The arm as drawn: a wrist that follows the forearm, an easy elbow, no jerks ----

test('X really turns the hand over on the forearm, as drawn', async ({ trip: page }, info) => {
  test.skip(isTouchProject(info), 'keyboard');
  await ready(page, 'ride');
  // (The hand's own turn was once computed and then thrown away: the pose said palm up, the hand never moved.)
  const turned = await page.evaluate(() => {
    const w = window as any;
    const h = w.__hand.hand;
    w.__hand.env({ window: 0 });
    w.__hand.tip([760, 300]);
    w.__rt.run(120);
    const q = h.handQ.clone();
    dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true }));
    w.__rt.run(80);
    const a = q.angleTo(h.handQ) * 57.2958;
    dispatchEvent(new KeyboardEvent('keyup', { key: 'x', bubbles: true }));
    return a;
  });
  expect(turned, 'degrees the drawn hand turned').toBeGreaterThan(40);
});

test('window down: across the window the wrist is nearly straight and the elbow gently bent', async ({ trip: page }) => {
  await ready(page, 'ride');
  const r = await page.evaluate(() => {
    const w = window as any;
    const h = w.__hand.hand;
    w.__hand.env({ window: 0 });
    w.__hand.force({ pose: 'flat', strength: 1 });
    const out: { at: string; wrist: number; elbow: number }[] = [];
    for (const [x, y] of [[640, 300], [700, 190], [700, 390], [760, 300], [780, 440], [840, 200], [840, 340], [900, 280], [900, 400]]) {
      w.__hand.tip([x, y]);
      w.__rt.run(150);
      const fore = h.W.clone().sub(h.E);
      const palm = h.W.clone().set(1, 0, 0).applyQuaternion(h.handQ);
      out.push({ at: `${x},${y}`, wrist: Math.round(palm.angleTo(fore) * 57.2958), elbow: Math.round(h.E.clone().sub(h.S).angleTo(fore) * 57.2958) });
    }
    return out;
  });
  expect(r.filter((p) => p.wrist > 30), 'wrist bent (degrees) with a flat hand').toEqual([]);
  expect(r.filter((p) => p.elbow > 65), 'elbow folded up (degrees)').toEqual([]);
});

test('Ride along: the elbow and the wrist never jerk', async ({ trip: page }) => {
  await ready(page, 'ride');
  // 25 s of riding at 60 frames a second: how much each joint's step changes from one frame to the next.
  const r = await page.evaluate(() => {
    const w = window as any;
    const h = w.__hand.hand;
    w.__hand.env({ window: 0 });
    w.__rt.run(60);
    const P: any[][] = [];
    const own = h.update;
    h.update = function (...a: unknown[]) {
      const v = own.apply(this, a);
      P.push([h.E.clone(), h.W.clone()]);
      return v;
    };
    try {
      w.__rt.run(1500);
    } finally {
      delete h.update;
    }
    const d: number[] = [];
    for (let i = 2; i < P.length; i++) d.push(1000 * Math.max(...[0, 1].map((k) => P[i][k].clone().sub(P[i - 1][k]).sub(P[i - 1][k].clone().sub(P[i - 2][k])).length())));
    d.sort((a, b) => a - b);
    return { frames: d.length, p99: d[Math.floor(d.length * 0.99)], jerks: d.filter((v) => v > 6).length, max: d[d.length - 1] };
  });
  expect(r.frames).toBeGreaterThan(1000);
  expect(r.p99, 'change of step, 99th percentile (mm)').toBeLessThan(6);
  expect(r.jerks, `frames with a jerk over 6 mm (most ${r.max.toFixed(1)})`).toBeLessThanOrEqual(8);
});

// ---- The hand in the air (hand3d.ts aero): lift from the tilt, drag with the speed squared ----

/** Hold the car at `v` m/s for n steps of 1/30 s, the arm posed every step (drawn once at the end). */
const drive = (page: Page, n: number, v: number) =>
  page.evaluate(([n, v]) => {
    const D = (window as any).__rt.drive;
    const own = D.update;
    D.update = function (...a: unknown[]) {
      own.apply(this, a);
      this.v = v;
    };
    try {
      D.v = v;
      (window as any).__rt.step(n, 1 / 30);
    } finally {
      delete D.update;
    }
  }, [n, v] as const);
const wind = (page: Page) => page.evaluate(() => (window as any).__hand.state().wind as [number, number, number]);

test('wind: at a standstill the air does nothing to the hand', async ({ trip: page }) => {
  await ready(page, 'play');
  await page.evaluate(() => (window as any).__hand.env({ window: 0 }));
  await drive(page, 30, 0);
  const [back, up] = await wind(page);
  expect(Math.abs(back), 'pushed back').toBeLessThan(0.002);
  expect(Math.abs(up), 'lifted').toBeLessThan(0.002);
});

test('wind: at speed, E tilts the hand up and it climbs; Q tilts it down and it dives', async ({ trip: page }, info) => {
  test.skip(isTouchProject(info), 'keyboard');
  await ready(page, 'play');
  await page.evaluate(() => (window as any).__hand.env({ window: 0 }));
  await drive(page, 30, 17);
  try {
    // (Out in the air first, in the middle of the window: the arrows take it there from wherever the
    // last test left it.)
    for (let i = 0; i < 40; i++) {
      const [x, y] = await tip(page);
      const k = y > 320 ? 'ArrowUp' : y < 250 ? 'ArrowDown' : x > 860 ? 'ArrowLeft' : x < 760 ? 'ArrowRight' : '';
      if (!k) break;
      await page.keyboard.down(k);
      await drive(page, 2, 17);
      await page.keyboard.up(k);
    }
    await drive(page, 6, 17);
    const a = await tip(page);
    await page.keyboard.down('e');
    await drive(page, 20, 17);
    await page.keyboard.up('e');
    const b = await tip(page);
    const out = await page.evaluate(() => (window as any).__hand.state().outside);
    expect(b[1], `climbed (screen y falls; from ${a}, out ${out})`).toBeLessThan(a[1] - 40);
    // (Turning the hand over from climbing to diving takes a moment: the air on it has to turn too.)
    await page.keyboard.down('q');
    await drive(page, 30, 17);
    await page.keyboard.up('q');
    const c = await tip(page);
    expect(c[1], 'dived').toBeGreaterThan(b[1] + 30);
  } finally {
    for (const k of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) await page.keyboard.up(k);
    await page.keyboard.up('e');
    await page.keyboard.up('q');
  }
});

test('wind: the palm turned to the wind (F) is pushed back far more than the flat hand', async ({ trip: page }, info) => {
  test.skip(isTouchProject(info), 'keyboard');
  await ready(page, 'play');
  await page.evaluate(() => {
    const H = (window as any).__hand;
    H.env({ window: 0 });
    H.tip([820, 300]);
  });
  try {
    await drive(page, 45, 17);
    const [flat] = await wind(page);
    await page.keyboard.down('f');
    await drive(page, 45, 17);
    const [palm] = await wind(page);
    // (Back is negative: the flat hand a centimetre or two, the palm several times as far.)
    expect(flat, 'the flat hand is pushed back a little').toBeLessThan(-0.003);
    expect(palm, 'the palm is pushed back far more').toBeLessThan(flat * 3);
    expect(palm).toBeLessThan(-0.06);
  } finally {
    await page.keyboard.up('f');
  }
});

test('window down: the fingertip reaches most of the opening, and the head goes with a long lean only', async ({ trip: page }) => {
  await ready(page, 'ride');
  // Every spot 24 px apart in the opening above the lowered glass, the car standing (hand3d-check.ts).
  const c = await page.evaluate(() => (window as any).__hand.coverage({ only: 0 }));
  // (It was 0.58 before the head went with the lean and the hand could rest over the lip.)
  expect(c.down.frac, 'share of the opening reached').toBeGreaterThanOrEqual(0.72);
  expect(c.down.seenOnRay, 'share where the fingertip is on the spot as seen').toBeGreaterThanOrEqual(0.84);
  // Reaching for the front corner the head goes forward with the body, a few centimetres at most;
  // riding out in the middle of the window it stays where it is.
  const eye = (p: [number, number]) =>
    page.evaluate((p) => {
      const w = window as any;
      w.__hand.env({ window: 0 });
      w.__hand.tip(p);
      for (let i = 0; i < 4; i++) w.__rt.step(30, 1 / 30);
      const R = w.__rt;
      return R.car.view.position.distanceTo(R.car.camera.position) as number;
    }, p);
  const front = await eye([600, 170]);
  const middle = await eye([820, 300]);
  expect(front, 'the head leans in for the front corner').toBeGreaterThan(0.015);
  expect(front, '...gently').toBeLessThan(0.065);
  expect(middle, 'the head stays put for the middle').toBeLessThan(0.015);
});

// ---- The thumb and the fingers (hand3d.ts thumbAngles, hand3d-mesh.ts FINGERS and THUMB) ----

test('the thumb lies beside the index, crosses a fist, folds over the curled fingers when pointing, and meets the index in a pinch', async ({ trip: page }) => {
  // (In Play: riding along by itself the hand shows a flat hand instead of a fist or a pinch.)
  await ready(page, 'play');
  const r = await page.evaluate(async () => {
    const w = window as any;
    w.__hand.env({ window: 0 });
    w.__hand.tip([760, 300]);
    const out: Record<string, any> = {};
    let turned = 0;
    for (const p of ['flat', 'point', 'pinch', 'fist', 'point', 'flat', 'fist', 'flat']) {
      w.__hand.force({ pose: p, strength: 1 });
      let last: any = null;
      for (let i = 0; i < 90; i++) {
        w.__rt.run(1);
        // How far the thumb's last bone turns in the hand's frame, one frame to the next.
        const h = w.__hand.hand;
        const q = h.handQ.clone().invert().multiply(h.handQ.clone().setFromRotationMatrix(h.bones[20].matrix));
        if (last && i > 0) turned = Math.max(turned, last.angleTo(q) * 57.2958);
        last = q;
      }
      out[p] = await w.__hand.grasp();
    }
    return { ...out, turned } as any;
  });
  // Flat: beside the index finger, close to it and not through it, no lower than a thumb's own thickness, its nail up and out.
  expect(r.flat.gaps[0], 'flat: the thumb to the index finger (mm)').toBeGreaterThan(-1);
  expect(r.flat.gaps[0]).toBeLessThan(6);
  expect(r.flat.tip[1], 'flat: the thumb hangs below the hand (mm)').toBeGreaterThan(-26);
  expect(r.flat.nail[1], 'flat: the nail faces up').toBeGreaterThan(0.5);
  expect(r.flat.nail[2], 'flat: ...and out').toBeLessThan(-0.35);
  // A fist, and pointing: over the outside of the middle finger, its skin resting on it (it was inside the fingers).
  for (const p of ['fist', 'point']) {
    const g = r[p];
    const over = [0, 1, 2].reduce((s, i) => s + (g.tip[i] - g.middle.mid[i]) * g.middle.back[i], 0);
    expect(over, `${p}: the thumb's tip out from the middle finger's bone (mm)`).toBeGreaterThan(9);
    expect(Math.abs(g.gaps[1]), `${p}: the thumb's skin to the middle finger's (mm)`).toBeLessThan(4);
  }
  // A pinch: the two fingertips' skin touching, the pads turned to each other.
  expect(Math.abs(r.pinch.touch), 'pinch: the thumb tip to the index tip (mm)').toBeLessThan(4);
  expect(r.pinch.square[1], 'pinch: the index pad faces the thumb').toBeGreaterThan(0.5);
  expect(r.pinch.facing, 'pinch: the nails face apart').toBeLessThan(0.5);
  // A child's hand: from its knuckle the middle finger is over half the hand's length.
  expect(r.flat.finger / r.flat.length).toBeGreaterThan(0.52);
  expect(r.flat.finger / r.flat.length).toBeLessThan(0.6);
  // Between poses the thumb swings, it never snaps.
  expect(r.turned, 'the most the thumb turned in a frame (degrees)').toBeLessThan(35);
});
