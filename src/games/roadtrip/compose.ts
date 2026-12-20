// The frame: the world rendered at the picture's resolution, the painted car and
// hand laid over it (windows open), then one finishing pass: the side window's
// glass (it winds up when rain or snow comes: drops bead and run back along it,
// snowflakes stick and melt, the edges mist, the world softens behind it), the
// light inside the car for the time of day, a warm grade, and a fine ordered
// dither with stepped colour, the pixel-art finish.
import * as THREE from 'three';
import { LAYOUT, TABLET_BOX } from './interior';
import { env } from './env';
import { clock } from './weather';
import { GRADE, GRADE_GLSL } from './grade';

const MAXP = 10;
type P2 = [number, number];
/** Optional parts of the layout (the interior may or may not define them). */
const L = LAYOUT as typeof LAYOUT & { glassFront?: P2[]; divider?: P2[] };

const FRAG = /* glsl */ `
  uniform sampler2D world;
  uniform sampler2D over;
  // The cabin's own lights (premultiplied), added untinted: the dash at night, the tablet when it wakes.
  uniform sampler2D glowT;
  uniform float glowK;
  uniform float tabK;
  uniform vec4 tabBox;
  uniform vec3 tint;
  uniform float levels;
  uniform float dith;
  uniform float warm;
  uniform vec2 res;
  // The glass: its top edge line (reference coordinates), how far it has risen, and the window openings.
  uniform vec2 g0;
  uniform vec2 g1;
  uniform float travel;
  uniform float win;
  uniform float leftX;
  uniform vec2 gf0;
  uniform vec2 gf1;
  uniform vec2 dv0;
  uniform vec2 dv1;
  uniform vec2 rearP[${MAXP}];
  uniform int rearN;
  uniform vec2 quarP[${MAXP}];
  uniform int quarN;
  uniform float time;
  uniform float speed;
  uniform float drops;
  uniform float flakes;
  uniform float mist;
  uniform float soft;
  uniform float flash;
  // The child's arm (hand3d.ts), drawn in its own pass: the part past the window plane, and the part in the car
  // (premultiplied, display colour); and its shadow on the door and sill.
  uniform sampler2D handA;
  uniform sampler2D handB;
  uniform vec2 shadowOff;
  uniform float shadowK;
  // The film grade (grade.ts).
  uniform float exposure;
  uniform float grain;
  uniform float vignette;
  // The part of the 16:9 picture that is on screen (only that is rendered): its offset and size in
  // the full picture's uv. And 1 for the view from the back seat, 0 for the view from outside the car.
  uniform vec4 crop;
  uniform float cabin;
  varying vec2 vUv;
  ${GRADE_GLSL}
  vec3 toSRGB(vec3 c) {
    c = clamp(c, 0.0, 1.0);
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
  }
  float bayer4(vec2 p) {
    int i = int(mod(p.y, 4.0)) * 4 + int(mod(p.x, 4.0));
    float m[16] = float[16](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
    return (m[i] + 0.5) / 16.0;
  }
  float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float h2(vec2 p) { return fract(sin(dot(p, vec2(269.5, 183.3))) * 43758.5453); }
  float h3(vec2 p) { return fract(sin(dot(p, vec2(419.2, 371.9))) * 43758.5453); }
  float lineX(vec2 a, vec2 b, float y) { return a.x + (y - a.y) * (b.x - a.x) / (b.y - a.y); }
  bool inPoly(vec2 p, vec2 P[${MAXP}], int n) {
    bool c = false;
    for (int i = 0; i < ${MAXP}; i++) {
      if (i >= n) break;
      vec2 a = P[i];
      vec2 b = P[int(mod(float(i + n - 1), float(n)))];
      if (((a.y > p.y) != (b.y > p.y)) && (p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x)) c = !c;
    }
    return c;
  }
  float segD(vec2 p, vec2 a, vec2 b) {
    vec2 ab = b - a;
    float t = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0);
    return length(p - a - ab * t);
  }
  vec3 worldAt(vec2 uv) {
    // Graded once per tap without grain (the grain goes on once, below).
    vec3 w = rtGrade(texture2D(world, uv).rgb, uv, gl_FragCoord.xy, time, exposure, 0.0, vignette);
    return mix(w, w * vec3(1.06, 1.0, 0.9) + vec3(0.02, 0.012, 0.0), warm);
  }
  // The arm's layers are linear light, premultiplied: graded like the world.
  vec4 gradeArm(vec4 h) {
    if (h.a < 1e-4) return vec4(0.0);
    vec3 c = rtGrade(h.rgb / h.a, vUv, gl_FragCoord.xy, time, exposure, 0.0, vignette);
    c = mix(c, c * vec3(1.06, 1.0, 0.9) + vec3(0.02, 0.012, 0.0), warm);
    return vec4(c * h.a, h.a);
  }
  void main() {
    vec2 fUv = crop.xy + vUv * crop.zw;
    vec3 w = worldAt(vUv);
    w += (rtGradeHash(gl_FragCoord.xy + fract(time * 0.618) * 311.0) - 0.5) * grain * (1.0 - 0.6 * dot(w, vec3(0.333)));
    // The arm out in the air is part of the world out there: behind the glass, the frame, the pillar.
    vec4 ha = gradeArm(texture2D(handA, vUv) * cabin);
    w = w * (1.0 - ha.a) + ha.rgb;
    vec4 o = texture2D(over, fUv) * cabin;
    vec2 texel = 1.0 / res;
    // Reference coordinates (1344 x 756, y down) and the size of one screen pixel in them.
    vec2 r = vec2(fUv.x * 1344.0, (1.0 - fUv.y) * 756.0);
    float rp = 1344.0 * crop.z / res.x;
    float slope = (g1.y - g0.y) / (g1.x - g0.x);
    float oldEdge = g0.y + (r.x - g0.x) * slope;
    float edge = oldEdge - travel;
    // The moving pane: under its top edge, behind its front edge, in front
    // of the divider post; its front top corner is rounded. The quarter light behind is fixed glass.
    // (The front edge slides up its channel, so it stays on the same line as the pane rises.)
    float fx = lineX(gf0, gf1, r.y);
    float R = 9.0;
    vec2 k = vec2(r.x - fx, r.y - edge);
    bool corner = k.x < R && k.y < R && length(vec2(R) - k) > R;
    bool inPane = r.x > leftX && r.y > edge && r.x > fx && r.x < lineX(dv0, dv1, r.y) + 6.0 && !corner;
    bool inQuar = inPoly(r, quarP, quarN);
    bool side = cabin > 0.5 && (inPane || inQuar);
    float lightK = clamp(dot(tint, vec3(0.333)), 0.15, 1.0);
    // (Once the window moves, the frame is given the cabin painted without its lowered glass,
    // and the whole pane, edges and all, is drawn here.)
    if (side) {
      // Pane coordinates in screen pixels: they rise with the glass, so drops ride it.
      // Drops are drawn on a grid of whole art pixels (2 when the picture is at full size, 1 at half).
      float unit = rp * max(1.0, floor(2.0 / rp + 0.5));
      vec2 pane = floor(vec2(r.x, r.y + (inPane ? travel : 0.0)) / unit) + 0.5;
      // Mist creeping in from the frame.
      float dm = 1e4;
      for (int k = 0; k < ${MAXP}; k++) {
        if (k >= rearN) break;
        dm = min(dm, segD(r, rearP[k], rearP[int(mod(float(k + 1), float(rearN)))]));
      }
      float dq = 1e4;
      for (int k = 0; k < ${MAXP}; k++) {
        if (k >= quarN) break;
        dq = min(dq, segD(r, quarP[k], quarP[int(mod(float(k + 1), float(quarN)))]));
      }
      float mottle = 0.8 + 0.2 * sin(pane.x * 0.09 + sin(pane.y * 0.05) * 3.0) + 0.15 * sin(pane.y * 0.13 + pane.x * 0.02);
      float m = mist * (1.0 - smoothstep(0.0, 90.0, min(dm, dq) * mottle));
      // The world softens behind closed glass in heavy weather.
      float sf = clamp(soft + m * 0.8, 0.0, 1.0);
      if (sf > 0.0) {
        vec3 b = w * 0.36;
        b += (worldAt(vUv + vec2(texel.x, 0.0)) + worldAt(vUv - vec2(texel.x, 0.0)) + worldAt(vUv + vec2(0.0, texel.y)) + worldAt(vUv - vec2(0.0, texel.y))) * 0.12;
        b += (worldAt(vUv + texel * 1.5) + worldAt(vUv - texel * 1.5) + worldAt(vUv + vec2(texel.x, -texel.y) * 1.5) + worldAt(vUv + vec2(-texel.x, texel.y) * 1.5)) * 0.04;
        float l = dot(b, vec3(0.3, 0.55, 0.15));
        b = mix(b, vec3(l) * vec3(0.96, 0.99, 1.03), 0.25) + vec3(0.03) * lightK;
        w = mix(w, b, sf);
      }
      w = mix(w, vec3(0.78, 0.82, 0.86) * (0.35 + 0.65 * lightK), m * 0.55);
      // The moving pane's own tint and long reflections (while it's down, the painted cabin has them).
      if (inPane && win > 0.01) {
        w = mix(w, vec3(0.667, 0.784, 0.839), 0.16 * (0.5 + 0.5 * lightK));
        float band = fract((pane.y * rp - r.x * 0.3) / 34.0);
        float bi = floor((pane.y * rp - r.x * 0.3) / 34.0);
        float sw = 0.04 + 0.06 * h1(vec2(bi, 3.0));
        w = mix(w, vec3(0.91, 0.957, 0.973), smoothstep(sw, 0.0, abs(band - 0.5)) * (0.05 + 0.07 * h2(vec2(bi, 1.0))) * lightK);
      }
      // ---- Water on the glass ----
      float sp = clamp(speed / 17.0, 0.0, 1.4);
      vec2 dir = normalize(vec2(sp * 1.7 + 0.05, 1.0));
      vec2 perp = vec2(-dir.y, dir.x);
      float wetness = 0.0;
      vec2 lens = vec2(0.0);
      float lensR = 0.0;
      float shade = 0.0;
      if (drops > 0.0) {
        // Beads sitting on the glass, coming and going.
        vec2 cell = floor(pane / 10.0);
        float ep = floor(time * 0.07 + h3(cell) * 9.0);
        vec2 ck = cell + ep * 17.0;
        if (h1(ck) < drops * 0.5) {
          vec2 c = cell * 10.0 + 2.5 + vec2(h2(ck), h3(ck)) * 5.0;
          float rad = 0.9 + 2.2 * h2(ck + 3.1) * h2(ck + 3.1) * (0.6 + 0.4 * drops);
          vec2 dd = pane - c;
          if (length(dd) < rad) { lens = dd; lensR = rad; shade = dd.y / rad; }
        }
        // Runners: drops blown back along the glass, a wet trail behind each.
        float u = dot(pane, perp);
        float v = dot(pane, dir);
        float lane = floor(u / 9.0);
        float lh = h1(vec2(lane, 7.7));
        if (lh < drops * 0.75) {
          float lc = (lane + 0.3 + 0.4 * h2(vec2(lane, 1.3))) * 9.0 + sin(v * 0.07 + lh * 30.0) * 1.3;
          float du = u - lc;
          float L = 120.0 + 90.0 * h3(vec2(lane, 2.0));
          float head = mod(time * (5.0 + sp * 35.0) * (0.6 + 0.8 * lh) + lh * 900.0, L);
          float dv = mod(head - v, L);
          float rr = 1.3 + 1.0 * h2(vec2(lane, 9.0));
          if (du * du + dv * dv * 0.5 < rr * rr) { lens = vec2(du, -dv) ; lensR = rr; shade = 0.2; }
          else if (dv > 0.0 && dv < 15.0 + 35.0 * lh && abs(du) < 0.6) wetness = 1.0 - dv / (15.0 + 35.0 * lh);
        }
      }
      if (lensR > 0.0) {
        // A drop is a tiny lens: the world upside down and squeezed, a dark rim, a bright point.
        vec3 inside = worldAt(vUv + (vec2(-lens.x, lens.y) * 2.2 + vec2(0.0, 4.0)) * texel * unit / rp);
        inside = inside * 1.08 + vec3(0.04) * lightK;
        float rim = smoothstep(lensR - 0.9, lensR, length(lens));
        w = mix(inside, inside * 0.55, rim * clamp(0.4 + shade, 0.0, 1.0));
        if (lensR > 1.2 && lens.x < 0.0 && lens.y < 0.0 && length(lens + vec2(0.5)) < 0.75) w = mix(w, vec3(1.0), 0.7 * lightK + 0.2);
      }
      w = mix(w, w * 0.82 + vec3(0.06) * lightK, wetness * 0.6);
      // ---- Snowflakes stuck to the glass, melting to beads ----
      if (flakes > 0.0) {
        vec2 cell = floor(pane / 11.0);
        float lifeT = time / (9.0 + 6.0 * h2(cell)) + h3(cell) * 5.0;
        vec2 ck = cell + floor(lifeT) * 13.0;
        float life = fract(lifeT);
        // More stick low on the glass and near the frame.
        float bias = 0.35 + 0.65 * smoothstep(0.0, 300.0, r.y - edge) + m;
        if (h1(ck) < flakes * 0.32 * bias) {
          vec2 c = floor(cell * 11.0 + 2.0 + vec2(h2(ck), h3(ck)) * 7.0);
          vec2 q = floor(pane) - c;
          float kind = h2(ck + 5.0);
          float aq = abs(q.x) + abs(q.y);
          // A few shapes: a crystal, a clump, a speck, a soft blob.
          bool on = kind < 0.18 ? (aq <= 1.0 || (abs(q.x) == abs(q.y) && abs(q.x) == 1.0 && h1(ck + q) < 0.5))
                  : kind < 0.45 ? (q.x >= 0.0 && q.y >= 0.0 && q.x <= 1.0 && q.y <= 1.0)
                  : kind < 0.75 ? (q.x == 0.0 && q.y == 0.0)
                  : (aq <= 1.0 && h1(ck + q * 3.1) < 0.7);
          bool star = kind < 0.08 && ((abs(q.x) == 2.0 && q.y == 0.0) || (abs(q.y) == 2.0 && q.x == 0.0));
          float melt = smoothstep(0.5, 0.85, life);
          float a = (1.0 - smoothstep(0.85, 1.0, life)) * smoothstep(0.0, 0.03, life) * (0.6 + 0.4 * h3(ck + 1.0));
          vec3 snowC = vec3(0.95, 0.97, 1.0) * (0.3 + 0.7 * lightK);
          if (on || star) w = mix(w, snowC, a * (1.0 - melt) * (star ? 0.55 : 0.9));
          // Melting: a little bead of water where it was, slipping down.
          vec2 mq = q - vec2(0.0, floor(melt * 3.0));
          if (melt > 0.0 && mq.x == 0.0 && (mq.y == 0.0 || mq.y == 1.0)) w = mix(w, w * 0.72 + vec3(0.14) * lightK, a * melt * (mq.y == 0.0 ? 1.0 : 0.6));
        }
      }
      // ---- The pane's top edge, catching the light ----
      if (win > 0.01 && inPane) {
        // Distance in from the edge (reference px): the top, the front, and round the corner.
        // As painted on the lowered glass (cabin-side's paintPane): a bright 2.5 px edge, a dark line inside.
        float e = min(r.y - edge, r.x - fx);
        if (k.x < R && k.y < R) e = R - length(vec2(R) - k);
        if (e < max(2.5, rp)) w = mix(w, vec3(0.62, 0.863, 0.918) * (0.35 + 0.65 * lightK), 0.95);
        else if (e < max(4.5, 2.0 * rp)) w = mix(w, vec3(0.165, 0.235, 0.267), 0.55);
      }
    }
    // Lightning: a faint flicker on everything outside.
    w += vec3(0.05, 0.055, 0.07) * flash;
    vec4 gl = texture2D(glowT, fUv) * cabin;
    float gk = (r.x > tabBox.x && r.x < tabBox.z && r.y > tabBox.y && r.y < tabBox.w) ? max(glowK, tabK) : glowK;
    vec3 L = gl.rgb * gk;
    // The light falls on the painted surfaces (and a little glows on its own, over the open glass too).
    // The arm lying over the door casts a soft shadow on it.
    float sh = 0.0;
    if (shadowK > 0.0) {
      vec2 so = shadowOff / vec2(1344.0, -756.0) / crop.zw;
      sh = texture2D(handB, vUv - so).a * 0.4 + (texture2D(handB, vUv - so * 1.6 + vec2(texel.x * 3.0, 0.0)).a + texture2D(handB, vUv - so * 1.6 - vec2(texel.x * 3.0, 0.0)).a + texture2D(handB, vUv - so * 0.6 + vec2(0.0, texel.y * 3.0)).a) * 0.2;
    }
    vec3 c = mix(w, o.rgb * (tint + L * 1.5) * (1.0 - sh * shadowK), o.a) + L * 0.3;
    // The arm in the car, over everything painted.
    vec4 hb = gradeArm(texture2D(handB, vUv) * cabin);
    c = c * (1.0 - hb.a) + hb.rgb;
    c = floor(c * levels + 0.5 + (bayer4(gl_FragCoord.xy) - 0.5) * dith) / levels;
    gl_FragColor = vec4(c, 1.0);
  }`;

