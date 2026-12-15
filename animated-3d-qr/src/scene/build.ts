import * as THREE from 'three';
import type { QrMatrix } from '../qr/matrix';
import type {
  CellContext,
  ModuleTheme,
  OrganismContext,
  OrganismTheme,
  PartSpec,
  Placement,
  Theme,
} from '../themes/types';
import { cellSeed, makeRng } from '../util/rng';
import { Animator, encodeKind, type AnimatedPart } from './animator';

export interface BuildOptions {
  seed: number;
  /** Multiplies every height the theme produces. */
  heightScale: number;
  /** Render the three corner markers as solid platforms (per-module themes). */
  solidFinders: boolean;
  /** Quiet-zone width in modules. The spec asks for 4. */
  quiet: number;
  /** Emboss a flat tile under every dark module (per-module themes). */
  moduleTiles: boolean;
}

export interface BuiltCode {
  group: THREE.Group;
  /**
   * Materials whose look changes in the scanning view. Each carries
   * `userData.baseColor` / `userData.scanColor`, and optionally
   * `userData.scanEmissive`, which the viewer blends between as the camera
   * flattens out.
   */
  materials: THREE.Material[];
  /**
   * Instanced meshes whose per-instance tints even out in the scanning view;
   * each carries `userData.baseTints` and `userData.scanTints`.
   */
  tinted: THREE.InstancedMesh[];
  animator: Animator;
  /** Width of the square a scanner must see: the code plus its quiet zone. */
  extent: number;
  /** What the camera should frame in the 3D views. */
  frame: { half: number; top: number; bottom: number };
  /** Height of the surface that carries the code. */
  codeY: number;
  /** True when the theme built its own ground. */
  ownsStage: boolean;
  instances: number;
  /** Per-frame hook for anything the instance animator does not drive. */
  update(time: number, motion: number, intro: number): void;
  dispose(): void;
}

const PLATE_THICKNESS = 0.6;
/**
 * Relative luminance a dark module may not exceed. Themes are free to use
 * bright accents — chrome, enamel, glowing windows — because anything too
 * light is pulled down to this before a scan or an export.
 */
const MAX_MODULE_LUMINANCE = 0.07;
/** Height of the embossed per-module tile. */
const TILE_HEIGHT = 0.12;
/** Slightly under a full module so neighbours read as separate modules. */
const TILE_WIDTH = 0.98;

function scanSafe(colour: THREE.Color): THREE.Color {
  const out = colour.clone();
  const luminance = 0.2126 * out.r + 0.7152 * out.g + 0.0722 * out.b;
  if (luminance <= MAX_MODULE_LUMINANCE) return out;
  return out.multiplyScalar(MAX_MODULE_LUMINANCE / Math.max(0.0001, luminance));
}

/** Tag a material with the pair of colours the viewer interpolates between. */
function registerTone(
  material: THREE.MeshStandardMaterial,
  into: THREE.Material[],
  tone: PartSpec['tone'] = 'dark',
  scanColor?: number,
  scanEmissive?: number,
) {
  material.userData.baseColor = material.color.clone();
  if (scanColor !== undefined) material.userData.scanColor = new THREE.Color(scanColor);
  else if (tone === 'dark') material.userData.scanColor = scanSafe(material.color);
  if (scanEmissive !== undefined) material.userData.scanEmissive = new THREE.Color(scanEmissive);
  if (material.userData.scanColor || material.userData.scanEmissive) into.push(material);
  return material;
}

interface Assembly {
  group: THREE.Group;
  animator: Animator;
  materials: THREE.Material[];
  tinted: THREE.InstancedMesh[];
  disposables: Array<{ dispose(): void }>;
  instances: number;
  peak: number;
}

