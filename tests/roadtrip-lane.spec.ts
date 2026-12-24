// Which side of the road the car drives on (lane.ts). From either seat, in the picture the player sees, everyone keeps
// to the right: the car, its traffic, its signs, lights, stop lines and gates; and the wheel is on the car's left. From
// the left seat the picture is turned over by CSS, so places are measured on the screen, through that turning.
import type { Page } from '@playwright/test';
import { test, expect, start, isTouchProject, openRoadTrip, worldReady, limit, QUERY } from './helpers';

type Side = 'right' | 'left';
const SIDES: Side[] = ['right', 'left'];
const sit = (page: Page, s: Side) =>
  page.evaluate((s) => [...document.querySelectorAll<HTMLButtonElement>('#start button')].find((b) => b.textContent === (s === 'left' ? 'Left side' : 'Right side'))!.click(), s);

/** Aids in the page: `__lane.x(s, d, y)`: how far across the screen (0 left .. 1 right) a place on the road is, seen from straight behind the car, above. */
const aids = (page: Page) =>
  page.evaluate(() => {
    const w = window as any;
    const rt = w.__rt;
    const cam = rt.outside.camera.clone();
    const V = () => rt.outside.camera.position.clone();
    const world = rt.strips.root.parent;
    const over = () => new DOMMatrix(getComputedStyle(document.getElementById('view')!).transform).a;
    const look = (p: any) => {
      world.updateWorldMatrix(true, false);
      cam.position.set(-14, 9, 0);
      cam.up.set(0, 1, 0);
      cam.lookAt(6, 0, 0);
      cam.aspect = 16 / 9;
      cam.fov = 60;
      cam.updateProjectionMatrix();
      // (In the car's own coordinates: car.group's.)
      const q = rt.car.group.worldToLocal(p);
      cam.updateMatrixWorld(true);
      q.project(cam);
      return 0.5 + (q.x / 2) * over();
    };
    rt.car.group.updateWorldMatrix(true, false);
    /** The corners of a vehicle on the road, or the car, in the world. */
    const box = (o: any, g: any) => {
      g.boundingBox ?? g.computeBoundingBox();
      const { min, max } = g.boundingBox;
      o.updateWorldMatrix(true, false);
      return [[min.x, min.z], [max.x, min.z], [max.x, max.z], [min.x, max.z]].map(([x, z]) => rt.car.group.worldToLocal(o.localToWorld(V().set(x, 0, z))));
    };
    w.__lane = {
      V,
      world,
      road(s: number, d: number, y = 0) {
        const p = rt.route.at(s);
        rt.car.group.updateWorldMatrix(true, false);
        return look(world.localToWorld(V().set(p.x - Math.sin(p.h) * d, rt.route.roadY(s) + y, p.z + Math.cos(p.h) * d)));
      },
      car() {
        rt.car.group.updateWorldMatrix(true, false);
        return look(rt.car.group.localToWorld(V().set(1, 0, 0)));
      },
      of: (o: any) => (o.updateWorldMatrix(true, false), rt.car.group.updateWorldMatrix(true, false), look(o.getWorldPosition(V()))),
      box,
      /** Where the car is across the road (+ toward the child's window). */
      d: () => rt.route.near(-world.position.x, -world.position.z).d,
    };
  });

/** A page of its own for each test: they go to places far along the road, which the tests that share a trip needn't inherit. */
const drive = async (page: Page, query = QUERY) => {
  await openRoadTrip(page, query);
  await worldReady(page);
  await start(page, 'ride');
  await aids(page);
};

test('the car drives in the right-hand lane of the picture, from either seat, on the straight and round bends', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every device');
  await drive(page);
  for (const s of SIDES) {
    await sit(page, s);
    const got = await page.evaluate(() => {
      const w = window as any;
      const out: { car: number; centre: number; edge: number; d: number }[] = [];
      // (This seed's straights, its sharpest bend each way, 8325 and 8505, and a crossroads.)
      for (const at of [300, 1200, 8325, 8505, 1990]) {
        w.__rt.goTo(at);
        w.__rt.run(2);
        const c = w.__rt.drive.s + 1;
        out.push({ car: w.__lane.car(), centre: w.__lane.road(c, -1.8), edge: Math.max(w.__lane.road(c, 2), w.__lane.road(c, -5.6)), d: w.__lane.d() });
      }
      return out;
    });
    for (const g of got) {
      expect(g.car, `right of the centre line, sitting on the ${s}`).toBeGreaterThan(g.centre + 0.03);
      expect(g.car, `on the road, sitting on the ${s}`).toBeLessThan(g.edge);
      // (The right seat's lane is where it always was: the route's own line.)
      expect(g.d).toBeCloseTo(s === 'right' ? 0 : -3.6, 1);
    }
  }
});

