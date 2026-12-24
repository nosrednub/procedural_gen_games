// How the child is drawn: flat paint and ink, like the cabin round them (cabin-kit.ts bands) and
// the pictures in ref/roadtrip. Shared by the arm (hand3d-mat.ts) and the rest of the body (body3d.ts).
//
// - Each material is three flat tones (lit, mid, shade) of its own colour. The sun chooses the lit
//   one, by which way the surface faces and whether the sun gets to it through the windows; where it doesn't,
//   the sky from above chooses between mid and shade. Where two tones meet is a narrow stippled seam,
//   a few picture pixels wide at any size.
// - The tones are display colours. The scene has one brightness for each side of the window: in the car the
//   painting's own (compose.ts tint), outside what the sun and sky add up to; the sun and sky only
//   lean the hue a little.
// - The outline is the same surface drawn inside out, a line's width bigger; lines on the surface (a
//   joint's crease, a hem) are drawn in the shader at the same weight. Widths are in picture pixels, so a
//   line weighs the same on a phone, a big screen and the half-size pixel look.
import * as THREE from 'three';

/** What compose.ts tells both materials each frame (shared uniforms). */
export const INK = {
  /** The painting's light now (compose.ts tint, a tunnel's lamps included). */
  uCabin: { value: new THREE.Color(1, 1, 1) },
  /** The size of a pixel of the bound target in clip space (x, y), the outline's width in its pixels, and a seam's step in them. */
  uInk: { value: new THREE.Vector4(2 / 1336, 2 / 760, 1.75, 1) },
};
/** The outline's width, in pixels of a picture 756 high (the painting's own units). */
const LINE = 1.75;

/** Set the line's weight for a target `w` × `h` showing part of a picture `whole` pixels high. */
export function inkFor(w: number, h: number, whole: number): void {
  const k = whole / 756;
  // (Never under a pixel and a third: a thinner line breaks up where there is no antialiasing.)
  INK.uInk.value.set(2 / w, 2 / h, Math.max(1.35, LINE * k), Math.max(1, k));
}

/** For the vertex shader: push a clip-space point out by the line's width along its normal. `cn` is the normal in clip space (w too). */
export const INK_VERT = /* glsl */ `
  uniform vec4 uInk;
  // (\`k\` thins the line; far away, seen from outside the car, it is never wider than a couple of millimetres.)
  vec4 inkOut(vec4 c, vec4 cn, float k) {
    vec2 d = (cn.xy - c.xy / c.w * cn.w) / uInk.xy;
    float w = min(uInk.z, max(0.7, 0.0022 * projectionMatrix[1][1] / (c.w * uInk.y)));
    c.xy += normalize(d + 1e-9) * uInk.xy * w * k * c.w;
    // (And a hair further off than it is: where skin only creases, the line stays under it, not through it in specks.)
    c.z = (c.z - projectionMatrix[2][2] * 0.0015) * c.w / (c.w + 0.0015);
    return c;
  }
`;

