// A log cabin in the woods or up in the mountains: round logs on a fieldstone
// footing, a stone chimney at the end, a porch with a bench, a woodpile under
// the eaves, a gravel track down to the road with the mailbox at the end of it.
// Smoke rises from the chimney (more in the cold, little on a summer day) and
// drifts off with the wind; when the child's fingers reach into it, it curls
// round them. The windows glow warm at night. On a fine day someone may be out
// splitting wood at the block: each round split in two, the halves stacked on
// the pile; he looks up and waves if the child does. Snow lies on the roof in
// winter.
import * as THREE from 'three';
import { RNG } from '../../engine/rng';
import type { DecorCtx } from './decor';
import type { CabinPlan } from './sights-plan';
import type { Sight, SightCtx } from './sights';
import { PGeo, SK } from './traffic-geo';
import { Figure } from './sight-people';
import { Mailbox } from './sight-mailbox';
import { moment } from './moments';
import { env, } from './env';
import { floraU } from './flora-mat';
import { dayParts } from './wildlife-lib';

let smokeTex: THREE.Texture | null = null;
function puffTexture(): THREE.Texture {
  if (smokeTex) return smokeTex;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,0.9)');
  gr.addColorStop(0.5, 'rgba(255,255,255,0.45)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  smokeTex = new THREE.CanvasTexture(cv);
  return smokeTex;
}

const PUFFS = 26;
const LOG = 0x7a5232;

