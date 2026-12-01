// The app shell: picks a scene from the URL, renders it through the low-res
// pixel pipeline, runs audio, and handles keys, HUD and volume.
import * as THREE from 'three';
import { SCENES } from '../scenes';
import { Ambience, Volumes } from './audio';
import { PixelPass } from './pixel';

const params = new URLSearchParams(location.search);
let seed = parseInt(params.get('seed') ?? '', 10);
if (Number.isNaN(seed)) {
  seed = Math.floor(Math.random() * 1e6);
  params.set('seed', String(seed));
  history.replaceState(null, '', `?${params}`);
}
const num = (k: string) => {
  const v = parseFloat(params.get(k) ?? '');
  return Number.isNaN(v) ? undefined : v;
};
const entry = SCENES.find((s) => s.id === params.get('scene')) ?? SCENES[0];
const $ = (id: string) => document.getElementById(id)!;

const canvas = $('view') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(1); // we pick the resolution ourselves
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.BasicShadowMap; // hard-edged shadows suit pixel art
const pass = new PixelPass(renderer, params.get('dither') === '0' ? 0 : 1);

// Integer upscale so the low-res image is roughly 300 px tall.
let lowW = 1;
let lowH = 1;
let scale = 1;
function measure() {
  const px = num('px');
  scale = px && px > 0 ? Math.round(px) : Math.min(8, Math.max(2, Math.round(innerHeight / 300)));
  lowW = Math.ceil(innerWidth / scale);
  lowH = Math.ceil(innerHeight / scale);
}
measure();

const def = (await entry.load()).default;
document.title = def.title;
$('title').textContent = def.title;
const handle = def.create(seed, { time: num('time'), cycle: num('cycle'), lowW, lowH });
const audio = new Ambience(seed, def.mood);
handle.world.onSfx = (kind, pan) => audio.sfx(kind, pan);

function resize() {
  measure();
  pass.setSize(lowW, lowH, scale);
  handle.resize(lowW, lowH);
}
addEventListener('resize', resize);
resize();

// ---- Volume panel (remembered per browser) --------------------------------------
const VOL_KEY = 'pixel-scenes-volume';
let vols: Volumes = { master: 0.8, music: 0.8, ambience: 0.8 };
try {
  vols = { ...vols, ...JSON.parse(localStorage.getItem(VOL_KEY) ?? '{}') };
} catch {}
audio.setVolumes(vols);
for (const k of ['master', 'music', 'ambience'] as const) {
  const input = $(`v-${k}`) as HTMLInputElement;
  input.value = String(vols[k]);
  input.addEventListener('input', () => {
    vols[k] = +input.value;
    audio.setVolumes(vols);
    try {
      localStorage.setItem(VOL_KEY, JSON.stringify(vols));
    } catch {}
  });
}

// ---- HUD and idle hiding ----------------------------------------------------------
const hud = $('hud');
const uis = [hud, $('vol')];
let hudHidden = false;
const drawHud = () =>
  (hud.textContent = `${def.title} · seed ${seed} · [ ] scene · N new · F fullscreen · M mute${audio.muted ? ' (muted)' : ''} · H hide`);
drawHud();
let idleTimer = 0;
const setIdle = (on: boolean) => {
  document.body.classList.toggle('idle', on);
  uis.forEach((u) => u.classList.toggle('idle', on || hudHidden));
};
const activity = () => {
  setIdle(false);
  clearTimeout(idleTimer);
  idleTimer = window.setTimeout(() => setIdle(true), 2500);
};
addEventListener('pointermove', activity);
addEventListener('keydown', activity);
activity();

// ---- Input ------------------------------------------------------------------------
const toggleFullscreen = () =>
  (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
canvas.addEventListener('dblclick', toggleFullscreen);
$('start').addEventListener('pointerdown', () => {
  // Browsers only allow audio after a user gesture, hence the click overlay.
  audio.start().catch((e: unknown) => console.warn('audio start failed', e));
  $('start').classList.add('gone');
});
const go = (changes: Record<string, string>) => {
  for (const [k, v] of Object.entries(changes)) params.set(k, v);
  location.search = params.toString();
};
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const i = SCENES.indexOf(entry);
  switch (e.key.toLowerCase()) {
    case 'f': toggleFullscreen(); break;
    case 'm': audio.toggleMute(); drawHud(); break;
    case 'h': hudHidden = !hudHidden; setIdle(document.body.classList.contains('idle')); break;
    case 'n': go({ seed: String(Math.floor(Math.random() * 1e6)) }); break;
    case ']': go({ scene: SCENES[(i + 1) % SCENES.length].id }); break;
    case '[': go({ scene: SCENES[(i + SCENES.length - 1) % SCENES.length].id }); break;
  }
});

// ---- Main loop ----------------------------------------------------------------------
let last = performance.now();
let t = 0;
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); // clamp so tab switches don't jump
  last = now;
  t += dt;
  handle.world.t = t;
  handle.update(dt, t);
  audio.setIntensity(handle.world.gust);
  audio.setNight(handle.world.night);
  pass.render(handle.scene, handle.camera);
}
requestAnimationFrame(frame);

Object.assign(window, { __dbg: { renderer, handle, audio, get low() { return { lowW, lowH, scale }; } } });
