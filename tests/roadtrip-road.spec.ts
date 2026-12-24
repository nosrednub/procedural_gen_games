// Nobody on the road drives through anybody, from either seat: our car stops clear of a level crossing's
// boom, oncoming traffic waits for a herd, a lorry takes a hairpin and a corner without its tail in our lane,
// and one that passes under the outside view doesn't hide our car. Each test drives to its own place and puts
// there what it needs; nothing is drawn (`__rt.run`), so the slowest machine gets through.
import type { Page } from '@playwright/test';
import { test, expect, start, isTouchProject, openRoadTrip, worldReady, limit } from './helpers';

type Side = 'right' | 'left';
const SIDES: Side[] = ['right', 'left'];
const sit = (page: Page, s: Side) =>
  page.evaluate((s) => [...document.querySelectorAll<HTMLButtonElement>('#start button')].find((b) => b.textContent === (s === 'left' ? 'Left side' : 'Right side'))!.click(), s);

/** A page of its own, small (what little is drawn is drawn in software), and `__room`: how far things on the road are from each other. */
const drive = async (page: Page, seed: number) => {
  test.setTimeout(limit(150_000));
  await page.setViewportSize({ width: 480, height: 270 });
  await openRoadTrip(page, `seed=${seed}&weather=clear&manual`);
  await worldReady(page);
  await start(page, 'ride');
  await page.evaluate(() => {
    const w = window as any;
    const rt = w.__rt;
    const T = w.__rtTraffic;
    const V = () => rt.outside.camera.position.clone();
    type P = [number, number];
    /** A shape's corners seen from above, in the car's own coordinates (x ahead, z across). */
    const box = (o: any): P[] => {
      const g = o.geometry;
      g.boundingBox ?? g.computeBoundingBox();
      const { min, max } = g.boundingBox;
      o.updateWorldMatrix(true, false);
      return [[min.x, min.z], [max.x, min.z], [max.x, max.z], [min.x, max.z]].map(([x, z]) => {
        const p = rt.car.group.worldToLocal(o.localToWorld(V().set(x, 0, z)));
        return [p.x, p.z];
      });
    };
    /** The room between two such boxes (below 0: how deep one is in the other). */
    const room = (A: P[], B: P[]) => {
      let best = -Infinity;
      for (const Q of [A, B])
        for (let i = 0; i < 4; i++) {
          const [a, b] = [Q[i], Q[(i + 1) % 4]];
          const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const n = [(b[1] - a[1]) / l, (a[0] - b[0]) / l];
          const on = (R: P[]) => R.map((q) => q[0] * n[0] + q[1] * n[1]);
          const [p, q] = [on(A), on(B)];
          best = Math.max(best, Math.min(...p) - Math.max(...q), Math.min(...q) - Math.max(...p));
        }
      return best;
    };
    const g = rt.outside.body.mesh.geometry;
    g.computeBoundingBox();
    const nose = g.boundingBox.max.x;
    const tail = g.boundingBox.min.x;
    // (The body without its mirrors.)
    const car: P[] = [[tail, -0.93], [nose, -0.93], [nose, 0.93], [tail, 0.93]];
    /** A vehicle's own shape, and that of what it tows. */
    const parts = (v: any) => {
      const out: any[] = [];
      v.obj.traverse((m: any) => m.isMesh && (m.geometry === v.built.geometry || m.geometry === v.tow?.geometry) && out.push(m));
      return out;
    };
    /** Everyone else is sent far off, so what happens is between our car and the one put there. */
    const alone = (v?: any) => {
      for (const o of T.road) if (o !== v) o.s = rt.drive.s + 6000;
      for (let i = T.cross.length; i--; )
        if (T.cross[i] !== v) {
          T.cross[i].obj.visible = false;
          T.cross.splice(i, 1);
        }
    };
    w.__room = { V, box, room, nose, car, parts, alone, ofCar: (v: any) => Math.min(...parts(v).map((m: any) => room(box(m), car))) };
  });
};

