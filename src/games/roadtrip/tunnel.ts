// A road tunnel through a ridge (route.ts decides where, raises the ridge over the road and keeps
// a slot open in the ground over the bore). Here: the lining (tiled walls, a ribbed concrete
// vault, walkways, the road through it with its paint), rows of lamps (sodium orange or white),
// the two portals (fieldstone or concrete, with a date stone over the arch and wing walls into
// the hillside), and a lid of the hill's own ground laid over the slot.
//
// Inside, the day goes dark and the lamps' colour takes over (tunnel-light.ts: sky.ts dims the
// sun and sky to it, compose.ts lights the cabin); each lamp sweeps across the cabin and the arm
// as it passes; the world outside falls quiet and the road roars (soundscape.ts). At the far end
// the daylight floods back in.
//
// The child can trace the row of lamps along the wall (a line to ride: each pair of lamps passed
// on it is a point), or hold their breath through a short one: the hand out and held steady from
// portal to portal is "held your breath!".
import * as THREE from 'three';
import type { DecorCtx } from './decor';
import type { TunnelPlan } from './sights-plan';
import type { Sight, SightCtx } from './sights';
import type { Track } from './track';
import { BORE, ROAD, EDGE, RANK, Route } from './route';
import { PGeo, SK } from './traffic-geo';
import { GROUND_MAT } from './land';
import { moment } from './moments';
import { tunnelLight, outsideLight } from './tunnel-light';
import { smoothstep } from '../../engine/rng';
import { lettering } from './side';

const SODIUM = new THREE.Color(1.0, 0.52, 0.16);
const WHITE = new THREE.Color(0.82, 0.88, 1.0);
/** The height of the row of wall lamps the hand can trace (m above the road). */
const LAMP_Y = 1.75;
/** A tunnel this long or less can be held one's breath through. */
const BREATH = 280;

const VERT = /* glsl */ `
attribute vec3 aT;
varying vec3 vT;
void main() {
  vT = aT;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const FRAG = /* glsl */ `
