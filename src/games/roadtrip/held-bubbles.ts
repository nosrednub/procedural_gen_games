// The bubble wand (held.ts): a ring on a stick, and its pot in the door's pocket. The air coming at the ring swells the
// film in it until it lets go: slowly and big in a light wind, one little one after another in a strong one, and some
// of those burst there. Off the ring they go with the air along the car, wobbling, out and away behind, until each
// bursts: on what the hand has just brushed, on the ground, on the car, in the rain, or when its time is up. When there
// is no more soap on the ring the arm dips it in the pot again.
//
// On the moon there is no air to blow one: they come off by the hand's own motion, freeze at once, and float beside
// the car, which nothing slows them against, glittering, until they shatter.
import * as THREE from 'three';
import { Build, heldGlaze, heldMaterials, rgb, type Uniforms } from './held-mat';
import type { Hum } from './held-sound';
import type { Thing, World } from './held';

const FOOT = -0.044;
/** The ring's middle on the stick (0 is where the hand closes), and how big it is (m). */
const RING = 0.158;
const HOOP = 0.023;
/** The most there are at once; the ring's film is one more. */
export const MANY = 40;
/** How long the soap on the ring lasts in the wind (s). */
const SOAP = 45;
/** A burst (s). */
const BURST = 0.16;
/** Past the last of them (m, along the car). */
const GONE = -9;
/** What can end one. */
type End = 'age' | 'touch' | 'ground' | 'car' | 'rain' | 'ring' | 'room';

const VERT = /* glsl */ `
  // Where it is and how big; its own number, how far it has burst (0 whole), how it is stretched, 1: the film in the ring.
  in vec4 aAt;
  in vec4 aBe;
  uniform vec3 uUp;
  uniform vec3 uSide;
  out vec2 vAt;
  out vec3 vPos;
  flat out vec4 vBe;
  flat out float vR;
  void main() {
    vBe = aBe;
    vR = aAt.w;
    // (Room round it for what flies off as it bursts.)
    vAt = position.xy * 1.6;
    vPos = aAt.xyz;
    if (aBe.w > 0.5) {
      gl_Position = projectionMatrix * modelViewMatrix * vec4(aAt.xyz + (uUp * vAt.y + uSide * vAt.x) * aAt.w, 1.0);
    } else {
      vec4 c = modelViewMatrix * vec4(aAt.xyz, 1.0);
      c.xy += vAt * aAt.w * vec2(1.0 + aBe.z, 1.0 - aBe.z);
      gl_Position = projectionMatrix * c;
    }
  }`;