/** Turn a theme's parts and placements into animated InstancedMeshes. */
function assemble(
  parts: PartSpec[],
  buckets: Placement[][],
  target: Assembly,
  spread: number,
) {
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v = new THREE.Vector3();
  const s = new THREE.Vector3();
  const mat4 = new THREE.Matrix4();
  const colour = new THREE.Color();

  parts.forEach((spec, index) => {
    const list = buckets[index];
    if (!list.length) {
      spec.geometry.dispose();
      spec.exportGeometry?.dispose();
      return;
    }
    const material = new THREE.MeshStandardMaterial({
      color: spec.color,
      roughness: spec.roughness ?? 0.7,
      metalness: spec.metalness ?? 0.05,
      emissive: spec.emissive ?? 0x000000,
      emissiveIntensity: spec.emissiveIntensity ?? 1,
      flatShading: spec.flatShading ?? false,
    });
    registerTone(material, target.materials, spec.tone, spec.scanColor, spec.scanEmissive);
    const mesh = new THREE.InstancedMesh(spec.geometry, material, list.length);
    mesh.name = spec.name;
    mesh.castShadow = spec.castShadow ?? true;
    mesh.receiveShadow = spec.receiveShadow ?? true;
    mesh.frustumCulled = false;
    if (spec.exportGeometry === null) mesh.userData.noExport = true;
    else if (spec.exportGeometry) {
      mesh.userData.exportGeometry = spec.exportGeometry;
      target.disposables.push(spec.exportGeometry);
    }
    target.disposables.push(spec.geometry, material);

    const part: AnimatedPart = {
      mesh,
      count: list.length,
      pos: new Float32Array(list.length * 3),
      quat: new Float32Array(list.length * 4),
      scl: new Float32Array(list.length * 3),
      kind: new Uint8Array(list.length),
      amp: new Float32Array(list.length),
      speed: new Float32Array(list.length),
      phase: new Float32Array(list.length),
      pivot: new Float32Array(list.length * 3),
      delay: new Float32Array(list.length),
      hasMotion: false,
      hasFall: false,
    };

    const tinted = list.some((p) => p.color !== undefined);
    list.forEach((p, i) => {
      const [px, py, pz] = p.position;
      const sc = p.scale as [number, number, number];
      v.set(px, py, pz);
      e.set(p.rotation?.[0] ?? 0, p.rotation?.[1] ?? 0, p.rotation?.[2] ?? 0);
      q.setFromEuler(e);
      s.set(sc[0], sc[1], sc[2]);
      mat4.compose(v, q, s);
      mesh.setMatrixAt(i, mat4);

      const i3 = i * 3;
      const i4 = i * 4;
      part.pos[i3] = px;
      part.pos[i3 + 1] = py;
      part.pos[i3 + 2] = pz;
      part.quat[i4] = q.x;
      part.quat[i4 + 1] = q.y;
      part.quat[i4 + 2] = q.z;
      part.quat[i4 + 3] = q.w;
      part.scl[i3] = sc[0];
      part.scl[i3 + 1] = sc[1];
      part.scl[i3 + 2] = sc[2];
      const anim = p.anim;
      part.kind[i] = anim ? encodeKind(anim.kind) : 0;
      part.amp[i] = anim?.amp ?? 0;
      part.speed[i] = anim?.speed ?? 0;
      part.phase[i] = anim?.phase ?? 0;
      part.pivot[i3] = anim?.pivotX ?? px;
      part.pivot[i3 + 1] = anim?.pivotY ?? 0;
      part.pivot[i3 + 2] = anim?.pivotZ ?? pz;
      // Unless told otherwise, things near the centre spring up first.
      part.delay[i] = p.delay ?? 0.7 * Math.min(1, Math.hypot(px, pz) / spread);
      if (part.kind[i] !== 0) part.hasMotion = true;
      if (part.kind[i] === 7) part.hasFall = true;
      if (tinted) mesh.setColorAt(i, colour.setHex(p.color ?? 0xffffff));
      target.peak = Math.max(target.peak, py + Math.max(0, sc[1]));
    });
    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
      if (spec.scanTint !== undefined) {
        const base = Float32Array.from(mesh.instanceColor.array as Float32Array);
        const even = new Float32Array(base.length);
        colour.setHex(spec.scanTint);
        for (let i = 0; i < base.length; i += 3) {
          even[i] = base[i] + (colour.r - base[i]) * 0.88;
          even[i + 1] = base[i + 1] + (colour.g - base[i + 1]) * 0.88;
          even[i + 2] = base[i + 2] + (colour.b - base[i + 2]) * 0.88;
        }
        mesh.userData.baseTints = base;
        mesh.userData.scanTints = even;
        target.tinted.push(mesh);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    target.instances += list.length;
    target.animator.add(part);
    target.group.add(mesh);
  });
}

/** Normalise a placement's scale to a triple, applying a vertical stretch. */
function normalised(p: Placement, k: number, lift: number): Placement {
  const sc: [number, number, number] =
    Array.isArray(p.scale)
      ? [p.scale[0], p.scale[1] * k, p.scale[2]]
      : typeof p.scale === 'number'
        ? [p.scale, p.scale * k, p.scale]
        : [1, k, 1];
  const anim = p.anim
    ? {
        ...p.anim,
        pivotY: (p.anim.pivotY ?? 0) * k + lift,
        amp: p.anim.kind === 'bob' ? p.anim.amp * k : p.anim.amp,
      }
    : undefined;
  return {
    part: p.part,
    position: [p.position[0], p.position[1] * k + lift, p.position[2]],
    rotation: p.rotation ? [...p.rotation] : undefined,
    scale: sc,
    color: p.color,
    anim,
    delay: p.delay,
  };
}

function disposeObject(object: THREE.Object3D) {
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry?.dispose();
    const material = mesh.material;
    if (Array.isArray(material)) material.forEach((m) => m.dispose());
    else material?.dispose();
  });
}

