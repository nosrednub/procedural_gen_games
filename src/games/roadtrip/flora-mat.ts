// Materials for the painted plants: camera-facing billboards for trees and bushes,
// crossed cards for grass tufts and flowers. Both pick the season's row of their
// atlas in the shader (a per-plant offset, so trees turn one by one, through a
// dither so a change spreads leaf by leaf), whiten upward-facing pixels with
// snow, and sway with the wind waves that roll across the fields.
import * as THREE from 'three';

/** Shared by every plant (set each frame by scenery's update). */
export const floraU = {
  uTime: { value: 0 },
  /** 0..4 the year: 0 spring, 1 summer, 2 autumn, 3 winter. */
  uSeason: { value: 1.3 },
  uSnow: { value: 0 },
  /** The terrain's snow line (metres; land.ts sets it): plants above it are snowy too. */
  uSnowLine: { value: 700 },
  /** 0..1 wind strength, and its direction across the world (x, z). */
  uWind: { value: 0.3 },
  uWindDir: { value: new THREE.Vector2(0.8, 0.6) },
  /** How far the gusts have rolled (accumulated on the CPU, so a change in wind never jumps them). */
  uWindPhase: { value: 0 },
  /** Light on billboards (they have no normals): the sky's fill plus the sun. */
  uLight: { value: new THREE.Color(1, 1, 1) },
  /** 1 when the sun is to the right in view: sprites (painted lit from the left) flip. */
  uFlip: { value: 0 },
  /** Wrapped world offset of the scene origin (the car), for world-fixed patterns. */
  uOrigin: { value: new THREE.Vector2() },
  /** The sun's direction in view space and its colour (intensity included), for light through leaves. */
  uSunV: { value: new THREE.Vector3(0, 1, 0) },
  uSunC: { value: new THREE.Color(1, 1, 1) },
  /** How far along the road the car is (m): what the near trees' hand-overs are measured from (HANDOVER_GLSL). */
  uCarS: { value: 0 },
  /** A tree beside the road turns 3D when the car is uLodNear metres of road from it, a card before (a dithered band uLodBand long). */
  uLodNear: { value: 110 },
  uLodBand: { value: 14 },
  /** Is the world drawn antialiased (main.ts applies the picture's rung)? Cards' soft edges need it. */
  uMsaa: { value: 1 },
  /** Shrubs, hedges and boulders hand over nearer; and each plant's own hand-over is jittered by up to ±uLodJit/2, so they don't all change at once. */
  uLodShrub: { value: 62 },
  uLodJit: { value: 30 },
  /** Trees nearer than this along the road have their full detail (shrubs at 0.6 of it), the far version before. */
  uLodHi: { value: 58 },
  /**
   * Where the near tiles' plants give way to the far tiles' (metres from the camera): the near
   * tiles plant everything round the road but only reach a few hundred metres, so the far tiles
   * plant the roadside too, and the two dissolve into each other over uRingBand before uRing.
   */
  uRing: { value: 318 },
  uRingBand: { value: 36 },
  /** Far trees dissolve away before the far tiles end (so the horizon never pops). */
  uFarEnd: { value: 3150 },
  /** The weathering of the rocks where the car is (rocks.ts climateOf): moss, lichen, desert varnish. */
  uRockMoss: { value: 0.2 },
  uRockLichen: { value: 0.3 },
  uRockVarnish: { value: 0 },
};

/** Whatever their road says, plants this near the eye (m) are 3D, and in full detail (a road doubling back on itself). */
export const NEAR_3D = 45;
export const NEAR_HI = 28;
/**
 * Where a plant hands over from its card to its 3D self, and that from the far version to the near one.
 *
 * Measured along the road, not from the eye: by the eye, a tree standing as far out as the hand-over
 * itself would change just as it came abeam, in the middle of the window. By the road every tree changes
 * once, well ahead, at the picture's left, while it is small. `lane` (scenery.ts, by how far out from the
 * road it stands): 0 always a card, 1 the far 3D version, 2 the near one too.
 *
 * The same numbers are worked out in tree-pool.ts (which plants to draw at all). Needs uLodNear,
 * uLodShrub, uLodJit, uLodHi, uCarS. rnd: the plant's random number; kind 1 tree, 2 shrub; dEye its
 * distance from the eye.
 */
