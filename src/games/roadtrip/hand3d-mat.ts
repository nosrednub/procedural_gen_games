// The child's arm and T-shirt sleeve as paint and ink (ink.ts): flat tones the sun chooses between, a
// stippled seam where they meet, an ink outline, and a few drawn lines: a crease across each joint, one round
// a bent wrist or elbow, the nails' rims, the sleeve's stitched hem and the folds that fall from it.
//
// Inside the car the sun only gets in through the windows (an analytic test of the openings). At
// night the dash and the tablet light it a little.
//
// It writes two pictures at once: the parts of the arm beyond the window plane
// (drawn over the world, under the painted cabin) and the parts inside the car (drawn
// over the cabin), premultiplied, in linear light: compose.ts grades it as it grades the world.
//
// Two materials over one mesh (its two groups, hand3d-mesh.ts): the paint, and the outline
// (inkMaterial): a thinned shell of the arm, inside out and a line's width bigger.
import * as THREE from 'three';
import { CLOTH_BEND, ELBOW_X, NAIL_EDGE, SHOULDER_X, SLEEVE_HEM } from './hand3d-mesh';
import { INK, INK_FRAG, INK_VERT } from './ink';

export interface SkinUniforms {
  [k: string]: THREE.IUniform;
}

/**
 * The sun's way into the car through the side window's opening (uniforms uWinX, uWinY: hand3d.ts
 * measures them) and out through the far side: shared with the child's body (body3d.ts) and the lower cabin.
 */
export const WINDOW_SUN_GLSL = /* glsl */ `
  // Is the opening at plane z = zp in the way of the light from p along L? (1 = light passes)
  float through(vec3 p, vec3 L, float zp) {
    if (abs(L.z) < 1e-3) return 0.0;
    float t = (zp - p.z) / L.z;
    if (t < 0.0) return 1.0; // the plane is behind: nothing of this side in the way
    vec3 h = p + L * t;
    float xr = uWinX.x + uWinX.y * h.y;
    float xf = uWinX.z + uWinX.w * h.y;
    float yb = uWinY.z + uWinY.w * h.x;
    float soft = 0.025;
    float yOK = smoothstep(-soft, soft, uWinY.x - h.y) * smoothstep(yb - soft, yb + soft, h.y);
    float openX = smoothstep(xr - soft, xr + soft, h.x);
    // Behind the opening: the divider post, then the fixed quarter light (glass: the sun comes through it).
    float post = 1.0 - smoothstep(0.0, soft, abs(h.x - (xr - 0.03)) - 0.03);
    float quarter = (1.0 - openX) * (1.0 - post) * smoothstep(xr - 0.42 - soft, xr - 0.42 + soft, h.x) * 0.85;
    float inside = (openX + quarter) * yOK;
    // In front of the opening: the B-pillar, then the front door's window, then the windscreen pillar.
    float front = smoothstep(xf - soft, xf + soft, h.x);
    float pillar = 1.0 - smoothstep(0.0, soft, abs(h.x - (xf + 0.05)) - 0.05);
    inside *= mix(1.0, (1.0 - pillar) * smoothstep(xf + 0.75 + soft, xf + 0.75 - soft, h.x), front);
    return inside;
  }
  // The light's way out of the car the other way: through the far side (its windows run its whole
  // length, so only their height matters: between the sill and the roof), or, for a low sun from
  // behind or ahead, out through the rear window or the windscreen if it gets there first.
  float throughFar(vec3 p, vec3 L, float zp) {
    if (abs(L.z) < 1e-3 && abs(L.x) < 1e-3) return 0.0;
    float tz = abs(L.z) < 1e-3 ? 1e6 : (zp - p.z) / L.z;
    if (tz < 0.0) tz = 1e6;
    float tx = L.x < 0.0 ? (-1.65 - p.x) / L.x : (1.25 - p.x) / max(L.x, 1e-3);
    if (tx < tz) {
      float y = p.y + L.y * tx;
      return L.x < 0.0 ? smoothstep(0.98, 1.04, y) * smoothstep(1.56, 1.5, y) * 0.8 : smoothstep(0.84, 0.9, y) * smoothstep(1.62, 1.56, y) * 0.85;
    }
    vec3 h = p + L * tz;
    float yb = uWinY.z + uWinY.w * h.x;
    return smoothstep(yb - 0.03, yb + 0.03, h.y) * smoothstep(-0.03, 0.03, uWinY.x - h.y);
  }
`;