export function buildCode(matrix: QrMatrix, theme: Theme, opts: BuildOptions): BuiltCode {
  return theme.style === 'organism'
    ? buildScene(matrix, theme, opts)
    : buildModules(matrix, theme, opts);
}

/** A theme that builds the whole scene: every module, the ground, the lot. */
function buildScene(matrix: QrMatrix, theme: OrganismTheme, opts: BuildOptions): BuiltCode {
  const size = matrix.size;
  const assembly: Assembly = {
    group: new THREE.Group(),
    animator: new Animator(),
    materials: [],
    tinted: [],
    disposables: [],
    instances: 0,
    peak: 0,
  };

  const context: OrganismContext = {
    size,
    quiet: opts.quiet,
    rng: makeRng(opts.seed || 1),
    seed: opts.seed,
    heightScale: opts.heightScale,
    isDark: (r, c) => (r >= 0 && c >= 0 && r < size && c < size ? matrix.dark[r][c] : false),
  };
  const parts = theme.parts();
  const placements: Placement[] = [];
  const extras = theme.grow(context, placements);
  const buckets: Placement[][] = parts.map(() => []);
  for (const p of placements) buckets[p.part].push(normalised(p, 1, 0));
  assemble(parts, buckets, assembly, extras.frame.half);

  for (const object of extras.objects ?? []) assembly.group.add(object);
  for (const material of extras.materials ?? []) assembly.materials.push(material);

  return {
    group: assembly.group,
    materials: assembly.materials,
    tinted: assembly.tinted,
    animator: assembly.animator,
    extent: size + opts.quiet * 2,
    frame: extras.frame,
    codeY: extras.codeY,
    ownsStage: true,
    instances: assembly.instances,
    update: (time, motion, intro) => extras.update?.(time, motion, intro),
    dispose() {
      for (const d of assembly.disposables) d.dispose();
      for (const object of extras.objects ?? []) disposeObject(object);
      assembly.group.clear();
    },
  };
}

