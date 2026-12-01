// The pixel-art pipeline: render the scene into a small off-screen image, then
// draw that image to a canvas of the same small size with a limited palette
// and ordered dithering. CSS scales the canvas up by a whole number with
// `image-rendering: pixelated`, so every pixel stays a crisp square.
import * as THREE from 'three';

const FRAG = /* glsl */ `
  uniform sampler2D tex;
  uniform float levels;
  uniform float dither;
  varying vec2 vUv;

  // Linear light to sRGB (we skip three's own colour chunks).
  vec3 toSRGB(vec3 c) {
    c = clamp(c, 0.0, 1.0);
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
  }

  // 4x4 Bayer matrix: a fixed pattern of thresholds that fakes in-between shades.
  float bayer4(vec2 p) {
    int i = int(mod(p.y, 4.0)) * 4 + int(mod(p.x, 4.0));
    float m[16] = float[16](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
    return (m[i] + 0.5) / 16.0;
  }

  void main() {
    vec3 c = toSRGB(texture2D(tex, vUv).rgb);
    c = floor(c * levels + 0.5 + (bayer4(gl_FragCoord.xy) - 0.5) * dither) / levels;
    gl_FragColor = vec4(c, 1.0);
  }`;

export class PixelPass {
  private target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
  private quadScene = new THREE.Scene();
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor(private renderer: THREE.WebGLRenderer, dither = 1, levels = 24) {
    const mat = new THREE.ShaderMaterial({
      uniforms: { tex: { value: this.target.texture }, levels: { value: levels }, dither: { value: dither } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: FRAG,
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    quad.frustumCulled = false;
    this.quadScene.add(quad);
  }

  setSize(lowW: number, lowH: number, scale: number): void {
    this.renderer.setSize(lowW, lowH, false);
    const c = this.renderer.domElement;
    c.style.width = `${lowW * scale}px`;
    c.style.height = `${lowH * scale}px`;
    this.target.setSize(lowW, lowH);
  }

  /**
   * Draw several small scenes into one frame, each in its own box of the low-res
   * image (x, y from the top-left, in low-res pixels), on a `frame` colour. Used
   * by the gallery: every box shares the same pixel grid, palette and dither.
   */
  renderCells(cells: { scene: THREE.Scene; camera: THREE.Camera; x: number; y: number; w: number; h: number }[], frame: number): void {
    const r = this.renderer;
    const t = this.target;
    r.setRenderTarget(t);
    r.setScissorTest(false);
    r.setClearColor(frame, 1);
    r.clear();
    r.setScissorTest(true);
    for (const c of cells) {
      // WebGL's origin is bottom-left; ours is top-left. The box is set on the
      // render target itself: the shadow pass re-binds the target, which would
      // otherwise restore its full viewport and switch the scissor off.
      const y = t.height - c.y - c.h;
      t.viewport.set(c.x, y, c.w, c.h);
      t.scissor.set(c.x, y, c.w, c.h);
      t.scissorTest = true;
      r.setRenderTarget(t);
      r.render(c.scene, c.camera);
    }
    t.scissorTest = false;
    t.viewport.set(0, 0, t.width, t.height);
    t.scissor.set(0, 0, t.width, t.height);
    r.setScissorTest(false);
    r.setRenderTarget(null);
    r.render(this.quadScene, this.quadCam);
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.quadScene, this.quadCam);
  }
}