// Drawn as an illustrator does a bubble: a fine line round it, soap colours in a few hard-edged bands inside that, a
// window's light in it at one side and its echo at the other; and nearly nothing in the middle.
const FRAG = /* glsl */ `
  in vec2 vAt;
  in vec3 vPos;
  flat in vec4 vBe;
  flat in float vR;
  uniform float uT;
  uniform float uIce;
  vec3 soap(float h) {
    h = fract(h) * 4.0;
    return h < 1.0 ? vec3(1.0, 0.52, 0.72) : h < 2.0 ? vec3(1.0, 0.86, 0.42) : h < 3.0 ? vec3(0.42, 0.92, 0.82) : vec3(0.56, 0.6, 1.0);
  }
  void main() {
    float r = length(vAt);
    float px = max(fwidth(r), 1e-4);
    float ang = atan(vAt.y, vAt.x);
    float seed = vBe.x, burst = vBe.y;
    vec3 light = max(lightAt(vPos, vec3(0.0, 0.4, 0.9), 1.0), vec3(0.36, 0.4, 0.5));
    if (burst > 0.0) {
      // Bits of its edge flying out, shorter and shorter.
      float n = 7.0;
      float k = abs(fract(ang / 6.2831853 * n + seed) - 0.5) * 2.0;
      float at = 1.0 + 0.45 * burst;
      float on = clamp((0.075 * (1.0 - burst) + px * 0.6 - abs(r - at)) / px + 0.5, 0.0, 1.0) * step(k, 0.55 - 0.3 * burst);
      if (on < 0.01) discard;
      lay(vPos, mix(vec3(1.0), soap(k * 0.5 + seed), 0.35 * (1.0 - uIce)) * light, on * (1.0 - burst * burst));
      return;
    }
    if (r > 1.0 + px) discard;
    float edge = clamp((1.0 - r) / px + 0.5, 0.0, 1.0);
    vec3 pen = inkOn(1.0) * paintLight(openAt(vPos), 0.0);
    if (vBe.w > 0.5) {
      // The film in the ring: thin bands sliding down it.
      float b = vAt.y * 1.3 + 0.22 * sin(vAt.x * 3.0 + uT * 1.3) - uT * 0.22 + seed;
      float shine = step(0.62, fract(vAt.x * 0.7 + vAt.y * 0.7 + 0.2)) * step(0.0, 0.8 - r);
      lay(vPos, mix(soap(b), vec3(1.0), 0.35 + 0.5 * shine) * light, edge * (0.30 + 0.2 * shine));
      return;
    }
    // (The rings of colour drift round it as it turns.)
    float h = r * 1.9 + 0.16 * sin(ang * 2.0 + seed * 40.0 + uT * 1.7) + vAt.y * 0.35 + seed + uT * 0.12;
    float in1 = clamp((r - 0.6 - 0.07 * sin(ang * 3.0 + seed * 20.0 + uT)) / px + 0.5, 0.0, 1.0);
    float in2 = clamp((r - 0.8) / px + 0.5, 0.0, 1.0);
    vec3 col = mix(vec3(1.0), soap(h), 0.75);
    float a = 0.1 + 0.32 * in1 + 0.28 * in2;
    // The window in it: a bent pane with its bar, up on the sun's side; and below, across from it, its echo.
    float g = ang - 2.2;
    float pane = step(abs(g), 0.42) * step(abs(r - 0.68), 0.115) * step(0.05, abs(g)) * step(0.018, abs(r - 0.68));
    float echo = step(abs(ang + 0.95), 0.3) * step(abs(r - 0.78), 0.045);
    float lit = max(pane, echo * 0.8) * step(vR * 0.06, 1.0);
    if (uIce > 0.0) {
      // Frost: ferns from the rim to the middle, and points that catch the sun one after another.
      float fern = abs(fract(ang / 6.2831853 * 6.0 + seed) - 0.5);
      float twig = step(abs(fract(r * 6.0 + fern * 3.0) - 0.5), 0.2) * step(fern, 0.34);
      float ice = max(step(fern, 0.035 / max(r, 0.2)), twig);
      col = mix(col, vec3(0.86, 0.95, 1.0), 0.75 * uIce);
      a = mix(a, 0.24 + 0.42 * ice, uIce);
      vec2 cell = floor(vAt * 4.0);
      float who = fract(sin(dot(cell, vec2(12.9898, 78.233)) + seed * 91.0) * 43758.5453);
      vec2 q = abs(fract(vAt * 4.0) - 0.5);
      float glint = step(0.93, sin(uT * 2.4 + who * 6.2831853)) * step(q.x * q.y, 0.006) * step(max(q.x, q.y), 0.42);
      lit = max(lit * (1.0 - 0.5 * uIce), glint * uIce);
    }
    col = mix(col, vec3(1.0), lit) * light * mix(1.0, 1.15, lit);
    a = max(a, 0.93 * lit);
    float line = clamp(uInk.z * 0.62 + 0.5 - (1.0 - r) / px, 0.0, 1.0);
    // (In the dark the line round it would not be seen: there it is a pale one.)
    vec3 rim = mix(pen, light * vec3(0.8, 0.9, 1.0), 0.12 + 0.8 * uNight);
    col = mix(col, rim, line);
    a = max(a, line * 0.85);
    lay(vPos, col, a * edge);
  }`;

