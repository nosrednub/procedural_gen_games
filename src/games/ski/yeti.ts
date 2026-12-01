// The yeti: our own big, shaggy, blue-grey snow beast. It only turns up when
// you're doing too well (far down the mountain, or showing off). It is faster
// than you on a straight, but it turns badly and never looks where it's going:
// lead it through trees, past a lodge or across ice and it crashes, sits dazed
// under a ring of stars, and falls behind. A snowman or a picnic will distract
// it completely. If it catches you it just scoops you up in a big snowy hug.
// Each time it gives up it comes back later a little smarter.
import * as THREE from 'three';
import { RNG, clamp } from '../../engine/rng';
import { box, PixelCamera } from '../../engine/kit';
import { CHUNK, ICE, SnowField } from './snowfield';
import { Slope, SOLID, Item } from './slope';
import type { Puffs } from './fx';

export type YetiEvent = 'appear' | 'wall' | 'tree' | 'picnic' | 'slip' | 'gone' | 'caught' | 'thump';
type State = 'away' | 'coming' | 'chase' | 'dazed' | 'distracted' | 'leaving' | 'hug' | 'carry';

export class Yeti {
  state: State = 'away';
  x = 0;
  z = 0;
  vx = 0;
  /** Forward speed. */
  speed = 0;
  /** Each visit it gets a little smarter. */
  level = 0;
  /** Distance (m) of the next visit. */
  nextAt = 2500;
  private timer = 0;
  private setbacks = 0;
  private grace = 0;
  private stepT = 0;
  private root = new THREE.Group();
  private body = new THREE.Group();
  private legs: THREE.Object3D[] = [];
  private arms: THREE.Object3D[] = [];
  private stars = new THREE.Group();
  /** What it holds while snacking: a snowman's head, or the picnic basket. */
  private heldHead!: THREE.Object3D;
  private heldFood!: THREE.Object3D;
  private snack: Item | null = null;
  private snackT = 0;
  private yaw = 0;
  private destX = 0;
  private destZ = -1e9;
  private cave = false;
  /** While it has the skier: where the skier is held. */
  carrying = false;
  carryX = 0;
  carryY = 0;
  carryZ = 0;

  constructor(scene: THREE.Scene, private rng: RNG, private cam: PixelCamera, private slope: Slope, private field: SnowField, private puffs: Puffs) {
    const FUR = 0x93a4ba;
    const LIGHT = 0xbccadb;
    const b = this.body;
    b.position.y = 1.0;
    this.root.add(b);
    box(1.7, 1.9, 1.3, FUR, 0, 0, 0, b);
    box(1.2, 1.2, 0.2, LIGHT, 0, 0.3, 0.6, b); // a paler belly
    // Shaggy tufts all over.
    for (let i = 0; i < 12; i++) box(0.4, 0.35, 0.4, i % 2 ? LIGHT : FUR, rng.range(-0.85, 0.85), rng.range(0.2, 1.8), rng.range(-0.65, 0.65), b);
    const head = new THREE.Group();
    head.position.y = 1.9;
    b.add(head);
    box(1.15, 1.0, 1.05, LIGHT, 0, 0, 0, head);
    box(0.8, 0.6, 0.12, 0x4f607a, 0, 0.15, 0.5, head); // face
    for (const s of [-1, 1]) {
      box(0.18, 0.18, 0.06, 0xffffff, s * 0.2, 0.45, 0.57, head);
      box(0.08, 0.08, 0.04, 0x1a1a24, s * 0.2, 0.48, 0.61, head);
    }
    box(0.36, 0.08, 0.05, 0x1a1a24, 0, 0.22, 0.57, head); // a goofy grin
    box(0.5, 0.3, 0.5, FUR, 0, 1.0, -0.05, head); // tuft on top
    for (const s of [-1, 1]) {
      const arm = new THREE.Group();
      arm.position.set(s * 1.05, 1.7, 0);
      box(0.5, 1.7, 0.5, FUR, 0, -1.7, 0, arm);
      box(0.6, 0.4, 0.6, LIGHT, 0, -2.05, 0.05, arm);
      if (s < 0) {
        this.heldHead = box(0.55, 0.55, 0.55, 0xeef2ff, 0, -2.6, 0.2, arm);
        this.heldFood = box(0.6, 0.4, 0.4, 0x9a6a3a, 0, -2.5, 0.2, arm);
        this.heldHead.visible = this.heldFood.visible = false;
      }
      b.add(arm);
      this.arms.push(arm);
      const leg = new THREE.Group();
      leg.position.set(s * 0.5, 1.0, 0);
      box(0.6, 1.0, 0.6, FUR, 0, -1.0, 0, leg);
      box(0.75, 0.25, 1.0, LIGHT, 0, -1.0, 0.15, leg);
      this.root.add(leg);
      this.legs.push(leg);
    }
    // Dazed stars.
    for (let i = 0; i < 4; i++) box(0.22, 0.22, 0.22, 0xffe060, Math.cos(i * 1.57) * 0.9, 0, Math.sin(i * 1.57) * 0.9, this.stars);
    this.stars.position.y = 4.4;
    this.root.add(this.stars);
    this.root.scale.setScalar(1.15);
    this.root.visible = false;
    scene.add(this.root);
  }

