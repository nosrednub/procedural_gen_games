// The player's skier and the calm skiers and snowboarders sharing the slope.
//
// Steering uses a handful of fixed headings, 30 degrees apart: straight down,
// three steps to each side, the last being fully sideways. Gravity pulls along
// the skis by cos(angle), so pointing down is fast, angling across is slower,
// and side-on (cos 90 = 0) glides to a stop.
//
// Tricks: in the air, hold left/right to spin, the grab key to grab, up to
// flip (big jumps only). Land facing down the hill (or exactly backwards) or you
// tumble. Benches, rails, logs and fences can be ridden: land on one, or ski
// onto its end pointing roughly downhill.
import * as THREE from 'three';
import { RNG, clamp, smoothstep } from '../../engine/rng';
import { DEG, PixelCamera } from '../../engine/kit';
import { bend, arms } from '../../engine/actors';
import type { Sfx } from '../../engine/world';
import { makeRider, Rider3D, RAMPS, RAILS } from './props';
import { SnowField, CHUNK, ICE, POWDER, RAINBOW } from './snowfield';
import { Slope, SOLID, Item } from './slope';
import { FOLK, HERD } from './folk';
import type { Puffs } from './fx';

const STEP = 30 * DEG;
/** Air gravity: jumps feel floaty but not slow. */
const AIR_G = 20;
const TUMBLE = 1.0;
const TAU = Math.PI * 2;

/** Downhill pull (m/s^2 along the fall line). It grows slowly with distance, so you go faster. */
export const pull = (d: number) => 19 * (1 + 0.3 * smoothstep(0, 7000, d));
/** Cruising speed straight down without tucking. */
export const cruise = (d: number) => pull(d) / 0.85;

export type SoundFn = (kind: Sfx, x: number) => void;
/** Things that happen to the skier, for the game to score, show and react to. */
export type SkierEvent =
  | { e: 'trick'; pts: number; label: string }
  | { e: 'secret'; id: string }
  | { e: 'crash'; what: string }
  | { e: 'launch'; vy: number; sub: number }
  | { e: 'land'; air: number; big: boolean }
  | { e: 'apex' }
  | { e: 'gate'; sec: number }
  | { e: 'cone'; gold: boolean }
  | { e: 'style'; amt: number };

/** Keep a heading-ish angle easing toward a target at `rate` per second. */
const ease = (a: number, b: number, rate: number, dt: number) => a + (b - a) * Math.min(1, rate * dt);

export class Player {
  readonly r: Rider3D;
  x = 0;
  z = 0;
  y = 0;
  vy = 0;
  speed = 0;
  /** Direction of travel (radians, 0 = straight downhill, + = toward +x). */
  dir = 0;
  /** Where the skis point: -3..3 steps of 30 degrees. */
  heading = 0;
  tuck = false;
  /** -1/0/1: a steer key being held (side-steps when stopped; spins in the air). */
  walk = 0;
  /** Grab key held / flip key held. */
  grab = false;
  flipKey = false;
  air = false;
  state: 'ski' | 'tumble' | 'grind' | 'carried' = 'ski';
  /** Seconds of no-collide after getting up, so you don't re-hit the same tree. */
  safe = 0;
  /** Seconds of style boost left. */
  boost = 0;
  crashes = 0;
  gates = 0;
  cones = 0;
  god = false;
  /** What we last tumbled over (for testing). */
  lastHit = '';
  surface = 0;
  /** Distance down the mountain (for speed ramping). */
  dist = 0;
  /** Event sink, set by the game. */
  on: (ev: SkierEvent) => void = () => {};
  private yaw = 0;
  private tumbleT = 0;
  private side = 1;
  private fresh = true;
  private lx = 0;
  private lz = 0;
  private rx = 0;
  private rz = 0;
  private sprayT = 0;
  private stumbleT = 0;
  private landT = 0;
  // The current jump.
  private airT = 0;
  private spin = 0;
  private flip = 0;
  private grabT = 0;
  private bigAir = false;
  private apexed = false;
  private onRamp: Item | null = null;
  private rail: Item | null = null;
  private railT = 0;
  private carrier: Item | null = null;
  private carryT = 0;
  private herdT = 0;
  /**
   * An "x-ray" copy of the skier, drawn only where something (a tree) is in
   * front of them: same shapes, one flat colour, depth test reversed. Keeps the
   * player readable when they pass behind trees. Its nodes copy the real
   * skier's pose every frame.
   */
  private ghost: THREE.Object3D;
  private nodes: THREE.Object3D[] = [];
  private ghostNodes: THREE.Object3D[] = [];