export class Bubbles implements Thing {
  readonly mesh: THREE.Mesh;
  readonly loose: THREE.Mesh;
  /** The pot: it stays in the pocket. */
  readonly stays: THREE.Mesh;
  /** Ring down in it, the handle out. */
  readonly stands = new THREE.Matrix4().makeRotationX(Math.PI).setPosition(0, 0.012 + RING + HOOP, 0);
  readonly hum: Hum = { level: 0, pitch: 1100, beat: 3 };
  readonly bounds = [new THREE.Vector3(0, RING + HOOP, 0), new THREE.Vector3(0, RING, HOOP), new THREE.Vector3(0, RING, -HOOP), new THREE.Vector3(0, FOOT, 0)];
  private g: Uniforms;
  private at: THREE.InstancedBufferAttribute;
  private be: THREE.InstancedBufferAttribute;
  private geo: THREE.InstancedBufferGeometry;
  /** Each bubble: x y z, its way (m/s), its size and age; how long it has, and since it burst; its number, and how much it wobbles still. Size 0: none. */
  private b = new Float64Array((MANY + 1) * 12);
  /** What is on the ring: how much soap (0..1), how far the next has swelled (0..1) and how big it will be, and how long till there is a film again. */
  private soap = 1;
  private swell = 0;
  private size = 0.02;
  private bare = 0;
  private wind = 0;
  private clicked = 0;
  private flicked = 0;
  /** What the hand has brushed goes on back along the car, and through them. */
  private front = GONE;
  private thorn = 1;
  private lot = 7;
  private t = 0;
  readonly ends: Record<End, number> = { age: 0, touch: 0, ground: 0, car: 0, rain: 0, ring: 0, room: 0 };
  made = 0;

  constructor(shared: Uniforms, colours: number[]) {
    const [c0, c1, c2] = colours.map(rgb);
    const at = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);
    const b = new Build();
    const neck = RING - HOOP;
    b.add(new THREE.CylinderGeometry(0.0042, 0.0046, neck - FOOT, 10), c0, { at: at(0, (neck + FOOT) / 2, 0), shine: 0.6 });
    b.add(new THREE.SphereGeometry(0.0066, 12, 8), c0, { at: at(0, neck - 0.002, 0) });
    b.add(new THREE.TorusGeometry(HOOP, 0.0031, 8, 28).rotateY(Math.PI / 2), c0, { at: at(0, RING, 0), shine: 0.6 });
    const mats = heldMaterials(shared);
    this.mesh = new THREE.Mesh(b.done(), mats);
    mats[0].uniforms.uCar.value = this.mesh.matrix;

    const p = new Build();
    // (An open one: the wand stands in it ring down, its handle out.)
    p.add(new THREE.CylinderGeometry(0.031, 0.029, 0.09, 24), c1, { at: at(0, 0.04, 0), shine: 0.7 });
    p.add(new THREE.CylinderGeometry(0.0325, 0.0315, 0.042, 24), c2, { at: at(0, 0.036, 0) });
    p.add(new THREE.TorusGeometry(0.0305, 0.0034, 8, 28).rotateX(Math.PI / 2), c1, { at: at(0, 0.085, 0) });
    p.add(new THREE.CylinderGeometry(0.0285, 0.0285, 0.002, 24), rgb(0xcfeaf2), { at: at(0, 0.0855, 0), shine: 0.9 });
    const pm = heldMaterials(shared);
    this.stays = new THREE.Mesh(p.done(), pm);
    pm[0].uniforms.uCar.value = this.stays.matrix;

