import * as THREE from 'three';
import { createSnowScene } from './scenes/snow';
import { Ambience } from './audio';

// ---- URL params -----------------------------------------------------------
const params = new URLSearchParams(location.search);
let seed = parseInt(params.get('seed') ?? '', 10);
if (Number.isNaN(seed)) {
  seed = Math.floor(Math.random() * 1000000);
  params.set('seed', String(seed));
  history.replaceState(null, '', `${location.pathname}?${params}${location.hash}`);
}
const optFloat = (k: string) => {
  const v = parseFloat(params.get(k) ?? '');
  return Number.isNaN(v) ? undefined : v;
};
const timeParam = optFloat('time');
const cycleParam = optFloat('cycle');
const pxParam = parseInt(params.get('px') ?? '', 10);
const dither = params.get('dither') === '0' ? 0.0 : 1.0;

// ---- Renderer -------------------------------------------------------------
const canvas = document.getElementById('view') as HTMLCanvasElement;
const startEl = document.getElementById('start') as HTMLElement;
const hudEl = document.getElementById('hud') as HTMLElement;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(1); // we control resolution ourselves; never use devicePixelRatio
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.BasicShadowMap; // hard-edged shadows suit pixel art

// ---- Pixel-art pipeline ---------------------------------------------------
// 1) Render the scene into a small off-screen target (the "low-res" image).
//    Half float keeps linear HDR-ish values; Nearest filtering avoids blur.
const target = new THREE.WebGLRenderTarget(1, 1, {
  type: THREE.HalfFloatType,
  minFilter: THREE.NearestFilter,
  magFilter: THREE.NearestFilter,
  depthBuffer: true,
});

// 2) A full-screen quad samples that target and writes to the canvas. The
//    canvas buffer is the same small size; CSS then upscales it by an integer
//    factor with `image-rendering: pixelated`, giving crisp square pixels.
const quadMat = new THREE.ShaderMaterial({
  uniforms: {
    tex: { value: target.texture },
    levels: { value: 24.0 },
    dither: { value: dither },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0); // already clip space, skip matrices
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tex;
    uniform float levels;
    uniform float dither;
    varying vec2 vUv;

    // Piecewise linear -> sRGB transfer function (we skip three's own chunks).
    vec3 toSRGB(vec3 c) {
      c = clamp(c, 0.0, 1.0);
      vec3 lo = c * 12.92;
      vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
      return mix(lo, hi, step(vec3(0.0031308), c));
    }

    // 4x4 Bayer matrix, values 0..15 -> threshold in (0,1).
    float bayer4(vec2 p) {
      int x = int(mod(p.x, 4.0));
      int y = int(mod(p.y, 4.0));
      int i = y * 4 + x;
      float m[16];
      m[0]=0.;  m[1]=8.;  m[2]=2.;  m[3]=10.;
      m[4]=12.; m[5]=4.;  m[6]=14.; m[7]=6.;
      m[8]=3.;  m[9]=11.; m[10]=1.; m[11]=9.;
      m[12]=15.;m[13]=7.; m[14]=13.;m[15]=5.;
      return (m[i] + 0.5) / 16.0;
    }

    void main() {
      vec3 c = toSRGB(texture2D(tex, vUv).rgb);
      // Ordered dither: nudge each pixel by a position-dependent threshold
      // before rounding to a limited palette; this fakes smooth gradients.
      float b = bayer4(gl_FragCoord.xy);
      c = floor(c * levels + 0.5 + (b - 0.5) * dither) / levels;
      gl_FragColor = vec4(c, 1.0);
    }`,
  depthTest: false,
  depthWrite: false,
});
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), quadMat);
quad.frustumCulled = false;
const quadScene = new THREE.Scene();
quadScene.add(quad);
const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

// ---- Scene + audio --------------------------------------------------------
const handle = createSnowScene(seed, { time: timeParam, cycle: cycleParam });
const audio = new Ambience(seed);
handle.onStep = (pan: number, kind: 'snow' | 'paw') => audio.footstep(pan, kind);

// ---- Resize ---------------------------------------------------------------
let lowW = 1, lowH = 1, scale = 1;
function resize() {
  // Pick an integer upscale so the low-res image is roughly 300 px tall.
  scale = Number.isFinite(pxParam) && pxParam > 0
    ? pxParam
    : Math.min(8, Math.max(2, Math.round(innerHeight / 300)));
  lowW = Math.ceil(innerWidth / scale);
  lowH = Math.ceil(innerHeight / scale);
  renderer.setSize(lowW, lowH, false); // false: don't touch CSS size
  canvas.style.width = `${lowW * scale}px`;
  canvas.style.height = `${lowH * scale}px`;
  target.setSize(lowW, lowH);
  handle.resize(lowW, lowH);
}
window.addEventListener('resize', resize);
resize();

// ---- HUD / idle -----------------------------------------------------------
let hudHidden = false;
function updateHud() {
  hudEl.textContent = `seed ${seed} · F fullscreen · M mute · N new scene` + (audio.muted ? ' · muted' : '');
}
updateHud();

let idleTimer = 0;
function setIdle(on: boolean) {
  document.body.classList.toggle('idle', on);
  hudEl.classList.toggle('idle', on || hudHidden);
}
function activity() {
  setIdle(false);
  clearTimeout(idleTimer);
  idleTimer = window.setTimeout(() => setIdle(true), 2500);
}
window.addEventListener('pointermove', activity);
window.addEventListener('keydown', activity);
activity();

// ---- Input ----------------------------------------------------------------
function toggleFullscreen() {
  const p = document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen();
  p.catch(() => {});
}
canvas.addEventListener('dblclick', toggleFullscreen);

startEl.addEventListener('pointerdown', () => {
  // Browsers only allow audio after a user gesture, hence the click overlay.
  audio.start().catch((e: unknown) => console.warn('audio start failed', e));
  startEl.classList.add('gone');
});

window.addEventListener('keydown', (e: KeyboardEvent) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  switch (e.key.toLowerCase()) {
    case 'f': toggleFullscreen(); break;
    case 'm': audio.toggleMute(); updateHud(); break;
    case 'h': hudHidden = !hudHidden; setIdle(document.body.classList.contains('idle')); break;
    case 'n': {
      params.set('seed', String(Math.floor(Math.random() * 1000000)));
      location.search = params.toString();
      break;
    }
  }
});

// ---- Main loop ------------------------------------------------------------
let last = performance.now();
let t = 0;
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); // clamp so tab-switches don't jump
  last = now;
  t += dt;
  handle.update(dt, t);
  audio.setWind(handle.gust);
  audio.setNight(handle.night);

  renderer.setRenderTarget(target);
  renderer.render(handle.scene, handle.camera);
  renderer.setRenderTarget(null);
  renderer.render(quadScene, quadCam);
}
requestAnimationFrame(frame);

(window as any).__dbg = { renderer, handle, audio, get low() { return { lowW, lowH, scale }; } };
