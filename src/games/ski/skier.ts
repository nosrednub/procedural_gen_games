// The player's skier and the calm skiers and snowboarders sharing the slope.
//
// Steering uses a handful of fixed headings, 30 degrees apart: straight down,
// three steps to each side, the last being fully sideways. Gravity pulls along
// the skis by cos(angle), so pointing down is fast, angling across is slower,
// and side-on (cos 90 = 0) glides to a stop.
import * as THREE from 'three';
import { RNG, clamp } from '../../engine/rng';
import { DEG, PixelCamera } from '../../engine/kit';
import { bend, arms } from '../../engine/actors';
import type { Sfx } from '../../engine/world';
import { makeRider, Rider3D } from './props';
import { SnowField, CHUNK, ICE, POWDER } from './snowfield';
import { Slope, SOLID } from './slope';
import type { Puffs } from './fx';

const STEP = 30 * DEG;
/** Downhill pull (m/s^2 along the fall line). */
const G = 15;
/** Air gravity: jumps feel floaty but short. */
const AIR_G = 22;
const TUMBLE = 1.3;

export type SoundFn = (kind: Sfx, x: number) => void;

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
  /** -1/0/1: a steer key being held (lets a stopped, side-on skier side-step). */
  walk = 0;
  air = false;
  state: 'ski' | 'tumble' = 'ski';
  /** Seconds of no-collide after getting up, so you don't re-hit the same tree. */
  safe = 0;
  crashes = 0;
  gates = 0;
  god = false;
  /** What we last tumbled over (for testing). */
  lastHit = '';
  surface = 0;
  private yaw = 0;
  private tumbleT = 0;
  private side = 1;
  private fresh = true;
  private lx = 0;
  private lz = 0;
  private rx = 0;
  private rz = 0;
  private sprayT = 0;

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

  reset(z = 0): void {
    Object.assign(this, { x: 0, z, y: 0, vy: 0, speed: 0, dir: 0, heading: 0, tuck: false, walk: 0, air: false, state: 'ski', safe: 0, crashes: 0, gates: 0 });
    this.yaw = 0;
    this.fresh = true;
    this.pose(0, 0);
    this.show(true);
  }

  /** One notch left (-1) or right (+1). */
  turn(d: number): void {
    if (this.state !== 'ski') return;
    const h = clamp(this.heading + d, -3, 3);
    if (h !== this.heading && this.speed > 2 && !this.air) this.sound('swish', this.x);
    this.heading = h;
  }

  jump(): void {
    if (this.state !== 'ski' || this.air) return;
    this.launch(6.5);
  }

  private launch(vy: number): void {
    this.vy = vy;
    this.air = true;
    this.y = Math.max(this.y, 0.05);
  }

  /** Fall over: lose most of the speed, puff of snow, a dent in the snow. */
  crash(ox: number, oz: number, orx: number, orz: number, what = ''): void {
    if (this.god) return;
    this.lastHit = what;
    this.state = 'tumble';
    this.tumbleT = TUMBLE;
    this.crashes++;
    this.speed *= 0.35;
    this.air = false;
    this.y = 0;
    this.vy = 0;
    // Tumble out to the side of whatever we hit, so we don't get up inside it
    // (or hidden behind it).
    const dx = this.x - ox;
    this.side = dx >= 0 ? 1 : -1;
    if (orx < 3) this.x = ox + this.side * (orx + 0.9);
    else this.z = Math.min(this.z, oz - orz - 0.6); // a building: back off uphill
    this.puffs.burst(this.x, 0.4, this.z, 28, 2.5, 4, Math.sin(this.dir) * this.speed * 0.5, Math.cos(this.dir) * this.speed * 0.5);
    this.field.dent(this.x, this.z, 0.6);
    this.sound('puff', this.x);
  }

  update(dt: number, t: number): void {
    this.safe = Math.max(0, this.safe - dt);
    if (this.state === 'tumble') return this.tumbling(dt, t);

    const target = this.heading * STEP;
    const surf = (this.surface = this.air ? -1 : this.field.surfaceAt(this.x, this.z));
    // Grip: how fast the direction of travel follows the skis. Ice barely grips.
    if (!this.air) this.dir = ease(this.dir, target, surf === ICE ? 1.1 : 10, dt);
    // Drag: tucking cuts it, powder adds lots, ice almost none.
    let k = this.tuck && Math.abs(this.heading) <= 1 ? 0.6 : 0.85;
    if (surf === POWDER) k += 1.5;
    if (surf === ICE) k = 0.45;
    // Skis turned across the direction of travel scrape and brake.
    const skid = Math.abs(Math.sin(target - this.dir));
    let brake = skid * (surf === ICE ? 0.25 : 3);
    if (Math.abs(this.heading) === 3 && surf !== ICE) brake += 1.2;
    const acc = this.air ? -0.1 * this.speed : G * Math.cos(this.dir) - (k + brake) * this.speed;
    this.speed = Math.max(0, this.speed + acc * dt);
    const pz = this.z;
    this.x += Math.sin(this.dir) * this.speed * dt;
    this.z += Math.cos(this.dir) * this.speed * dt;
    // Stopped and side-on? Holding that way side-steps, like walking on skis.
    if (Math.abs(this.heading) === 3 && this.speed < 1 && this.walk === Math.sign(this.heading)) this.x += this.walk * 2.2 * dt;
    this.x = clamp(this.x, -46, 46);

    if (this.air) {
      this.vy -= AIR_G * dt;
      this.y += this.vy * dt;
      if (this.y <= 0) {
        this.y = 0;
        this.air = false;
        this.fresh = true;
        if (this.vy < -5) {
          this.puffs.burst(this.x, 0.1, this.z, 10, 1.5, 2);
          this.sound('snow', this.x);
        }
      }
    }
    this.collide(pz);
    if (this.state !== 'ski') return;

    // Tracks: two grooves, one under each ski, from last frame's spot to this one.
    if (!this.air) {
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
      // Spray: powder flies when carving hard or ploughing through deep snow.
      this.sprayT += dt * (surf === POWDER ? this.speed * 2.5 : brake > 0.8 ? this.speed * 2 : 0);
      while (this.sprayT > 1) {
        this.sprayT -= 1;
        const s = Math.sign(target - this.dir) || 1;
        this.puffs.burst(this.x + Math.cos(this.dir) * s * 0.4, 0.1, this.z, 1, 1, 2.6, Math.cos(this.dir) * s * 2, Math.cos(this.dir) * this.speed * 0.3);
      }
    } else this.fresh = true;
    this.pose(dt, t);
  }

  /** Check everything near us on the slope. */
  private collide(pz: number): void {
    const { x, z } = this;
    for (const c of this.slope.live) {
      if (z < c.z0 - 6 || z > c.z0 + CHUNK + 6) continue;
      for (const it of c.items) {
        const dx = x - it.x;
        const dz = z - it.z;
        if (Math.abs(dx) > it.rx + 1 || Math.abs(dz) > it.rz + 1.5) continue;
        if (SOLID[it.kind]) {
          if (this.safe > 0 || (this.air && this.y > it.h)) continue;
          const ex = dx / (it.rx + 0.32);
          const ez = dz / (it.rz + 0.32);
          if (ex * ex + ez * ez < 1) return this.crash(it.x, it.z, it.rx, it.rz, it.kind);
          continue;
        }
        if (it.hit) continue;
        const d2 = dx * dx + dz * dz;
        switch (it.kind) {
          case 'mound': // a bump: a little hop and a touch slower
            if (!this.air && d2 < it.rx * it.rx) {
              it.hit = true;
              this.launch(2 + this.speed * 0.12);
              this.speed *= 0.96;
              this.puffs.burst(x, 0.3, z, 4, 1, 2);
            }
            break;
          case 'ramp': // kicker: launch into a proper jump
            if (!this.air && Math.abs(dx) < it.rx && Math.abs(dz) < it.rz) {
              it.hit = true;
              this.launch(5 + this.speed * 0.3);
              this.y = 0.6;
              this.sound('swish', x);
            }
            break;
          case 'flag': // brush a slalom pole: it wobbles, you lose a little speed
            if (d2 < 0.6 * 0.6 && !(this.air && this.y > it.h)) {
              it.hit = true;
              it.wob = 1;
              this.speed *= 0.88;
              this.sound('tap', x);
            }
            break;
          case 'gate': // crossed the gate line between its poles: a little chime
            if (pz < it.z && z >= it.z && Math.abs(dx) < it.rx) {
              it.hit = true;
              this.gates++;
              this.sound('chime', x);
            }
            break;
        }
      }
    }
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
      this.speed = Math.max(this.speed, 3);
      this.safe = 1.2;
      this.fresh = true;
    }
    this.pose(dt, t);
  }

  /** Body language: crouch, tuck, lean into turns, arms out in the air, roll when tumbling. */
  private pose(dt: number, t: number): void {
    const { fig, root } = this.r;
    const target = this.heading * STEP;
    this.yaw = ease(this.yaw, this.state === 'tumble' ? this.dir : target, 14, dt);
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
    } else if (this.air) {
      bend(fig, 0.25, 0.55);
      arms(fig, -0.6);
      fig.armL.rotation.z = -0.9;
      fig.armR.rotation.z = 0.9;
    } else if (this.tuck && Math.abs(this.heading) <= 1) {
      bend(fig, 0.95, 0.75);
      arms(fig, -1.25);
    } else {
      bend(fig, 0.3, 0.25 + Math.min(0.15, this.speed * 0.008));
      // A small pole swing in rhythm with speed.
      arms(fig, -0.45 + Math.sin(t * 5) * 0.08 * Math.min(1, this.speed / 10));
      // Lean into the turn: the gap between where the skis point and where we go.
      root.rotation.z = clamp((this.dir - target) * 0.9, -0.45, 0.45);
    }
    // Sink a little into deep powder.
    const sink = this.surface === POWDER && !this.air ? -0.22 : 0;
    this.cam.place(root, this.x, this.z, lift + sink);
    // Blink while invulnerable after a tumble.
    root.visible = this.safe <= 0 || Math.floor(t * 12) % 2 === 0;
    this.syncGhost();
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
        if (it.kind === 'gate' || it.kind === 'flag') continue;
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
      this.timer = rng.range(5, 11) / (0.4 + dens);
      const n = this.list.find((n) => !n.on && (dist > 120 || rng.chance(0.3)));
      if (n && dist > 60) {
        n.on = true;
        n.z = viewZ + cam.hz + 3;
        n.speed = rng.range(7, 11) * (n.r.board ? 1.1 : 1);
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
      // Bumping into the player: you tumble, they wobble and carry on.
      const dx = player.x - n.x;
      const dz = player.z - n.z;
      if (dx * dx + dz * dz < 0.55 && player.state === 'ski' && player.safe <= 0 && !(player.air && player.y > 1.5)) {
        player.crash(n.x, n.z, 0.3, 0.3, n.r.board ? 'boarder' : 'skier');
        n.wob = 1;
        sound('puff', n.x);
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
