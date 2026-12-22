// Moving a 3D animal (beast-geo.ts) the way an animal moves, every frame:
//
// - it faces where it's going and turns smoothly (stepping round as it turns);
// - its feet step: a gait (walk, trot, gallop, bound, hop) from its speed, the stride
//   measured in metres so a planted hoof stays put on the ground while the body passes over
//   it (no sliding), the swinging foot lifted and folded back;
// - it stands on the slope: the body pitched with the ground (not all the way: legs stay
//   upright), each foot reaching down or up to the ground under it (two-bone IK);
// - its head: grazing (the muzzle to the grass), up and looking (the neck and head turned to
//   whatever it watches: the car), ears flicking, pricked or laid back; the tail swishing,
//   or a deer's white flag up as it runs;
// - lying down (legs folded under) and getting up again, asleep with the head low.
//
// A Beast holds one animal's pose state; the caller sets where it is and what it is doing,
// and beast-mesh.ts calls `solve` to write its bone matrices.
import * as THREE from 'three';
import { BeastSpec, Rest, restOf, HIPS, CHEST, NECK, HEAD, EAR_L, EAR_R, TAIL1, TAIL2, LEG } from './beast-geo';

const TAU = Math.PI * 2;
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const wrapA = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const smoothT = (x: number) => x * x * (3 - 2 * x);

/** A gait: the phase of each foot (fore left, fore right, hind left, hind right), duty, lift, suspension, rocking. */
interface Gait {
  off: [number, number, number, number];
  duty: number;
  /** Foot lift as a fraction of the leg's length. */
  lift: number;
  /** Fold of the swinging foot (x the leg's own fold). */
  fold: number;
  /** Body rise in the moments of suspension (fraction of the leg length), body pitch rocking (radians), spine flex. */
  sus: number;
  rock: number;
  flex: number;
  /** Vertical bob of a walk (metres per metre of leg). */
  bob: number;
}
const GAITS: Record<'walk' | 'trot' | 'gallop' | 'bound' | 'hop', Gait> = {
  walk: { off: [0.25, 0.75, 0.0, 0.5], duty: 0.64, lift: 0.1, fold: 0.85, sus: 0, rock: 0.015, flex: 0, bob: 0.025 },
  trot: { off: [0.0, 0.5, 0.5, 0.0], duty: 0.46, lift: 0.14, fold: 1.0, sus: 0.03, rock: 0.02, flex: 0, bob: 0.03 },
  gallop: { off: [0.58, 0.48, 0.12, 0.0], duty: 0.36, lift: 0.17, fold: 1.15, sus: 0.06, rock: 0.09, flex: 0.06, bob: 0 },
  bound: { off: [0.52, 0.56, 0.0, 0.04], duty: 0.3, lift: 0.2, fold: 1.25, sus: 0.22, rock: 0.2, flex: 0.12, bob: 0 },
  hop: { off: [0.42, 0.46, 0.0, 0.0], duty: 0.42, lift: 0.25, fold: 1.0, sus: 0.45, rock: 0.25, flex: 0.18, bob: 0 },
};
type GaitName = keyof typeof GAITS;

/** The child's eye (world; the animal modules set it each frame): far animals are posed less often. */
export const beastEye = new THREE.Vector3(1e9, 0, 0);
let frameNo = 0;
/** A new frame (for the far animals' turns). */
export function beastFrame(): void {
  frameNo++;
}
/** How often an animal this far from the eye is moved and posed: every frame near, every 2nd past 40 m, every 4th past 100 m. */
export function beastEvery(x: number, z: number): number {
  const d2 = (x - beastEye.x) ** 2 + (z - beastEye.z) ** 2;
  return d2 > 100 * 100 ? 4 : d2 > 40 * 40 ? 2 : 1;
}
/** The current frame's number. */
export const beastFrameNo = () => frameNo;

/** World-space ground height (for the slope under the animal). */
export type Ground = (x: number, z: number) => number;

