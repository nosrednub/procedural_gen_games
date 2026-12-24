// The child's left arm (hand3d-lap.ts): the same rig as the arm out of the window, mirrored, lying in the lap. It bends
// only as an arm does, goes through nothing, keeps to itself in the riding view, and leaves the other arm exactly as it was.
import type { Page } from '@playwright/test';
import { test, expect, start, isTouchProject, limit, openRoadTrip, worldReady, QUERY } from './helpers';

test.beforeEach(({}, info) => test.skip(isTouchProject(info), 'the arm is the same on a phone'));

/** Riding along, the left arm at the start of its own dice with nothing forced, whatever ran on the shared page before. */
async function calm(page: Page) {
  await start(page, 'ride');
  await page.evaluate(() => {
    const w = window as any;
    w.__hand.lap(null);
    w.__hand.hand.viewFrom(null);
    // (A calm child: what a mood before this left behind dies away.)
    w.__head.mood({ excite: 0, bored: 0, sleepy: 0 });
    w.__rt.run(420);
    Object.assign(w.__hand.hand.left, { seed: 20011, greatIn: 0, dwell: 4, next: 3 });
  });
}

/** Ride n frames in a mood, reading the left arm on each: its bends, its speeds, and (every tenth) how deep its skin is in anything. */
async function ride(page: Page, mood: Record<string, number> | null, n: number, rest = 4) {
  return page.evaluate(
    async ([mood, n, rest]) => {
      const w = window as any;
      const h = w.__hand.hand;
      const L = h.left;
      w.__head.mood(mood);
      const D = 180 / Math.PI;
      const V = L.W.clone();
      const pw = L.W.clone();
      const pv = L.W.clone();
      const pq = L.handQ.clone();
      const o = { flex: [999, -999], twist: [999, -999], dev: 0, ext: [999, -999], upper: 0, fore: 0, wrist: 0, jolt: 0, turn: 0, still: 0, moving: 0, places: [] as string[], habits: [] as string[], where: '' };
      const span = (r: number[], v: number) => ((r[0] = Math.min(r[0], v)), (r[1] = Math.max(r[1], v)));
      for (let i = 0; i < n; i++) {
        // (No rest longer than `rest` seconds: with a few, every place and the ways between them, many times over.)
        L.dwell = Math.min(L.dwell, rest);
        w.__rt.run(1);
        const ua = L.E.clone().sub(L.S);
        const fa = L.W.clone().sub(L.E);
        o.upper = Math.max(o.upper, Math.abs(ua.length() - 0.215));
        o.fore = Math.max(o.fore, Math.abs(fa.length() - 0.172));
        span(o.flex, ua.angleTo(fa) * D);
        span(o.twist, L.twC * D);
        const a = fa.normalize();
        const z = V.set(0, 0, 1).applyQuaternion(L.handQ).clone();
        const x = V.set(1, 0, 0).applyQuaternion(L.handQ).clone();
        o.dev = Math.max(o.dev, Math.abs(Math.asin(Math.max(-1, Math.min(1, -z.dot(a))))) * D);
        span(o.ext, Math.asin(Math.max(-1, Math.min(1, x.dot(z.clone().cross(a).normalize())))) * D);
        if (i > 0) {
          o.wrist = Math.max(o.wrist, L.W.distanceTo(pw) * 60);
          o.turn = Math.max(o.turn, L.handQ.angleTo(pq) * 60);
        }
        // (How suddenly it sets off or stops: the change of its speed in a frame.)
        const v = L.W.clone().sub(pw).multiplyScalar(60);
        if (i > 1) o.jolt = Math.max(o.jolt, v.distanceTo(pv));
        pv.copy(v);
        pw.copy(L.W);
        pq.copy(L.handQ);
        if (!o.places.includes(L.place)) o.places.push(L.place);
        if (L.habit && !o.habits.includes(L.habit)) o.habits.push(L.habit);
        if (i % 10 === 0) {
          const d = await w.__hand.lapDepth(5);
          const k = L.moveT >= 0 ? 'moving' : 'still';
          if (d.depth > o[k]) (o[k] = d.depth), (o.where += `${k} ${L.place} ${JSON.stringify(d)}; `);
        }
      }
      return o;
    },
    [mood, n, rest] as const,
  );
}

