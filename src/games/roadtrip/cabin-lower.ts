// The lower cabin, below the painting: what the child sees looking down. The painting ends at the
// picture's bottom edge (a flat painting can't reach down to the lap: the knees are 70° or more
// below the view's middle), so the rest is built here in 3D, in the painting's own colours, and
// drawn only where the painting ends (the warp, view-warp.ts, says where that is for the moved
// head): the rear seat's cushion, the floor and the tunnel, the door below the armrest with its
// pocket, the front seats' backs carried down to the floor with their pockets, the centre console,
// the dash's lower face. Each surface continues the one the painting shows at its edge, on the same
// planes the warp places the painting on (cabin-geom.ts, view-warp.ts cabinDepth), so the seam
// stays on the car as the head moves.
//
// Shaded the painted way (cabin-kit.ts bands): a few hard tone steps with a dithered seam between
// them, lit from the side window, darker low and away from it, the sun's patch where it comes in;
// cloth flecked, carpet grainy. It writes the arm pass's third layer, which compose.ts lights with
// the cabin's tint as it lights the painting.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WINDOW_SUN_GLSL } from './hand3d-mat';
import { SEAT, CONSOLE, A, halfWidth, WINDOW_Z, DASH, ARMREST, LEAN } from './cabin-geom';
import { PAD } from './paint';
import { BODY_NOW } from './head';
import { cars } from './cars';

/** How far (reference px) the painting's bottom rows fade into the lower cabin: while looking down or slumped. */
export function lowerFeather(): number {
  return 90 * Math.max(BODY_NOW.look, smooth01((-BODY_NOW.offset.y - 0.012) / 0.035));
}

const smooth01 = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

// Kinds (aKind): how a surface takes the light and its grain.
const CLOTH = 0;
const PLASTIC = 1;
const CARPET = 2;
const VINYL = 3;