export const HANDOVER_GLSL = /* glsl */ `
  float handAt(float rnd, float kind) {
    float sh = step(1.5, kind);
    return mix(uLodNear, uLodShrub, sh) + (rnd - 0.5) * uLodJit * mix(1.0, 0.5, sh);
  }
  float handGap(float s, float lane, float kind, float dEye) {
    float full = mix(uLodNear, uLodShrub, step(1.5, kind));
    return min(lane > 0.5 ? abs(s - uCarS) : 1e6, dEye * full / ${NEAR_3D.toFixed(1)});
  }
  float hiAt(float rnd, float kind) {
    return (uLodHi + (rnd - 0.5) * 10.0) * mix(1.0, 0.6, step(1.5, kind));
  }
  float hiGap(float s, float lane, float dEye) {
    return min(lane > 1.5 ? abs(s - uCarS) : 1e6, dEye * uLodHi / ${NEAR_HI.toFixed(1)});
  }`;
/** How long the change from the far 3D version to the near one takes (m of road). */
export const HI_BAND = 10;

/**
 * Alpha-tested textures thin out in their small mipmaps (coverage averages away), so
 * distant leaves sparkle and trunks go see-through. Scale alpha up with the mip level
 * (Golus) to keep the coverage. `size` is the texture's size in texels.
 */
export const MIPALPHA_GLSL = /* glsl */ `
  float mipAlpha(float a, vec2 uv, vec2 size) {
    vec2 dx = dFdx(uv * size), dy = dFdy(uv * size);
    float lod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
    return a * (1.0 + lod * 0.28);
  }`;

/** A stable screen-space dither 0..1 (interleaved gradient noise), for dissolving one level of detail into another. */
export const DITHER_GLSL = /* glsl */ `
  float lodDither() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); }`;

/**
 * The wind waves: bright bands rolling across the fields as gusts bend the grass.
 * `p` is world xz. Returns 0..~1.3.
 */
export const WIND_GLSL = /* glsl */ `
  float windWave(vec2 p) {
    vec2 d = uWindDir;
    float along = dot(p, d);
    float across = dot(p, vec2(-d.y, d.x));
    float ph = along * 0.055 - uWindPhase + sin(across * 0.011 + along * 0.003) * 2.6 + sin(across * 0.037) * 0.8;
    float w = smoothstep(0.25, 1.0, sin(ph)) * (0.65 + 0.35 * sin(across * 0.021 + uTime * 0.2));
    return w * (0.25 + uWind);
  }`;

/** The terrain's ragged snow line at a plant's base (the same line as the ground's, land.ts): 0 below, 1 above. */
const ALT_GLSL = /* glsl */ `
  float alH(vec2 p) { p = mod(p, 4096.0); p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
  float alN(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(alH(i), alH(i + vec2(1, 0)), f.x), mix(alH(i + vec2(0, 1)), alH(i + vec2(1, 1)), f.x), f.y);
  }
  float aboveSnowLine(vec3 base) {
    vec2 tp = mod(base.xz, 4096.0);
    float line = uSnowLine + (alN(tp * 0.004) - 0.5) * 140.0 + (alN(tp * 0.03) - 0.5) * 40.0;
    return smoothstep(line - 20.0, line + 60.0, base.y);
  }`;

/** Season rows a and b and the blend between them, offset per instance (r 0..1). */
const SEASON_GLSL = /* glsl */ `
  vec3 seasonRows(float r) {
    float s = mod(uSeason + (r - 0.5) * 0.3, 4.0);
    float a = floor(s);
    float f = smoothstep(0.15, 0.85, fract(s));
    return vec3(a, mod(a + 1.0, 4.0), f);
  }`;