const rests = new Map<BeastSpec, Rest>();
const restFor = (sp: BeastSpec) => {
  let r = rests.get(sp);
  if (!r) rests.set(sp, (r = restOf(sp)));
  return r;
};

// Scratch.
const M = Array.from({ length: 20 }, () => new THREE.Matrix4());
const Rt = Array.from({ length: 20 }, () => new THREE.Matrix4());
const tmp = new THREE.Matrix4();
const tmp2 = new THREE.Matrix4();
const v = new THREE.Vector3();
const w = new THREE.Vector3();

/** One animal's pose. */
export class Beast {
  readonly rest: Rest;
  /** Where it is (world; y is the ground under it) and where it's heading (world radians: moving along (cos h, sin h)). */
  x = 0;
  y = 0;
  z = 0;
  heading = 0;
  scale = 1;
  // ---- What it's doing (the caller sets these) ----
  /** 1 to graze (muzzle down), 0 head up. */
  graze = 0;
  /** 1 lying down. */
  lie = 0;
  /** 1 asleep (head low, still). */
  sleep = 0;
  /** Something to look at (world), or null. */
  look: THREE.Vector3 | null = null;
  /** 1 alert (ears pricked, head high), -1 ears laid back (fleeing). */
  alert = 0;
  /** A deer's white flag (0..1). */
  flag = 0;
  /** 1 swishing its tail at flies. */
  swish = 0;
  /** Sitting up on the hind legs (a rabbit, a marmot), 0..1. */
  sit = 0;
  /** After `solve`: how far the tail is above the ground at its lowest (metres at scale 1; testing). */
  tailClear = 0;
  // ---- Its own state ----
  /** Its last pose (beast-mesh.ts), the frame it was posed, and its turn among the far ones. */
  cache: Float32Array | null = null;
  posed = -1;
  readonly lod = Math.floor(Math.random() * 4);
  yaw = NaN;
  private px = NaN;
  private pz = NaN;
  private cyc = 0;
  private move = 0;
  /** Speed (m/s), smoothed. */
  speed = 0;
  private gait: GaitName = 'walk';
  private sm = { graze: 0, lie: 0, sleep: 0, alert: 0, flag: 0, look: 0, yawN: 0, pitchN: 0, sit: 0 };
  private lookYaw = 0;
  private lookPitch = 0;
  private gt = 0;
  /** Ground slope under it: rise per metre forward and to the right, and the ground's height at its middle. */
  slopeX = 0;
  slopeZ = 0;
  private t: number;
  private earT = [0, 0];
  /** Not yet updated: its states start where they're set (a cow found lying is lying). */
  private fresh = true;
  private held = 0;
  private earK = [0, 0];
  readonly seed: number;

  constructor(readonly sp: BeastSpec, seed = Math.random()) {
    this.rest = restFor(sp);
    this.seed = seed;
    this.t = seed * 100;
  }

  /** Put it somewhere (a jump: no stride from the last place). */
  place(x: number, y: number, z: number, heading: number): void {
    this.x = this.px = x;
    this.y = y;
    this.z = this.pz = z;
    this.heading = this.yaw = heading;
  }

