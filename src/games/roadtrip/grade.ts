// The film grade for the world picture: exposure, a gentle shoulder instead of a
// hard clip (so a sunlit field or a glint keeps its hue past white), a split tone
// (cool shadows, warm highlights, about 5%), a touch of saturation, an elliptical
// vignette and fine grain that hides banding in fog and sky gradients.
//
// Below about 0.6 (display-referred) it is close to identity, so the sky and the
// light the user likes keep their look; only highlights roll off. Exposure 1.0
// matches today's picture (the light keys are tuned for a clamp at 1).
//
// How to call it (compose.ts, in the composite shader, not wired yet):
//   1. Paste GRADE_GLSL into the fragment shader above main() (it needs no uniforms of its own).
//   2. Replace the world sample's `toSRGB(texture2D(world, uv).rgb)` with
//        rtGrade(texture2D(world, uv).rgb, uv, gl_FragCoord.xy, time, GRADE.exposure, GRADE.grain, GRADE.vignette)
//      passing the three numbers as uniforms (defaults in GRADE below; set grain and vignette to 0
//      for the pixel-art look, or skip the grade there entirely). The result is sRGB display colour,
//      ready for the overlay mix and the (optional) posterise.
//   3. Vignette and grain read uv/fragCoord of the whole frame; if worldAt() is called for blurred
//      taps, grade only the final world colour once, or pass grain = 0 for the taps.
// The input is the world target's linear HDR colour.

/** Defaults for the grade's three knobs. */
export const GRADE = { exposure: 1.0, grain: 0.018, vignette: 0.22 };

export const GRADE_GLSL = /* glsl */ `
  float rtGradeHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  vec3 rtGradeSRGB(vec3 c) {
    c = clamp(c, 0.0, 1.0);
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
  }
  // hdr: linear scene colour. uv: 0..1 across the frame. frag: gl_FragCoord.xy. Returns sRGB.
  vec3 rtGrade(vec3 hdr, vec2 uv, vec2 frag, float time, float exposure, float grain, float vignette) {
    vec3 c = max(hdr, 0.0) * exposure;
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    // Split tone: shadows lean to the sky's blue, highlights to the sun's warmth.
    c *= mix(vec3(0.955, 0.995, 1.05), vec3(1.04, 1.0, 0.955), smoothstep(0.03, 0.6, l));
    // A touch of saturation.
    l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = max(mix(vec3(l), c, 1.06), 0.0);
    // Shoulder: identity to 0.6, then a soft roll-off toward 1 (by luminance, so hue holds).
    float k = 0.6;
    float lo = l <= k ? l : k + (1.0 - k) * (1.0 - exp(-(l - k) / (1.0 - k)));
    c *= l > 1e-5 ? lo / l : 1.0;
    // Channels still over 1 bleed toward white instead of clipping to a flat hue.
    float m = max(c.r, max(c.g, c.b));
    if (m > 1.0) c = mix(c, vec3(lo), clamp((m - 1.0) / max(m - lo, 1e-3), 0.0, 1.0));
    vec3 s = rtGradeSRGB(c);
    // Elliptical vignette.
    float r = length((uv - 0.5) * vec2(1.0, 1.3));
    s *= 1.0 - vignette * smoothstep(0.38, 0.95, r);
    // Grain, less in the highlights, plus a 1/255 dither.
    float g = rtGradeHash(frag + fract(time * 0.618) * 311.0) - 0.5;
    s += g * grain * (1.0 - 0.6 * dot(s, vec3(0.333))) + (rtGradeHash(frag * 1.7 + 19.0) - 0.5) / 255.0;
    return s;
  }`;