  constructor(scene: THREE.Scene, rng: RNG, private cam: PixelCamera, private field: SnowField, private slope: Slope, private puffs: Puffs, private sound: SoundFn) {
    // Our skier: a warm orange jacket and teal hat, easy to spot on white snow.
    this.r = makeRider(rng, false, { coat: 0xff7a2e, hat: 0x1f8a8a, hatStyle: 'bobble', legs: 0x253046, scarf: 0x1f8a8a });
    scene.add(this.r.root);
    const xray = new THREE.MeshBasicMaterial({ color: 0xd88a60, depthFunc: THREE.GreaterDepth, depthWrite: false });
    // Draw order: scenery (0), then the x-ray copy (1), then the real skier (2),
    // so the copy only shows where scenery hides the skier, never over themself.
    this.r.root.traverse((o) => (o.renderOrder = 2));
    // Copy the node tree by hand (Object3D.clone would also deep-copy userData).
    const copy = (o: THREE.Object3D): THREE.Object3D => {
      const m = o as THREE.Mesh;
      const c = m.isMesh ? new THREE.Mesh(m.geometry, xray) : new THREE.Object3D();
      c.renderOrder = 1;
      c.position.copy(o.position);
      c.rotation.copy(o.rotation);
      c.scale.copy(o.scale);
      for (const k of o.children) c.add(copy(k));
      return c;
    };
    this.ghost = copy(this.r.root);
    this.r.root.traverse((o) => this.nodes.push(o));
    this.ghost.traverse((o) => this.ghostNodes.push(o));
    scene.add(this.ghost);
  }

  reset(z = 0): void {
    Object.assign(this, { x: 0, z, y: 0, vy: 0, speed: 0, dir: 0, heading: 0, tuck: false, walk: 0, air: false, state: 'ski', safe: 0, boost: 0, crashes: 0, gates: 0, cones: 0 });
    this.yaw = 0;
    this.fresh = true;
    this.onRamp = this.rail = this.carrier = null;
    this.stumbleT = this.landT = this.herdT = 0;
    this.pose(0, 0);
    this.show(true);
  }

  /** One notch left (-1) or right (+1). In the air the keys spin instead; on a rail they hop off. */
  turn(d: number): void {
    if (this.state === 'grind') {
      this.x += d * 0.9;
      this.leaveRail(3);
      return;
    }
    if (this.state !== 'ski' || this.air) return;
    const h = clamp(this.heading + d, -3, 3);
    if (h !== this.heading && this.speed > 2) this.sound('swish', this.x);
    // A crisp turn throws up a little spray.
    if (h !== this.heading && this.speed > 8) this.puffs.burst(this.x - Math.sin(this.dir) * 0.3, 0.1, this.z, 4, 1.2, 2.5, -d * 2.5, this.speed * 0.3);
    this.heading = h;
  }

  jump(): void {
    if (this.state === 'grind') return this.leaveRail(6.5);
    if (this.state !== 'ski' || this.air) return;
    this.launch(6.5 + this.speed * 0.05, -1);
  }

  private launch(vy: number, sub: number): void {
    this.vy = vy;
    this.air = true;
    this.y = Math.max(this.y, 0.05);
    this.airT = 0;
    this.spin = 0;
    this.flip = 0;
    this.grabT = 0;
    this.bigAir = vy >= 13;
    this.apexed = false;
    this.onRamp = null;
    this.on({ e: 'launch', vy, sub });
  }

  /** Fall over: lose most of the speed, puff of snow, a dent in the snow. */
  crash(ox: number, oz: number, orx: number, orz: number, what = ''): void {
    if (this.god || this.state === 'tumble') return;
    this.lastHit = what;
    this.state = 'tumble';
    this.tumbleT = TUMBLE;
    this.crashes++;
    this.speed *= 0.35;
    this.air = false;
    this.y = 0;
    this.vy = 0;
    this.onRamp = this.rail = this.carrier = null;
    // Tumble out to the side of whatever we hit, so we don't get up inside it
    // (or hidden behind it).
    const dx = this.x - ox;
    this.side = dx >= 0 ? 1 : -1;
    if (orx < 3) this.x = ox + this.side * (orx + 0.9);
    else if (what !== 'gap' && what !== 'landing') this.z = Math.min(this.z, oz - orz - 0.6); // a building: back off uphill
    this.puffs.burst(this.x, 0.4, this.z, 28, 2.5, 4, Math.sin(this.dir) * this.speed * 0.5, Math.cos(this.dir) * this.speed * 0.5);
    this.field.dent(this.x, this.z, 0.6);
    this.sound('puff', this.x);
    this.on({ e: 'crash', what });
  }