/**
 * What the top is made of, for the sleeve and the body alike (body3d.ts): `uKind` 0 plain jersey, 1 a long sleeve of
 * it, 2 striped, 3 a knitted jumper, 4 a rain jacket. `p` is a place on the cloth (m: along it, across it), `up` how far (m)
 * up from its cuff or hem, `px` a pixel's size there. Gives the colour, and in `o` the drawn lines (x), whether the hem is
 * stitched like a T-shirt's (y), and how much the cloth hides folds (z).
 */
export const CLOTH_FRAG = /* glsl */ `
  uniform float uKind;
  uniform vec3 uCloth2;
  float stroke(float c, float g, float w);
  float turn(float a, float b);
  vec3 clothAt(vec2 p, float up, float px, out vec3 o) {
    o = vec3(0.0, 1.0, 0.0);
    if (uKind < 1.5) return uCloth;
    float fine = 1.0 - smoothstep(0.0007, 0.0016, px);
    if (uKind < 2.5) {
      // Stripes across, evenly, from above the hem.
      float s = abs(mod(up - 0.012, 0.021) - 0.0105) - 0.0046;
      return mix(uCloth, uCloth2, step(0.0, -s) * step(0.02, up));
    }
    if (uKind < 3.5) {
      // Knitted: the cuff's ribs, a rolled edge where they end, then rows of stitches, small slanted pairs.
      float rib = smoothstep(0.0, 0.0008, 0.036 - up);
      float r = stroke(turn(p.y * 1570.0, 0.0), 1570.0 * px, 1.1) * rib * (1.0 - smoothstep(0.0012, 0.0024, px)) * 0.42;
      float row = p.x / 0.0052, col = p.y / 0.0058;
      vec2 c = vec2(fract(row + 0.5 * mod(floor(col), 2.0)) - 0.5, fract(col) - 0.5);
      float v = abs(c.x - 0.42 * abs(c.y) + 0.1) * 0.0052;
      float st = stroke(v, px, 0.9) * step(abs(c.y), 0.40) * step(0.09, abs(c.y)) * (1.0 - rib) * fine * 0.34;
      o = vec3(max(max(r, st), stroke(up - 0.036, px, 1.3) * 0.7), 0.0, 0.6);
      // (Two bands of the second colour above the ribs.)
      return mix(uCloth, uCloth2, step(abs(up - 0.052), 0.0042) + step(abs(up - 0.066), 0.0022));
    }
    // Waterproof: a cuff band drawn in with a tab, a taped seam along it, and one pale band that shines.
    float band = stroke(up - 0.027, px, 1.3) * 0.8;
    float seam = stroke(turn(p.y / 0.036, -2.2) * 0.036, px, 1.0) * step(0.027, up) * 0.6;
    float seam2 = stroke(turn(p.y / 0.036, -2.2) * 0.036 - 0.0035, px, 0.7) * step(0.027, up) * 0.35 * fine;
    vec2 t = vec2(up - 0.0135, turn(p.y / 0.036, 0.5) * 0.036);
    float tab = max(abs(t.x) - 0.0065, abs(t.y) - 0.016);
    float shine = step(abs(up - 0.074), 0.0095);
    o = vec3(max(max(max(band * step(0.0, tab), seam), max(seam2, stroke(tab, px, 1.2) * 0.8)), stroke(abs(up - 0.074) - 0.0095, px, 1.0) * 0.5), 0.0, 0.0);
    return mix(mix(uCloth, uCloth * 0.72, step(tab, 0.0)), uCloth2, shine);
  }
`;

