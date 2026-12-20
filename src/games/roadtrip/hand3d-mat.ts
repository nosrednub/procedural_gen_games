// The child's skin (and T-shirt sleeve), lit by the same sun and sky as the world.
//
// No outlines: the form is all light. Diffuse wraps a little further round in red
// than in blue (light scattered under the skin), thin parts (fingers, the web of the
// thumb, the edges of the hand) glow red with the sun behind them, a soft two-lobe
// sheen, the sky on the rims, baked occlusion in the creases, and a darker cabin:
// inside the car the sun only gets in through the windows (an analytic test of the
// window openings), the sky only partly. At night the dash and the tablet light it.
//
// It writes two pictures at once: the parts of the arm beyond the window plane
// (drawn over the world, under the painted cabin) and the parts inside the car (drawn
// over the cabin), premultiplied, already in display colour.
import * as THREE from 'three';

export interface SkinUniforms {
  [k: string]: THREE.IUniform;
}

const VERT = /* glsl */ `
  #include <common>
  #include <skinning_pars_vertex>
  in float aAO;
  in vec4 aMat;
  in vec2 aSide;
  out vec3 vPos;
  out vec3 vN;
  out vec3 vBind;
  out float vAO;
  out vec4 vMat;
  out vec2 vSide;
  void main() {
    #include <skinbase_vertex>
    #include <beginnormal_vertex>
    #include <skinnormal_vertex>
    #include <begin_vertex>
    #include <skinning_vertex>
    vBind = position;
    vPos = transformed;
    vN = normalize(objectNormal);
    vAO = aAO;
    vMat = aMat;
    vSide = aSide;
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
  layout(location = 0) out vec4 outA;
  layout(location = 1) out vec4 outB;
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
  const float PI = 3.14159265;

  float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float vnoise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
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
    float inside = smoothstep(xr - soft, xr + soft, h.x) * smoothstep(-soft, soft, uWinY.x - h.y) * smoothstep(yb - soft, yb + soft, h.y);
    // In front of the opening: the B-pillar, then the front door's window, then the windscreen pillar.
    float front = smoothstep(xf - soft, xf + soft, h.x);
    float pillar = 1.0 - smoothstep(0.0, soft, abs(h.x - (xf + 0.05)) - 0.05);
    inside *= mix(1.0, (1.0 - pillar) * smoothstep(xf + 0.75 + soft, xf + 0.75 - soft, h.x), front);
    return inside;
  }
  // The far side of the car: its windows run its whole length (rear, rear door, front door, windscreen
  // corner), so only their height matters: between the sill and the roof.
  float throughFar(vec3 p, vec3 L, float zp) {
    if (abs(L.z) < 1e-3) return 0.0;
    float t = (zp - p.z) / L.z;
    if (t < 0.0) return 1.0;
    vec3 h = p + L * t;
    float yb = uWinY.z + uWinY.w * h.x;
    return smoothstep(yb - 0.03, yb + 0.03, h.y) * smoothstep(-0.03, 0.03, uWinY.x - h.y);
  }
  vec3 toSRGB(vec3 c) {
    c = clamp(c, 0.0, 1.0);
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
  }
  void main() {
    vec3 N = normalize(vN);
    vec3 V = normalize(uEye - vPos);
    if (dot(N, V) < -0.2) N = -N; // (never seen, but keep it sane)
    vec3 L = normalize(uSunDir);
    float outside = step(uWinZ, vPos.z);
    // How much of the outdoors a point sees: all of it out there, less inside the car.
    float open = smoothstep(uWinZ - 0.08, uWinZ + 0.02, vPos.z);
    // ---- The sun, through the car ----
    float sunVis;
    if (vPos.z > uWinZ) {
      // Out of the window: only the car itself can shade it, when the sun is on the far side.
      sunVis = L.z < 0.0 ? max(through(vPos, L, uWinZ) * throughFar(vPos, L, -uWinZ) * 0.85, smoothstep(-0.1, 0.25, L.y - 0.55)) : 1.0;
      sunVis = mix(sunVis, 1.0, smoothstep(uWinZ + 0.05, uWinZ + 0.25, vPos.z));
    } else {
      sunVis = L.z > 0.0 ? through(vPos, L, uWinZ) : throughFar(vPos, L, -uWinZ) * 0.85;
      // ...or over the bonnet through the windscreen.
      sunVis = max(sunVis, smoothstep(0.35, 0.6, L.x) * (1.0 - smoothstep(0.3, 0.55, L.y)) * 0.8);
    }
    // ---- Material ----
    float nail = vMat.x, flush = vMat.y, thin = vMat.z, cloth = vMat.w;
    float mott = vnoise(vBind * 260.0) * 0.6 + vnoise(vBind * 900.0) * 0.4;
    vec3 skin = uSkin * (0.94 + 0.1 * mott);
    skin = mix(skin, skin * vec3(1.0, 0.8, 0.8), flush * 0.55);
    vec3 nailC = mix(skin * vec3(1.06, 0.86, 0.86), vec3(0.86, 0.74, 0.68), 0.35);
    vec3 alb = mix(skin, nailC, nail);
    alb = mix(alb, uCloth * (0.9 + 0.15 * vnoise(vBind * 1400.0)), cloth);
    // Occlusion: baked, plus the sides of fingers closed up against their neighbours.
    float ao = vAO;
    // (Strongest right where a finger's side faces its neighbour: a dark line between the fingers.)
    float side = clamp(vSide.x + vSide.y, 0.0, 1.0);
    ao *= 1.0 - 0.62 * side * side;
    float NL = dot(N, L);
    // Diffuse wrapping further in red: the scatter under the skin.
    vec3 wrap = mix(vec3(0.32, 0.13, 0.08), vec3(0.1), cloth);
    vec3 dif = clamp((NL + wrap) / ((1.0 + wrap) * (1.0 + wrap)), 0.0, 1.0);
    // Sky above, warm ground bounce below; dimmer in the car.
    float up = N.y * 0.5 + 0.5;
    vec3 hemi = uAmb * mix(vec3(0.5, 0.42, 0.34), vec3(1.0, 1.04, 1.12), up * up);
    hemi *= mix(0.42 + 0.2 * up, 1.0, open);
    vec3 light = uSunCol * dif * sunVis + hemi * ao;
    // The cabin's own light at night: the dash ahead, the tablet's screen when it is awake.
    vec3 toTab = uTabPos - vPos;
    float dTab = length(toTab);
    light += vec3(0.5, 0.78, 1.0) * uTab * 0.25 * max(0.0, dot(N, toTab / dTab) * 0.7 + 0.3) / (1.0 + dTab * dTab * 6.0) * ao;
    light += vec3(1.0, 0.62, 0.32) * uGlow * 0.05 * max(0.0, dot(N, normalize(vec3(1.0, -0.2, -0.55))) * 0.6 + 0.4) * ao;
    vec3 col = alb * light / PI;
    // Light through thin flesh: red, against the sun.
    float back = pow(clamp(dot(-V, L), 0.0, 1.0), 4.0);
    float wrapB = clamp(-NL * 0.6 + 0.4, 0.0, 1.0);
    col += uSunCol * sunVis * vec3(0.9, 0.35, 0.22) * (back * 0.55 * thin + wrapB * 0.1 * thin) * alb * (1.0 - cloth) / PI;
    // Sheen: two lobes (the oil on skin, broad and soft; a tight one on nails).
    vec3 Hh = normalize(L + V);
    float NH = max(dot(N, Hh), 0.0);
    float NV = max(dot(N, V), 1e-3);
    float NLc = max(NL, 0.0);
    float rough = mix(mix(0.5, 0.2, nail), 0.85, cloth);
    float a = rough * rough;
    float a2 = a * a;
    float dd = NH * NH * (a2 - 1.0) + 1.0;
    float D = a2 / (PI * dd * dd);
    float F = 0.028 + 0.972 * pow(1.0 - max(dot(V, Hh), 0.0), 5.0);
    float k = a * 0.5;
    float Vis = 0.25 / ((NLc * (1.0 - k) + k) * (NV * (1.0 - k) + k));
    col += uSunCol * sunVis * NLc * D * F * Vis * (1.0 - cloth * 0.8) * (0.7 + 0.3 * mott);
    // The sky in the rims.
    float fr = pow(1.0 - NV, 3.0);
    col += uAmb * vec3(0.95, 1.0, 1.1) * fr * 0.12 * ao * mix(0.4, 1.0, open) * (1.0 - cloth * 0.5);
    col *= uDim;
    // Linear light, premultiplied; compose.ts grades it as it grades the world. (In the view from
    // outside the car the arm is in the world itself, all of it in the first output.)
    outA = vec4(col, 1.0) * max(outside, uAll);
    outB = vec4(col, 1.0) * (1.0 - outside) * (1.0 - uAll);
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
    },
  });
}
