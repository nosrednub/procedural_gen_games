// The frame: the world rendered at the picture's resolution, the painted car and
// hand laid over it (windows open), then one finishing pass: the side window's
// glass (it winds up when rain or snow comes: drops bead and run back along it,
// snowflakes stick and melt, the edges mist, the world softens behind it), the
// light inside the car for the time of day, a warm grade, and a fine ordered
// dither with stepped colour, the pixel-art finish.
import { tunnelLight } from './tunnel-light';
import * as THREE from 'three';
import { LAYOUT, TABLET_BOX, paintInterior } from './interior';
import { PAD } from './paint';
import { env } from './env';
import { clock } from './weather';
import { GRADE, GRADE_GLSL } from './grade';
import { Glass, WIPE_BINS } from './glass';
import { ViewWarp } from './view-warp';
import { lowerFeather } from './cabin-lower';
import { INK, inkFor } from './ink';
import { lap, now, passDrew, gpuBegin, gpuEnd } from './perf';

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
  // A tunnel's lamp passing the window: its light, and where across the cabin it falls (reference x).
  uniform vec3 tunC;
  uniform float tunX;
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
  uniform float soft;
  // The glass (glass.ts): drops and flakes (rg slope, b snow, a cover), the wiped and wet mask, the
  // condensation's level and how wide a drop's lens sees; the windscreen and its wiper.
  uniform sampler2D dropT;
  uniform sampler2D maskT;
  uniform float cond;
  uniform float lens;
  uniform float beads;
  uniform vec2 wsP[4];
  uniform vec2 wsPiv;
  uniform vec2 wsTip;
  uniform float wsBlade;
  uniform vec2 wsAng;
  uniform vec2 wsReach;
  uniform float wsSince[${WIPE_BINS}];
  uniform float wsSeed[${WIPE_BINS}];
  uniform float wsRain;
  uniform float wsSnow;
  uniform float wsCrust;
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
  // The head moved (head.ts): where each pixel finds the painting and the glass (view-warp.ts).
  uniform sampler2D warpT;
  uniform float warpK;
  // The wide painting (the cabin carried on past the picture's edges, paint.ts PAD): where the
  // lookup leaves the picture it reads this (scale and offset from the picture's uv to its own).
  uniform sampler2D wideT;
  uniform vec4 wideM;
  // The lower cabin and the child's own body below the painting (cabin-lower.ts, body3d.ts):
  // painted colour, premultiplied, already kept to where the painting ends; lit like the painting.
  uniform sampler2D handC;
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
  float vn(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h1(i), h1(i + vec2(1.0, 0.0)), f.x), mix(h1(i + vec2(0.0, 1.0)), h1(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float lineX(vec2 a, vec2 b, float y) { return a.x + (y - a.y) * (b.x - a.x) / (b.y - a.y); }
  bool inQuad(vec2 p, vec2 P[4]) {
    bool c = false;
    for (int i = 0; i < 4; i++) {
      vec2 a = P[i];
      vec2 b = P[int(mod(float(i + 3), 4.0))];
      if (((a.y > p.y) != (b.y > p.y)) && (p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x)) c = !c;
    }
    return c;
  }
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
  /*pars*/
  void main() {
    vec2 fUv = crop.xy + vUv * crop.zw;
    if (warpK > 0.5) {
      vec4 wv = texture2D(warpT, vUv);
      // (Off the warp's grid is far below the picture: the lower cabin covers it.)
      fUv = wv.a > 0.5 ? wv.xy : vec2(0.5, -1.0);
    }
    vec3 w = worldAt(vUv);
    w += (rtGradeHash(gl_FragCoord.xy + fract(time * 0.618) * 311.0) - 0.5) * grain * (1.0 - 0.6 * dot(w, vec3(0.333)));
    // The arm out in the air is part of the world out there: behind the glass, the frame, the pillar.
    vec4 ha = gradeArm(texture2D(handA, vUv) * cabin);
    w = w * (1.0 - ha.a) + ha.rgb;
    bool inPic = fUv.x >= 0.0 && fUv.x <= 1.0 && fUv.y >= 0.0 && fUv.y <= 1.0;
    vec4 o = (inPic ? texture2D(over, fUv) : texture2D(wideT, fUv * wideM.xy + wideM.zw)) * cabin;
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
      // ---- Condensation: from the frame inward, unevenly; wiped clear where a finger drew or a drop ran ----
      vec4 mk = texture2D(maskT, fUv);
      float mott = vn(r * 0.011) * 0.6 + vn(r * 0.032 + 7.0) * 0.4;
      // (It gathers low on the glass more than high.)
      float reach = cond * 380.0;
      float fd = min(dm, dq) * (1.0 - 0.35 * smoothstep(150.0, 600.0, r.y));
      float fog0 = reach > 0.0 ? clamp((reach - fd * (0.35 + 1.3 * mott)) / (reach * 0.45 + 20.0), 0.0, 1.0) * (0.75 + 0.25 * mott) : 0.0;
      // The world softens behind closed glass in heavy weather.
      float sf = clamp(soft, 0.0, 1.0);
      if (sf > 0.0) {
        vec3 b = w * 0.36;
        b += (worldAt(vUv + vec2(texel.x, 0.0)) + worldAt(vUv - vec2(texel.x, 0.0)) + worldAt(vUv + vec2(0.0, texel.y)) + worldAt(vUv - vec2(0.0, texel.y))) * 0.12;
        b += (worldAt(vUv + texel * 1.5) + worldAt(vUv - texel * 1.5) + worldAt(vUv + vec2(texel.x, -texel.y) * 1.5) + worldAt(vUv + vec2(-texel.x, texel.y) * 1.5)) * 0.04;
        float l = dot(b, vec3(0.3, 0.55, 0.15));
        b = mix(b, vec3(l) * vec3(0.96, 0.99, 1.03), 0.25) + vec3(0.03) * lightK;
        w = mix(w, b, sf);
      }
      // The moving pane's own tint and long reflections (while it's down, the painted cabin has them).
      if (inPane && win > 0.01) {
        w = mix(w, vec3(0.667, 0.784, 0.839), 0.16 * (0.5 + 0.5 * lightK));
        float band = fract((pane.y * rp - r.x * 0.3) / 34.0);
        float bi = floor((pane.y * rp - r.x * 0.3) / 34.0);
        float sw = 0.04 + 0.06 * h1(vec2(bi, 3.0));
        w = mix(w, vec3(0.91, 0.957, 0.973), smoothstep(sw, 0.0, abs(band - 0.5)) * (0.05 + 0.07 * h2(vec2(bi, 1.0))) * lightK);
      }
      // ---- Water and snow on the glass: each drop a tiny lens (the world upside down and squeezed),
      // a dark rim, a bright point; flakes white, lit by the day ----
      vec3 snowC = vec3(0.93, 0.95, 0.99) * (0.26 + 0.74 * lightK);
      // The finest beads, too many and too small to simulate (gone where water has run).
      if (beads > 0.01) {
        vec2 bc = floor(vec2(r.x, r.y + (inPane ? travel : 0.0)) / 3.2);
        if (h1(bc + 31.0) < beads * 0.5 * (1.0 - mk.g)) {
          vec2 c0 = bc * 3.2 + 0.8 + vec2(h2(bc), h3(bc)) * 1.6 - vec2(0.0, inPane ? travel : 0.0);
          vec2 q = (r - c0) / (0.45 + 0.6 * h2(bc + 7.0));
          float ql = length(q);
          if (ql < 1.0) {
            vec3 ins = worldAt(vUv + vec2(-q.x, q.y) * 3.0 / vec2(1344.0, 756.0) / crop.zw);
            w = mix(w, mix(ins * 1.08 + vec3(0.025) * lightK, ins * 0.6, smoothstep(0.45, 1.0, ql)), 0.3 + 0.4 * lightK);
          }
        }
      }
      vec4 dr = texture2D(dropT, fUv);
      if (dr.a > 0.004) {
        vec2 n = dr.rg / dr.a;
        float white = clamp(dr.b / dr.a, 0.0, 1.0);
        float nl = min(1.0, length(n));
        vec2 off = -n * lens;
        vec3 inside = worldAt(vUv + vec2(off.x, -off.y) / vec2(1344.0, 756.0) / crop.zw);
        inside = inside * 1.05 + vec3(0.025) * lightK;
        float rim = smoothstep(0.5, 1.0, nl);
        vec3 drop = mix(inside, inside * 0.4 + vec3(0.015) * lightK, rim * 0.8);
        vec3 n3 = vec3(n, sqrt(max(0.0, 1.0 - nl * nl)));
        float spec = pow(max(0.0, dot(n3, normalize(vec3(-0.35, -0.6, 0.72)))), 28.0);
        drop += vec3(1.0, 0.98, 0.95) * spec * (0.2 + 0.8 * lightK);
        // The light it gathers, at its lower edge.
        drop += inside * 0.3 * smoothstep(0.25, 0.85, n.y) * (1.0 - rim);
        drop = mix(drop, snowC * (0.92 + 0.08 * h1(floor(r * 1.7))), white);
        // (Outside the glass: the fog inside softens them.)
        w = mix(w, drop, clamp(dr.a, 0.0, 1.0) * (1.0 - 0.3 * fog0 * (1.0 - smoothstep(0.15, 0.8, mk.r))));
      }
      // Where drops have run: a wet streak.
      w *= 1.0 - 0.05 * mk.g;
      // The fog itself: the world blurred and pale behind it, a fine grain of droplets; where a
      // finger went through it, clear, with a little water gathered along the edges of the line.
      float fog = fog0 * (1.0 - smoothstep(0.15, 0.8, mk.r));
      if (fog > 0.003) {
        vec2 s = texel * 3.5 / rp;
        vec3 b = (worldAt(vUv + vec2(s.x, 0.0)) + worldAt(vUv - vec2(s.x, 0.0)) + worldAt(vUv + vec2(0.0, s.y)) + worldAt(vUv - vec2(0.0, s.y))) * 0.17;
        b += (worldAt(vUv + s * 2.2) + worldAt(vUv - s * 2.2) + worldAt(vUv + vec2(s.x, -s.y) * 2.2) + worldAt(vUv + vec2(-s.x, s.y) * 2.2)) * 0.08;
        float bl = dot(b, vec3(0.3, 0.55, 0.15));
        vec3 fc = vec3(0.79, 0.82, 0.85) * (0.16 + 0.62 * lightK) + vec3(bl) * 0.3;
        vec3 fogged = mix(b, fc, 0.55 + 0.3 * fog);
        // (Over bright snow or sky the fog greys a little, so what's drawn in it reads clear.)
        fogged *= 1.0 - 0.16 * smoothstep(0.45, 0.9, bl) * fog;
        fogged += (h1(floor(r * 1.4)) - 0.5) * 0.045 * (0.3 + lightK);
        // (The drops and flakes outside show through it, softened.)
        w = mix(w, fogged + (w - worldAt(vUv)) * 0.6, fog * 0.95);
      }
      // The line's edges: water gathered where the finger pushed the fog aside, dark against the
      // world (darker the brighter it is behind), with a thin bright rim on its outer side.
      float lip = fog0 * smoothstep(0.08, 0.4, mk.r) * (1.0 - smoothstep(0.45, 0.9, mk.r));
      // (Only a finger's line, wiped right through, gets the dark edge: a drop's run wipes it half clear
      // at most, and keeps the faint pale lip.)
      vec2 mo = 5.0 / vec2(textureSize(maskT, 0));
      float nearR = max(max(texture2D(maskT, fUv + vec2(mo.x, 0.0)).r, texture2D(maskT, fUv - vec2(mo.x, 0.0)).r), max(texture2D(maskT, fUv + vec2(0.0, mo.y)).r, texture2D(maskT, fUv - vec2(0.0, mo.y)).r));
      float finger = smoothstep(0.7, 0.95, max(nearR, mk.r));
      float wl = dot(w, vec3(0.3, 0.55, 0.15));
      w = mix(w, w * (0.5 - 0.12 * smoothstep(0.4, 0.9, wl)), clamp(lip * 1.6 * finger, 0.0, 1.0));
      w += (vec3(0.07, 0.075, 0.08) * lightK - w * 0.05) * lip * (1.0 - finger);
      w += vec3(0.05, 0.055, 0.06) * lightK * fog0 * finger * smoothstep(0.03, 0.12, mk.r) * (1.0 - smoothstep(0.12, 0.25, mk.r));
      // ---- The pane's top edge, catching the light ----
      if (win > 0.01 && inPane) {
        // Distance in from the edge (reference px): the top, the front, and round the corner.
        // As painted on the lowered glass (cabin-side's paintPane): a bright 2.5 px edge, a dark line inside.
        float e = min(r.y - edge, r.x - fx);
        if (k.x < R && k.y < R) e = R - length(vec2(R) - k);
        if (e < max(2.5, rp)) w = mix(w, vec3(0.62, 0.863, 0.918) * (0.35 + 0.65 * lightK), 0.95);
        else if (e < max(4.5, 2.0 * rp)) w = mix(w, vec3(0.165, 0.235, 0.267), 0.55);
      }
    } else if (cabin > 0.5 && inQuad(r, wsP)) {
      // ---- The windscreen, beyond the front seat: drops and flakes gather between the wiper's
      // passes (more the longer since the blade went by); snow crusts where it never reaches ----
      vec2 dp = r - wsPiv;
      float fb = (atan(dp.y, dp.x) - wsAng.x) / (wsAng.y - wsAng.x);
      float dist = length(dp);
      float reachD = mix(wsReach.x, wsReach.y, clamp(fb, 0.0, 1.0));
      bool swept = fb >= 0.0 && fb <= 1.0 && dist < reachD && dist > reachD * 0.1;
      int bi = int(clamp(floor(fb * ${WIPE_BINS}.0), 0.0, ${WIPE_BINS - 1}.0));
      float since = 60.0;
      float sd = 0.0;
      for (int i = 0; i < ${WIPE_BINS}; i++) if (i == bi && swept) { since = wsSince[i]; sd = wsSeed[i]; }
      vec2 cell = floor(r / 6.0);
      vec2 ck = cell + sd * 13.0;
      float dens = clamp(since * (0.02 + wsRain * 0.25), 0.0, 0.2 + 0.4 * wsRain) * step(0.02, wsRain);
      if (h1(ck) < dens) {
        vec2 c0 = cell * 6.0 + 1.5 + vec2(h2(ck), h3(ck)) * 3.0;
        float rad = 0.7 + 1.6 * h2(ck + 3.1) * h2(ck + 3.1) * (0.5 + wsRain);
        vec2 q = (r - c0) / rad;
        float ql = length(q);
        if (ql < 1.0) {
          vec3 inside = worldAt(vUv + vec2(-q.x, q.y) * 5.0 / vec2(1344.0, 756.0) / crop.zw) * 1.05;
          w = mix(inside, inside * 0.45, smoothstep(0.55, 1.0, ql) * 0.8);
          if (q.x < -0.1 && q.y < -0.1 && ql < 0.6) w += vec3(0.35) * lightK;
        }
      }
      vec3 snowC = vec3(0.93, 0.95, 0.99) * (0.26 + 0.74 * lightK);
      vec2 fcell = floor(r / 9.0);
      vec2 fk = fcell + sd * 7.0 + 50.0;
      if (wsSnow > 0.02 && vn(fk * 0.37) * 0.3 + h3(fk) < clamp(since * wsSnow * 0.03, 0.0, 0.45)) {
        vec2 c0 = fcell * 9.0 + 2.5 + vec2(h1(fk + 4.0), h2(fk + 4.0)) * 4.0;
        float fl = length(r - c0) / (0.7 + 1.1 * h3(fk + 5.0));
        w = mix(w, snowC, smoothstep(1.0, 0.5, fl) * 0.85);
      }
      // Out of the blade's reach snow lies in a crust, deepest furthest from it (the defroster works on it slowly).
      float beyond = swept ? 0.0 : (fb >= 0.0 && fb <= 1.0 ? (dist - reachD) / 70.0 : 1.0);
      float cr = smoothstep(0.0, 0.12, beyond + (vn(r * 0.04) - 0.5) * 0.8 + (vn(r * 0.15) - 0.5) * 0.3 - (1.0 - wsCrust) * 1.1);
      w = mix(w, snowC * (0.92 + 0.08 * vn(r * 0.4)), cr * step(0.01, wsCrust));
      if (wsBlade > 0.5) {
        // The blade and its arm, sweeping.
        vec2 b0 = wsPiv + (wsTip - wsPiv) * 0.14;
        w = mix(w, vec3(0.03), smoothstep(2.4, 1.2, segD(r, b0, wsTip)));
        w = mix(w, vec3(0.06), smoothstep(1.6, 0.6, segD(r, wsPiv, wsTip)));
      }
    }
    // Lightning: a faint flicker on everything outside.
    w += vec3(0.05, 0.055, 0.07) * flash;
    // (Past the picture the glow fades out over a short way rather than smearing the edge's own.)
    vec2 outD = max(max(-fUv, fUv - 1.0), 0.0);
    vec4 gl = texture2D(glowT, fUv) * cabin * (1.0 - smoothstep(0.0, 0.06, max(outD.x, outD.y)));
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
    // The lower cabin where the painting ends: painted colour, lit as the painting is.
    vec4 lc = texture2D(handC, vUv) * cabin;
    if (lc.a > 1e-4) {
      // (Lit as the painting is: the cabin's tint, the dash's glow, a tunnel's lamps sweeping by.)
      vec3 lcc = lc.rgb / lc.a;
      vec3 lit = lcc * (tint + L * 0.6) * (1.0 - sh * shadowK * 0.5) + lcc * tunC * (1.0 - smoothstep(60.0, 520.0, abs(r.x - tunX))) * 0.7;
      c = mix(c, lit, lc.a);
    }
    // (A tunnel lamp's light sweeping back through the cabin as it passes.)
    c += o.a * o.rgb * tunC * (1.0 - smoothstep(60.0, 420.0, abs(r.x - tunX))) * (0.6 + 0.4 * smoothstep(756.0, 200.0, r.y));
    // The arm in the car, over everything painted.
    vec4 hb = gradeArm(texture2D(handB, vUv) * cabin);
    c = c * (1.0 - hb.a) + hb.rgb;
    /*finish*/
    c = floor(c * levels + 0.5 + (bayer4(gl_FragCoord.xy) - 0.5) * dith) / levels;
    gl_FragColor = vec4(c, 1.0);
  }`;

const pad = (pts: [number, number][]) => {
  const a = pts.slice(0, MAXP).map(([x, y]) => new THREE.Vector2(x, y));
  while (a.length < MAXP) a.push(new THREE.Vector2());
  return a;
};

/** A special trip's own touch on the finished picture: shader text that may change `c`, knowing `r` (where, reference px) and `inCar` (how much of this pixel is the car's inside, or the child). */
export interface Finish {
  uniforms: Record<string, THREE.IUniform>;
  pars: string;
  body: string;
}

export class Compose {
  /** The world (4× MSAA: leaves and grass use alpha-to-coverage; fewer samples on a lower rung of quality.ts). */
  target = Compose.worldTarget(4);
  private static worldTarget(samples: number): THREE.WebGLRenderTarget {
    const t = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, samples, depthBuffer: true });
    // (Only its colour is read: its antialiased depth isn't copied out after each frame for nothing.)
    t.resolveDepthBuffer = false;
    return t;
  }
  /** The world's render resolution as a fraction of the screen's (quality.ts): the cabin and the arm stay sharp. */
  private worldScale = 1;

  /**
   * The world's resolution (a fraction of the screen's) and antialiasing samples (quality.ts). Below full
   * size the world is drawn smooth into the frame (not in blocks); the painted cabin and the arm keep the
   * screen's own pixels.
   */
  setQuality(scale: number, samples: number, armSamples = this.armSamples, lowerFloat = this.lowerFloat): void {
    this.armSamples = armSamples;
    const hs = this.pixel ? 0 : armSamples;
    if (hs !== this.handSamples || lowerFloat !== this.lowerFloat) {
      this.handSamples = hs;
      this.lowerFloat = lowerFloat;
      this.handT.dispose();
      this.handT = this.makeHandTarget();
    }
    if (samples !== this.target.samples) {
      const t = Compose.worldTarget(samples);
      this.target.dispose();
      this.target = t;
      this.u.world.value = t.texture;
    }
    this.worldScale = scale;
    const f = scale < 0.999 && !this.pixel ? THREE.LinearFilter : THREE.NearestFilter;
    const tx = this.target.texture;
    if (tx.minFilter !== f) {
      tx.minFilter = tx.magFilter = f;
      tx.needsUpdate = true;
    }
    this.sizeWorld();
  }
  private sizeWorld(): void {
    const [vw, vh] = this.vis;
    // (The pixel-art look keeps whole pixels: its world is never drawn smaller.)
    const k = this.pixel ? 1 : this.worldScale;
    this.target.setSize(Math.max(1, Math.round(vw * k)), Math.max(1, Math.round(vh * k)));
  }
  private pixel = false;
  /** The arm's antialiasing samples in the full-resolution look (quality.ts). */
  private armSamples = 4;
  /** The lower cabin's layer in half floats (the top rungs: exactly as painted) or 8 bits (lower rungs: within a shade, less memory). */
  private lowerFloat = true;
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
    tunC: { value: new THREE.Color(0, 0, 0) },
    tunX: { value: 672 },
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
    soft: { value: 0 },
    flash: { value: 0 },
    exposure: { value: GRADE.exposure },
    grain: { value: GRADE.grain },
    vignette: { value: GRADE.vignette },
    crop: { value: new THREE.Vector4(0, 0, 1, 1) },
    cabin: { value: 1 },
    handA: { value: null as THREE.Texture | null },
    handB: { value: null as THREE.Texture | null },
    handC: { value: null as THREE.Texture | null },
    wideT: { value: null as THREE.Texture | null },
    wideM: { value: new THREE.Vector4(1, 1, 0, 0) },
    shadowOff: { value: new THREE.Vector2(5, 9) },
    shadowK: { value: 0.0 },
    warpT: { value: null as THREE.Texture | null },
    warpK: { value: 0 },
  };
  /** The child's arm, drawn in its own pass (hand3d.ts) into two layers: outside the window and inside the car. */
  hand: { render(renderer: THREE.WebGLRenderer, camera: THREE.Camera, warp?: THREE.Texture, tunnel?: THREE.Color): void; warm(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void } | null = null;
  private handT: THREE.WebGLRenderTarget;
  private handSamples = 4;
  private size = [1, 1];
  private keepC = new THREE.Color();
  private tunTmp = new THREE.Color();
  /** How far the glass rises when closed (reference px): enough to fill the whole opening. */
  private full: number;
  /** Rain, snow and fog on the glass, and drawing on it (glass.ts). */
  readonly glass = new Glass();
  /** The painting kept on the car for a moved head (view-warp.ts). */
  readonly warp = new ViewWarp();
  /** The wide painting: the cabin past the picture's edges (paint.ts PAD), painted once a size. */
  readonly wide = document.createElement('canvas');
  private wtex: THREE.CanvasTexture;

  constructor(private renderer: THREE.WebGLRenderer) {
    // (The renderer's counters run over the whole frame: read between passes to tell them apart, perf.ts.)
    renderer.info.autoReset = false;
    this.handT = this.makeHandTarget();
    this.octx = this.overlay.getContext('2d')!;
    // (A testing aid, tests/roadtrip-cabin.spec.ts: how solid the painted cabin is at a point of the picture, 0 open window .. 255.)
    if (typeof window !== 'undefined')
      (window as unknown as { __cabin: unknown }).__cabin = {
        solid: (x: number, y: number) => this.octx.getImageData(Math.round((x / 1344) * this.overlay.width), Math.round((y / 756) * this.overlay.height), 1, 1).data[3],
      };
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
    this.u.warpT.value = this.warp.target.texture;
    this.wtex = new THREE.CanvasTexture(this.wide);
    this.wtex.colorSpace = THREE.NoColorSpace;
    this.wtex.minFilter = this.wtex.magFilter = THREE.NearestFilter;
    this.wtex.generateMipmaps = false;
    this.wtex.flipY = true;
    this.u.wideT.value = this.wtex;
    const [g0, g1] = LAYOUT.glass;
    const lineY = (x: number) => g0[1] + ((x - g0[0]) * (g1[1] - g0[1])) / (g1[0] - g0[0]);
    this.full = Math.max(...LAYOUT.rear.map(([x, y]) => lineY(x) - y)) + 16;
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...this.u, ...this.glass.u },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: FRAG,
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    quad.frustumCulled = false;
    this.quadScene.add(quad);
  }

  /** Lay a trip's own light over the picture (trips.ts), before anything is drawn. */
  finishWith(f: Finish): void {
    const m = (this.quadScene.children[0] as THREE.Mesh).material as THREE.ShaderMaterial;
    Object.assign(m.uniforms, f.uniforms);
    m.fragmentShader = m.fragmentShader.replace('/*pars*/', () => f.pars).replace('/*finish*/', () => `float inCar = max(max(o.a, lc.a), max(ha.a, hb.a));\n${f.body}`);
  }

  /** The arm's layers: antialiased (4 samples) in the full-resolution look, hard pixels in the pixel-art one. */
  private makeHandTarget(): THREE.WebGLRenderTarget {
    const t = new THREE.WebGLRenderTarget(this.size[0], this.size[1], {
      count: 3,
      samples: this.handSamples,
      type: THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: true,
    });
    for (const x of t.textures) (x.colorSpace = THREE.NoColorSpace), (x.generateMipmaps = false);
    // The lower cabin's layer holds the painting's own colours (0..1): on the lower rungs 8 bits, which
    // moves its shades by a dither step here and there. The arm's two always keep half floats: linear
    // light, bright sun past 1, and at night values a hundredth of that, which 8 bits would band.
    if (!this.lowerFloat) t.textures[2].type = THREE.UnsignedByteType;
    // (Only the colours are read: the depth isn't copied out after each frame.)
    t.resolveDepthBuffer = false;
    this.u.handA.value = t.textures[0];
    this.u.handB.value = t.textures[1];
    this.u.handC.value = t.textures[2];
    return t;
  }

  /** Pixel art (stepped colour, strong dither) or full resolution (fine grain only). */
  setLook(pixel: boolean): void {
    this.pixel = pixel;
    this.setQuality(this.worldScale, this.target.samples);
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
    this.sizeWorld();
    this.size = [visW, visH];
    this.handT.setSize(visW, visH);
    this.warp.setSize(visW, visH);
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
    this.glass.setScale(w / 1344);
    // In uv the y axis runs up: the crop's offset from the bottom.
    this.u.crop.value.set(this.vis[2] / w, (h - this.vis[3] - visH) / h, visW / w, visH / h);
  }
  private whole = [1, 1];
  /** The part of the picture across that is on screen, in reference px (left, right). */
  get visX(): [number, number] {
    return [(this.vis[2] / this.whole[0]) * 1344, ((this.vis[2] + this.vis[0]) / this.whole[0]) * 1344];
  }
  /** Visible width, height, and its offset in the picture (x from the left, y from the top). */
  private vis = [1, 1, 0, 0];
  /** The view from outside the car: no cabin, no side glass, no arm layers (the arm is in the world). */
  outside = false;

  /**
   * Paint the wide painting for this size (after setSize): the picture's own pixels, placed on a canvas
   * reaching PAD past its left, right and top edges (whole, even pixels, so the dither stays in step).
   */
  setWide(seed: number, paint: number): void {
    const [w, h] = this.whole;
    const k = w / 1344;
    const left = 2 * Math.round((PAD.x * k) / 2);
    const top = 2 * Math.round((PAD.top * k) / 2);
    this.wide.width = w + 2 * left;
    this.wide.height = h + top;
    paintInterior(this.wide, seed, { glass: false, paint, place: { k, left, top } });
    this.wtex.dispose();
    this.wtex.needsUpdate = true;
    // (uv runs up: the picture's bottom is the canvas's bottom.)
    this.u.wideM.value.set(w / this.wide.width, h / this.wide.height, left / this.wide.width, 0);
  }

  /** The projection `camera` is drawn with: only the visible part of the picture (as render() crops it). */
  projectionFor(camera: THREE.Camera, out: THREE.Matrix4): THREE.Matrix4 {
    const cam = camera as THREE.PerspectiveCamera;
    const [w, h] = this.whole;
    const [vw, vh, ox, oy] = this.vis;
    if (!this.outside && cam.isPerspectiveCamera && (vw < w || vh < h)) {
      cam.setViewOffset(w, h, ox, oy, vw, vh);
      out.copy(cam.projectionMatrix);
      cam.clearViewOffset();
    } else out.copy(cam.projectionMatrix);
    return out;
  }

  /** The lower cabin was drawn this frame (the painting didn't cover the whole picture). */
  lowerShown = false;
  private discard: number[] = [];
  /**
   * After an antialiased target is resolved into its textures, its samples are never read again
   * (the next frame clears them): say so, so a phone's tiled GPU doesn't write them out to memory.
   * (three.js does this only on Oculus's browser.)
   */
  private discardSamples(t: THREE.WebGLRenderTarget, layers: number): void {
    if (!t.samples) return;
    const r = this.renderer;
    const fb = (r.properties.get(t) as { __webglMultisampledFramebuffer?: WebGLFramebuffer }).__webglMultisampledFramebuffer;
    const gl = r.getContext() as WebGL2RenderingContext;
    if (!fb || !gl.invalidateFramebuffer) return;
    const a = this.discard;
    a.length = 0;
    for (let i = 0; i < layers; i++) a.push(gl.COLOR_ATTACHMENT0 + i);
    a.push(t.stencilBuffer ? gl.DEPTH_STENCIL_ATTACHMENT : gl.DEPTH_ATTACHMENT);
    r.state.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.invalidateFramebuffer(gl.FRAMEBUFFER, a);
    r.state.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /**
   * Under the title card: the arm's pass drawn once with all of it shown (the legs, the lower
   * cabin), and the glass's drops and finger compiled, so no shader of theirs compiles mid-ride.
   */
  warmArm(camera: THREE.Camera): void {
    const r = this.renderer;
    const keep = r.getRenderTarget();
    r.getClearColor(this.keepC);
    const ca = r.getClearAlpha();
    r.setClearColor(0x000000, 0);
    r.setRenderTarget(this.handT);
    this.hand?.warm(r, camera);
    r.setRenderTarget(keep);
    r.setClearColor(this.keepC, ca);
    this.glass.warm(r);
  }

  /** The render targets and what the renderer holds (a testing aid: scripts/perf.mjs, tests/perf.spec.ts). */
  rendererInfo() {
    const r = this.renderer;
    // (GPU memory, estimated: each layer's samples and its resolved texture, and the depth's.)
    const bpp = (x: THREE.Texture) => (x.type === THREE.UnsignedByteType ? 4 : x.type === THREE.HalfFloatType ? 8 : 16);
    const mb = (t: THREE.WebGLRenderTarget) => {
      const s = t.samples;
      let b = 0;
      for (const x of t.textures) b += bpp(x) * (s ? s + 1 : 1);
      if (t.depthBuffer) b += 4 * (s ? s + 1 : 1);
      return +((b * t.width * t.height) / 1048576).toFixed(1);
    };
    const rt = (t: THREE.WebGLRenderTarget) => ({ w: t.width, h: t.height, samples: t.samples, layers: t.textures.length, mb: mb(t) });
    const shadows: { w: number; h: number }[] = [];
    r.shadowMap.enabled &&
      this.lastScene?.traverseVisible((o) => {
        const l = o as THREE.DirectionalLight;
        if (l.isLight && l.castShadow && l.shadow) shadows.push({ w: l.shadow.mapSize.x, h: l.shadow.mapSize.y });
      });
    const cv = r.domElement;
    return {
      canvas: [cv.width, cv.height],
      world: rt(this.target),
      arm: rt(this.handT),
      warp: rt(this.warp.target),
      overlay: [this.overlay.width, this.overlay.height],
      wide: [this.wide.width, this.wide.height],
      shadows,
      geometries: r.info.memory.geometries,
      textures: r.info.memory.textures,
      programs: r.info.programs?.length ?? 0,
    };
  }
  private lastScene: THREE.Scene | null = null;

  /** The glow layer was repainted: upload it once (it doesn't change frame to frame). */
  glowChanged(): void {
    this.gtex.needsUpdate = true;
  }

  /** The pane's travel and the weather's softening of the world behind it. */
  private glassUp(): void {
    const u = this.u;
    const win = env.window;
    // The power window's travel, eased a touch at each end.
    const e = win * win * (3 - 2 * win);
    u.win.value = win;
    u.travel.value = e * this.full;
    u.time.value = clock.t;
    u.speed.value = clock.speed;
    // Heavy rain blurs the world behind the glass; light rain hardly at all.
    u.soft.value = e * Math.min(0.75, Math.max(0, env.rain * 1.15 + env.snow * 0.8 - 0.4) * 1.2);
    u.flash.value = env.lightning;
  }

  /**
   * Draw the frame through `camera`. From the back seat with the head moved, `rest` is the eye the
   * painting was drawn for and `body` the car's body they both ride in: the painting is then kept
   * on the car (view-warp.ts).
   */
  render(scene: THREE.Scene, camera: THREE.Camera, rest?: { camera: THREE.PerspectiveCamera; body: THREE.Object3D } | null): void {
    this.glassUp();
    // In a tunnel the cabin takes the lamps' light (tunnel-light.ts): dim and orange (or white), each lamp sweeping through.
    const tl = tunnelLight;
    if (tl.k > 0.001 && !this.outside) {
      const lampC = this.tunTmp.copy(tl.color).multiplyScalar(0.3 + tl.pulse * 0.25);
      this.u.tint.value.lerp(lampC, tl.k);
      this.u.tunC.value.copy(tl.color).multiplyScalar(tl.k * tl.pulse * 0.9);
      this.u.tunX.value = tl.sweep;
    } else this.u.tunC.value.setRGB(0, 0, 0);
    this.tex.needsUpdate = true;
    const r = this.renderer;
    const [w, h] = this.whole;
    const [vw, vh, ox, oy] = this.vis;
    const cam = camera as THREE.PerspectiveCamera;
    const crop = !this.outside && cam.isPerspectiveCamera && (vw < w || vh < h);
    if (crop) cam.setViewOffset(w, h, ox, oy, vw, vh);
    this.u.cabin.value = this.outside ? 0 : 1;
    this.lastScene = scene;
    const info = r.info.render;
    r.info.reset();
    // (The child's paint takes the painting's light and the line weight of the picture it is drawn into, ink.ts.)
    INK.uCabin.value.copy(this.u.tint.value);
    if (this.outside) inkFor(this.target.width, this.target.height, this.target.height);
    else inkFor(vw, vh, h);
    let pt = now();
    gpuBegin('world');
    r.setRenderTarget(this.target);
    r.render(scene, camera);
    this.discardSamples(this.target, 1);
    gpuEnd();
    pt = lap('world', pt);
    passDrew('world', info.calls, info.triangles);
    let c0 = info.calls;
    let t0 = info.triangles;
    gpuBegin('arm');
    // (The painting's place first: the lower cabin is drawn only where it ends.)
    const warp = !this.outside && !!rest && cam.isPerspectiveCamera;
    this.u.warpK.value = warp ? 1 : 0;
    if (warp) this.warp.render(r, rest.camera, cam, rest.body);
    pt = lap('warp', pt);
    // The arm's layers, cleared to nothing once and drawn straight after (no other target between:
    // a phone's GPU would otherwise write the cleared layers out and read them back in).
    r.setRenderTarget(this.handT);
    r.getClearColor(this.keepC);
    const ca = r.getClearAlpha();
    const auto = r.autoClear;
    r.setClearColor(0x000000, 0);
    r.clear(true, true, false);
    r.autoClear = false;
    // (The lower cabin only where the painting can end in the picture: most of the time it covers it all.)
    this.lowerShown = warp && !this.warp.covers(rest.camera, cam, rest.body, 756 - lowerFeather());
    if (this.hand && !this.outside) this.hand.render(r, camera, this.lowerShown ? this.warp.target.texture : undefined, this.u.tunC.value);
    r.autoClear = auto;
    r.setClearColor(this.keepC, ca);
    this.discardSamples(this.handT, 3);
    gpuEnd();
    pt = lap('arm', pt);
    passDrew('arm', info.calls - c0, info.triangles - t0);
    c0 = info.calls;
    t0 = info.triangles;
    if (crop) cam.clearViewOffset();
    gpuBegin('glass');
    this.glass.render(r, this.u.travel.value, env.window, !this.outside);
    gpuEnd();
    pt = lap('glass', pt);
    passDrew('glass', info.calls - c0, info.triangles - t0);
    c0 = info.calls;
    t0 = info.triangles;
    r.setRenderTarget(null);
    // Only the visible part of the canvas is drawn (the rest is off screen).
    r.setViewport(ox, h - oy - vh, vw, vh);
    r.setScissor(ox, h - oy - vh, vw, vh);
    r.setScissorTest(true);
    gpuBegin('finish');
    r.render(this.quadScene, this.quadCam);
    gpuEnd();
    r.setScissorTest(false);
    r.setViewport(0, 0, w, h);
    lap('finish', pt);
    passDrew('finish', info.calls - c0, info.triangles - t0);
  }
}
