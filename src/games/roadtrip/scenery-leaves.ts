// Autumn leaves falling from the trees by the road: every leafy tree near the car always has some in the
// air, let go of its own crown, tumbling down and drifting downwind, lying on the grass a while and fading
// into it. (All the way down they are worked out from the time, in the vertex shader: a tree has its leaves
// in the air already as it comes into range, however fast the car goes, and nothing is done per leaf here.)
// The car's wake parts them, so they stream by the window and never through it. Only in autumn (and a
// little either side of it), and only where there are leafy trees.
import * as THREE from 'three';
import type { DecorCtx } from './decor';
import type { CarView } from './land';
import { floraU } from './flora-mat';
import { env } from './env';

/** A tree crown that can drop leaves: centre (world) and radius. */
export interface Crown {
  x: number;
  y: number;
  z: number;
  r: number;
  /** Its leaves' colour (0 red, 1 orange, 2 gold, 3 brown); any if not given. */
  col?: number;
  /** The ground's height under it (looked up once). */
  ground?: number;
  /** The way to the road from it (radians). */
  road?: number;
}

/** The most leaves at once, how many a crown of 3 m has close by, and how far off the last of them are still drawn (m). */
const N = 8000;
const PER_CROWN = 60;
const REACH = 95;
const CELL = 64;

