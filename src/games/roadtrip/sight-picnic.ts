// A family stopped for a picnic by the lake or in a meadow: their car pulled
// onto the grass, a table with a checked cloth, a cooler, a basket, a grown-up
// on the bench and a child running about in a little circle. When the child in
// the car waves (V, or a hand held out toward them riding along), the child at
// the picnic stops and waves back with both arms, and the grown-up lifts a hand.
import * as THREE from 'three';
import { RNG } from '../../engine/rng';
import type { DecorCtx } from './decor';
import type { PicnicPlan } from './sights-plan';
import type { Sight, SightCtx } from './sights';
import { PGeo, SK } from './traffic-geo';
import { lane } from './lane';
import { Figure, parkedCar } from './sight-people';
import { zoneOf } from './traffic-veh';
import { moment } from './moments';
import { limitSpeed } from './drive';

export function buildPicnic(c: DecorCtx, p: PicnicPlan): Sight {
  const R = c.route;
  const rng = new RNG(p.seed);
  const group = new THREE.Group();
  c.world.add(group);
  const h = R.at(p.s).h;
  // Local frame: x along the road, z away from it.
  const yaw = -h;
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  const toW = (x: number, z: number) => ({ x: p.x + x * cs + z * sn, z: p.z - x * sn + z * cs });
  const gy = (x: number, z: number) => {
    const w = toW(x, z);
    return R.ground(w.x, w.z);
  };
  const g = new PGeo();
  const y0 = gy(0, 0);
  g.place(p.x, y0, p.z, yaw);
  // The table and its benches.
  const cloth = rng.pick([0xc83a2a, 0x2a5ac8, 0x3a8a3a]);
  g.box(-0.9, 0.9, 0.72, 0.78, -0.4, 0.4, 0x8a6a48, SK.board);
  // Checked cloth: squares of two colours.
  for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) g.box(-0.85 + i * 0.283, -0.85 + (i + 1) * 0.283, 0.78, 0.79, -0.38 + j * 0.253, -0.38 + (j + 1) * 0.253, (i + j) % 2 ? 0xf0ece4 : cloth, SK.paint);
  for (const x of [-0.75, 0.75]) g.box(x - 0.05, x + 0.05, 0, 0.72, -0.3, 0.3, 0x6a5038, SK.board);
  for (const z of [-0.75, 0.75]) {
    g.box(-0.9, 0.9, 0.42, 0.47, z - 0.13, z + 0.13, 0x8a6a48, SK.board);
    for (const x of [-0.7, 0.7]) g.box(x - 0.04, x + 0.04, 0, 0.42, z - 0.04, z + 0.04, 0x6a5038, SK.board);
  }
  // A cooler and a basket on the grass, a bottle and two cups on the table.
  g.box(1.2, 1.75, 0, 0.42, -0.6, -0.25, rng.pick([0x2a6ac8, 0xd84a2a, 0xe8e2d0]), SK.paint);
  g.box(1.19, 1.76, 0.42, 0.46, -0.61, -0.24, 0xf0ece4, SK.paint);
  g.box(-1.6, -1.15, 0, 0.3, 0.3, 0.62, 0xb08a50, SK.board);
  g.box(-0.2, -0.14, 0.79, 1.02, -0.05, 0.01, 0x3a7a3a, SK.glass);
  g.box(0.2, 0.28, 0.79, 0.88, 0.1, 0.18, 0xf0ece4, SK.paint);
  g.place(null);
  const mesh = g.mesh(true)!;
  group.add(mesh);
  // Their car, pulled off onto the verge a little back up the road.
  const zone = zoneOf(R.stretchAt(p.s).region);
  const car = parkedCar(zone === 'us' ? rng.pick(['minivan', 'suv', 'estate', 'sedan'] as const) : rng.pick(['estate', 'hatch', 'van'] as const), rng, zone);
  const cw = R.worldOf(p.s - 14, 6.2);
  car.obj.position.set(cw.x, Math.max(R.ground(cw.x, cw.z), R.roadY(p.s - 14) - 0.2), cw.z);
  car.obj.rotation.y = -R.at(p.s - 14).h + (lane.verge || -0.12);
  group.add(car.obj);
  // The grown-up on the bench (facing the road), the child running about.
  const adult = new Figure({ shirt: rng.pick([0xe8e2d0, 0x3a5a8a, 0xc87a3a, 0x6a8a5a]), pants: 0x3a3e4a, hat: rng.chance(0.4) ? 0xd8c890 : null, hair: rng.pick([0x3a2a1a, 0x8a5a2a, 0xc8a060]) }, Math.floor(p.seed));
  const aw = toW(0.2, 0.75);
  adult.root.position.set(aw.x, y0 + 0.05, aw.z);
  // Facing the road (local -z): heading h - pi/2.
  adult.root.rotation.y = yaw + Math.PI / 2;
  adult.legR.rotation.z = 1.5;
  adult.legL.rotation.z = 1.5;
  adult.kneeR.rotation.z = -1.5;
  adult.kneeL.rotation.z = -1.5;
  adult.root.position.y -= 0.42;
  group.add(adult.root);
  const kid = new Figure({ shirt: rng.pick([0xe8c03a, 0xd84a3a, 0x4ab85a, 0xc85ab8]), pants: 0x2a3a5a, hat: null, hair: rng.pick([0x3a2a1a, 0xd8b060, 0x8a5a2a]), k: 0.62 }, Math.floor(p.seed) + 1);
  group.add(kid.root);
  let ph = rng.next() * 6.28;
  let waveT = -1;
  let cool = -99;
  let nearT = 0;
  let eased = 0;
  const head = new THREE.Vector3();
  const sp: [number, number] = [0, 0];

  return {
    kind: 'picnic',
    from: p.s - 200,
    to: p.s + 120,
    update(x: SightCtx) {
      if (Math.hypot(p.x - x.car.x, p.z - x.car.z) > 300) return;
      // The child runs round in a loose circle on the grass (stopping to wave).
      if (waveT < 0) ph += x.dt * 1.6;
      const r = 2.6;
      const kx = Math.cos(ph) * r + 0.5;
      const kz = Math.sin(ph) * r * 0.7 + 1.2;
      const kw = toW(kx, kz);
      kid.root.position.set(kw.x, gy(kx, kz), kw.z);
      if (waveT < 0) {
        kid.root.rotation.y = yaw - (ph + Math.PI / 2);
        kid.stride(ph * 5, 1);
        kid.body.rotation.z = -0.15;
      } else {
        waveT += x.dt;
        const a = Math.min(1, waveT * 4, (2.6 - waveT) * 4);
        kid.root.rotation.y = yaw + Math.PI / 2;
        kid.stride(0, 0);
        kid.body.rotation.z = 0;
        // Both arms up, swinging.
        kid.armR.rotation.set(-2.6 * a, 0, 0);
        kid.armL.rotation.set(2.6 * a, 0, 0);
        kid.foreR.rotation.set(Math.sin(waveT * 10) * 0.5 * a, 0, 0);
        kid.foreL.rotation.set(-Math.sin(waveT * 10) * 0.5 * a, 0, 0);
        adult.wave(waveT, a * 0.8);
        if (waveT > 2.6) {
          waveT = -1;
          kid.armL.rotation.set(0, 0, 0);
          kid.foreL.rotation.set(0, 0, 0);
          adult.armR.rotation.set(0, 0, 0.9);
          adult.foreR.rotation.set(0, 0, 0.6);
        }
      }
      if (waveT < 0) {
        adult.armR.rotation.set(0, 0, 0.9);
        adult.foreR.rotation.set(0, 0, 0.6);
        adult.armL.rotation.set(0, 0, 0.9);
        adult.foreL.rotation.set(0, 0, 0.6);
      }
      head.set(kw.x, kid.root.position.y + 1.0, kw.z);
      const s = x.screen(head.x, head.y, head.z, sp);
      if (!s) return;
      // In view ahead: the car eases off a moment.
      if (eased < 4 && s[0] > 300 && s[0] < 1200 && x.see(head.x, head.y, head.z)) {
        eased += x.dt;
        limitSpeed('moment', 11, 0.8);
      }
      if (!x.tip) return;
      const dx = Math.abs(s[0] - x.tip[0]);
      const dy = Math.abs(s[1] - x.tip[1]);
      nearT = dx < 130 && dy < 140 ? nearT + x.dt : 0;
      if (((x.pose === 'wave' && dx < 300 && dy < 260) || nearT > 0.4) && x.t - cool > 20 && x.see(head.x, head.y, head.z)) {
        cool = x.t;
        waveT = 0;
        x.wave();
        moment({ label: 'picnic waves', pts: 4, x: head.x, y: head.y + 0.3, z: head.z, ease: 3 });
      }
    },
    touchables(x, out) {
      const s = x.screen(head.x, head.y, head.z);
      if (s && waveT < 0 && x.see(head.x, head.y, head.z)) out.push(s);
    },
    dispose() {
      group.removeFromParent();
      mesh.geometry.dispose();
      car.dispose();
      adult.dispose();
      kid.dispose();
    },
  };
}