uniform vec3 uLamp;
uniform vec3 uDay;
uniform float uSp;
uniform float uOff;
uniform float uLen;
varying vec3 vT;
float th(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  float a = vT.x;
  float k = floor(vT.y + 0.5);
  float v = vT.z;
  if (k > 3.5 && k < 4.5) { gl_FragColor = vec4(uLamp * 2.4, 1.0); return; }
  vec3 base;
  if (k < 0.5) {
    // The walls: pale tiles up to the vault, grimy toward the road.
    float joint = max(step(0.93, fract(v / 0.3)), step(0.96, fract(a / 0.6)));
    base = mix(vec3(0.66, 0.64, 0.58), vec3(0.42, 0.41, 0.39), joint) * (0.92 + 0.12 * th(floor(vec2(a / 0.6, v / 0.3))));
    base *= mix(0.5, 1.0, smoothstep(0.3, 1.4, v));
  } else if (k < 1.5) {
    // The vault: bare concrete in rings, sooty.
    float rib = smoothstep(0.78, 0.92, abs(fract(a / 1.6) - 0.5) * 2.0);
    base = vec3(0.34, 0.33, 0.31) * (0.72 + 0.28 * rib) * (0.88 + 0.16 * th(floor(vec2(a * 1.3, v * 2.0))));
  } else if (k < 2.5) {
    base = vec3(0.12, 0.12, 0.13) * (0.85 + 0.2 * th(floor(vec2(a * 5.0, v * 5.0))));
  } else if (k < 3.5) {
    base = vec3(0.4, 0.39, 0.37);
  } else if (k < 5.5) {
    base = vec3(0.1);
  } else if (k < 6.5) {
    base = vec3(0.22, 0.22, 0.23);
  } else if (k < 7.5) {
    base = vec3(0.78);
  } else {
    // The centre line: dashed.
    base = vec3(0.78, 0.6, 0.14) * step(fract(a / 16.0), 0.75) + vec3(0.12) * (1.0 - step(fract(a / 16.0), 0.75));
  }
  // The lamps' light: a pool round each lamp along the bore (the road catches a broad spill), a little everywhere.
  float g = (fract((a - uOff) / uSp + 0.5) - 0.5) * uSp;
  float pool = exp(-g * g / (k > 1.5 && k < 2.5 ? 16.0 : 7.0));
  vec3 c = base * uLamp * (0.12 + pool * (k > 0.5 && k < 1.5 ? 0.55 : 0.95));
  // Daylight in at the portals.
  float day = 1.0 - smoothstep(1.0, 32.0, min(a, uLen - a));
  c = mix(c, base * uDay, day * day);
  gl_FragColor = vec4(c, 1.0);
}`;

/** The lining's material: one per tunnel (they share the program). */
let TUBE: THREE.ShaderMaterial | null = null;
function tubeMaterial(): THREE.ShaderMaterial {
  if (!TUBE) {
    TUBE = new THREE.ShaderMaterial({
      uniforms: { uLamp: { value: new THREE.Color() }, uDay: { value: new THREE.Color(1, 1, 1) }, uSp: { value: 9 }, uOff: { value: 4.5 }, uLen: { value: 100 } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: THREE.DoubleSide,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    });
  }
  const m = TUBE.clone();
  m.uniforms = THREE.UniformsUtils.clone(TUBE.uniforms);
  return m;
}

/** The cross-section of the bore, from the left walkway round to the right (d, y, kind, v): segments between consecutive points. */
function section(): { d: number; y: number; k: number; v: number }[] {
  const { dc, half, crown, wall } = BORE;
  const L = dc - half;
  const Rw = dc + half;
  const pts: { d: number; y: number; k: number; v: number }[] = [];
  // (Each segment takes the kind of its first point.)
  pts.push({ d: L + 0.8, y: 0.06, k: 3, v: 0 }, { d: L + 0.8, y: 0.32, k: 3, v: 0 }, { d: L, y: 0.32, k: 0, v: 0.32 }, { d: L, y: wall, k: 1, v: wall });
  const n = 14;
  for (let i = 1; i < n; i++) {
    const th = Math.PI - (i / n) * Math.PI;
    pts.push({ d: dc + Math.cos(th) * half, y: wall + Math.sin(th) * (crown - wall), k: 1, v: wall + i * 0.9 });
  }
  pts.push({ d: Rw, y: wall, k: 0, v: wall }, { d: Rw, y: 0.32, k: 3, v: 0.32 }, { d: Rw - 1, y: 0.32, k: 3, v: 0 }, { d: Rw - 1, y: 0.06, k: 3, v: 0 });
  return pts;
}

class Strip {
  pos: number[] = [];
  at: number[] = [];
  idx: number[] = [];
  quad(a: number[], b: number[], c: number[], d: number[], ta: number[], tb: number[], tc: number[], td: number[]): void {
    const o = this.pos.length / 3;
    this.pos.push(...a, ...b, ...c, ...d);
    this.at.push(...ta, ...tb, ...tc, ...td);
    this.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  mesh(mat: THREE.Material): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('aT', new THREE.Float32BufferAttribute(this.at, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.castShadow = false;
    m.receiveShadow = false;
    return m;
  }
}

/** The lining: walls, vault, walkways, road and paint, and the lamps, along the bore from s0 to s1. */
function lining(R: Route, s0: number, s1: number, sp: number, off: number, mat: THREE.Material): THREE.Mesh {
  const st = new Strip();
  const sec = section();
  const w = { x: 0, z: 0 };
  const P = (s: number, d: number, y: number) => {
    R.worldOf(s, d, w);
    return [w.x, R.roadY(s) + y, w.z];
  };
  const a0 = s0 - 0.8;
  const a1 = s1 + 0.8;
  const n = Math.max(2, Math.ceil((a1 - a0) / 2));
  for (let i = 0; i < n; i++) {
    const sa = a0 + ((a1 - a0) * i) / n;
    const sb = a0 + ((a1 - a0) * (i + 1)) / n;
    const ua = sa - s0;
    const ub = sb - s0;
    for (let j = 0; j + 1 < sec.length; j++) {
      const p = sec[j];
      const q = sec[j + 1];
      st.quad(P(sa, p.d, p.y), P(sb, p.d, p.y), P(sb, q.d, q.y), P(sa, q.d, q.y), [ua, p.k, p.v], [ub, p.k, p.v], [ub, p.k, q.v], [ua, p.k, q.v]);
    }
    // The road, and its paint on top.
    const road = (d0: number, d1: number, y: number, k: number) => st.quad(P(sa, d0, y), P(sb, d0, y), P(sb, d1, y), P(sa, d1, y), [ua, k, d0], [ub, k, d0], [ub, k, d1], [ua, k, d1]);
    road(BORE.dc - BORE.half + 0.8, BORE.dc + BORE.half - 1, 0.06, 2);
    road(EDGE + 0.05, EDGE + 0.2, 0.07, 7);
    road(ROAD.far + 0.08, ROAD.far + 0.2, 0.07, 7);
    road(ROAD.centre - 0.07, ROAD.centre + 0.07, 0.07, 8);
    // A cable tray along the right wall over the lamps: a dark line to follow them by.
    const dW = BORE.dc + BORE.half - 0.05;
    st.quad(P(sa, dW, 2.2), P(sb, dW, 2.2), P(sb, dW, 2.28), P(sa, dW, 2.28), [ua, 6, 0], [ub, 6, 0], [ub, 6, 0], [ua, 6, 0]);
  }
  // The lamps: a row along the right wall (the one the hand can trace), and two along the vault.
  const dR = BORE.dc + BORE.half - 0.07;
  for (let s = s0 + off; s < s1; s += sp) {
    const u = s - s0;
    const L = [u, 4, 0];
    st.quad(P(s - 0.32, dR, LAMP_Y - 0.08), P(s + 0.32, dR, LAMP_Y - 0.08), P(s + 0.32, dR, LAMP_Y + 0.08), P(s - 0.32, dR, LAMP_Y + 0.08), L, L, L, L);
    for (const th of [1.05, 2.09]) {
      const cy = BORE.wall + Math.sin(th) * (BORE.crown - BORE.wall) - 0.06;
      const cd = BORE.dc + Math.cos(th) * BORE.half * 0.985;
      const nd = Math.sin(th) * 0.16;
      const ny = -Math.cos(th) * 0.16 * 0.5;
      st.quad(P(s - 0.65, cd - nd, cy + ny), P(s + 0.65, cd - nd, cy + ny), P(s + 0.65, cd + nd, cy - ny), P(s - 0.65, cd + nd, cy - ny), L, L, L, L);
    }
  }
  return st.mesh(mat);
}

/** A portal: the face round the arch, the arch's ring and soffit, a coping, a date stone and wing walls into the hillside. */
function portal(g: PGeo, R: Route, s: number, exit: boolean, style: 'stone' | 'concrete'): { x: number; y: number; z: number; yaw: number } {
  const w = R.worldOf(s, BORE.dc);
  const h = R.at(s).h;
  const y0 = R.roadY(s);
  // Local frame: x into the bore, z across (to the right going in), y up from the road.
  const yaw = -h + (exit ? Math.PI : 0);
  g.place(w.x, y0, w.z, yaw);
  const { half, crown, wall, face } = BORE;
  const H = crown + 2.1;
  const col = style === 'stone' ? 0x968e80 : 0x7c7972;
  const kind = style === 'stone' ? SK.stone : SK.concrete;
  const trim = style === 'stone' ? 0x7e776c : 0x6a6762;
  const x0 = -0.45;
  const x1 = 1.2;
  const archY = (z: number) => (Math.abs(z) >= half ? wall : wall + Math.sqrt(Math.max(0, 1 - (z / half) ** 2)) * (crown - wall));
  // Piers either side of the opening, down into the ground.
  g.box(x0, x1, -0.8, wall, half, face, col, kind);
  g.box(x0, x1, -0.8, wall, -face, -half, col, kind);
  // Above the arch, in columns down to the arch line.
  const zs = [-face, -half];
  for (let i = 1; i < 16; i++) zs.push(-half + (2 * half * i) / 16);
  zs.push(half, face);
  for (let i = 0; i + 1 < zs.length; i++) {
    const za = zs[i];
    const zb = zs[i + 1];
    const ya = Math.abs(za) > half - 1e-6 && Math.abs(zb) > half - 1e-6 && (za <= -half || za >= half) && (zb <= -half || zb >= half) ? wall : archY(za);
    const yb = Math.abs(za) > half - 1e-6 && Math.abs(zb) > half - 1e-6 && (za <= -half || za >= half) && (zb <= -half || zb >= half) ? wall : archY(zb);
    g.quad([[x0, ya, za], [x0, H, za], [x0, H, zb], [x0, yb, zb]], col, kind, new THREE.Vector3(-1, 0, 0));
    if (za >= -half - 1e-6 && zb <= half + 1e-6) {
      // The soffit under the arch, and a ring of voussoirs proud of the face.
      g.quad([[x0, ya, za], [x0, yb, zb], [x1, yb, zb], [x1, ya, za]], trim, kind, new THREE.Vector3(0, -1, 0));
      const r = 0.7;
      g.quad([[x0 - 0.14, ya, za], [x0 - 0.14, ya + r, za * 1.06], [x0 - 0.14, yb + r, zb * 1.06], [x0 - 0.14, yb, zb]], trim, kind, new THREE.Vector3(-1, 0, 0));
      g.quad([[x0 - 0.14, ya, za], [x0 - 0.14, yb, zb], [x0, yb, zb], [x0, ya, za]], trim, kind, new THREE.Vector3(0, -1, 0));
    }
  }
  // Coping along the top, pilasters at the sides.
  g.box(x0 - 0.2, x1, H, H + 0.32, -face - 0.25, face + 0.25, trim, kind);
  for (const sgn of [-1, 1]) {
    g.box(x0 - 0.3, x0, -0.8, H, sgn > 0 ? face - 1.1 : -face, sgn > 0 ? face : -face + 1.1, trim, kind);
    // A wing wall running out and forward into the hillside, stepping down.
    const a = 0.62;
    const L = 9;
    const zA = sgn * face;
    const zB = sgn * (face + Math.sin(a) * L);
    const xB = x0 - Math.cos(a) * L;
    const t = 0.7;
    const top0 = H - 0.4;
    const top1 = 1.2;
    g.quad([[x0, -0.8, zA], [x0, top0, zA], [xB, top1, zB], [xB, -0.8, zB]], col, kind, new THREE.Vector3(-Math.sin(a), 0, -sgn * Math.cos(a)));
    g.quad([[x0, top0, zA], [x0 + t, top0, zA + sgn * t * 0.3], [xB + t, top1, zB + sgn * t * 0.3], [xB, top1, zB]], trim, kind, new THREE.Vector3(0, 1, 0));
  }
  // The date stone over the arch.
  g.box(x0 - 0.18, x0, crown + 0.6, crown + 1.35, -0.95, 0.95, 0xc4bcaa, SK.plain);
  g.place(null);
  return { x: w.x, y: y0, z: w.z, yaw };
}

/** The year cut in the date stone. */
function dateStone(year: number, name: string): THREE.Mesh {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 96;
  const tex = new THREE.CanvasTexture(cv);
  lettering(tex, (x) => {
    x.fillStyle = '#c4bcaa';
    x.fillRect(0, 0, 256, 96);
    x.fillStyle = '#5a5448';
    x.textAlign = 'center';
    x.font = 'bold 44px Georgia, serif';
    x.fillText(String(year), 128, 58);
    x.font = '18px Georgia, serif';
    x.fillText(name.toUpperCase(), 128, 84);
  });
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.68), new THREE.MeshLambertMaterial({ map: tex }));
  m.rotation.y = -Math.PI / 2;
  return m;
}

const NAMES = ['Ridge', 'Gap', 'Notch', 'Saddle', 'Spur', 'Pass', 'Knob', 'Crest'];

/** A lid of the hill's own ground over the slot the land leaves open over the bore. */
function lid(c: DecorCtx, s0: number, s1: number): THREE.Mesh {
  const R = c.route;
  const L = BORE.slot + 2.6;
  const cols = 8;
  const a0 = s0 + 0.6;
  const a1 = s1 - 0.6;
  const rows = Math.max(2, Math.ceil((a1 - a0) / 2));
  const pos: number[] = [];
  const col: number[] = [];
  const snow: number[] = [];
  const red: number[] = [];
  const H: number[] = [];
  const w = { x: 0, z: 0 };
  // The ground's colour either side, every few rows (the lid takes it across).
  const sideCol: [THREE.Color, THREE.Color][] = [];
  for (let i = 0; i <= rows; i += 4) {
    const s = a0 + ((a1 - a0) * i) / rows;
    const out: THREE.Color[] = [];
    for (const sg of [-1, 1]) {
      R.worldOf(s, BORE.dc + sg * (L + 1.5), w);
      out.push(c.land.colour(w.x, w.z, 2));
    }
    sideCol.push([out[0], out[1]]);
  }
  const tc = new THREE.Color();
  for (let i = 0; i <= rows; i++) {
    const s = a0 + ((a1 - a0) * i) / rows;
    const k = Math.min(sideCol.length - 1, Math.floor(i / 4));
    const k2 = Math.min(sideCol.length - 1, k + 1);
    const f = (i % 4) / 4;
    for (let j = 0; j <= cols; j++) {
      const u = j / cols;
      const d = BORE.dc - L + 2 * L * u;
      R.worldOf(s, d, w);
      const T = R.terrain(w.x, w.z);
      // (Never down into the bore: by the portals, where the ridge is still rising, it's a roof over the vault.)
      const y = Math.max(T.fill === T.fill ? T.fill : T.h, R.roadY(s) + BORE.crown + 0.9) + 0.12;
      pos.push(w.x, y, w.z);
      H.push(y);
      const ca = tc.copy(sideCol[k][0]).lerp(sideCol[k2][0], f);
      const cb = new THREE.Color().copy(sideCol[k][1]).lerp(sideCol[k2][1], f);
      ca.lerp(cb, u);
      col.push(ca.r, ca.g, ca.b);
      snow.push(1);
      red.push(Math.min(1, T.w[11] + T.w[10] * 0.8));
    }
  }
  const idx: number[] = [];
  const W = cols + 1;
  for (let i = 0; i < rows; i++)
    for (let j = 0; j < cols; j++) {
      const a = i * W + j;
      idx.push(a, a + 1, a + W, a + 1, a + W + 1, a + W);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aSnowW', new THREE.Float32BufferAttribute(snow, 1));
  g.setAttribute('aWet', new THREE.Float32BufferAttribute(new Array(snow.length).fill(0), 1));
  g.setAttribute('aRed', new THREE.Float32BufferAttribute(red, 1));
  g.setAttribute('aRock', new THREE.Float32BufferAttribute(new Array(snow.length).fill(0), 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  // (Face up whichever way the rows ran.)
  const nrm = g.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i < nrm.count; i++) if (nrm.getY(i) < 0) nrm.setXYZ(i, -nrm.getX(i), -nrm.getY(i), -nrm.getZ(i));
  const m = new THREE.Mesh(g, GROUND_MAT);
  m.material.side;
  m.receiveShadow = true;
  return m;
}

/** A throwaway piece of each new material (warm.ts compiles them under the title card). */
export function warmTunnelKit(): THREE.Object3D[] {
  const st = new Strip();
  st.quad([0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]);
  return [st.mesh(tubeMaterial()), dateStone(1931, 'Ridge')];
}

export function buildTunnel(c: DecorCtx, p: TunnelPlan): Sight {
  const R = c.route;
  const t = p.t;
  const group = new THREE.Group();
  c.world.add(group);
  const sp = t.lamp === 'sodium' ? 9 : 7;
  const off = sp / 2;
  const lamp = t.lamp === 'sodium' ? SODIUM : WHITE;
  const mat = tubeMaterial();
  mat.uniforms.uLamp.value.copy(lamp);
  mat.uniforms.uSp.value = sp;
  mat.uniforms.uOff.value = off;
  mat.uniforms.uLen.value = t.s1 - t.s0;
  group.add(lining(R, t.s0, t.s1, sp, off, mat));
  const g = new PGeo();
  const name = NAMES[t.seed % NAMES.length];
  const ends = [portal(g, R, t.s0, false, t.style), portal(g, R, t.s1, true, t.style)];
  const faces = g.mesh(true);
  if (faces) group.add(faces);
  const stones: THREE.Mesh[] = [];
  for (const e of ends) {
    const ds = dateStone(t.year, name);
    const holder = new THREE.Group();
    holder.position.set(e.x, e.y, e.z);
    holder.rotation.y = e.yaw;
    ds.position.set(-0.64, BORE.crown + 0.97, 0);
    holder.add(ds);
    group.add(holder);
    stones.push(ds);
  }
  group.add(lid(c, t.s0, t.s1));

  const id = `tunnel:lamps:${p.index}`;
  const len = t.s1 - t.s0;
  const w = { x: 0, z: 0 };
  const sp2: [number, number] = [0, 0];
  let lastLamp = NaN;
  let rode = 0;
  // Holding one's breath: the hand out from the first portal, steady, to the last.
  let breath: { tip0: [number, number] | null; max: number; ok: boolean } | null = null;
  let wasIn = false;
  let breathDone = false;

  const sight: Sight = {
    kind: 'tunnel',
    from: t.s0,
    to: t.s1,
    update(x: SightCtx) {
      const s = x.car.s;
      // The light: in from the portal, the lamps sweeping by, out again at the far end.
      const depth = Math.min(s - t.s0, t.s1 - s);
      const inside = s > t.s0 - 8 && s < t.s1 + 8;
      if (inside) {
        tunnelLight.owner = p.index;
        tunnelLight.k = smoothstep(-6, 26, depth) * (len < 40 ? 0.6 : 1);
        tunnelLight.roof = smoothstep(-0.5, 3, depth);
        tunnelLight.color.copy(lamp);
        // The child sits a little behind the car's middle; the lamps are on the right-hand wall.
        const ph = (s - 0.6 - (t.s0 + off)) / sp;
        const f = ph - Math.floor(ph);
        const dd = Math.min(f, 1 - f) * sp;
        tunnelLight.pulse = Math.exp(-(dd * dd) / 5);
        tunnelLight.sweep = -260 + (1 - f) * 1860;
      } else if (tunnelLight.owner === p.index) {
        tunnelLight.owner = -1;
        tunnelLight.k = 0;
        tunnelLight.roof = 0;
        tunnelLight.pulse = 0;
      }
      mat.uniforms.uDay.value.copy(outsideLight);
      // Riding the row of lamps: each lamp that passes under the fingers, and every other one a point.
      const rt = (window as unknown as { __rt?: { hand?: { following?: { id: string } | null; handY: number }; hits?: { id: string; y: number }[] } }).__rt;
      const n = Math.floor((s - t.s0 - off) / sp);
      if (inside && x.tip && n !== lastLamp && !Number.isNaN(lastLamp)) {
        const hit = rt?.hits?.find((h) => h.id === id);
        const hy = rt?.hand?.handY ?? 9;
        if (hit && Math.abs(hit.y - hy) < 0.06) {
          rode++;
          const ls = t.s0 + off + (n + 1) * sp;
          R.worldOf(ls, BORE.dc + BORE.half - 0.1, w);
          const ly = R.roadY(ls) + LAMP_Y;
          if (rode % 2 === 0 && x.see(w.x, ly, w.z)) moment({ label: rode >= 10 ? 'lamps all the way' : 'tunnel lamps', pts: rode >= 10 ? 2 : 1, x: w.x, y: ly, z: w.z });
        } else rode = 0;
      }
      lastLamp = n;
      // Holding one's breath through a short tunnel.
      const isIn = s > t.s0 && s < t.s1;
      if (isIn && !wasIn) breath = len <= BREATH ? { tip0: null, max: 0, ok: true } : null;
      if (breath && isIn) {
        if (!x.tip) breath.ok = false;
        else if (s > t.s0 + 12) {
          if (!breath.tip0) breath.tip0 = [x.tip[0], x.tip[1]];
          else breath.max = Math.max(breath.max, Math.hypot(x.tip[0] - breath.tip0[0], x.tip[1] - breath.tip0[1]));
        }
      }
      if (!isIn && wasIn && s >= t.s1 && breath && breath.ok && breath.tip0 && (breath.max < 90 || x.mode !== 'play') && !breathDone) {
        breathDone = true;
        // The words come up in the daylight just outside, by the window.
        R.worldOf(s + 9, 3.5, w);
        const y = R.roadY(s + 9) + 1.6;
        moment({ label: 'held your breath!', pts: 5, x: w.x, y, z: w.z });
      }
      if (!isIn && wasIn) breath = null;
      wasIn = isIn;
    },
    touchables(x, out) {
      // The next few lamps along the wall, while in (or nearly in) the bore.
      const s = x.car.s;
      if (s < t.s0 - 30 || s > t.s1) return;
      const n0 = Math.ceil((s - t.s0 - off) / sp);
      for (let k = n0; k < n0 + 4; k++) {
        const ls = t.s0 + off + k * sp;
        if (ls > t.s1) break;
        R.worldOf(ls, BORE.dc + BORE.half - 0.1, w);
        const q = x.screen(w.x, R.roadY(ls) + LAMP_Y, w.z, sp2);
        if (q) out.push([q[0], q[1]]);
      }
    },
    tracks(s: number): Track[] {
      if (s < t.s0 - 60 || s > t.s1 + 5) return [];
      const car = R.at(s);
      const oy = R.roadY(s);
      const from = Math.max(t.s0 + 1, s - 10);
      const to = Math.min(t.s1 - 1, s + 70);
      if (to <= from) return [];
      const ww = { x: 0, z: 0 };
      return [
        {
          kind: 'lamps',
          id,
          rank: RANK.lamps,
          from,
          to,
          step: 1.5,
          at(u: number, v: THREE.Vector3) {
            R.worldOf(u, BORE.dc + BORE.half - 0.1, ww);
            v.set(ww.x - car.x, R.roadY(u) + LAMP_Y - oy, ww.z - car.z);
            return true;
          },
        },
      ];
    },
    dispose() {
      if (tunnelLight.owner === p.index) {
        tunnelLight.owner = -1;
        tunnelLight.k = 0;
        tunnelLight.roof = 0;
      }
      group.removeFromParent();
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.geometry.dispose();
      });
      mat.dispose();
      for (const ds of stones) {
        (ds.material as THREE.MeshLambertMaterial).map?.dispose();
        (ds.material as THREE.Material).dispose();
      }
    },
  };
  return sight;
}