  update(dt: number, t: number): void {
    this.safe = Math.max(0, this.safe - dt);
    this.boost = Math.max(0, this.boost - dt);
    this.stumbleT = Math.max(0, this.stumbleT - dt);
    this.landT = Math.max(0, this.landT - dt);
    if (this.state === 'tumble') return this.tumbling(dt, t);
    if (this.state === 'grind') return this.grinding(dt, t);
    if (this.state === 'carried') return this.carried(dt, t);

    const target = this.heading * STEP;
    const surf = (this.surface = this.air ? -1 : this.field.surfaceAt(this.x, this.z));
    if (surf === RAINBOW) this.on({ e: 'secret', id: 'rainbow' });
    // Grip: how fast the direction of travel follows the skis. Ice barely grips.
    if (!this.air) this.dir = ease(this.dir, target, surf === ICE ? 1.1 : 14, dt);
    // Drag: tucking cuts it, powder adds lots, ice almost none, a style boost cuts it more.
    let k = this.tuck && Math.abs(this.heading) <= 1 ? 0.6 : 0.85;
    if (surf === POWDER) k += 1.0;
    if (surf === ICE) k = 0.45;
    if (this.boost > 0) k *= 0.6;
    // Skis turned across the direction of travel scrape and brake.
    const skid = Math.abs(Math.sin(target - this.dir));
    let brake = skid * (surf === ICE ? 0.25 : 3);
    if (Math.abs(this.heading) === 3 && surf !== ICE) brake += 1.2;
    const acc = this.air ? -0.08 * this.speed : pull(this.dist) * Math.cos(this.dir) - (k + brake) * this.speed;
    this.speed = Math.max(0, this.speed + acc * dt);
    const pz = this.z;
    this.x += Math.sin(this.dir) * this.speed * dt;
    this.z += Math.cos(this.dir) * this.speed * dt;
    // Stopped and side-on? Holding that way side-steps, like walking on skis.
    if (Math.abs(this.heading) === 3 && this.speed < 1 && this.walk === Math.sign(this.heading) && !this.air) this.x += this.walk * 2.2 * dt;
    this.x = clamp(this.x, -46, 46);

    if (this.onRamp) this.rideRamp();
    if (this.air) this.flying(dt);
    this.collide(pz, dt);
    if (this.state !== 'ski') return;

    // Tracks: two grooves, one under each ski, from last frame's spot to this one.
    if (!this.air && !this.onRamp) {
      const px = Math.cos(this.dir) * 0.18;
      const pzz = -Math.sin(this.dir) * 0.18;
      const lx = this.x - px;
      const lz = this.z - pzz;
      const rx = this.x + px;
      const rz = this.z + pzz;
      if (!this.fresh) {
        const deep = surf === POWDER ? 1 : 0.85;
        this.field.line(this.lx, this.lz, lx, lz, deep);
        this.field.line(this.rx, this.rz, rx, rz, deep);
      }
      this.lx = lx;
      this.lz = lz;
      this.rx = rx;
      this.rz = rz;
      this.fresh = false;
      // Spray: powder flies when carving hard, ploughing deep snow, or flying along fast.
      this.sprayT += dt * (surf === POWDER ? this.speed * 2.5 : brake > 0.8 ? this.speed * 2 : this.speed > 22 ? this.speed * 0.4 : 0);
      while (this.sprayT > 1) {
        this.sprayT -= 1;
        const s = Math.sign(target - this.dir) || (this.rx > 0 ? 1 : -1);
        this.puffs.burst(this.x + Math.cos(this.dir) * s * 0.4, 0.1, this.z, 1, 1, 2.6, Math.cos(this.dir) * s * 2, Math.cos(this.dir) * this.speed * 0.3);
      }
    } else this.fresh = true;
    this.pose(dt, t);
  }

  /** On a ramp: rise along its slope; fly off the top. */
  private rideRamp(): void {
    const it = this.onRamp!;
    const r = RAMPS[it.sub];
    const dz = this.z - it.z;
    if (Math.abs(this.x - it.x) > it.rx) {
      // Skied off the side: just drop from here.
      this.onRamp = null;
      this.air = true;
      this.vy = 0;
      this.airT = 0;
      this.spin = this.flip = this.grabT = 0;
      return;
    }
    this.y = (r.h * clamp(dz + it.rz, 0, 2 * it.rz)) / (2 * it.rz);
    if (dz >= it.rz) {
      this.speed += r.boost;
      this.launch(r.vy + r.k * this.speed, it.sub);
      this.sound('swish', this.x);
      if (it.sub === 3) this.on({ e: 'secret', id: 'waterfall' });
      if (it.sub === 5) this.on({ e: 'secret', id: 'ski-jump' });
    }
  }