const pad = (pts: [number, number][]) => {
  const a = pts.slice(0, MAXP).map(([x, y]) => new THREE.Vector2(x, y));
  while (a.length < MAXP) a.push(new THREE.Vector2());
  return a;
};

export class Compose {
  /** The world (4× MSAA: leaves and grass use alpha-to-coverage). */
  readonly target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, samples: 4, depthBuffer: true });
  readonly overlay = document.createElement('canvas');
  readonly octx: CanvasRenderingContext2D;
  /** The cabin's own lights (see paintGlow): repaint it, then call glowChanged(). */
  readonly glow = document.createElement('canvas');
  readonly gctx: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private gtex: THREE.CanvasTexture;
  private quadScene = new THREE.Scene();
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  readonly u = {
    world: { value: this.target.texture as THREE.Texture },
    over: { value: null as THREE.Texture | null },
    glowT: { value: null as THREE.Texture | null },
    glowK: { value: 0 },
    tabK: { value: 0 },
    tabBox: { value: new THREE.Vector4(...TABLET_BOX) },
    tint: { value: new THREE.Color(1, 1, 1) },
    levels: { value: 44 },
    dith: { value: 0.9 },
    warm: { value: 0.3 },
    res: { value: new THREE.Vector2(1, 1) },
    g0: { value: new THREE.Vector2(...LAYOUT.glass[0]) },
    g1: { value: new THREE.Vector2(...LAYOUT.glass[1]) },
    travel: { value: 0 },
    win: { value: 0 },
    leftX: { value: Math.min(...LAYOUT.rear.map((p) => p[0])) - 8 },
    gf0: { value: new THREE.Vector2(...(L.glassFront?.[0] ?? [LAYOUT.glass[0][0], LAYOUT.glass[0][1]])) },
    gf1: { value: new THREE.Vector2(...(L.glassFront?.[1] ?? [LAYOUT.glass[0][0] + 1e-3, LAYOUT.glass[0][1] + 100])) },
    dv0: { value: new THREE.Vector2(...(L.divider?.[0] ?? LAYOUT.rear[4])) },
    dv1: { value: new THREE.Vector2(...(L.divider?.[3] ?? LAYOUT.rear[5])) },
    rearP: { value: pad(LAYOUT.rear) },
    rearN: { value: Math.min(MAXP, LAYOUT.rear.length) },
    quarP: { value: pad(LAYOUT.quarter) },
    quarN: { value: Math.min(MAXP, LAYOUT.quarter.length) },
    time: { value: 0 },
    speed: { value: 0 },
    drops: { value: 0 },
    flakes: { value: 0 },
    mist: { value: 0 },
    soft: { value: 0 },
    flash: { value: 0 },
    exposure: { value: GRADE.exposure },
    grain: { value: GRADE.grain },
    vignette: { value: GRADE.vignette },
    crop: { value: new THREE.Vector4(0, 0, 1, 1) },
    cabin: { value: 1 },
    handA: { value: null as THREE.Texture | null },
    handB: { value: null as THREE.Texture | null },
    shadowOff: { value: new THREE.Vector2(5, 9) },
    shadowK: { value: 0.0 },
  };
  /** The child's arm, drawn in its own pass (hand3d.ts) into two layers: outside the window and inside the car. */
  hand: { render(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void } | null = null;
  private handT: THREE.WebGLRenderTarget;
  private handSamples = 4;
  private size = [1, 1];
  private keepC = new THREE.Color();
  /** How far the glass rises when closed (reference px): enough to fill the whole opening. */
  private full: number;
  private lastT = -1;

  constructor(private renderer: THREE.WebGLRenderer) {
    this.handT = this.makeHandTarget();
    this.octx = this.overlay.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(this.overlay);
    this.tex.colorSpace = THREE.NoColorSpace;
    this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter;
    this.tex.generateMipmaps = false;
    this.tex.flipY = true;
    this.u.over.value = this.tex;
    this.gctx = this.glow.getContext('2d')!;
    this.gtex = new THREE.CanvasTexture(this.glow);
    this.gtex.colorSpace = THREE.NoColorSpace;
    this.gtex.minFilter = this.gtex.magFilter = THREE.NearestFilter;
    this.gtex.generateMipmaps = false;
    this.gtex.premultiplyAlpha = true;
    this.u.glowT.value = this.gtex;
    const [g0, g1] = LAYOUT.glass;
    const lineY = (x: number) => g0[1] + ((x - g0[0]) * (g1[1] - g0[1])) / (g1[0] - g0[0]);
    this.full = Math.max(...LAYOUT.rear.map(([x, y]) => lineY(x) - y)) + 16;
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: FRAG,
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    quad.frustumCulled = false;
    this.quadScene.add(quad);
  }

  /** The arm's layers: antialiased (4 samples) in the full-resolution look, hard pixels in the pixel-art one. */
  private makeHandTarget(): THREE.WebGLRenderTarget {
    const t = new THREE.WebGLRenderTarget(this.size[0], this.size[1], {
      count: 2,
      samples: this.handSamples,
      type: THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: true,
    });
    for (const x of t.textures) (x.colorSpace = THREE.NoColorSpace), (x.generateMipmaps = false);
    this.u.handA.value = t.textures[0];
    this.u.handB.value = t.textures[1];
    return t;
  }

  /** Pixel art (stepped colour, strong dither) or full resolution (fine grain only). */
  setLook(pixel: boolean): void {
    const samples = pixel ? 0 : 4;
    if (samples !== this.handSamples) {
      this.handSamples = samples;
      this.handT.dispose();
      this.handT = this.makeHandTarget();
    }
    this.u.levels.value = pixel ? 44 : 160;
    this.u.dith.value = pixel ? 0.9 : 0.6;
    this.u.grain.value = pixel ? 0 : GRADE.grain;
  }

  /**
   * The picture is w × h (16:9, the cabin painting's size); only the middle visW × visH of it is on
   * screen (the rest is cropped by the window's shape), so only that is rendered: the world and the
   * arm through a camera view offset, the finish with a viewport. The canvas keeps the whole
   * picture's size (the interface lays itself out on it).
   */
  setSize(w: number, h: number, cssW: number, cssH: number, visW = w, visH = h): void {
    visW = Math.max(1, Math.min(w, Math.round(visW)));
    visH = Math.max(1, Math.min(h, Math.round(visH)));
    this.renderer.setSize(w, h, false);
    const c = this.renderer.domElement;
    c.style.width = `${cssW}px`;
    c.style.height = `${cssH}px`;
    this.whole = [w, h];
    this.vis = [visW, visH, Math.floor((w - visW) / 2), Math.floor((h - visH) / 2)];
    this.target.setSize(visW, visH);
    this.size = [visW, visH];
    this.handT.setSize(visW, visH);
    this.overlay.width = w;
    this.overlay.height = h;
    this.glow.width = w;
    this.glow.height = h;
    // (Textures keep their GPU storage at the old size: drop it so the next upload allocates the new one.)
    this.tex.dispose();
    this.gtex.dispose();
    this.tex.needsUpdate = true;
    this.gtex.needsUpdate = true;
    this.u.res.value.set(visW, visH);
    // In uv the y axis runs up: the crop's offset from the bottom.
    this.u.crop.value.set(this.vis[2] / w, (h - this.vis[3] - visH) / h, visW / w, visH / h);
  }
  private whole = [1, 1];
  /** Visible width, height, and its offset in the picture (x from the left, y from the top). */
  private vis = [1, 1, 0, 0];
  /** The view from outside the car: no cabin, no side glass, no arm layers (the arm is in the world). */
  outside = false;

  /** The glow layer was repainted: upload it once (it doesn't change frame to frame). */
  glowChanged(): void {
    this.gtex.needsUpdate = true;
  }

  /** The glass follows the weather: water and snow gather on it while it's up, and dry off after. */
  private glass(): void {
    const u = this.u;
    const dt = this.lastT < 0 ? 0 : Math.max(0, Math.min(0.5, clock.t - this.lastT));
    this.lastT = clock.t;
    const win = env.window;
    // The power window's travel, eased a touch at each end.
    const e = win * win * (3 - 2 * win);
    u.win.value = win;
    u.travel.value = e * this.full;
    u.time.value = clock.t;
    u.speed.value = clock.speed;
    if (dt === 0 && u.drops.value === 0 && u.flakes.value === 0) {
      // First frame: start as wet as the weather already is.
      u.drops.value = win > 0.5 ? Math.min(1, env.rain * 1.3) : 0;
      u.flakes.value = win > 0.5 ? Math.min(1, env.snow * 1.3) : 0;
    }
    const toward = (v: number, to: number, up: number, down: number) => (to > v ? Math.min(to, v + up * dt) : Math.max(to, v - down * dt));
    u.drops.value = toward(u.drops.value, Math.min(1, env.rain * 1.3 + env.snow * 0.25), 0.12, 0.012);
    u.flakes.value = toward(u.flakes.value, Math.min(1, env.snow * 1.3), 0.1, 0.05);
    const cold = env.snow > env.rain ? 0.25 : 0;
    u.mist.value = win * Math.min(0.85, 0.2 + (env.rain + env.snow) * 0.45 + env.fog * 0.3 + cold);
    u.soft.value = e * Math.min(0.7, Math.max(0, env.rain + env.snow - 0.35) * 1.1);
    u.flash.value = env.lightning;
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    this.glass();
    this.tex.needsUpdate = true;
    const r = this.renderer;
    const [w, h] = this.whole;
    const [vw, vh, ox, oy] = this.vis;
    const cam = camera as THREE.PerspectiveCamera;
    const crop = !this.outside && cam.isPerspectiveCamera && (vw < w || vh < h);
    if (crop) cam.setViewOffset(w, h, ox, oy, vw, vh);
    this.u.cabin.value = this.outside ? 0 : 1;
    r.setRenderTarget(this.target);
    r.render(scene, camera);
    // The arm's two layers, cleared to nothing first.
    r.setRenderTarget(this.handT);
    r.getClearColor(this.keepC);
    const ca = r.getClearAlpha();
    r.setClearColor(0x000000, 0);
    r.clear(true, true, false);
    if (this.hand && !this.outside) this.hand.render(r, camera);
    r.setClearColor(this.keepC, ca);
    if (crop) cam.clearViewOffset();
    r.setRenderTarget(null);
    // Only the visible part of the canvas is drawn (the rest is off screen).
    r.setViewport(ox, h - oy - vh, vw, vh);
    r.setScissor(ox, h - oy - vh, vw, vh);
    r.setScissorTest(true);
    r.render(this.quadScene, this.quadCam);
    r.setScissorTest(false);
    r.setViewport(0, 0, w, h);
  }
}