const VERT = /* glsl */ `
  #include <common>
  #include <skinning_pars_vertex>
  in float aAO;
  in vec2 aMat;
  in vec4 aSkin;
  // The forearm's twist (radians, from the elbow's hinge to the wrist): the radius turning about the
  // ulna. The forearm's bones all hold the untwisted frame, and each point of the forearm is turned
  // here about the forearm's own axis (bind x) by its share: none at the elbow, growing faster toward
  // the wrist, where it meets the hand's turn exactly. An exact rotation, never a blend of turned
  // bones, so the skin keeps its volume and shows no bands or ripples however far the palm turns.
  uniform float uTwist;
  // The air coming in at the window on the sleeve (hand3d.ts airK, 0..1) and the clock: the cloth
  // ripples, small waves running up the sleeve from its hem, quicker and deeper the harder it blows.
  uniform float uFlap;
  uniform float uTime;
  // 1 a right arm, -1 a left: the same mesh in a mirror (arm-rig.ts), so its points are turned back to the car's.
  uniform float uSide;
  // A long sleeve (hand3d.ts wear): 1 when it is one; how far (m) its cuff has ridden up the arm; how much (m) it stands
  // off the arm between cuff and shoulder; how much it is under water (0..1).
  uniform float uLong;
  uniform float uRide;
  uniform float uPuff;
  uniform float uSea;
  uniform float uHem;
  const float TW_X0 = ${(ELBOW_X + 0.016).toFixed(4)};
  const float TW_L = ${(-(ELBOW_X + 0.016)).toFixed(4)};
  float twistShare(float x) {
    float t = clamp((x - TW_X0) / TW_L, 0.0, 1.0);
    return t * t * (1.6 - 0.6 * t);
  }
  /** How fast the share grows along the forearm (per metre). */
  float twistRate(float x) {
    float t = (x - TW_X0) / TW_L;
    return t <= 0.0 || t >= 1.0 ? 0.0 : (3.2 * t - 1.8 * t * t) / TW_L;
  }
  out vec4 vSkin;
  out vec3 vPos;
  out vec3 vN;
  out vec3 vBind;
  out float vAO;
  out vec2 vMat;
  // Which way the wrist and the elbow are folded (the hollow's side, round the arm: y, z in bind space), as long as the bend's sine.
  flat out vec4 vFold;
  ${INK_VERT}
  // The hollow of a joint between two bones: where the one before it goes, seen from the one after.
  vec2 hollow(mat4 a, mat4 b) {
    vec3 x = normalize(a[0].xyz);
    return -vec2(dot(normalize(b[1].xyz), x), dot(normalize(b[2].xyz), x));
  }
  void main() {
    #include <skinbase_vertex>
    vFold = vec4(hollow(getBoneMatrix(4.0), getBoneMatrix(5.0)), hollow(getBoneMatrix(0.0), getBoneMatrix(1.0)));
    {
      float tw = uTwist * twistShare(position.x);
      float c = cos(tw), s = sin(tw);
      mat4 R = mat4(1.0, 0.0, 0.0, 0.0, 0.0, c, s, 0.0, 0.0, -s, c, 0.0, 0.0, 0.0, 0.0, 1.0);
      if (skinIndex.x > 0.5 && skinIndex.x < 4.5) boneMatX = boneMatX * R;
      if (skinIndex.y > 0.5 && skinIndex.y < 4.5) boneMatY = boneMatY * R;
      if (skinIndex.z > 0.5 && skinIndex.z < 4.5) boneMatZ = boneMatZ * R;
      if (skinIndex.w > 0.5 && skinIndex.w < 4.5) boneMatW = boneMatW * R;
    }
    if (uLong > 0.5 && abs(position.x - ${ELBOW_X.toFixed(4)}) < ${CLOTH_BEND.toFixed(4)}) {
      // Round the elbow the cloth is turned about the joint by its share of the bend, exactly, as a sleeve
      // goes round a corner: full over the point of the elbow (a blend of the two bones would cave in), folded into the crook.
      mat4 U = getBoneMatrix(0.0);
      vec3 fx = normalize(getBoneMatrix(1.0)[0].xyz);
      float bend = atan(dot(fx, normalize(U[1].xyz)), dot(fx, normalize(U[0].xyz)));
      float k = bend * smoothstep(-${CLOTH_BEND.toFixed(4)}, ${CLOTH_BEND.toFixed(4)}, position.x - ${ELBOW_X.toFixed(4)});
      float c = cos(k), s = sin(k), ex = ${ELBOW_X.toFixed(4)};
      float tw = uTwist * twistShare(position.x);
      float ct = cos(tw), st = sin(tw);
      mat4 B = U * mat4(c, s, 0.0, 0.0, -s, c, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, ex - c * ex, -s * ex, 0.0, 1.0)
        * mat4(1.0, 0.0, 0.0, 0.0, 0.0, ct, st, 0.0, 0.0, -st, ct, 0.0, 0.0, 0.0, 0.0, 1.0);
      boneMatX = boneMatY = boneMatZ = boneMatW = B;
    }
    #include <beginnormal_vertex>
    {
      // (A twist that grows along the arm leans the surface a little, not only turns it: the
      // normal tilts along the arm by the twist's rate, so the shading follows the true surface.)
      float wf = 0.0;
      if (skinIndex.x > 0.5 && skinIndex.x < 4.5) wf += skinWeight.x;
      if (skinIndex.y > 0.5 && skinIndex.y < 4.5) wf += skinWeight.y;
      if (skinIndex.z > 0.5 && skinIndex.z < 4.5) wf += skinWeight.z;
      if (skinIndex.w > 0.5 && skinIndex.w < 4.5) wf += skinWeight.w;
      objectNormal.x -= wf * uTwist * twistRate(position.x) * dot(vec2(-position.z, position.y), objectNormal.yz);
    }
    #include <skinnormal_vertex>
    #include <begin_vertex>
    if (uLong > 0.5) {
      float up = uHem - position.x;
      // The cuff rides up the arm as it reaches, taking the skin just past it along (the skin is all one colour there).
      transformed.x -= uRide * (up > 0.0 ? smoothstep(0.13, 0.0, up) : smoothstep(-0.019, 0.0, up));
      // Between the cuff and the shoulder the cloth stands off the arm, not quite evenly.
      float a = atan(position.z, position.y);
      float off = smoothstep(0.022, 0.05, up) * smoothstep(${SHOULDER_X.toFixed(4)}, ${(SHOULDER_X + 0.07).toFixed(4)}, position.x);
      transformed += normal * aMat.y * off * uPuff * (0.75 + 0.35 * sin(position.x * 88.0 + a * 2.0) * sin(position.x * 37.0 - a));
      // The air ripples it from the cuff up; under water it swells and sinks instead, slow and wide.
      float w = mix(sin(position.x * 70.0 + uTime * (18.0 + 14.0 * uFlap) + a * 2.0) * 0.6 + sin(position.x * 43.0 - uTime * 23.0 + a * 3.0 + 1.3) * 0.4,
        sin(position.x * 26.0 + uTime * 1.9 + a) * 0.7 + sin(position.x * 41.0 - uTime * 1.3 + a * 2.0) * 0.3 + 0.35, uSea);
      transformed += normal * (aMat.y * off * mix(uFlap * (0.0010 + 0.0026 * uFlap), 0.0034, uSea) * w);
    } else if (uFlap > 0.001 && aMat.y > 0.01) {
      float a = atan(position.z, position.y);
      float w = sin(position.x * 70.0 + uTime * (18.0 + 14.0 * uFlap) + a * 2.0) * 0.6 + sin(position.x * 43.0 - uTime * 23.0 + a * 3.0 + 1.3) * 0.4;
      transformed += normal * (aMat.y * uFlap * (0.0012 + 0.0026 * uFlap) * w);
    }
    #include <skinning_vertex>
    vBind = position;
    vPos = vec3(transformed.xy, transformed.z * uSide);
    vN = normalize(objectNormal);
    vN.z *= uSide;
    vAO = aAO;
    vMat = aMat;
    vSkin = aSkin;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
    #ifdef INK
      // (No outline down in the hollow of a fold: the skin closes on itself there, and the line would come
      // through in dashes. The paint draws the fold's one line, below.)
      vec2 r = normalize(position.yz + 1e-6);
      float k = 1.0 - smoothstep(0.1, 0.4, dot(r, vFold.xy)) * (1.0 - smoothstep(0.018, 0.03, abs(position.x)));
      k *= 1.0 - smoothstep(0.3, 0.55, dot(r, vFold.zw)) * (1.0 - smoothstep(0.016, 0.03, abs(position.x - ${ELBOW_X.toFixed(4)})));
      gl_Position = inkOut(gl_Position, projectionMatrix * modelViewMatrix * vec4(vN.xy, vN.z * uSide, 0.0), k);
    #endif
  }`;

