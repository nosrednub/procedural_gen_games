// The painted cabin kept on the car when the child's head moves (head.ts).
//
// The cabin is one painting, shown for the eye at rest (car.camera). When the head leans or turns,
// the world and the arm are rendered from the moved eye (car.view); the painting has to move the
// way the car's own surfaces would. So every point of the painting is given a place in the car
// (paintedAt): along the rest eye's ray through it, at the distance of the surface the painting
// shows there (cabin-geom.ts's box, seen from the painting's own eye: the side window's plane, the
// front seat and headrest, the windscreen, the dash, the roof, the floor). A fine grid
// of those points is drawn through the moved eye, each carrying where it is in the painting (its
// rest-camera position, divided per pixel, so the lookup is exact). The finishing pass (compose.ts)
// then reads the painting, the glass's drops and fog, and the window's shapes at that spot instead
// of at the pixel's own: everything painted moves as the car's surfaces do (a turn of the head
// exactly, a lean by each surface's own distance), and the arm, the doodles on the glass and the
// world beyond stay where they belong.
//
// The side window, the door and the pillars lie on the arm's own window plane (hand3d.ts WIN_Z):
// there the lock is exact at any lean. The front seat, headrest, dash and windscreen are each a
// flat face at their own depth: the painting stretches a little across the step between a near
// face and a far one (a few px at a few cm of lean), mostly over the open windows, where it doesn't
// show. Where the head moves past the painting's edge the edge's own pixels are drawn on.
import * as THREE from 'three';
import { B, DINO, WINDOW_Z, SEAT, HEAD, WS, DASH, ROOF_Y, PAINT_EYE } from './cabin-geom';
import { PAD } from './paint';

/**
 * The grid (reference px per cell) and how far past the picture's edges it reaches (fraction of the
 * picture): past the wide painting's sides and top (paint.ts PAD), and only a little below the
 * picture, where the lower cabin is 3D (cabin-lower.ts: a pixel off the grid is below the painting).
 */
const CELL = 6;
const MX = PAD.x / 1344 + 0.04;
const MY_TOP = PAD.top / 756 + 0.1;
const MY_BOT = 0.08;

