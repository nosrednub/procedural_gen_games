// Rings on the water where a bird is: each one a flat card on the water's surface that a
// little shader draws a ring on (a bright crest with a dark trough inside it, a fainter
// ring behind), spreading and fading. A duck paddling along leaves one every half second
// or so, and the rings it leaves behind open into the V of its wake; one up-ending to
// feed, a heron's strike or step, a duck coming down onto the water leave bigger ones.
//
// Cheap: every ring on the water is one instance of one mesh (one draw call), and the
// rings only live a couple of seconds (a pool of them, the oldest reused).
import * as THREE from 'three';
import { WATER } from './route';
import { floraU } from './flora-mat';

/** Rings at most (the oldest are reused). */
const MAX = 128;

class Pool {
  readonly mesh: THREE.InstancedMesh;
  private a: THREE.InstancedBufferAttribute;
  private aa: Float32Array;
  /** Per ring: x, z, born, life, radius, strength. */
  private r = new Float32Array(MAX * 6);
  private next = 0;
  private live = 0;
  /** The clock (seconds), from the wildlife. */
  t = 0;

  constructor() {
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.aa = new Float32Array(MAX * 3);
    this.a = new THREE.InstancedBufferAttribute(this.aa, 3);
    this.a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aRing', this.a);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uLight: floraU.uLight },
      vertexShader: /* glsl */ `
        attribute vec3 aRing;
        varying vec2 vP;
        varying vec3 vRing;
        varying float vFar;
        void main() {
          vP = position.xz * 2.0;
          vRing = aRing;
          // Seen low across the water from far off a ring is a line a pixel high: farther away they're
          // drawn a little wider and stronger, so a duck's wake still shows.
          vec4 c = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float far = clamp(distance(c.xyz, cameraPosition) / 22.0, 1.0, 2.2);
          vFar = far;
          vec3 p = position * vec3(far, 1.0, far);
          gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uLight;
        varying vec2 vP;
        varying vec3 vRing;
        varying float vFar;
        // A ring at radius r (0..1 of the card), width w: 1 on it, 0 off.
        float ring(float d, float r, float w) { return smoothstep(r - w, r, d) * (1.0 - smoothstep(r, r + w * 0.7, d)); }
        void main() {
          float a = vRing.x;
          float d = length(vP);
          // Spreading fast, then slower; the ring widening as it goes.
          float rr = pow(a, 0.7) * 0.92;
          float w = (0.05 + 0.12 * a) * (0.6 + 0.4 * vFar);
          float crest = ring(d, rr, w) + 0.45 * ring(d, rr * 0.62, w * 0.8);
          float trough = ring(d, rr - w * 1.1, w * 0.9);
          float fade = pow(1.0 - a, 1.6) * vRing.y * (0.7 + 0.3 * vFar);
          // (Far off, a thin bright line along the crest: the sky caught in it, the way a ripple shows from afar.)
          float glint = ring(d, rr, w * 0.3) * (vFar - 1.0) * 0.6;
          float lit = (crest * 0.55 + glint) * fade;
          float dark = trough * 0.32 * fade;
          if (lit + dark < 0.004) discard;
          vec3 c = mix(vec3(0.08, 0.12, 0.14), vec3(0.95, 0.97, 1.0), lit / max(1e-4, lit + dark)) * uLight;
          gl_FragColor = vec4(c, clamp(lit + dark, 0.0, 0.85));
        }`,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.renderOrder = 1;
    this.mesh.name = 'ripples';
    this.mesh.userData.dynamic = true;
  }

  /** A ring at (x, z) on the water, out to `radius` metres over `life` seconds, `strength` 0..1+. */
  emit(x: number, z: number, radius = 0.9, life = 2.2, strength = 0.8): void {
    const o = this.next * 6;
    this.next = (this.next + 1) % MAX;
    const R = this.r;
    R[o] = x;
    R[o + 1] = z;
    R[o + 2] = this.t;
    R[o + 3] = life;
    R[o + 4] = radius;
    R[o + 5] = strength;
  }

  /** Lay the living rings out for this frame. */
  update(): void {
    const R = this.r;
    const m = this.mesh.instanceMatrix.array as Float32Array;
    let n = 0;
    for (let i = 0; i < MAX; i++) {
      const o = i * 6;
      const life = R[o + 3];
      if (!(life > 0)) continue;
      const age = (this.t - R[o + 2]) / life;
      if (age >= 1 || age < 0) {
        R[o + 3] = 0;
        continue;
      }
      const s = R[o + 4] * 2;
      const k = n * 16;
      m.fill(0, k, k + 16);
      m[k] = s;
      m[k + 5] = 1;
      m[k + 10] = s;
      m[k + 12] = R[o];
      m[k + 13] = WATER + 0.012;
      m[k + 14] = R[o + 1];
      m[k + 15] = 1;
      this.aa[n * 3] = age;
      this.aa[n * 3 + 1] = R[o + 5];
      this.aa[n * 3 + 2] = 0;
      n++;
    }
    this.live = n;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.a.needsUpdate = true;
    }
  }

  /** How many rings are on the water now (testing). */
  get count(): number {
    return this.live;
  }

  clear(): void {
    for (let i = 0; i < MAX; i++) this.r[i * 6 + 3] = 0;
    this.update();
  }
}

let pool: Pool | null = null;
/** The rings on the water (one for the whole world: the wildlife adds its mesh to the scene). */
export function ripples(): Pool {
  return (pool ??= new Pool());
}