  /** In the air: gravity, spins, flips, grabs; then the landing. */
  private flying(dt: number): void {
    this.airT += dt;
    const before = this.vy;
    this.vy -= AIR_G * dt;
    this.y += this.vy * dt;
    if (before > 0 && this.vy <= 0 && !this.apexed) {
      this.apexed = true;
      if (this.bigAir) this.on({ e: 'apex' });
    }
    if (this.airT > 0.12) {
      this.spin += this.walk * 7.5 * dt;
      if (this.grab) this.grabT += dt;
      if (this.flipKey && this.vy < 9 && this.airT > 0.25) this.flip += 6.5 * dt;
    }
    if (this.y > 0) return;
    // Landing.
    this.y = 0;
    this.air = false;
    this.fresh = true;
    // How far round did we get? Land facing down the hill (or exactly switch).
    const n180 = Math.round(Math.abs(this.spin) / Math.PI);
    const spinOff = Math.abs(Math.abs(this.spin) - n180 * Math.PI);
    const nf = Math.round(this.flip / TAU);
    const flipOff = Math.abs(this.flip - nf * TAU);
    if (spinOff > 0.7 || flipOff > 0.8) {
      this.crash(this.x + 0.01, this.z, 0.1, 0.1, 'landing');
      return;
    }
    const parts: string[] = [];
    let pts = 0;
    if (n180) {
      parts.push(`${n180 % 2 ? 'Switch ' : ''}Spin ${n180 * 180}`);
      pts += n180 * 90;
      if (n180 >= 6) this.on({ e: 'secret', id: 'spin' });
    }
    if (nf) {
      parts.push(nf > 1 ? `Double flip` : 'Flip');
      pts += nf * 400;
    }
    if (this.grabT > 0.15) {
      parts.push('Grab');
      pts += Math.round(60 + this.grabT * 120);
    }
    if (this.airT > 1.1) {
      parts.push(this.airT > 1.8 ? 'Huge Air' : 'Big Air');
      pts += Math.round(this.airT * 150);
    }
    if (pts) {
      const clean = spinOff < 0.35 && flipOff < 0.35;
      if (clean) pts = Math.round(pts * 1.25);
      this.on({ e: 'trick', pts, label: parts.join(' + ') + (clean ? ' · Clean!' : '') });
    }
    // A little compression and a spray of snow; a thump for big landings.
    this.landT = 0.3;
    if (this.airT > 0.5) {
      this.puffs.burst(this.x, 0.1, this.z, Math.min(30, 6 + this.airT * 10), 2, 2.5, 0, this.speed * 0.4);
      this.sound(this.airT > 1.1 ? 'puff' : 'snow', this.x);
    }
    this.on({ e: 'land', air: this.airT, big: this.bigAir });
    this.bigAir = false;
    this.spin = this.flip = 0;
  }