// (From fixed places along the road, each on a page of its own: what the arm meets hangs on where the ride has got to.)
for (const from of [300, 1500, 2700]) test(`the left arm bends only as an arm does and goes through nothing, over a long ride in every mood, from ${from} m`, async ({ page }) => {
  test.setTimeout(limit(300_000));
  await openRoadTrip(page, `${QUERY}&s=${from}`);
  await worldReady(page);
  await calm(page);
  const places = new Set<string>();
  const habits = new Set<string>();
  const rides: [Record<string, number> | null, number, number?][] = [
    [null, 4200],
    [{ bored: 1, excite: 0, sleepy: 0 }, 2700],
    [{ sleepy: 1, excite: 0, bored: 0 }, 2700],
    [{ excite: 1 }, 1800],
    // (And left to lie as long as it likes, while the body leans, wakes and falls asleep over it.)
    [null, 5400, 99],
    [{ sleepy: 1, excite: 0, bored: 0 }, 5400, 99],
  ];
  for (let k = 0; k < rides.length; k++) {
    const [mood, n, rest] = rides[k];
    const r = await ride(page, mood, n, rest);
    r.places.forEach((p) => places.add(p));
    r.habits.forEach((p) => habits.add(p));
    expect(r.upper, 'the upper arm keeps its length').toBeLessThan(1e-6);
    expect(r.fore, 'the forearm keeps its length').toBeLessThan(1e-6);
    expect(r.flex[0], 'the elbow never locks straight').toBeGreaterThan(14.5);
    expect(r.flex[1], 'the elbow never folds past what it does').toBeLessThan(129);
    expect(r.twist[0], 'the forearm turns no further than it does').toBeGreaterThan(-12.5);
    expect(r.twist[1], 'the forearm turns no further than it does').toBeLessThan(182.5);
    expect(r.dev, 'the wrist bends aside no further than it does').toBeLessThan(25.5);
    expect(r.ext[0], 'the wrist bends down no further than it does').toBeGreaterThan(-60.5);
    expect(r.ext[1], 'the wrist bends back no further than it does').toBeLessThan(55.5);
    expect(r.wrist, 'the hand moves at a hand’s pace (m/s)').toBeLessThan(2);
    expect(r.jolt, 'the hand sets off and stops smoothly: the most its speed changes in a frame (m/s)').toBeLessThan(0.7);
    expect(r.turn, 'the hand turns at a hand’s pace (radians a second)').toBeLessThan(20);
    // (Skin gives: the hand presses into a leg or a cushion a little; on its way it may brush by.)
    expect(r.still, `lying there, its skin is in nothing (m): ${r.where}`).toBeLessThan(0.02);
    expect(r.moving, `going from place to place it goes through nothing (m): ${r.where}`).toBeLessThan(0.03);
    // (Which places it takes hangs on its dice: ride on a little until most have been seen.)
    if (k === rides.length - 1 && k < 10 && (places.size < 5 || habits.size < 2)) rides.push([null, 2700]);
  }
  expect(places.size, `it lies in different places: ${[...places]}`).toBeGreaterThan(4);
  expect(habits.size, `it has its habits: ${[...habits]}`).toBeGreaterThan(1);
});

test('woken by something great, the legs drawn up asleep get going as legs do, and the hand on them with them', async ({ trip: page }) => {
  await calm(page);
  const r = await page.evaluate(() => {
    const w = window as any;
    const b = w.__hand.hand.body3d;
    const at = new Float64Array(9);
    w.__head.mood({ sleepy: 1, excite: 0, bored: 0 });
    w.__rt.run(900);
    b.legSpot(1, 0.2, 0, at);
    const asleep = at[1];
    let p: number[] | null = null;
    let v: number[] | null = null;
    let jolt = 0;
    w.__head.mood({ excite: 1 });
    for (let i = 0; i < 60; i++) {
      if (i) w.__rt.run(1);
      b.legSpot(1, 0.2, 0, at);
      const q = [at[0], at[1], at[2]];
      const u = p ? q.map((c, k) => (c - p![k]) * 60) : [0, 0, 0];
      if (v) jolt = Math.max(jolt, Math.hypot(...u.map((c, k) => c - v![k])));
      p = q;
      v = u;
    }
    // (The way out of the thigh along it: no step from one row of its skin to the next.)
    let step = 0;
    const was = new Float64Array(9);
    for (let u = 0.12; u < 0.3; u += 0.0005) {
      b.legSpot(1, u, 0.1, at);
      if (u > 0.12) step = Math.max(step, Math.hypot(at[3] - was[3], at[4] - was[4], at[5] - was[5]));
      was.set(at);
    }
    return { down: asleep - p![1], jolt, step };
  });
  expect(r.down, 'the knees come down (m)').toBeGreaterThan(0.03);
  expect(r.jolt, 'the most the thigh changes its speed in a frame (m/s)').toBeLessThan(0.6);
  expect(r.step, 'the most the way out of the thigh turns in half a millimetre along it').toBeLessThan(0.02);
});

