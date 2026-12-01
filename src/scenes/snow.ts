import * as THREE from 'three';
import { RNG, makeNoise2D, fbm, clamp, lerp, smoothstep } from '../rng';
import { bareTreeGeometry, coniferGeometry, rockGeometry } from '../gen/trees';
import { makeFigure, makeDog, makeSled, Figure } from '../gen/people';

/** Screen pixels per world unit. A person is ~2.4 units tall. */
export const PPU = 8;

export interface SceneHandle {
  scene: THREE.Scene;
  camera: THREE.OrthographicCamera;
  resize(lowW: number, lowH: number): void;
  update(dt: number, t: number): void;
  gust: number;
  night: number;
  onStep: ((pan: number, kind: 'snow' | 'paw') => void) | null;
}

// World size in units, and the ground texture's texels per unit.
const W = 160;
const D = 80;
const TPU = 8;
const TW = W * TPU;
const TH = D * TPU;

// Camera looks down at 58 degrees: mostly top-down, tilted enough to see fronts.
const CAM_EL = (58 * Math.PI) / 180;
const SIN_EL = Math.sin(CAM_EL);
const COS_EL = Math.cos(CAM_EL);
const DEG = Math.PI / 180;

interface Obstacle {
  x: number;
  z: number;
  rx: number;
  rz: number;
}

// ---- Light over a full day ------------------------------------------------
// Each key: when (0..1), light elevation and azimuth in degrees, the light's
// colour as it lands on flat ground (linear RGB), the ambient "sky" colour that
// fills the shadows, and how much of night it is. Between keys we interpolate.
// Where the ground light is zero the light jumps position unseen (sun <-> moon).
type V3 = [number, number, number];
interface LightKey {
  t: number;
  el: number;
  az: number;
  sun: V3;
  amb: V3;
  night: number;
}
const OFF: V3 = [0, 0, 0];
const KEYS: LightKey[] = [
  { t: 0.0, el: 30, az: -125, sun: [0.55, 0.41, 0.17], amb: [0.33, 0.29, 0.6], night: 0 }, // golden afternoon
  { t: 0.18, el: 14, az: -105, sun: [0.62, 0.3, 0.12], amb: [0.3, 0.22, 0.5], night: 0.15 }, // sunset
  { t: 0.25, el: 9, az: -98, sun: OFF, amb: [0.15, 0.13, 0.36], night: 0.8 }, // dusk
  { t: 0.27, el: 45, az: -115, sun: OFF, amb: [0.1, 0.11, 0.3], night: 1 },
  // The moon stays off to one side: straight behind the camera's line of sight
  // its shadows fall directly down the screen and read as mirror reflections.
  { t: 0.33, el: 46, az: -120, sun: [0.1, 0.14, 0.28], amb: [0.07, 0.09, 0.24], night: 1 }, // moonlight
  { t: 0.5, el: 42, az: -160, sun: [0.1, 0.14, 0.28], amb: [0.07, 0.09, 0.24], night: 1 },
  { t: 0.55, el: 40, az: -165, sun: OFF, amb: [0.12, 0.12, 0.32], night: 0.8 },
  { t: 0.57, el: 9, az: -262, sun: OFF, amb: [0.18, 0.16, 0.38], night: 0.6 },
  { t: 0.63, el: 15, az: -255, sun: [0.5, 0.3, 0.25], amb: [0.26, 0.22, 0.48], night: 0.15 }, // dawn
  { t: 0.82, el: 60, az: -185, sun: [0.6, 0.56, 0.42], amb: [0.36, 0.38, 0.62], night: 0 }, // midday
  { t: 1.0, el: 30, az: -125, sun: [0.55, 0.41, 0.17], amb: [0.33, 0.29, 0.6], night: 0 },
];

