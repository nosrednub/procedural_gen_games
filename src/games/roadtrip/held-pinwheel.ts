// The pinwheel (held.ts): a square of paper cut to its corners, one half of each corner brought to the middle and
// pinned to a stick. The air that comes at its face turns it; it has a weight, so it spins up and coasts, and one
// vane a little heavier than the rest (the glue), so when the air is gone it rocks to a stop with that one down.
import * as THREE from 'three';
import { Build, heldGlaze, heldMaterials, rgb, type Uniforms } from './held-mat';
import type { Thing, World } from './held';
import type { Hum } from './held-sound';

/** The stick from its foot to its top, and its thickness (m); the hub's height on it (0 is where the hand closes). */
const FOOT = -0.044;
const HUB = 0.158;
export const STICK_R = 0.0045;
/** From the middle to a vane's tip (m), and how far before the stick the paper turns. */
const TIP = 0.088;
const FRONT = 0.0115;
/** The rim's speed against the air's: vanes this soft and steep let much of it by. */
const PITCH = 0.62;
/** How quickly the air brings it up to speed (1/m), what the pin's rubbing takes off it (1/s², and 1/s), and how hard the heavy vane pulls (1/s²). */
const CATCH = 0.42;
const RUB = 2.6;
const DRAG = 0.22;
const HEAVY = 26;
/** Radians a second: where the vanes start to run together to the eye, and where nothing of them is seen but the blur. */
const SEEN = 15;
const GONE = 38;