test('turned back half way with no clear way to anywhere, the hand does not jump', async ({ trip: page }) => {
  await calm(page);
  const r = await page.evaluate(() => {
    const w = window as any;
    const L = w.__hand.hand.left;
    // (The arm alone, the car and the body still: lying easily on the thigh, then on its way across the lap.)
    const o = { ...w.__hand.hand.lapIn, speed: 0, swing: 0, lean: 0, glass: 0, event: false, other: false, busy: false, view: null };
    const go = (n: number, each: () => void = () => {}) => {
      for (let i = 0; i < n; i++) (o.t += 1 / 60), L.update(o), each();
    };
    Object.assign(L, { force: 'thigh', leaning: false, far: -7, why: null });
    go(150);
    Object.assign(L, { force: null, dwell: 99, next: 99 });
    // (Its way there taken as clear, high over the legs and with room under the chest: how they lie hangs on what ran
    // on the shared page before.)
    const { over, room } = L;
    L.over = () => ((L.lift = 0.1), true);
    L.room = () => 0;
    L.go('across');
    go(25);
    const from = [L.place, L.moveT >= 0];
    L.over = () => false;
    L.go('knee');
    let most = 0;
    let was = L.W.clone();
    go(90, () => {
      most = Math.max(most, L.W.distanceTo(was) * 60);
      was = L.W.clone();
    });
    L.over = over;
    L.room = room;
    return { from, most, place: L.place };
  });
  expect(r.from).toEqual(['across', true]);
  expect(r.place, 'on the thigh, which is always open').toBe('thigh');
  expect(r.most, 'the most the hand moves (m/s)').toBeLessThan(2);
});

test("the left arm never goes through the torso's own surface, and comes out of its shoulder", async ({ trip: page }) => {
  await calm(page);
  // (Against the torso's triangles as posed, by rays: a check on the distances the arm itself goes by.)
  const bad = await page.evaluate(() => {
    const w = window as any;
    const h = w.__hand.hand;
    const L = h.left;
    const b = h.body3d;
    const out: string[] = [];
    for (const place of ['thigh', 'knee', 'across', 'edge', 'prop', 'slack', 'point']) {
      w.__hand.lap(place);
      w.__rt.run(150);
      b.update({ ...h.bodyIn, view: null });
      const pos: Float32Array = b.geo.getAttribute('position').array;
      const bnd: Float32Array = b.geo.getAttribute('aBind').array;
      const idx: ArrayLike<number> = b.geo.index.array;
      const tris: number[] = [];
      for (let i = 0; i < idx.length; i += 3) if (Math.round(bnd[idx[i] * 4 + 3]) === 1) tris.push(idx[i], idx[i + 1], idx[i + 2]);
      const [rx, ry, rz] = [0.31, 0.83, 0.47];
      const inside = (x: number, y: number, z: number) => {
        let n = 0;
        for (let i = 0; i < tris.length; i += 3) {
          const [a, c, d] = [tris[i] * 3, tris[i + 1] * 3, tris[i + 2] * 3];
          const e1 = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
          const e2 = [pos[d] - pos[a], pos[d + 1] - pos[a + 1], pos[d + 2] - pos[a + 2]];
          const q = [ry * e2[2] - rz * e2[1], rz * e2[0] - rx * e2[2], rx * e2[1] - ry * e2[0]];
          const det = e1[0] * q[0] + e1[1] * q[1] + e1[2] * q[2];
          if (Math.abs(det) < 1e-12) continue;
          const s = [x - pos[a], y - pos[a + 1], z - pos[a + 2]];
          const u = (s[0] * q[0] + s[1] * q[1] + s[2] * q[2]) / det;
          if (u < 0 || u > 1) continue;
          const r = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
          const v = (rx * r[0] + ry * r[1] + rz * r[2]) / det;
          if (v < 0 || u + v > 1) continue;
          if ((e2[0] * r[0] + e2[1] * r[1] + e2[2] * r[2]) / det > 0) n++;
        }
        return n % 2 === 1;
      };
      // The bones' own lines, from past the armpit to the fingertips; and the shoulder joint, inside its ball.
      const at = (a: any, c: any, f: number) => [a.x + (c.x - a.x) * f, a.y + (c.y - a.y) * f, -(a.z + (c.z - a.z) * f)] as [number, number, number];
      const tip = L.W.clone().set(0.12, 0, 0).applyQuaternion(L.handQ).add(L.W);
      if (!inside(...at(L.S, L.S, 0))) out.push(`${place}: the joint is out of the shoulder`);
      for (const f of [0.55, 0.7, 0.85, 1]) if (inside(...at(L.S, L.E, f))) out.push(`${place}: upper arm at ${f}`);
      for (const f of [0.25, 0.5, 0.75, 1]) if (inside(...at(L.E, L.W, f))) out.push(`${place}: forearm at ${f}`);
      for (const f of [0.5, 1]) if (inside(...at(L.W, tip, f))) out.push(`${place}: hand at ${f}`);
    }
    return out;
  });
  expect(bad).toEqual([]);
});