  /** Check everything near us on the slope. */
  private collide(pz: number, dt: number): void {
    const { x, z } = this;
    for (const c of this.slope.live) {
      if (z < c.z0 - 12 || z > c.z0 + CHUNK + 12) continue;
      for (const it of c.items) {
        const dx = x - it.x;
        const dz = z - it.z;
        if (Math.abs(dx) > it.rx + 5 || Math.abs(dz) > it.rz + 5) continue;
        if (it.kind === 'folk' && it.sub === HERD) {
          // Ski alongside the herd for a moment and they carry you along.
          if (Math.abs(dx) < it.rx + 5 && Math.abs(dz) < it.rz + 4 && it.vz) {
            this.herdT += dt;
            if (this.herdT > 1.5 && !it.hit) {
              it.hit = true;
              this.boost = 4;
              this.on({ e: 'secret', id: 'reindeer' });
              this.on({ e: 'trick', pts: 300, label: 'Running with reindeer' });
            }
          }
          continue;
        }
        if (Math.abs(dx) > it.rx + 1 || Math.abs(dz) > it.rz + 1.5) continue;
        if (SOLID[it.kind]) {
          if (this.safe > 0 || (this.air && this.y > it.h) || this.state !== 'ski') continue;
          if (it.kind === 'gap') {
            if (Math.abs(dx) < it.rx && Math.abs(dz) < it.rz) this.crash(it.x, it.z, it.rx, it.rz, 'gap');
            continue;
          }
          const ex = dx / (it.rx + 0.32);
          const ez = dz / (it.rz + 0.32);
          if (ex * ex + ez * ez < 1) return this.crash(it.x, it.z, it.rx, it.rz, it.kind);
          continue;
        }
        const inBox = Math.abs(dx) < it.rx && Math.abs(dz) < it.rz;
        const d2 = dx * dx + dz * dz;
        switch (it.kind) {
          case 'ramp':
            if (!this.air && !this.onRamp && inBox) this.onRamp = it;
            break;
          case 'rail':
            if (inBox && Math.abs(dx) < 0.55) this.tryRail(it);
            break;
          case 'mound': // a bump: a little hop and a touch slower
            if (!it.hit && !this.air && d2 < it.rx * it.rx) {
              it.hit = true;
              this.launch(2 + this.speed * 0.12, -1);
              this.speed *= 0.97;
              this.puffs.burst(x, 0.3, z, 4, 1, 2);
            }
            break;
          case 'flag': // brush a slalom pole: it wobbles, you lose a little speed
            if (!it.hit && d2 < 0.36 && !(this.air && this.y > it.h)) {
              it.hit = true;
              it.wob = 1;
              this.speed *= 0.9;
              this.sound('tap', x);
            }
            break;
          case 'gate': // crossed the gate line between its poles: a little chime
            if (!it.hit && pz < it.z && z >= it.z && Math.abs(dx) < it.rx) {
              it.hit = true;
              this.gates++;
              this.sound('chime', x);
              this.on({ e: 'gate', sec: it.sec });
            }
            break;
          case 'folk': // people and animals: a wobble, a crash only if you're flying
            if (!it.hit && Math.abs(dx) < it.rx + 0.3 && Math.abs(dz) < it.rz + 0.3 && !(this.air && this.y > 1.6) && this.safe <= 0) {
              it.hit = true;
              if (this.speed > 28) return this.crash(it.x, it.z, it.rx, it.rz, FOLK[it.sub].name);
              this.stumble();
            }
            break;
          case 'picnic':
            if (!it.hit && inBox && !this.air) {
              it.hit = true;
              this.slope.startle(it, x);
              this.stumble();
            }
            break;
          case 'snowman':
            if (!it.hit && d2 < 1.2 && !(this.air && this.y > 2.5)) {
              it.hit = true;
              this.slope.smash(it, x, z, this.speed);
              this.puffs.burst(it.x, 1.5, it.z, 26, 2.5, 4, 0, this.speed * 0.5);
              this.sound('puff', x);
              this.speed *= 0.92;
              this.on({ e: 'secret', id: 'snowman' });
              this.on({ e: 'trick', pts: 150, label: 'Snowman bowling' });
            }
            break;
          case 'fort':
            if (!it.hit && d2 < 6 && !this.air) {
              it.hit = true;
              this.slope.smash(it, x, z, this.speed);
              this.puffs.burst(it.x, 0.8, it.z, 40, 3.5, 4, 0, this.speed * 0.5);
              this.sound('puff', x);
              this.speed *= 0.85;
              this.on({ e: 'secret', id: 'fort' });
              this.on({ e: 'trick', pts: 250, label: 'Fort smasher' });
            }
            break;
          case 'cone':
            if (!it.hit && d2 < 1.3 && this.y < 2.5) {
              it.hit = true;
              it.wob = 0.4; // flies to the pack (see Slope.update)
              this.cones++;
              this.sound('chime', x);
              this.on({ e: 'cone', gold: it.sub === 1 });
              if (it.sub === 1) this.on({ e: 'secret', id: 'snowflake' });
              if (this.cones === 25) this.on({ e: 'secret', id: 'cones' });
            }
            break;
          case 'balloon':
            if (!it.hit && it.st === 2 && Math.abs(dx) < 1 && Math.abs(dz) < 1.2) {
              it.hit = true;
              this.state = 'carried';
              this.carrier = it;
              this.carryT = 3.2;
              this.air = true;
              it.vz = Math.max(16, this.speed);
              this.on({ e: 'secret', id: 'balloon' });
              return;
            }
            break;
          case 'cave':
            if (!it.hit && Math.abs(dx) < 3 && z > it.z + it.rz - 0.5) {
              it.hit = true;
              this.on({ e: 'secret', id: 'cave' });
              this.on({ e: 'trick', pts: 200, label: "Through the yeti's cave" });
            }
            break;
          case 'mark':
            if (!it.hit && inBox && it.sub === 1) {
              it.hit = true;
              this.on({ e: 'secret', id: 'glade' });
            }
            break;
        }
      }
      // Flying over a lodge you were meant to jump.
      if (this.air) {
        for (const it of c.items) {
          if (it.kind === 'lodge' && it.sub === 1 && !it.hit && Math.abs(x - it.x) < it.rx && Math.abs(z - it.z) < 1 && this.y > it.h) {
            it.hit = true;
            this.on({ e: 'secret', id: 'roof' });
            this.on({ e: 'trick', pts: 400, label: 'Roof hopper' });
          }
        }
      }
    }
  }

  /** A soft bump into someone: you lose speed and wobble, no fall. */
  private stumble(): void {
    this.stumbleT = 0.6;
    this.speed *= 0.6;
    this.puffs.burst(this.x, 0.6, this.z, 8, 1.5, 2.5);
    this.sound('puff', this.x);
  }

  /** Get onto a rail: from the air coming down onto it, or skiing straight onto its end. */
  private tryRail(it: Item): void {
    const h = RAILS[it.sub].h;
    if (this.air) {
      if (this.vy > 0 || this.y > h + 1.6) return;
      if (this.y < h - 0.3 && this.airT < 0.15) return;
    } else if (Math.abs(this.heading) >= 2) {
      // Skiing across it sideways: you clatter over it and lose speed.
      if (this.safe <= 0) {
        this.stumble();
        this.safe = 0.4;
      }
      return;
    }
    this.state = 'grind';
    this.rail = it;
    this.railT = 0;
    this.air = false;
    this.y = h + 0.05;
    this.heading = 0;
    this.dir = 0;
    this.sound('tap', this.x);
  }