const BLUR_VERT = /* glsl */ `
  uniform mat4 uCar;
  out vec3 vPos;
  out vec3 vN;
  out vec2 vAt;
  void main() {
    vAt = uv;
    vPos = (uCar * vec4(position, 1.0)).xyz;
    vN = normalize(mat3(uCar) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
// The wheel turning too fast to follow, as an illustrator draws it: its colours run together in rings, a few long
// strokes trailing round it, the rim a broken line. It goes round, but never faster than an eye can go with it.
const BLUR_FRAG = /* glsl */ `
  in vec3 vPos;
  in vec3 vN;
  in vec2 vAt;
  uniform float uBlur;
  uniform float uShow;
  uniform vec3 uC0;
  uniform vec3 uC1;
  uniform vec3 uC2;
  // A stroke round the middle: from angle a0 back over \`len\`, at radius r0, \`w\` wide, thinning to its tail.
  float swish(float ang, float r, float a0, float len, float r0, float w) {
    float s = mod(a0 - ang, 6.2831853) / len;
    float g = max(fwidth(r), 1e-4);
    return s < 1.0 ? clamp((w * (1.0 - s) * smoothstep(0.0, 0.06, s) - abs(r - r0 - 0.03 * s)) / g + 0.5, 0.0, 1.0) : 0.0;
  }
  void main() {
    float r = length(vAt);
    if (r > 1.0 || uBlur < 0.01) discard;
    float ang = atan(vAt.y, vAt.x);
    vec3 N = normalize(vN);
    vec3 V = normalize(uEye - vPos);
    if (dot(N, V) < 0.0) N = -N;
    vec3 L = normalize(uSunDir);
    vec2 k = tones(N, V, L, sunAt(vPos, L), 1.0, openAt(vPos));
    k.y = max(k.y, seam(abs(dot(N, L)) - 0.35));
    // The rings: the curled backs near the middle, the two papers further out, less and less of them to the tips.
    float g = max(fwidth(r), 1e-4);
    // (Each its own colour, as a child would paint it: mixed, two papers make mud.)
    vec3 s = mix(uC2, uC1, clamp((r - 0.34) / g, 0.0, 1.0));
    s = mix(s, uC0, clamp((r - 0.66) / g, 0.0, 1.0));
    float a = mix(0.97, 0.8, smoothstep(0.55, 1.0, r));
    float light = 0.0, dark = 0.0;
    for (int i = 0; i < 4; i++) {
      float f = float(i) * 1.5708 + uShow;
      light = max(light, swish(ang, r, f, 1.9, 0.80 - 0.05 * mod(float(i), 2.0), 0.035));
      light = max(light, swish(ang, r, f + 0.7, 1.4, 0.47, 0.025));
      dark = max(dark, swish(ang, r, f + 0.35, 1.5, 0.63, 0.018));
    }
    s = mix(s, vec3(1.0), 0.6 * light);
    vec3 col = pick(mat3(s, s * vec3(0.86, 0.86, 0.89), s * vec3(0.70, 0.70, 0.75)), k) * lightAt(vPos, N, k.x);
    vec3 pen = inkOn(1.0) * paintLight(openAt(vPos), 0.0);
    col = mix(col, pen, 0.45 * dark);
    // The rim: a broken line, going round with it.
    float rim = clamp(uInk.z * 0.8 + 0.5 - (1.0 - r) / g, 0.0, 1.0) * smoothstep(-0.15, 0.25, sin(ang * 3.0 - uShow * 3.0) + 0.35);
    col = mix(col, pen, rim * 0.85);
    a = max(max(a, light * 0.9), rim);
    lay(vPos, col, a * smoothstep(0.0, 0.6, uBlur));
  }`;

export class Pinwheel implements Thing {
  readonly mesh: THREE.Group;
  /** How fast it turns (radians a second, + the way the air ahead turns it), and how far round it is. */
  spin = 0;
  turn = 0;
  private show = 0;
  private blur = 0;
  private u: Uniforms;
  private g: Uniforms;
  private disc: THREE.Mesh;
  private flicked = 0;
  private clicked = 0;

  constructor(shared: Uniforms, colours: number[]) {
    const [c0, c1, c2] = colours.map(rgb);
    const b = new Build();
    const m = new THREE.Matrix4();
    b.add(new THREE.CylinderGeometry(STICK_R, STICK_R, HUB + 0.012 - FOOT, 10), rgb(0xe8dcc4), { at: m.makeTranslation(0, (HUB + 0.012 + FOOT) / 2, 0).clone() });
    // The pin's head, round, in the middle of the paper.
    b.add(new THREE.SphereGeometry(0.0062, 12, 8), rgb(0xfff4dc), { at: m.makeTranslation(FRONT + 0.0135, HUB, 0).clone(), shine: 0.8 });
    for (let k = 0; k < 4; k++) this.vane(b, (k * Math.PI) / 2, k % 2 ? c1 : c0, c2);
    const mats = heldMaterials(shared);
    this.u = mats[0].uniforms;
    (this.u.uHub.value as THREE.Vector2).set(HUB, 0);
    const wheel = new THREE.Mesh(b.done(), mats);
    const d = new THREE.CircleGeometry(TIP, 48);
    d.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: d.getAttribute('position').count }, (_, i) => [d.getAttribute('position').getX(i) / TIP, d.getAttribute('position').getY(i) / TIP]).flat(), 2));
    // (Its x across the wheel, its y up: turned to face along the thing's x, y to z as the wheel turns.)
    d.applyMatrix4(m.makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)).setPosition(FRONT + 0.006, HUB, 0));
    const col = (c: readonly number[]) => ({ value: new THREE.Vector3(...c) });
    const mat = heldGlaze(shared, BLUR_VERT, BLUR_FRAG, { uCar: this.u.uCar, uBlur: this.u.uBlur, uShow: { value: 0 }, uC0: col(c0), uC1: col(c1), uC2: col(c2) });
    this.g = mat.uniforms;
    this.disc = new THREE.Mesh(d, mat);
    this.disc.renderOrder = 1;
    // (The shaders' own copy of where it is: the mesh's matrix itself.)
    this.mesh = new THREE.Group();
    this.u.uCar.value = this.mesh.matrix;
    this.g.uCar.value = this.mesh.matrix;
    this.mesh.add(wheel, this.disc);
  }

  /** One corner of the square: flat along `at`, its other half rolled over and pinned in the middle. */
  private vane(b: Build, at: number, col: readonly [number, number, number], back: readonly [number, number, number]): void {
    const N = 9;
    const M = 12;
    const L = TIP;
    // Across the corner the paper rolls out, up and back to the pin: a loop as long as the paper.
    const loop = (w: number) => {
      const s = w / L;
      return [0.43 * L * Math.sin(Math.PI * s) ** 0.8, 0.0125 * (s * s * (3 - 2 * s)) + 0.006 * Math.sin(Math.PI * s)] as const;
    };
    const P = (i: number, j: number, o: THREE.Vector3) => {
      // (i along the flat side, j round the roll; together never past the square's own edge.)
      const w = (j / M) * L;
      const a = (i / N) * (L - w);
      const [x, h] = loop(w);
      const ca = Math.cos(at), sa = Math.sin(at);
      return o.set(FRONT + h + 0.0012 * Math.sin((a / L) * Math.PI), HUB + a * ca - x * sa, a * sa + x * ca);
    };
    const p = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3(), n = new THREE.Vector3();
    const id: number[] = [];
    for (let j = 0; j <= M; j++)
      for (let i = 0; i <= N; i++) {
        P(i, j, p);
        const e = 0.02;
        P(i + e, j, u).sub(p);
        P(i, Math.min(M - e, j) + e, v).sub(P(i, Math.min(M - e, j), n));
        n.crossVectors(v, u);
        if (n.lengthSq() < 1e-16) n.set(1, 0, 0);
        n.normalize();
        // How far in from the nearest of its three edges.
        const w = (j / M) * L;
        const a = (i / N) * (L - w);
        id.push(b.point(p.x, p.y, p.z, n.x, n.y, n.z, col, back, Math.min(0.5, a, w, (L - w - a) / 1.414), 1));
      }
    for (let j = 0; j < M; j++)
      for (let i = 0; i < N; i++) {
        const q = j * (N + 1) + i;
        b.tri(id[q], id[q + 1], id[q + N + 1]);
        b.tri(id[q + 1], id[q + N + 2], id[q + N + 1]);
      }
  }

  reset(): void {
    this.spin = 0;
  }
  private w = new THREE.Vector3();
  step(h: number, W: World): void {
    // What air comes at its face, at the hub, less its own going through it.
    const at = W.point(0, HUB, 0);
    W.airAt(at, this.w);
    const face = -(this.w.x * W.ax.x + this.w.y * W.ax.y + this.w.z * W.ax.z);
    const blow = this.w.length() * W.thick;
    const want = (PITCH * face) / TIP;
    // (Toward the speed at which the vanes slip through the air as a screw through wood; exact over the step, so a long one can't overshoot.)
    this.spin += (want - this.spin) * (1 - Math.exp(-CATCH * blow * (0.35 + 0.65 * Math.min(1, Math.abs(face) / (this.w.length() + 1e-3))) * h));
    this.spin *= Math.exp(-(DRAG * (W.thick > 0 ? 1 : 0.12) + (W.thick > 5 ? 2.2 : 0)) * h);
    // A flick of the hand sets it going (on the moon nothing else does).
    if (W.flick > this.flicked) this.spin += (W.flick - this.flicked) * (W.thick > 0 ? 6 : 45);
    this.flicked = W.flick;
    // The heavy vane hangs down, as far as there is a down in the wheel's plane.
    const down = Math.hypot(W.up.y, W.side.y);
    const to = Math.atan2(-W.side.y, -W.up.y);
    this.spin -= HEAVY * W.weight * down * Math.sin(this.turn - to) * h;
    // The pin rubs: it stops it, and holds it once stopped.
    const rub = RUB * (W.thick > 0 ? 1 : 0.25) * h;
    this.spin = Math.abs(this.spin) <= rub ? 0 : this.spin - Math.sign(this.spin) * rub;
    this.turn = (this.turn + this.spin * h) % (Math.PI * 2);
    this.show = (this.show + THREE.MathUtils.clamp(this.spin * 0.16, -4.5, 4.5) * h) % (Math.PI * 2);
    // Ticking against posts going by.
    if (W.tick !== this.clicked) {
      this.clicked = W.tick;
      this.spin *= W.touch === 'puff' ? 1 : W.touch === 'leaf' ? 0.8 : 0.55;
      if (W.touch !== 'puff') W.snap(W.touch === 'leaf' ? 'rustle' : 'tick');
    }
  }
  draw(W: World): void {
    const k = THREE.MathUtils.smoothstep(Math.abs(this.spin), SEEN, GONE);
    this.blur = k;
    this.u.uTurn.value = this.turn;
    this.u.uBlur.value = k;
    this.g.uShow.value = this.show;
    this.disc.visible = k > 0.01;
    const v = Math.abs(this.spin);
    this.hum.level = Math.min(1, (v / 75) ** 1.3);
    this.hum.pitch = 420 + 9 * v;
    this.hum.beat = (2 * v) / Math.PI;
  }
  readonly hum: Hum = { level: 0, pitch: 700, beat: 0 };
  /** Testing: what it is doing. */
  get state() {
    return { spin: this.spin, turn: this.turn, blur: this.blur };
  }
  /** The farthest points of it, in its own frame: to be kept inside the glass. */
  readonly bounds = [new THREE.Vector3(FRONT, HUB + TIP, 0), new THREE.Vector3(FRONT, HUB, TIP), new THREE.Vector3(FRONT, HUB, -TIP), new THREE.Vector3(0, FOOT, 0)];
  dispose(): void {}
}
