// Snow stakes along a mountain road: thin poles banded orange and black at the
// edge on the valley side, every thirty metres or so, so the snowplough can find
// the road in winter. Fingers trailing out of the window flick each one as it
// goes by: it whips back and forth and settles, and in winter shakes the snow
// off its top.
import * as THREE from 'three';
import { RNG } from '../../engine/rng';
import type { DecorCtx } from './decor';
import type { StakesPlan } from './sights-plan';
import type { Sight } from './sights';
import { moment } from './moments';
import { env } from './env';

const H = 1.9;
const D = 5.3;

let mat: THREE.MeshLambertMaterial | null = null;
function stakeMaterial(): THREE.MeshLambertMaterial {
  if (mat) return mat;
  const cv = document.createElement('canvas');
  cv.width = 4;
  cv.height = 64;
  const g = cv.getContext('2d')!;
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i % 2 ? '#1c1a18' : '#e8641c';
    g.fillRect(0, i * 8, 4, 8);
  }
  // The top band white with snow paint, the foot dark where it's in the ground.
  g.fillStyle = '#f2f0ea';
  g.fillRect(0, 0, 4, 5);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  mat = new THREE.MeshLambertMaterial({ map: tex });
  return mat;
}
const geo = new THREE.CylinderGeometry(0.05, 0.06, H, 6).translate(0, H / 2, 0);

export function buildStakes(c: DecorCtx, p: StakesPlan): Sight {
  const R = c.route;
  const rng = new RNG(p.seed);
  const list: { s: number; x: number; y: number; z: number; t: number; fx: number; fz: number; dx: number }[] = [];
  for (let s = p.s + rng.range(5, 25); s < p.s1; s += rng.range(26, 34)) {
    if (!p.ok(s)) continue;
    const w = R.worldOf(s, D);
    const y = Math.max(R.ground(w.x, w.z), R.roadY(s) - 0.5) - 0.05;
    const h = R.at(s).h;
    list.push({ s, x: w.x, y, z: w.z, t: -1, fx: Math.cos(h), fz: Math.sin(h), dx: NaN });
  }
  const im = new THREE.InstancedMesh(geo, stakeMaterial(), Math.max(1, list.length));
  im.count = list.length;
  im.castShadow = true;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const ax = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const pos = new THREE.Vector3();
  const set = (i: number, a: number) => {
    const st = list[i];
    // Whipping toward and away from the road: about the road's own direction.
    q.setFromAxisAngle(ax.set(st.fx, 0, st.fz), a);
    m4.compose(pos.set(st.x, st.y, st.z), q, one);
    im.setMatrixAt(i, m4);
  };
  list.forEach((_, i) => set(i, 0));
  im.instanceMatrix.needsUpdate = true;
  im.computeBoundingSphere();
  c.world.add(im);
  const sp: [number, number] = [0, 0];
  let last = -9;

  return {
    kind: 'stakes',
    from: p.s,
    to: p.s1,
    update(x) {
      let moved = false;
      for (let i = 0; i < list.length; i++) {
        const st = list[i];
        if (st.t >= 0) {
          st.t += x.dt;
          const a = 0.32 * Math.exp(-st.t * 2.6) * Math.sin(st.t * 17);
          set(i, a);
          moved = true;
          if (st.t > 3) (st.t = -1), set(i, 0);
          continue;
        }
        if (!x.tip || st.s < x.car.s - 5 || st.s > x.car.s + 40) continue;
        const s = x.screen(st.x, st.y + H - 0.1, st.z, sp);
        if (!s) continue;
        // Close by they sweep across the picture fast: touched if it passed the fingers' column since last frame.
        const dx = s[0] - x.tip[0];
        const crossed = st.dx < 0 && dx >= 0 && dx - st.dx < 260;
        st.dx = dx;
        if ((!crossed && Math.abs(dx) > 42) || Math.abs(s[1] - x.tip[1]) > 75) continue;
        if (!x.see(st.x, st.y + H - 0.1, st.z)) continue;
        st.t = 0;
        // (One word for a run of them: the points gather if they come thick and fast.)
        const snowy = env.snowCover > 0.3;
        moment({ label: snowy ? 'snowy stake' : 'snow stake', pts: x.t - last < 4 ? 1 : 2, x: st.x, y: st.y + H, z: st.z, fx: snowy ? 'snow' : undefined });
        last = x.t;
      }
      if (moved) im.instanceMatrix.needsUpdate = true;
    },
    touchables(x, out) {
      for (const st of list) {
        if (st.s < x.car.s - 5 || st.s > x.car.s + 40 || st.t >= 0) continue;
        const s = x.screen(st.x, st.y + H - 0.1, st.z);
        if (s) out.push(s);
      }
    },
    dispose() {
      im.removeFromParent();
      im.dispose();
    },
  };
}