const VERT = /* glsl */ `
  uniform mat4 restVP;
  varying vec4 vRest;
  void main() {
    vRest = restVP * vec4(position, 1.0);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const FRAG = /* glsl */ `
  varying vec4 vRest;
  void main() {
    // (The rest camera's clip position, divided here: exact anywhere on a flat face.)
    vec2 ndc = vRest.xy / vRest.w;
    gl_FragColor = vec4(ndc * 0.5 + 0.5, 0.0, 1.0);
  }`;

/** Which face cabinDepth last met: the right side (window, door, pillars) or another. */
let sideHit = false;
/** Whether a point (across, up) is on a seat's pad, its two top corners rounded by r, and a centimetre or so round it. */
const inPad = (z: number, y: number, zi: number, zo: number, top: number, r: number): boolean => {
  const m = 0.012;
  if (z < zi - m || z > zo + m || y > top + m) return false;
  if (y < top - r) return true;
  const c = z < zi + r ? zi + r : z > zo - r ? zo - r : z;
  return Math.hypot(z - c, y - (top - r)) < r + m;
};
/** How far along a ray from `o` (car space) the painted cabin's surface is: the nearest face it meets. */
export function cabinDepth(o: THREE.Vector3, u: THREE.Vector3): number {
  let best = 4;
  sideHit = false;
  const take = (t: number, side = false) => {
    if (t > 0.02 && t < best) (best = t), (sideHit = side);
  };
  // The right side (window, door, pillars): the arm's window plane.
  if (u.z > 1e-4) take((WINDOW_Z - o.z) / u.z, true);
  // The left side, far across.
  if (u.z < -1e-4) take((-WINDOW_Z - o.z) / u.z);
  // Roof and floor.
  if (u.y > 1e-4) take((ROOF_Y - o.y) / u.y);
  if (u.y < -1e-4) take((0.25 - o.y) / u.y);
  // The front seats' backs (reclined: x grows going down), and their headrests above them: the
  // passenger's and its mirror, the driver's. (`z` here is out from the car's middle.)
  for (let side = 1; side >= -1; side -= 2) {
    // x = x0 + (top - y) recline, on the ray: o.x + t u.x = x0 + (top - o.y - t u.y) recline
    const den = u.x + u.y * SEAT.recline;
    if (Math.abs(den) > 1e-4) {
      const t = (SEAT.x0 + (SEAT.top - o.y) * SEAT.recline - o.x) / den;
      const y = o.y + t * u.y;
      const z = (o.z + t * u.z) * side;
      // (The dinosaur on the passenger's outer shoulder moves with the seat it stands on.)
      if (inPad(z, y, SEAT.zi, SEAT.zo, SEAT.top + 0.035, SEAT.r) || (side > 0 && y < SEAT.top + 0.095 && Math.abs(z - DINO.z) < 0.045)) take(t);
    }
    if (Math.abs(u.x) > 1e-4) {
      const t = (HEAD.x0 - o.x) / u.x;
      const y = o.y + t * u.y;
      const z = (o.z + t * u.z) * side;
      if (y > HEAD.bot - 0.05 && inPad(z, y, HEAD.zi, HEAD.zo, HEAD.top + 0.012, HEAD.r)) take(t);
    }
  }
  // The windscreen (leaning back from its foot on the dash to the header) and the dash below it.
  {
    const k = (WS.footX - WS.headX) / (WS.headY - WS.footY);
    // x = headX + (headY - y) k
    const den = u.x + u.y * k;
    if (Math.abs(den) > 1e-4) {
      const t = (WS.headX + (WS.headY - o.y) * k - o.x) / den;
      if (o.y + t * u.y > DASH.topY) take(t);
    }
    if (u.y < -1e-4) {
      const t = (DASH.topY - o.y) / u.y;
      const x = o.x + t * u.x;
      if (x > DASH.lipX && x < WS.footX + 0.1) take(t);
    }
    if (u.x > 1e-4) {
      const t = (DASH.lipX - o.x) / u.x;
      if (o.y + t * u.y < DASH.topY) take(t);
    }
  }
  return best;
}

const PE = new THREE.Vector3(...PAINT_EYE);
/** The B-pillar's forward edge as the painting's eye sees it against the glass's plane (its trim, and the belt on it, stand in from the glass). */
const PILLAR_X = PE.x + ((B.front + 0.015 - PE.x) * (WINDOW_Z - PE.z)) / (WINDOW_Z - B.trim - PE.z);
/**
 * Where in the car the painting shows, along the rest eye's ray `u` from `o` (the rest eye): the
 * face is the one the painting's own eye (cabin-geom.ts, sat back in the seat) sees that way, at the
 * distance it sees it, so a painted seat or dash moves by its own distance as the head moves. The
 * right side, back from the B-pillar's forward edge, is the rest eye's ray on the window plane itself,
 * as the arm (hand3d.ts) measures it, so the window, the door, the doodles and the arm's crossing
 * agree exactly. (The front door and the windscreen pillar go with the dash they join: the step from
 * the one to the other is at the pillar's edge, where the eye sees past it anyway.)
 */
export function paintedAt(o: THREE.Vector3, u: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const t = cabinDepth(PE, u);
  if (sideHit && u.z > 1e-4 && PE.x + u.x * t < PILLAR_X) return out.copy(o).addScaledVector(u, (WINDOW_Z - o.z) / u.z);
  return out.copy(o).addScaledVector(u, t);
}

/** The rest eye's ray through a point of the painting (reference coordinates; may be off it). */
export function restRay(rest: THREE.PerspectiveCamera, projInv: THREE.Matrix4, x: number, y: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set((x / 1344) * 2 - 1, 1 - (y / 756) * 2, 0.5).applyMatrix4(projInv).applyMatrix4(rest.matrix).sub(rest.position).normalize();
}

export class ViewWarp {
  /** Where each pixel of the moved view finds the painting (full-picture uv in rg; a = 1 where drawn). */
  target: THREE.WebGLRenderTarget;
  private scene = new THREE.Scene();
  private mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  private built = '';
  private cam = new THREE.PerspectiveCamera();
  private m4 = new THREE.Matrix4();
  private cc = new THREE.Color();

  constructor() {
    this.target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
    this.target.texture.generateMipmaps = false;
    this.mat = new THREE.ShaderMaterial({ uniforms: { restVP: { value: new THREE.Matrix4() } }, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.matrixWorldAutoUpdate = false;
    this.scene.add(this.mesh);
  }

  private cvO = new THREE.Vector3();
  private cvU = new THREE.Vector3();
  private cvX = new THREE.Vector3();
  private cvInv = new THREE.Matrix4();
  /**
   * Whether the painting covers the whole of `view`'s picture, so nothing below or beside it (the lower
   * cabin, cabin-lower.ts) can show: the painting's edge (its wide canvas PAD past the sides and the top,
   * and `bottom`, reference px, below) carried onto the car as the warp does and seen through `view`
   * lies all the way round outside the picture, by a margin. (The painting's edge is one closed line
   * round the picture's middle: if none of it is in the picture, the painting covers the picture.)
   * Called with the crop's view offset on `view`, as the frame is drawn.
   */
  covers(rest: THREE.PerspectiveCamera, view: THREE.PerspectiveCamera, body: THREE.Object3D, bottom: number): boolean {
    rest.updateMatrix();
    const inv = this.cvInv.copy(rest.projectionMatrix).invert();
    const o = this.cvO.copy(rest.position);
    const x0 = -PAD.x, x1 = 1344 + PAD.x, y0 = -PAD.top, y1 = bottom;
    const N = 32;
    const M = 1.03;
    for (let e = 0; e < 4; e++)
      for (let i = 0; i <= N; i++) {
        const f = i / N;
        const x = e === 0 ? x0 + (x1 - x0) * f : e === 1 ? x1 : e === 2 ? x1 - (x1 - x0) * f : x0;
        const y = e === 0 ? y1 : e === 1 ? y1 - (y1 - y0) * f : e === 2 ? y0 : y0 + (y1 - y0) * f;
        const X = paintedAt(o, restRay(rest, inv, x, y, this.cvU), this.cvX).applyMatrix4(body.matrixWorld);
        // (Behind the eye: can't be told this way, so not covered.)
        X.applyMatrix4(view.matrixWorldInverse);
        if (X.z > -view.near) return false;
        X.applyMatrix4(view.projectionMatrix);
        if (Math.abs(X.x) < M && Math.abs(X.y) < M) return false;
      }
    return true;
  }

  setSize(w: number, h: number): void {
    this.target.setSize(w, h);
  }

  /** The grid of painted points in the car, for the rest camera (rebuilt when its shape changes). */
  private build(rest: THREE.PerspectiveCamera): void {
    const key = `${rest.fov.toFixed(4)}:${rest.aspect.toFixed(4)}:${rest.position.toArray().join()}:${rest.quaternion.toArray().join()}`;
    if (key === this.built) return;
    this.built = key;
    rest.updateMatrix();
    rest.updateProjectionMatrix();
    const nx = Math.ceil((1344 * (1 + 2 * MX)) / CELL);
    const ny = Math.ceil((756 * (1 + MY_TOP + MY_BOT)) / CELL);
    const pos = new Float32Array((nx + 1) * (ny + 1) * 3);
    const o = rest.position.clone();
    const u = new THREE.Vector3();
    const X = new THREE.Vector3();
    const projInv = new THREE.Matrix4().copy(rest.projectionMatrix).invert();
    let k = 0;
    for (let j = 0; j <= ny; j++) {
      const v = -MY_TOP + (j / ny) * (1 + MY_TOP + MY_BOT); // 0 top .. 1 bottom
      for (let i = 0; i <= nx; i++) {
        const s = -MX + (i / nx) * (1 + 2 * MX);
        paintedAt(o, restRay(rest, projInv, s * 1344, v * 756, u), X);
        pos[k++] = X.x;
        pos[k++] = X.y;
        pos[k++] = X.z;
      }
    }
    const idx: number[] = [];
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i;
        idx.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
  }

  /**
   * Draw where the painting is for the moved eye. `rest` is the camera the painting was drawn for (no
   * view offset), `view` the moved one (with the crop's view offset, as the world is drawn), both in
   * the car's body; `body` that body.
   */
  render(renderer: THREE.WebGLRenderer, rest: THREE.PerspectiveCamera, view: THREE.PerspectiveCamera, body: THREE.Object3D): void {
    this.build(rest);
    this.mesh.matrixWorld.copy(body.matrixWorld);
    // Car space → the rest camera's clip space (the whole picture's projection, without the crop).
    const c = this.cam;
    c.fov = rest.fov;
    c.aspect = rest.aspect;
    c.near = rest.near;
    c.far = rest.far;
    c.updateProjectionMatrix();
    rest.updateMatrix();
    this.mat.uniforms.restVP.value.multiplyMatrices(c.projectionMatrix, this.m4.copy(rest.matrix).invert());
    const keep = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    const cc = renderer.getClearColor(this.cc);
    const ca = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, false);
    renderer.render(this.scene, view);
    renderer.setClearColor(cc, ca);
    renderer.setRenderTarget(keep);
  }
}