  reset(): void {
    this.carrying = false;
    this.snack = null;
    this.heldHead.visible = this.heldFood.visible = false;
    this.state = 'away';
    this.level = 0;
    this.nextAt = 2500;
    this.root.visible = false;
  }

  /** Is it out on the slope? */
  get active(): boolean {
    return this.state !== 'away';
  }

  /**
   * Call it now. It walks out of its cave if one is loaded just uphill, otherwise
   * out of the tree line (on whichever side, tracks and all) beyond the top of the screen.
   */
  summon(px: number, pz: number): void {
    if (this.state !== 'away') return;
    this.state = 'coming';
    this.carrying = false;
    this.heldHead.visible = this.heldFood.visible = false;
    this.snack = null;
    let from: Item | null = null;
    for (const c of this.slope.live) for (const it of c.items) if (it.kind === 'cave' && it.z < pz - 20 && !this.cam.sees(it.x, it.z, 2)) from = it;
    if (from) {
      this.x = from.x;
      this.z = from.z + from.rz * 0.5;
    } else {
      const side = this.rng.chance(0.5) ? 1 : -1;
      this.x = side * Math.max(this.cam.hx + 5, 40);
      this.z = pz - 46;
    }
    this.vx = 0;
    this.speed = 20;
    this.setbacks = 0;
    this.yaw = 0;
    this.root.visible = true;
  }

  /** Pick where it goes when it leaves or carries someone off: a loaded cave uphill, else the tree line. */
  private pickDest(): void {
    this.cave = false;
    this.destX = (this.x >= 0 ? 1 : -1) * Math.max(this.cam.hx + 6, 44);
    this.destZ = -1e9;
    for (const c of this.slope.live)
      for (const it of c.items)
        if (it.kind === 'cave' && it.z < this.z - 5) {
          this.cave = true;
          this.destX = it.x;
          this.destZ = it.z + it.rz * 0.6;
        }
  }

  /** Trudge uphill toward the cave or the tree line. Returns true once it is out of sight (or inside the cave). */
  private walkOff(dt: number, v: number): boolean {
    this.vx = clamp((this.destX - this.x) * 0.35, -3.2, 3.2);
    this.x += this.vx * dt;
    this.z -= v * dt;
    return this.cave ? this.z < this.destZ : !this.cam.sees(this.x, this.z, 7);
  }

