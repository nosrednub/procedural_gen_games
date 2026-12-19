// The frame: the world rendered at the picture's resolution, the painted car and
// hand laid over it (windows open), then one finishing pass: the light inside the
// car for the time of day, a warm grade, and a fine ordered dither with stepped
// colour, the pixel-art finish.
import * as THREE from 'three';

const FRAG = /* glsl */ `
  uniform sampler2D world;
  uniform sampler2D over;
  uniform vec3 tint;
  uniform float levels;
  uniform float warm;
  varying vec2 vUv;
  vec3 toSRGB(vec3 c) {
    c = clamp(c, 0.0, 1.0);
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
  }
  float bayer4(vec2 p) {
    int i = int(mod(p.y, 4.0)) * 4 + int(mod(p.x, 4.0));
    float m[16] = float[16](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
    return (m[i] + 0.5) / 16.0;
  }
  void main() {
    vec3 w = toSRGB(texture2D(world, vUv).rgb);
    // Outside: a touch of warmth and lifted shadows, like low golden light through haze.
    w = mix(w, w * vec3(1.06, 1.0, 0.9) + vec3(0.02, 0.012, 0.0), warm);
    vec4 o = texture2D(over, vUv);
    vec3 c = mix(w, o.rgb * tint, o.a);
    c = floor(c * levels + 0.5 + (bayer4(gl_FragCoord.xy) - 0.5) * 0.9) / levels;
    gl_FragColor = vec4(c, 1.0);
  }`;

export class Compose {
  readonly target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  readonly overlay = document.createElement('canvas');
  readonly octx: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private quadScene = new THREE.Scene();
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  readonly u = {
    world: { value: this.target.texture as THREE.Texture },
    over: { value: null as THREE.Texture | null },
    tint: { value: new THREE.Color(1, 1, 1) },
    levels: { value: 44 },
    warm: { value: 0.3 },
  };

  constructor(private renderer: THREE.WebGLRenderer) {
    this.octx = this.overlay.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(this.overlay);
    this.tex.colorSpace = THREE.NoColorSpace;
    this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter;
    this.tex.generateMipmaps = false;
    this.tex.flipY = true;
    this.u.over.value = this.tex;
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: FRAG,
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    quad.frustumCulled = false;
    this.quadScene.add(quad);
  }

  setSize(w: number, h: number, cssW: number, cssH: number): void {
    this.renderer.setSize(w, h, false);
    const c = this.renderer.domElement;
    c.style.width = `${cssW}px`;
    c.style.height = `${cssH}px`;
    this.target.setSize(w, h);
    this.overlay.width = w;
    this.overlay.height = h;
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    this.tex.needsUpdate = true;
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.quadScene, this.quadCam);
  }
}