  private grinding(dt: number, t: number): void {
    const it = this.rail!;
    this.railT += dt;
    this.speed = Math.max(6, this.speed + (pull(this.dist) * 0.5 - 0.3 * this.speed) * dt);
    this.z += this.speed * dt;
    this.x += (it.x - this.x) * Math.min(1, dt * 12);
    // Snow sparks off the rail.
    this.sprayT += dt * 24;
    while (this.sprayT > 1) {
      this.sprayT -= 1;
      this.puffs.burst(this.x, this.y, this.z, 1, 0.8, 1.5);
    }
    if (this.z > it.z + it.rz) this.leaveRail(3.5);
    this.pose(dt, t);
  }

  private leaveRail(vy: number): void {
    const it = this.rail;
    if (!it) return;
    const sec = this.railT;
    this.rail = null;
    this.state = 'ski';
    this.launch(vy, -1);
    if (sec > 0.08) this.on({ e: 'trick', pts: Math.round(80 + sec * 160), label: `${RAILS[it.sub].name} slide ${sec.toFixed(1)}s` });
    if (sec >= 3) this.on({ e: 'secret', id: 'rail' });
  }

  /** Hanging from a balloon rope: a long, gentle glide. */
  private carried(dt: number, t: number): void {
    const b = this.carrier!;
    this.carryT -= dt;
    this.x = b.x;
    this.z = b.z;
    this.y = Math.min(5, this.y + dt * 4);
    this.speed = b.vz;
    if (this.carryT <= 0) {
      this.carrier = null;
      this.state = 'ski';
      b.vz = 4;
      b.st = 3; // it has done its job: it comes down
      this.launch(1, -1);
      this.on({ e: 'trick', pts: 300, label: 'Balloon glide' });
    }
    this.pose(dt, t);
  }

  private tumbling(dt: number, t: number): void {
    this.tumbleT -= dt;
    this.speed *= Math.exp(-2.5 * dt);
    this.x += Math.sin(this.dir) * this.speed * dt;
    this.z += Math.cos(this.dir) * this.speed * dt;
    if (this.tumbleT <= 0) {
      // Back up, pointing downhill, with a moment of grace.
      this.state = 'ski';
      this.heading = 0;
      this.dir = 0;
      this.speed = Math.max(this.speed, 8);
      this.safe = 1.2;
      this.fresh = true;
    }
    this.pose(dt, t);
  }

  /** Body language: crouch, tuck, lean into turns, spin and grab in the air, roll when tumbling. */
  private pose(dt: number, t: number): void {
    const { fig, root } = this.r;
    const target = this.heading * STEP;
    this.yaw = ease(this.yaw, this.state === 'tumble' ? this.dir : target, 18, dt);
    root.rotation.set(0, this.yaw, 0);
    fig.armL.rotation.z = fig.armR.rotation.z = 0;
    let lift = this.y;
    if (this.state === 'tumble') {
      // 0-35%: roll over sideways; 35-75%: lie in the snow; 75-100%: get up.
      const u = 1 - this.tumbleT / TUMBLE;
      const fall = u < 0.35 ? u / 0.35 : u < 0.75 ? 1 : 1 - (u - 0.75) / 0.25;
      root.rotation.z = this.side * fall * 1.45;
      lift = Math.sin(Math.min(1, u / 0.35) * Math.PI) * 0.4;
      bend(fig, 0.3 * fall, 0.4);
      arms(fig, -1.2 * fall);
    } else if (this.state === 'grind') {
      bend(fig, 0.25, 0.45);
      arms(fig, -0.4);
      fig.armL.rotation.z = -1.1;
      fig.armR.rotation.z = 1.1;
      root.rotation.z = Math.sin(t * 9) * 0.12; // balance wobble
      root.rotation.y = 0.15 * Math.sin(t * 3);
    } else if (this.state === 'carried') {
      bend(fig, 0, 0.1);
      arms(fig, -3);
      root.rotation.z = Math.sin(t * 2) * 0.1;
    } else if (this.air) {
      root.rotation.y = this.yaw + this.spin;
      root.rotation.x = this.flip;
      lift += Math.abs(Math.sin(this.flip / 2)) * 0.9;
      if (this.grab) {
        bend(fig, 0.6, 0.85);
        arms(fig, -0.4, -1.9);
      } else {
        bend(fig, 0.25, 0.55);
        arms(fig, -0.6);
        fig.armL.rotation.z = -0.9;
        fig.armR.rotation.z = 0.9;
      }
    } else if (this.tuck && Math.abs(this.heading) <= 1) {
      bend(fig, 0.95, 0.75);
      arms(fig, -1.25);
    } else {
      bend(fig, 0.3, 0.25 + Math.min(0.15, this.speed * 0.008) + this.landT * 1.2);
      arms(fig, -0.45 + Math.sin(t * 5) * 0.08 * Math.min(1, this.speed / 10));
      // Lean into the turn: the gap between where the skis point and where we go.
      root.rotation.z = clamp((this.dir - target) * 0.9, -0.45, 0.45) + Math.sin(t * 25) * this.stumbleT * 0.5;
    }
    // Sink a little into deep powder.
    const sink = this.surface === POWDER && !this.air && this.state === 'ski' ? -0.22 : 0;
    this.cam.place(root, this.x, this.z, lift + sink);
    // Blink while invulnerable after a tumble.
    root.visible = this.safe <= 0 || Math.floor(t * 12) % 2 === 0;
    this.syncGhost();
  }

