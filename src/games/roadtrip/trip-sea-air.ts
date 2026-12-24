// Under the sea: the water itself. A special trip may bring its own air (fog.ts ownAir), and the sea's is
// water: every material in the scene, the road and the car's body as much as the reef, is finished by this
// one piece of shader. For each pixel it knows
// - whether it is seen through water at all. The car is a box of air (the windows are open and nobody minds):
//   a line of sight is wet if it leaves that box under the surface. So, driving in, the surface climbs the
//   window from outside, as up an aquarium's glass, and there is never a surface inside the car;
// - how much water lies between, and the water's colour that way: brighter upward, gold toward the sun, deep
//   blue down over a drop. Distance in the water is what makes the far hills blue;
// - the net of light the waves throw down, moving over everything near.
import * as THREE from 'three';
import { ownAir, ATMO } from './fog';

/**
 * What the shader is told each frame, in the air's eight vec4s:
 * 0 toward the sun, w the surface's height (scene) · 1 the water level with the eye, w the time ·
 * 2 looking up, w how strong the net of light is · 3 xy the car's place (for the net, metres, wrapped),
 * z clear distance, w haze per metre · 4 the sky at the horizon, w how rough the waterline is ·
 * 5 the sky overhead, w how gold it is toward the sun · 6 looking down · 7 xy the car's heading, w 1
 */
export const AIR = ATMO;
/** The net of light repeats over this many metres (the car's place is wrapped to it). */
export const NET_TILE = 96;

/** The net of light: thin bright lines with soft knots, crossing and parting. p in metres, wrapped anywhere by NET_TILE. */
export const NET_GLSL = /* glsl */ `
  float seaNet(vec2 p, float t) {
    const mat3 m = mat3(-2.0, -1.0, 2.0, 3.0, -2.0, 1.0, 1.0, 2.0, 2.0);
    vec3 k = vec3(p * ${(50 / NET_TILE).toFixed(6)}, t);
    k = m * k * 0.5; float a = length(0.5 - fract(k));
    k = m * k * 0.4; a = min(a, length(0.5 - fract(k)));
    k = m * k * 0.3; a = min(a, length(0.5 - fract(k)));
    return a;
  }`;

