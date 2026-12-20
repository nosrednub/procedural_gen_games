// A guardrail where the land drops away steeply beside the road (a lakeside
// slope, a mountain pass, a cliff top): a galvanised rail on posts at the edge
// of the shoulder on the child's side. The fingers trail along it: each post
// knocks past under them, and every few a little glint and a point.
import * as THREE from 'three';
import type { DecorCtx } from './decor';
import type { RailPlan } from './sights-plan';
import type { Sight } from './sights';
import { PGeo, SK } from './traffic-geo';
import { moment } from './moments';

const D = 4.9;
const TOP = 0.82;
const STEP = 4;

export function buildRail(c: DecorCtx, p: RailPlan): Sight {
  const R = c.route;
  const g = new PGeo();
  const posts: { s: number; x: number; y: number; z: number; dx: number }[] = [];
  for (const [a, b] of p.runs) {
    for (let s = a; s <= b; s += STEP) {
      const w = R.worldOf(s, D);
      const ry = R.roadY(s);
      const gy = Math.min(R.ground(w.x, w.z), ry - 0.3);
      const h = R.at(s).h;
      g.place(w.x, 0, w.z, -h);
      g.box(-0.06, 0.06, gy - 0.4, ry + TOP - 0.05, -0.05, 0.05, 0x6a6e70, SK.plain);
      posts.push({ s, x: w.x, y: ry + TOP, z: w.z, dx: NaN });
      // The rail to the next post: a W-beam (two bright ribs and a darker middle).
      if (s + STEP <= b) {
        const m = s + STEP / 2;
        const wm = R.worldOf(m, D - 0.08);
        const ym = R.roadY(m);
        const hm = R.at(m).h;
        g.place(wm.x, ym, wm.z, -hm);
        // (Each rib a box per span: the road's grade is small enough to step it post by post.)
        const L = STEP / 2 + 0.02;
        g.box(-L, L, TOP - 0.32, TOP - 0.2, -0.08, -0.03, 0xb4babc, SK.paint);
        g.box(-L, L, TOP - 0.2, TOP - 0.12, -0.06, -0.02, 0x8a9092, SK.paint);
        g.box(-L, L, TOP - 0.12, TOP, -0.08, -0.03, 0xb4babc, SK.paint);
      }
    }
  }
  g.place(null);
  const mesh = g.mesh(true);
  if (mesh) c.world.add(mesh);
  const sp: [number, number] = [0, 0];
  let run = 0;
  let last = -9;

  return {
    kind: 'rail',
    from: p.s,
    to: p.s1,
    update(x) {
      if (!x.tip || x.car.s < p.s - 60 || x.car.s > p.s1 + 10) return;
      for (const q of posts) {
        if (q.s < x.car.s - 4 || q.s > x.car.s + 30) continue;
        const s = x.screen(q.x, q.y, q.z, sp);
        if (!s) continue;
        const dx = s[0] - x.tip[0];
        const crossed = q.dx < 0 && dx >= 0 && dx - q.dx < 300;
        q.dx = dx;
        if (!crossed || Math.abs(s[1] - x.tip[1]) > 70) continue;
        if (!x.see(q.x, q.y, q.z)) continue;
        // A post knocks past; every few, a glint and a point.
        if (x.t - last > 2) run = 0;
        last = x.t;
        if (run++ % 4 === 0) moment({ label: 'guardrail', pts: 1, x: q.x, y: q.y, z: q.z });
      }
    },
    touchables(x, out) {
      for (const q of posts) {
        if (q.s < x.car.s - 2 || q.s > x.car.s + 30) continue;
        const s = x.screen(q.x, q.y, q.z);
        if (s) out.push(s);
      }
    },
    dispose() {
      mesh?.removeFromParent();
      mesh?.geometry.dispose();
    },
  };
}
