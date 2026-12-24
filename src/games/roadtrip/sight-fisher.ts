// A fly fisherman: on the river bank by a bridge, or wading in up to his knees,
// or on a lake shore. He came in the pickup parked on the shoulder. He casts:
// lifts the line off the water, a fast back cast (the line flies out behind),
// a pause while it straightens, the forward cast, and the loop rolls out over
// the water until the fly lands; then it drifts down with the current and he
// does it again. Now and then a fish takes the fly: the rod bends hard, he
// leans back and reels it in, lifts it out, looks at it, and lets it go back
// into the water with a splash. If the child waves (V, or the hand held out
// toward him riding along), he waves back.
//
// The line is a rope of points (verlet), driven from the rod tip, with a little
// help along the line as it unrolls so the loop carries out the way a real
// cast does.
import * as THREE from 'three';
import { RNG } from '../../engine/rng';
import type { DecorCtx } from './decor';
import type { FisherPlan } from './sights-plan';
import type { Sight, SightCtx } from './sights';
import { WATER } from './route';
import { drawnGround, NEAR_R } from './land';
import { moment } from './moments';
import { limitSpeed } from './drive';
import { lane } from './lane';
import { Figure, parkedCar } from './sight-people';
import { PGeo, SK } from './traffic-geo';
import { zoneOf } from './traffic-veh';

const N = 26;
const SEG = 0.48;
const ROD = 2.7;
const ROD_PTS = 8;

type Phase = 'drift' | 'lift' | 'back' | 'pauseB' | 'fwd' | 'shoot' | 'fight' | 'land' | 'show' | 'release';

const lineMat = new THREE.MeshBasicMaterial({ color: 0xf2dc84, side: THREE.DoubleSide });
const rodMat = new THREE.MeshBasicMaterial({ color: 0x2c241c, side: THREE.DoubleSide });

const RV = new THREE.Vector3();
const RT = new THREE.Vector3();
const RS = new THREE.Vector3();
const RE = new THREE.Vector3();
/**
 * A line drawn as a thin ribbon turned to the eye, at least `px` screen pixels wide (GL lines are
 * one pixel, and a rod and fly line at 20 m vanish): smoothed by the world's multisampling.
 */