export const SEA_AIR_GLSL = /* glsl */ `
  uniform vec4 fogAtmo[8];
  ${NET_GLSL}
  // How far along a line of sight the car's box of air ends (a hand's breadth, from outside it).
  float seaExit(vec3 ro, vec3 rd) {
    vec2 f = fogAtmo[7].xy;
    vec3 e = vec3(dot(ro.xz, f), ro.y, dot(ro.xz, vec2(-f.y, f.x)));
    if (e.x < -1.75 || e.x > 1.4 || abs(e.z) > 0.96 || e.y > 1.72 || e.y < 0.2) return 0.12;
    vec3 d = vec3(dot(rd.xz, f), rd.y, dot(rd.xz, vec2(-f.y, f.x)));
    float tx = ((d.x > 0.0 ? 1.4 : -1.75) - e.x) / (abs(d.x) < 1e-4 ? 1e-4 : d.x);
    float tz = ((d.z > 0.0 ? 0.96 : -0.96) - e.z) / (abs(d.z) < 1e-4 ? 1e-4 : d.z);
    return min(tx, tz);
  }
  // How far under the surface a line of sight goes into the water (m; below 0: it doesn't).
  float seaWet(vec3 ro, vec3 rd, out float t0) {
    t0 = 0.0;
    float W = fogAtmo[0].w;
    if (W > 4.0 && ro.y < W - 2.0) return 9.0;
    t0 = seaExit(ro, rd);
    vec3 p = ro + rd * t0;
    vec2 q = p.xz + fogAtmo[3].xy;
    float t = fogAtmo[1].w, r = fogAtmo[4].w;
    float wave = 0.018 * sin(dot(q, vec2(2.1, 1.3)) + t * 2.3) + 0.012 * sin(dot(q, vec2(-3.7, 2.9)) + t * 3.1);
    wave += r * (0.035 * sin(dot(q, vec2(5.3, -4.1)) + t * 7.0) + 0.02 * sin(dot(q, vec2(9.1, 7.7)) - t * 9.0));
    return W + wave - p.y;
  }
  // The water's own colour in a direction.
  vec3 atmoSky(vec3 rd) {
    float h = rd.y;
    vec3 c = mix(fogAtmo[1].xyz, fogAtmo[2].xyz, smoothstep(0.0, 0.6, h));
    c = mix(c, fogAtmo[6].xyz, smoothstep(0.02, -0.42, h));
    vec2 s = normalize(fogAtmo[0].xz + 1e-5);
    float to = max(dot(normalize(rd.xz + 1e-5), s), 0.0);
    c += vec3(0.75, 0.62, 0.22) * fogAtmo[5].w * pow(to, 4.0) * smoothstep(-0.35, 0.35, h) * (1.0 - 0.5 * smoothstep(0.5, 1.0, h));
    return c;
  }
  // How much water (or air) lies between the eye and world point wp (0..1), and its colour.
  vec4 atmoAir(vec3 wp) {
    vec3 ro = cameraPosition;
    vec3 d = wp - ro;
    float L = max(length(d), 1e-3);
    vec3 rd = d / L;
    float t0;
    float wet = seaWet(ro, rd, t0);
    if (wet > 0.0) {
      float k = fogAtmo[3].w * max(L - t0 - fogAtmo[3].z, 0.0);
      return vec4(atmoSky(rd), 1.0 - exp(-k * k - k * 0.55));
    }
    // Through the air: the sky's haze far off; and what lies under the water seen from over it.
    float k = L * 0.0011;
    vec4 a = vec4(mix(fogAtmo[4].xyz, fogAtmo[5].xyz, 0.12), 1.0 - exp(-k * k));
    float dw = (fogAtmo[0].w - wp.y) / max(0.2, -rd.y);
    if (dw > 0.0) {
      float u = 1.0 - exp(-dw * 0.55);
      a = vec4(mix(a.rgb, mix(fogAtmo[2].xyz, fogAtmo[1].xyz, u), max(u, 0.35)), max(a.a, u));
    }
    return a;
  }
  // The waterline on the glass: a bright lip with foam under it.
  float seaLip(vec3 wp, out float under) {
    vec3 rd = normalize(wp - cameraPosition);
    float t0;
    float w = seaWet(cameraPosition, rd, t0);
    under = w;
    float g = fogAtmo[4].w;
    return w > 8.0 ? 0.0 : smoothstep(-0.006 - 0.006 * g, 0.0, w) * (1.0 - smoothstep(0.01 + 0.02 * g, 0.015 + 0.045 * g, w));
  }`;

/** The last step of every material: the net of light on it, then the water between, then the lip of the surface. */
const END = /* glsl */ `
  {
    float netA = seaNet(vFogW.xz + fogAtmo[3].xy - fogAtmo[0].xz / max(fogAtmo[0].y, 0.2) * vFogW.y, fogAtmo[1].w * 0.32);
    float netW = fwidth(netA);
    float below = fogAtmo[0].w - vFogW.y;
    if (below > 0.0 && fogAtmo[2].w > 0.0) {
      float dist = length(vFogW - cameraPosition);
      float near = (1.0 - smoothstep(26.0, 80.0, dist)) * smoothstep(0.0, 0.6, below);
      float line = smoothstep(0.5 - netW, 0.5 + netW, netA) * 0.62 + smoothstep(0.42 - netW, 0.42 + netW, netA) * 0.3 - 0.13;
      gl_FragColor.rgb *= 1.0 + fogAtmo[2].w * near * line * vec3(1.0, 1.0, 0.86) * 1.05;
    }
    vec4 air = atmoAir(vFogW);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, air.rgb, air.a);
    if (fogAtmo[0].w < 4.0) {
      float under;
      float lip = seaLip(vFogW, under);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.75, 0.93, 0.9), lip * 0.85);
    }
  }`;

ownAir(SEA_AIR_GLSL, END);

/** Set one of the air's vec4s: a colour (or a direction) and its fourth number. */
export function setAir(i: number, c: THREE.Color | THREE.Vector3, w: number): void {
  if (c instanceof THREE.Color) (AIR[i * 4] = c.r), (AIR[i * 4 + 1] = c.g), (AIR[i * 4 + 2] = c.b);
  else (AIR[i * 4] = c.x), (AIR[i * 4 + 1] = c.y), (AIR[i * 4 + 2] = c.z);
  AIR[i * 4 + 3] = w;
}