  /**
   * Advance: dt seconds since the last call. Position and heading must be set first.
   * `ground` (world) is asked now and then for the slope (every `every` seconds).
   */
  update(dt: number, ground: Ground | null, every = 0.2): void {
    if (!(dt > 0)) dt = 0;
    // Far off, moved in turns (the time saved up meanwhile).
    this.held += dt;
    const n = beastEvery(this.x, this.z);
    if (n > 1 && !this.fresh && (frameNo + this.lod) % n !== 0) return;
    dt = Math.min(this.held, 0.15);
    this.held = 0;
    this.t += dt;
    if (Number.isNaN(this.px)) this.place(this.x, this.y, this.z, this.heading);
    if (Number.isNaN(this.yaw)) this.yaw = this.heading;
    const sp = this.sp;
    let d = Math.hypot(this.x - this.px, this.z - this.pz);
    if (d > 3) d = 0; // (A jump.)
    this.px = this.x;
    this.pz = this.z;
    const vNow = dt > 0 ? d / dt : 0;
    this.speed += (vNow - this.speed) * Math.min(1, dt * 6);
    // Turning: quick when running, slower standing; the feet step round as it turns.
    const dy = wrapA(this.heading - this.yaw);
    const rate = (2.2 + clamp(this.speed, 0, 8) * 0.9) * dt;
    const turn = clamp(dy, -rate, rate);
    this.yaw = wrapA(this.yaw + turn);
    // Which gait (with a little slack at the edges).
    const [g1, g2] = sp.gaits;
    const v0 = this.speed;
    let g: GaitName = sp.run === 'hop' ? 'hop' : v0 < g1 ? 'walk' : v0 < g2 ? 'trot' : sp.run;
    if (this.gait !== g && Math.abs(v0 - (g === 'walk' || this.gait === 'walk' ? g1 : g2)) < 0.25 && this.gait !== 'hop') g = this.gait;
    this.gait = g;
    const stride = (g === 'walk' || g === 'hop' ? sp.stride[0] : g === 'trot' ? sp.stride[1] : sp.stride[2]) * (g === 'hop' ? 0.7 + clamp(v0 / 6, 0, 1) * 1.4 : 1) * this.scale;
    const legLen = sp.fore.len[0] + sp.fore.len[1] + sp.fore.len[2];
    const turnStep = Math.abs(turn) * legLen * 0.9 * this.scale;
    this.cyc += (d + turnStep) / stride;
    const moving = clamp(Math.max(v0 / 0.35, Math.abs(dy) > 0.15 ? 1 : 0), 0, 1);
    this.move += (moving - this.move) * Math.min(1, dt * (moving > this.move ? 8 : 4));
    // The ground's slope under it (now and then).
    if (ground && (this.gt -= dt) <= 0) {
      this.gt = every;
      const T = sp.trunk;
      const hl = ((T[T.length - 1][0] - T[0][0]) / 2) * this.scale;
      const hw = Math.max(0.12, sp.fore.z * 1.5) * this.scale;
      const c = Math.cos(this.yaw);
      const s = Math.sin(this.yaw);
      const f = ground(this.x + c * hl, this.z + s * hl);
      const b = ground(this.x - c * hl, this.z - s * hl);
      const r = ground(this.x - s * hw, this.z + c * hw);
      const l = ground(this.x + s * hw, this.z - c * hw);
      this.slopeX = clamp((f - b) / (2 * hl), -0.9, 0.9);
      this.slopeZ = clamp((r - l) / (2 * hw), -0.6, 0.6);
    }
    // Ease the states (on the first update, straight to them).
    const S = this.sm;
    const k = (a: number, b: number, rate: number) => (this.fresh ? b : a + (b - a) * Math.min(1, dt * rate));
    S.graze = k(S.graze, this.graze * (1 - this.lie), 2.2);
    S.lie = k(S.lie, this.lie, this.lie > S.lie ? 0.9 : 1.3);
    S.sleep = k(S.sleep, this.sleep * this.lie, 0.6);
    S.alert = k(S.alert, this.alert, 4);
    S.flag = k(S.flag, this.flag, 6);
    S.sit = k(S.sit, this.sit, 5);
    // Where it looks: yaw and pitch of the target in the body's frame.
    let ly = 0;
    let lp = 0;
    let want = 0;
    if (this.look && this.sleep < 0.5) {
      const c = Math.cos(this.yaw);
      const s = Math.sin(this.yaw);
      const dx = this.look.x - this.x;
      const dz = this.look.z - this.z;
      const fwd = dx * c + dz * s;
      const right = -dx * s + dz * c;
      ly = Math.atan2(right, fwd);
      lp = Math.atan2(this.look.y - (this.y + this.rest.head.y * this.scale), Math.hypot(dx, dz));
      // Past what the neck can turn, it looks as far round as it can.
      ly = clamp(ly, -1.7, 1.7);
      want = 1;
    }
    S.look = k(S.look, want, 3);
    if (this.fresh) {
      this.lookYaw = ly;
      this.lookPitch = lp;
    }
    this.fresh = false;
    this.lookYaw += (ly - this.lookYaw) * Math.min(1, dt * 4);
    this.lookPitch += (lp - this.lookPitch) * Math.min(1, dt * 4);
    // Ears: a flick now and then.
    for (let e = 0; e < 2; e++) {
      if ((this.earT[e] -= dt) <= 0) {
        const r = Math.abs(Math.sin(this.t * 12.9898 + e * 78.233 + this.seed * 43758.5)) % 1;
        this.earT[e] = 1 + r * 5;
        this.earK[e] = 1;
      }
      this.earK[e] = Math.max(0, this.earK[e] - dt * 5);
    }
  }