  /** Copy the skier's pose onto the x-ray copy. */
  private syncGhost(): void {
    for (let i = 0; i < this.nodes.length; i++) {
      const a = this.nodes[i];
      const b = this.ghostNodes[i];
      b.position.copy(a.position);
      b.rotation.copy(a.rotation);
      b.visible = a.visible;
    }
  }

  /**
   * Held overhead by the beast (main calls this each frame while caught: update()
   * does not run then). Limp, lying across its hands.
   */
  heldAt(x: number, y: number, z: number, t: number): void {
    const { fig, root } = this.r;
    this.x = x;
    this.z = z;
    this.y = y;
    root.visible = true;
    this.ghost.visible = false;
    root.rotation.set(0, 0.5, 1.45);
    bend(fig, 0.1, 0.1);
    arms(fig, -2.4 + Math.sin(t * 3) * 0.2, -2.1 + Math.cos(t * 3) * 0.2);
    fig.armL.rotation.z = -0.4;
    fig.armR.rotation.z = 0.4;
    fig.legL.rotation.x = 0.3 + Math.sin(t * 3.4) * 0.15;
    fig.legR.rotation.x = -0.2 + Math.sin(t * 3.1) * 0.15;
    this.cam.place(root, x, z, y);
  }

  /** Rolled along by the avalanche front: tumbling head over heels just ahead of it. */
  rolledBy(frontZ: number, t: number, k: number): void {
    const { fig, root } = this.r;
    this.z = Math.max(this.z, frontZ + 0.9 * (1 - k) + 0.2);
    root.visible = true;
    this.ghost.visible = false;
    root.rotation.set(t * 7, 0.3, Math.sin(t * 3) * 0.4);
    arms(fig, -2.6);
    this.cam.place(root, this.x, this.z, 1.2 + Math.abs(Math.sin(t * 7)) * 0.4);
  }

  /** Hide or show the skier (and the x-ray copy). */
  show(on: boolean): void {
    this.r.root.visible = on;
    this.ghost.visible = on;
  }
}

// ---- Other people on the slope -------------------------------------------------------

interface Npc {
  r: Rider3D;
  on: boolean;
  x: number;
  z: number;
  speed: number;
  /** Weave: x = lane + side + amp * sin(z * freq + phase) + dodge. */
  side: number;
  amp: number;
  /** Sidestep away from the player or something in the way, eased in and out. */
  dodge: number;
  freq: number;
  phase: number;
  dir: number;
  wob: number;
  lx: number;
  lz: number;
  rx: number;
  rz: number;
}

/**
 * Calm skiers and snowboarders. They appear just below the screen and keep to
 * one side of the clear lane, weaving gently, slower than you, leaving their
 * own tracks. They look a few metres ahead and step aside for ramps, rocks and
 * bumps, and they move over when you come up behind them, like polite skiers.
 */
export class Riders {
  readonly list: Npc[] = [];
  private timer = 4;

  constructor(scene: THREE.Scene, private rng: RNG, private cam: PixelCamera, private field: SnowField, private slope: Slope) {
    for (let i = 0; i < 6; i++) {
      const r = makeRider(rng.fork(), i >= 4);
      r.root.visible = false;
      scene.add(r.root);
      this.list.push({ r, on: false, x: 0, z: 0, speed: 0, side: 0, dodge: 0, amp: 0, freq: 0, phase: 0, dir: 0, wob: 0, lx: 0, lz: 0, rx: 0, rz: 0 });
    }
  }

  reset(): void {
    this.timer = 4;
    for (const n of this.list) {
      n.on = false;
      n.r.root.visible = false;
    }
  }

  private pathX(n: Npc, z: number): number {
    return this.slope.lane(z) + n.side + n.amp * Math.sin(z * n.freq + n.phase) + n.dodge;
  }