test('what comes the other way passes on the left of the car, and well clear of it and of the hand', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every device');
  await drive(page);
  for (const s of SIDES) {
    await sit(page, s);
    const got = await page.evaluate(() => {
      const w = window as any;
      const T = w.__rtTraffic;
      const out: { kind: string; dx: number; gap: number }[] = [];
      w.__rt.goTo(300);
      for (let i = 0; i < 4500 && out.length < 4; i++) {
        if (i % 90 === 0) T.oncoming();
        w.__rt.run(1, 1 / 30);
        for (const v of T.road) {
          if (v.dir > 0 || v.__seen || Math.abs(v.s - w.__rt.drive.s) > 30) continue;
          // Its nearest corner or side to the car's, along the whole of the pass: across the car, where the two are abreast.
          const xs: any[] = [];
          v.obj.traverse((m: any) => m.isMesh && (m.geometry === v.built.geometry || m.geometry === v.tow?.geometry) && xs.push(...w.__lane.box(m, m.geometry)));
          const lo = Math.min(...xs.map((p: any) => p.x));
          const hi = Math.max(...xs.map((p: any) => p.x));
          const hand = Math.max(...w.__hand.hand.bones.map((b: any) => b.matrix.elements[14]));
          if (hi > -2.5 && lo < 3.4) {
            const side = Math.sign(xs[0].z + xs[2].z);
            const z = Math.min(...xs.map((p: any) => p.z * side));
            v.__gap = Math.min(v.__gap ?? 9, z - Math.max(0.98, side > 0 ? hand : 0));
            v.__dx ??= w.__lane.of(v.obj) - w.__lane.car();
          } else if (v.__gap !== undefined && hi < -2.5) {
            v.__seen = true;
            out.push({ kind: v.kind, dx: v.__dx, gap: v.__gap });
          }
        }
      }
      return out;
    });
    expect(got.length, 'vehicles passed').toBeGreaterThanOrEqual(3);
    for (const g of got) {
      expect(g.dx, `a ${g.kind}, sitting on the ${s}`).toBeLessThan(-0.03);
      expect(g.gap, `room by a ${g.kind} (m), sitting on the ${s}`).toBeGreaterThan(0.5);
    }
  }
});

test('stop lines, lights and signs for us are on our side and face us; theirs on theirs; so with a level crossing\'s gates', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every device');
  await drive(page);
  test.setTimeout(limit(180_000));
  for (const s of SIDES) {
    await sit(page, s);
    const got = await page.evaluate(() => {
      const w = window as any;
      const { V, world } = w.__lane;
      const R = w.__rt.route;
      const out: { what: string; toUs: boolean; x: number; before: boolean }[] = [];
      const R0 = R.near.bind(R);
      const add = (what: string, toUs: boolean, x: number, z: number, mid: number) => {
        const n = R0(x, z);
        out.push({ what, toUs, x: w.__lane.road(w.__rt.drive.s + 12, n.d) - w.__lane.road(w.__rt.drive.s + 12, -1.8), before: n.s < mid });
      };
      // A crossroads with lights, straight on (2023 on this seed).
      R.ensure(70000);
      const j = R.junctions.find((j: any) => j.turn === 0 && j.kind === 'light');
      w.__rt.goTo(j.s - 120);
      w.__rt.run(5);
      const i = R.junctions.indexOf(j);
      const site = [...w.__rtTraffic.sites.values()].find((x: any) => x.j === j) as any;
      if (!site) throw new Error(`no site at ${i}`);
      for (const m of site.marks) {
        const p = site.world(m.x, m.z);
        add(m.what, m.look < 0, p.x, p.z, j.s + 9);
      }
      // A level crossing.
      const q = R.railways.flatMap((r: any) => r.crossings)[0];
      w.__rt.goTo(q.s - 200);
      w.__rt.run(30);
      world.traverse((o: any) => {
        if (!/ gate$/.test(o.name)) return;
        const at = world.worldToLocal(o.getWorldPosition(V()));
        if (Math.abs(R0(at.x, at.z).s - q.s) > 60) return;
        add(o.name, o.name === 'our gate', at.x, at.z, q.s);
        // (The boom's far end comes in over its own lane, not out over the field.)
        const end = world.worldToLocal(o.localToWorld(V().set(0, 1, -3)));
        if (Math.abs(R0(end.x, end.z).d + 1.8) > Math.abs(R0(at.x, at.z).d + 1.8)) throw new Error('the boom points off the road');
      });
      return out;
    });
    for (const what of ['line', 'light', 'our gate', 'their gate']) expect(got.filter((g) => g.what === what).length, what).toBeGreaterThan(0);
    for (const g of got) {
      expect(g.x * (g.toUs ? 1 : -1), `${g.what} for ${g.toUs ? 'us' : 'them'}, on that side, sitting on the ${s}`).toBeGreaterThan(0.01);
      if (g.what === 'line' || g.what.endsWith('gate')) expect(g.before, `${g.what}: on the way in`).toBe(g.toUs);
    }
  }
});