  /** Where the stride is (cycles) and how much it's moving (0..1): for sounds or tests. */
  get phase(): number {
    return this.cyc;
  }
  get moving(): number {
    return this.move;
  }
  /** How far down it is (0 standing, 1 lying). */
  get lying(): number {
    return this.sm.lie;
  }

  /** The instance matrix (world): at its place on the ground, turned to its heading, scaled. */
  matrix(out: THREE.Matrix4): THREE.Matrix4 {
    const c = Math.cos(-this.yaw);
    const s = Math.sin(-this.yaw);
    const k = this.scale;
    // (Rotation about y by -yaw: model +x goes to (cos yaw, sin yaw) in world x, z.)
    out.set(c * k, 0, s * k, this.x, 0, k, 0, this.y, -s * k, 0, c * k, this.z, 0, 0, 0, 1);
    return out;
  }

  /**
   * Write the bone matrices (3 rows of 4 per bone, row-major) into `out` at `o`. Model space,
   * from the rest pose to now.
   */
  solve(out: Float32Array, o: number): void {
    const sp = this.sp;
    const RS = this.rest;
    const S = this.sm;
    const G = GAITS[this.gait];
    const mv = this.move * (1 - S.lie);
    const cyc = this.cyc;
    const fr = (x: number) => x - Math.floor(x);
    const legLen = sp.fore.len[0] + sp.fore.len[1] + sp.fore.len[2];
    const gx = this.slopeX;
    const gz = this.slopeZ;
    // ---- Torso ----
    const ph = fr(cyc);
    // Each foot's support (0 swinging, up to 1 mid-stance): the body rises when none is down
    // (a bound's flight), pitches up while only the hinds are down and down onto the fores.
    let sF = 0;
    let sH = 0;
    for (let i = 0; i < 4; i++) {
      const lp = fr(cyc + G.off[i]);
      const s = lp < G.duty ? Math.sqrt(Math.sin((Math.PI * lp) / G.duty)) : 0;
      if (i < 2) sF = Math.max(sF, s);
      else sH = Math.max(sH, s);
    }
    // (A hop is thrown by the long hind legs: it leaves the ground by their length, not the short forelegs'.)
    const hindLen = sp.hind.len[0] + sp.hind.len[1] + sp.hind.len[2];
    const lift = G.sus * (this.gait === 'hop' ? Math.max(legLen, hindLen) : legLen) * (1 - Math.max(sF, sH));
    const rock = G.rock * (sH - sF);
    const flex = G.flex * (sH - sF);
    const bob = -G.bob * legLen * (0.5 - 0.5 * Math.cos(ph * TAU * 2));
    const breath = Math.sin(this.t * (1.4 + S.sleep * -0.6)) * 0.004 * legLen;
    // On the slope: pitched most of the way with it; lying, all the way.
    const slopeP = Math.atan(gx);
    const pitch = slopeP * (0.8 + 0.2 * S.lie) + rock * mv;
    const roll = Math.atan(gz) * (0.35 + 0.65 * S.lie) + S.lie * 0.1 * (this.seed > 0.5 ? 1 : -1);
    const lieDrop = (RS.belly - 0.03 * legLen) * S.lie;
    const sitP = S.sit * 0.95;
    // The pivot: the spine (or, sitting up, the hips).
    const piv = v.copy(RS.spine);
    const hipPiv = RS.legs[2][0];
    piv.lerp(w.set(hipPiv.x, hipPiv.y, 0), Math.min(1, S.sit));
    const groundAt = (x: number, z: number) => gx * x + gz * z;
    const py = piv.y + groundAt(piv.x, 0) - lieDrop + (lift + bob) * mv + breath - S.sit * 0.1 * legLen;
    const torso = (extra: number, out: THREE.Matrix4, rot: THREE.Matrix4) => {
      rot.makeRotationZ(pitch + extra + sitP).multiply(tmp.makeRotationX(-roll));
      out.makeTranslation(piv.x, py, piv.z).multiply(rot).multiply(tmp.makeTranslation(-piv.x, -piv.y, -piv.z));
    };
    // (Sat right up, the haunches stay a little back and the chest comes upright over them: a
    // round belly, not a post.)
    const upright = clamp(S.sit - 1, 0, 1);
    torso(-flex * mv - upright * 0.5, M[HIPS], Rt[HIPS]);
    torso(flex * mv - S.graze * 0.1 + upright * 0.12, M[CHEST], Rt[CHEST]);

    // ---- Neck and head ----
    const nk = sp.neck;
    // The look, shared between the neck (most of the turn) and the head.
    const lk = S.look * (1 - S.graze * 0.8);
    const yawAll = this.lookYaw * lk;
    const yawN = yawAll * 0.55;
    const yawH = yawAll * 0.45;
    // The neck's angle (world, from forward): up and alert, or down to the grass.
    const restN = nk.up;
    const alertN = restN + 0.2 * Math.max(0, S.alert) + 0.12 * lk;
    // Grazing: the neck down until the muzzle reaches the ground ahead.
    const neckBase = w.copy(RS.neck).applyMatrix4(M[CHEST]);
    const grazeHead = -1.4;
    const reachY = groundAt(neckBase.x + nk.len * 0.5, 0) + sp.head.mh * 0.7;
    const sn = clamp((reachY - neckBase.y - Math.sin(grazeHead) * sp.head.len) / nk.len, -0.99, 0.99);
    const grazeN = Math.max(-1.35, Math.asin(sn));
    // Sleeping: the head low, resting.
    const sleepN = -0.25;
    const walkNod = Math.sin(ph * TAU * 2) * 0.05 * mv * (this.gait === 'walk' ? 1 : 0.4);
    let neckA = alertN + (grazeN - alertN) * S.graze;
    neckA += (sleepN - neckA) * S.sleep + walkNod + (this.gait === 'bound' || this.gait === 'gallop' ? -0.25 * mv : 0);
    const chestPitch = pitch + flex * mv - S.graze * 0.1 + sitP + upright * 0.12;
    const dN = neckA - restN - chestPitch;
    Rt[NECK].copy(Rt[CHEST]).multiply(tmp.makeRotationY(-yawN)).multiply(tmp2.makeRotationZ(dN));
    child(NECK, CHEST, RS.neck);
    // The head: level to the look, or nose down to the grass.
    const headRest = sp.head.up;
    const lookH = clamp(this.lookPitch, -0.6, 0.4) + headRest * 0.35;
    let headA = headRest + (lookH - headRest) * lk * 0.6;
    headA += (grazeHead - headRest - (headA - headRest)) * S.graze;
    headA += (-0.6 - headA) * S.sleep * 0.6;
    headA += 0.15 * Math.max(0, S.alert) * (1 - S.graze);
    const dH = headA - headRest - (neckA - restN);
    Rt[HEAD].copy(Rt[NECK]).multiply(tmp.makeRotationY(-yawH)).multiply(tmp2.makeRotationZ(dH));
    child(HEAD, NECK, RS.head);
    // Ears: pricked forward when alert, back when running, a flick now and then; drooped asleep.
    for (let e = 0; e < 2; e++) {
      const sd = e === 0 ? -1 : 1;
      const run = this.gait === 'bound' || this.gait === 'gallop' || this.gait === 'hop' ? mv : 0;
      // (+ turns the ear back toward the shoulders: laid back running or frightened, - pricked forward.)
      const back = (-Math.min(0, S.alert) * 0.9 + run * (sp.ear.lay ?? 0.5)) * 1 - Math.max(0, S.alert) * 0.25 + S.sleep * 0.4;
      const flick = Math.sin(this.earK[e] * Math.PI * 3) * this.earK[e] * 0.35;
      const out2 = 0.1 * S.sleep - 0.12 * Math.max(0, S.alert);
      const bone = e === 0 ? EAR_L : EAR_R;
      Rt[bone].copy(Rt[HEAD]).multiply(tmp.makeRotationZ(back + flick)).multiply(tmp2.makeRotationX(sd * out2));
      child(bone, HEAD, RS.ear[e]);
    }
    // Tail: hanging, swishing, or up (a deer's flag, a running fox's brush level). Lying or sat
    // down it rests on the ground, curled round toward the flank, and never goes into it.
    {
      const swish = Math.sin(this.t * 3.1 + this.seed * 9) * 0.45 * this.swish * (0.6 + 0.4 * Math.sin(this.t * 0.7));
      const runLift = (this.gait === 'gallop' || this.gait === 'bound' ? 0.35 : this.gait === 'trot' ? 0.15 : 0) * mv;
      const down = Math.max(S.lie, Math.min(1, S.sit));
      const curl = down * (this.seed > 0.5 ? 0.75 : -0.75);
      const up = S.flag * 1.9 + runLift + Math.sin(ph * TAU * 2) * 0.05 * mv;
      const bend = -S.flag * 0.3 + Math.sin(this.t * 2 + this.seed) * 0.04 * (1 - down);
      const tl = sp.tail;
      const root = tailRoot.set(tl.x, tl.y, 0);
      const pose = (u: number, b: number) => {
        Rt[TAIL1].copy(Rt[HIPS]).multiply(tmp.makeRotationZ(-u)).multiply(tmp2.makeRotationY(swish + curl));
        child(TAIL1, HIPS, root);
        Rt[TAIL2].copy(Rt[TAIL1]).multiply(tmp.makeRotationY(swish * 0.8 + curl * 0.6)).multiply(tmp2.makeRotationZ(b));
        child(TAIL2, TAIL1, RS.tail2);
      };
      // How far each part of the tail is above the ground (- below), its thickness allowed for.
      const rr = tl.r * (tl.hair ? 1.6 : tl.bush ? 1.4 : 1) + 0.006;
      const clear1 = () => {
        const p = w.copy(RS.tail2).applyMatrix4(M[TAIL1]);
        return p.y - groundAt(p.x, p.z) - rr;
      };
      const clear2 = () => {
        const p = w.copy(tailTip(sp, w2)).applyMatrix4(M[TAIL2]);
        return p.y - groundAt(p.x, p.z) - rr * 0.8;
      };
      let u = up;
      let b = bend;
      pose(u, b);
      // (Lifting the first half lifts the second with it: find the least lift that clears, then the second's.)
      if (clear1() < 0) {
        let lo = u;
        let hi = u + 2.6;
        for (let k = 0; k < 10; k++) {
          const mid = (lo + hi) / 2;
          pose(mid, b);
          if (clear1() < 0) lo = mid;
          else hi = mid;
        }
        u = hi;
        pose(u, b);
      }
      if (clear2() < 0) {
        let lo = b;
        let hi = b - 2.6;
        for (let k = 0; k < 10; k++) {
          const mid = (lo + hi) / 2;
          pose(u, mid);
          if (clear2() < 0) lo = mid;
          else hi = mid;
        }
        b = hi;
        pose(u, b);
      }
      this.tailClear = Math.min(clear1(), clear2());
    }

    // ---- Legs ----
    for (let i = 0; i < 4; i++) {
      const L = i < 2 ? sp.fore : sp.hind;
      const fore = i < 2;
      const [a0, b0, c0, d0] = RS.legs[i];
      const u = LEG + i * 3;
      const torsoM = fore ? M[CHEST] : M[HIPS];
      const hip = w.copy(a0).applyMatrix4(torsoM);
      const hx = hip.x;
      const hy = hip.y;
      const hz = a0.z;
      const total = L.len[0] + L.len[1] + L.len[2];
      // Where the foot is: in its stride (planted: going back under the body as fast as the
      // body goes forward; swinging: forward again, lifted and folded).
      const lp = fr(cyc + G.off[i]);
      const stride = (this.gait === 'walk' ? sp.stride[0] : this.gait === 'trot' ? sp.stride[1] : this.gait === 'hop' ? sp.stride[0] * (0.7 + clamp(this.speed / 6, 0, 1) * 1.4) : sp.stride[2]);
      const reach = stride * G.duty;
      let fx: number;
      let fy: number;
      let fa: number;
      if (lp < G.duty) {
        const t = lp / G.duty;
        fx = reach * (0.5 - t);
        fy = 0;
        fa = L.foot + (fore ? -0.15 : 0.1) * (t - 0.5) * 2 * 0.5;
      } else {
        const t = (lp - G.duty) / (1 - G.duty);
        const e = smoothT(t);
        fx = reach * (-0.5 + e);
        fy = G.lift * total * Math.sin(Math.PI * t) * (fore ? 1 : 0.8);
        fa = L.foot + L.fold * G.fold * Math.sin(Math.PI * Math.min(1, t * 1.15)) * (fore ? 1 : 0.75);
      }
      // A foot's neutral place: under its joint (a little ahead for the hinds, as animals stand).
      const nx = a0.x + (fore ? 0.0 : 0.02) * total;
      let tx = nx + fx * mv;
      let ty = groundAt(tx, hz) + fy * mv;
      let ta = L.foot + (fa - L.foot) * mv;
      // Sitting (hinds folded flat under, fores straight down); sitting right up on the haunches
      // (sit past 1: a marmot on watch), the fores come off the ground, tucked.
      if (S.sit > 0) {
        const k = Math.min(1, S.sit);
        const up = clamp(S.sit - 1, 0, 1);
        const sx = fore ? a0.x + total * (0.12 - 0.22 * up) : a0.x + total * 0.35;
        const sy = groundAt(sx, hz) + (fore ? total * 0.6 * up : 0);
        tx += (sx - tx) * k;
        ty += (sy - ty) * k;
        ta += ((fore ? 1.2 * up : -1.45) - ta) * k;
        // Right up (a marmot on watch): the front paws held together in front of the chest, hanging from the wrists.
        if (fore && up > 0) {
          const reach = L.len[0] + L.len[1];
          tx += (hx + reach * 0.5 - tx) * up;
          ty += (hy - reach * 0.75 - L.len[2] - ty) * up;
          ta += (0.25 - ta) * up;
        }
      }
      // Lying: legs folded under the body.
      if (S.lie > 0) {
        const lx = fore ? a0.x - total * 0.05 : a0.x + total * 0.42;
        const ly = groundAt(lx, hz) + total * 0.02;
        tx += (lx - tx) * S.lie;
        ty += (ly - ty) * S.lie;
        ta += ((fore ? 2.5 : -1.5) - ta) * S.lie;
      }
      // The ankle (top of the foot) from the foot and its angle; then the two-bone reach to it.
      const L1 = L.len[0];
      const L2 = L.len[1];
      const L3 = L.len[2];
      const ax = tx + Math.sin(ta) * L3;
      const ay = ty + Math.cos(ta) * L3;
      let dx = ax - hx;
      let dy = ay - hy;
      let dd = Math.hypot(dx, dy);
      const maxR = (L1 + L2) * 0.999;
      const minR = Math.abs(L1 - L2) + 0.02 * total;
      if (dd > maxR) {
        dx *= maxR / dd;
        dy *= maxR / dd;
        dd = maxR;
      } else if (dd < minR) {
        dx *= minR / Math.max(dd, 1e-4);
        dy *= minR / Math.max(dd, 1e-4);
        dd = minR;
      }
      const ca = clamp((L1 * L1 + dd * dd - L2 * L2) / (2 * L1 * dd), -1, 1);
      const al = Math.acos(ca);
      const base = Math.atan2(dy, dx);
      // The first joint: behind the line for the fores (the elbow), ahead for the hinds (the stifle).
      const a1 = base + (fore ? -al : al);
      const kx = hx + Math.cos(a1) * L1;
      const ky = hy + Math.sin(a1) * L1;
      const ex = hx + dx;
      const ey = hy + dy;
      const a2 = Math.atan2(ey - ky, ex - kx);
      // The foot hangs from the ankle at its angle (if the leg can't quite reach, it falls short).
      const rest1 = -Math.PI / 2;
      const rest3 = Math.atan2(d0.y - c0.y, d0.x - c0.x);
      // Sat right up, the forelegs come in toward the middle so the paws meet at the chest: the
      // leg's plane tilted about the shoulder.
      const tilt = fore && S.sit > 1 ? Math.sign(a0.z) * 0.6 * clamp(S.sit - 1, 0, 1) : 0;
      const ct = Math.cos(tilt);
      const st = Math.sin(tilt);
      seg(u, hx, hy, hz, a0, a1 - rest1, tilt);
      seg(u + 1, kx, hy + (ky - hy) * ct, hz + (ky - hy) * st, b0, a2 - rest1, tilt);
      seg(u + 2, ex, hy + (ey - hy) * ct, hz + (ey - hy) * st, c0, Math.atan2(-Math.cos(ta), -Math.sin(ta)) - rest3, tilt);
    }

    // ---- Out ----
    for (let b = 0; b < 20; b++) {
      const e = M[b].elements;
      const k = o + b * 12;
      out[k] = e[0];
      out[k + 1] = e[4];
      out[k + 2] = e[8];
      out[k + 3] = e[12];
      out[k + 4] = e[1];
      out[k + 5] = e[5];
      out[k + 6] = e[9];
      out[k + 7] = e[13];
      out[k + 8] = e[2];
      out[k + 9] = e[6];
      out[k + 10] = e[10];
      out[k + 11] = e[14];
    }
  }
}