/** Painted leaves, inked like the rest: 4 colours, each a plain leaf and a lobed one. */
function leafTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = CELL * 8;
  cv.height = CELL;
  const c = cv.getContext('2d')!;
  const cols = [
    ['#c8402a', '#e8704a'],
    ['#dc8628', '#f4b24a'],
    ['#e0b432', '#f6d86a'],
    ['#a06c36', '#c89250'],
  ];
  const plain = [[32, 5], [47, 20], [46, 38], [32, 54], [18, 38], [17, 20]];
  const lobed = [[32, 4], [37, 18], [50, 12], [46, 26], [59, 32], [44, 38], [45, 50], [32, 45], [19, 50], [20, 38], [5, 32], [18, 26], [14, 12], [27, 18]];
  cols.forEach(([mid, lit], k) =>
    [plain, lobed].forEach((pts, j) => {
      c.save();
      c.translate((k * 2 + j) * CELL, 0);
      c.lineJoin = c.lineCap = 'round';
      const shape = new Path2D();
      if (j) pts.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
      else {
        shape.moveTo(32, 5);
        shape.bezierCurveTo(52, 18, 50, 42, 32, 54);
        shape.bezierCurveTo(14, 42, 12, 18, 32, 5);
      }
      shape.closePath();
      c.fillStyle = mid;
      c.fill(shape);
      // One side in the light, a flat tone; then the ink: round it, the vein and the stalk.
      c.save();
      c.clip(shape);
      c.fillStyle = lit;
      c.fillRect(0, 0, 32, CELL);
      c.restore();
      c.strokeStyle = '#4a2a1c';
      c.lineWidth = 3.4;
      c.stroke(shape);
      c.lineWidth = 2.4;
      c.beginPath();
      c.moveTo(32, 14);
      c.lineTo(32, 61);
      c.stroke();
      c.restore();
    }),
  );
  const tex = new THREE.CanvasTexture(cv);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const HEAD = /* glsl */ `
attribute vec4 aCrown; // where the crown is, and its radius
attribute vec4 aLeaf; // the ground's height under it, two dice, its picture (whole) and its place among the crown's leaves (0..1)
attribute float aRoad; // the way to the road (radians)
uniform float uTime, uAmount, uReach, uBlow;
uniform vec2 uWindDir;
float leafDice(float n) { return fract(sin(n * 127.1 + aLeaf.y * 311.7 + aLeaf.z * 74.7) * 43758.5453); }`;
const FALL = /* glsl */ `
// How long it falls and lies; each time round it lets go somewhere else in the crown.
// (Some are light, and sail a long way: out of the trees and over the road.)
float sail = step(0.62, fract(aLeaf.z * 7.31 + aLeaf.y * 3.7));
float sink = (0.7 + 0.75 * aLeaf.z) * (1.0 - 0.45 * sail);
float high = max(1.0, aCrown.y - aLeaf.x);
float round_ = high / sink + 3.5;
float clock = uTime + aLeaf.y * round_ * 7.0;
float turn = floor(clock / round_);
float age = clock - turn * round_;
float a = leafDice(turn) * 6.2832;
float out_ = sqrt(leafDice(turn + 0.37)) * aCrown.w;
float top = aCrown.y + (leafDice(turn + 0.71) - 0.75) * aCrown.w;
float down = max(0.5, (top - aLeaf.x) / sink);
float air = min(age, down);
float lies = smoothstep(down - 0.15, down + 0.05, age);
// Side to side as it falls, and downwind; then it stays where it came down.
float sway = sin(air * (2.0 + aLeaf.z * 1.6) + aLeaf.y * 40.0) * (1.0 - lies * 0.6);
vec3 at = vec3(aCrown.x + cos(a) * out_, max(aLeaf.x + 0.05, top - air * sink + 0.18 * abs(sway)), aCrown.z + sin(a) * out_);
// (Each glides its own way out from the tree as it comes, into the open.)
float way = mix(a, aRoad + (leafDice(turn + 0.53) - 0.5) * 1.3, sail);
at.xz += vec2(cos(way), sin(way)) * air * (0.25 + 1.1 * leafDice(turn + 0.13)) * (1.0 + 1.3 * sail) + vec2(cos(a * 3.0), sin(a * 3.0)) * sway * 0.7 + uWindDir * uBlow * air * (0.6 + 0.4 * aLeaf.y);
vec4 w = modelMatrix * vec4(at, 1.0);
float off = length(w.xz);
// The car's wake: whatever would come through the car goes round and over it.
w.xz *= sqrt(off * off + 6.8) / max(off, 0.05);
w.y += 0.7 * exp(-off * off * 0.09) * (1.0 - lies);
float size = (0.3 + 0.18 * aLeaf.z) * smoothstep(0.0, 0.4, age) * (1.0 - smoothstep(round_ - 1.5, round_, age));
// (Near by a tree has all its leaves; the further off, the fewer are drawn, each going gently.)
float few = 1.0 - fract(aLeaf.w);
float own = 30.0 + (uReach - 30.0) * few * few;
// (Drawn a little big far off, or they would be too small to see.)
size *= 1.0 + 0.8 * smoothstep(18.0, 60.0, off);
size *= smoothstep(aLeaf.y - 0.06, aLeaf.y, uAmount) * (1.0 - smoothstep(own - 9.0, own, off));
// Tumbling over and over; flat on the ground.
float tum = mix(clock * (2.2 + 2.5 * aLeaf.z), 1.5708, lies);
float yaw = a * 5.0 + air * 0.9;
vec3 side = vec3(cos(yaw), 0.0, sin(yaw));
vec3 up = vec3(-side.z * sin(tum), cos(tum), side.x * sin(tum));
w.xyz += (side * position.x + up * position.y) * size;
vec4 mvPosition = viewMatrix * w;
gl_Position = projectionMatrix * mvPosition;`;