export function createSnowScene(seed: number, opts: { time?: number; cycle?: number }): SceneHandle {
  const rng = new RNG(seed);
  const noise = makeNoise2D(rng.fork());
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1a1c2c);

  const camera = new THREE.OrthographicCamera(-40, 40, 22, -22, 1, 400);
  camera.position.set(0, SIN_EL * 150, COS_EL * 150);
  camera.lookAt(0, 0, 0);

  let viewHalfX = 25;
  let viewHalfZ = 20;

  // ---- Layout: where the landmarks go ------------------------------------
  const cabin = { x: rng.range(-17, -11), z: rng.range(-10, -6) };
  const pond = {
    x: rng.range(9, 15),
    z: rng.range(5, 9),
    rx: rng.range(7.5, 9.5),
    rz: rng.range(4.8, 6.2),
    a: rng.range(0, 6.28),
    b: rng.range(0, 6.28),
    c: rng.range(0, 6.28),
  };
  // Pond outline: an ellipse whose radius wobbles with the angle.
  const pondShape = (th: number) =>
    1 + 0.12 * Math.sin(2 * th + pond.a) + 0.08 * Math.sin(3 * th + pond.b) + 0.05 * Math.sin(5 * th + pond.c);

  const obstacles: Obstacle[] = [
    { x: cabin.x, z: cabin.z, rx: 4.8, rz: 3.8 },
    { x: pond.x, z: pond.z, rx: pond.rx * 1.18, rz: pond.rz * 1.18 },
  ];
  const isFree = (x: number, z: number, margin: number) => {
    for (const o of obstacles) {
      const dx = (x - o.x) / (o.rx + margin);
      const dz = (z - o.z) / (o.rz + margin);
      if (dx * dx + dz * dz < 1) return false;
    }
    return true;
  };

  // ---- Ground: an HTML canvas painted once, then edited as tracks appear ---
  const cv = document.createElement('canvas');
  cv.width = TW;
  cv.height = TH;
  const ctx = cv.getContext('2d', { willReadFrequently: true })!;
  const toTx = (x: number) => (x + W / 2) * TPU;
  const toTy = (z: number) => (z + D / 2) * TPU;

  const pondPath = () => {
    ctx.beginPath();
    for (let i = 0; i <= 48; i++) {
      const th = (i / 48) * Math.PI * 2;
      const k = pondShape(th);
      const px = toTx(pond.x + Math.cos(th) * pond.rx * k);
      const py = toTy(pond.z + Math.sin(th) * pond.rz * k);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };

  // Ice mask first: fill the pond shape, read back which texels it covered.
  const ice = new Uint8Array(TW * TH);
  {
    pondPath();
    ctx.fillStyle = '#000';
    ctx.fill();
    const m = ctx.getImageData(0, 0, TW, TH).data;
    for (let i = 0; i < ice.length; i++) ice[i] = m[i * 4 + 3] > 128 ? 1 : 0;
  }
  // Snow: fractal noise makes soft drifts; a little grain and a few sparkles.
  {
    const grain = rng.fork();
    const id = ctx.createImageData(TW, TH);
    const d = id.data;
    for (let y = 0, j = 0; y < TH; y++) {
      for (let x = 0; x < TW; x++, j += 4) {
        const n = fbm(noise, x / 120, y / 120, 4);
        const m = noise(x / 7, y / 7);
        const shade = 0.88 + 0.12 * n + (m - 0.5) * 0.035 + (grain.next() - 0.5) * 0.02;
        if (grain.next() < 0.0012) {
          d[j] = d[j + 1] = d[j + 2] = 255;
        } else {
          d[j] = 236 * shade;
          d[j + 1] = 240 * shade;
          d[j + 2] = 252 * Math.min(1, shade + 0.05);
        }
        d[j + 3] = 255;
      }
    }
    ctx.putImageData(id, 0, 0);
  }
  // Pond: drawn with ordinary canvas path calls on top of the snow.
  {
    const px = toTx(pond.x);
    const py = toTy(pond.z);
    ctx.save();
    pondPath();
    const grad = ctx.createRadialGradient(px, py, 4, px, py, pond.rx * TPU * 1.2);
    grad.addColorStop(0, '#b4cfe6');
    grad.addColorStop(1, '#8fb0d2');
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.clip();
    const sr = rng.fork();
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 26; i++) {
      const x0 = px + sr.range(-1, 1) * pond.rx * TPU;
      const y0 = py + sr.range(-1, 1) * pond.rz * TPU;
      const ang = sr.range(0, Math.PI);
      const len = sr.range(8, 40);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len * 0.6);
      ctx.stroke();
    }
    ctx.restore();
    pondPath();
    ctx.strokeStyle = 'rgba(246,249,255,0.9)';
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  const base = ctx.getImageData(0, 0, TW, TH).data.slice();
  const img = ctx.getImageData(0, 0, TW, TH);

  // Track depth per texel: 0 = fresh snow, 1 = freshly pressed. It decays, so
  // footprints slowly fill back in.
  const depth = new Float32Array(TW * TH);
  let tracksActive = false;
  const stamp = (x: number, z: number, amt: number) => {
    const cx = Math.floor(toTx(x));
    const cy = Math.floor(toTy(z));
    if (cx < 0 || cy < 0 || cx >= TW || cy >= TH) return;
    const i = cy * TW + cx;
    if (depth[i] < amt) depth[i] = amt;
    tracksActive = true;
  };

  const groundTex = new THREE.CanvasTexture(cv);
  groundTex.colorSpace = THREE.SRGBColorSpace;
  groundTex.magFilter = THREE.NearestFilter;
  groundTex.minFilter = THREE.NearestFilter;
  groundTex.generateMipmaps = false;

  const tickGround = (dt: number) => {
    const out = img.data;
    let any = false;
    for (let i = 0, j = 0; i < depth.length; i++, j += 4) {
      let d = depth[i];
      if (d <= 0) continue;
      d -= (ice[i] ? 0.007 : 0.016) * dt;
      if (d <= 0) {
        depth[i] = 0;
        out[j] = base[j];
        out[j + 1] = base[j + 1];
        out[j + 2] = base[j + 2];
        continue;
      }
      depth[i] = d;
      any = true;
      if (ice[i]) {
        // Skate marks are pale scratches.
        out[j] = base[j] + d * 60;
        out[j + 1] = base[j + 1] + d * 46;
        out[j + 2] = base[j + 2] + d * 30;
      } else {
        // Pressed snow sits in its own little shadow: darker and bluer.
        out[j] = base[j] * (1 - d * 0.34);
        out[j + 1] = base[j + 1] * (1 - d * 0.3);
        out[j + 2] = base[j + 2] * (1 - d * 0.16);
      }
    }
    ctx.putImageData(img, 0, 0);
    groundTex.needsUpdate = true;
    tracksActive = any;
  };

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(W, D).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ map: groundTex }),
  );
  ground.receiveShadow = true;
  scene.add(ground);

  // ---- Lights -------------------------------------------------------------
  const ambient = new THREE.AmbientLight(0xffffff, 1);
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  const sc = sun.shadow.camera;
  sc.left = -100;
  sc.right = 100;
  sc.top = 100;
  sc.bottom = -100;
  sc.near = 1;
  sc.far = 420;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.04;
  scene.add(ambient, sun, sun.target);

  // ---- Shared materials ----------------------------------------------------
  const vcol = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const bark = new THREE.MeshLambertMaterial({ color: 0x4b3640, flatShading: true });
  const lam = (color: number) => new THREE.MeshLambertMaterial({ color, flatShading: true });
  const snowMat = lam(0xeef2ff);
  // Things that glow: unlit materials whose brightness follows nightfall.
  const glows: { mat: THREE.MeshBasicMaterial; color: THREE.Color; day: number; blink?: [number, number] }[] = [];
  const glow = (hex: number, day: number, blink?: [number, number]) => {
    const m = new THREE.MeshBasicMaterial({ color: hex });
    glows.push({ mat: m, color: new THREE.Color(hex), day, blink });
    return m;
  };
  const lamps: THREE.PointLight[] = [];
  const addLamp = (x: number, y: number, z: number, power: number, reach: number) => {
    const l = new THREE.PointLight(0xffb060, 0, reach, 1.7);
    l.position.set(x, y, z);
    l.userData.power = power;
    lamps.push(l);
    scene.add(l);
  };

  const add = (m: THREE.Mesh, x: number, z: number, receive = true) => {
    m.position.set(x, m.position.y, z);
    m.castShadow = true;
    m.receiveShadow = receive;
    scene.add(m);
    return m;
  };
  const part = (parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // ---- Cabin --------------------------------------------------------------
  const chimneyTop = new THREE.Vector3(cabin.x + 1.8, 5.6, cabin.z - 0.6);
  {
    const g = new THREE.Group();
    g.position.set(cabin.x, 0, cabin.z);
    const cw = 7;
    const cd = 5;
    const wallH = 2.8;
    const wood = lam(0x7d4c3b);
    part(g, new THREE.BoxGeometry(cw, wallH, cd), wood, 0, wallH / 2, 0);
    // Roof: a triangle pushed along the cabin's length. Ends stay wood, slopes are snow.
    const tri = new THREE.Shape();
    tri.moveTo(-cd / 2 - 0.7, 0);
    tri.lineTo(cd / 2 + 0.7, 0);
    tri.lineTo(0, 2.3);
    tri.closePath();
    const roofG = new THREE.ExtrudeGeometry(tri, { depth: cw + 1, bevelEnabled: false });
    roofG.translate(0, 0, -(cw + 1) / 2);
    roofG.rotateY(Math.PI / 2);
    const roof = new THREE.Mesh(roofG, [lam(0x6a4033), snowMat]);
    roof.position.y = wallH;
    roof.castShadow = true;
    roof.receiveShadow = true;
    g.add(roof);
    part(g, new THREE.BoxGeometry(0.8, 2.0, 0.8), lam(0x6b4044), 1.8, wallH + 1.6, -0.6);
    part(g, new THREE.BoxGeometry(1.0, 0.2, 1.0), snowMat, 1.8, wallH + 2.7, -0.6);
    // Front: door and two lit windows.
    part(g, new THREE.BoxGeometry(0.95, 1.8, 0.1), lam(0x3c2a2c), 0, 0.9, cd / 2 + 0.03);
    const win = glow(0xffc46a, 0.45);
    for (const wx of [-2.1, 2.1]) {
      const w = part(g, new THREE.BoxGeometry(1.15, 1.0, 0.1), win, wx, 1.45, cd / 2 + 0.03);
      w.castShadow = false;
    }
    // A string of lights along the eave.
    const hues = [0xff5a4a, 0xffd24a, 0x5ad07a, 0x58a8ff];
    for (let i = 0; i < 12; i++) {
      const b = part(
        g,
        new THREE.BoxGeometry(0.16, 0.16, 0.16),
        glow(hues[i % 4], 0.8, [rng.range(1.2, 2.6), rng.range(0, 6)]),
        -cw / 2 + 0.3 + (i * (cw - 0.6)) / 11,
        wallH - 0.05,
        cd / 2 + 0.75,
      );
      b.castShadow = false;
    }
    scene.add(g);
    addLamp(cabin.x, 1.4, cabin.z + cd / 2 + 2.2, 11, 18);
  }

  // ---- Lamp posts and a bench ----------------------------------------------
  const lampPost = (x: number, z: number) => {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    part(g, new THREE.CylinderGeometry(0.09, 0.12, 3.5, 5), lam(0x2a2a3a), 0, 1.75, 0);
    const bulb = part(g, new THREE.BoxGeometry(0.42, 0.42, 0.42), glow(0xffcf7a, 0.4), 0, 3.6, 0);
    bulb.castShadow = false;
    part(g, new THREE.BoxGeometry(0.6, 0.14, 0.6), snowMat, 0, 3.9, 0);
    scene.add(g);
    addLamp(x, 3.2, z + 0.4, 20, 24);
    obstacles.push({ x, z, rx: 0.5, rz: 0.5 });
  };
  lampPost(cabin.x + 5.4, cabin.z + 5.6);
  lampPost(pond.x + pond.rx * 0.45, pond.z - pond.rz * 1.25 - 1.6);
  {
    const g = new THREE.Group();
    // Behind the pond, facing it (and us), so we see its long side.
    const bx = pond.x - pond.rx * 0.45;
    const bz = pond.z - pond.rz * 1.25 - 1.6;
    g.position.set(bx, 0, bz);
    g.rotation.y = rng.range(-0.15, 0.15);
    const wood = lam(0x5a3a2c);
    part(g, new THREE.BoxGeometry(2.2, 0.14, 0.7), wood, 0, 0.62, 0);
    part(g, new THREE.BoxGeometry(2.2, 0.6, 0.12), wood, 0, 1.0, -0.34);
    part(g, new THREE.BoxGeometry(0.14, 0.6, 0.6), wood, -0.9, 0.3, 0);
    part(g, new THREE.BoxGeometry(0.14, 0.6, 0.6), wood, 0.9, 0.3, 0);
    part(g, new THREE.BoxGeometry(2.0, 0.1, 0.5), snowMat, 0, 0.74, 0.05);
    scene.add(g);
    obstacles.push({ x: bx, z: bz, rx: 1.5, rz: 1.0 });
  }

  // ---- Snowman --------------------------------------------------------------
  {
    const g = new THREE.Group();
    const sx = cabin.x - 2.5;
    const sz = cabin.z + 7.5;
    g.position.set(sx, 0, sz);
    part(g, new THREE.IcosahedronGeometry(0.95, 1), snowMat, 0, 0.75, 0);
    part(g, new THREE.IcosahedronGeometry(0.68, 1), snowMat, 0, 1.9, 0);
    part(g, new THREE.IcosahedronGeometry(0.48, 1), snowMat, 0, 2.75, 0);
    part(g, new THREE.BoxGeometry(0.14, 0.14, 0.4), lam(0xf08030), 0, 2.75, 0.55);
    part(g, new THREE.BoxGeometry(0.8, 0.12, 0.8), lam(0x25232e), 0, 3.15, 0);
    part(g, new THREE.BoxGeometry(0.52, 0.5, 0.52), lam(0x25232e), 0, 3.45, 0);
    part(g, new THREE.BoxGeometry(0.75, 0.16, 0.6), lam(0xc2453f), 0, 2.32, 0);
    scene.add(g);
    obstacles.push({ x: sx, z: sz, rx: 1.1, rz: 1.1 });
  }

  // ---- The decorated tree ---------------------------------------------------
  {
    const tx = cabin.x + 9.5;
    const tz = cabin.z + 2.5;
    const h = 8.5;
    const { geometry, baseRadius } = coniferGeometry(rng.fork(), h);
    add(new THREE.Mesh(geometry, vcol), tx, tz);
    const hues = [0xff4a3a, 0xffd23a, 0x4ad07a, 0x4aa8ff, 0xff7ad0];
    for (let i = 0; i < 26; i++) {
      const f = rng.range(0.06, 0.88);
      const r = baseRadius * (1 - f) * 0.86 + 0.18;
      const a = rng.range(-0.5, Math.PI + 0.5); // mostly the side facing us
      const b = new THREE.Mesh(
        new THREE.BoxGeometry(0.19, 0.19, 0.19),
        glow(rng.pick(hues), 0.85, [rng.range(1, 3), rng.range(0, 6)]),
      );
      b.position.set(tx + Math.cos(a) * r, 1.4 + f * (h - 1.6), tz + Math.sin(a) * r);
      scene.add(b);
    }
    const star = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), glow(0xfff0a0, 0.9));
    star.position.set(tx, h + 0.45, tz);
    star.rotation.y = Math.PI / 4;
    scene.add(star);
    addLamp(tx, 3.5, tz + 3, 7, 14);
    obstacles.push({ x: tx, z: tz, rx: 2.2, rz: 2.2 });
  }

  // ---- Scatter trees, rocks and drifts --------------------------------------
  // Rejection sampling: throw a dart, keep it if nothing is too close. The
  // acceptance odds rise away from the centre, which leaves a natural clearing.
  const placed: { x: number; z: number; r: number }[] = [];
  const scatter = (count: number, spacing: number, centreOdds: number, make: (x: number, z: number) => number) => {
    let made = 0;
    for (let tries = 0; tries < count * 40 && made < count; tries++) {
      const x = rng.range(-W / 2 + 3, W / 2 - 3);
      const z = rng.range(-D / 2 + 3, D / 2 - 3);
      const nd = Math.hypot(x / 34, z / 20);
      if (rng.next() > centreOdds + (1 - centreOdds) * smoothstep(0.3, 0.9, nd)) continue;
      if (!isFree(x, z, spacing * 0.5)) continue;
      if (placed.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + spacing)) continue;
      const walkR = make(x, z);
      placed.push({ x, z, r: spacing });
      if (walkR > 0) obstacles.push({ x, z, rx: walkR, rz: walkR });
      made++;
    }
  };
  scatter(34, 2.6, 0.1, (x, z) => {
    const m = add(new THREE.Mesh(bareTreeGeometry(rng.fork(), rng.range(7, 11.5)), bark), x, z, false);
    m.rotation.y = rng.range(0, 6.28);
    return 0.7;
  });
  scatter(46, 1.8, 0.08, (x, z) => {
    const { geometry, baseRadius } = coniferGeometry(rng.fork(), rng.range(3.6, 7.5));
    add(new THREE.Mesh(geometry, vcol), x, z);
    return baseRadius * 0.8;
  });
  scatter(40, 1.2, 0.3, (x, z) => {
    const r = rng.range(0.6, 1.5);
    const m = add(new THREE.Mesh(rockGeometry(rng.fork(), noise, r), vcol), x, z);
    m.rotation.y = rng.range(0, 6.28);
    return r * 1.1;
  });
  scatter(36, 1.0, 0.5, (x, z) => {
    const m = add(new THREE.Mesh(rockGeometry(rng.fork(), noise, rng.range(1, 2.2), true), vcol), x, z);
    m.rotation.y = rng.range(0, 6.28);
    return 0;
  });

  // ---- Falling snow ---------------------------------------------------------
  const flakeSets = [
    { n: 1500, size: 1 },
    { n: 260, size: 2 },
  ].map(({ n, size }) => {
    const pos = new Float32Array(n * 3);
    const vel = new Float32Array(n * 2); // fall speed, wobble phase
    const fr = rng.fork();
    for (let i = 0; i < n; i++) {
      pos[i * 3] = fr.range(-70, 70);
      pos[i * 3 + 1] = fr.range(0, 26);
      pos[i * 3 + 2] = fr.range(-40, 50);
      vel[i * 2] = fr.range(1.8, 3.6) * (size === 2 ? 1.25 : 1);
      vel[i * 2 + 1] = fr.range(0, 6.28);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const m = new THREE.PointsMaterial({ color: 0xffffff, size, sizeAttenuation: false });
    const pts = new THREE.Points(g, m);
    pts.frustumCulled = false;
    scene.add(pts);
    return { pos, vel, g, m, n, fr };
  });

  // ---- Chimney smoke ----------------------------------------------------------
  const SMOKE = 26;
  const smokePos = new Float32Array(SMOKE * 3);
  const smokeCol = new Float32Array(SMOKE * 4);
  const smokeLife = new Float32Array(SMOKE);
  const smokeSeed = new Float32Array(SMOKE);
  for (let i = 0; i < SMOKE; i++) {
    smokeLife[i] = i / SMOKE;
    smokeSeed[i] = rng.range(0, 6.28);
  }
  const smokeG = new THREE.BufferGeometry();
  smokeG.setAttribute('position', new THREE.BufferAttribute(smokePos, 3));
  smokeG.setAttribute('color', new THREE.BufferAttribute(smokeCol, 4));
  const smoke = new THREE.Points(
    smokeG,
    new THREE.PointsMaterial({ size: 3, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false }),
  );
  smoke.frustumCulled = false;
  scene.add(smoke);

  // ---- People ---------------------------------------------------------------
  // Positions snap to whole screen pixels so small sprites don't shimmer.
  const snapX = (x: number) => Math.round(x * PPU) / PPU;
  const snapZ = (z: number) => Math.round(z * PPU * SIN_EL) / (PPU * SIN_EL);

  const handle: SceneHandle = {
    scene,
    camera,
    gust: 0.3,
    night: 0,
    onStep: null,
    resize(lowW, lowH) {
      const hw = lowW / PPU / 2;
      const hh = lowH / PPU / 2;
      camera.left = -hw;
      camera.right = hw;
      camera.top = hh;
      camera.bottom = -hh;
      camera.updateProjectionMatrix();
      viewHalfX = hw;
      viewHalfZ = hh / SIN_EL;
    },
    update,
  };

  interface Walker {
    fig: Figure;
    x: number;
    z: number;
    hx: number;
    hz: number;
    tx: number;
    tz: number;
    speed: number;
    stride: number;
    phase: number;
    steps: number;
    pause: number;
    stuck: number;
    kind: 'snow' | 'paw';
    sled?: { g: THREE.Group; x: number; z: number; rope: THREE.Line };
  }
  const walkers: Walker[] = [];

  const pickTarget = (w: Walker) => {
    const bx = Math.min(viewHalfX - 2, W / 2 - 8);
    const bz = Math.min(viewHalfZ - 2, D / 2 - 8);
    for (let i = 0; i < 30; i++) {
      const x = rng.range(-bx, bx);
      const z = rng.range(-bz, bz);
      if (isFree(x, z, 1.5)) {
        w.tx = x;
        w.tz = z;
        return;
      }
    }
  };

  const spawn = (fig: Figure, speed: number, stride: number, kind: 'snow' | 'paw'): Walker => {
    const w: Walker = { fig, x: 0, z: 0, hx: 0, hz: 1, tx: 0, tz: 0, speed, stride, phase: 0, steps: 0, pause: 0, stuck: 0, kind };
    pickTarget(w);
    w.x = w.tx;
    w.z = w.tz;
    pickTarget(w);
    scene.add(fig.group);
    walkers.push(w);
    return w;
  };
  spawn(makeFigure(rng), 2.1, 0.62, 'snow');
  spawn(makeFigure(rng), 1.8, 0.6, 'snow');
  spawn(makeDog(rng), 4.2, 0.42, 'paw');
  {
    const w = spawn(makeFigure(rng), 1.5, 0.6, 'snow');
    const g = makeSled(rng);
    const rope = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineBasicMaterial({ color: 0x3a2c2c }),
    );
    rope.frustumCulled = false;
    scene.add(g, rope);
    w.sled = { g, x: w.x, z: w.z - 2.4, rope };
  }

  const updateWalker = (w: Walker, dt: number) => {
    const swing = (a: number) => {
      for (const l of w.fig.swingA) l.rotation.x = a;
      for (const l of w.fig.swingB) l.rotation.x = -a;
    };
    if (w.pause > 0) {
      w.pause -= dt;
      swing(0);
      if (w.pause <= 0) pickTarget(w);
    } else {
      let dx = w.tx - w.x;
      let dz = w.tz - w.z;
      const dist = Math.hypot(dx, dz);
      w.stuck += dt;
      if (dist < 0.6 || w.stuck > 25) {
        w.stuck = 0;
        w.pause = w.kind === 'paw' ? rng.range(0.3, 2) : rng.range(1.5, 6);
      } else {
        dx /= dist;
        dz /= dist;
        // Steering: aim at the target, get pushed away by anything close, and
        // slide sideways around it rather than stopping dead.
        let sx = dx;
        let sz = dz;
        for (const o of obstacles) {
          const ox = (w.x - o.x) / (o.rx + 0.7);
          const oz = (w.z - o.z) / (o.rz + 0.7);
          const nd = Math.hypot(ox, oz);
          if (nd > 1.6 || nd < 0.001) continue;
          const push = Math.min(1.6, (1.6 - nd) / 0.6) * 1.5;
          const nx = ox / nd;
          const nz = oz / nd;
          const side = dx * nz - dz * nx > 0 ? 1 : -1;
          sx += nx * push + nz * side * push * 0.6;
          sz += nz * push - nx * side * push * 0.6;
        }
        const sl = Math.hypot(sx, sz) || 1;
        const turn = Math.min(1, dt * 5);
        w.hx = lerp(w.hx, sx / sl, turn);
        w.hz = lerp(w.hz, sz / sl, turn);
        const hl = Math.hypot(w.hx, w.hz) || 1;
        w.hx /= hl;
        w.hz /= hl;
        w.x += w.hx * w.speed * dt;
        w.z += w.hz * w.speed * dt;
        w.phase += ((w.speed * dt) / w.stride) * Math.PI;
        swing(Math.sin(w.phase) * 0.7);
        // One footprint per half-cycle, alternating left and right of the path.
        const steps = Math.floor(w.phase / Math.PI);
        if (steps !== w.steps) {
          w.steps = steps;
          const side = steps % 2 ? 0.19 : -0.19;
          stamp(w.x + w.hz * side, w.z - w.hx * side, w.kind === 'paw' ? 0.55 : 0.95);
          handle.onStep?.(clamp(w.x / viewHalfX, -1, 1), w.kind);
        }
      }
    }
    w.fig.group.position.set(snapX(w.x), 0, snapZ(w.z));
    w.fig.group.rotation.y = Math.atan2(w.hx, w.hz);

    if (w.sled) {
      const s = w.sled;
      let dx = w.x - s.x;
      let dz = w.z - s.z;
      const d = Math.hypot(dx, dz) || 1;
      dx /= d;
      dz /= d;
      if (d > 2.4) {
        // The sled is dragged: it only moves when the rope is taut.
        s.x = w.x - dx * 2.4;
        s.z = w.z - dz * 2.4;
        stamp(s.x + dz * 0.32, s.z - dx * 0.32, 0.8);
        stamp(s.x - dz * 0.32, s.z + dx * 0.32, 0.8);
      }
      s.g.position.set(snapX(s.x), 0, snapZ(s.z));
      s.g.rotation.y = Math.atan2(dx, dz);
      const p = s.rope.geometry.getAttribute('position') as THREE.BufferAttribute;
      p.setXYZ(0, snapX(w.x), 1.05, snapZ(w.z));
      p.setXYZ(1, snapX(s.x + dx * 0.7), 0.25, snapZ(s.z + dz * 0.7));
      p.needsUpdate = true;
    }
  };

  // The skater traces a slowly breathing figure-eight on the pond.
  const skater = makeFigure(rng);
  scene.add(skater.group);
  let skateU = rng.range(0, 6.28);
  const skatePos = (u: number) => {
    const breathe = 0.82 + 0.18 * Math.sin(u * 0.137);
    return {
      x: pond.x + Math.sin(u) * pond.rx * 0.6 * breathe,
      z: pond.z + Math.sin(2 * u + 0.4) * pond.rz * 0.42 * breathe,
    };
  };

  // ---- Per-frame update -------------------------------------------------------
  const cycle = opts.cycle ?? 360;
  let groundClock = 0;
  const sunDir = new THREE.Vector3();
  const tmpC = new THREE.Color();

  function applyLight(p: number, t: number) {
    let i = 0;
    while (i < KEYS.length - 2 && p >= KEYS[i + 1].t) i++;
    const a = KEYS[i];
    const b = KEYS[i + 1];
    const f = smoothstep(a.t, b.t, p);
    const el = lerp(a.el, b.el, f) * DEG;
    const az = lerp(a.az, b.az, f) * DEG;
    sunDir.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
    sun.position.copy(sunDir).multiplyScalar(160);
    // Lambert shading divides by pi, and flat ground only catches sin(elevation)
    // of the light, so scale up to land on the colour the key asks for.
    const k = Math.PI / Math.max(Math.sin(el), 0.35);
    sun.color.setRGB(lerp(a.sun[0], b.sun[0], f) * k, lerp(a.sun[1], b.sun[1], f) * k, lerp(a.sun[2], b.sun[2], f) * k);
    ambient.color.setRGB(
      lerp(a.amb[0], b.amb[0], f) * Math.PI,
      lerp(a.amb[1], b.amb[1], f) * Math.PI,
      lerp(a.amb[2], b.amb[2], f) * Math.PI,
    );
    const night = lerp(a.night, b.night, f);
    handle.night = night;
    for (const l of lamps) l.intensity = l.userData.power * smoothstep(0.1, 0.8, night);
    for (const g of glows) {
      let v = lerp(g.day, 1, night);
      if (g.blink) v *= Math.sin(t * g.blink[0] + g.blink[1]) > -0.3 ? 1 : 0.3;
      g.mat.color.copy(g.color).multiplyScalar(v);
    }
    const fl = lerp(1, 0.5, night);
    for (const s of flakeSets) s.m.color.setRGB(fl, fl, fl * 1.05);
    tmpC.setRGB(lerp(0.62, 0.2, night), lerp(0.6, 0.2, night), lerp(0.7, 0.3, night));
  }

  function update(dt: number, t: number) {
    const p = opts.time !== undefined ? opts.time : (t / cycle) % 1;
    applyLight(p, t);

    // Wind: slow noise gives calm spells and gusts.
    const gust = smoothstep(0.25, 0.8, noise(t * 0.07, 3.3)) * 0.8 + noise(t * 0.5, 9.1) * 0.2;
    handle.gust = gust;
    const windX = 0.8 + gust * 6;

    for (const w of walkers) updateWalker(w, dt);

    skateU += dt * 0.42;
    const sp = skatePos(skateU);
    const sn = skatePos(skateU + 0.02);
    stamp(sp.x, sp.z, 0.9);
    skater.group.position.set(snapX(sp.x), 0, snapZ(sp.z));
    skater.group.rotation.y = Math.atan2(sn.x - sp.x, sn.z - sp.z);
    const glide = Math.sin(skateU * 5) * 0.45;
    for (const l of skater.swingA) l.rotation.x = glide;
    for (const l of skater.swingB) l.rotation.x = -glide;

    groundClock += dt;
    if (groundClock > 0.2) {
      if (tracksActive) tickGround(groundClock);
      groundClock = 0;
    }

    const bx = viewHalfX + 10;
    for (const s of flakeSets) {
      for (let i = 0; i < s.n; i++) {
        const j = i * 3;
        s.pos[j] += (windX * (0.7 + (i % 5) * 0.12) + Math.sin(t * 1.3 + s.vel[i * 2 + 1]) * 0.8) * dt;
        s.pos[j + 1] -= s.vel[i * 2] * dt;
        if (s.pos[j + 1] < 0) {
          s.pos[j] = s.fr.range(-bx, bx);
          s.pos[j + 1] = 26;
          s.pos[j + 2] = s.fr.range(-viewHalfZ - 5, viewHalfZ + 20);
        } else if (s.pos[j] > bx) {
          s.pos[j] -= bx * 2;
        }
      }
      s.g.attributes.position.needsUpdate = true;
    }

    for (let i = 0; i < SMOKE; i++) {
      smokeLife[i] += dt / 6;
      if (smokeLife[i] > 1) smokeLife[i] -= 1;
      const l = smokeLife[i];
      smokePos[i * 3] = chimneyTop.x + windX * l * l * 2.2 + Math.sin(l * 9 + smokeSeed[i]) * 0.35 * l;
      smokePos[i * 3 + 1] = chimneyTop.y + l * 5.5;
      smokePos[i * 3 + 2] = chimneyTop.z + Math.cos(l * 7 + smokeSeed[i]) * 0.35 * l;
      smokeCol[i * 4] = tmpC.r;
      smokeCol[i * 4 + 1] = tmpC.g;
      smokeCol[i * 4 + 2] = tmpC.b;
      smokeCol[i * 4 + 3] = (1 - l) * 0.75;
    }
    smokeG.attributes.position.needsUpdate = true;
    smokeG.attributes.color.needsUpdate = true;
  }

  return handle;
}