const VERT = /* glsl */ `
  in vec3 aCol;
  in float aKind;
  out vec3 vPos;
  out vec3 vN;
  out vec3 vCol;
  out float vKind;
  void main() {
    vPos = position;
    vN = normal;
    vCol = aCol;
    vKind = aKind;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const FRAG = /* glsl */ `
  precision highp float;
  in vec3 vPos;
  in vec3 vN;
  in vec3 vCol;
  in float vKind;
  layout(location = 0) out vec4 outA;
  layout(location = 1) out vec4 outB;
  layout(location = 2) out vec4 outC;
  uniform sampler2D uWarp;
  uniform float uWarpK;
  uniform vec2 uRes;
  uniform vec2 uPad;
  uniform vec3 uSunDir;
  uniform vec3 uSunCol;
  uniform vec4 uWinX;
  uniform vec4 uWinY;
  uniform float uWinZ;
  uniform float uPx;
  uniform float uFeather;
  ${WINDOW_SUN_GLSL}
  float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float vn3(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float bayer4(vec2 p) {
    int i = int(mod(p.y, 4.0)) * 4 + int(mod(p.x, 4.0));
    float m[16] = float[16](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
    return (m[i] + 0.5) / 16.0;
  }
  void main() {
    // ---- Only where the painting ends: below the picture, or past the wide painting's sides and top ----
    float show = 0.0;
    if (uWarpK > 0.5) {
      vec4 wv = texture(uWarp, gl_FragCoord.xy / uRes);
      if (wv.a < 0.5) show = 1.0;
      else {
        vec2 r = vec2(wv.x * 1344.0, (1.0 - wv.y) * 756.0);
        // (Looking down or slumped, the painting's last rows give way to the lower cabin over a band,
        // so the painted seat corner and the toys on it fade into the seat back instead of ending in an edge.)
        show = smoothstep(756.0 - uFeather, 764.0, r.y);
        if (r.x < -uPad.x || r.x > 1344.0 + uPad.x || r.y < -uPad.y) show = 1.0;
      }
    }
    if (show < 0.004) discard;
    vec3 N = normalize(vN);
    int kind = int(vKind + 0.5);
    // ---- The painted light: from the side window (to the right, above), less low and away from it ----
    float s = dot(N, normalize(vec3(0.25, 0.75, 0.6))) * 0.5 + 0.5;
    s *= mix(0.55, 1.0, smoothstep(0.22, 0.75, vPos.y));
    s *= mix(0.72, 1.0, smoothstep(-0.2, 0.8, vPos.z));
    // The sun's patch, where it comes in through the side window (or the far one).
    vec3 L = normalize(uSunDir);
    float sun = (L.z > 0.0 ? through(vPos, L, uWinZ) : throughFar(vPos, L, -uWinZ) * 0.85) * max(0.0, dot(N, L));
    float sunK = clamp(dot(uSunCol, vec3(0.333)) * 0.35, 0.0, 0.6);
    float tone = s * 0.92 + sun * sunK;
    // Hard steps with a dithered seam between them, in whole art pixels.
    vec2 px = floor(gl_FragCoord.xy / uPx);
    // (Soft steps: each tone step turns over a narrow seam, no dither pattern across a flat face.)
    float q = tone * 6.0;
    float band = (floor(q) + smoothstep(0.78, 1.0, fract(q))) / 6.0;
    vec3 col = vCol * (0.6 + 0.95 * band);
    // (A warm cast where the sun lies.)
    col += vec3(0.2, 0.13, 0.05) * smoothstep(0.15, 0.5, sun * sunK) * 0.6;
    // ---- Grain: cloth flecked, carpet coarse, plastic and vinyl a fine speckle ----
    float g = h1(px);
    if (kind == ${CLOTH}) {
      col *= 0.94 + 0.12 * vn3(vPos * 300.0);
      if (g > 0.93) col *= 1.12;
      else if (g < 0.06) col *= 0.82;
    } else if (kind == ${CARPET}) {
      col *= 0.82 + 0.3 * vn3(vPos * 420.0) * (0.7 + 0.6 * g);
    } else if (kind == ${VINYL}) {
      col *= 0.95 + 0.08 * vn3(vPos * 900.0);
      if (g > 0.97) col *= 1.15;
    } else {
      col *= 0.97 + 0.05 * g;
    }
    outA = vec4(0.0);
    outB = vec4(0.0);
    outC = vec4(col * show, show);
  }`;

const hex = (h: number): [number, number, number] => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];

/** One part: a rounded box (car space corners), its colour and kind, optionally reshaped (a seat back's recline). */
function part(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: number, kind: number, r = 0.012, warp?: (p: THREE.Vector3, n: THREE.Vector3) => void): THREE.BufferGeometry {
  const w = x1 - x0;
  const h = y1 - y0;
  const d = z1 - z0;
  const rr = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
  const rb = new RoundedBoxGeometry(w, h, d, 2, Math.max(1e-4, rr));
  const g = rb.index ? rb.toNonIndexed() : rb; // (three's RoundedBoxGeometry comes non-indexed already)
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  const P = g.getAttribute('position');
  const N = g.getAttribute('normal');
  if (warp) {
    const p = new THREE.Vector3();
    const n = new THREE.Vector3();
    for (let i = 0; i < P.count; i++) {
      p.fromBufferAttribute(P, i);
      n.fromBufferAttribute(N, i);
      warp(p, n);
      P.setXYZ(i, p.x, p.y, p.z);
      N.setXYZ(i, n.x, n.y, n.z);
    }
  }
  const [cr, cg, cb] = hex(color);
  const col = new Float32Array(P.count * 3);
  const k = new Float32Array(P.count);
  for (let i = 0; i < P.count; i++) {
    col[i * 3] = cr;
    col[i * 3 + 1] = cg;
    col[i * 3 + 2] = cb;
    k[i] = kind;
  }
  g.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aKind', new THREE.BufferAttribute(k, 1));
  g.deleteAttribute('uv');
  return g;
}

/**
 * A front seat's back, reclined as cabin-geom's SEAT: built upright (x = depth from its rear face), then
 * leaned. The painting shows the front half from an eye further back (cabin-geom PAINT_VIEW): what
 * carries it on here, seen from the live eye, stands LEAN over from its own place, and so meets it.
 */
const recline = (p: THREE.Vector3, n: THREE.Vector3) => {
  // x = x0 + (top - y) recline + depth: a shear in x by y.
  p.x = LEAN[0] + SEAT.x0 + (SEAT.top - p.y) * SEAT.recline + p.x;
  n.set(n.x, n.y + SEAT.recline * n.x, n.z).normalize();
};
export class CabinLower {
  readonly mesh: THREE.Mesh;
  readonly mat: THREE.ShaderMaterial;

  /** The parts, in the colours of the car it is (cars.ts). */
  private static build(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [];
    /** Which part of the cabin is being built (a car of its own colours each its own way, or leaves it out). */
    let at = '';
    const own = cars.now?.inside;
    const add = (...a: Parameters<typeof part>) => {
      if (own) a[6] = own.lower(at, a[6]);
      if (a[6] >= 0) parts.push(part(...a));
    };
    const WZ = WINDOW_Z;
    // Colours from the painting (cabin-front.ts PAL, cabin-side.ts, cabin-seat.ts).
    const clothC = 0x6c5e4e;
    const pocketC = 0x5c4f42;
    const carpetC = 0x2e2826;
    const plasticC = 0x3a3532;
    const darkC = 0x242120;
    const doorC = 0x2c2628;
    const panelC = 0x4e4239;
    const armC = 0x7c6957;
    const [LX, , LZ] = LEAN;
    const FZ = halfWidth(0.8) + LZ; // (the front doors' plane, from here)

    at = 'floor';
    // The floor, its carpet, and the tunnel down the middle.
    add(-1.4, A.base[0] + LX, 0.17, 0.25, -0.92, FZ, carpetC, CARPET, 0.005);
    add(-1.1, 1.0, 0.2, 0.33, -0.16, 0.16, carpetC, CARPET, 0.06);
    at = 'seat';
    // The rear seat: the cushion the child sits on (and the middle and far seats), the seam between them.
    add(-1.25, -0.43, 0.25, 0.615, -0.82, 0.835, clothC, CLOTH, 0.07);
    add(-1.2, -0.47, 0.607, 0.62, 0.24, 0.255, 0x3c342d, CLOTH, 0.004);
    add(-0.462, -0.448, 0.3, 0.58, -0.78, 0.8, 0x584c3f, CLOTH, 0.006);
    // The front seats' backs, carried down to the floor on the painting's plane, with their pockets and a plastic foot.
    for (const [zi, zo] of [
      [SEAT.zi + LZ, SEAT.zo + LZ],
      [-SEAT.zo + LZ, -SEAT.zi + LZ],
    ]) {
      add(0, SEAT.depth, 0.27, SEAT.top - 0.02, zi, zo, clothC, CLOTH, 0.05, recline);
      // (The pocket as painted: z 0.21 to 0.61 across the seat, its hem 23 cm down.)
      add(-0.012, 0.01, 0.31, SEAT.top - 0.235, zi + 0.06, zo - 0.06, pocketC, CLOTH, 0.01, recline);
      add(-0.016, 0.0, SEAT.top - 0.25, SEAT.top - 0.23, zi + 0.06, zo - 0.06, 0x8a7862, CLOTH, 0.004, recline);
      add(-0.008, SEAT.depth + 0.01, 0.25, 0.31, zi + 0.01, zo - 0.01, darkC, PLASTIC, 0.01, recline);
    }
    at = 'console';
    // The centre console between them, its rear vents facing the back seat; the dash's lower face beyond.
    const { half, top: ct, back: cb } = CONSOLE;
    add(cb + LX, 1.05 + LX, 0.25, ct, -half + LZ, half + LZ, plasticC, PLASTIC, 0.04);
    add(cb - 0.01 + LX, cb + 0.01 + LX, 0.44, 0.52, -0.08 + LZ, 0.08 + LZ, 0x161414, PLASTIC, 0.006);
    at = 'dash';
    add(DASH.lipX + LX, DASH.lipX + LX + 0.1, 0.25, DASH.topY, -0.92, FZ, darkC, PLASTIC, 0.01);
    at = 'door';
    // The rear door: its cloth panel above the armrest, dark vinyl below it, on the painting's own plane.
    add(-1.4, 0.115, 0.25, 0.96, WZ, WZ + 0.03, doorC, VINYL, 0.005);
    add(-0.98, 0.1, ARMREST.top - 0.02, 0.945, WZ - 0.002, WZ + 0.01, panelC, CLOTH, 0.001);
    {
      // The armrest as painted (cabin-side.ts), level, carried on back to the child's hip: a padded pad
      // a forearm long, its ends rounded, the moulding under it stepping back into the door, the window's
      // switch and the pull let into its top.
      at = 'rest';
      const { top, out, thick, front, back } = ARMREST;
      add(back, front, top - thick, top, WZ - out, WZ + 0.01, armC, VINYL, 0.018);
      add(back + 0.03, front - 0.01, top - thick - 0.035, top - thick + 0.01, WZ - out * 0.6, WZ + 0.01, 0x38302c, VINYL, 0.014);
      at = 'switch';
      add(-0.078, -0.012, top - 0.002, top + 0.002, WZ - 0.066, WZ - 0.016, 0x2a2628, PLASTIC, 0.001);
      add(-0.062, -0.026, top, top + 0.009, WZ - 0.056, WZ - 0.026, 0x6e686a, PLASTIC, 0.003);
      at = 'pull';
      add(-0.25, -0.115, top - 0.002, top + 0.0012, WZ - 0.062, WZ - 0.02, 0x151212, PLASTIC, 0.0005);
      add(-0.245, -0.12, top - 0.002, top + 0.003, WZ - 0.066, WZ - 0.062, 0xb09a80, PLASTIC, 0.001);
    }
    at = 'door';
    // The door's back edge and the trim beyond it, by the child's hip.
    add(-1.0, -0.975, 0.28, 0.95, WZ - 0.012, WZ + 0.03, 0x121011, PLASTIC, 0.004);
    add(-1.4, -0.995, 0.28, 0.95, WZ - 0.03, WZ + 0.03, 0x4a4038, VINYL, 0.02);
    add(-0.98, -0.08, 0.3, 0.43, WZ - 0.065, WZ + 0.01, 0x262123, PLASTIC, 0.015);
    add(-0.97, -0.09, 0.415, 0.432, WZ - 0.07, WZ - 0.04, 0x4a4244, PLASTIC, 0.006);
    add(-1.4, 0.115, 0.25, 0.3, WZ - 0.04, WZ + 0.03, 0x1a1718, PLASTIC, 0.008);
    at = 'pillar';
    // The B-pillar's lower trim and the front door beyond it; the far side's doors.
    add(0.115, 0.24, 0.25, 0.94, WZ - 0.05, WZ + 0.03, plasticC, PLASTIC, 0.008);
    at = 'door';
    add(0.24, A.base[0] + LX, 0.25, 0.86, FZ, FZ + 0.04, doorC, VINYL, 0.005);
    add(-1.4, 1.2, 0.25, 0.96, -0.95, -0.9, doorC, VINYL, 0.005);
    const geo = mergeGeometries(parts, false)!;
    for (const p of parts) p.dispose();
    return geo;
  }

  /** Another car's colours and parts. */
  restyle(): void {
    this.mesh.geometry.dispose();
    this.mesh.geometry = CabinLower.build();
  }

  constructor(shared: Record<string, THREE.IUniform>) {
    this.mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uWarp: { value: null as THREE.Texture | null },
        uWarpK: { value: 0 },
        uRes: { value: new THREE.Vector2(1, 1) },
        uPad: { value: new THREE.Vector2(PAD.x, PAD.top) },
        uPx: { value: 1 },
        uFeather: { value: 0 },
        uSunDir: shared.uSunDir,
        uSunCol: shared.uSunCol,
        uWinX: shared.uWinX,
        uWinY: shared.uWinY,
        uWinZ: shared.uWinZ,
      },
    });
    this.mesh = new THREE.Mesh(CabinLower.build(), this.mat);
    this.mesh.frustumCulled = false;
  }

  /** Before the arm's pass: the warp's picture (where the painting is), the target's size, the art pixel's. */
  prepare(warp: THREE.Texture | undefined, w: number, h: number, artPx: number): void {
    const U = this.mat.uniforms;
    U.uWarp.value = warp ?? null;
    U.uWarpK.value = warp ? 1 : 0;
    U.uRes.value.set(w, h);
    U.uPx.value = artPx;
    // (How far the painting's bottom rows fade into the lower cabin: while looking down or slumped.)
    U.uFeather.value = lowerFeather();
    this.mesh.visible = !!warp;
  }
}
