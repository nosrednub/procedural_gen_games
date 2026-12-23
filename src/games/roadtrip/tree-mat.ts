// Materials for the 3D trees (tree-geo.ts): bark and leaf cards, one pair per
// species. Both are Lambert (the scene's sun, sky, shadows and fog), with:
//   - wind: the whole tree leans with the same gusts that roll over the grass,
//     more toward the top; leaf cards flutter on their own;
//   - seasons in the shader: each card takes this season's or the next season's
//     colour (a few at a time, so trees turn leaf by leaf), blossom in spring on
//     the fruit trees, cards fall away through autumn (bare branches in winter);
//   - snow on whatever faces up;
//   - dithered hand-overs, near version to far one to the card with its picture (flora-mat.ts).
// The same materials also draw those pictures (`card`: tree-cards.ts): then nothing sways or fades, and
// out come the bare colour, which way it faces, and how deep in the crown it is.
import * as THREE from 'three';
import { floraU, WIND_GLSL, DITHER_GLSL, MIPALPHA_GLSL, HANDOVER_GLSL, HI_BAND } from './flora-mat';
import { treeLook } from './flora-paint';
import { leafAtlas, barkMaps } from './tree-tex';
import { TREE_SPECS } from './tree-geo';
import { ROCK_LOOK } from './rocks';

/** Shared GLSL: the instance's sway (world space), the LOD fade and the snow line. aI: rnd; kind (1 tree, 2 shrub); place along the road; lane, + 4 for the far version. */
const TREE_VS = /* glsl */ `
  attribute vec4 aI;
  uniform float uTime, uWind, uWindPhase, uSeason, uSnowLine, uLodNear, uLodBand, uLodShrub, uLodJit, uLodHi, uCarS;
  uniform vec2 uWindDir;
  varying float vUpN, vAlt;
  /** Drawn where the screen dither falls in [x, y). */
  varying vec2 vFade;
  ${WIND_GLSL}
  ${HANDOVER_GLSL}
  float tAlH(vec2 p) { p = mod(p, 4096.0); p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
  float tAlN(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(tAlH(i), tAlH(i + vec2(1, 0)), f.x), mix(tAlH(i + vec2(0, 1)), tAlH(i + vec2(1, 1)), f.x), f.y);
  }
  float tAbove(vec3 base) {
    vec2 tp = mod(base.xz, 4096.0);
    float line = uSnowLine + (tAlN(tp * 0.004) - 0.5) * 140.0 + (tAlN(tp * 0.03) - 0.5) * 40.0;
    return smoothstep(line - 20.0, line + 60.0, base.y);
  }`;

/** Replaces project_vertex: sway the tree in world space; `extra` adds per-vertex motion (leaf flutter). */
const sway = (extra = '') => /* glsl */ `
  vec4 wp = instanceMatrix * vec4(transformed, 1.0);
  vec3 io = instanceMatrix[3].xyz;
  float sc = length(instanceMatrix[1].xyz);
  float hn = max(0.0, (wp.y - io.y) / sc);
  #ifndef CARD
  {
    float gust = windWave(io.xz);
    float sw = (sin(uTime * 1.1 + aI.x * 6.28) * 0.5 + sin(uTime * 2.3 + aI.x * 17.0) * 0.2 + gust * 0.9) * (0.15 + uWind);
    wp.xz += uWindDir * sw * hn * hn * sc * 0.022;
    ${extra}
  }
  #endif
  vec4 mvPosition = modelViewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  {
    float dEye = length((modelMatrix * vec4(io, 1.0)).xyz - cameraPosition);
    float far = step(3.5, aI.w);
    float lane = aI.w - far * 4.0;
    float ho = handAt(aI.x, aI.y);
    float hh = hiAt(aI.x, aI.y);
    float hk = smoothstep(hh, hh + ${HI_BAND.toFixed(1)}, hiGap(aI.z, lane, dEye));
    // The near version gives way to the far one, pixel for pixel, and that to the card.
    vFade = far > 0.5 ? vec2(smoothstep(ho, ho + uLodBand, handGap(aI.z, lane, aI.y, dEye)), hk) : vec2(hk, 1.0);
  }
  vUpN = normal.y;
  vAlt = tAbove(io);`;

/** Fragment helpers: the snow and the dither. */
const TREE_FS = /* glsl */ `
  // (No snow in a card's picture: the card lays it on itself, by where the plant stands.)
  #ifdef CARD
  #define SNOWS 0.0
  #else
  #define SNOWS 1.0
  #endif
  uniform float uSnow;
  uniform vec3 uSunV, uSunC;
  varying float vUpN, vAlt;
  varying vec2 vFade;
  ${DITHER_GLSL}
  /** Is this pixel another version's? */
  bool handedOver() { float d = lodDither(); return d < vFade.x || d >= vFade.y; }
  ${MIPALPHA_GLSL}`;

