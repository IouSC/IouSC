import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Theme } from '../themes/types';
import type { BuiltCode } from './build';

export type ViewName = 'top' | 'hero' | 'side';

/** Where the camera is, in orbit terms. `fov` is part of the pose on purpose. */
export interface Pose {
  azimuth: number;
  /** Angle from straight down the vertical axis: 0 is the scanning view. */
  polar: number;
  fov: number;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (t: number) => t * t * (3 - 2 * t);
const lerp = THREE.MathUtils.lerp;
const rad = THREE.MathUtils.degToRad;

/** Flat enough to hand over to the orthographic scanning camera. */
const SUN = 3.3;
const RIM = 1.1;
const HEMI = 1.7;
const AMBIENT = 0.55;

const FLAT_POLAR = 0.0006;
/**
 * A very long lens. Seen through it from far away the tree has almost no
 * perspective, so the move into the true orthographic scanning view — and back
 * out of it — is a dolly zoom rather than a cut.
 */
const FLAT_FOV = 2.2;
const HERO_FOV = 30;

const POSES: Record<ViewName, Pose> = {
  top: { azimuth: 0, polar: FLAT_POLAR, fov: FLAT_FOV },
  hero: { azimuth: rad(38), polar: rad(81), fov: HERO_FOV },
  // A little below the horizon line, looking up into the crown.
  side: { azimuth: rad(24), polar: rad(94), fov: HERO_FOV + 4 },
};

/** Interpolate lens angles in log space: it is zoom *ratios* that feel even. */
function mixFov(a: number, b: number, t: number): number {
  return Math.exp(lerp(Math.log(a), Math.log(b), t));
}

/** How "scan-like" a pose is: 1 flat on the code, 0 once the camera has tilted away. */
export function scanForPolar(polar: number): number {
  return smooth(clamp01((0.4 - polar) / 0.4));
}

/**
 * The flythrough every export follows. It opens flat on the code — a frame
 * anyone can scan — pulls back through a dolly zoom as the camera tilts, makes
 * one full turn around the tree dipping to eye level on the way, and closes
 * flat on the code again so the clip loops.
 */
export function cinematicPose(u: number): Pose & { flat: boolean } {
  const hold = 0.07;
  const rise = 0.2;
  const t = clamp01((u - hold) / (1 - 2 * hold));
  const azimuth = Math.PI * 2 * (t * t * t * (t * (6 * t - 15) + 10));
  if (u <= hold || u >= 1 - hold) return { azimuth: 0, polar: FLAT_POLAR, fov: FLAT_FOV, flat: true };

  const up = smooth(clamp01((u - hold) / rise));
  const down = smooth(clamp01((1 - hold - u) / rise));
  const lift = Math.min(up, down);
  // Dip towards eye level around the middle of the orbit.
  const dip = Math.pow(Math.sin(Math.PI * t), 3);
  const polar = lerp(FLAT_POLAR, rad(68) + rad(25) * dip, lift);
  // The lens opens faster than the camera tilts, so depth arrives early.
  const fov = mixFov(FLAT_FOV, HERO_FOV, Math.pow(lift, 0.6));
  return { azimuth, polar, fov, flat: false };
}

export interface FrameOptions {
  width: number;
  height: number;
  time?: number;
  /** Position along the flythrough, 0..1. */
  u?: number;
  /** The scanning view: straight down, orthographic. */
  top?: boolean;
  view?: ViewName;
  pose?: Pose;
  motion?: number;
}

interface Tween {
  from: Pose;
  to: Pose;
  start: number;
  duration: number;
  view: ViewName;
}

export class Viewer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(HERO_FOV, 1, 0.1, 4000);
  readonly topCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 4000);
  /** Used for offline frames so exporting never moves the user's camera. */
  private exportCamera = new THREE.PerspectiveCamera(HERO_FOV, 1, 0.1, 4000);
  readonly controls: OrbitControls;

  private code: BuiltCode | null = null;

  private hemi = new THREE.HemisphereLight(0xffffff, 0xcfd6df, HEMI);
  private sun = new THREE.DirectionalLight(0xffffff, SUN);
  private rim = new THREE.DirectionalLight(0xffffff, RIM);
  private ambient = new THREE.AmbientLight(0xffffff, AMBIENT);
  private sky: THREE.Mesh;
  private skyMaterial: THREE.MeshBasicMaterial;
  private floor: THREE.Mesh;
  private clouds = new THREE.Group();
  private cloudMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 1,
    flatShading: true,
    transparent: true,
  });
  private glow: THREE.Sprite;
  private skyColor = new THREE.Color();
  private horizonColor = new THREE.Color();
  private scanBackground = new THREE.Color();
  private hemiSky = new THREE.Color();
  private hemiGround = new THREE.Color();

  private timer = new THREE.Timer();
  private raf = 0;
  private introStart = 0;
  private time = 0;
  private motion = 1;
  /** 0 = studio look, 1 = flat scanning look. */
  private scanAmount = -1;
  private view: ViewName = 'hero';
  private tween: Tween | null = null;
  private reveal: { start: number; duration: number } | null = null;
  private idleUntil = 0;
  private insets = { left: 0, top: 0, right: 0, bottom: 0 };
  private target = new THREE.Vector3();

  /**
   * Render configurations whose shaders are known to be linked. Studio frames
   * and scanning frames use different programs (shadows on vs off), and a draw
   * issued while a program is still linking silently drops that geometry — so
   * every offline capture waits for its own configuration to be ready.
   */
  private warmed = new Set<string>();
  /** Offscreen target used by every export, sized on demand. */
  private renderTarget: THREE.WebGLRenderTarget | null = null;
  private scratch = document.createElement('canvas');
  private queue: Promise<unknown> = Promise.resolve();

  /** Set while exporting so the live loop doesn't fight the encoder. */
  paused = false;
  /** Wind and animation speed multiplier from the UI. */
  speed = 1;
  autoRotate = true;
  /** Force a supersampling factor for captures; null picks one by frame size. */
  supersample: number | null = null;
  onViewChange: (view: ViewName, settled: boolean) => void = () => {};

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.05;
    this.sun.shadow.radius = 3;
    this.scene.add(this.ambient, this.hemi, this.sun, this.sun.target, this.rim);

    // The sky is a dome, not a flat colour, so that it turns with the camera
    // and puts a horizon behind the tree.
    const dome = new THREE.SphereGeometry(1, 32, 24);
    dome.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(dome.attributes.position.count * 3), 3));
    this.skyMaterial = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.sky = new THREE.Mesh(dome, this.skyMaterial);
    this.sky.renderOrder = -1;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);

    // Per-module themes stand on a plate; this catches its shadow so the plate
    // sits on something instead of hanging in a void.
    this.floor = new THREE.Mesh(
      new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2),
      new THREE.ShadowMaterial({ opacity: 0.16 }),
    );
    this.floor.receiveShadow = true;
    this.scene.add(this.floor);

    // A soft disc of light where the sun is, so the sky has a direction.
    const disc = document.createElement('canvas');
    disc.width = disc.height = 128;
    const g = disc.getContext('2d')!;
    const gradient = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.18, 'rgba(255,255,255,0.55)');
    gradient.addColorStop(0.5, 'rgba(255,255,255,0.12)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gradient;
    g.fillRect(0, 0, 128, 128);
    this.glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: new THREE.CanvasTexture(disc),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
        fog: false,
      }),
    );
    this.glow.renderOrder = -0.5;
    this.scene.add(this.glow, this.clouds);

    this.topCamera.up.set(0, 0, -1);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.enablePan = false;
    this.controls.minPolarAngle = rad(8);
    this.controls.maxPolarAngle = rad(98);
    this.controls.rotateSpeed = 0.75;
    this.controls.zoomSpeed = 0.7;
    this.controls.autoRotateSpeed = 0.55;
    this.controls.addEventListener('start', () => {
      this.idleUntil = performance.now() + 5000;
    });
  }

  // ------------------------------------------------------------------ scene --

  setCode(code: BuiltCode, theme: Theme, options: { intro?: boolean } = {}) {
    // A rebuild keeps whatever angle the camera had been turned to.
    const kept = this.code && !this.tween && this.view !== 'top' ? this.currentPose() : null;
    if (this.code) {
      this.scene.remove(this.code.group);
      this.code.dispose();
    }
    this.code = code;
    this.scene.add(code.group);
    this.warmed.clear();

    const palette = theme.palette;
    this.horizonColor.set(palette.background);
    this.skyColor.set(palette.sky ?? palette.background);
    if (palette.sky === undefined) this.skyColor.lerp(new THREE.Color(0x9fb8d8), 0.4);
    this.scanBackground.set(palette.ground);
    this.paintSky();

    const sunColor = new THREE.Color(palette.sun ?? 0xfff6ea);
    this.sun.color.copy(sunColor);
    this.rim.color.copy(this.skyColor).lerp(new THREE.Color(0xffffff), 0.35);
    this.hemiSky.copy(this.skyColor).lerp(new THREE.Color(0xffffff), 0.55);
    this.hemiGround.copy(this.horizonColor).lerp(new THREE.Color(0x8a9a78), 0.35);

    const reach = code.frame.half;
    this.sun.position.set(reach * 1.1, reach * 2.1, reach * 0.75);
    this.sun.target.position.set(0, code.frame.top * 0.4, 0);
    const shadow = this.sun.shadow.camera;
    const span = reach * 1.55;
    shadow.left = -span;
    shadow.right = span;
    shadow.top = span;
    shadow.bottom = -span;
    shadow.near = 1;
    shadow.far = reach * 6;
    shadow.updateProjectionMatrix();
    this.rim.position.set(-reach * 1.4, reach * 0.9, -reach * 1.2);

    this.sky.scale.setScalar(reach * 60);
    this.glow.position.copy(this.sun.position).normalize().multiplyScalar(reach * 40);
    this.glow.position.y = reach * 14;
    this.glow.scale.setScalar(reach * 42);
    (this.glow.material as THREE.SpriteMaterial).color.copy(sunColor);
    this.buildClouds(reach, code.ownsStage);
    this.floor.visible = !code.ownsStage;
    this.floor.scale.setScalar(reach * 5);
    this.floor.position.y = code.frame.bottom - 0.01;

    this.target.set(0, this.focusY(0), 0);
    this.scanAmount = -1;
    this.applyLighting(this.view === 'top' && !this.tween ? 1 : 0);

    if (options.intro !== false) this.introStart = this.timer.getElapsed();
    this.code.animator.update(0, 0, options.intro === false ? 1 : 0, true);
    this.code.update(0, 0, options.intro === false ? 1 : 0);
    if (!this.tween && !this.reveal && this.view !== 'top') {
      this.snapTo(kept ? { ...kept, fov: HERO_FOV } : POSES[this.view]);
    }
  }

  /** A few slow clouds, below and around the island, for depth and scale. */
  private buildClouds(reach: number, show: boolean) {
    for (const cloud of [...this.clouds.children]) {
      this.clouds.remove(cloud);
      (cloud as THREE.Mesh).geometry.dispose();
    }
    this.clouds.visible = show;
    if (!show) return;
    this.cloudMaterial.color.copy(this.horizonColor).lerp(new THREE.Color(0xffffff), 0.8);
    let seed = 12345;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      return (seed >>> 0) / 4294967296;
    };
    const puff = new THREE.IcosahedronGeometry(1, 1);
    const count = 13;
    for (let i = 0; i < count; i++) {
      // Most sit far out, beyond anywhere the camera goes; a few hang low and
      // close, under the island, where they can never hide the tree.
      const near = i % 4 === 0;
      const angle = (i / count) * Math.PI * 2 + random() * 0.5;
      const radius = reach * (near ? 1.9 + random() * 1.2 : 7.5 + random() * 5);
      const size = reach * (near ? 0.3 + random() * 0.2 : 0.9 + random() * 0.9);
      const lumps = 4 + Math.floor(random() * 4);
      const positions: number[] = [];
      for (let k = 0; k < lumps; k++) {
        const s = size * (0.55 + random() * 0.6);
        const part = puff.clone();
        part.scale(s * 1.5, s * 0.62, s);
        part.translate((k - (lumps - 1) / 2) * size * 0.75, random() * size * 0.3, (random() - 0.5) * size * 0.8);
        positions.push(...(part.getAttribute('position').array as Float32Array));
        part.dispose();
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.computeVertexNormals();
      const cloud = new THREE.Mesh(geometry, this.cloudMaterial);
      const height = near ? -1.75 - random() * 0.5 : -1.4 + random() * 2.6;
      cloud.position.set(Math.cos(angle) * radius, reach * height, Math.sin(angle) * radius);
      cloud.rotation.y = -angle + Math.PI / 2;
      this.clouds.add(cloud);
    }
    puff.dispose();
  }

  private paintSky() {
    const geometry = this.sky.geometry as THREE.BufferGeometry;
    const position = geometry.getAttribute('position');
    const color = geometry.getAttribute('color') as THREE.BufferAttribute;
    const below = this.horizonColor.clone().lerp(this.skyColor, 0.12);
    const c = new THREE.Color();
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i);
      if (y >= 0) c.copy(this.horizonColor).lerp(this.skyColor, Math.pow(y, 0.45));
      else c.copy(this.horizonColor).lerp(below, Math.min(1, -y * 3));
      color.setXYZ(i, c.r, c.g, c.b);
    }
    color.needsUpdate = true;
  }

  /**
   * Blend between the studio look and the scanning look.
   *
   * At 1 the light is flat and shadowless, the sky gives way to a plain pale
   * ground, and every module colour moves to its scanning tone — leaf darker,
   * blossom paler — which is the only thing a decoder cares about.
   */
  private applyLighting(scan: number) {
    const s = clamp01(scan);
    if (Math.abs(s - this.scanAmount) < 0.002) return;
    this.scanAmount = s;

    const shadows = s < 0.3;
    if (this.renderer.shadowMap.enabled !== shadows) {
      this.renderer.shadowMap.enabled = shadows;
      this.sun.castShadow = shadows;
    }
    // Light intensities are physical: a surface returns albedo × intensity / π.
    // The scanning view is pure ambient at 1.4× albedo, which pushes blossom
    // and plate to white while leaf and tile stay dark.
    this.sun.intensity = lerp(SUN, 0, s);
    this.rim.intensity = lerp(RIM, 0, s);
    this.hemi.intensity = lerp(HEMI, 0, s);
    this.ambient.intensity = lerp(AMBIENT, Math.PI * 1.4, s);
    this.hemi.color.copy(this.hemiSky).lerp(new THREE.Color(0xffffff), s);
    this.hemi.groundColor.copy(this.hemiGround).lerp(new THREE.Color(0xffffff), s);

    const below = this.horizonColor.clone().lerp(this.skyColor, 0.12);
    this.scene.background = below.lerp(this.scanBackground, s);
    this.sky.visible = s < 0.98;
    this.cloudMaterial.opacity = clamp01(1 - s * 1.6);
    (this.glow.material as THREE.SpriteMaterial).opacity = 0.9 * clamp01(1 - s * 2);
    (this.floor.material as THREE.ShadowMaterial).opacity = 0.16 * (1 - s);

    if (this.code) {
      for (const material of this.code.materials) {
        const m = material as THREE.MeshStandardMaterial;
        const base = m.userData.baseColor as THREE.Color | undefined;
        const scanColor = m.userData.scanColor as THREE.Color | undefined;
        if (base && scanColor) m.color.copy(base).lerp(scanColor, s);
        const scanEmissive = m.userData.scanEmissive as THREE.Color | undefined;
        if (scanEmissive) m.emissive.setScalar(0).lerp(scanEmissive, s);
      }
      for (const mesh of this.code.tinted) {
        const attribute = mesh.instanceColor;
        if (!attribute) continue;
        const base = mesh.userData.baseTints as Float32Array;
        const even = mesh.userData.scanTints as Float32Array;
        const array = attribute.array as Float32Array;
        for (let i = 0; i < array.length; i++) array[i] = base[i] + (even[i] - base[i]) * s;
        attribute.needsUpdate = true;
      }
    }
  }

  // ----------------------------------------------------------------- camera --

  private focusY(scan: number): number {
    if (!this.code) return 0;
    const { top, bottom } = this.code.frame;
    return lerp(bottom + (top - bottom) * 0.52, this.code.codeY, scan);
  }

  private corners(scan: number): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    if (!this.code) return out;
    const { half, top, bottom } = this.code.frame;
    if (scan >= 1) {
      const h = this.code.extent / 2;
      for (const x of [-h, h]) for (const z of [-h, h]) out.push(new THREE.Vector3(x, this.code.codeY, z));
      return out;
    }
    for (const x of [-half, half]) {
      for (const z of [-half, half]) {
        for (const y of [bottom, top]) out.push(new THREE.Vector3(x, y, z));
      }
    }
    return out;
  }

  private distanceFor(
    camera: THREE.PerspectiveCamera,
    pose: Pose,
    target: THREE.Vector3,
    corners: THREE.Vector3[],
    fillX: number,
    fillY: number,
    centre: { cx: number; cy: number },
  ): number {
    const direction = new THREE.Vector3(
      Math.sin(pose.polar) * Math.sin(pose.azimuth),
      Math.cos(pose.polar),
      Math.sin(pose.polar) * Math.cos(pose.azimuth),
    );
    const half = this.code?.frame.half ?? 20;
    let distance = (half * 2.2) / Math.tan(rad(pose.fov) / 2);
    const projected = new THREE.Vector3();
    for (let pass = 0; pass < 6; pass++) {
      camera.position.copy(target).addScaledVector(direction, distance);
      camera.near = Math.max(0.2, distance - half * 6);
      camera.far = distance + half * 140;
      camera.updateProjectionMatrix();
      camera.lookAt(target);
      camera.updateMatrixWorld();
      let reach = 0;
      for (const corner of corners) {
        projected.copy(corner).project(camera);
        reach = Math.max(
          reach,
          Math.abs(projected.x - centre.cx) / fillX,
          Math.abs(projected.y - centre.cy) / fillY,
        );
      }
      if (!Number.isFinite(reach) || reach <= 0) break;
      distance *= reach;
    }
    return distance;
  }

  /**
   * Put a camera at a pose, pulled back exactly far enough to frame the
   * subject: the whole tree in the 3D views, the code and its quiet zone —
   * nothing more — as the pose flattens into the scanning view.
   */
  private placeCamera(
    camera: THREE.PerspectiveCamera,
    pose: Pose,
    aspect: number,
    free: { x: number; y: number; cx: number; cy: number } = { x: 1, y: 1, cx: 0, cy: 0 },
  ): THREE.Vector3 {
    const scan = scanForPolar(pose.polar);
    const focus = new THREE.Vector3(0, this.focusY(scan), 0);
    camera.fov = pose.fov;
    camera.aspect = Math.max(0.2, aspect);
    const wide = this.distanceFor(camera, pose, focus, this.corners(0), 0.9 * free.x, 0.9 * free.y, free);
    const tight = scan > 0 ? this.distanceFor(camera, pose, focus, this.corners(1), free.x, free.y, free) : wide;
    const distance = lerp(wide, tight, scan);
    const half = this.code?.frame.half ?? 20;
    camera.position.set(
      focus.x + distance * Math.sin(pose.polar) * Math.sin(pose.azimuth),
      focus.y + distance * Math.cos(pose.polar),
      focus.z + distance * Math.sin(pose.polar) * Math.cos(pose.azimuth),
    );
    camera.near = Math.max(0.2, distance - half * 6);
    camera.far = distance + half * 140;
    camera.updateProjectionMatrix();
    camera.lookAt(focus);
    return focus;
  }

  private aspect(): number {
    return (this.canvas.clientWidth || 1) / Math.max(1, this.canvas.clientHeight);
  }

  /** The part of the canvas not covered by interface, in CSS pixels. */
  private freeArea() {
    const W = this.canvas.clientWidth || 1;
    const H = this.canvas.clientHeight || 1;
    const w = Math.max(120, W - this.insets.left - this.insets.right);
    const h = Math.max(120, H - this.insets.top - this.insets.bottom);
    return { W, H, w, h, cx: this.insets.left + w / 2, cy: this.insets.top + h / 2 };
  }

  /** The free area as a fraction of the canvas, and its centre in NDC. */
  private liveFill(): { x: number; y: number; cx: number; cy: number } {
    const f = this.freeArea();
    return { x: f.w / f.W, y: f.h / f.H, cx: (f.cx / f.W) * 2 - 1, cy: 1 - (f.cy / f.H) * 2 };
  }

  /**
   * Tell the viewer how much of the canvas the interface covers, so the tree
   * is framed in the space that is actually visible rather than behind a panel.
   */
  setInsets(insets: { left: number; top: number; right: number; bottom: number }) {
    this.insets = { ...insets };
    this.applyInsets();
    if (this.code && !this.tween && !this.reveal && this.view !== 'top') this.snapTo(this.currentPose());
  }

  private applyInsets() {
    const f = this.freeArea();
    this.camera.setViewOffset(f.W, f.H, Math.round(f.W / 2 - f.cx), Math.round(f.H / 2 - f.cy), f.W, f.H);
    this.camera.aspect = f.W / f.H;
    this.camera.updateProjectionMatrix();
  }

  /** Frame the code in the free area for the live scanning view. */
  private sizeTopLive() {
    if (!this.code) return;
    const f = this.freeArea();
    const scale = this.code.extent / Math.min(f.w, f.h);
    this.topCamera.left = -f.cx * scale;
    this.topCamera.right = (f.W - f.cx) * scale;
    this.topCamera.top = f.cy * scale;
    this.topCamera.bottom = -(f.H - f.cy) * scale;
    this.topCamera.near = 0.1;
    this.topCamera.far = 2000;
    this.topCamera.position.set(0, this.code.frame.top + 200, 0);
    this.topCamera.lookAt(0, 0, 0);
    this.topCamera.updateProjectionMatrix();
  }

  private currentPose(): Pose {
    const offset = this.camera.position.clone().sub(this.target);
    const spherical = new THREE.Spherical().setFromVector3(offset);
    return { azimuth: spherical.theta, polar: Math.max(FLAT_POLAR, spherical.phi), fov: this.camera.fov };
  }

  private snapTo(pose: Pose) {
    this.target.copy(this.placeCamera(this.camera, pose, this.aspect(), this.liveFill()));
    this.controls.target.copy(this.target);
    const distance = this.camera.position.distanceTo(this.target);
    this.controls.minDistance = distance * 0.3;
    this.controls.maxDistance = distance * 2.2;
    this.controls.update();
  }

  getView(): ViewName {
    return this.view;
  }

  /** Fly to a named view. Into and out of `top` this is a dolly zoom. */
  flyTo(view: ViewName, seconds = 2.2) {
    if (!this.code) return;
    this.reveal = null;
    const from = this.view === 'top' && !this.tween ? { ...POSES.top } : this.currentPose();
    const to = { ...POSES[view] };
    if (view === 'top') {
      // Unwind to the nearest upright turn rather than spinning the long way.
      to.azimuth = Math.round(from.azimuth / (Math.PI * 2)) * Math.PI * 2;
    } else if (this.view !== 'top' || this.tween) {
      to.azimuth = from.azimuth;
    }
    this.tween = { from, to, start: performance.now(), duration: seconds * 1000, view };
    this.view = view;
    this.controls.enabled = false;
    this.onViewChange(view, false);
  }

  /** Play the opening of the flythrough live: flat code, dolly out, orbit. */
  playReveal(seconds = 9) {
    if (!this.code) return;
    this.tween = null;
    this.reveal = { start: performance.now(), duration: seconds * 1000 };
    this.view = 'hero';
    this.controls.enabled = false;
    this.onViewChange('hero', false);
  }

  private sizeTopCamera(aspect: number) {
    if (!this.code) return;
    const half = this.code.extent / 2;
    const halfW = aspect >= 1 ? half * aspect : half;
    const halfH = aspect >= 1 ? half : half / aspect;
    this.topCamera.left = -halfW;
    this.topCamera.right = halfW;
    this.topCamera.top = halfH;
    this.topCamera.bottom = -halfH;
    this.topCamera.near = 0.1;
    this.topCamera.far = 2000;
    this.topCamera.position.set(0, this.code.frame.top + 200, 0);
    this.topCamera.lookAt(0, 0, 0);
    this.topCamera.updateProjectionMatrix();
  }

  resize() {
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.applyInsets();
  }

  // ------------------------------------------------------------------- loop --

  start() {
    const tick = () => {
      this.raf = requestAnimationFrame(tick);
      if (this.paused || !this.code) return;
      this.timer.update();
      const dt = Math.min(0.05, this.timer.getDelta());
      this.time += dt * this.speed;
      const now = performance.now();
      let scan = 0;
      let flat = false;

      if (this.reveal) {
        // Only the first half of the flythrough: it ends mid-orbit, which is
        // where the controls take over.
        const t = clamp01((now - this.reveal.start) / this.reveal.duration);
        const pose = cinematicPose(lerp(0.0, 0.5, t));
        flat = pose.flat;
        scan = flat ? 1 : scanForPolar(pose.polar);
        this.target.copy(this.placeCamera(this.camera, pose, this.aspect(), this.liveFill()));
        if (t >= 1) {
          this.reveal = null;
          this.controls.enabled = true;
          this.snapTo(this.currentPose());
          this.onViewChange('hero', true);
        }
      } else if (this.tween) {
        const t = clamp01((now - this.tween.start) / this.tween.duration);
        const e = t * t * t * (t * (6 * t - 15) + 10);
        const { from, to } = this.tween;
        const leaving = from.polar < to.polar;
        // Open the lens early on the way out and close it late on the way in,
        // so the tree has depth for as much of the move as possible.
        const lens = leaving ? Math.pow(e, 0.55) : Math.pow(e, 1.8);
        const pose: Pose = {
          azimuth: lerp(from.azimuth, to.azimuth, e),
          polar: lerp(from.polar, to.polar, e),
          fov: mixFov(from.fov, to.fov, lens),
        };
        scan = scanForPolar(pose.polar);
        this.target.copy(this.placeCamera(this.camera, pose, this.aspect(), this.liveFill()));
        if (t >= 1) {
          const view = this.tween.view;
          this.tween = null;
          if (view !== 'top') {
            this.controls.enabled = true;
            this.snapTo(pose);
          }
          this.onViewChange(view, true);
        }
      } else if (this.view === 'top') {
        scan = 1;
        flat = true;
      } else {
        this.controls.autoRotate = this.autoRotate && now > this.idleUntil;
        this.controls.update();
      }

      this.clouds.rotation.y += dt * 0.012 * this.speed;
      this.motion += (1 - scan - this.motion) * Math.min(1, dt * 6);
      this.applyLighting(scan);
      const intro = clamp01((this.timer.getElapsed() - this.introStart) / 3.4);
      this.code.animator.update(this.time, this.motion, intro);
      this.code.update(this.time, this.motion, intro);
      if (flat) this.sizeTopLive();
      this.renderer.render(this.scene, flat ? this.topCamera : this.camera);
    };
    cancelAnimationFrame(this.raf);
    tick();
  }

  stop() {
    cancelAnimationFrame(this.raf);
  }

  // ---------------------------------------------------------------- capture --

  private ensureTarget(width: number, height: number): THREE.WebGLRenderTarget {
    if (!this.renderTarget) {
      this.renderTarget = new THREE.WebGLRenderTarget(width, height, {
        depthBuffer: true,
        stencilBuffer: false,
        samples: 4,
      });
      this.renderTarget.texture.colorSpace = THREE.SRGBColorSpace;
    } else if (this.renderTarget.width !== width || this.renderTarget.height !== height) {
      this.renderTarget.setSize(width, height);
    }
    return this.renderTarget;
  }

  /**
   * Render one deterministic frame at an arbitrary resolution — used by every
   * exporter. `u` walks the flythrough; `top` forces the scanning view;
   * `view` is a named still.
   *
   * Frames go through an offscreen target rather than the on-screen canvas:
   * the live view never flickers, the size is exact, and the depth buffer is
   * ours alone.
   */
  renderFrame(opts: FrameOptions): Promise<HTMLCanvasElement> {
    // Captures share one camera and one render target, and the automatic scan
    // check can land in the middle of an export — so they take turns.
    const run = this.queue.then(() => this.capture(opts));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async capture(opts: FrameOptions): Promise<HTMLCanvasElement> {
    const width = Math.max(2, Math.round(opts.width));
    const height = Math.max(2, Math.round(opts.height));
    const wasPaused = this.paused;
    this.paused = true;

    const time = opts.time ?? this.time;
    let camera: THREE.Camera;
    let scan: number;
    const pose: (Pose & { flat?: boolean }) | null = opts.top
      ? null
      : (opts.pose ?? (opts.view ? POSES[opts.view] : cinematicPose(opts.u ?? 0.5)));
    if (!pose || pose.flat || pose.polar <= FLAT_POLAR * 1.5) {
      // The flat ends of the flythrough use the true orthographic camera, so
      // the first and last frames of a loop are exactly the code.
      this.sizeTopCamera(width / height);
      camera = this.topCamera;
      scan = 1;
    } else {
      this.placeCamera(this.exportCamera, pose, width / height);
      camera = this.exportCamera;
      scan = scanForPolar(pose.polar);
    }
    const motion = opts.motion ?? 1 - scan;
    this.applyLighting(scan);

    // Deterministic pose: captured frames are always fully grown, and the
    // matrices are rebuilt from scratch so they never depend on what the live
    // loop drew last. The live intro carries on untouched afterwards.
    this.code?.animator.update(time, motion, 1, true);
    this.code?.update(time, motion, 1);

    // Supersample: draw larger than asked and average down. A canopy is all
    // small silhouettes, and it is their aliasing — not the tree — that makes
    // a marginal frame hard to scan.
    const pixelsOut = width * height;
    const ss = this.supersample ?? (pixelsOut <= 1_700_000 ? 2 : pixelsOut <= 3_000_000 ? 1.5 : 1);
    const rw = Math.round(width * ss);
    const rh = Math.round(height * ss);
    const target = this.ensureTarget(rw, rh);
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

    // three.js uploads instance buffers at most once per frame number, and its
    // shadow pass claims the *next* number — so the first shadowless render
    // after a live frame would otherwise draw last frame's matrices and tints.
    this.renderer.info.render.frame++;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, camera);
    this.renderer.setRenderTarget(null);

    // A synchronous readback: the GPU has nothing else to do during an export,
    // and fencing every frame roughly doubles the cost of a long clip.
    const pixels = new Uint8Array(rw * rh * 4);
    this.renderer.readRenderTargetPixels(target, 0, 0, rw, rh, pixels);

    const big = this.scratch;
    big.width = rw;
    big.height = rh;
    const bigCtx = big.getContext('2d')!;
    const image = bigCtx.createImageData(rw, rh);
    // WebGL reads bottom-up; flip into the canvas' top-down rows.
    const stride = rw * 4;
    for (let y = 0; y < rh; y++) {
      image.data.set(pixels.subarray((rh - 1 - y) * stride, (rh - y) * stride), y * stride);
    }
    bigCtx.putImageData(image, 0, 0);

    const out = document.createElement('canvas');
    out.width = width;
    out.height = height;
    const ctx = out.getContext('2d')!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(big, 0, 0, width, height);

    // Hand the lights back to whatever the live view is doing.
    this.scanAmount = -1;
    this.paused = wasPaused;
    return out;
  }

  get built(): BuiltCode | null {
    return this.code;
  }

  dispose() {
    this.stop();
    this.renderTarget?.dispose();
    this.controls.dispose();
    this.code?.dispose();
    this.renderer.dispose();
  }
}