  update(dt: number, t: number, px: number, pz: number, py: number, pspeed: number, metres: number, cruise: number, ev: (e: YetiEvent, x: number) => void): void {
    if (this.state === 'away') {
      if (metres >= this.nextAt) {
        this.summon(px, pz);
        ev('appear', this.x);
      }
      return;
    }
    this.timer -= dt;
    this.grace = Math.max(0, this.grace - dt);
    const gap = pz - this.z;
    const L = this.level;
    let run = false;
    switch (this.state) {
      case 'coming':
      case 'chase': {
        if (this.state === 'coming' && gap < 26) this.state = 'chase';
        // Faster than you on the straight...
        const top = Math.max(cruise * 1.08, pspeed + 2.5) + L * 0.8 + (this.state === 'coming' ? 5 : 0);
        // ...but it steers late and hard, and slows down when it does.
        const maxLat = 7 + L * 1.5;
        const want = clamp((px - this.x) * 1.4, -maxLat, maxLat);
        const onIce = this.field.surfaceAt(this.x, this.z) === ICE;
        this.vx += clamp(want - this.vx, -1, 1) * (onIce ? 0.5 : 5 + L * 2) * dt;
        this.speed += (top * (1 - 0.45 * Math.abs(this.vx) / maxLat) * (onIce ? 0.6 : 1) - this.speed) * Math.min(1, dt * 1.5);
        if (onIce && Math.abs(this.vx) > 3 && this.grace <= 0 && this.rng.chance(dt * 1.5)) {
          this.daze(1.6);
          ev('slip', this.x);
          this.grace = 2;
        }
        this.x += this.vx * dt;
        this.z += this.speed * dt;
        run = true;
        if (this.state === 'chase') this.bump(ev); // off screen it barrels through everything
        if (this.state === 'chase' && gap < 1.6 && py < 2.5) {
          this.state = 'hug';
          this.timer = 0.7;
          this.carrying = true;
          this.snack = null;
          ev('caught', this.x);
        }
        if (gap > 160) this.leave(metres, ev);
        break;
      }
      case 'dazed':
      case 'distracted':
        this.speed *= Math.exp(-4 * dt);
        this.z += this.speed * dt;
        if (this.state === 'distracted') this.eat(dt);
        if (this.timer <= 0) {
          // Back on its feet: it gives up after enough setbacks (more, each visit), or if you're long gone.
          this.setbacks++;
          this.grace = 1.2;
          if (this.setbacks >= 3 + this.level || gap > 220) this.leave(metres, ev);
          else this.state = gap > 26 ? 'coming' : 'chase';
        }
        break;
      case 'leaving':
        // Trudges back to its cave, or into the tree line, and out of sight.
        run = true;
        if (this.walkOff(dt, 4) || gap > 160) {
          this.state = 'away';
          this.root.visible = false;
          this.heldHead.visible = this.heldFood.visible = false;
        }
        break;
      case 'hug':
        // Scoops the skier up and swings them overhead.
        this.x += (px - this.x) * Math.min(1, dt * 6);
        this.z += (pz - 0.8 - this.z) * Math.min(1, dt * 6);
        this.carryAt(1 - Math.max(0, this.timer) / 0.7);
        if (this.timer <= 0) {
          this.state = 'carry';
          this.pickDest();
        }
        break;
      case 'carry':
        run = true;
        this.carryAt(1);
        if (this.walkOff(dt, 3.4)) {
          this.carrying = false;
          this.state = 'away';
          this.root.visible = false;
        }
        break;
    }
    // Big soft footsteps you can hear before you see it.
    this.stepT -= dt;
    if (run && this.stepT <= 0) {
      this.stepT = 0.42;
      ev('thump', this.x);
      this.puffs.burst(this.x, 0.2, this.z, 3, 1.2, 1.5);
      this.field.dent(this.x, this.z, 0.45);
    }
    this.pose(t, run, dt);
  }

  /** Where the skier is held: lifted from the ground (k = 0) to overhead (k = 1). */
  private carryAt(k: number): void {
    const e = k * k * (3 - 2 * k);
    this.carryX = this.x;
    this.carryZ = this.z - 0.2 * e;
    this.carryY = 0.4 + 5.0 * e;
  }

  /** The snack: it reaches out, takes the food (or pulls the snowman's head off) and munches. */
  private eat(dt: number): void {
    const it = this.snack;
    if (!it?.obj || (it.kind !== 'snowman' && it.kind !== 'picnic')) {
      this.snack = null; // its chunk went away and the item was recycled
      return;
    }
    this.snackT += dt;
    if (this.snackT > 0.9 && !(this.heldHead.visible || this.heldFood.visible)) {
      if (it.kind === 'snowman') {
        // The head comes off; a headless snowman stays standing.
        const head = it.obj.userData.head as THREE.Object3D;
        head.visible = false;
        it.sub = 2;
        this.heldHead.visible = true;
        this.heldHead.scale.setScalar(1);
      } else {
        for (const f of (it.obj.userData.food ?? []) as THREE.Object3D[]) f.visible = false;
        it.b = 1;
        this.heldFood.visible = true;
      }
    }
    // Munching: the head shrinks away bite by bite (the basket is carried off).
    if (this.heldHead.visible) this.heldHead.scale.setScalar(Math.max(0.05, 1 - Math.max(0, this.snackT - 1.4) / 1.8));
    if (this.heldHead.visible && this.snackT > 3.2) this.heldHead.visible = false;
  }

