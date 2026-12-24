// On the moon: the air, and the want of it. A special trip may bring its own (fog.ts ownAir). This one begins as the
// dusk over a mountain, goes white in a cloud, and then there is none: the sky is black, nothing far off is hazy,
// and what hides the distance is the ground itself, which curves away close by (the moon is small). Every
// vertex in the scene, the road's as much as the rocks', is let down by the square of how far off it is, so that
// things come up over the horizon as ships do.
//
// For each pixel, of every material:
// - the dusk's haze, and the cloud's white, as long as there is any;
// - the far end of the ramp comes apart into stippled dots among the stars, beyond a distance the trip sets
//   (the sky, drawn last, shows through), and the moon's ground comes together out of them.
import * as THREE from 'three';
import { ownAir, ATMO } from './fog';

/**
 * What the shader is told each frame, in the air's eight vec4s:
 * 0 toward the sun, w the time · 1 the middle of the Earth, w how far off it is (in its own half-widths; 0: none) ·
 * 2 the same for the moon seen from afar · 3 x where things begin to come apart, y where they are gone (m), z how
 * white the cloud is round us, w how fast the ground curves away (drop = w * m²) · 4 the dusk level with the eye, w how
 * much dusk there is · 5 the dusk overhead, w how much of the Milky Way · 6 the cloud's colour, w haze per metre ·
 * 7 the glow where the sun went down, w how much of the moon's far hills
 */
export const AIR = ATMO;
/** Nothing bends within this far of the car (m): where the hand works, a thing is where the script says it is. */
export const FLAT = 40;

export const BALL_GLSL = /* glsl */ `
  // Where a line of sight meets a ball seen from outside it (b: its middle's direction, how far off in its own
  // half-widths): the way out of it there, w 1; or w 0 and how near it passes (x: 1 its edge, more outside).
  vec4 ball(vec3 rd, vec4 b) {
    if (b.w <= 1.0) return vec4(9.0, 0.0, 0.0, 0.0);
    float m = dot(rd, b.xyz) * b.w, q = b.w * b.w - m * m;
    if (m < 0.0) return vec4(9.0, 0.0, 0.0, 0.0);
    if (q > 1.0) return vec4(sqrt(q), 0.0, 0.0, 0.0);
    return vec4(rd * (m - sqrt(1.0 - q)) - b.xyz * b.w, 1.0);
  }`;

const AIR_GLSL = /* glsl */ `
  uniform vec4 fogAtmo[8];
  ${BALL_GLSL}
  // The dusk's sky, plain.
  vec3 atmoSky(vec3 rd) {
    float h = clamp(rd.y, 0.0, 1.0);
    vec3 c = mix(fogAtmo[4].xyz, fogAtmo[5].xyz, pow(h, 0.6));
    vec2 s = normalize(vec2(0.55, 0.83));
    float to = max(dot(normalize(rd.xz + 1e-5), s), 0.0);
    c = mix(c, fogAtmo[7].xyz, pow(to, 3.0) * exp(-h * 5.0) * 0.8);
    return mix(c, fogAtmo[6].xyz, fogAtmo[3].z);
  }
  // How much air lies between the eye and world point wp (0..1), and its colour.
  vec4 atmoAir(vec3 wp) {
    float L = length(wp - cameraPosition);
    float k = fogAtmo[6].w * max(L - 3.0, 0.0);
    if (k <= 0.0) return vec4(0.0);
    vec3 rd = (wp - cameraPosition) / max(L, 1e-3);
    float a = 1.0 - exp(-k * k - k * 0.4);
    return vec4(atmoSky(rd), max(a, fogAtmo[3].z * smoothstep(3.0, 26.0, L)));
  }
  // An even stipple, for things that come apart.
  float moonDots() {
    vec2 q = mod(floor(gl_FragCoord.xy), 4.0), h = floor(q * 0.5), l = q - 2.0 * h;
    vec2 r = vec2(l.x == l.y ? l.x : 3.0 - l.x, h.x == h.y ? h.x : 3.0 - h.x);
    return (r.x * 4.0 + r.y + 0.5) / 16.0;
  }`;

const END = /* glsl */ `
  {
    float apart = length(vFogW - cameraPosition);
    if (apart > fogAtmo[3].x && moonDots() < (apart - fogAtmo[3].x) / (fogAtmo[3].y - fogAtmo[3].x)) discard;
    vec4 air = atmoAir(vFogW);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, air.rgb, air.a);
  }`;

/** The last step of every vertex: the moon curves away. */
export const BEND = /* glsl */ `
  {
    float off = max(length(vFogW.xz) - ${FLAT.toFixed(1)}, 0.0);
    if (off > 0.0) gl_Position = projectionMatrix * viewMatrix * vec4(vFogW - vec3(0.0, off * off * fogAtmo[3].w, 0.0), 1.0);
  }`;

ownAir(AIR_GLSL, END, BEND);

/** How far a thing `far` metres off is let down (m), for the script. */
export const drop = (far: number): number => Math.max(0, far - FLAT) ** 2 * AIR[15];

/** Set one of the air's vec4s: a colour (or a direction) and its fourth number. */
export function setAir(i: number, c: THREE.Color | THREE.Vector3, w: number): void {
  if (c instanceof THREE.Color) (AIR[i * 4] = c.r), (AIR[i * 4 + 1] = c.g), (AIR[i * 4 + 2] = c.b);
  else (AIR[i * 4] = c.x), (AIR[i * 4 + 1] = c.y), (AIR[i * 4 + 2] = c.z);
  AIR[i * 4 + 3] = w;
}