test('at a level crossing the car stops with its nose clear of the boom, from either seat', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every device');
  await drive(page, 7);
  for (const s of SIDES) {
    await sit(page, s);
    const r = await page.evaluate(() => {
      const w = window as any;
      const rt = w.__rt;
      rt.goTo(14700);
      let i = 0;
      const at = () => [...w.__rtTraffic.levelGates].some((g: any) => g.shut && Math.abs(g.s - rt.drive.s) < 30);
      while (i++ < 1800 && !(at() && rt.drive.v < 0.05)) rt.run(1, 1 / 30);
      rt.run(60, 1 / 30);
      let boom = NaN;
      rt.strips.root.parent.traverse((o: any) => {
        if (o.name !== 'our gate') return;
        for (const c of o.children) {
          if (c.isMesh || !c.children.length) continue;
          const p = rt.car.group.worldToLocal(c.localToWorld(w.__room.V().set(0, 0, -3)));
          if (Math.abs(p.x) < 30) boom = p.x;
        }
      });
      return { stood: at() && rt.drive.v < 0.05, room: boom - w.__room.nose };
    });
    expect(r.stood, `waiting at the gates, sitting on the ${s}`).toBe(true);
    expect(r.room, `from the nose to the boom (m), sitting on the ${s}`).toBeGreaterThan(0.8);
    expect(r.room, `and not far off (m), sitting on the ${s}`).toBeLessThan(4);
  }
});

test('what comes the other way stops for a herd on the road, and goes on once it has crossed, from either seat', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every device');
  await drive(page, 744106);
  for (const s of SIDES) {
    await sit(page, s);
    // (Far enough off to come up to it while it is on the road: some have to stand, some only to slow.)
    for (const [kind, from] of [['semi', 240], ['semi', 330], ['sedan', 240], ['sedan', 330]] as const) {
      const r = await page.evaluate(([kind, from]) => {
        const w = window as any;
        const rt = w.__rt;
        const T = w.__rtTraffic;
        const S = 40189;
        T.events.clear();
        rt.goTo(S - 300);
        w.__room.alone();
        rt.run(2);
        const h = T.active.find((x: any) => x.herd && Math.abs(x.s - S) < 2)?.herd;
        if (!h) return null;
        const v = T.put(kind, S + from);
        v.v = v.vt = 14;
        let least = 9;
        let slow = 99;
        let by = false;
        for (let i = 0; i < 1500 && !by; i++) {
          rt.run(1, 1 / 30);
          if (v.s > S) slow = Math.min(slow, v.v);
          by = v.s < S - 20;
          if (i % 2) continue;
          const B = w.__room.parts(v).map(w.__room.box);
          const world = rt.strips.root.parent.matrixWorld;
          for (const a of h.walkers) {
            const p = rt.car.group.worldToLocal(w.__room.V().set(a.b.x, a.b.y, a.b.z).applyMatrix4(world));
            const q = [[p.x - 0.6, p.z - 0.6], [p.x + 0.6, p.z - 0.6], [p.x + 0.6, p.z + 0.6], [p.x - 0.6, p.z + 0.6]];
            for (const b of B) least = Math.min(least, w.__room.room(b, q));
          }
        }
        return { least, slow, by, started: h.started };
      }, [kind, from] as const);
      const what = `a ${kind} from ${from} m, sitting on the ${s}`;
      expect(r, 'the herd is there').not.toBeNull();
      expect(r!.started, `the herd crosses: ${what}`).toBe(true);
      expect(r!.least, `room left to the animals (m): ${what}`).toBeGreaterThan(1.5);
      expect(r!.slow, `it slows right down for them, or stands (m/s): ${what}`).toBeLessThan(5);
      expect(r!.by, `it goes on: ${what}`).toBe(true);
    }
  }
});

test('a lorry on the tightest hairpins keeps to its own lane, all of it, beside our car, from either seat', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every device');
  await drive(page, 744106);
  for (const s of SIDES) {
    await sit(page, s);
    const r = await page.evaluate(() => {
      const w = window as any;
      const rt = w.__rt;
      const T = w.__rtTraffic;
      rt.route.ensure(60000);
      const sb = rt.route.switchbacks.slice().sort((a: any, b: any) => a.radius - b.radius)[0];
      rt.goTo(sb.s0);
      let least = 9;
      let n = 0;
      for (let s = sb.s0 + 60; s < sb.s1 - 60; s += 18) {
        if (Math.abs(rt.route.curve(s)) < 0.03) continue;
        w.__room.alone();
        const v = T.put('semi', s);
        // (Held still, side by side at every place, however the ride would have brought them there.)
        for (let q = s - 16; q <= s + 16; q += 2) {
          rt.drive.s = s;
          rt.drive.v = 0;
          v.s = q;
          v.v = v.vt = 0;
          rt.run(1, 1e-7);
          least = Math.min(least, w.__room.ofCar(v));
          n++;
        }
      }
      return { least, n, radius: sb.radius };
    });
    expect(r.n, 'places looked at').toBeGreaterThan(100);
    expect(r.least, `room between a lorry and our car (m), radius ${r.radius.toFixed(0)} m, sitting on the ${s}`).toBeGreaterThan(0.25);
  }
});