  /** Did it run into something? Solid things daze it; snowmen and picnics distract it. */
  private bump(ev: (e: YetiEvent, x: number) => void): void {
    if (this.grace > 0) return;
    for (const c of this.slope.live) {
      if (this.z < c.z0 - 8 || this.z > c.z0 + CHUNK + 8) continue;
      for (const it of c.items) {
        const dx = this.x - it.x;
        const dz = this.z - it.z;
        if (Math.abs(dz) > it.rz + 9) continue;
        if (((it.kind === 'snowman' && it.sub === 0) || (it.kind === 'picnic' && it.b === 0)) && dx * dx + dz * dz < 64) {
          this.state = 'distracted';
          this.timer = 3.4;
          this.snack = it;
          this.snackT = 0;
          this.x = it.x + (dx > 0 ? 1.8 : -1.8);
          this.z = it.z - 0.6;
          this.slope.startle(it, this.x);
          ev('picnic', this.x);
          return;
        }
        if (!SOLID[it.kind] || it.kind === 'gap') continue;
        // Each visit it learns to barge past bigger trees (but never buildings or rock bands).
        if ((it.kind === 'pine' || it.kind === 'bare') && it.rx < 0.35 + 0.2 * this.level) continue;
        const ex = dx / (it.rx + 0.9);
        const ez = dz / (it.rz + 0.9);
        if (ex * ex + ez * ez < 1) {
          const building = it.kind === 'lodge' || it.kind === 'hut' || it.kind === 'wall' || it.kind === 'pylon';
          this.daze(building ? 4.5 : 2.6);
          this.z = Math.min(this.z, it.z - it.rz - 1);
          this.puffs.burst(this.x, 1.5, this.z, 24, 3, 4);
          ev(building ? 'wall' : 'tree', this.x);
          return;
        }
      }
    }
  }

  private daze(s: number): void {
    this.state = 'dazed';
    this.timer = s;
  }

  private leave(metres: number, ev: (e: YetiEvent, x: number) => void): void {
    this.state = 'leaving';
    this.pickDest();
    this.level++;
    this.nextAt = metres + 1400 + this.rng.range(0, 900);
    ev('gone', this.x);
  }

  private pose(t: number, run: boolean, dt: number): void {
    const sit = this.state === 'dazed' || this.state === 'distracted';
    const ph = t * 9;
    this.legs.forEach((l, i) => (l.rotation.x = sit ? -1.4 : run ? Math.sin(ph + i * Math.PI) * 0.8 : 0));
    this.arms.forEach((a, i) => {
      if (this.state === 'hug' || this.state === 'carry') a.rotation.x = -3 + (this.state === 'hug' ? Math.max(0, this.timer) / 0.7 * 1.5 : Math.sin(ph * 0.5) * 0.1);
      else if (this.state === 'distracted') a.rotation.x = -1.2 + Math.sin(t * 6 + i) * 0.4;
      else a.rotation.x = run ? -Math.sin(ph + i * Math.PI) * 0.9 : 0;
      a.rotation.z = (i ? -1 : 1) * (run ? 0.4 : 0.15);
    });
    this.body.position.y = sit ? 0.2 : 1.0 + (run ? Math.abs(Math.sin(ph)) * 0.25 : 0);
    this.body.rotation.z = this.state === 'dazed' ? Math.sin(t * 4) * 0.15 : this.state === 'leaving' || this.state === 'carry' ? 0 : -this.vx * 0.03;
    this.stars.visible = this.state === 'dazed';
    this.stars.rotation.y = t * 4;
    this.stars.position.y = sit ? 3.6 : 4.4;
    // Turns round (smoothly) to walk uphill when it leaves or carries someone off.
    const up = this.state === 'leaving' || this.state === 'carry';
    const want = up ? Math.PI - Math.atan2(this.vx, 3.4) : Math.atan2(this.vx, Math.max(4, this.speed));
    let d = want - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * Math.min(1, dt * 5);
    this.root.rotation.y = this.yaw;
    this.cam.place(this.root, this.x, this.z);
  }
}
