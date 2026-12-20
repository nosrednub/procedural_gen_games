// How the ground is painted: the texture laid over the land's vertex colours.
// Owned by the scenery/surfaces work; land.ts only applies it.
//
// The land's colour comes from its landscape (vertex colours, land.ts); this
// shader lays photographed detail over it (CC0 scans from Poly Haven, see
// public/roadtrip/CREDITS.md), normalised to their own average so they only
// add texture and never change the landscape's palette:
// - growing ground: a scan of grass and leaf litter, at two scales and a
//   turn so it never visibly repeats, plus long soft patches at field scale
//   (from a blurred level of the same scan) and the wind's waves rolling over;
// - bare ground (sand, desert, fields, earth): a scan of soil and stones;
// - steep ground: a scan of layered cliff, projected from the side (triplanar)
//   so it isn't stretched, coloured per pixel by height: red sandstone strata
//   in the canyons and among the mesas, grey granite elsewhere, with lit
//   ledges and dark seams, so a mesa reads as a mesa.
// Their normal maps tip the lighting. The year tints whatever is green (fresh
// in spring, gold in autumn, dun in winter) and snow settles on the flatter
// ground. Under the water line the ground becomes the lake bed, seen through
// the water: light is absorbed along the path through it (red first), so
// shallows are clear and green, depths darken to blue-black; caustics dance on
// the shallow bed and lacy foam laps at the shore. The water sheet over it
// (water.ts) only adds the reflection.
import * as THREE from 'three';
import { floraU, WIND_GLSL } from './flora-mat';
import { WATER } from './route';

// ---- The scanned textures, packed for the shader --------------------------------

function blank(r: number, g: number, b: number, a: number): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

/**
 * - uGrassT: rgb the grass scan relative to its own average (x0.5), a the soil scan's lightness (x0.5)
 * - uNorT: rg the grass normal, ba the soil normal
 * - uRockT: r the cliff scan's lightness (x0.5), g its raw lightness, ba its normal
 * Until the scans load these are flat (no detail).
 */
export const groundTex = {
  uGrassT: { value: blank(128, 128, 128, 128) as THREE.Texture },
  uNorT: { value: blank(128, 128, 128, 128) as THREE.Texture },
  uRockT: { value: blank(128, 128, 128, 128) as THREE.Texture },
};

const TEX_DIR = `${import.meta.env.BASE_URL ?? '/'}roadtrip/tex/`;
const SIZE = 1024;

async function pixels(name: string): Promise<Uint8ClampedArray> {
  const img = new Image();
  img.src = TEX_DIR + name;
  await img.decode();
  const cv = document.createElement('canvas');
  cv.width = cv.height = SIZE;
  const ctx = cv.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, SIZE, SIZE);
  return ctx.getImageData(0, 0, SIZE, SIZE).data;
}