/** A theme that drops one self-contained object on each dark module. */
function buildModules(matrix: QrMatrix, theme: ModuleTheme, opts: BuildOptions): BuiltCode {
  const size = matrix.size;
  const half = (size - 1) / 2;
  const extent = size + opts.quiet * 2;
  const assembly: Assembly = {
    group: new THREE.Group(),
    animator: new Animator(),
    materials: [],
    tinted: [],
    disposables: [],
    instances: 0,
    peak: 0,
  };
  const { group, materials, disposables } = assembly;

  // ---- base plate: this is the "light module" surface of the code ----------
  const plateGeo = new THREE.BoxGeometry(extent, PLATE_THICKNESS, extent);
  const plateMat = new THREE.MeshStandardMaterial({
    color: theme.palette.ground,
    roughness: 0.92,
    metalness: 0.0,
  });
  const plate = new THREE.Mesh(plateGeo, plateMat);
  plate.position.y = -PLATE_THICKNESS / 2;
  plate.receiveShadow = true;
  plate.castShadow = true;
  group.add(plate);
  disposables.push(plateGeo, plateMat);

  // ---- solid finder platforms --------------------------------------------
  if (opts.solidFinders) {
    const h = Math.max(0.5, 0.42 * theme.maxHeight * opts.heightScale);
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({
      color: theme.palette.structure,
      roughness: 0.55,
      metalness: 0.12,
    });
    registerTone(mat, materials);
    disposables.push(geo, mat);
    const blocks: Array<[number, number, number, number]> = []; // col, row, w, d
    for (const [r0, c0] of [
      [0, 0],
      [0, size - 7],
      [size - 7, 0],
    ]) {
      blocks.push([c0 + 3, r0 + 0, 7, 1]); // top bar
      blocks.push([c0 + 3, r0 + 6, 7, 1]); // bottom bar
      blocks.push([c0 + 0, r0 + 3, 1, 5]); // left bar
      blocks.push([c0 + 6, r0 + 3, 1, 5]); // right bar
      blocks.push([c0 + 3, r0 + 3, 3, 3]); // core
    }
    const mesh = new THREE.InstancedMesh(geo, mat, blocks.length);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const m = new THREE.Matrix4();
    blocks.forEach((b, i) => {
      const [col, row, w, d] = b;
      m.compose(
        new THREE.Vector3(col - half, h / 2, row - half),
        new THREE.Quaternion(),
        new THREE.Vector3(w, h, d),
      );
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
    assembly.peak = Math.max(assembly.peak, h);
  }

  // ---- themed modules ------------------------------------------------------
  const parts = theme.parts();
  const buckets: Placement[][] = parts.map(() => []);
  const tiles: Array<[number, number]> = [];
  const lift = opts.moduleTiles ? TILE_HEIGHT : 0;
  const scratch: Placement[] = [];
  const maxRadial = Math.hypot(half, half) || 1;
  const at = (r: number, c: number) =>
    r >= 0 && c >= 0 && r < size && c < size ? matrix.dark[r][c] : false;

  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (!matrix.dark[row][col]) continue;
      const role = matrix.role[row][col];
      if (opts.solidFinders && role === 'finder') continue;
      if (opts.moduleTiles) tiles.push([col - half, row - half]);
      const rng = makeRng(cellSeed(row, col, opts.seed));
      const ctx: CellContext = {
        row,
        col,
        x: col - half,
        z: row - half,
        cell: 1,
        role,
        rng,
        noise: rng(),
        neighbours: {
          n: at(row - 1, col),
          s: at(row + 1, col),
          e: at(row, col + 1),
          w: at(row, col - 1),
        },
        radial: Math.min(1, Math.hypot(col - half, row - half) / maxRadial),
      };
      scratch.length = 0;
      theme.build(ctx, scratch);
      // The height slider only stretches vertically, so footprints — and
      // therefore scannability — never change.
      for (const p of scratch) buckets[p.part].push(normalised(p, opts.heightScale, lift));
    }
  }

  if (tiles.length) {
    const geo = new THREE.BoxGeometry(TILE_WIDTH, TILE_HEIGHT, TILE_WIDTH).translate(0, TILE_HEIGHT / 2, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: theme.palette.structure,
      roughness: 0.8,
      metalness: 0.05,
    });
    registerTone(mat, materials);
    disposables.push(geo, mat);
    const mesh = new THREE.InstancedMesh(geo, mat, tiles.length);
    mesh.name = 'module-tile';
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    const identity = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    tiles.forEach(([tx, tz], i) => {
      p.set(tx, 0, tz);
      m.compose(p, identity, one);
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
  }

  assemble(parts, buckets, assembly, maxRadial);

  return {
    group,
    materials,
    tinted: assembly.tinted,
    animator: assembly.animator,
    extent,
    frame: {
      half: extent / 2,
      top: Math.max(assembly.peak, theme.maxHeight * opts.heightScale * 0.5) + 0.4,
      bottom: -PLATE_THICKNESS,
    },
    codeY: 0,
    ownsStage: false,
    instances: assembly.instances,
    update() {},
    dispose() {
      for (const d of disposables) d.dispose();
      group.clear();
    },
  };
}