const FRAG = /* glsl */ `
  precision highp float;
  in vec3 vPos;
  in vec3 vN;
  in vec3 vBind;
  in float vAO;
  in vec2 vMat;
  flat in vec4 vFold;
  in vec4 vSkin;
  layout(location = 0) out vec4 outA;
  layout(location = 1) out vec4 outB;
  // (The third layer is the lower cabin's (cabin-lower.ts): where the arm is in front of it, nothing of it shows.)
  layout(location = 2) out vec4 outC;
  uniform vec3 uEye;
  uniform vec3 uSunDir;
  uniform vec3 uSunCol;
  uniform vec3 uAmb;
  uniform vec3 uSkin;
  uniform vec3 uCloth;
  uniform float uHem;
  uniform float uLong;
  ${CLOTH_FRAG}
  uniform float uWinZ;
  // The window opening on its plane: x of its rear and front edges (a line each: x = a + b*y), y of its top, its sill line (y = c + d*x).
  uniform vec4 uWinX;
  uniform vec4 uWinY;
  uniform float uNight;
  uniform float uGlow;
  uniform float uTab;
  uniform vec3 uTabPos;
  uniform float uDim;
  uniform float uAll;
  uniform float uFade;
  // 1 for an arm down in the lap: the door and the seat in front shade it as they do the legs (body3d.ts), and a
  // tunnel's lamps sweep over it as over them. (The arm at the window has the window's light, compose.ts.)
  uniform float uLap;
  uniform vec3 uTun;
  const float PI = 3.14159265;

  ${WINDOW_SUN_GLSL}
  ${INK_FRAG}
  void main() {
    // Seen from outside, the part of the arm in the car below the glass's edge is behind the door:
    // hidden, since the outside body's door and the painted cabin's don't sit exactly together.
    if (uAll > 0.5 && vPos.z < uWinZ - 0.01 && vPos.y < uWinY.z + uWinY.w * vPos.x) discard;
    vec3 N = normalize(vN);
    vec3 V = normalize(uEye - vPos);
    // (A normal turned just past the edge, from smoothing across a silhouette, is eased back toward
    // the eye rather than flipped: flipping it made specks wink on the outline as the hand moved.)
    float nv0 = dot(N, V);
    if (nv0 < 0.02) N = normalize(N + V * (0.02 - nv0));
    vec3 L = normalize(uSunDir);
    float outside = step(uWinZ, vPos.z);
    // How much of the outdoors a point sees: all of it out there, less inside the car.
    float open = smoothstep(uWinZ - 0.08, uWinZ + 0.02, vPos.z);
    // ---- The sun, through the car ----
    // Out of the window: only the car itself can shade it, when the sun is on the far side.
    float sunOut = L.z < 0.0 ? max(through(vPos, L, uWinZ) * throughFar(vPos, L, -uWinZ) * 0.85, smoothstep(-0.1, 0.25, L.y - 0.55)) : 1.0;
    sunOut = mix(sunOut, 1.0, smoothstep(uWinZ + 0.02, uWinZ + 0.16, vPos.z));
    // In the car: through this side's window, or the far side's, or over the bonnet through the windscreen.
    float sunIn = L.z > 0.0 ? through(vPos, L, uWinZ) : throughFar(vPos, L, -uWinZ) * 0.85;
    sunIn = max(sunIn, smoothstep(0.35, 0.6, L.x) * (1.0 - smoothstep(0.3, 0.55, L.y)) * 0.8);
    // (Blended across the glass, never switched at it: a hand resting on the window line would
    // otherwise flash light and dark as it rocks in and out.)
    float sunVis = mix(sunIn, sunOut, smoothstep(uWinZ - 0.03, uWinZ + 0.05, vPos.z));
    sunVis *= mix(1.0, smoothstep(0.35, 0.6, vPos.y), uLap);
    float low = mix(1.0, mix(0.74, 1.0, smoothstep(0.3, 0.8, vPos.y)), uLap);
    float nail = vMat.x, cloth = smoothstep(0.4, 0.6, vMat.y);
    #ifdef INK
      vec3 col = inkOn(cloth) * paintLight(open, 0.0) * low;
    #else
    float palm = smoothstep(0.1, 0.9, vSkin.z) * (1.0 - cloth);
    // How big a pixel is on the skin (m).
    float px = max(length(fwidth(vBind)) * 0.7, 1e-6);
    float near = 1.0 - smoothstep(0.0011, 0.0026, px);
    // Round the arm in bind space: 0 its back.
    float ang = atan(vBind.z, vBind.y);
    vec2 round_ = normalize(vBind.yz + 1e-6);
    // ---- The tones ----
    // (Just past the sleeve's hem the skin is in its shade.)
    float past = vBind.x - uHem;
    float under = (1.0 - cloth) * (1.0 - step(0.0, past - 0.006 - 0.003 * dot(round_, vec2(-0.6, 0.8))));
    vec2 k = tones(N, V, L, sunVis, mix(vAO, 1.0, cloth), open) * (1.0 - under);
    mat3 T = skinTones(uSkin, palm);
    // The nail: a paler, pinker oval, its free edge paler still.
    float rim = nail - ${NAIL_EDGE.toFixed(2)};
    float onNail = smoothstep(-0.5, 0.5, rim / max(fwidth(rim), 1e-5)) * (1.0 - cloth);
    // (On deep skin less pale, or it would look painted.)
    float dk = 1.0 - 0.45 * deepSkin();
    vec3 nailC = mix(T[0], vec3(1.0, 0.89, 0.85), 0.62 * dk);
    nailC = mix(nailC, vec3(1.0, 0.95, 0.90), smoothstep(0.80, 0.84, vSkin.w) * 0.6 * dk);
    T = mat3(mix(T[0], nailC, onNail), mix(T[1], nailC * vec3(0.90, 0.84, 0.83), onNail), mix(T[2], nailC * vec3(0.74, 0.63, 0.62), onNail));
    vec3 knit = vec3(0.0);
    mat3 C = clothTones(clothAt(vec2(vBind.x, ang * 0.036), -past, px, knit));
    T = mat3(mix(T[0], C[0], cloth), mix(T[1], C[1], cloth), mix(T[2], C[2], cloth));
    // (A rain jacket shines: one hard-edged streak where it turns to the light.)
    if (uKind > 3.5) T[0] = mix(T[0], vec3(1.0), 0.42 * cloth * seam(dot(N, normalize(V * 0.8 + L * 0.6 + vec3(0.0, 0.7, 0.0))) - 0.955));
    // ---- The ink ----
    float line = uInk.z;
    float ink = 0.0;
    // A joint's crease: across the pad side one clean line, across the back a short one, each thinning out to its ends.
    // (Halfway between two joints the distance to the nearer one jumps from one to the other: no line there.)
    float jd = vSkin.x;
    float gj = fwidth(jd);
    float steady = 1.0 - smoothstep(2.0, 4.0, gj / px);
    float pad = smoothstep(0.15, 0.75, -vSkin.y), back = smoothstep(0.55, 0.95, vSkin.y);
    ink = stroke(jd, gj, line * 0.62 * max(pad, back * 0.85)) * steady * smoothstep(0.12, 0.3, dot(N, V)) * (1.0 - cloth) * (1.0 - onNail) * near * 0.8;
    // The nail's rim.
    ink = max(ink, stroke(rim, fwidth(rim), line * 0.62) * step(0.001, nail) * (1.0 - cloth) * near * 0.85);
    // The palm's two lines: across under the fingers, and round the thumb's heel.
    if (palm > 0.5) {
      float l1 = vBind.x - (0.054 - 1.2 * (vBind.z - 0.01) * (vBind.z - 0.01));
      float l2 = length(vBind.xz - vec2(0.012, -0.03)) - 0.034;
      float e1 = smoothstep(-0.02, -0.008, vBind.z) * (1.0 - smoothstep(0.018, 0.027, vBind.z));
      float e2 = 1.0 - smoothstep(0.03, 0.048, vBind.x);
      e2 *= smoothstep(-0.004, 0.012, vBind.x) * smoothstep(-0.03, -0.018, vBind.z);
      ink = max(ink, max(stroke(l1, fwidth(l1), line * 0.55 * e1), stroke(l2, fwidth(l2), line * 0.6 * e2)) * near * 0.65);
    }
    // One line round the hollow of the wrist, and of the elbow, once it is folded.
    float fw = smoothstep(0.28, 0.75, dot(round_, vFold.xy)) * (1.0 - cloth);
    ink = max(ink, stroke(vBind.x + 0.001, fwidth(vBind.x), line * 0.75 * fw) * 0.8);
    float fe = smoothstep(0.45, 0.95, dot(round_, vFold.zw)) * (1.0 - cloth);
    ink = max(ink, stroke(vBind.x - ${ELBOW_X.toFixed(4)}, fwidth(vBind.x), line * 0.75 * fe) * 0.75);
    if (cloth > 0.01) {
      // The hem: its edge, the fold's line a centimetre and a half up, and a row of stitches between.
      float gx = fwidth(vBind.x);
      float hem = stroke(past + 0.0155, gx, line * 0.6) * 0.75;
      float st = step(fract(ang * 9.0), 0.62) * near;
      hem = max(hem, stroke(past + 0.0115, gx, line * 0.5) * st * 0.55);
      // A few folds, each a stroke that swells and thins: up from the hem, leaning round the arm.
      float fo = 0.0;
      if (uLong > 0.5) {
        // (A long sleeve's: they gather in the crook of the elbow and fan out round it, the more it bends.)
        float c = dot(round_, normalize(vFold.zw + 1e-6));
        float much = smoothstep(0.12, 0.7, length(vFold.zw));
        for (int i = 0; i < 6; i++) {
          float fi = float(i) - 2.5;
          float d = vBind.x - ${ELBOW_X.toFixed(4)} - fi * (0.0045 + 0.013 * (1.0 - c) * (0.8 + 0.4 * fract(fi * 0.618))) - 0.004 * sin(fi * 2.4);
          float w = smoothstep(-0.15 + 0.4 * fract(fi * 0.382 + 0.2), 0.75, c) * (0.35 + 0.65 * much);
          fo = max(fo, stroke(d, fwidth(d), line * 0.95 * w));
        }
        // Down the arm one long soft fold or two where the cloth hangs from it.
        for (int i = 0; i < 2; i++) {
          float s = (vBind.x + 0.128 - 0.056 * float(i)) / 0.044;
          float d = turn(ang, 2.1 - 3.4 * float(i) + (s - 0.5) * 0.9) * 0.034;
          fo = max(fo, stroke(d, px, s > 0.0 && s < 1.0 ? line * 0.85 * sin(PI * s) : 0.0) * (1.0 - knit.z));
        }
        hem *= knit.y;
      } else for (int i = 0; i < 5; i++) {
        float fi = float(i);
        float up = -(past + 0.017);
        float len = 0.030 + 0.022 * fract(fi * 0.618 + 0.3);
        float s = up / len;
        float a0 = -2.7 + fi * 1.27 + up * (7.0 - 14.0 * fract(fi * 0.5)) - up * up * 60.0;
        float d = abs(mod(ang - a0 + PI, 2.0 * PI) - PI) * 0.039;
        float w = s > 0.0 && s < 1.0 ? line * 0.95 * sin(PI * pow(s, 0.7)) : 0.0;
        fo = max(fo, stroke(d, px, w));
      }
      ink = max(ink, max(max(hem, knit.x), fo * 0.8) * cloth);
    }
    // Where the sleeve ends on the arm.
    ink = max(ink, stroke(vMat.y - 0.5, fwidth(vMat.y), line * 0.7) * 0.85);
    // ---- The light on it ----
    vec3 light = paintLight(open, k.x) * low;
    light += uTun * 0.5 * uLap * seam(N.z * 0.6 + N.y * 0.3 - 0.1) * smoothstep(0.35, 0.85, vPos.y);
    // The cabin's own light at night, in one flat step each: the tablet's screen when it is awake (it lies on
    // the seat: less of it reaches a hand out at the window), and the dash ahead.
    vec3 toTab = uTabPos - vPos;
    float dTab = length(toTab);
    light += vec3(0.5, 0.78, 1.0) * uTab * 0.3 * seam(dot(N, toTab / dTab) - 0.25) / (1.0 + dTab * dTab * 6.0) * mix(1.0, 0.45, open);
    light += vec3(0.62, 0.9, 0.72) * uGlow * 0.07 * seam(dot(N, normalize(vec3(1.0, -0.1, -0.55))) - 0.35) * mix(1.0, 0.4, open);
    vec3 col = pick(T, k);
    col = mix(col, inkOn(cloth), ink) * light;
    #endif
    col = toLinear(clamp(col, 0.0, 1.0)) * uDim;
    // Linear light, premultiplied; compose.ts grades it as it grades the world. (In the view from
    // outside the car the arm is in the world itself, all of it in the first output.)
    outA = vec4(col, 1.0) * max(outside, uAll) * uFade;
    outB = vec4(col, 1.0) * (1.0 - outside) * (1.0 - uAll) * uFade;
    outC = vec4(0.0);
  }`;