const HASH_GLSL = /* glsl */ `
  float fh(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }`;

/** Snow on a pixel whose alpha marks it as facing up (alpha below 0.9 but kept). */
const SNOW_GLSL = /* glsl */ `
  vec4 withSnow(vec4 c, float amount, float rnd) {
    float up = step(c.a, 0.9) * step(0.5, c.a);
    float lum = dot(c.rgb, vec3(0.3, 0.55, 0.15));
    vec3 snow = vec3(0.93, 0.94, 0.97) * (0.74 + lum * 0.7);
    float k = up * smoothstep(rnd * 0.5, rnd * 0.5 + 0.35, amount);
    c.rgb = mix(c.rgb, snow, k);
    // Thin snow still dusts the rest a little paler.
    c.rgb = mix(c.rgb, vec3(lum) * vec3(0.95, 0.98, 1.05) + 0.08, amount * 0.25);
    c.a = step(0.5, c.a);
    return c;
  }`;

/**
 * Billboards that face the camera with an atlas cell per instance (aCell: column
 * + band * cols), the season row picked in the shader. `rows` is rows per band
 * (4 seasons). From CARD0 on, aCell is a picture of the plant's own 3D model (`cards`: tree-cards.ts).
 * Instances: aCell, aRnd (0..1), aLod (1: a tree, 2: a shrub, that hands over to its 3D self
 * near the car (HANDOVER_GLSL); 0: always a billboard; plus 4 for a near tile's plant, shown inside
 * uRing, or 8 for a far tile's copy of it, shown beyond), and aHand: x its place along the road (m),
 * y its lane (HANDOVER_GLSL), z how far below the true ground it stands (a far tile's land is sunk by
 * the road: it comes up as the near tile takes over), w when it was planted (s: it fades in from then).
 *
 * Lit like a volume, not a sprite: every pixel carries the normal and occlusion
 * it was painted with (`nrm`), so the crown is lit by the scene's sun and sky
 * (Lambert), darker inside, glowing at its fringe when the sun is behind it.
 */
