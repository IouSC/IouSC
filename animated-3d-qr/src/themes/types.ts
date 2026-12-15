import type { BufferGeometry, Material, Object3D } from 'three';
import type { ModuleRole } from '../qr/matrix';
import type { Rng } from '../util/rng';

export type AnimKind =
  | 'none'
  | 'sway'
  | 'bob'
  | 'spin'
  | 'pulse'
  | 'orbit'
  /** A gust passing through: a vertical swell plus a slight tilt. */
  | 'wind'
  /** A petal or snowflake: falls from `pivotY` through `amp` units, on a loop. */
  | 'fall';

/** Per-instance motion. Everything is evaluated on the GPU-bound instance
 *  matrices each frame, so themes stay declarative and cheap. */
export interface Anim {
  kind: AnimKind;
  /** radians (sway), world units (bob/wind/fall range), scale fraction (pulse), direction ±1 (spin/orbit). */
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
  receiveShadow?: boolean;
  /**
   * How the part must read when the code is scanned from above:
   * `dark` is pulled down to a guaranteed-dark tone (the default), `light` and
   * `free` keep their colour unless `scanColor` says otherwise.
   */
  tone?: 'dark' | 'light' | 'free';
  /** Exact material colour to use in the scanning view, overriding `tone`. */
  scanColor?: number;
  /** Glow added in the scanning view — a way to wash a part out to white. */
  scanEmissive?: number;
  /**
   * A lighter stand-in used when the sculpture is exported as a 3D model, or
   * `null` to leave the part out. On screen, thousands of instances cost
   * almost nothing; baked into a file for a phone, every triangle is paid for.
   */
  exportGeometry?: BufferGeometry | null;
  /**
   * In the scanning view, pull every instance's tint most of the way to this
   * one colour. Variety between neighbouring clumps is what makes a canopy
   * look alive, and also what a decoder's local thresholding trips over.
   */
  scanTint?: number;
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
  /** When in the intro (0..1) this instance appears. Defaults to centre-out. */
  delay?: number;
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
  /** Sky at the zenith; defaults to a tint of `background`. */
  sky?: number;
  /** Colour of the key light. */
  sun?: number;
  /** Page/scene background, and the sky at the horizon. */
  background: number;
  /** The light plate the code sits on — this is the QR "light module" colour. */
  ground: number;
  /** Solid finder-pattern structures. */
  structure: number;
}

/** What a theme that builds the whole scene gets to work with. */
export interface OrganismContext {
  /** Modules per side of the code. */
  size: number;
  /** Quiet-zone width in modules that must read light around the code. */
  quiet: number;
  rng: Rng;
  seed: number;
  /** The height slider; scene themes apply it themselves. */
  heightScale: number;
  /** Whether a module is dark. Anything outside the code is light. */
  isDark(row: number, col: number): boolean;
}

/** Everything a scene theme builds that is not an instanced part. */
export interface OrganismExtras {
  /** Extra meshes — a trunk, the ground — added to the sculpture as-is. */
  objects?: Object3D[];
  /**
   * Materials among `objects` that need a different look in the scanning
   * view. Each may carry `userData.scanColor` and/or `userData.scanEmissive`.
   */
  materials?: Material[];
  /** Per-frame hook for things the instance animator does not drive. */
  update?(time: number, motion: number, intro: number): void;
  /** What the camera should frame, in world units. */
  frame: { half: number; top: number; bottom: number };
  /** Height of the surface that carries the code. */
  codeY: number;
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
 * The scene style: the theme builds one whole thing — a tree — and is
 * responsible for every module, dark *and* light. Because it paints the light
 * modules too, the surface that carries the code is continuous, and whatever
 * holds it up can sprawl underneath without ever being seen from above.
 */
export interface OrganismTheme extends ThemeBase {
  style: 'organism';
  /** Swatch colours for the picker: [dark, light, accent]. */
  swatch: [number, number, number];
  /** Emit the whole sculpture in one go, in world space. */
  grow(ctx: OrganismContext, out: Placement[]): OrganismExtras;
}

export type Theme = ModuleTheme | OrganismTheme;

export const deg = (d: number) => (d * Math.PI) / 180;