    const g = (this.geo = new THREE.InstancedBufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.at = new THREE.InstancedBufferAttribute(new Float32Array((MANY + 2) * 4), 4);
    this.be = new THREE.InstancedBufferAttribute(new Float32Array((MANY + 2) * 4), 4);
    this.at.setUsage(THREE.DynamicDrawUsage);
    this.be.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aAt', this.at);
    g.setAttribute('aBe', this.be);
    g.instanceCount = 0;
    const mat = heldGlaze(shared, VERT, FRAG, { uUp: { value: new THREE.Vector3() }, uSide: { value: new THREE.Vector3() }, uT: { value: 0 }, uIce: { value: 0 } });
    this.g = mat.uniforms;
    this.loose = new THREE.Mesh(g, mat);
    this.loose.renderOrder = 1;
  }
  /** The same lots drawn whatever the picture's pace. */
  private rnd(): number {
    this.lot = (Math.imul(this.lot, 1103515245) + 12345) & 0x7fffffff;
    return this.lot / 0x80000000;
  }

  reset(W: World): void {
    this.swell = this.bare = 0;
    this.clicked = W.tick;
    this.flicked = W.flick;
  }
  /** None in the air (a ride begins). */
  clear(): void {
    this.b.fill(0);
    this.made = 0;
    for (const k of Object.keys(this.ends) as End[]) this.ends[k] = 0;
    this.soap = 1;
    this.front = GONE;
  }
  /** Out of soap: to be dipped. */
  get dry(): boolean {
    return this.soap <= 0;
  }
  dip(W: World): void {
    this.soap = 1;
    this.swell = this.bare = 0;
    W.snap('dip', 1);
  }
  /** Any still in the air (they go on after the wand is put away). */
  get left(): boolean {
    for (let k = 0; k < MANY * 12; k += 12) if (this.b[k + 6] > 0) return true;
    return false;
  }