  /** Which way (and how far) to step aside: away from the player, and from anything just ahead. */
  private avoid(n: Npc, player: Player): number {
    const dx = n.x - player.x;
    const dz = n.z - player.z; // > 0: the player is uphill, coming up behind
    if (dz > -3 && dz < 12 && Math.abs(dx) < 3.2) return (dx >= 0 ? 1 : -1) * 3.6;
    for (const c of this.slope.live) {
      if (n.z + 7 < c.z0 || n.z > c.z0 + CHUNK) continue;
      for (const it of c.items) {
        if (it.kind === 'gate' || it.kind === 'flag' || it.kind === 'cone' || it.kind === 'mark' || it.kind === 'gap') continue;
        const ahead = it.z - n.z;
        const ox = n.x - it.x;
        if (ahead > -1 && ahead < 7 && Math.abs(ox) < it.rx + 1.1) return (ox >= 0 ? 1 : -1) * (it.rx + 1.6);
      }
    }
    return 0;
  }

  update(dt: number, t: number, viewZ: number, dist: number, dens: number, avZ: number, avSpeed: number, player: Player, sound: SoundFn): void {
    const { rng, cam } = this;
    // Spawn now and then, more often further down.
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = rng.range(5, 11) / (0.4 + dens * 0.6);
      const n = this.list.find((n) => !n.on && (dist > 120 || rng.chance(0.3)));
      if (n && dist > 60) {
        n.on = true;
        n.z = viewZ + cam.hz + 3;
        n.speed = rng.range(9, 14) * (n.r.board ? 1.1 : 1);
        const half = this.slope.laneHalf(n.z);
        n.side = (rng.chance(0.5) ? 1 : -1) * half * rng.range(0.35, 0.7);
        n.amp = rng.range(0.6, 1.3);
        n.dodge = 0;
        n.freq = (Math.PI * 2) / (n.speed * rng.range(2.5, 4.5));
        n.phase = rng.range(0, 6.28);
        n.x = this.pathX(n, n.z);
        n.wob = 0;
        n.lx = n.rx = n.x;
        n.lz = n.rz = n.z;
        n.r.root.visible = true;
      }
    }
    for (const n of this.list) {
      if (!n.on) continue;
      // If the avalanche is close behind, they hurry too.
      const v = avZ > n.z - 12 ? Math.max(n.speed, avSpeed + 1.5) : n.speed;
      const want = this.avoid(n, player);
      if (want) n.dodge += (want - n.dodge) * Math.min(1, dt * 2.5);
      else n.dodge *= 1 - Math.min(1, dt * 0.6);
      const nz = n.z + v * dt;
      const nx = this.pathX(n, nz);
      n.dir = Math.atan2(nx - n.x, nz - n.z);
      n.x = nx;
      n.z = nz;
      if (n.z < viewZ - cam.hz - 10 || n.z > viewZ + cam.hz + 30) {
        n.on = false;
        n.r.root.visible = false;
        continue;
      }
      // Tracks: a board cuts one wide groove, skis two thin ones.
      const off = n.r.board ? 0.06 : 0.18;
      const px = Math.cos(n.dir) * off;
      const pz = -Math.sin(n.dir) * off;
      this.field.line(n.lx, n.lz, n.x - px, n.z - pz, 0.75);
      this.field.line(n.rx, n.rz, n.x + px, n.z + pz, 0.75);
      n.lx = n.x - px;
      n.lz = n.z - pz;
      n.rx = n.x + px;
      n.rz = n.z + pz;
      // Bumping into the player: you stumble (or tumble, if flying fast), they wobble and carry on.
      const dx = player.x - n.x;
      const dz = player.z - n.z;
      if (dx * dx + dz * dz < 0.55 && player.state === 'ski' && player.safe <= 0 && !(player.air && player.y > 1.5) && n.wob <= 0) {
        n.wob = 1;
        if (player.speed > 28) player.crash(n.x, n.z, 0.3, 0.3, n.r.board ? 'boarder' : 'skier');
        else {
          player.speed *= 0.6;
          sound('puff', n.x);
        }
      }
      n.wob = Math.max(0, n.wob - dt);
      const { root, fig } = n.r;
      root.rotation.set(0, n.dir, Math.sin(n.wob * 14) * n.wob * 0.4 - Math.sin(n.z * n.freq + n.phase) * 0.2);
      if (n.r.board) {
        bend(fig, 0.2, 0.35);
        arms(fig, -0.3);
        fig.armL.rotation.z = -0.5;
        fig.armR.rotation.z = 0.5;
      } else {
        bend(fig, 0.3, 0.3);
        arms(fig, -0.45 + Math.sin(t * 4 + n.phase) * 0.08);
      }
      cam.place(root, n.x, n.z);
    }
  }
}