const LIN = new Float32Array(256).map((_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

function dataTex(data: Uint8Array): THREE.DataTexture {
  const t = new THREE.DataTexture(data, SIZE, SIZE);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Each channel relative to its own mean (so the scan adds texture, not colour), x0.5 into a byte. */
function ratios(src: Uint8ClampedArray, ch: number[], lumOnly: boolean): Float32Array[] {
  const n = SIZE * SIZE;
  const out = ch.map(() => new Float32Array(n));
  if (lumOnly) {
    const l = out[0];
    let m = 0;
    for (let i = 0; i < n; i++) {
      l[i] = LIN[src[i * 4]] * 0.3 + LIN[src[i * 4 + 1]] * 0.59 + LIN[src[i * 4 + 2]] * 0.11;
      m += l[i];
    }
    m /= n;
    for (let i = 0; i < n; i++) l[i] /= m;
    return out;
  }
  ch.forEach((c, k) => {
    let m = 0;
    for (let i = 0; i < n; i++) m += out[k][i] = LIN[src[i * 4 + c]];
    m /= n;
    for (let i = 0; i < n; i++) out[k][i] /= m;
  });
  return out;
}

const byte = (r: number) => Math.min(255, Math.round(r * 127.5));

async function loadGround(): Promise<void> {
  const [gD, gN, sD, sN, rD, rN] = await Promise.all(
    ['leafy_grass_diff_1k.jpg', 'leafy_grass_nor_gl_1k.jpg', 'forest_ground_04_diff_1k.jpg', 'forest_ground_04_nor_gl_1k.jpg', 'cliff_side_diff_1k.jpg', 'cliff_side_nor_gl_1k.jpg'].map(pixels),
  );
  const n = SIZE * SIZE;
  const [gr, gg, gb] = ratios(gD, [0, 1, 2], false);
  const [sl] = ratios(sD, [0], true);
  const [rl] = ratios(rD, [0], true);
  const A = new Uint8Array(n * 4);
  const B = new Uint8Array(n * 4);
  const C = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const j = i * 4;
    A[j] = byte(gr[i]);
    A[j + 1] = byte(gg[i]);
    A[j + 2] = byte(gb[i]);
    A[j + 3] = byte(sl[i]);
    B[j] = gN[j];
    B[j + 1] = gN[j + 1];
    B[j + 2] = sN[j];
    B[j + 3] = sN[j + 1];
    C[j] = byte(rl[i]);
    C[j + 1] = rD[j + 1];
    C[j + 2] = rN[j];
    C[j + 3] = rN[j + 1];
  }
  groundTex.uGrassT.value = dataTex(A);
  groundTex.uNorT.value = dataTex(B);
  groundTex.uRockT.value = dataTex(C);
}
if (typeof document !== 'undefined') loadGround().catch((e) => console.warn('ground textures not loaded', e));

// ---- Frame values ------------------------------------------------------------------

/** Frame values for the ground (set by scenery's update). The time and wind are the plants' own. */
export const groundU = {
  uTime: floraU.uTime,
  uWind: floraU.uWind,
  uWindDir: floraU.uWindDir,
  uWindPhase: floraU.uWindPhase,
  uSeason: { value: 1.3 },
  uSnow: { value: 0 },
  uWet: { value: 0 },
};

/** Periodic hash and value noise: periodic every 4096 m, so world coordinates never lose precision in them. */
export const NOISE_GLSL = /* glsl */ `
  float gh(vec2 p) { p = mod(p, 4096.0); p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
  float gn(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(gh(i), gh(i + vec2(1, 0)), f.x), mix(gh(i + vec2(0, 1)), gh(i + vec2(1, 1)), f.x), f.y);
  }`;

const W = WATER.toFixed(2);

const PARS = /* glsl */ `
  uniform sampler2D uGrassT, uNorT, uRockT;
  // Marks that run along a rock face, given hz (metres along the face): desert varnish streaks,
  // basalt's column joints, limestone's rain streaks, slate's dipping leaves. Each is drawn twice,
  // along x and along z, and the two blended like the triplanar texture.
  float rkVarnish(float hz, float y, float yy, float bi, float bf) {
    // (Streaks of every width, wandering a little as they run down, under some ledges and not others, fading out below.)
    float hw2 = hz + (gn(vec2(hz * 0.05, y * 0.04) + 13.0) - 0.5) * 6.0;
    float vs = gn(vec2(hw2 * 0.21, yy * 0.018)) * 0.55 + gn(vec2(hw2 * 0.9, yy * 0.05 + 3.0)) * 0.3 + gn(vec2(hw2 * 3.1, yy * 0.11)) * 0.15;
    return smoothstep(0.52, 0.8, vs) * smoothstep(0.25, 0.6, gn(vec2(hz * 0.03, bi * 1.7))) * (1.0 - smoothstep(0.0, 0.7, bf) * 0.6);
  }
  float rkJoint(float hz, float y) { return abs(fract(hz * 0.85 + gn(vec2(hz * 0.13, y * 0.04)) * 0.7) - 0.5) * 2.0; }
  float rkLime(float hz, float yy) { return smoothstep(0.5, 0.8, gn(vec2(hz * 0.6, yy * 0.05))); }
  float rkSlate(float hz, float yy) { return fract(yy / 0.4 + hz * 0.35); }
  // Sandstone strata, bottom to top, repeating (linear colour): reds, oranges, a pale cream band.
  vec3 strata(float i) {
    i = mod(i, 9.0);
    vec3 c;
    if (i < 1.0) c = vec3(0.40, 0.12, 0.05);
    else if (i < 2.0) c = vec3(0.47, 0.16, 0.065);
    else if (i < 3.0) c = vec3(0.52, 0.22, 0.10);
    else if (i < 4.0) c = vec3(0.36, 0.10, 0.045);
    else if (i < 5.0) c = vec3(0.44, 0.15, 0.06);
    else if (i < 6.0) c = vec3(0.58, 0.34, 0.18);
    else if (i < 7.0) c = vec3(0.42, 0.13, 0.055);
    else if (i < 8.0) c = vec3(0.49, 0.19, 0.08);
    else c = vec3(0.38, 0.11, 0.05);
    // Close in tone: sandstone layers differ subtly; the rock's own texture carries the rest.
    return mix(vec3(0.44, 0.15, 0.065), c, 0.55);
  }
  // Lacy foam: coverage eating into a few octaves of cells, so its edge is lace, not a blob.
  float foamLace(vec2 p, float amt) {
    float c = gn(p * 1.7) * 0.5 + gn(p * 4.1 + 3.0) * 0.3 + gn(p * 9.3 + 7.0) * 0.2;
    return smoothstep(0.0, 0.25, amt * 1.15 - (1.0 - c));
  }`;

const FRAG = /* glsl */ `
{
  float dd = length(vViewPosition);
  vec2 p = mod(vWorld.xz, 4096.0);
  // How much fine detail this pixel can carry before it would shimmer.
  vec2 fw = fwidth(vWorld.xz);
  float px = max(fw.x, fw.y);
  float fine = 1.0 - smoothstep(0.06, 0.22, px);
  float mid = 1.0 - smoothstep(0.4, 1.6, px);
  vec3 col = diffuseColor.rgb;
  float lum = dot(col, vec3(0.3, 0.59, 0.11));
  vec3 nG = normalize(vWN);
  // Greenness: how much of this ground is growing (sand, rock and earth aren't).
  // (Colours here are linear: a mid green is about 0.1.)
  float green = clamp((col.g - max(col.r * 0.88, col.b * 1.05)) * 16.0 + 0.35, 0.0, 1.0) * smoothstep(0.008, 0.04, lum);

  // ---- Photographed detail: grass on growing ground, soil on bare ground ----
  // Two scales of the scan, the second turned, crossfading with distance so no tile repeats.
  mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
  vec2 uA = p / 2.4;
  vec2 uB = rot * p / 9.7 + 0.37;
  float farK = smoothstep(10.0, 70.0, dd);
  vec4 tA = texture2D(uGrassT, uA) * 2.0;
  vec4 tB = texture2D(uGrassT, uB) * 2.0;
  vec4 tg = mix(tA, tB, 0.3 + farK * 0.5);
  // Field-scale patches: a blurred level of the same scan, metres across.
  float macro = dot(textureLod(uGrassT, rot * rot * p / 60.0 + 0.11, 6.0).rgb, vec3(0.33)) * 2.0;
  float macro2 = dot(textureLod(uGrassT, p / 260.0 + 0.6, 6.5).rgb, vec3(0.33)) * 2.0;
  vec3 detail = mix(vec3(tg.a), tg.rgb, green);
  // Hold the grass scan's hue shifts to a whisper on dry fields (crops, straw), fuller on lawns and meadows.
  detail = mix(vec3(dot(detail, vec3(0.33))), detail, 0.55 + green * 0.35);
  detail = 1.0 + (detail - 1.0) * (1.0 + green * 0.3);
  col *= mix(vec3(1.0), detail, 0.85 * (0.35 + 0.65 * mid));
  col *= 1.0 + ((macro - 1.0) * 0.9 + (macro2 - 1.0) * 1.1) * (0.6 + 0.4 * green);
  // Clumps in growing ground: darker hollows and lighter tops a metre or two across, so a meadow
  // in the middle distance reads as grass, not a green sheet.
  float clumps = gn(rot * p * 0.38 + 5.0) * 0.55 + gn(p * 1.15 + 9.0) * 0.3 + gn(p * 3.1) * 0.15 * mid;
  col *= mix(1.0, mix(0.66, 1.16, smoothstep(0.2, 0.8, clumps)), green * (1.0 - smoothstep(250.0, 700.0, dd)));
  // Normals from the scans, fading out as the pixel grows.
  vec4 nA = texture2D(uNorT, uA) * 2.0 - 1.0;
  vec4 nB = texture2D(uNorT, uB) * 2.0 - 1.0;
  vec4 nT = mix(nA, nB, 0.3 + farK * 0.5);
  vec2 nxy = mix(nT.zw, nT.xy, green) * (0.25 + 0.75 * fine) * mid;
  gNP += vec3(nxy.x, 0.0, -nxy.y) * 0.9;

  // Bare dry ground a shade less saturated (sun-bleached), so red earth isn't paint.
  col = mix(vec3(dot(col, vec3(0.3, 0.59, 0.11))), col, mix(0.82, 1.0, green));
  // Long warm bands across the fields (the light lying on them), and patches leaning yellow-green or blue-green.
  float band = gn(p * vec2(0.03, 0.011) + 11.0);
  col = mix(col, col * vec3(1.15, 1.07, 0.84), smoothstep(0.55, 0.75, band) * 0.45);
  float hue = gn(p * 0.02 + 40.0);
  col *= mix(vec3(1.0), mix(vec3(0.93, 1.02, 1.04), vec3(1.07, 1.03, 0.88), hue), green);
  // Far growing ground reads as dense cover: a touch darker and deeper (the shade inside the grass).
  col = mix(col, col * vec3(0.8, 0.88, 0.8), green * smoothstep(60.0, 400.0, dd) * 0.55);

  // ---- The year ----
  float s = mod(uSeason, 4.0);
  float wSpring = max(0.0, 1.0 - min(abs(s - 0.0), abs(s - 4.0)));
  float wSummer = max(0.0, 1.0 - abs(s - 1.0));
  float wAutumn = max(0.0, 1.0 - abs(s - 2.0));
  float wWinter = max(0.0, 1.0 - abs(s - 3.0));
  vec3 tint = wSpring * vec3(0.9, 1.1, 0.8) + wSummer * vec3(1.0) + wAutumn * vec3(1.32, 1.0, 0.55) + wWinter * vec3(1.0, 0.94, 0.8);
  vec3 seasoned = col * tint;
  // Winter grass is dun and pale.
  seasoned = mix(seasoned, vec3(dot(seasoned, vec3(0.33))) * vec3(1.1, 1.0, 0.82), wWinter * 0.5 + wAutumn * 0.2);
  col = mix(col, seasoned, green);

  // ---- Wind waves: gusts bend the grass, showing its paler side ----
  float gust = windWave(vWorld.xz) * green * (1.0 - smoothstep(300.0, 900.0, dd));
  col *= 1.0 + gust * 0.14;

  // ---- Steep ground: rock, projected from the side, coloured by height ----
  // Judged on the triangle's own face (not the normal smoothed across it): smoothed normals smear a
  // ledge's flat top down the wall below in pale wedges ("drips") and saw-teeth.
  vec3 nF = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  nF *= sign(nF.y + 1e-4);
  float slopeY = mix(nF.y, nG.y, smoothstep(150.0, 900.0, dd));
  // Red rock shows on gentler slopes; elsewhere grass and scrub hold on until the ground is really steep.
  float redK = clamp(vRed, 0.0, 1.0);
  float rockK = max(smoothstep(mix(0.74, 0.86, redK), mix(0.5, 0.62, redK), slopeY), clamp(vRock, 0.0, 1.0) * 0.9);
  if (rockK > 0.01) {
    vec3 wt = pow(abs(nG), vec3(4.0));
    wt /= wt.x + wt.y + wt.z;
    float y = vWorld.y;
    // The country's rock (rocks.ts, land.ts aGeo): basalt, limestone, slate, and 1 - sandstone; granite the rest.
    vec4 geo = clamp(vec4(vGeo.xyz, 1.0 - vGeo.w), 0.0, 1.0);
    float sandK = max(redK, geo.w);
    float granK = max(0.0, 1.0 - geo.x - geo.y - geo.z - geo.w);
    // Bedded rock (sandstone, limestone, slate) keeps the scan's layers level; granite and basalt turn them upright (joints, not strata).
    bool lay = sandK + geo.y + geo.z > 0.5;
    vec2 ux = (lay ? vec2(vWorld.z, y) : vec2(y, vWorld.z)) / 7.0, uz = (lay ? vec2(vWorld.x, y) : vec2(y, vWorld.x)) / 7.0, uy = p / 7.0;
    vec4 rx = texture2D(uRockT, ux), rz = texture2D(uRockT, uz), ry = texture2D(uRockT, uy);
    vec4 r = rx * wt.x + rz * wt.z + ry * wt.y;
    // Coarser scale for far faces (a mesa a mile off still shows its ledges).
    vec4 rf = texture2D(uRockT, ux * (7.0 / 31.0)) * wt.x + texture2D(uRockT, uz * (7.0 / 31.0)) * wt.z + texture2D(uRockT, p / 31.0) * wt.y;
    float rl = mix(r.r, rf.r, smoothstep(40.0, 250.0, dd)) * 2.0;
    rl = 1.0 + (rl - 1.0) * 1.35;
    // Strata: bands by height (wavering a little), softened where a band would be under a pixel.
    float fy = fwidth(y);
    float yy = y + (gn(p * 0.012 + 71.0) - 0.5) * 7.0 + (gn(p * 0.06) - 0.5) * 1.2;
    // (Beds of uneven thickness: the height warped, still rising everywhere.)
    float yb5 = (yy + 1.2 * sin(yy * 0.31) + 0.5 * sin(yy * 0.77 + 1.3)) / 5.5;
    float bi = floor(yb5);
    float bf = fract(yb5);
    vec3 sa = strata(bi), sb = strata(bi + 1.0);
    vec3 red = mix(sa, sb, smoothstep(0.78, 1.0, bf));
    red = mix(red, vec3(0.44, 0.15, 0.065), smoothstep(1.5, 5.0, fy));
    // Desert varnish: dark streaks running down the face from the ledges.
    // (Along the face: drawn along x and along z and blended like the texture, never taken from the
    // normal's direction, whose sign flips from one facet of a wall to the next and cut the streaks into stripes.)
    float wz = wt.z / max(wt.x + wt.z, 1e-3);
    float varnish = mix(rkVarnish(vWorld.z, y, yy, bi, bf), rkVarnish(vWorld.x, y, yy, bi, bf), wz);
    red *= 1.0 - varnish * 0.45;
    // Ledges: a lit lip at the top of each band, a dark seam under it.
    float ledge = smoothstep(0.88, 0.97, bf) - (1.0 - smoothstep(0.0, 0.1, bf)) * 0.35;
    ledge *= 1.0 - smoothstep(1.0, 4.0, fy);
    vec3 granite = mix(vec3(0.25, 0.24, 0.23), vec3(0.14, 0.135, 0.13), gn(p * 0.05 + 70.0) * 0.7);
    // Basalt: near black, split into tall columns (dark joints every metre or so along the face).
    float jk = mix(smoothstep(0.78, 0.95, rkJoint(vWorld.z, y)), smoothstep(0.78, 0.95, rkJoint(vWorld.x, y)), wz);
    vec3 basaltC = vec3(0.05, 0.05, 0.055) * mix(0.8, 1.25, gn(p * 0.07 + 5.0)) * (1.0 - jk * 0.55 * (1.0 - smoothstep(1.0, 3.0, fy)));
    // Limestone: pale, in beds a metre or so thick with a dark parting between, rain-streaked grey.
    float lb = fract(yy / 1.35);
    vec3 limeC = mix(vec3(0.46, 0.43, 0.36), vec3(0.3, 0.29, 0.26), gn(p * 0.05 + 30.0) * 0.6);
    limeC *= 1.0 - smoothstep(0.88, 0.98, lb) * 0.35 * (1.0 - smoothstep(0.6, 2.0, fy));
    limeC *= 1.0 - mix(rkLime(vWorld.z, yy), rkLime(vWorld.x, yy), wz) * 0.3;
    // Slate: blue-grey, in thin dipping leaves.
    float slk = mix(smoothstep(0.75, 0.95, rkSlate(vWorld.z, yy)), smoothstep(0.75, 0.95, rkSlate(vWorld.x, yy)), wz);
    vec3 slateC = vec3(0.075, 0.085, 0.1) * mix(0.85, 1.2, gn(p * 0.09 + 12.0)) * (1.0 - slk * 0.3 * (1.0 - smoothstep(0.2, 0.6, fy)));
    vec3 country = (granite * granK + basaltC * geo.x + limeC * geo.y + slateC * geo.z) / max(0.001, granK + geo.x + geo.y + geo.z);
    vec3 rockC = mix(country, red, clamp(sandK, 0.0, 1.0));
    // (Ledges are sandstone's; the others get only their own texture, softer.)
    rockC *= max(mix(1.0 + (rl - 1.0) * 0.7, rl, sandK), 0.15) * (1.0 + ledge * 0.25 * sandK);
    col = mix(col, rockC, rockK * 0.95);
    // The rock's own relief in the light.
    vec4 nb = (rx * wt.x + rz * wt.z + ry * wt.y) * 2.0 - 1.0;
    gNP += (vec3(0.0, nb.w, nb.z) * wt.x + vec3(nb.z, nb.w, 0.0) * wt.z + vec3(nb.z, 0.0, nb.w) * wt.y) * rockK * 0.8 * mid;
  }

  // Wet ground is darker and richer.
  col *= 1.0 - uWet * 0.22;

  // ---- Snow on the flatter ground, patchy while thin ----
  float flatG = smoothstep(0.3, 0.62, nG.y);
  // (Smooth, not a hash per cell: a cell hash cut the drift edges into little squares.)
  float blade = gn(rot * p * 6.5 + 11.0) * 0.6 + gn(p * vec2(13.0, 11.0) + 5.0) * 0.4;
  float clump = gn(p * 0.55 + 3.0);
  // Drifts in soft, rounded patches (two rotated layers, so no grid shows), grass poking through.
  vec2 pr = rot * p;
  float patchG = gn(pr * 0.21 + 7.0) * 0.45 + gn(p * vec2(0.37, 0.53) + 3.0) * 0.25 + gn(pr * 1.9) * 0.18 + blade * 0.12 * fine;
  float snow = flatG * smoothstep(patchG - 0.04, patchG + 0.04, uSnow * 1.2 - 0.05) * step(${W} + 0.05, vWorld.y);
  vec3 snowCol = vec3(0.93, 0.94, 0.97) * (0.93 + (clump - 0.5) * 0.1 * mid) * (0.94 + tA.a * 0.06);
  col = mix(col, snowCol, snow);

  // ---- Shore and lake bed ----
  float depth = ${W} - vWorld.y;
  float lap = sin(uTime * 1.1 + gn(p * 0.2) * 8.0) * 0.07;
  if (depth > -0.6) {
    // Wet sand darkens just above the water line.
    col *= 1.0 - smoothstep(-0.6, -0.05, depth) * 0.35;
    if (depth > 0.0) {
      // Caustics: bright shifting lines of sunlight on the shallow bed (added as light, before the water takes it).
      float c1 = gn(p * 1.3 + vec2(uTime * 0.21, uTime * 0.13));
      float c2 = gn(p * 1.7 - vec2(uTime * 0.17, -uTime * 0.11) + 5.0);
      float ca = pow(1.0 - abs(c1 - c2) * 2.0, 9.0);
      col += vec3(0.3, 0.33, 0.28) * ca * (1.0 - smoothstep(0.2, 2.5, depth)) * mid;
      // Weed and algae tint the bed below the line.
      col *= vec3(0.82, 0.92, 0.8);
      // The light came down through the water, and our view goes back up through it:
      // absorbed along the path (red first), scattered back as the water's own colour.
      vec3 Vw = normalize(transpose(mat3(viewMatrix)) * vViewPosition);
      vec3 ab = vec3(0.5, 0.13, 0.11);
      col *= exp(-ab * depth * 1.2);
      float path = depth / max(Vw.y, 0.12);
      vec3 Tr = exp(-ab * path);
      vec3 body = vec3(0.006, 0.03, 0.036);
      col = col * Tr + body * (1.0 - Tr);
    }
    // Lacy foam lapping at the edge.
    float edgeD = abs(depth + lap);
    float amt = 1.0 - smoothstep(0.0, 0.16, edgeD);
    float foam = foamLace(p * 2.2 + uTime * vec2(0.13, 0.07), amt) * mid;
    col = mix(col, vec3(0.82, 0.86, 0.86), foam * 0.8);
  }
  diffuseColor.rgb = col;
}`;

export /**
 * The ground's look: photographed texture fixed in the world, rock on the steep
 * faces, the lake bed under the water line.
 */
function paintedGround(m: THREE.MeshLambertMaterial): THREE.MeshLambertMaterial {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, groundU, groundTex);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aRed;\nattribute float aRock;\nattribute vec4 aGeo;\nvarying vec3 vWorld;\nvarying vec3 vWN;\nvarying float vRed;\nvarying float vRock;\nvarying vec4 vGeo;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = position;\nvWN = normal;\nvRed = aRed;\nvRock = aRock;\nvGeo = aGeo;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWorld;
        varying vec3 vWN;
        varying float vRed;
        varying float vRock;
        varying vec4 vGeo;
        uniform float uTime, uWind, uSeason, uSnow, uWet, uWindPhase;
        uniform vec2 uWindDir;
        ${NOISE_GLSL}
        ${WIND_GLSL}
        ${PARS}`,
      )
      .replace('#include <color_fragment>', `vec3 gNP = vec3(0.0);\n#include <color_fragment>\n${FRAG}`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + mat3(viewMatrix) * gNP);');
  };
  m.customProgramCacheKey = () => 'painted-ground-2-' + (m.polygonOffset ? 'far' : 'near');
  return m;
}