test('stop signs, road works, their flagger and a narrow bridge\'s warning: for us on our side, for those coming on theirs', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every device');
  test.setTimeout(limit(180_000));
  // (Seed 5 has road works at 2543 and a crossroads with stop signs at 5669.)
  await drive(page, 'seed=5&biome=mountain&weather=clear&manual');
  for (const s of SIDES) {
    await sit(page, s);
    const got = await page.evaluate(() => {
      const w = window as any;
      const R = w.__rt.route;
      R.ensure(30000);
      const out: { what: string; toUs: boolean; x: number }[] = [];
      const add = (what: string, toUs: boolean, d: number) => {
        const at = w.__rt.drive.s + 12;
        out.push({ what, toUs, x: w.__lane.road(at, d) - w.__lane.road(at, -1.8) });
      };
      // (Also when they have been driven past before.)
      w.__rtTraffic.events.clear();
      w.__rt.goTo(2350);
      w.__rt.run(5);
      const zone = w.__rtTraffic.active.find((e: any) => e.kind === 'works').works;
      /** The middle, across the road, of what is drawn at x along the works, over a man's knee. */
      const middle = (mesh: any, x: number) => {
        const p = mesh.geometry.getAttribute('position');
        let n = 0;
        let z = 0;
        for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i) - x) < 0.7 && p.getY(i) > 1) n++, (z += p.getZ(i));
        return n ? z / n : NaN;
      };
      const meshes = zone.group.children.filter((c: any) => c.geometry);
      for (const x of [-150, -75]) add('works sign', true, meshes.map((c: any) => middle(c, x)).find((z: number) => !Number.isNaN(z)));
      add('flagger', true, middle(meshes.find((c: any) => c.name === 'flagger'), -6));
      const j = R.junctions.find((j: any) => j.kind === 'sign' && j.turn === 0);
      w.__rt.goTo(j.s - 120);
      w.__rt.run(5);
      const site = [...w.__rtTraffic.sites.values()].find((x: any) => x.j === j) as any;
      for (const m of site.marks) {
        const p = site.world(m.x, m.z);
        add(m.what, m.look < 0, R.near(p.x, p.z).d);
      }
      for (const c of R.crossings) {
        w.__rt.goTo(c.s0 - 150);
        w.__rt.run(3);
        let z: number | undefined;
        w.__rt.strips.root.traverse((o: any) => (z = o.userData.across ?? z));
        if (z === undefined) continue;
        add('narrow bridge sign', true, z);
        break;
      }
      return out;
    });
    for (const what of ['sign', 'works sign', 'flagger', 'narrow bridge sign']) expect(got.filter((g) => g.what === what && g.toUs).length, what).toBeGreaterThan(0);
    for (const g of got) expect(g.x * (g.toUs ? 1 : -1), `${g.what} for ${g.toUs ? 'us' : 'them'}, on that side, sitting on the ${s}`).toBeGreaterThan(0.01);
  }
});

