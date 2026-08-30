import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Theme } from '../themes/types';
import type { BuiltCode } from './build';

export type ViewMode = 'studio' | 'top';

/** Where the camera sits, and how much the sculpture is moving, at a given
 *  point along the export/preview flythrough. */
export interface CinematicState {
  polar: number;
  azimuth: number;
  motion: number;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (t: number) => t * t * (3 - 2 * t);

/**
 * A camera move that starts flat on the code (the scannable frame), tilts up
 * into the sculpture, orbits once, and settles back flat — so any loop both
 * begins and ends on a readable QR.
 */
export function cinematicState(u: number): CinematicState {
  const hold = 0.1;
  const rise = 0.18;
  const topPolar = 0.0005;
  const tilt = THREE.MathUtils.degToRad(58);
  let polar: number;
  let motion: number;
  if (u < hold) {
    polar = topPolar;
    motion = 0;
  } else if (u < hold + rise) {
    const t = smooth((u - hold) / rise);
    polar = THREE.MathUtils.lerp(topPolar, tilt, t);
    motion = t;
  } else if (u < 1 - hold - rise) {
    polar = tilt;
    motion = 1;
  } else if (u < 1 - hold) {
    const t = smooth((u - (1 - hold - rise)) / rise);
    polar = THREE.MathUtils.lerp(tilt, topPolar, t);
    motion = 1 - t;
  } else {
    polar = topPolar;
    motion = 0;
  }
  const spin = clamp01((u - hold) / Math.max(0.0001, 1 - hold * 2));
  return { polar, azimuth: Math.PI / 4 + spin * Math.PI * 2, motion };
}

export class Viewer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(34, 1, 0.1, 400);
  readonly topCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400);
  /** Used for offline frames so exporting never moves the user's camera. */
  private exportCamera = new THREE.PerspectiveCamera(34, 1, 0.1, 400);
  readonly controls: OrbitControls;

  private code: BuiltCode | null = null;
  private theme: Theme | null = null;
  private hemi: THREE.HemisphereLight;
  private key: THREE.DirectionalLight;
  private fill: THREE.DirectionalLight;
  private ambient: THREE.AmbientLight;
  private timer = new THREE.Timer();
  private raf = 0;
  private introStart = 0;
  private mode: ViewMode = 'studio';
  private motion = 1;
  private motionTarget = 1;
  private time = 0;
  private extent = 30;

  /** Set false while exporting so the live loop doesn't fight the encoder. */
  paused = false;
  /** Global animation speed multiplier from the UI. */
  speed = 1;
  private userFramed = false;
  /**
   * Render configurations whose shaders are known to be linked. Studio frames
   * and scanning frames use different programs (shadows on vs off), and a draw
   * issued while a program is still linking silently drops that geometry — so
   * every offline capture waits for its own configuration to be ready.
   */
  private warmed = new Set<string>();

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      // Captures go through an offscreen target, so the canvas never has to
      // hold onto its drawing buffer.
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.ambient = new THREE.AmbientLight(0xffffff, 0.55);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0xcfd6df, 0.7);
    this.key = new THREE.DirectionalLight(0xffffff, 2.1);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.bias = -0.0006;
    this.key.shadow.normalBias = 0.02;
    this.fill = new THREE.DirectionalLight(0xffffff, 0.5);
    this.scene.add(this.ambient, this.hemi, this.key, this.key.target, this.fill);

    this.topCamera.up.set(0, 0, -1);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.minPolarAngle = 0;
    this.controls.maxPolarAngle = THREE.MathUtils.degToRad(88);
    this.controls.rotateSpeed = 0.8;
    // Once someone has orbited by hand, resizing must not yank the camera back.
    this.controls.addEventListener('start', () => {
      this.userFramed = true;
    });
  }

  setCode(code: BuiltCode, theme: Theme) {
    if (this.code) {
      this.scene.remove(this.code.group);
      this.code.dispose();
    }
    this.code = code;
    this.theme = theme;
    this.scene.add(code.group);
    this.scene.background = new THREE.Color(theme.palette.background);
    this.hemi.groundColor = new THREE.Color(theme.palette.ground);
    this.extent = code.extent;

    const d = code.extent;
    this.key.position.set(d * 0.55, d * 1.15, d * 0.42);
    this.key.target.position.set(0, 0, 0);
    const s = d * 0.78;
    const cam = this.key.shadow.camera;
    cam.left = -s;
    cam.right = s;
    cam.top = s;
    cam.bottom = -s;
    cam.near = 0.5;
    cam.far = d * 3.5;
    cam.updateProjectionMatrix();
    this.fill.position.set(-d * 0.6, d * 0.5, -d * 0.5);

    this.warmed.clear();
    this.frame();
    this.introStart = this.timer.getElapsed();
    this.code.animator.update(0, 0, 0);
  }

  /** Distance that keeps the whole plate in frame. */
  private fitDistance(forAspect?: number): number {
    const fov = THREE.MathUtils.degToRad(this.camera.fov);
    const aspect = Math.max(0.35, forAspect ?? this.camera.aspect);
    const radius = this.extent * 0.72;
    const vertical = radius / Math.tan(fov / 2);
    const horizontal = radius / (Math.tan(fov / 2) * aspect);
    return Math.max(vertical, horizontal) * 1.02;
  }

  frame() {
    this.userFramed = false;
    const dist = this.fitDistance();
    const s = cinematicState(0.45);
    this.setCameraOrbit(s.azimuth, this.mode === 'top' ? 0.0005 : s.polar, dist);
    this.controls.target.set(0, this.code ? this.code.height * 0.2 : 0, 0);
    this.controls.minDistance = dist * 0.35;
    this.controls.maxDistance = dist * 2.4;
    this.controls.update();
  }

  private placeOrbit(camera: THREE.PerspectiveCamera, azimuth: number, polar: number, distance: number) {
    const p = Math.max(0.0005, polar);
    camera.position.set(
      distance * Math.sin(p) * Math.sin(azimuth),
      distance * Math.cos(p),
      distance * Math.sin(p) * Math.cos(azimuth),
    );
    camera.lookAt(0, this.code ? this.code.height * 0.2 : 0, 0);
  }

  private setCameraOrbit(azimuth: number, polar: number, distance: number) {
    this.placeOrbit(this.camera, azimuth, polar, distance);
  }

  setMode(mode: ViewMode) {
    this.mode = mode;
    this.motionTarget = mode === 'top' ? 0 : 1;
    this.controls.enabled = mode === 'studio';
    this.applyScanLighting(mode === 'top');
    if (mode === 'studio') this.frame();
  }

  getMode(): ViewMode {
    return this.mode;
  }

  /** Flat, shadowless lighting so a top-down read is pure module colour. */
  private applyScanLighting(scan: boolean) {
    // Scanning wants flat, shadowless light with the plate pushed to white and
    // the modules left dark — contrast is the only thing a decoder sees.
    this.renderer.shadowMap.enabled = !scan;
    this.key.castShadow = !scan;
    this.key.intensity = scan ? 0 : 2.1;
    this.fill.intensity = scan ? 0 : 0.5;
    this.hemi.intensity = scan ? 0.25 : 0.7;
    this.ambient.intensity = scan ? 2 : 0.55;
    if (this.theme) {
      this.scene.background = new THREE.Color(
        scan ? this.theme.palette.ground : this.theme.palette.background,
      );
    }
  }

  private sizeTopCamera(aspect: number) {
    const half = (this.extent / 2) * 1.001;
    const halfW = aspect >= 1 ? half * aspect : half;
    const halfH = aspect >= 1 ? half : half / aspect;
    this.topCamera.left = -halfW;
    this.topCamera.right = halfW;
    this.topCamera.top = halfH;
    this.topCamera.bottom = -halfH;
    this.topCamera.near = 0.1;
    this.topCamera.far = this.extent * 6;
    this.topCamera.position.set(0, this.extent * 2, 0);
    this.topCamera.lookAt(0, 0, 0);
    this.topCamera.updateProjectionMatrix();
  }

  resize() {
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.sizeTopCamera(w / h);
    if (this.userFramed) {
      this.controls.update();
    } else {
      this.frame();
    }
  }

  start() {
    const tick = () => {
      this.raf = requestAnimationFrame(tick);
      if (this.paused) return;
      this.timer.update();
      const dt = Math.min(0.05, this.timer.getDelta());
      this.time += dt * this.speed;
      this.motion += (this.motionTarget - this.motion) * Math.min(1, dt * 5);
      const intro = clamp01((this.timer.getElapsed() - this.introStart) / 1.1);
      this.code?.animator.update(this.time, this.motion, intro);
      if (this.mode === 'studio') this.controls.update();
      this.renderer.render(this.scene, this.mode === 'top' ? this.topCamera : this.camera);
    };
    cancelAnimationFrame(this.raf);
    tick();
  }

  stop() {
    cancelAnimationFrame(this.raf);
  }

  /** Offscreen target used by every export, sized on demand. */
  private target: THREE.WebGLRenderTarget | null = null;

  private ensureTarget(width: number, height: number): THREE.WebGLRenderTarget {
    if (!this.target) {
      this.target = new THREE.WebGLRenderTarget(width, height, {
        depthBuffer: true,
        stencilBuffer: false,
      });
      this.target.texture.colorSpace = THREE.SRGBColorSpace;
      this.target.texture.minFilter = THREE.LinearFilter;
      this.target.texture.magFilter = THREE.LinearFilter;
    } else if (this.target.width !== width || this.target.height !== height) {
      this.target.setSize(width, height);
    }
    return this.target;
  }

  /**
   * Render one deterministic frame at an arbitrary resolution — used by every
   * exporter. `u` walks the cinematic path; `top` forces the scanning view.
   *
   * Frames go through an offscreen target rather than the on-screen canvas:
   * the live view never flickers, the size is exact, and the depth buffer is
   * ours alone.
   */
  async renderFrame(opts: {
    width: number;
    height: number;
    time?: number;
    u?: number;
    top?: boolean;
    motion?: number;
  }): Promise<HTMLCanvasElement> {
    const width = Math.max(2, Math.round(opts.width));
    const height = Math.max(2, Math.round(opts.height));
    const wasPaused = this.paused;
    this.paused = true;
    const prevShadow = this.renderer.shadowMap.enabled;

    const top = opts.top ?? false;
    this.applyScanLighting(top);
    const time = opts.time ?? this.time;
    let camera: THREE.Camera;
    let motion: number;
    if (top) {
      this.sizeTopCamera(width / height);
      camera = this.topCamera;
      motion = opts.motion ?? 0;
    } else {
      const state = cinematicState(opts.u ?? 0.45);
      motion = opts.motion ?? state.motion;
      if (state.polar < 0.01) {
        // The flat ends of the path use the orthographic scanning camera so the
        // first and last frames of a loop are perfectly readable.
        this.applyScanLighting(true);
        this.sizeTopCamera(width / height);
        camera = this.topCamera;
      } else {
        this.exportCamera.fov = this.camera.fov;
        this.exportCamera.aspect = width / height;
        this.exportCamera.near = this.camera.near;
        this.exportCamera.far = this.camera.far;
        this.exportCamera.updateProjectionMatrix();
        this.placeOrbit(this.exportCamera, state.azimuth, state.polar, this.fitDistance(width / height));
        camera = this.exportCamera;
      }
    }

    // Deterministic pose: the intro is finished and the matrices are rebuilt
    // from scratch, so a capture never depends on the live loop's last frame.
    this.introStart = Math.min(this.introStart, this.timer.getElapsed() - 2);
    this.code?.animator.update(time, motion, 1, true);

    const target = this.ensureTarget(width, height);
    const warmKey = this.renderer.shadowMap.enabled ? 'studio' : 'scan';
    if (!this.warmed.has(warmKey)) {
      // The first draw of a freshly built scene both links shaders and uploads
      // the instance buffers, and geometry that is not ready yet is silently
      // dropped from that frame. Spend one throwaway render on it so no
      // exported frame is ever missing pieces.
      try {
        await this.renderer.compileAsync(this.scene, camera);
      } catch {
        this.renderer.compile(this.scene, camera);
      }
      this.renderer.setRenderTarget(target);
      this.renderer.render(this.scene, camera);
      this.renderer.setRenderTarget(null);
      this.warmed.add(warmKey);
    }

    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, camera);
    this.renderer.setRenderTarget(null);

    // A synchronous readback: the GPU has nothing else to do during an export,
    // and fencing every frame roughly doubles the cost of a long clip.
    const pixels = new Uint8Array(width * height * 4);
    this.renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);

    const out = document.createElement('canvas');
    out.width = width;
    out.height = height;
    const ctx = out.getContext('2d')!;
    const image = ctx.createImageData(width, height);
    // WebGL reads bottom-up; flip into the canvas' top-down rows.
    const stride = width * 4;
    for (let y = 0; y < height; y++) {
      image.data.set(pixels.subarray((height - 1 - y) * stride, (height - y) * stride), y * stride);
    }
    ctx.putImageData(image, 0, 0);

    this.renderer.shadowMap.enabled = prevShadow;
    this.applyScanLighting(this.mode === 'top');
    this.paused = wasPaused;
    return out;
  }

  get built(): BuiltCode | null {
    return this.code;
  }

  dispose() {
    this.stop();
    this.target?.dispose();
    this.controls.dispose();
    this.code?.dispose();
    this.renderer.dispose();
  }
}