/** Value noise in 3D for the snow on rocks. */
const ROCK_FS = /* glsl */ `
  float rockH(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float rockN(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(rockH(i), rockH(i + vec3(1, 0, 0)), f.x), mix(rockH(i + vec3(0, 1, 0)), rockH(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(rockH(i + vec3(0, 0, 1)), rockH(i + vec3(1, 0, 1)), f.x), mix(rockH(i + vec3(0, 1, 1)), rockH(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }`;

const lin = (hex: string) => new THREE.Color(hex);

export interface TreeMats {
  bark: THREE.MeshLambertMaterial;
  leaves: THREE.MeshLambertMaterial | null;
  leafDepth: THREE.MeshDepthMaterial | null;
}

const made = new Map<string, TreeMats>();

/** For drawing the cards' pictures (tree-cards.ts): the second output, and what goes out in place of the lit colour. */
const CARD_OUT = '#ifdef CARD\nlayout(location = 1) out highp vec4 cardN;\n#endif';
/** (`code`: how deep in the crown a leaf is, 0.4 its heart .. 1 its edge; bark and rock 0.1. Colours as square roots, finer in the darks.) */
const cardEnd = (code: string) => `#include <dithering_fragment>
  #ifdef CARD
  gl_FragColor = vec4(sqrt(max(diffuseColor.rgb, vec3(0.0))), 1.0);
  cardN = vec4(normal * 0.5 + 0.5, ${code});
  #endif`;