class Ribbon {
  readonly mesh: THREE.Mesh;
  private pos: Float32Array;
  constructor(private n: number, mat: THREE.Material, private half: (f: number) => number, private px = 1.2) {
    this.pos = new Float32Array(n * 2 * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    const idx: number[] = [];
    for (let i = 0; i + 1 < n; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
  }
  /** From points `src` (world-group coordinates), seen by `cam`; `shift` is the world group's position. */
  set(src: Float32Array, cam: THREE.PerspectiveCamera, shift: THREE.Vector3): void {
    cam.getWorldPosition(RE).sub(shift);
    const focal = innerHeight / 2 / Math.tan(((cam.fov ?? 50) * Math.PI) / 360);
    const n = this.n;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      RT.set(src[b * 3] - src[a * 3], src[b * 3 + 1] - src[a * 3 + 1], src[b * 3 + 2] - src[a * 3 + 2]);
      RV.set(src[i * 3], src[i * 3 + 1], src[i * 3 + 2]).sub(RE);
      const dist = RV.length();
      RS.crossVectors(RT, RV).normalize();
      const h = Math.max(this.half(i / (n - 1)), (this.px * 0.5 * dist) / focal);
      for (const [k, sg] of [[0, -1], [1, 1]] as const) {
        const o = (i * 2 + k) * 3;
        this.pos[o] = src[i * 3] + RS.x * h * sg;
        this.pos[o + 1] = src[i * 3 + 1] + RS.y * h * sg;
        this.pos[o + 2] = src[i * 3 + 2] + RS.z * h * sg;
      }
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
  }
  dispose(): void {
    this.mesh.geometry.dispose();
  }
}
const ringGeo = new THREE.RingGeometry(0.75, 1, 24).rotateX(-Math.PI / 2);

export function buildFisher(c: DecorCtx, p: FisherPlan): Sight {
  const R = c.route;
  const rng = new RNG(p.seed);
  const group = new THREE.Group();
  c.world.add(group);
  const fig = new Figure({ shirt: rng.pick([0x8a3a30, 0x3a5a7a, 0x6a6a4a, 0xa8784a]), pants: 0x4a4a40, waders: p.wading || rng.chance(0.6) ? rng.pick([0x5a6248, 0x4a5440, 0x5c5a4c]) : undefined, hat: rng.pick([0xb8a878, 0x6a7058, 0x8a6a48]), hair: 0x5a4a3a, k: 1.22 }, Math.floor(p.seed));
  fig.root.position.set(p.x, p.y, p.z);
  fig.root.rotation.y = -p.face;
  group.add(fig.root);
  // Facing and up, world.
  const F = new THREE.Vector3(Math.cos(p.face), 0, Math.sin(p.face));
  const UP = new THREE.Vector3(0, 1, 0);
  const flow = new THREE.Vector3(Math.cos(p.flow), 0, Math.sin(p.flow)).multiplyScalar(p.wading || R.crossingAt(p.s, 100) ? 0.55 : 0.08);

  // The rod and the line, world coordinates (in the world group).
  const rodPos = new Float32Array(ROD_PTS * 3);
  const rodGeo = new THREE.BufferGeometry();
  rodGeo.setAttribute('position', new THREE.BufferAttribute(rodPos, 3));
  // (Drawn as ribbons at least two pixels wide: see Ribbon.)
  const rod = new Ribbon(ROD_PTS, rodMat, (f) => 0.016 * (1 - f) + 0.004, 2.2);
  group.add(rod.mesh);
  const linePos = new Float32Array(N * 3);
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
  const line = new Ribbon(N, lineMat, () => 0.004, 2);
  group.add(line.mesh);
  const P = Array.from({ length: N }, () => new THREE.Vector3());
  const Q = Array.from({ length: N }, () => new THREE.Vector3());

  // A trout, for when one is landed (held in the left hand).
  const fishG = new PGeo();
  fishG.box(-0.02, 0.02, -0.17, 0.17, -0.035, 0.035, 0x8a9a78, SK.paint);
  fishG.box(-0.021, 0.021, -0.1, 0.12, -0.036, -0.01, 0xd8d0c0, SK.paint);
  fishG.box(-0.015, 0.015, -0.24, -0.16, -0.05, 0.05, 0x7a8a68, SK.paint);
  const fish = fishG.mesh(false)!;
  fish.visible = false;
  fig.handL.add(fish);

  // Splash rings on the water.
  const rings = Array.from({ length: 3 }, () => {
    const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xe8f0f0, transparent: true, opacity: 0, depthWrite: false }));
    m.visible = false;
    group.add(m);
    return { m, age: 9 };
  });
  const splash = (x: number, z: number) => {
    const r = rings.reduce((a, b) => (b.age > a.age ? b : a));
    r.age = 0;
    r.m.position.set(x, WATER + 0.03, z);
    r.m.visible = true;
  };

  // The pickup he came in, on the shoulder.
  let car: ReturnType<typeof parkedCar> | null = null;
  if (p.parkS !== null) {
    const zone = zoneOf(R.stretchAt(p.parkS).region);
    car = parkedCar(zone === 'us' ? rng.pick(['pickup', 'pickup', 'suv'] as const) : zone === 'eu' ? rng.pick(['estate', 'van', 'hatch'] as const) : rng.pick(['microvan', 'sedan'] as const), rng, zone);
    const w = R.worldOf(p.parkS, 5.6);
    car.obj.position.set(w.x, Math.max(R.roadY(p.parkS), R.ground(w.x, w.z)) + 0.02, w.z);
    car.obj.rotation.y = -R.at(p.parkS).h + lane.verge;
    group.add(car.obj);
  }

  let phase: Phase = 'drift';
  let pt = 0;
  let dur = rng.range(2, 6);
  /** Rod angle above the horizontal toward the water (radians), and how bent it is. */
  let theta = 0.3;
  let load = 0;
  let seg = SEG;
  let falseCasts = 0;
  const fishP = new THREE.Vector3();
  const fishV = new THREE.Vector3();
  let fishT = 0;
  let splashT = 0;
  let waveT = -1;
  let waveCool = -99;
  let nearT = 0;
  let shownFish = false;
  let eased = 0;
  const tip = new THREE.Vector3();
  const hand = new THREE.Vector3();
  const D = new THREE.Vector3();
  const bend = new THREE.Vector3();
  const tgt = new THREE.Vector3();
  const sp: [number, number] = [0, 0];

  // Lay the line out on the water in front to start.
  const head = new THREE.Vector3(p.x, p.y + 1.25, p.z);
  for (let i = 0; i < N; i++) {
    P[i].copy(head).addScaledVector(F, 1 + i * SEG * 0.95);
    P[i].y = Math.max(WATER + 0.02, head.y - i * 0.3);
    Q[i].copy(P[i]);
  }

  const go = (ph: Phase, d: number) => {
    phase = ph;
    pt = 0;
    dur = d;
  };

  const step = (x: SightCtx) => {
    const dt = Math.min(x.dt, 1 / 30);
    pt += dt;
    const u = Math.min(1, pt / dur);
    const ease = u * u * (3 - 2 * u);
    let lean = 0;
    let assist = 0;
    let back = false;
    // ---- The cast, phase by phase ----
    switch (phase) {
      case 'drift':
        theta += (0.28 - theta) * dt * 2;
        load += (0 - load) * dt * 4;
        if (pt > dur) {
          // A take now and then; otherwise lift and cast again.
          if (rng.chance(0.22)) {
            go('fight', rng.range(6, 9));
            fishP.copy(P[N - 1]);
            fishP.y = WATER - 0.1;
            fishT = 0;
            splash(fishP.x, fishP.z);
          } else go('lift', 0.7);
        }
        break;
      case 'lift':
        theta = 0.28 + (0.95 - 0.28) * ease;
        if (pt > dur) go('back', 0.32);
        break;
      case 'back':
        theta = 0.95 + (1.95 - 0.95) * ease;
        assist = u;
        back = true;
        load = 0.35 * Math.sin(u * Math.PI);
        if (pt > dur) go('pauseB', 0.38);
        break;
      case 'pauseB':
        assist = 1;
        back = true;
        if (pt > dur) go('fwd', 0.28);
        break;
      case 'fwd':
        theta = 1.95 + (0.5 - 1.95) * ease;
        load = 0.4 * Math.sin(u * Math.PI);
        assist = u * 0.4;
        if (pt > dur) {
          if (falseCasts < 1 && rng.chance(0.35)) {
            falseCasts++;
            go('back', 0.32);
          } else go('shoot', 1.0);
        }
        break;
      case 'shoot':
        theta = 0.5 + (0.25 - 0.5) * ease;
        assist = 0.4 + u * 0.6;
        if (pt > dur) {
          falseCasts = 0;
          go('drift', rng.range(4, 9));
        }
        break;
      case 'fight': {
        // The fish runs about out in front; he leans back, rod high, and reels in.
        theta += (1.25 - theta) * dt * 3;
        load += (0.95 + Math.sin(pt * 7) * 0.08 - load) * dt * 5;
        lean = 0.16;
        if ((fishT -= dt) <= 0) {
          fishT = rng.range(0.4, 0.9);
          const a = p.face + rng.range(-1.2, 1.2);
          fishV.set(Math.cos(a), 0, Math.sin(a)).multiplyScalar(rng.range(1, 3));
        }
        // Reeling: the line shortens, the fish comes in.
        seg = SEG * (1 - 0.7 * u);
        fishP.addScaledVector(fishV, dt);
        const out = fishP.clone().sub(fig.root.position).setY(0);
        const maxR = seg * (N - 1) * 0.9;
        if (out.length() > maxR) fishP.copy(fig.root.position).add(out.setLength(maxR)).setY(WATER - 0.1);
        if (out.dot(F) < 1.5) fishP.addScaledVector(F, (1.5 - out.dot(F)) * dt * 3);
        if ((splashT -= dt) <= 0) {
          splashT = rng.range(0.7, 1.6);
          splash(fishP.x, fishP.z);
        }
        if (pt > dur) go('land', 2.2);
        break;
      }
      case 'land':
        // Bending to lift it out.
        theta += (0.9 - theta) * dt * 3;
        load += (0.3 - load) * dt * 3;
        lean = -0.5 * Math.sin(u * Math.PI);
        seg = SEG * 0.3 * (1 - u) + 0.04 * u;
        fishP.lerp(fig.root.position.clone().addScaledVector(F, 0.8).setY(WATER - 0.05), dt * 2);
        if (pt > dur * 0.5 && !fish.visible) {
          fish.visible = true;
          splash(fishP.x, fishP.z);
        }
        if (pt > dur) go('show', 2.6);
        break;
      case 'show':
        theta += (0.6 - theta) * dt * 3;
        load += (0 - load) * dt * 3;
        if (pt > dur) go('release', 1.4);
        break;
      case 'release':
        // Down to the water, and it's gone with a flick of the tail.
        lean = -0.55 * Math.sin(u * Math.PI);
        if (pt > dur * 0.55 && fish.visible) {
          fish.visible = false;
          const w = fig.root.position.clone().addScaledVector(F, 0.9);
          splash(w.x, w.z);
        }
        if (pt > dur) {
          seg = SEG;
          shownFish = false;
          go('lift', 0.7);
        }
        break;
    }
    // ---- The figure: the rod arm follows the rod; the other arm holds the line or the fish ----
    const holding = phase === 'show' || phase === 'land';
    fig.body.rotation.z += (lean - fig.body.rotation.z) * Math.min(1, dt * 6);
    fig.armR.rotation.set(0, 0, 0.55 + theta * 0.75);
    fig.foreR.rotation.set(0, 0, 0.35 + theta * 0.2);
    if (waveT >= 0) {
      waveT += dt;
      const a = Math.min(1, waveT * 4, (2.4 - waveT) * 4);
      fig.armL.rotation.set(2.5 * a, 0, 0.2 * a);
      fig.foreL.rotation.set(-Math.sin(waveT * 9) * 0.5 * a, 0, 0);
      fig.head.rotation.y = 0.9 * a;
      if (waveT > 2.4) (waveT = -1), (fig.head.rotation.y = 0);
    } else if (holding) {
      // Holding the trout up to look at it.
      const a = phase === 'show' ? 1 : Math.min(1, pt);
      fig.armL.rotation.set(0.3 * a, 0, 1.6 * a);
      fig.foreL.rotation.set(0, 0, 0.6 * a);
      fish.rotation.set(0, 0, Math.PI / 2 + Math.sin(x.t * 14) * 0.15);
    } else {
      fig.armL.rotation.set(0.1, 0, 0.5);
      fig.foreL.rotation.set(0, 0, 0.9);
    }
    fig.root.updateMatrixWorld(true);
    // The rod from the right hand (world, in the world group's frame).
    fig.handR.getWorldPosition(hand).sub(c.world.position);
    D.copy(F).multiplyScalar(Math.cos(theta)).addScaledVector(UP, Math.sin(theta));
    // Bent toward where the line pulls.
    bend.copy(P[Math.min(N - 1, 3)]).sub(hand).normalize().sub(D.clone().multiplyScalar(D.dot(bend))).normalize();
    for (let i = 0; i < ROD_PTS; i++) {
      const f = i / (ROD_PTS - 1);
      tgt.copy(hand).addScaledVector(D, ROD * f).addScaledVector(bend, load * 1.0 * f * f);
      rodPos[i * 3] = tgt.x;
      rodPos[i * 3 + 1] = tgt.y;
      rodPos[i * 3 + 2] = tgt.z;
    }
    tip.copy(tgt);
    rodGeo.attributes.position.needsUpdate = true;
    // ---- The line ----
    const g = 3.2;
    const damp = Math.exp(-0.6 * dt);
    for (let i = 1; i < N; i++) {
      const a = P[i];
      const b = Q[i];
      const vx = (a.x - b.x) * damp;
      const vy = (a.y - b.y) * damp;
      const vz = (a.z - b.z) * damp;
      b.copy(a);
      a.x += vx;
      a.y += vy - g * dt * dt;
      a.z += vz;
      // Lying on the water: held there, carried by the current.
      if (a.y <= WATER + 0.02) {
        a.y = WATER + 0.02;
        a.x = b.x + vx * 0.15 + flow.x * dt;
        a.z = b.z + vz * 0.15 + flow.z * dt;
      }
      // Helped along as it unrolls: the part nearest the rod first, the fly last.
      if (assist > 0 && i / (N - 1) < assist + 0.05) {
        const f = i * seg;
        if (back) tgt.copy(tip).addScaledVector(F, -f * 0.97).addScaledVector(UP, f * 0.1);
        else {
          const drop = Math.min(0.95, (tip.y - WATER) / (seg * (N - 1)));
          tgt.copy(tip).addScaledVector(F, f * Math.sqrt(1 - drop * drop)).addScaledVector(UP, -f * drop);
        }
        a.lerp(tgt, Math.min(1, dt * 9));
      }
    }
    P[0].copy(tip);
    if (phase === 'fight' || phase === 'land') P[N - 1].copy(fishP);
    for (let it = 0; it < 8; it++) {
      for (let i = 0; i < N - 1; i++) {
        const a = P[i];
        const b = P[i + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const L = Math.hypot(dx, dy, dz) || 1e-6;
        const k = (L - seg) / L;
        const pinA = i === 0;
        const pinB = i + 1 === N - 1 && (phase === 'fight' || phase === 'land');
        const wa = pinA ? 0 : pinB ? 1 : 0.5;
        const wb = pinB ? 0 : pinA ? 1 : 0.5;
        a.x += dx * k * wa;
        a.y += dy * k * wa;
        a.z += dz * k * wa;
        b.x -= dx * k * wb;
        b.y -= dy * k * wb;
        b.z -= dz * k * wb;
      }
    }
    for (let i = 0; i < N; i++) {
      linePos[i * 3] = P[i].x;
      linePos[i * 3 + 1] = P[i].y;
      linePos[i * 3 + 2] = P[i].z;
    }
    lineGeo.attributes.position.needsUpdate = true;
    rod.set(rodPos, c.car.camera, c.world.position);
    line.set(linePos, c.car.camera, c.world.position);
    for (const r of rings) {
      if (r.age > 2) {
        r.m.visible = false;
        continue;
      }
      r.age += dt;
      const s = 0.2 + r.age * 0.9;
      r.m.scale.set(s, 1, s);
      (r.m.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - r.age / 2);
    }
  };

  /** Which tiles his feet were last put on (null: not yet). */
  let onFar: boolean | null = null;
  // Where he is for the hand: his head and shoulders.
  const top = new THREE.Vector3(p.x, p.y + 1.5, p.z);

  return {
    kind: 'fisher',
    from: p.s - 200,
    to: p.s + 160,
    update(x) {
      // Only animated while near enough to see.
      const dist = Math.hypot(p.x - x.car.x, p.z - x.car.z);
      // Feet on the ground as it is drawn: the near tiles' fine mesh, or the coarse far one out past them.
      const far = dist > NEAR_R - 20;
      if (far !== onFar && !p.wading) {
        onFar = far;
        const y = drawnGround(R, p.x, p.z, far);
        fig.root.position.y = y;
        top.y = y + 1.5;
      }
      if (dist > 260) return;
      step(x);
      // In view ahead: the car eases off a little so there's time to watch a cast (a few seconds at most).
      const s = x.screen(top.x, top.y, top.z, sp);
      if (s && eased < 6 && s[0] > 300 && s[0] < 1250 && x.see(top.x, top.y, top.z)) {
        eased += x.dt;
        limitSpeed('moment', 10, 0.8);
      }
      // The child waving, or holding a hand out toward him: he waves back.
      if (!s || !x.tip) return;
      const dx = Math.abs(s[0] - x.tip[0]);
      const dy = Math.abs(s[1] - x.tip[1]);
      const close = dx < 120 && dy < 130;
      nearT = close ? nearT + x.dt : 0;
      const wants = (x.pose === 'wave' && dx < 280 && dy < 240) || nearT > 0.45;
      if (wants && x.t - waveCool > 25 && x.see(top.x, top.y, top.z)) {
        waveCool = x.t;
        x.wave();
        if (phase !== 'fight' && phase !== 'land' && phase !== 'show') waveT = 0;
        moment({ label: 'fisherman waves', pts: 4, x: top.x, y: top.y + 0.2, z: top.z, ease: 4 });
      }
      // A fish on: seen while it's fought, landed or held up (at driving speed the moment of holding
      // it up is gone in a blink), with the hand anywhere toward him; the car eases to watch.
      const landing = phase === 'fight' || phase === 'land' || phase === 'show';
      if (landing && !shownFish && dx < 420 && dy < 300 && x.see(top.x, top.y, top.z)) {
        shownFish = true;
        moment({ label: 'a trout!', pts: 6, x: top.x, y: top.y, z: top.z, fx: 'splash', ease: 4 });
      }
    },
    touchables(x, out) {
      const s = x.screen(top.x, top.y, top.z);
      if (s && x.see(top.x, top.y, top.z)) out.push(s);
    },
    dispose() {
      group.removeFromParent();
      fig.dispose();
      car?.dispose();
      rodGeo.dispose();
      lineGeo.dispose();
      rod.dispose();
      line.dispose();
      fish.geometry.dispose();
      for (const r of rings) (r.m.material as THREE.Material).dispose();
    },
  };
}