  private a = new THREE.Vector3();
  private here = new THREE.Vector3();
  step(h: number, W: World): void {
    const at = W.point(0, RING, 0);
    const x = at.x, y = at.y, z = at.z;
    W.airAt(at, this.a);
    const none = W.thick <= 0;
    // How hard it blows through the ring. (On the moon it is the hand's own motion that takes the film off it.)
    let U = Math.abs(this.a.x * W.ax.x + this.a.y * W.ax.y + this.a.z * W.ax.z);
    if (none) {
      this.wind *= Math.exp(-h * 1.5);
      this.wind = Math.min(4, this.wind + 9 * (W.flick - this.flicked));
      U = 0.55 + this.wind + 1.5 * W.vel.length();
    }
    this.flicked = W.flick;
    if (W.thick > 4) U *= 1.6;
    if (W.tick !== this.clicked) {
      this.clicked = W.tick;
      if (W.touch !== 'puff') {
        this.front = x + 0.1;
        // (Along a hedge there is a leaf every moment: some of them get by, or there would be none.)
        this.thorn = W.touch === 'leaf' ? 0.3 : 0.85;
        // (What the hand brushes takes the film off the ring as well.)
        if (this.swell > 0.15 && this.rnd() < this.thorn) this.off(W, x, y, z, 'touch');
      }
    }
    this.bare -= h;
    const blows = U > (none ? 0.5 : 1.1) && this.soap > 0;
    if (this.bare > 0 || this.soap <= 0) this.swell = 0;
    else if (blows) {
      if (this.swell <= 0) this.size = Math.max(0.015, (0.052 - 0.0017 * Math.min(U, 17)) * (0.72 + 0.5 * this.rnd()));
      this.soap = Math.max(0, this.soap - h / SOAP);
      this.swell += (h * U) / 2.4;
      // (Too hard a wind bursts many of them where they are.)
      if (this.swell > 0.75 && this.rnd() < h * 0.5 * Math.max(0, U - 17.5)) this.off(W, x, y, z, 'ring');
      else if (this.swell >= 1) this.off(W, x, y, z);
    } else this.swell = Math.max(0, this.swell - h * 1.5);
    this.fly(h, W);
  }
  /** The one on the ring lets go; or bursts there (`end`). */
  private off(W: World, x: number, y: number, z: number, end?: End): void {
    const { b } = this;
    let k = -1, old = 0;
    for (let i = 0; i < MANY * 12; i += 12) {
      if (b[i + 6] <= 0) {
        k = i;
        break;
      }
      if (b[i + 7] / b[i + 8] > b[old + 7] / b[old + 8]) old = i;
    }
    // (No room: the oldest makes way.)
    if (k < 0) {
      if (b[old + 9] <= 0) this.ends.room++;
      k = old;
    }
    this.made++;
    const r = this.size * Math.cbrt(Math.min(1, this.swell));
    const s = this.behind(W) * r * 0.9;
    b[k] = x + W.ax.x * s;
    b[k + 1] = y + W.ax.y * s;
    b[k + 2] = z + W.ax.z * s;
    b[k + 3] = W.vel.x + W.ax.x * Math.sign(s) * 0.4;
    b[k + 4] = W.vel.y + W.ax.y * Math.sign(s) * 0.4;
    b[k + 5] = W.vel.z + W.ax.z * Math.sign(s) * 0.4;
    b[k + 6] = r;
    b[k + 7] = 0;
    b[k + 8] = (1.6 + 3.4 * this.rnd()) * (W.thick > 0 ? 1 : 1.8) * (0.7 + 14 * r);
    b[k + 9] = 0;
    b[k + 10] = this.rnd();
    b[k + 11] = 1;
    this.swell = 0;
    this.bare = 0.05;
    if (end) {
      this.bare = 0.22;
      this.pop(k, end, W);
    }
  }
  /** Which side of the ring the wind swells it out of: +1 the way it faces. */
  private behind(W: World): number {
    return W.thick > 0 && this.a.x * W.ax.x + this.a.y * W.ax.y + this.a.z * W.ax.z > 0 ? 1 : -1;
  }
  private pop(k: number, end: End, W: World): void {
    const { b } = this;
    if (b[k + 9] > 0) return;
    b[k + 9] = 1e-6;
    this.ends[end]++;
    // (Heard only near by, and not each of a stream of them.)
    const near = 1 - Math.hypot(b[k] + 0.5, b[k + 1] - 1.2, b[k + 2] - 0.5) / 2.2;
    if (near > 0) W.snap('pop', near * (end === 'ring' ? 0.35 : 0.8));
  }
  /** Those in the air. */
  fly(h: number, W: World): void {
    const { b, a } = this;
    this.t += h;
    const sea = W.thick > 4, none = W.thick <= 0;
    const was = this.front;
    if (this.front > GONE) this.front -= Math.max(2, W.speed) * h;
    for (let k = 0; k < MANY * 12; k += 12) {
      const r = b[k + 6];
      if (r <= 0) continue;
      if (b[k + 9] > 0) {
        b[k + 9] += h / BURST;
        if (b[k + 9] >= 1) b[k + 6] = 0;
        continue;
      }
      const age = (b[k + 7] += h);
      const f = b[k + 10] * 6.2832;
      const z = b[k + 2];
      if (none) {
        // Nothing carries them on and nothing holds them back: they float beside the car, and sink a very little.
        b[k + 4] -= 0.035 * h;
      } else {
        // (In the window's opening the air is drawn out past the glass, and they go with it.)
        const mouth = Math.max(0, Math.min(1, (z - W.plane + 0.3) / 0.15)) * Math.max(0, 1 - Math.max(0, z - W.plane) / 0.25);
        W.windAt(this.here.set(b[k], b[k + 1], mouth > 0 ? Math.max(z, W.plane + 0.03) : z), a);
        // Close along its side the car draws the air with it: they go off behind it slowly enough to be watched, outward
        // and curling round one another. (Out in the wind itself one would be gone before it was seen.)
        const u = Math.abs(a.x);
        const slip = a.x < 0 ? -(0.6 * Math.min(u, 1) + 0.028 * Math.max(0, u - 1)) : a.x;
        const t = this.t;
        const free = Math.min(1, u / 5);
        const x = slip * (0.75 + 0.5 * b[k + 10]);
        const y = sea ? 0.55 + 4 * r : 0.1 * a.y + (0.42 * Math.sin(t * 2.1 + f) + 0.3 * Math.sin(b[k] * 3.1 + f * 0.3)) * (0.3 + 0.7 * free) + 0.1 * free * Math.exp(-age * 1.4) - 0.09 - 0.05 * age;
        const zz = 0.12 * a.z + (0.3 + 0.15 * Math.sin(f * 3)) * free + 0.22 * Math.sin(t * 1.7 + f * 2) * (0.3 + 0.7 * free) * (1 - 0.8 * mouth) + 0.6 * free * mouth;
        const c = 1 - Math.exp(-h / (sea ? 0.35 : 0.1 + 5 * r));
        b[k + 3] += (x - b[k + 3]) * c;
        b[k + 4] += (y - b[k + 4]) * c;
        b[k + 5] += (zz - b[k + 5]) * c;
      }
      b[k] += b[k + 3] * h;
      b[k + 1] += b[k + 4] * h;
      b[k + 2] += b[k + 5] * h;
      b[k + 11] *= Math.exp(-h * 1.1);
      const x = b[k], y = b[k + 1];
      if (age > b[k + 8]) this.pop(k, 'age', W);
      else if (this.front > GONE && x > this.front && x <= was && z > 0.8 && this.rnd() < this.thorn) this.pop(k, 'touch', W);
      else if (y < r) this.pop(k, 'ground', W);
      else if (W.blocks(x, y, z, b[k + 2], r)) this.pop(k, 'car', W);
      else if (W.wet > 0.25 && !sea && !none && this.rnd() < h * 1.6 * W.wet) this.pop(k, 'rain', W);
    }
  }