test('the arm out of the window moves exactly as it does without the other', async ({ page }) => {
  // (A page of its own: an arm made here takes the test aids over.)
  await openRoadTrip(page, QUERY);
  await worldReady(page);
  await calm(page);
  const [with_, without] = await page.evaluate(() => {
    const w = window as any;
    const Hand = w.__hand.hand.constructor;
    const base = w.__hand.hand.lastIn;
    // (The same made-up ride for a fresh rig, its left arm going or held still: every bone and channel, to the last digit.)
    const go = (left: boolean) => {
      const h = new Hand(12);
      if (!left) h.left.update = () => {};
      w.__rt.car.body.add(h.root);
      const f = new Float64Array(1);
      const u = new Uint32Array(f.buffer);
      let hash = 7;
      const add = (v: number) => {
        f[0] = v;
        hash = Math.imul(hash ^ u[0], 16777619);
        hash = Math.imul(hash ^ u[1], 16777619);
      };
      let r = 12;
      const dice = () => (r = (r * 16807) % 2147483647) / 2147483647;
      let to = [700, 300];
      const tip = [700, 300];
      let speed = 20;
      const out: number[] = [];
      for (let i = 0; i < 3000; i++) {
        if (i % 200 === 0) (to = [600 + dice() * 480, 30 + dice() * 500]), (speed = dice() < 0.2 ? 0 : 12 + dice() * 16);
        for (let k = 0; k < 2; k++) tip[k] += Math.max(-6, Math.min(6, to[k] - tip[k]));
        h.update({ ...base, t: 10 + i / 60, tip: [...tip], lift: 0.1 * Math.sin(i / 40), speed, vy: 0, onLine: 0, steer: false, auto: true, intent: undefined, event: i % 700 === 300, free: i % 900 > 300, live: undefined });
        for (const b of h.bones) for (const e of b.matrix.elements) add(e);
        for (const e of h.motion.draw) add(e);
        for (const e of [...h.tipAt, ...h.reachAt, ...h.lean.toArray(), h.twC]) add(e);
        if (i % 500 === 499) out.push(hash);
      }
      h.root.removeFromParent();
      return out;
    };
    return [go(true), go(false)];
  });
  expect(with_).toEqual(without);
});