export function floraMaterial(map: THREE.Texture, nrm: THREE.Texture, cols: number, bands: number, cellPx: number, cards: { colour: THREE.Texture; facing: THREE.Texture; cols: number; rows: number; first: number; px: number }): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide, alphaToCoverage: true });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, floraU);
    sh.uniforms.uCols = { value: cols };
    sh.uniforms.uRows = { value: bands * 4 };
    sh.uniforms.uNrm = { value: nrm };
    sh.uniforms.uCardC = { value: cards.colour };
    sh.uniforms.uCardN = { value: cards.facing };
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aCell;
        attribute float aRnd;
        attribute float aLod;
        attribute vec4 aHand;
        uniform float uCols, uRows, uTime, uSeason, uWind, uFlip, uWindPhase, uSnowLine, uLodNear, uLodBand, uLodShrub, uLodJit, uLodHi, uCarS, uRing, uRingBand, uFarEnd;
        uniform vec2 uWindDir;
        varying vec2 vUvA, vUvB;
        // The card's own right and up in view space (a picture of a model turns to face the eye), and the
        // corner of its picture in the texture (x below 0: a painted cell).
        varying vec3 vRight, vUp;
        varying vec2 vCell;
        varying float vF, vRnd, vAlt, vShow, vHide;
        ${HANDOVER_GLSL}
        ${ALT_GLSL}
        ${SEASON_GLSL}
        ${WIND_GLSL}`,
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        {
          vec3 sr = seasonRows(aRnd);
          float col = mod(aCell, uCols);
          float band = floor(aCell / uCols);
          float ux = uFlip > 0.5 ? 1.0 - uv.x : uv.x;
          vUvA = vec2((col + ux) / uCols, 1.0 - (band * 4.0 + sr.x + 1.0 - uv.y) / uRows);
          vUvB = vec2((col + ux) / uCols, 1.0 - (band * 4.0 + sr.y + 1.0 - uv.y) / uRows);
          vF = sr.z;
          vRnd = aRnd;
          // Above the snow line the plant is snowy too, whatever the season's cover.
          vAlt = aboveSnowLine(instanceMatrix[3].xyz);
          float ci = aCell - ${cards.first.toFixed(1)};
          vCell = ci < -0.5 ? vec2(-1.0) : vec2(mod(ci + 0.5, ${cards.cols.toFixed(1)}) - 0.5, floor((ci + 0.5) / ${cards.cols.toFixed(1)}));
          if (ci > -0.5) vUvA = vUvB = uv;
        }`,
      )
      .replace(
        '#include <project_vertex>',
        `vec4 wc = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec4 mvPosition = modelViewMatrix * wc;
        vec2 scl = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
        // The crown sways, more in the gusts; the base stays put.
        float gust = windWave(wc.xz);
        float sway = (sin(uTime * 1.3 + aRnd * 6.28 + wc.x * 0.05) * 0.5 + gust * 0.8) * (0.15 + uWind) * 0.035;
        vec2 q = position.xy;
        q.x += sway * q.y * q.y;
        // Drawn where the screen dither falls in [vHide, vShow): near trees are 3D, so the billboard
        // fades in only beyond uLodNear; near tiles' plants give way to the far tiles' at uRing
        // (the same dither, so exactly one of the two shows); far trees fade out before the far tiles end.
        // (Measured from the true ground for both copies: from the far one's sunk foot, on a canyon's wall, there
        // would be some metres of road with neither.)
        vUp = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
        float dCam = length(mvPosition.xyz + vUp * aHand.z);
        float ring = floor(aLod / 4.0 + 0.01);
        float kind = aLod - ring * 4.0;
        float ho = handAt(aRnd, kind);
        float rf = smoothstep(uRing - uRingBand, uRing, dCam);
        vShow = (kind > 0.5 ? smoothstep(ho, ho + uLodBand, handGap(aHand.x, aHand.y, kind, dCam)) : 1.0) * (ring > 1.5 ? rf : 1.0) * (1.0 - smoothstep(uFarEnd - 450.0, uFarEnd, dCam));
        // (Woods on land built late, on a slow device, come in softly.)
        vShow *= smoothstep(0.0, 3.0, uTime - aHand.w);
        vHide = ring > 0.5 && ring < 1.5 ? rf : 0.0;
        // Far woods: crowns swell with distance so they overlap into one canopy instead of dots.
        scl *= 1.0 + smoothstep(350.0, 2200.0, dCam) * 0.7;
        scl *= step(vHide + 0.001, vShow);
        // A far copy by the road comes up to the true ground over the last stretch before its near self takes over.
        mvPosition.xyz += vUp * aHand.z * (1.0 - smoothstep(uRing, uRing + 160.0, dCam));
        if (vCell.x < -0.5) {
          vRight = vec3(1.0, 0.0, 0.0);
          mvPosition.xy += q * scl;
        } else {
          // Standing upright and square to the eye, swaying exactly as the model does (tree-mat.ts).
          vRight = normalize(cross(mvPosition.xyz, vUp));
          float hn = position.y;
          float tall = scl.y;
          float sw = (sin(uTime * 1.1 + aRnd * 6.28) * 0.5 + sin(uTime * 2.3 + aRnd * 17.0) * 0.2 + gust * 0.9) * (0.15 + uWind);
          vec3 lean = (viewMatrix * vec4(uWindDir.x, 0.0, uWindDir.y, 0.0)).xyz * sw * hn * hn * tall * 0.022;
          mvPosition.xyz += vRight * position.x * scl.x + vUp * position.y * scl.y + lean;
        }
        gl_Position = projectionMatrix * mvPosition;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uSnow, uRows, uCols, uMsaa;
        uniform sampler2D uNrm, uCardC, uCardN;
        uniform vec3 uSunV, uSunC;
        varying vec2 vUvA, vUvB;
        varying vec3 vRight, vUp;
        varying vec2 vCell;
        varying float vF, vRnd, vAlt, vShow, vHide;
        ${HASH_GLSL}
        ${SNOW_GLSL}
        ${DITHER_GLSL}
        ${MIPALPHA_GLSL}`,
      )
      .replace(
        '#include <map_fragment>',
        `if (vShow < 0.999 || vHide > 0.001) { float dd = lodDither(); if (dd >= vShow || dd < vHide) discard; }
        vec3 fN = vec3(0.0, 0.0, 1.0);
        float fAO = 1.0;
        float fTr = 1.0;
        bool card = vCell.x > -0.5;
        float leafy = 0.0;
        // The picture's true coverage, and how much to use it (near; far woods close up into canopy).
        float airy = 0.0;
        float airyK = 0.0;
        if (card) {
          // A picture of the 3D model: its colour and facing as the model has them (stored times coverage).
          vec2 cs = vec2(${cards.cols.toFixed(1)}, ${cards.rows.toFixed(1)});
          vec2 gx = dFdx(vUvA) / cs, gy = dFdy(vUvA) / cs;
          vec2 tsz = cs * ${cards.px.toFixed(1)};
          float lod = max(0.0, 0.5 * log2(max(dot(gx * tsz, gx * tsz), dot(gy * tsz, gy * tsz))));
          float far = smoothstep(1.8, 4.2, lod);
          // (Kept off its neighbours' pictures in the small mipmaps.)
          vec2 edge = vec2(min(0.4, 0.5 * exp2(lod) / ${cards.px.toFixed(1)}));
          vec2 uvC = (floor(vCell + 0.5) + clamp(vUvA, edge, 1.0 - edge)) / cs;
          vec4 c = textureGrad(uCardC, uvC, gx, gy);
          vec4 n = textureGrad(uCardN, uvC, gx, gy);
          float inv = 1.0 / max(c.a, 0.004);
          vec3 col = c.rgb * inv;
          col *= col;
          vec3 nn = n.xyz * inv * 2.0 - 1.0;
          float code = n.a * inv;
          leafy = smoothstep(0.2, 0.35, code);
          fAO = mix(1.0, clamp((code - 0.4) / 0.6, 0.0, 1.0), leafy);
          fTr = leafy;
          float sn = max(uSnow, vAlt) * mix(smoothstep(0.25, 0.7, nn.y) * 0.9, smoothstep(0.1, 0.6, nn.y) * 0.85, leafy);
          col = mix(col, vec3(0.9, 0.92, 0.96) * mix(1.0, 0.94, leafy), sn);
          // Far off it settles into the slope as the painted plants do (below).
          float dl = dot(col, vec3(0.3, 0.55, 0.15));
          col = mix(col, vec3(dl) * vec3(0.92, 0.95, 0.9), far * 0.2) * (1.0 - far * 0.12);
          fAO = mix(fAO, 0.7, far * 0.8 * leafy);
          fN = normalize(vRight * nn.x + vUp * nn.y + cross(vRight, vUp) * nn.z + 1e-5);
          fN = normalize(mix(fN, vec3(0.0, 0.35, 0.94), far * 0.75));
          diffuseColor = vec4(col, clamp(c.a * (1.0 + lod * mix(0.28, 0.6, far)), 0.0, 1.0));
          airy = c.a;
          airyK = 1.0 - smoothstep(1.4, 2.6, lod);
        } else {
          // How small the tree is on screen (its mip level): far away it should read as soft canopy,
          // not leaf-level detail, so detail, dithers and lighting texture all fade out with it.
          vec2 gx = dFdx(vUvA), gy = dFdy(vUvA);
          vec2 tsz = vec2(textureSize(map, 0));
          float lod = max(0.0, 0.5 * log2(max(dot(gx * tsz, gx * tsz), dot(gy * tsz, gy * tsz))));
          float far = smoothstep(1.5, 4.0, lod);
          // Which season's pixel: a stable dither per texel near (the change spreads leaf by leaf), per tree far.
          vec2 tex = floor(vUvA * vec2(uCols, uRows) * ${cellPx.toFixed(1)});
          bool useB = far > 0.5 ? vRnd * 0.83 + 0.1 < vF : fh(tex + vRnd * 91.0) < vF;
          vec2 uvS = useB ? vUvB : vUvA;
          // Mip level from the continuous uv (the season dither jumps whole rows between pixels).
          vec4 c = textureGrad(map, uvS, gx, gy);
          // Colour from a blurrier mip when far: the crown's average, not single bright and dark leaves.
          c.rgb = mix(c.rgb, textureGrad(map, uvS, gx * 3.0, gy * 3.0).rgb, far);
          // Keep (and, far, swell) the crown's coverage in small mips, so distant woods close up into canopy.
          float cov = c.a * (1.0 + lod * mix(0.28, 0.55, far));
          bool snowy = c.a > 0.5 && c.a < 0.9;
          vec4 nm = textureGrad(uNrm, uvS, gx, gy);
          // Light passes through leaves (alpha 1), not bark or rock (alpha ~0.7).
          fTr = smoothstep(0.76, 0.96, nm.a);
          vec2 nxy = nm.rg * 2.0 - 1.0;
          fN = normalize(vec3(nxy, sqrt(max(0.05, 1.0 - dot(nxy, nxy)))));
          fN = normalize(mix(fN, vec3(0.0, 0.35, 0.94), far * 0.75));
          fAO = mix(nm.b, 0.7, far * 0.8);
          c.a = snowy ? 0.8 : (cov >= 0.5 ? 1.0 : 0.0);
          c = withSnow(c, max(uSnow, vAlt), fh(tex * 0.37 + 3.1));
          // Distant canopy: a little darker and less saturated, so it settles into the slope
          // (toward grey, not green: autumn's reds and golds carry across the valley).
          float dl = dot(c.rgb, vec3(0.3, 0.55, 0.15));
          c.rgb = mix(c.rgb, vec3(dl) * vec3(0.92, 0.95, 0.9), far * 0.2) * (1.0 - far * 0.12);
          // Alpha to coverage: soft edges (MSAA) instead of hard single-pixel speckle.
          c.a = clamp(cov, 0.0, 1.0);
          diffuseColor = vec4(c.rgb * (0.92 + vRnd * 0.16), c.a);
        }`,
      )
      .replace(
        '#include <alphatest_fragment>',
        `#include <alphatest_fragment>
        // (three hardens the edge to all or nothing: a card's crown would close up solid beside its airy model.
        // Its picture knows how much of each pixel the leaves cover.)
        // (Only with antialiasing: without it any coverage at all would draw the whole pixel.)
        if (airyK * uMsaa > 0.0) diffuseColor.a = mix(diffuseColor.a, airy, airyK);`,
      )
      .replace('#include <normal_fragment_maps>', `normal = fN;`)
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        {
          // The heart of the crown is shaded by the rest of it.
          // (A picture of a model: the very light the model has, tree-mat.ts.)
          float ao = mix(card ? 0.3 : 0.42, 1.0, fAO);
          reflectedLight.indirectDiffuse *= ao;
          reflectedLight.directDiffuse *= mix(card ? 0.45 : 0.6, 1.0, fAO);
          // Sun through the leaves: most where we look toward the sun, most at the thin fringe.
          // Not through trunks and limbs (they'd glow orange at sunset) and as the 3D leaves do, so
          // a tree doesn't change colour at the hand-over.
          float edge = 1.0 - fN.z;
          float back = pow(saturate(dot(normalize(-vViewPosition), uSunV)), 4.0);
          float wrap = saturate(dot(-fN, uSunV) * 0.6 + 0.4);
          reflectedLight.directDiffuse += uSunC * diffuseColor.rgb * RECIPROCAL_PI * fTr * (card ? back * 2.2 * (0.4 + 0.6 * fAO) + wrap * 0.3 * ao : back * (0.6 + 1.0 * edge) * 1.9 + wrap * 0.22 * ao);
        }`,
      );
  };
  m.customProgramCacheKey = () => 'flora-billboard-lit';
  return m;
}

/**
 * Crossed-card tufts (grass, flowers), Lambert-lit like the ground under them.
 * Atlas: `kinds` columns × 4 season rows. Instances: aCell (kind), aRnd.
 */
export function tuftMaterial(map: THREE.Texture, kinds: number, key: string): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, floraU);
    sh.uniforms.uKinds = { value: kinds };
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aCell;
        attribute float aRnd;
        uniform float uKinds, uTime, uSeason, uWind, uWindPhase, uSnowLine;
        uniform vec2 uWindDir;
        varying vec2 vUvA, vUvB;
        varying float vF, vRnd, vGust, vAlt;
        ${ALT_GLSL}
        ${SEASON_GLSL}
        ${WIND_GLSL}`,
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        {
          vec3 sr = seasonRows(aRnd * 0.6);
          vUvA = vec2((uv.x + aCell) / uKinds, 1.0 - (sr.x + 1.0 - uv.y) / 4.0);
          vUvB = vec2((uv.x + aCell) / uKinds, 1.0 - (sr.y + 1.0 - uv.y) / 4.0);
          vF = sr.z;
          vRnd = aRnd;
          // Above the snow line the plant is snowy too, whatever the season's cover.
          vAlt = aboveSnowLine(instanceMatrix[3].xyz);
        }`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          // Sway: the tips move, the base stays; a gust bends the whole field the same way.
          vec4 wp0 = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          vec2 w = wp0.xz;
          float gust = windWave(w);
          vGust = gust;
          float sway = sin(uTime * 1.7 + w.x * 0.35 + w.y * 0.21) * 0.6 + sin(uTime * 3.1 + w.x * 0.9) * 0.25;
          float k = (0.4 + uWind) * uv.y * uv.y;
          transformed.x += (sway * 0.09 + gust * uWindDir.x * 0.35) * k;
          transformed.z += (sway * 0.05 + gust * uWindDir.y * 0.35) * k;
          transformed.y -= gust * 0.12 * k;
        }`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uSnow, uKinds;
        varying vec2 vUvA, vUvB;
        varying float vF, vRnd, vGust, vAlt;
        ${HASH_GLSL}
        ${SNOW_GLSL}
        ${MIPALPHA_GLSL}`,
      )
      .replace(
        '#include <map_fragment>',
        `{
          vec2 tex = floor(vUvA * vec2(uKinds, 4.0) * 96.0);
          vec4 ca = texture2D(map, vUvA);
          vec4 cb = texture2D(map, vUvB);
          vec4 c = fh(tex + vRnd * 53.0) < vF ? cb : ca;
          c.a = c.a < 0.5 && mipAlpha(c.a, vUvA, vec2(textureSize(map, 0))) >= 0.5 ? 0.95 : c.a;
          c = withSnow(c, max(uSnow, vAlt), fh(tex * 0.41 + 1.7));
          // Bent grass shows its paler side in a gust.
          c.rgb *= 1.0 + vGust * 0.16;
          diffuseColor *= c;
        }`,
      );
  };
  m.customProgramCacheKey = () => `flora-tuft-${key}`;
  return m;
}

/** A painted canvas as a smooth, mipmapped texture (the full-resolution look). `srgb`: colour data. */
export function smoothTexture(cv: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(cv);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  return tex;
}

/** Make a canvas into a crisp pixel-art texture. */
export function pixelTexture(cv: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(cv);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapNearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  return tex;
}
