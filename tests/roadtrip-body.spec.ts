// The child's own body, seen when looking down at the feet: one child, not parts. The T-shirt's sleeve
// (the arm, hand3d.ts) comes out of a shoulder that is part of the torso (body3d.ts), never ending in a cap
// in the air; and the shorts are one clean garment over the thighs, with no band of another colour at the
// hem or the sock's top.
import type { Page } from '@playwright/test';
import { test, expect, start, isTouchProject, limit } from './helpers';

/** Arm poses the look down is taken in: the window down (out of it, waving, leaning, reaching back), and up (on the glass, in the lap). */
const POSES: { name: string; window: number; tip: [number, number]; pose: string }[] = [
  { name: 'out of the window', window: 0, tip: [900, 120], pose: 'open' },
  { name: 'waving', window: 0, tip: [705, 140], pose: 'wave' },
  { name: 'leaning to the window', window: 0, tip: [1150, 250], pose: 'flat' },
  { name: 'reaching back', window: 0, tip: [1250, 450], pose: 'flat' },
  { name: 'reaching forward', window: 0, tip: [600, 300], pose: 'flat' },
  { name: 'on the glass', window: 1, tip: [600, 300], pose: 'flat' },
  { name: 'in the lap', window: 1, tip: [300, 500], pose: 'flat' },
];

/**
 * In the pose, looking down `deg` degrees: how the sleeve's end sits in the torso, how far the shoulder girdle
 * has had to carry the shoulder, and where the top of the torso (the collar) is in the picture.
 */
async function lookDown(page: Page, p: (typeof POSES)[number], deg: number) {
  return page.evaluate(
    ([p, deg]) => {
      const w = window as any;
      w.__hand.env({ window: p.window });
      w.__hand.force({ pose: p.pose, strength: 1 });
      w.__hand.tip(p.tip);
      w.__rt.step(60, 1 / 30);
      w.__head.look(600, deg);
      w.__rt.step(45, 1 / 30);
      // (The view is placed as each step call draws: a step more, so the body is judged against the look.)
      w.__rt.step(2, 1 / 30);
      const h = w.__hand.hand;
      const b = h.body3d;
      // (Posed as drawn: the body poses its vertices only when some of it is in the picture.)
      const drawn = b.mesh.visible;
      b.update({ ...h.bodyIn, view: null });
      const pos: Float32Array = b.geo.getAttribute('position').array;
      const bnd: Float32Array = b.geo.getAttribute('aBind').array;
      const idx: ArrayLike<number> = b.geo.index.array;
      // The torso's triangles (a closed surface, its vertices tagged part 1), posed as drawn.
      const tris: number[] = [];
      for (let i = 0; i < idx.length; i += 3) if (Math.round(bnd[idx[i] * 4 + 3]) === 1) tris.push(idx[i], idx[i + 1], idx[i + 2]);
      const P = (k: number) => [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]];
      const sub = (a: number[], c: number[]) => [a[0] - c[0], a[1] - c[1], a[2] - c[2]];
      const cross = (a: number[], c: number[]) => [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]];
      const dot = (a: number[], c: number[]) => a[0] * c[0] + a[1] * c[1] + a[2] * c[2];
      // (Inside a closed surface: a ray out from the point crosses it an odd number of times.)
      const ray = [0.31, 0.83, 0.47];
      const inside = (o: number[]) => {
        let n = 0;
        for (let i = 0; i < tris.length; i += 3) {
          const a = P(tris[i]);
          const e1 = sub(P(tris[i + 1]), a);
          const e2 = sub(P(tris[i + 2]), a);
          const q = cross(ray, e2);
          const det = dot(e1, q);
          if (Math.abs(det) < 1e-12) continue;
          const s = sub(o, a);
          const u = dot(s, q) / det;
          if (u < 0 || u > 1) continue;
          const r = cross(s, e1);
          const v = dot(ray, r) / det;
          if (v < 0 || u + v > 1) continue;
          if (dot(e2, r) / det > 0) n++;
        }
        return n % 2 === 1;
      };
      // The sleeve's domed end: the half of a ball of the sleeve's radius (hand3d-mesh.ts: 0.039 m) round the
      // shoulder joint that faces away from the upper arm. Every point of it must be inside the torso.
      const S = h.S.toArray();
      const E = h.E.toArray();
      const u = sub(E, S);
      const ul = Math.hypot(...u);
      const out: number[][] = [];
      let n = 0;
      for (let i = 0; i < 12; i++)
        for (let j = 0; j < 6; j++) {
          const th = (i / 12) * Math.PI * 2;
          const ph = ((j + 0.5) / 6) * Math.PI;
          const d = [Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th)];
          if (dot(d, u) / ul > -0.05) continue;
          const pt = [S[0] + d[0] * 0.036, S[1] + d[1] * 0.036, S[2] + d[2] * 0.036];
          n++;
          if (!inside(pt)) out.push(pt.map((v) => +v.toFixed(3)));
        }
      // The top of the torso, the collar, where the camera sees it (NDC y; below -1 is below the picture).
      const cam = w.__rt.car.view;
      cam.updateMatrix();
      const inv = cam.matrix.clone().invert();
      const shape = b.constructor.shape ?? {};
      let collarY = b.torsoPoint ? -9 : 9;
      for (let i = 0; i < 24 && b.torsoPoint; i++) {
        const a = (i / 24) * Math.PI * 2;
        const pt = b.torsoPoint(shape.top - 0.006, 0.01 + 0.02 * Math.cos(a), 0.03 * Math.sin(a), h.S.clone());
        const q = pt.applyMatrix4(inv);
        if (q.z > -0.02) continue;
        q.applyMatrix4(cam.projectionMatrix);
        if (Math.abs(q.x) < 1) collarY = Math.max(collarY, q.y);
      }
      return { capPoints: n, capOutside: out, girdle: b.girdle?.length() ?? 1, girdleMax: shape.girdleMax ?? 0, collarY, look: w.__head.state().look, drawn };
    },
    [p, deg] as const,
  );
}