export function skinMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uEye: { value: new THREE.Vector3() },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunCol: { value: new THREE.Color(1, 1, 1) },
      uAmb: { value: new THREE.Color(0.3, 0.3, 0.3) },
      uSkin: { value: new THREE.Color(0.7, 0.38, 0.25) },
      uCloth: { value: new THREE.Color(0.2, 0.3, 0.5) },
      uWinZ: { value: 0.74 },
      uWinX: { value: new THREE.Vector4() },
      uWinY: { value: new THREE.Vector4() },
      uNight: { value: 0 },
      uGlow: { value: 0 },
      uTab: { value: 0 },
      uTabPos: { value: new THREE.Vector3(-0.4, 0.78, 0.3) },
      uDim: { value: 1 },
      uAll: { value: 0 },
      uSide: { value: 1 },
      uLap: { value: 0 },
      uTun: { value: new THREE.Color(0, 0, 0) },
      uTwist: { value: 0 },
      uKind: { value: 0 },
      uCloth2: { value: new THREE.Color(1, 1, 1) },
      uHem: { value: +SLEEVE_HEM.toFixed(4) },
      uLong: { value: 0 },
      uRide: { value: 0 },
      uPuff: { value: 0 },
      uSea: { value: 0 },
      uFlap: { value: 0 },
      uTime: { value: 0 },
      uFade: { value: 1 },
      ...INK,
    },
  });
}

/** The arm's outline (see the top): the mesh's second group, over the paint's own uniforms. */
export function inkMaterial(paint: THREE.ShaderMaterial): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, defines: { INK: 1 } });
  m.uniforms = paint.uniforms;
  return m;
}