export function fallingLeaves(c: DecorCtx, crowns: () => Crown[]) {
  const mat = new THREE.MeshBasicMaterial({ map: leafTexture(), alphaTest: 0.5, side: THREE.DoubleSide });
  const u = { uAmount: { value: 0 }, uReach: { value: REACH }, uBlow: { value: 0.8 } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, { uLight: floraU.uLight, uTime: floraU.uTime, uWindDir: floraU.uWindDir });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>${HEAD}`)
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv = vec2((uv.x + floor(aLeaf.w)) / 8.0, uv.y);\n#endif')
      .replace('#include <project_vertex>', FALL);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uLight;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= uLight;');
  };
  mat.customProgramCacheKey = () => 'falling-leaf-3';
  const quad = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  for (const k of ['position', 'normal', 'uv']) geo.setAttribute(k, quad.getAttribute(k));
  const aCrown = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const aLeaf = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const aRoad = new THREE.InstancedBufferAttribute(new Float32Array(N), 1).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aRoad', aRoad);
  geo.setAttribute('aCrown', aCrown);
  geo.setAttribute('aLeaf', aLeaf);
  geo.instanceCount = 0;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'falling-leaves';
  mesh.frustumCulled = false;
  c.world.add(mesh);
  /** Hands the leaves out to the crowns, nearest first. */
  const share = (car: CarView) => {
    const near: { k: Crown; d: number; by: number }[] = [];
    for (const k of crowns()) {
      const d = Math.hypot(k.x - car.x, k.z - car.z);
      // (What is behind the car comes last: only seen from outside.)
      const ahead = (k.x - car.x) * Math.cos(car.h) + (k.z - car.z) * Math.sin(car.h);
      if (d < REACH + 12) near.push({ k, d, by: ahead < -14 ? d + 200 : d });
    }
    near.sort((a, b) => a.by - b.by);
    let n = 0;
    let reach = REACH;
    const cr = aCrown.array;
    const lf = aLeaf.array;
    for (const { k, d } of near) {
      const all = Math.max(16, Math.min(110, Math.round((PER_CROWN * k.r) / 3)));
      // (As the shader has it: how many of them reach this far, with what the car does before the next look.)
      const few = Math.sqrt(Math.min(1, Math.max(0, (d - k.r - 42) / (REACH - 30))));
      const many = Math.min(all, Math.ceil(all * (1 - few)));
      // (Too many trees for all: they reach only so far, and thin out toward it.)
      if (n + many > N) {
        reach = Math.max(40, Math.min(REACH, d - 6));
        break;
      }
      const ground = (k.ground ??= c.route.ground(k.x, k.z));
      if (k.road === undefined) {
        const side = (k.z - car.z) * Math.cos(car.h) - (k.x - car.x) * Math.sin(car.h);
        k.road = car.h - (Math.sign(side) * Math.PI) / 2;
      }
      // Its own dice, the same every time it is looked at; each leaf's are spread out from them.
      const die = Math.abs(Math.sin(k.x * 12.9898 + k.z * 78.233) * 43758.5453) % 1;
      for (let i = 0; i < many; i++, n++) {
        const own = k.col === undefined || i % 7 === 3 ? (i * 5 + ((die * 4) | 0)) % 4 : k.col;
        aRoad.array[n] = k.road;
        cr[n * 4] = k.x;
        cr[n * 4 + 1] = k.y;
        cr[n * 4 + 2] = k.z;
        cr[n * 4 + 3] = k.r;
        lf[n * 4] = ground;
        lf[n * 4 + 1] = (die + i * 0.61803) % 1;
        lf[n * 4 + 2] = (die * 7 + i * 0.7549) % 1;
        lf[n * 4 + 3] = own * 2 + (k.col === 0 || k.col === 3 ? 1 : 0) + Math.min(0.98, (i + 0.5) / all);
      }
    }
    geo.instanceCount = n;
    for (const a of [aCrown, aLeaf, aRoad]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * a.itemSize);
      a.needsUpdate = true;
    }
    u.uReach.value = reach;
  };
  let lookT = 0;

  return {
    update(dt: number, _t: number, car: CarView) {
      const s = ((env.season % 4) + 4) % 4;
      // Mostly in autumn; a few at the turn of summer, and the last ones into early winter.
      const autumn = Math.min(1, Math.max(0, 1.25 - Math.abs(s - 2.1) / 0.76));
      const ease = Math.min(1, dt * 0.4);
      const want = autumn * Math.min(1, 0.85 + env.wind * 0.5);
      u.uAmount.value += (want - u.uAmount.value) * (want && !u.uAmount.value ? 1 : ease);
      u.uBlow.value += (0.5 + env.wind * 2.4 - u.uBlow.value) * ease;
      if (!autumn) return void ((geo.instanceCount = 0), (u.uAmount.value = 0), (lookT = 0));
      if ((lookT -= dt) > 0) return;
      lookT = 0.5;
      share(car);
    },
  };
}