test('the left arm takes hold when the car brakes, points now and then, and starts nothing while the other hand is busy', async ({ trip: page }) => {
  await calm(page);
  const r = await page.evaluate(() => {
    const w = window as any;
    const L = w.__hand.hand.left;
    const o = { ...w.__hand.hand.lapIn, swing: 0, lean: 0, glass: 0, event: false, other: false, busy: false, view: null };
    const go = (secs: number, f: (t: number) => object, each: () => void = () => {}) => {
      for (let i = 0; i < secs * 60; i++) (o.t += 1 / 60), Object.assign(o, f(i / 60)), L.update(o), each();
    };
    go(10, () => ({ speed: 20 }));
    // Another hand busy: a minute with nothing begun.
    if (L.habit) go(6, () => ({ speed: 20 }));
    let begun = 0;
    const lay = L.place;
    go(60, () => ({ speed: 20, other: true }), () => (begun += L.habit || L.place !== lay ? 1 : 0));
    // Something great, again and again: it points once in a while, and comes back down.
    let points = 0;
    let was = '';
    let long = 0;
    let most = 0;
    go(600, (t) => ({ speed: 20, other: false, event: Math.floor(t * 60) % 300 === 0 }), () => {
      if (L.place === 'point' && was !== 'point') points++;
      long = L.place === 'point' ? long + 1 / 60 : 0;
      most = Math.max(most, long);
      was = L.place;
    });
    // Hard on the brakes: within a second it is holding the seat.
    go(3, () => ({ speed: 20, event: false }));
    let v = 20;
    go(1, () => ({ speed: (v -= 5 / 60) }));
    const brake = L.place;
    // Asleep (with the car quiet), the hand rolls over in the lap.
    w.__head.mood({ sleepy: 1, excite: 0, bored: 0 });
    w.__rt.run(420);
    o.t = w.__hand.hand.lapIn.t;
    let slack = 0;
    go(240, () => ({ speed: 20, event: false }), () => (slack += L.place === 'slack' ? 1 / 60 : 0));
    return { begun, points, most, brake, slack };
  });
  expect(r.begun, 'frames in which it began something while the other hand was busy').toBe(0);
  expect(r.points, 'times it pointed in ten minutes of great things').toBeGreaterThan(1);
  expect(r.points, 'times it pointed in ten minutes of great things: not a tic').toBeLessThan(14);
  expect(r.most, 'seconds it pointed at the most').toBeLessThan(3.5);
  expect(['edge', 'prop'], 'braking hard, it holds the seat').toContain(r.brake);
  expect(r.slack, 'seconds of four minutes asleep with the hand rolled over in the lap').toBeGreaterThan(30);
});

test('riding along the left arm is not in the picture and costs nothing to draw; looking down it is there', async ({ trip: page }) => {
  await calm(page);
  // (Draws are counted, not looked at: a small picture has as many, and the publishing machine draws in software, seconds a frame.)
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: size.width >> 1, height: size.height >> 1 });
  const r = await page.evaluate(() => {
    const w = window as any;
    const L = w.__hand.hand.left;
    /** What the left arm adds to the arm pass's draws: with it, less the same frame without it. */
    const adds = () => {
      const calls = () => {
        w.__rt.perf.reset();
        w.__rt.step(1, 1 / 1000);
        return w.__rt.perf.report().draws.arm.calls as number;
      };
      calls();
      const with_ = calls();
      const parent = L.root.parent;
      L.root.removeFromParent();
      calls();
      const without = calls();
      parent.add(L.root);
      return with_ - without;
    };
    const out: Record<string, [boolean, number]> = {};
    for (const p of ['thigh', 'knee', 'across', 'edge', 'prop', 'slack']) {
      w.__hand.lap(p);
      w.__rt.run(120);
      // (One frame drawn, so the arm knows what is in view; its draws counted from the lap and from the seat's edge.)
      w.__rt.step(1, 1 / 60);
      out[p] = [L.mesh.visible, p === 'knee' || p === 'edge' ? adds() : 0];
    }
    w.__hand.lap('knee');
    w.__head.look(20, 70);
    w.__rt.run(120);
    // (The view is placed as each step call draws: a step more, and the arm knows it is in it.)
    w.__rt.step(1, 1 / 60);
    w.__rt.step(1, 1 / 60);
    out.down = [L.mesh.visible, adds()];
    // (From outside the child isn't drawn at all: no arm by itself on the seat.)
    w.__hand.hand.viewFrom(w.__rt.car.view, { z: 0.9, sill: 0.95, x0: -0.8, x1: 0.1 });
    out.outside = [L.root.visible, 0];
    w.__hand.hand.viewFrom(null);
    w.__hand.lap(null);
    w.__head.look(0.1);
    w.__rt.run(60);
    return out;
  });
  await page.setViewportSize(size);
  for (const p of ['thigh', 'knee', 'across', 'edge', 'prop', 'slack']) expect(r[p], `riding along, the hand at ${p}: [in the picture, draws it adds]`).toEqual([false, 0]);
  expect(r.down, 'looking down, it is in the picture: its paint and its ink line').toEqual([true, 2]);
  expect(r.outside[0]).toBe(false);
});