  draw(W: World, held = true): void {
    const { b } = this;
    let n = 0;
    for (let k = 0; k < MANY * 12; k += 12)
      if (b[k + 6] > 0) this.put(n++, b[k], b[k + 1], b[k + 2], b[k + 6], b[k + 10], Math.min(1, b[k + 9]), (0.17 * b[k + 11] + 0.025) * Math.sin(b[k + 7] * (9 + 0.12 / b[k + 6]) + 1), 0);
    if (held && this.soap > 0 && this.bare <= 0) {
      const at = W.point(0, RING, 0);
      const x = at.x, y = at.y, z = at.z;
      this.put(n++, x, y, z, HOOP, 0.3, 0, 0, 1);
      if (this.swell > 0.02) {
        const r = this.size * Math.cbrt(this.swell);
        const s = this.behind(W) * r * 0.9;
        this.put(n++, x + W.ax.x * s, y + W.ax.y * s, z + W.ax.z * s, r, 0.37, 0, 0.06 * Math.sin(this.t * 31), 0);
      }
    }
    this.geo.instanceCount = n;
    this.at.needsUpdate = this.be.needsUpdate = true;
    (this.g.uUp.value as THREE.Vector3).copy(W.up);
    (this.g.uSide.value as THREE.Vector3).copy(W.side);
    this.g.uT.value = this.t % 1000;
    this.g.uIce.value = W.thick > 0 ? 0 : 1;
    this.hum.level = held && W.thick > 0 ? 0.12 * Math.min(1, W.speed / 17) : 0;
  }
  /** One round thing for the card to draw. */
  private put(n: number, x: number, y: number, z: number, r: number, seed: number, burst: number, stretch: number, film: number): void {
    const A = this.at.array as Float32Array;
    const B = this.be.array as Float32Array;
    const o = n * 4;
    (A[o] = x), (A[o + 1] = y), (A[o + 2] = z), (A[o + 3] = r);
    (B[o] = seed), (B[o + 1] = burst), (B[o + 2] = stretch), (B[o + 3] = film);
  }
  /** Testing. */
  get state() {
    const each: number[][] = [];
    for (let k = 0; k < MANY * 12; k += 12) if (this.b[k + 6] > 0) each.push(Array.from(this.b.subarray(k, k + 10)));
    return { soap: this.soap, swell: this.swell, size: this.size, made: this.made, ends: { ...this.ends }, each };
  }
  dispose(): void {}
}