/** The bark and leaf materials of a species. */
export function treeMats(name: string, card = false): TreeMats {
  const id = card ? `${name}:card` : name;
  const had = made.get(id);
  if (had) return had;
  const sp = TREE_SPECS[name];
  const look = treeLook(name);
  // ---- Bark ----
  const { map, normal } = barkMaps(sp.bark);
  const bark = new THREE.MeshLambertMaterial({ map, color: new THREE.Color(sp.tint) });
  if (normal) {
    bark.normalMap = normal;
    bark.normalScale.set(1.2, 1.2);
  }
  // A rock's own colour, bedding and pitting (rocks.ts); one program for every rock, these differ per material.
  const rl = ROCK_LOOK[name] ?? ROCK_LOOK.granite;
  const RU = {
    uRockCol: { value: new THREE.Color(rl.col) },
    uRockAlt: { value: new THREE.Color(rl.alt) },
    uRockAltK: { value: rl.altK },
    uRockBand: { value: new THREE.Vector4(...rl.band) },
    uRockPit: { value: new THREE.Vector2(...rl.pit) },
    uRockGrain: { value: rl.grain },
  };
  bark.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, floraU);
    if (sp.bark === 'rock') Object.assign(sh.uniforms, RU);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${TREE_VS}\n#ifdef ROCK\nattribute float aUp;\nvarying vec3 vRockW;\nvarying vec3 vRockO;\n#endif`)
      // Rocks: snow follows the stone's smooth shape (aUp), not its facets.
      .replace('#include <project_vertex>', `${sway()}\n#ifdef ROCK\nvUpN = aUp;\nvRockW = wp.xyz;\nvRockO = transformed * sc;\n#endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${CARD_OUT}\n${TREE_FS}\n#ifdef ROCK\nvarying vec3 vRockW;\nvarying vec3 vRockO;\nuniform vec3 uRockCol, uRockAlt;\nuniform float uRockAltK, uRockGrain, uRockMoss, uRockLichen, uRockVarnish;\nuniform vec4 uRockBand;\nuniform vec2 uRockPit;\n${ROCK_FS}\n#endif`)
      .replace('#include <map_fragment>', `#ifndef CARD
          if (handedOver()) discard;
          #endif\n#include <map_fragment>`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          #ifdef ROCK
          // The scan gives the grain; the colour is this rock's own (rocks.ts ROCK_LOOK).
          vec3 rq = mod(vRockW, 512.0);
          // (Bedding and pits fixed on the stone itself, so they don't swim as it's placed.)
          vec3 ro = vRockO;
          float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
          vec3 c = uRockCol * mix(1.0, 0.6 + lum * 1.9, uRockGrain);
          // Beds: bands up the stone, dipping; some beds take the second colour (cross-bedded sandstone's cream).
          float bz = ro.y * uRockBand.y + ro.x * uRockBand.z + ro.z * uRockBand.w + (rockN(ro * 1.3 + 4.0) - 0.5) * 1.4;
          float bed = abs(fract(bz) - 0.5) * 2.0;
          c *= 1.0 + (bed - 0.5) * uRockBand.x;
          c = mix(c, uRockAlt * (c.r + c.g + c.b) / max(0.001, uRockCol.r + uRockCol.g + uRockCol.b), step(1.0 - uRockAltK, rockN(vec3(floor(bz) * 1.7, 3.1, 5.3))) * 0.55);
          // Pits and solution hollows (limestone's karst), dark inside.
          float pit = smoothstep(0.6, 0.78, rockN(ro * uRockPit.y + 11.0));
          c *= 1.0 - pit * uRockPit.x;
          // The climate where the car is (rocks.ts climateOf): moss on the tops in wet country,
          // lichen spotting the faces in clean air, desert varnish streaking the sides.
          float upw = smoothstep(0.2, 0.85, vUpN);
          float mn = rockN(rq * 2.1) * 0.6 + rockN(rq * 6.3 + 2.0) * 0.4;
          c = mix(c, vec3(0.11, 0.17, 0.045) * (0.8 + mn * 0.5), uRockMoss * upw * smoothstep(0.42, 0.62, mn) * 0.9);
          float lc = smoothstep(0.72, 0.8, rockN(rq * 11.0 + 3.0)) * smoothstep(0.35, 0.65, rockN(rq * 1.1 + 9.0));
          vec3 lcol = mix(vec3(0.36, 0.4, 0.3), vec3(0.5, 0.3, 0.08), step(0.62, rockN(rq * 2.3 + 1.0)));
          c = mix(c, lcol, lc * uRockLichen * 0.6);
          float side = 1.0 - smoothstep(0.25, 0.7, vUpN);
          float vs = smoothstep(0.45, 0.75, rockN(vec3(rq.x * 2.2, rq.y * 0.35, rq.z * 2.2)));
          c *= 1.0 - uRockVarnish * side * vs * 0.6;
          diffuseColor.rgb = c;
          // Soft drifts: the smooth top of the stone, its edge broken by noise fixed on the stone
          // (deeper where more has fallen), a little bluer in the hollows.
          float rn = rockN(rq * 1.9) * 0.65 + rockN(rq * 6.1 + 7.0) * 0.35;
          float cover = max(uSnow, vAlt) * SNOWS;
          float sn = cover * smoothstep(0.62, 0.86, vUpN + (rn - 0.5) * 0.45 + cover * 0.25);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.92, 0.96) * (0.94 + rn * 0.08), sn * 0.95);
          #else
          // Snow on the tops of limbs.
          float sn = SNOWS * max(uSnow, vAlt) * smoothstep(0.25, 0.7, vUpN);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.92, 0.96), sn * 0.9);
          #endif
        }`,
      )
      .replace('#include <dithering_fragment>', cardEnd('0.1'));
  };
  if (sp.bark === 'rock') bark.defines = { ROCK: '' };
  if (card) bark.defines = { ...bark.defines, CARD: '' };
  bark.customProgramCacheKey = () => `tree-bark-${normal ? 'n' : 'p'}-${sp.bark === 'rock' ? 'r' : 'b'}`;

  // ---- Leaves ----
  let leaves: THREE.MeshLambertMaterial | null = null;
  let leafDepth: THREE.MeshDepthMaterial | null = null;
  if (look) {
    // Season colours: 4 seasons × 2 tones (a bare season borrows autumn's, its cards are gone anyway).
    const cols: THREE.Color[] = [];
    for (let s = 0; s < 4; s++) {
      const c = look.leaves[s] ?? look.leaves[2] ?? look.leaves[1] ?? ['#4d7028'];
      cols.push(lin(c[0]), lin(c[1] ?? c[0]));
    }
    const keep = look.keep ?? [1, 1, 1, look.evergreen ? 1 : 0];
    // Blossom: spring's full bloom; a lighter scatter of a later flowering (lilac on the flowering shrubs).
    const bloomCol = [0, 1, 2, 3].map((s) => lin(look.blossom?.[s]?.[0] ?? '#ffffff'));
    const bloom = [0, 1, 2, 3].map((s) => (look.blossom?.[s] ? (s === 0 ? 0.62 : 0.22) : 0));
    const U = {
      uCol: { value: cols },
      uKeep: { value: keep.slice(0, 4) },
      uBloom: { value: bloom },
      uBloomCol: { value: bloomCol },
    };
    /** Season pick and card fall, shared by the colour pass and the shadow pass. */
    const seasonVS = /* glsl */ `
      attribute vec3 aCtr;
      attribute vec3 aLeaf;
      uniform float uKeep[4];
      uniform float uBloom[4];
      uniform vec3 uCol[8];
      uniform vec3 uBloomCol[4];
      varying vec3 vCol;
      varying float vAO;`;
    const seasonBegin = /* glsl */ `
      {
        float s = mod(uSeason + (aI.x - 0.5) * 0.3, 4.0);
        int a = int(floor(s));
        int b = int(mod(floor(s) + 1.0, 4.0));
        float f = smoothstep(0.15, 0.85, fract(s));
        // This card shows next season's look once the turn reaches it.
        bool late = fract(aLeaf.y * 7.31 + aI.x * 3.7) < f;
        int k = late ? b : a;
        // A bare season has no colour of its own: its last or first leaves are the other season's.
        if (uKeep[k] < 0.01) k = k == a ? b : a;
        float keep = mix(uKeep[a], uKeep[b], f);
        float show = step(aLeaf.y, keep);
        transformed = mix(aCtr, transformed, show);
        vCol = mix(uCol[k * 2], uCol[k * 2 + 1], aLeaf.z);
        float bl = mix(uBloom[a], uBloom[b], f);
        if (fract(aLeaf.y * 13.7) < bl) vCol = uBloomCol[f > 0.5 ? b : a] * (0.85 + aLeaf.z * 0.2);
        vCol *= 0.9 + aI.x * 0.2;
        vAO = aLeaf.x;
      }`;
    leaves = new THREE.MeshLambertMaterial({ map: leafAtlas(), alphaTest: 0.5, side: THREE.DoubleSide, alphaToCoverage: !card });
    if (card) leaves.defines = { CARD: '' };
    leaves.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, floraU, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\n${TREE_VS}\n${seasonVS}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${seasonBegin}`)
        .replace('#include <project_vertex>', sway(`wp.xyz += normalize(normal + vec3(0.3)) * sin(uTime * 5.3 + aLeaf.y * 40.0 + io.x) * (0.25 + uWind) * 0.035 * hn;`));
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\n${CARD_OUT}\n${TREE_FS}\nvarying vec3 vCol;\nvarying float vAO;`)
        .replace(
          '#include <map_fragment>',
          `#ifndef CARD
          if (handedOver()) discard;
          #endif
          {
            vec4 tx = texture2D(map, vMapUv);
            diffuseColor = vec4(vCol * tx.rgb * 1.55, mipAlpha(tx.a, vMapUv, vec2(textureSize(map, 0))));
            #ifdef CARD
            // (The picture is bigger than the tree it stands for: a small tree's leaves thin out more.)
            diffuseColor.a *= 0.6;
            #endif
            float sn = SNOWS * max(uSnow, vAlt) * smoothstep(0.1, 0.6, vUpN);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.92, 0.96) * (0.7 + tx.r * 0.4), sn * 0.85);
          }`,
        )
        .replace('#include <normal_fragment_maps>', `normal = normalize(vNormal);`)
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
          {
            // The crown's heart is in its own shade; the sun shines through the leaves toward us.
            float ao = mix(0.3, 1.0, vAO);
            reflectedLight.indirectDiffuse *= ao;
            reflectedLight.directDiffuse *= mix(0.45, 1.0, vAO);
            vec3 L = normalize(uSunV);
            float back = pow(saturate(dot(normalize(-vViewPosition), L)), 4.0);
            float wrap = saturate(dot(-normal, L) * 0.6 + 0.4);
            reflectedLight.directDiffuse += uSunC * diffuseColor.rgb * RECIPROCAL_PI * (back * 2.2 * (0.4 + 0.6 * vAO) + wrap * 0.3 * ao);
          }`,
        )
        .replace('#include <dithering_fragment>', cardEnd('0.4 + 0.6 * clamp(vAO, 0.0, 1.0)'));
    };
    leaves.customProgramCacheKey = () => 'tree-leaves';
    // The shadow pass: the same cards (fallen ones cast nothing), cut out by the same alpha.
    leafDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leafAtlas(), alphaTest: 0.5, side: THREE.DoubleSide });
    leafDepth.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, floraU, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\n${TREE_VS}\n${seasonVS}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${seasonBegin}`);
      sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', sway());
    };
    leafDepth.customProgramCacheKey = () => 'tree-leaves-depth';
  }
  const out = { bark, leaves, leafDepth };
  made.set(id, out);
  return out;
}
