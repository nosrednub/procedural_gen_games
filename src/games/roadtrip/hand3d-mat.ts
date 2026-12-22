// The child's skin (and T-shirt sleeve), lit by the same sun and sky as the world.
//
// No outlines: the form is all light. Skin in layers: diffuse wraps a little further
// round in red than in blue and a warm band runs along the shadow line (light scattered
// under the skin), thin parts (fingers, the web of the thumb, the edges of the hand) glow
// red with the sun behind them, a soft two-lobe sheen whose roughness varies (drier palm
// and knuckles), fine relief (pores, wrinkles over the knuckles, a crease across each
// joint's pad side, the palm's lines) faded out where a pixel is too coarse to hold it,
// a paler palm side, nails with a moon and a free edge, the sky on the rims tinted by the
// skin, baked occlusion in the creases, and a darker cabin:
// inside the car the sun only gets in through the windows (an analytic test of the
// window openings), the sky only partly. At night the dash and the tablet light it.
//
// It writes two pictures at once: the parts of the arm beyond the window plane
// (drawn over the world, under the painted cabin) and the parts inside the car (drawn
// over the cabin), premultiplied, already in display colour.
import * as THREE from 'three';
import { ELBOW_X } from './hand3d-mesh';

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

const VERT = /* glsl */ `
  #include <common>
  #include <skinning_pars_vertex>
  in float aAO;
  in vec4 aMat;
  in vec2 aSide;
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
  out vec4 vMat;
  out vec2 vSide;
  void main() {
    #include <skinbase_vertex>
    {
      float tw = uTwist * twistShare(position.x);
      float c = cos(tw), s = sin(tw);
      mat4 R = mat4(1.0, 0.0, 0.0, 0.0, 0.0, c, s, 0.0, 0.0, -s, c, 0.0, 0.0, 0.0, 0.0, 1.0);
      if (skinIndex.x > 0.5 && skinIndex.x < 4.5) boneMatX = boneMatX * R;
      if (skinIndex.y > 0.5 && skinIndex.y < 4.5) boneMatY = boneMatY * R;
      if (skinIndex.z > 0.5 && skinIndex.z < 4.5) boneMatZ = boneMatZ * R;
      if (skinIndex.w > 0.5 && skinIndex.w < 4.5) boneMatW = boneMatW * R;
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
    if (uFlap > 0.001 && aMat.w > 0.01) {
      float a = atan(position.z, position.y);
      float w = sin(position.x * 70.0 + uTime * (18.0 + 14.0 * uFlap) + a * 2.0) * 0.6 + sin(position.x * 43.0 - uTime * 23.0 + a * 3.0 + 1.3) * 0.4;
      transformed += normal * (aMat.w * uFlap * (0.0012 + 0.0026 * uFlap) * w);
    }
    #include <skinning_vertex>
    vBind = position;
    vPos = transformed;
    vN = normalize(objectNormal);
    vAO = aAO;
    vMat = aMat;
    vSide = aSide;
    vSkin = aSkin;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
  }`;