export function buildCabin(c: DecorCtx, p: CabinPlan): Sight {
  const R = c.route;
  const rng = new RNG(p.seed);
  const group = new THREE.Group();
  c.world.add(group);
  // Local frame: x along the road, z away from it (the road is at -z), y up from the floor.
  const yaw = -p.h + (p.d < 0 ? Math.PI : 0);
  const floor = p.y + 0.35;
  const L = rng.range(3.2, 4.2); // half length
  const W = rng.range(2.6, 3.2); // half depth
  const wallH = 2.6;
  const ridge = wallH + rng.range(1.7, 2.2);
  const roofCol = rng.pick([0x3e4a3a, 0x4a3a30, 0x5a3a2c, 0x3a3e46]);
  const logCol = rng.pick([LOG, 0x6a4a2e, 0x8a6240]);
  const g = new PGeo();
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  /** Local (x, z) to world. */
  const toW = (x: number, z: number) => ({ x: p.x + x * cs + z * sn, z: p.z - x * sn + z * cs });
  /** Ground height at local (x, z), relative to the floor. */
  const gy = (x: number, z: number) => {
    const w = toW(x, z);
    return R.ground(w.x, w.z) - floor;
  };
  g.place(p.x, floor, p.z, yaw);
  // Fieldstone footing, down into the ground wherever it falls away.
  const low = Math.min(gy(-L, -W), gy(L, -W), gy(-L, W), gy(L, W), gy(0, -W - 2)) - 0.4;
  g.box(-L - 0.1, L + 0.1, low, 0.05, -W - 0.1, W + 0.1, 0x8a8478, SK.stone);
  // Log walls, with the log ends crossing out at the corners.
  g.box(-L, L, 0, wallH, -W, W, logCol, SK.log);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.box(sx * L - 0.22, sx * L + 0.22, 0, wallH + 0.1, sz * W - 0.22, sz * W + 0.22, logCol, SK.log);
  g.gable(-L, L, -W, W, wallH, ridge, roofCol, logCol, true, 0.55);
  // The door and windows on the front (toward the road), a window in each end.
  const front = -W - 0.02;
  g.box(-0.5, 0.5, 0, 2.0, front - 0.02, front + 0.02, 0x4a2e1c, SK.paint);
  for (const wx of [-L * 0.55, L * 0.55]) {
    g.box(wx - 0.62, wx + 0.62, 0.85, 1.95, front - 0.06, front + 0.02, 0xd8cdb4, SK.plain);
    g.box(wx - 0.5, wx + 0.5, 0.95, 1.85, front - 0.09, front, 0x26343c, SK.window);
  }
  g.box(-L - 0.04, -L + 0.02, 0.95, 1.85, -0.6, 0.6, 0x26343c, SK.window, { nx: SK.window });
  // The porch: a plank deck, posts, a lean-to roof, a bench.
  g.box(-L + 0.2, L - 0.2, -0.15, 0, -W - 2.0, -W, 0x8a6a48, SK.board);
  for (const px of [-L + 0.4, L - 0.4]) g.box(px - 0.1, px + 0.1, -0.15, wallH - 0.05, -W - 1.9, -W - 1.7, logCol, SK.log);
  g.quad([[-L + 0.1, wallH, -W], [L - 0.1, wallH, -W], [L - 0.1, wallH - 0.45, -W - 2.2], [-L + 0.1, wallH - 0.45, -W - 2.2]], roofCol, SK.shingle, new THREE.Vector3(0, 1, -0.2));
  g.box(L * 0.2, L * 0.2 + 1.4, 0.4, 0.48, -W - 0.5, -W - 0.15, 0x6a4a30, SK.board);
  // The chimney: fieldstone up the end wall and over the ridge.
  const chx = L + 0.45;
  const chz = rng.range(-0.6, 0.8);
  const chTop = ridge + 0.7;
  g.box(chx - 0.45, chx + 0.45, low, chTop, chz - 0.5, chz + 0.5, 0x7e7870, SK.stone);
  g.box(chx - 0.5, chx + 0.5, chTop, chTop + 0.12, chz - 0.55, chz + 0.55, 0x6a645c, SK.plain);
  // The woodpile against the other end, under the eaves: log ends toward the road.
  const wpx = -L - 0.75;
  for (let row = 0; row < 4; row++)
    for (let k = 0; k < 6 - (row > 2 ? 1 : 0); k++) {
      const z0 = -W + 0.6 + k * 0.32 + (row % 2) * 0.16;
      const y0 = 0.15 + row * 0.28;
      g.box(wpx - 0.45, wpx + 0.45, y0 - 0.13, y0 + 0.13, z0 - 0.14, z0 + 0.14, 0x6a5038, SK.log);
      g.box(wpx - 0.4, wpx + 0.4, y0 - 0.1, y0 + 0.1, z0 - 0.15, z0 - 0.14, 0xc8a070, SK.paint);
    }
  // The chopping block, out front at the side.
  const bx = -L + 0.6;
  const bz = -W - 3.6;
  g.post(bx, bz, 0.26, gy(bx, bz) - 0.2, gy(bx, bz) + 0.5, 0x6a5038, SK.log, 8);
  // A gravel track down toward the road.
  const roadZ = -(Math.abs(p.d) - 4.6);
  for (let z = -W - 2.2; z > roadZ; z -= 1.6) {
    const y0 = gy(L * 0.3, z) + 0.02;
    g.box(L * 0.3 - 1.3, L * 0.3 + 1.3, y0 - 0.2, y0 + 0.01, z - 0.82, z + 0.82, 0x9a8a70, SK.plain);
  }
  g.place(null);
  const house = g.mesh(true)!;
  group.add(house);

  // Snow on the roof (shown with the snow on the ground).
  const sg = new PGeo();
  sg.place(p.x, floor, p.z, yaw);
  sg.gable(-L, L, -W, W, wallH + 0.06, ridge + 0.06, 0xf4f6fa, 0xf4f6fa, true, 0.6);
  sg.place(null);
  const snowMat = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0 });
  const snowRoof = new THREE.Mesh(sg.geometry(), snowMat);
  snowRoof.visible = false;
  group.add(snowRoof);

  // The mailbox at the end of the track.
  let mail: Mailbox | null = null;
  if (p.d > 0) {
    const w = R.worldOf(p.s + (L * 0.3 + 1.8) * (p.d < 0 ? -1 : 1), 6.4);
    mail = new Mailbox(group, w.x, Math.max(R.ground(w.x, w.z), R.roadY(p.s) - 0.4), w.z, -p.h - Math.PI / 2, rng.pick([0x2a2a2e, 0x3a5a3a, 0x7a2a24]), 'mailbox flag');
  }

  // ---- Smoke from the chimney ----
  const top = toW(chx, chz);
  const smokeAt = new THREE.Vector3(top.x, floor + chTop + 0.2, top.z);
  const cold = Math.max(0, 1 - Math.abs((((env.season % 4) + 4) % 4) - 3) / 1.3);
  const lit = rng.chance(0.7 + cold * 0.3);
  const mat = new THREE.SpriteMaterial({ map: puffTexture(), color: 0xc8c8c4, transparent: true, depthWrite: false, opacity: 0 });
  const puffs = Array.from({ length: PUFFS }, () => {
    const s = new THREE.Sprite(mat.clone());
    s.visible = false;
    group.add(s);
    return { s, age: 99, life: 6, vx: 0, vy: 0, vz: 0, spin: 0, curl: 0 };
  });
  let puffT = 0;
  let pk = 0;
  let curled = -99;

  // ---- Someone splitting wood, on a fine day ----
  const dp = dayParts();
  const cutter = rng.chance(0.55) && dp.night < 0.4 ? new Figure({ shirt: rng.pick([0x9a2a24, 0x3a4a6a, 0x5a4a34]), pants: 0x3a3a44, hat: rng.chance(0.5) ? 0x3a3a3a : null, hair: rng.pick([0x3a2a20, 0x8a6a40, 0x6a6a6a]) }, Math.floor(p.seed)) : null;
  const axe = new PGeo();
  axe.box(-0.02, 0.02, -0.75, 0, -0.02, 0.02, 0x8a6a40, SK.paint);
  axe.box(-0.03, 0.03, -0.8, -0.68, -0.02, 0.13, 0x7a7e84, SK.chrome);
  const axeM = axe.mesh(false)!;
  let chopT = 0;
  let chopped = false;
  let chops = 0;
  let waveT = -1;
  let waveCool = -99;
  let nearT = 0;
  const halves: THREE.Mesh[] = [];
  const cutterW = toW(bx - 0.9, bz);
  if (cutter) {
    cutter.root.position.set(cutterW.x, floor + gy(bx - 0.9, bz), cutterW.z);
    // Facing the block (local +x).
    cutter.root.rotation.y = yaw;
    cutter.handR.add(axeM);
    axeM.rotation.set(0, 0, Math.PI / 2);
    group.add(cutter.root);
    for (let k = 0; k < 8; k++) {
      const hg = new PGeo();
      hg.box(-0.12, 0.12, 0, 0.36, -0.06, 0.06, 0xb08a58, SK.paint);
      const h = hg.mesh(false)!;
      h.visible = false;
      group.add(h);
      halves.push(h);
    }
  }
  const blockTop = (() => {
    const w = toW(bx, bz);
    return new THREE.Vector3(w.x, floor + gy(bx, bz) + 0.5, w.z);
  })();
  const cutterHead = cutter ? new THREE.Vector3(cutterW.x, cutter.root.position.y + 1.6, cutterW.z) : null;
  const sp: [number, number] = [0, 0];
  const windV = new THREE.Vector3();

  const animate = (x: SightCtx) => {
    const dt = x.dt;
    // Snow on the roof.
    snowRoof.visible = env.snowCover > 0.2;
    snowMat.opacity = Math.min(1, (env.snowCover - 0.2) * 2.5);
    // Smoke: a new puff every so often, rising and spreading downwind, fading.
    const w = floraU.uWindDir.value;
    const ws = 0.4 + env.wind * 2.6;
    windV.set(w.x * ws, 0, w.y * ws);
    if (lit && (puffT -= dt) <= 0) {
      puffT = 0.32 + Math.random() * 0.2;
      const pf = puffs[pk++ % PUFFS];
      pf.age = 0;
      pf.life = 5 + Math.random() * 2;
      pf.vx = (Math.random() - 0.5) * 0.2;
      pf.vz = (Math.random() - 0.5) * 0.2;
      pf.vy = 0.7 + Math.random() * 0.3;
      pf.spin = (Math.random() - 0.5) * 0.6;
      pf.curl = 0;
      pf.s.position.copy(smokeAt);
    }
    const night = x.car.night;
    for (const pf of puffs) {
      if (pf.age > pf.life) {
        pf.s.visible = false;
        continue;
      }
      pf.age += dt;
      const a = pf.age / pf.life;
      // The wind takes it more as it rises clear of the roof.
      const k = Math.min(1, pf.age / 1.5);
      // Curling round the fingers: the puff turns in a small eddy.
      if (pf.curl > 0) {
        pf.curl -= dt;
        const c2 = Math.cos(dt * 3), s2 = Math.sin(dt * 3);
        const vx = pf.vx * c2 - pf.vz * s2;
        pf.vz = pf.vx * s2 + pf.vz * c2;
        pf.vx = vx;
        pf.vy += dt * 0.4;
      }
      pf.s.position.x += (pf.vx + windV.x * k) * dt;
      pf.s.position.y += pf.vy * (1 - a * 0.6) * dt;
      pf.s.position.z += (pf.vz + windV.z * k) * dt;
      const size = 0.7 + a * 3.6;
      pf.s.scale.set(size, size, 1);
      pf.s.visible = true;
      const m = pf.s.material as THREE.SpriteMaterial;
      m.opacity = 0.62 * Math.min(1, pf.age * 3) * (1 - a) * (1 - night * 0.6);
      m.rotation += pf.spin * dt;
      // Woodsmoke: a soft blue-grey, darker at night.
      const cl = 0.6 - night * 0.4;
      m.color.setRGB(cl * 0.95, cl * 0.97, cl * 1.05);
    }
    // Splitting wood: the axe up, down onto the round, the halves fly apart and are stacked.
    if (cutter) {
      if (waveT >= 0) {
        waveT += dt;
        const a = Math.min(1, waveT * 4, (2.4 - waveT) * 4);
        cutter.armL.rotation.set(2.5 * a, 0, 0.2 * a);
        cutter.foreL.rotation.set(-Math.sin(waveT * 9) * 0.5 * a, 0, 0);
        cutter.armR.rotation.set(0, 0, 0.3);
        cutter.head.rotation.y = -0.9 * a * (p.d < 0 ? -1 : 1);
        cutter.body.rotation.z = 0;
        if (waveT > 2.4) (waveT = -1), (cutter.head.rotation.y = 0);
      } else {
        // (When the rounds are all split he rests on the axe.)
        if (!chopped) chopT += dt;
        const cyc = 2.2;
        const ph = chopped ? 0.9 : (chopT % cyc) / cyc;
        // Raise slowly over the shoulder, a fast swing down, a moment, lift.
        const up = ph < 0.55 ? ph / 0.55 : ph < 0.65 ? 1 - (ph - 0.55) / 0.1 : 0;
        const e = up * up * (3 - 2 * up);
        cutter.armR.rotation.set(0, 0, 0.9 + e * 2.2);
        cutter.armL.rotation.set(0, 0, 0.9 + e * 2.2);
        cutter.foreR.rotation.set(0, 0, 0.3 + e * 0.6);
        cutter.foreL.rotation.set(0, 0, 0.3 + e * 0.6);
        cutter.body.rotation.z = chopped ? 0 : -0.35 * (1 - e) + 0.1 * e;
        const n = Math.floor(chopT / cyc);
        if (n !== chops) {
          chops = n;
          // Split: the two halves fall either side of the block, and lie there. Four rounds and he's done.
          const k = (n - 1) * 2;
          if (k + 1 < halves.length)
            for (const i of [k, k + 1]) {
              const h = halves[i];
              h.visible = true;
              h.userData.t = 0;
              h.userData.s = i % 2 ? 1 : -1;
              h.userData.o = Math.floor(i / 2) * 0.22;
            }
          else chopped = true;
        }
        for (const h of halves) {
          if (!h.visible) continue;
          const tt = (h.userData.t = (h.userData.t ?? 0) + dt);
          const s = h.userData.s as number;
          if (tt > 0.4) continue;
          const o = Math.min(1, tt * 3);
          h.position.copy(blockTop);
          h.position.y += Math.sin(o * Math.PI) * 0.3 - o * 0.45;
          const side = toW((h.userData.o as number) - 0.3, (0.6 + (h.userData.o as number)) * o * s);
          h.position.x += side.x - p.x;
          h.position.z += side.z - p.z;
          h.rotation.set(0, yaw, o * 1.4 * s);
        }
      }
    }
  };

  return {
    kind: 'cabin',
    from: p.s - 250,
    to: p.s + 150,
    update(x) {
      if (Math.hypot(p.x - x.car.x, p.z - x.car.z) > 420) return;
      animate(x);
      mail?.update(x);
      if (!x.tip) return;
      // Fingers in the smoke: it curls round them.
      if (x.t - curled > 0.5) {
        for (const pf of puffs) {
          if (!pf.s.visible || pf.age < 0.3) continue;
          const s = x.screen(pf.s.position.x, pf.s.position.y, pf.s.position.z, sp);
          if (!s || Math.abs(s[0] - x.tip[0]) > 60 || Math.abs(s[1] - x.tip[1]) > 60) continue;
          if (!x.see(pf.s.position.x, pf.s.position.y, pf.s.position.z)) continue;
          for (const q of puffs) if (q.s.position.distanceTo(pf.s.position) < 4) q.curl = 2.2;
          if (x.t - curled > 12) moment({ label: 'chimney smoke', pts: 3, x: pf.s.position.x, y: pf.s.position.y, z: pf.s.position.z, fx: 'smoke' });
          curled = x.t;
          break;
        }
      }
      // The woodcutter looks up and waves back.
      if (cutterHead) {
        const s = x.screen(cutterHead.x, cutterHead.y, cutterHead.z, sp);
        if (s) {
          const dx = Math.abs(s[0] - x.tip[0]);
          const dy = Math.abs(s[1] - x.tip[1]);
          nearT = dx < 130 && dy < 140 ? nearT + x.dt : 0;
          if (((x.pose === 'wave' && dx < 300 && dy < 260) || nearT > 0.4) && x.t - waveCool > 25 && x.see(cutterHead.x, cutterHead.y, cutterHead.z)) {
            waveCool = x.t;
            waveT = 0;
            x.wave();
            moment({ label: 'woodcutter waves', pts: 4, x: cutterHead.x, y: cutterHead.y + 0.2, z: cutterHead.z, ease: 3 });
          }
        }
      }
    },
    touchables(x, out) {
      mail?.touchables(x, out);
      // The smoke a couple of metres over the chimney, and the woodcutter.
      if (lit) {
        const s = x.screen(smokeAt.x + windV.x, smokeAt.y + 1.5, smokeAt.z + windV.z);
        if (s && x.see(smokeAt.x, smokeAt.y + 1.5, smokeAt.z)) out.push(s);
      }
      if (cutterHead) {
        const s = x.screen(cutterHead.x, cutterHead.y, cutterHead.z);
        if (s && x.see(cutterHead.x, cutterHead.y, cutterHead.z)) out.push(s);
      }
    },
    dispose() {
      group.removeFromParent();
      house.geometry.dispose();
      snowRoof.geometry.dispose();
      snowMat.dispose();
      for (const pf of puffs) (pf.s.material as THREE.Material).dispose();
      mat.dispose();
      cutter?.dispose();
      axeM.geometry.dispose();
      for (const h of halves) h.geometry.dispose();
      mail?.dispose();
    },
  };
}
