// Trees must not pop in: what stands beside the road up close (planted by the near tiles) must already
// have been there from afar (planted by the far tiles), the same plant in the same place.
import { test, expect, openRoadTrip, worldReady, isTouchProject, limit } from './helpers';

test('every tall plant beside the road is already there, in the same place, from far off', async ({ page }, info) => {
  test.skip(isTouchProject(info), 'the planting is the same on every device');
  test.setTimeout(limit(120_000));
  // (Farmland: orchards and hedges, which once had no far copy and came out of nowhere 300 m off.)
  await openRoadTrip(page, 'seed=744106&weather=clear&manual&biome=farm');
  await worldReady(page);
  const got = await page.evaluate(() => {
    const rt = (window as any).__rt;
    rt.goTo(rt.drive.s + 400);
    rt.run(30, 1 / 30);
    type P = { x: number; y: number; z: number; h: number; cell: number };
    const near: P[] = [];
    const far: P[] = [];
    rt.land.root.traverse((o: any) => {
      const g = o.geometry;
      if (!o.isInstancedMesh || !g.getAttribute('aLod') || !g.getAttribute('aCell')) return;
      o.updateWorldMatrix(true, false);
      const W = o.matrixWorld.elements;
      const m = o.instanceMatrix.array;
      const lod = g.getAttribute('aLod');
      const hand = g.getAttribute('aHand');
      const cell = g.getAttribute('aCell');
      for (let k = 0; k < lod.count; k++) {
        // (4 and up: a near tile's plant; 8 and up: a far tile's copy of one.)
        const ring = Math.floor(lod.getX(k) / 4);
        if (!ring) continue;
        const i = k * 16;
        // (A far copy knows how far its coarse ground lies below the true one, and comes up by that much as it nears.)
        (ring === 1 ? near : far).push({ x: W[12] + m[i + 12], y: W[13] + m[i + 13] + (hand ? hand.getZ(k) : 0), z: W[14] + m[i + 14], h: m[i + 5], cell: cell.getX(k) });
      }
    });
    const at = (x: number, z: number) => `${x},${z}`;
    const grid = new Map<string, P[]>();
    for (const p of far) {
      const k = at(Math.floor(p.x / 2), Math.floor(p.z / 2));
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k)!.push(p);
    }
    let tall = 0;
    let missing = 0;
    let other = 0;
    let foot = 0;
    for (const p of near) {
      if (p.h < 3) continue; // (Low growth has no far copy: 300 m off it is a few pixels.)
      tall++;
      let best: P | null = null;
      let d0 = 0.3;
      for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++)
          for (const q of grid.get(at(Math.floor(p.x / 2) + a, Math.floor(p.z / 2) + b)) ?? []) {
            const d = Math.hypot(q.x - p.x, q.z - p.z) + (q.cell === p.cell ? 0 : 0.05) + Math.abs(q.h - p.h) * 0.01;
            if (d < d0) (d0 = d), (best = q);
          }
      if (!best) missing++;
      else {
        if (best.cell !== p.cell || Math.abs(best.h - p.h) > 0.02) other++;
        foot = Math.max(foot, Math.abs(best.y - p.y));
      }
    }
    return { tall, missing, other, foot };
  });
  expect(got.tall, 'there are trees to compare').toBeGreaterThan(300);
  expect(got.missing, 'tall plants with no far copy').toBe(0);
  expect(got.other / got.tall, 'share whose far copy is another kind or size').toBeLessThan(0.01);
  expect(got.foot, 'furthest a far copy ends up from its plant\'s own ground (m)').toBeLessThan(0.5);
});