test("looking down, the sleeve comes out of the child's own shoulder: its end is inside the torso in every arm pose", async ({ trip: page }, info) => {
  test.skip(isTouchProject(info), 'the same geometry on every device');
  test.setTimeout(limit(240_000));
  await start(page, 'ride');
  await page.evaluate(() => (window as any).__rt.stop());
  for (const p of POSES)
    for (const deg of [55, 75]) {
      const r = await lookDown(page, p, deg);
      const what = `${p.name}, looking down ${deg}°`;
      expect(r.look, `${what}: looking down`).toBeGreaterThan(0.95);
      // (The shoulder, the chest and the legs are drawn: in the picture, they're not culled.)
      expect(r.drawn, `${what}: the body is drawn`).toBe(true);
      expect(r.capPoints, `${what}: points on the sleeve's end`).toBeGreaterThan(20);
      // (Before: the sleeve ended in a round cap in the air, the torso far below and behind it.)
      expect(r.capOutside, `${what}: points of the sleeve's domed end outside the torso`).toEqual([]);
      // (The ball of the shoulder carried only a few centimetres to the arm's joint: never a long stretched shoulder.)
      expect(r.girdle, `${what}: how far the shoulder girdle carries the shoulder (m)`).toBeLessThanOrEqual(r.girdleMax + 0.005);
      // (The chest hangs below and behind the eye: the top of the torso, the collar, is not seen from inside the head.)
      expect(r.collarY, `${what}: the collar's top in the picture (NDC y)`).toBeLessThan(-0.15);
      await page.evaluate(() => (window as any).__head.look(0.01));
      await page.evaluate(() => (window as any).__rt.step(30, 1 / 30));
    }
});

test('the shorts are one clean garment: no triangle blends two materials that are not next to each other, and the thigh is covered to the hem', async ({ trip: page }, info) => {
  test.skip(isTouchProject(info), 'the same geometry on every device');
  const r = await page.evaluate(() => {
    const b = (window as any).__hand.hand.body3d;
    const mat: Float32Array = b.geo.getAttribute('aMat').array;
    const bnd: Float32Array = b.geo.getAttribute('aBind').array;
    const idx: ArrayLike<number> = b.geo.index.array;
    const shape = b.constructor.shape;
    // (The material number is blended across a triangle and rounded per pixel: a triangle from shorts to skin
    // numbered two apart drew a band of whatever is numbered between, the T-shirt's yellow, round the hem.)
    const wide: string[] = [];
    for (let i = 0; i < idx.length; i += 3) {
      const m = [mat[idx[i] * 2], mat[idx[i + 1] * 2], mat[idx[i + 2] * 2]];
      if (Math.max(...m) - Math.min(...m) > 1.01 && wide.length < 5) wide.push(m.join('/'));
    }
    // Every vertex of the legs (part 0) above the hem's highest point is the shorts'; none below the hem's lowest.
    let legs = 0;
    for (let k = 0; k < bnd.length / 4; k++) if (Math.round(bnd[k * 4 + 3]) === 0) legs++;
    if (!shape) return { wide, bare: -1, below: -1, legs };
    const [h0, drop] = shape.hem as [number, number];
    let bare = 0;
    let below = 0;
    for (let k = 0; k < bnd.length / 4; k++) {
      if (Math.round(bnd[k * 4 + 3]) !== 0) continue;
      const x = bnd[k * 4];
      const m = Math.round(mat[k * 2]);
      if (x < h0 - 0.003 && m !== shape.mat.shorts) bare++;
      if (x > h0 + drop + 0.004 && x < shape.cuff - 0.01 && m === shape.mat.shorts) below++;
    }
    return { wide, bare, below, legs };
  });
  expect(r.legs, 'leg vertices').toBeGreaterThan(1000);
  expect(r.wide, 'triangles blending materials that are not next to each other (a band of a third colour)').toEqual([]);
  expect(r.bare, 'thigh vertices above the hem not in the shorts').toBe(0);
  expect(r.below, 'shorts vertices below the hem').toBe(0);
});