test('where our road turns at a crossroads, a lorry and a van coming the other way never meet our car, from either seat', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every device');
  await drive(page, 7);
  for (const s of SIDES) {
    await sit(page, s);
    // (A turn each way with a stop sign and with lights; the second kind of vehicle comes from straight ahead, out of the side road.)
    for (const [at, kind, from] of [[39955, 'semi', 100], [62536, 'semi', 100], [62536, 'van', -70], [85126, 'van', -70]] as const) {
      const r = await page.evaluate(
        ([at, kind, from]) => {
          const w = window as any;
          const rt = w.__rt;
          const T = w.__rtTraffic;
          rt.route.ensure(120000);
          const j = rt.route.junctions.find((j: any) => Math.round(j.s) === at);
          if (!j || !j.turn) return null;
          // (Its stop there has yet to be made, whatever was driven before.)
          rt.drive.cleared = -1;
          rt.goTo(j.s - 90);
          rt.run(3, 1 / 30);
          w.__room.alone();
          let v: any;
          if (from > 0) v = T.put(kind, j.s + from);
          else {
            v = T.putCross([...T.sites.values()].find((x: any) => x.j === j), 1, 0, kind, 0);
            v.u = v.path.stopU + from;
          }
          let least = 9;
          let we = false;
          let gone = false;
          for (let i = 0; i < 2700 && !(we && gone); i++) {
            w.__room.alone(v);
            rt.run(1, 1 / 30);
            // (By, or left far behind us and let go.)
            gone ||= from > 0 ? v.s < j.s - 25 || !T.road.includes(v) : !T.cross.includes(v);
            if (!gone) least = Math.min(least, w.__room.ofCar(v));
            we ||= rt.drive.s > j.s + 40;
          }
          return { least, we, gone };
        },
        [at, kind, from] as const,
      );
      const what = `a ${kind} at ${at}, sitting on the ${s}`;
      expect(r, `a corner at ${at}`).not.toBeNull();
      expect(r!.least, `room (m): ${what}`).toBeGreaterThan(0.3);
      expect(r!.we && r!.gone, `both get by: ${what}`).toBe(true);
    }
  }
});

test('on a side road, a bus behind a truck that brakes for its light stops behind it', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every device');
  await drive(page, 7);
  const r = await page.evaluate(() => {
    const w = window as any;
    const rt = w.__rt;
    const T = w.__rtTraffic;
    const R = rt.route;
    R.ensure(120000);
    const j = R.junctions.find((j: any) => j.kind === 'light');
    rt.goTo(j.s - 60);
    rt.run(3, 1 / 30);
    const site = [...T.sites.values()].find((x: any) => x.j === j) as any;
    const put = (kind: string, back: number) => {
      const v = T.putCross(site, 0, 1, kind, 0);
      v.u = v.path.stopU - back;
      v.v = v.vt = 11;
      return v;
    };
    for (const v of [...T.cross]) v.u = 0;
    w.__room.alone();
    const truck = put('truck', 60);
    const bus = put('bus', 84);
    let least = 9;
    let slow = 99;
    for (let i = 0; i < 600 && T.cross.includes(truck); i++) {
      for (let k = T.cross.length; k--; ) if (T.cross[k] !== truck && T.cross[k] !== bus) (T.cross[k].obj.visible = false), T.cross.splice(k, 1);
      // (It brakes as hard as any vehicle here does, whatever its light says.)
      truck.vt = 0;
      rt.run(1, 1 / 30);
      slow = Math.min(slow, truck.v);
      least = Math.min(least, truck.u - truck.len / 2 - (bus.u + bus.len / 2));
    }
    return { least, slow, bus: bus.v };
  });
  expect(r.slow, 'the truck stopped').toBeLessThan(0.1);
  expect(r.bus, 'and the bus').toBeLessThan(0.2);
  expect(r.least, 'the room left between them (m)').toBeGreaterThan(1);
});