test('the car stays at a level crossing\'s gates till the train has gone, however slowly the device draws', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every device');
  await drive(page, 'seed=7&weather=clear&manual&side=left');
  const r = await page.evaluate(() => {
    const w = window as any;
    w.__rt.goTo(14700);
    let stopped = 0;
    let past = 0;
    for (let i = 0; i < 900; i++) {
      w.__rt.run(1, 1 / 20);
      for (const g of w.__rtTraffic.levelGates) {
        if (!g.shut || Math.abs(g.ourStop - w.__rt.drive.s) > 12) continue;
        if (w.__rt.drive.v < 0.2) stopped++;
        if (w.__rt.drive.s > g.ourStop + 0.5) past++;
      }
    }
    return { stopped, past };
  });
  expect(r.stopped, 'frames waited at the gates').toBeGreaterThan(100);
  expect(r.past, 'frames past the line with the gates down').toBe(0);
});

test('the wheel is on the car\'s left as seen, from outside and in the painted cabin', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the same on every device');
  await drive(page);
  for (const s of SIDES) {
    await sit(page, s);
    const z = await page.evaluate(() => {
      const w = window as any;
      const over = new DOMMatrix(getComputedStyle(document.getElementById('view')!).transform).a;
      const p = w.__rt.outside.body.mesh.geometry.getAttribute('position');
      // (The rim, over the dash's edge and behind it: nothing else of the car is there.)
      const at: number[] = [];
      for (let i = 0; i < p.count; i++) if (p.getX(i) > 0.72 && p.getX(i) < 0.94 && p.getY(i) > 1.01 && p.getY(i) < 1.2 && Math.abs(p.getZ(i)) < 0.65) at.push(p.getZ(i) * over);
      return { n: at.length, min: Math.min(...at), max: Math.max(...at) };
    });
    expect(z.n, 'a wheel').toBeGreaterThan(20);
    expect(z.max, `on the left, sitting on the ${s}`).toBeLessThan(0);
  }
  // From the back seat: only the left one has the wheel before it, its rim standing over the headrest.
  const rim = async (s: Side) => {
    await sit(page, s);
    return page.evaluate(() => {
      (window as any).__rt.step(1);
      const g = (window as any).__rt.pass.octx as CanvasRenderingContext2D;
      const k = g.canvas.width / 1344;
      // Opaque paint in the windscreen's opening, above the dash and the headrest.
      let n = 0;
      const d = g.getImageData(Math.round(90 * k), Math.round(345 * k), Math.round(230 * k), Math.round(28 * k)).data;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 200) n++;
      return n / (d.length / 4);
    });
  };
  expect(await rim('left')).toBeGreaterThan((await rim('right')) + 0.05);
});

for (const trip of ['cavern', 'sea'])
  test(`the ${trip} trip keeps the lane by the sights; from the left seat its road is a one-way road`, async ({ page }, info) => {
    test.skip(isTouchProject(info), 'the same on every device');
    test.setTimeout(limit(180_000));
    await drive(page, `trip=${trip}&seed=744106&manual`);
    const paint = () =>
      page.evaluate(() => {
        const w = window as any;
        w.__rt.goTo(800);
        w.__rt.run(30);
        const { V, world } = w.__lane;
        const n = { yellow: 0, white: 0, d: w.__lane.d() };
        world.updateWorldMatrix(true, true);
        w.__rt.strips.root.traverse((o: any) => {
          const c = o.geometry?.getAttribute('color');
          if (!c || o.isInstancedMesh) return;
          const p = o.geometry.getAttribute('position');
          for (let i = 0; i < p.count; i++) {
            const [r, g, b] = [c.getX(i), c.getY(i), c.getZ(i)];
            const yellow = r > 0.6 && g > 0.35 && g < 0.5 && b < 0.1;
            const white = r > 0.6 && g > 0.6 && b > 0.55;
            if (!yellow && !white) continue;
            const q = world.worldToLocal(o.localToWorld(V().fromBufferAttribute(p, i)));
            if (Math.abs(w.__rt.route.near(q.x, q.z).d + 1.8) < 0.15) n[yellow ? 'yellow' : 'white']++;
          }
        });
        return n;
      });
    const right = await paint();
    expect(right.yellow).toBeGreaterThan(20);
    await sit(page, 'left');
    const left = await paint();
    expect(left.yellow, 'no line between two ways').toBe(0);
    expect(left.white, 'a white lane line').toBeGreaterThan(20);
    expect(left.d).toBeCloseTo(right.d, 2);
    await sit(page, 'right');
    expect((await paint()).yellow, 'and back').toBeGreaterThan(20);
  });