const tailRoot = new THREE.Vector3();
const w2 = new THREE.Vector3();
/** The tip of a species' tail, in the rest pose. */
function tailTip(sp: BeastSpec, out: THREE.Vector3): THREE.Vector3 {
  const tl = sp.tail;
  return out.set(tl.x - Math.cos(tl.hang) * tl.len, tl.y - Math.sin(tl.hang) * tl.len, 0);
}

/** A child bone: its rotation is in Rt[b]; its joint (rest `j`) goes where the parent carries it. */
function child(b: number, parent: number, j: THREE.Vector3): void {
  const p = v.copy(j).applyMatrix4(M[parent]);
  M[b].makeTranslation(p.x, p.y, p.z).multiply(Rt[b]).multiply(tmp.makeTranslation(-j.x, -j.y, -j.z));
}

/** A leg segment: its joint now at (x, y, z), turned by `a` about z from rest (joint `j`), its plane tilted `tilt` about x. */
function seg(b: number, x: number, y: number, z: number, j: THREE.Vector3, a: number, tilt = 0): void {
  M[b].makeTranslation(x, y, z);
  if (tilt) M[b].multiply(tmp.makeRotationX(tilt));
  M[b].multiply(tmp.makeRotationZ(a)).multiply(tmp2.makeTranslation(-j.x, -j.y, -j.z));
}