test('from outside, a lorry passing close by the view never hides our car or fills the picture, and the view moves smoothly', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every device');
  await drive(page, 744106);
  for (const s of SIDES) {
    await sit(page, s);
    // (As the view steps out, from its set angles by the lane of those coming the other way, and from as far round the other side.)
    // (And on a phone held upright, where it stands further back.)
    for (const key of ['', '2', '3', 'upright']) {
      const r = await page.evaluate(
        ([key, over]) => {
          const w = window as any;
          const rt = w.__rt;
          const T = w.__rtTraffic;
          const o = rt.outside;
          rt.goTo(1000);
          o.toggle(true);
          rt.run(120, 1 / 30);
          const aspect = o.camera.aspect;
          if (key === 'upright') o.resize(390 / 844);
          else if (key) o.key(key, true);
          rt.run(120, 1 / 30);
          o.goal = null;
          if (over) o.yaw = -o.yaw;
          rt.run(60, 1 / 30);
          w.__room.alone();
          const v = T.put('semi', rt.drive.s + 90);
          v.v = v.vt = 15;
          const cam = o.camera;
          const roof = w.__room.V().set(-0.4, 1.75, 0);
          const covers = (x: number, y: number) => {
            // Is what the view shows there one of the lorry's boxes, before our car's own distance?
            const at = w.__room.V().set(x, y, 0.5).unproject(cam);
            const from = w.__room.V().set(0, 0, 0).applyMatrix4(cam.matrixWorld);
            return w.__room.parts(v).some((m: any) => {
              const { min, max } = (m.geometry.boundingBox ?? (m.geometry.computeBoundingBox(), m.geometry.boundingBox)) as any;
              const inv = m.matrixWorld.clone().invert();
              const a = from.clone().applyMatrix4(inv);
              const d = at.clone().applyMatrix4(inv).sub(a);
              let t0 = 0;
              let t1 = Infinity;
              for (const k of ['x', 'y', 'z'] as const) {
                const p = (min[k] - a[k]) / d[k];
                const q = (max[k] - a[k]) / d[k];
                t0 = Math.max(t0, Math.min(p, q));
                t1 = Math.min(t1, Math.max(p, q));
              }
              return t1 > t0;
            });
          };
          let most = 0;
          let hidden = 0;
          let jerk = 0;
          let vy = 0;
          let y = cam.position.y;
          let passed = false;
          for (let i = 0; i < 240; i++) {
            rt.run(1, 1 / 30);
            const n = (cam.position.y - y) * 30;
            if (i) jerk = Math.max(jerk, Math.abs(n - vy));
            vy = n;
            y = cam.position.y;
            if (Math.abs(v.s - rt.drive.s) < 30) {
              passed ||= v.s < rt.drive.s;
              rt.car.group.updateWorldMatrix(true, true);
              for (const m of w.__room.parts(v)) m.updateWorldMatrix(true, false);
              cam.updateWorldMatrix(true, false);
              let c = 0;
              for (let a = 0; a < 7; a++) for (let b = 0; b < 7; b++) c += covers(-0.9 + a * 0.3, -0.9 + b * 0.3) ? 1 : 0;
              most = Math.max(most, c / 49);
              const p = rt.car.group.localToWorld(roof.clone()).project(cam);
              if (covers(p.x, p.y)) hidden++;
            }
          }
          o.resize(aspect);
          o.toggle(false);
          rt.run(150, 1 / 30);
          return { most, hidden: hidden / 30, jerk, passed };
        },
        [key, s === 'right'] as const,
      );
      const what = `view ${key || 'behind'}, sitting on the ${s}`;
      expect(r.passed, `the lorry passed: ${what}`).toBe(true);
      expect(r.most, `the most of the picture it takes: ${what}`).toBeLessThan(0.6);
      expect(r.hidden, `seconds our car's roof is out of sight: ${what}`).toBeLessThan(0.4);
      expect(r.jerk, `the view's rise, change in a frame (m/s): ${what}`).toBeLessThan(2.5);
    }
  }
});
