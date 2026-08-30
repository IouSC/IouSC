import type { BufferGeometry } from 'three';
import type { ModuleRole } from '../qr/matrix';
import type { Rng } from '../util/rng';

export type AnimKind = 'none' | 'sway' | 'bob' | 'spin' | 'pulse' | 'orbit';

/** Per-instance motion. Everything is evaluated on the GPU-bound instance
 *  matrices each frame, so themes stay declarative and cheap. */
export interface Anim {
  kind: AnimKind;
  /** radians (sway), world units (bob), scale fraction (pulse), direction ±1 (spin/orbit). */
  amp: number;
  speed: number;
  phase: number;
  /** World Y the motion pivots around. Defaults to the base plate surface. */
  pivotY?: number;
  /** Vertical axis an `orbit` turns around — normally the module centre. */
  pivotX?: number;
  pivotZ?: number;
}

/** A reusable geometry + material pairing. One InstancedMesh is created per part. */
export interface PartSpec {
  name: string;
  geometry: BufferGeometry;
  color: number;
  roughness?: number;
  metalness?: number;
  emissive?: number;
  emissiveIntensity?: number;
  flatShading?: boolean;
  /** Parts that are visually tiny can opt out of shadow casting for speed. */
  castShadow?: boolean;
}

export interface Placement {
  /** Index into the array returned by `Theme.parts()`. */
  part: number;
  position: [number, number, number];
  rotation?: [number, number, number];
  scale?: [number, number, number] | number;
  /**
   * Per-instance tint, *multiplied* with the part colour — so a tint can only
   * ever darken a part, never brighten it past what the part declares.
   */
  color?: number;
  anim?: Anim;
}

export interface CellContext {
  row: number;
  col: number;
  /** World-space centre of the module (Y is the top of the base plate). */
  x: number;
  z: number;
  /** Module width in world units (always 1 — themes should stay inside it). */
  cell: number;
  role: ModuleRole;
  rng: Rng;
  /** Deterministic 0..1 value per cell, handy for height variation. */
  noise: number;
  /** Whether the four edge-neighbours are dark, for clustering effects. */
  neighbours: { n: boolean; s: boolean; e: boolean; w: boolean };
  /** 0 at the centre of the code, 1 at the far corner. */
  radial: number;
}

export interface ThemePalette {
  /** Page/scene background. */
  background: number;
  /** The light plate the code sits on — this is the QR "light module" colour. */
  ground: number;
  /** Solid finder-pattern structures. */
  structure: number;
}

/** A dark module, as seen by a theme that builds one connected structure. */
export interface ModuleTarget {
  row: number;
  col: number;
  /** World-space centre of the module. */
  x: number;
  z: number;
  role: ModuleRole;
  /** 0 at the centre of the code, 1 at the far corner. */
  radial: number;
}

export interface OrganismContext {
  /** Every dark module the structure has to reach. */
  targets: ModuleTarget[];
  size: number;
  /** Plate width in world units, including the quiet zone. */
  extent: number;
  rng: Rng;
  /**
   * The height slider. Organism themes apply it themselves — their geometry
   * spans modules, so the builder cannot stretch it vertically after the fact
   * without pulling the structure apart.
   */
  heightScale: number;
  isDark(row: number, col: number): boolean;
  /** Centre of the dark module nearest a world position. */
  nearestDark(x: number, z: number): { x: number; z: number };
}

interface ThemeBase {
  id: string;
  name: string;
  /** Grouping used by the theme picker. */
  industry: string;
  blurb: string;
  palette: ThemePalette;
  /** Tallest thing the theme produces, used to frame the camera. */
  maxHeight: number;
  /** Built once per render; geometries are disposed on rebuild. */
  parts(): PartSpec[];
}

/**
 * The safe style: one self-contained object per dark module, which can never
 * bleed onto a light neighbour.
 */
export interface ModuleTheme extends ThemeBase {
  style?: 'modules';
  /** Emit the geometry for one dark module. */
  build(ctx: CellContext, out: Placement[]): void;
}

/**
 * The structural style: one connected thing whose extremities land on the
 * modules — a tree whose canopy is the code rather than a field of little
 * trees. Spanning modules means the structure can shadow a light module, so
 * these themes have to be checked with the scan verifier, not assumed.
 */
export interface OrganismTheme extends ThemeBase {
  style: 'organism';
  /** Emit the whole sculpture in one go, in world space. */
  grow(ctx: OrganismContext, out: Placement[]): void;
}

export type Theme = ModuleTheme | OrganismTheme;

export const deg = (d: number) => (d * Math.PI) / 180;