const FRAG = /* glsl */ `
  precision highp float;
  in vec3 vPos;
  in vec3 vN;
  in vec3 vBind;
  in float vAO;
  in vec4 vMat;
  in vec2 vSide;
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
  uniform float uWinZ;
  // The window opening on its plane: x of its rear and front edges (a line each: x = a + b*y), y of its top, its sill line (y = c + d*x).
  uniform vec4 uWinX;
  uniform vec4 uWinY;
  uniform float uNight;
  uniform float uGlow;
  uniform float uTab;
  uniform vec3 uTabPos;
  uniform float uTogether[4];
  uniform float uWarm;
  uniform float uDim;
  uniform float uAll;
  uniform float uFade;
  const float PI = 3.14159265;

  float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float vnoise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  ${WINDOW_SUN_GLSL}
  vec3 toSRGB(vec3 c) {
    c = clamp(c, 0.0, 1.0);
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
  }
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
    // ---- Material ----
    float nail = vMat.x, flush = vMat.y, thin = vMat.z, cloth = vMat.w;
    float palm = vSkin.z * (1.0 - cloth);
    // How big a pixel is on the skin (m): detail finer than about two pixels fades out, so nothing shimmers.
    float px = length(fwidth(vBind));
    float fine = 1.0 - smoothstep(0.0007, 0.0016, px);
    float mid = 1.0 - smoothstep(0.0016, 0.004, px);
    // A child's skin: an even tone with soft, warm mottling (a little rosier, a little sallower), not a texture.
    float mott = vnoise(vBind * 260.0) * 0.6 + vnoise(vBind * 900.0) * 0.4;
    float blot = vnoise(vBind * 70.0 + 3.1);
    vec3 skin = uSkin * (0.95 + 0.08 * mott) * mix(vec3(1.0, 0.97, 0.98), vec3(1.03, 0.96, 0.93), blot);
    skin = mix(skin, skin * vec3(1.0, 0.8, 0.8), flush * 0.55);
    // The palm side: paler and pinker (less pigment, more blood near the surface).
    skin = mix(skin, skin * vec3(1.1, 0.93, 0.88) + vec3(0.03, 0.01, 0.005), palm * 0.75);
    // ---- The skin's own relief: pores and fine lines, the creases at the finger joints ----
    float jd = vSkin.x;
    float back = max(vSkin.y, 0.0);
    float front = max(-vSkin.y, 0.0);
    // Over the knuckles a few soft wrinkles across the finger; on the pad side one clean line a joint.
    // (Each line at least a pixel and a half wide, fainter as it widens: a line finer than a pixel is caught
    // by some pixels and missed by the next, a dotted seam along the joint. The wrinkles, 1.9 mm apart,
    // fade before a pixel is a third of that.)
    float cw = max(0.0007, px * 1.5);
    // (Halfway between two joints the distance to the nearer one jumps from one joint to the other, and the
    // triangles across the jump blend through 0: a false joint line, broken up along their edges. There the
    // distance changes many times faster than the skin itself: no lines there.)
    float jumpK = 1.0 - smoothstep(2.5, 5.0, fwidth(jd) / max(px, 1e-6));
    float wrinkle = cos(jd * 6.2832 / 0.0019) * exp(-(jd * jd) / (0.0032 * 0.0032)) * back * (1.0 - smoothstep(0.0003, 0.0007, px)) * jumpK;
    float crease = exp(-(jd * jd) / (cw * cw)) * front * (0.0007 / cw) * jumpK;
    // The palm's own lines (in the hand's rest shape: across under the fingers, and round the thumb's heel).
    float pl = 0.0;
    if (palm > 0.01) {
      float l1 = abs(vBind.x - (0.054 - 0.12 * (vBind.z - 0.01) * (vBind.z - 0.01) * 10.0));
      float l2 = abs(length(vBind.xz - vec2(0.012, -0.03)) - 0.034);
      float w1 = max(0.0009, px * 1.5), w2 = max(0.0008, px * 1.5);
      pl = (exp(-l1 * l1 / (w1 * w1)) * (0.0009 / w1) * step(-0.018, vBind.z) + exp(-l2 * l2 / (w2 * w2)) * (0.0008 / w2) * step(vBind.x, 0.05)) * palm;
    }
    float pores = (vnoise(vBind * 1500.0) - 0.5) * fine + (vnoise(vBind * vec3(380.0, 1700.0, 1700.0)) - 0.5) * 0.6 * fine;
    // (A child's skin is smooth: the pores barely break the light, the creases do.)
    float h = pores * 0.22 + wrinkle * 0.45 * mid - (crease * 1.3 + pl * 1.0) * mid;
    h *= (1.0 - cloth) * (1.0 - nail);
    // Bumped through the screen's derivatives (no tangents needed): a few tenths of a millimetre.
    {
      vec3 dpx = dFdx(vPos), dpy = dFdy(vPos);
      float hb = h * 0.00025;
      float dhx = dFdx(hb), dhy = dFdy(hb);
      vec3 r1 = cross(dpy, N), r2 = cross(N, dpx);
      float det = dot(dpx, r1);
      if (abs(det) > 1e-12) N = normalize(abs(det) * N - sign(det) * (dhx * r1 + dhy * r2));
    }
    // The nail: pink over the bed, a pale moon at its base, the free edge whiter, glossier than skin.
    float nu = vSkin.w;
    vec3 nailC = mix(skin * vec3(1.06, 0.86, 0.86), vec3(0.86, 0.74, 0.68), 0.35);
    nailC = mix(nailC, vec3(0.9, 0.84, 0.8), (1.0 - smoothstep(0.08, 0.28, nu)) * 0.45 + smoothstep(0.86, 0.98, nu) * 0.5);
    vec3 alb = mix(skin, nailC, nail);
    // (A touch darker down in the creases.)
    alb *= 1.0 - (crease * 0.16 + pl * 0.14) * mid;
    alb = mix(alb, uCloth * (0.9 + 0.15 * vnoise(vBind * 1400.0)), cloth);
    // Occlusion: baked, plus the sides of fingers closed up against their neighbours.
    float ao = vAO;
    // (Strongest right where a finger's side faces its neighbour: a dark line between the fingers.)
    float side = clamp(vSide.x + vSide.y, 0.0, 1.0);
    ao *= 1.0 - 0.62 * side * side;
    float NL = dot(N, L);
    // Diffuse wrapping further in red: the light scattered under the skin comes out past the shadow line.
    vec3 wrap = mix(vec3(0.34, 0.14, 0.08), vec3(0.1), cloth);
    vec3 dif = clamp((NL + wrap) / ((1.0 + wrap) * (1.0 + wrap)), 0.0, 1.0);
    // Sky above, warm ground bounce below; dimmer in the car.
    float up = N.y * 0.5 + 0.5;
    vec3 hemi = uAmb * mix(vec3(0.5, 0.42, 0.34), vec3(1.0, 1.04, 1.12), up * up);
    hemi *= mix(0.42 + 0.2 * up, 1.0, open);
    vec3 light = uSunCol * dif * sunVis + hemi * ao;
    // The cabin's own light at night: the dash ahead, the tablet's screen when it is awake (it lies on
    // the seat: less of it reaches a hand out at the window).
    vec3 toTab = uTabPos - vPos;
    float dTab = length(toTab);
    light += vec3(0.5, 0.78, 1.0) * uTab * 0.25 * max(0.0, dot(N, toTab / dTab) * 0.7 + 0.3) / (1.0 + dTab * dTab * 6.0) * ao * mix(1.0, 0.45, open);
    light += vec3(1.0, 0.62, 0.32) * uGlow * 0.05 * max(0.0, dot(N, normalize(vec3(1.0, -0.2, -0.55))) * 0.6 + 0.4) * ao;
    vec3 col = alb * light / PI;
    float skinK = (1.0 - cloth) * (1.0 - nail * 0.7);
    // The warm band along the shadow line, where light that went in on the lit side comes back out.
    float term = smoothstep(-0.38, 0.02, NL) * (1.0 - smoothstep(0.02, 0.5, NL));
    col += uSunCol * sunVis * vec3(0.5, 0.12, 0.05) * term * 0.55 * skinK * alb / PI;
    // Light through thin flesh against the sun (fingers, the web of the thumb, the edges of the hand):
    // red, strongest looking toward the sun through them and at their edges.
    vec3 Lt = normalize(L + N * 0.35);
    float through_ = pow(clamp(dot(V, -Lt), 0.0, 1.0), 3.0);
    float edge = pow(1.0 - max(dot(N, V), 0.0), 2.0);
    float wrapB = clamp(-NL * 0.6 + 0.4, 0.0, 1.0);
    col += uSunCol * sunVis * vec3(0.95, 0.33, 0.18) * thin * (through_ * (0.5 + 0.5 * edge) * 0.75 + wrapB * 0.1) * skinK * alb / PI;
    // Sheen: two lobes (the oil on skin, broad and soft; a tight one on nails). The palm and the
    // knuckles are drier; the sheen breaks up a little over the pores.
    vec3 Hh = normalize(L + V);
    float NH = max(dot(N, Hh), 0.0);
    float NV = max(dot(N, V), 1e-3);
    float NLc = max(NL, 0.0);
    float rough = mix(0.44, 0.58, mott) + 0.1 * palm + 0.08 * (back + flush * 0.5);
    rough = mix(mix(rough, 0.18, nail), 0.85, cloth);
    float a = rough * rough;
    float a2 = a * a;
    float dd = NH * NH * (a2 - 1.0) + 1.0;
    float D = a2 / (PI * dd * dd);
    float F = 0.028 + 0.972 * pow(1.0 - max(dot(V, Hh), 0.0), 5.0);
    float k = a * 0.5;
    float Vis = 0.25 / ((NLc * (1.0 - k) + k) * (NV * (1.0 - k) + k));
    col += uSunCol * sunVis * NLc * D * F * Vis * (1.0 - cloth * 0.8) * (0.75 + 0.25 * mott);
    // The sky in the rims, coloured by the skin it lies on (not a grey outline).
    float fr = pow(1.0 - NV, 3.0);
    col += uAmb * mix(alb * 1.6, vec3(0.6), 0.25) * fr * 0.1 * ao * mix(0.4, 1.0, open) * (1.0 - cloth * 0.5);
    col *= uDim;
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
      uTogether: { value: [1, 1, 1, 1] },
      uWarm: { value: 0.3 },
      uDim: { value: 1 },
      uAll: { value: 0 },
      uTwist: { value: 0 },
      uFlap: { value: 0 },
      uTime: { value: 0 },
      uFade: { value: 1 },
    },
  });
}