export const INK_FRAG = /* glsl */ `
  uniform vec4 uInk;
  uniform vec3 uCabin;
  vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c)); }
  vec3 toDisplay(vec3 c) {
    c = clamp(c, 0.0, 1.0);
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
  }
  // 1 past the edge of a tone (d > 0), 0 before it, and between them the cabin's stippled seam: a quarter,
  // a half, three quarters of the pixels, a step of uInk.w pixels each. \`g\` is how fast d changes a pixel.
  float seam(float d, float g) {
    float t = d / max(g, 1e-6) / uInk.w;
    float n = t < -1.5 ? 0.0 : t < -0.5 ? 1.0 : t < 0.5 ? 2.0 : t < 1.5 ? 3.0 : 4.0;
    vec2 q = mod(floor(gl_FragCoord.xy), 2.0);
    float rank = q.x == q.y ? q.x : 3.0 - q.x;
    return step(rank + 0.5, n);
  }
  float seam(float d) { return seam(d, fwidth(d)); }
  // A drawn line where c crosses 0, \`w\` pixels wide; \`g\` is how fast c changes a pixel.
  float stroke(float c, float g, float w) { return clamp(w * 0.5 + 0.5 - abs(c) / max(g, 1e-7), 0.0, 1.0) * min(1.0, w); }
  const vec3 LUM = vec3(0.2126, 0.7152, 0.0722);

  // How much of the light is the sun's own: none under a thick sky (there the tones follow the sky alone).
  float sunShare() { return smoothstep(0.9, 1.9, dot(uSunCol, LUM) / max(dot(uAmb, LUM), 1e-4)); }
  // Which tones a point takes: x 1 the lit one, y 1 the mid one (else the shade). \`sun\` is how much
  // of the sun gets to it, \`dark\` 0..1 how closed in it is, \`sky\` how much of the sky it has.
  vec2 tones(vec3 N, vec3 V, vec3 L, float sun, float ao, float sky) {
    float share = sunShare();
    float dSun = min(dot(N, L) - 0.2, (sun - 0.5) * 0.7) - (1.0 - share) * 1.4;
    // (With no sun, or out of it, the light is from above and a little from where we look.)
    float f = dot(N, normalize(V * 0.75 + vec3(0.0, 1.0, 0.0)));
    float dSky = f - mix(0.80, 1.5, max(share, 1.0 - sky));
    float dMid = min(f - 0.34, (ao - 0.42) * 1.5);
    return vec2(max(seam(dSun), seam(dSky)), seam(dMid));
  }
  // The scene's brightness out of the window, from the sun and the sky together (1 about noon).
  float outdoors() {
    float e = (dot(uSunCol, LUM) * 0.6 + dot(uAmb, LUM)) / 3.14159265;
    return 1.03 * (1.0 - exp(-4.6 * e)) * (1.0 - 0.12 * uNight);
  }
  vec3 lean(vec3 c, float k) { return mix(vec3(1.0), c / max(dot(c, LUM), 1e-4), k); }
  // The light the paint is seen in: \`open\` 0 in the car .. 1 out of the window, \`lit\` 1 in the sun.
  vec3 paintLight(float open, float lit) {
    vec3 hue = mix(lean(uAmb, 0.22 - 0.08 * uNight), lean(uSunCol, 0.2 - 0.12 * uNight), lit * sunShare());
    vec3 away = outdoors() * hue;
    vec3 inside = uCabin * mix(vec3(0.9), lean(uSunCol, 0.14 - 0.1 * uNight), lit * sunShare());
    return mix(inside, away, open);
  }
  // How deep the skin is: 0 for all from the fairest to a little past the child's own as it comes, up to 1.
  float deepSkin() { return 1.0 - smoothstep(0.26, 0.70, dot(pow(toDisplay(uSkin), vec3(0.72)), LUM)); }
  // Three tones of a child's skin, whatever its colour: the shadows warmer and deeper, not greyer.
  // (On deep skin the steps are wider and less red: the same ones would run together, or look sunburnt.)
  mat3 skinTones(vec3 linear, float palm) {
    vec3 s = pow(toDisplay(linear), vec3(0.72));
    s = mix(s, mix(s, vec3(1.0, 0.86, 0.80), 0.35), palm);
    float d = deepSkin();
    // (By moonlight its forms are held up a little, or the arm would be a black shape.)
    s *= 1.0 + 0.25 * d * uNight;
    return mat3(s, s * mix(vec3(0.885, 0.805, 0.775), vec3(0.835, 0.785, 0.775), d), s * mix(vec3(0.715, 0.585, 0.56), vec3(0.62, 0.55, 0.55), d));
  }
  // ...and of cloth: the shadows a little cooler.
  mat3 clothTones(vec3 linear) {
    vec3 s = toDisplay(linear);
    return mat3(s, s * vec3(0.80, 0.80, 0.835), s * vec3(0.57, 0.57, 0.625));
  }
  vec3 pick(mat3 t, vec2 k) { return mix(mix(t[2], t[1], k.y), t[0], k.x); }
  // An angle's distance from another, the short way round.
  float turn(float a, float b) { return mod(a - b + 3.14159265, 6.2831853) - 3.14159265; }
  // The ink itself: dark brown on skin (darker on deep skin, or it would vanish in its shadows), near black on cloth.
  // Darker with the scene, never lost into it.
  vec3 inkOn(float cloth) { return mix(mix(vec3(0.225, 0.105, 0.085), vec3(0.075, 0.035, 0.035), deepSkin()), vec3(0.085, 0.07, 0.078), cloth); }
`;
