import * as THREE from 'three';
import type { QrMatrix } from '../qr/matrix';
import type {
  CellContext,
  ModuleTarget,
  OrganismContext,
  Placement,
  Theme,
} from '../themes/types';
import { cellSeed, makeRng } from '../util/rng';
import { Animator, encodeKind, type AnimatedPart } from './animator';

export interface BuildOptions {
  seed: number;
  /** Multiplies every height the theme produces. */
  heightScale: number;
  /** Render the three corner markers as solid platforms (best scan reliability). */
  solidFinders: boolean;
  /** Quiet-zone width in modules. The spec asks for 4. */
  quiet: number;
  /**
   * Emboss a flat tile under every dark module. The tiles alone reproduce the
   * code exactly from above, so scanning never depends on the sculpture's
   * silhouette — leave this on unless you want pure floating shapes.
   */
  moduleTiles: boolean;
}

export interface BuiltCode {
  group: THREE.Group;
  /**
   * Every material that must read as a *dark module* from above. Each one
   * carries `userData.baseColor` and `userData.scanColor` so the viewer can
   * fade towards guaranteed contrast as the camera flattens out.
   */
  materials: THREE.MeshStandardMaterial[];
  animator: Animator;
  /** Plate width in world units. */
  extent: number;
  /** Height of the tallest element, for framing the camera. */
  height: number;
  instances: number;
  dispose(): void;
}

/** The dark module closest to a point — used to hide structure under the code. */
function nearestTarget(targets: ModuleTarget[], x: number, z: number): { x: number; z: number } {
  let best = { x, z };
  let bestDistance = Infinity;
  for (const t of targets) {
    const d = (t.x - x) ** 2 + (t.z - z) ** 2;
    if (d < bestDistance) {
      bestDistance = d;
      best = { x: t.x, z: t.z };
    }
  }
  return best;
}

const PLATE_THICKNESS = 0.6;
/**
 * Relative luminance a dark module may not exceed. Themes are free to use
 * bright accents — chrome, enamel, glowing windows — because anything too
 * light is pulled down to this before a scan or an export.
 */
const MAX_MODULE_LUMINANCE = 0.16;

function scanSafe(hex: number): THREE.Color {
  const colour = new THREE.Color(hex);
  const luminance = 0.2126 * colour.r + 0.7152 * colour.g + 0.0722 * colour.b;
  if (luminance <= MAX_MODULE_LUMINANCE) return colour;
  return colour.multiplyScalar(MAX_MODULE_LUMINANCE / Math.max(0.0001, luminance));
}

/** Tag a material with the pair of colours the viewer interpolates between. */
function registerDark(material: THREE.MeshStandardMaterial, into: THREE.MeshStandardMaterial[]) {
  material.userData.baseColor = material.color.clone();
  material.userData.scanColor = scanSafe(material.color.getHex());
  into.push(material);
  return material;
}
/** Height of the embossed per-module tile. */
const TILE_HEIGHT = 0.12;
/** Slightly under a full module so neighbours read as separate modules. */
const TILE_WIDTH = 0.98;

export function buildCode(matrix: QrMatrix, theme: Theme, opts: BuildOptions): BuiltCode {
  const group = new THREE.Group();
  const animator = new Animator();
  const size = matrix.size;
  const half = (size - 1) / 2;
  const extent = size + opts.quiet * 2;
  const disposables: Array<{ dispose(): void }> = [];
  const materials: THREE.MeshStandardMaterial[] = [];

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
    registerDark(mat, materials);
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

  const targets: ModuleTarget[] = [];
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (!matrix.dark[row][col]) continue;
      const role = matrix.role[row][col];
      if (opts.solidFinders && role === 'finder') continue;
      if (opts.moduleTiles) tiles.push([col - half, row - half]);
      targets.push({
        row,
        col,
        x: col - half,
        z: row - half,
        role,
        radial: Math.min(1, Math.hypot(col - half, row - half) / maxRadial),
      });
    }
  }

  /** Copy a placement into its bucket, lifted onto the tiles. */
  const collect = (p: Placement, k: number) => {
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
    buckets[p.part].push({
      part: p.part,
      position: [p.position[0], p.position[1] * k + lift, p.position[2]],
      rotation: p.rotation ? [...p.rotation] : undefined,
      scale: sc,
      color: p.color,
      anim,
    });
  };

  if (theme.style === 'organism') {
    // One connected structure: it is grown in one pass, in world space, and it
    // applies the height slider itself — stretching it afterwards would pull
    // the joints apart.
    const context: OrganismContext = {
      targets,
      size,
      extent,
      rng: makeRng(opts.seed || 1),
      heightScale: opts.heightScale,
      isDark: (r, c) => (r >= 0 && c >= 0 && r < size && c < size ? matrix.dark[r][c] : false),
      nearestDark: (x, z) => nearestTarget(targets, x, z),
    };
    scratch.length = 0;
    theme.grow(context, scratch);
    for (const p of scratch) collect(p, 1);
  } else {
    for (const target of targets) {
      const rng = makeRng(cellSeed(target.row, target.col, opts.seed));
      const ctx: CellContext = {
        row: target.row,
        col: target.col,
        x: target.x,
        z: target.z,
        cell: 1,
        role: target.role,
        rng,
        noise: rng(),
        neighbours: {
          n: at(target.row - 1, target.col),
          s: at(target.row + 1, target.col),
          e: at(target.row, target.col + 1),
          w: at(target.row, target.col - 1),
        },
        radial: target.radial,
      };
      scratch.length = 0;
      theme.build(ctx, scratch);
      // The height slider only stretches vertically, so footprints — and
      // therefore scannability — never change.
      for (const p of scratch) collect(p, opts.heightScale);
    }
  }

  if (tiles.length) {
    const geo = new THREE.BoxGeometry(TILE_WIDTH, TILE_HEIGHT, TILE_WIDTH).translate(0, TILE_HEIGHT / 2, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: theme.palette.structure,
      roughness: 0.8,
      metalness: 0.05,
    });
    registerDark(mat, materials);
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

  let peak = 0;
  for (const bucket of buckets) {
    for (const p of bucket) {
      const sy = Array.isArray(p.scale) ? p.scale[1] : (p.scale ?? 1);
      peak = Math.max(peak, p.position[1] + Math.max(0, sy));
    }
  }

  let instances = 0;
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
    registerDark(material, materials);
    const mesh = new THREE.InstancedMesh(spec.geometry, material, list.length);
    mesh.name = spec.name;
    mesh.castShadow = spec.castShadow ?? true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    disposables.push(spec.geometry, material);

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
      // Modules near the centre spring up first during the intro.
      part.delay[i] = 0.5 * Math.min(1, Math.hypot(px, pz) / maxRadial);
      if (part.kind[i] !== 0) part.hasMotion = true;
      if (tinted) mesh.setColorAt(i, colour.setHex(p.color ?? spec.color));
    });
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.instanceMatrix.needsUpdate = true;
    instances += list.length;
    animator.add(part);
    group.add(mesh);
  });

  return {
    group,
    materials,
    animator,
    extent,
    height: Math.max(peak, theme.maxHeight * opts.heightScale * 0.5),
    instances,
    dispose() {
      for (const d of disposables) d.dispose();
      group.clear();
    },
  };
}
