import * as THREE from 'three';
import type { Rng } from '../util/rng';

/** Smooth 2D value noise in 0..1, deterministic per seed. */
export function makeNoise(seed: number): (x: number, y: number) => number {
  const hash = (x: number, y: number) => {
    let n = (Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ seed) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi);
    const b = hash(xi + 1, yi);
    const c = hash(xi, yi + 1);
    const d = hash(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

/** Accumulates triangles with per-vertex colour into one geometry. */
export class MeshBuilder {
  private positions: number[] = [];
  private colors: number[] = [];
  private indices: number[] = [];

  get vertexCount(): number {
    return this.positions.length / 3;
  }

  vertex(x: number, y: number, z: number, color: THREE.Color): number {
    this.positions.push(x, y, z);
    this.colors.push(color.r, color.g, color.b);
    return this.positions.length / 3 - 1;
  }

  triangle(a: number, b: number, c: number) {
    this.indices.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number) {
    this.indices.push(a, b, c, a, c, d);
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    return geometry;
  }
}

export interface LimbOptions {
  /** Radius along the limb, t in 0..1. */
  radius: (t: number) => number;
  sides?: number;
  /** Rings per world unit of length. */
  density?: number;
  colorA: THREE.Color;
  colorB: THREE.Color;
  /** Tint blended in near the start of the limb (moss at the foot of a trunk). */
  footColor?: THREE.Color;
  rng: Rng;
}

const _p = new THREE.Vector3();
const _c = new THREE.Color();

/**
 * Sweep a gnarled, tapering tube along a path. The cross-section is kept low
 * and slightly irregular on purpose: faceted bark reads as carved wood, a
 * smooth pipe reads as plumbing.
 */
export function addLimb(builder: MeshBuilder, path: THREE.Vector3[], opts: LimbOptions) {
  const sides = opts.sides ?? 7;
  const curve = new THREE.CatmullRomCurve3(path, false, 'centripetal');
  const length = curve.getLength();
  const rings = Math.max(3, Math.round(length * (opts.density ?? 0.9)));
  const frames = curve.computeFrenetFrames(rings, false);
  const lobes = Array.from({ length: sides }, () => 0.88 + opts.rng() * 0.26);
  const twist = opts.rng() * Math.PI * 2;
  let previous = -1;

  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const centre = curve.getPointAt(t);
    const normal = frames.normals[i];
    const binormal = frames.binormals[i];
    const radius = opts.radius(t);
    const start = builder.vertexCount;
    const shade = opts.rng();
    for (let s = 0; s < sides; s++) {
      const angle = (s / sides) * Math.PI * 2 + twist + t * 1.3;
      const r = radius * lobes[s] * (0.94 + opts.rng() * 0.12);
      _p.copy(centre)
        .addScaledVector(normal, Math.cos(angle) * r)
        .addScaledVector(binormal, Math.sin(angle) * r);
      _c.copy(opts.colorA).lerp(opts.colorB, (s % 2 ? 0.25 : 0.7) * shade + opts.rng() * 0.2);
      if (opts.footColor) _c.lerp(opts.footColor, Math.max(0, 1 - t * 5) * 0.7);
      builder.vertex(_p.x, _p.y, _p.z, _c);
    }
    if (previous >= 0) {
      for (let s = 0; s < sides; s++) {
        const a = previous + s;
        const b = previous + ((s + 1) % sides);
        const c = start + ((s + 1) % sides);
        const d = start + s;
        builder.quad(a, b, c, d);
      }
    }
    previous = start;
  }
  // close the tip
  const tip = curve.getPointAt(1);
  const apex = builder.vertex(tip.x, tip.y, tip.z, opts.colorA);
  for (let s = 0; s < sides; s++) {
    builder.triangle(previous + s, previous + ((s + 1) % sides), apex);
  }
}

export interface IslandOptions {
  radius: number;
  depth: number;
  noise: (x: number, y: number) => number;
  grassA: THREE.Color;
  grassB: THREE.Color;
  shade: THREE.Color;
  /** Radius of the patch under the crown that sits in shade. */
  shadeRadius: number;
  soil: THREE.Color;
  rockA: THREE.Color;
  rockB: THREE.Color;
}

/** Height of the island's turf at a point, shared with whatever is planted on it. */
export function turfHeight(x: number, z: number, radius: number, noise: (x: number, y: number) => number) {
  const r = Math.hypot(x, z) / radius;
  return 0.5 * (1 - r * r) + (noise(x * 0.16 + 40, z * 0.16 + 40) - 0.5) * 0.5 - 0.5;
}

/**
 * A floating island: turf on top, a lip of soil, and rock tapering away
 * underneath. Returned as two geometries because the turf has to turn pale
 * for scanning while the rock — never visible from above — does not.
 */
export function buildIsland(opts: IslandOptions): { turf: THREE.BufferGeometry; rock: THREE.BufferGeometry } {
  const { radius, depth, noise } = opts;
  const segments = 56;
  const edge = (i: number) => {
    const a = (i / segments) * Math.PI * 2;
    return radius * (0.93 + 0.14 * noise(Math.cos(a) * 2.2 + 9, Math.sin(a) * 2.2 + 9));
  };

  // ---- turf -----------------------------------------------------------------
  const turf = new MeshBuilder();
  const ringsTop = 12;
  const colour = new THREE.Color();
  const centre = turf.vertex(0, turfHeight(0, 0, radius, noise), 0, opts.shade);
  let last: number[] = [];
  for (let ring = 1; ring <= ringsTop; ring++) {
    const f = ring / ringsTop;
    const current: number[] = [];
    for (let i = 0; i < segments; i++) {
      const a = (i / segments) * Math.PI * 2 + (ring % 2) * (Math.PI / segments);
      const r = edge(i) * f;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const y = turfHeight(x, z, radius, noise) - (f > 0.92 ? (f - 0.92) * 6 : 0);
      colour.copy(opts.grassA).lerp(opts.grassB, noise(x * 0.22, z * 0.22));
      const shadeAmount = Math.max(0, 1 - Math.hypot(x, z) / opts.shadeRadius);
      colour.lerp(opts.shade, Math.min(0.75, shadeAmount * 1.4));
      if (f > 0.96) colour.lerp(opts.soil, 0.7);
      current.push(turf.vertex(x, y, z, colour));
    }
    for (let i = 0; i < segments; i++) {
      const n = (i + 1) % segments;
      if (ring === 1) turf.triangle(centre, current[n], current[i]);
      else turf.quad(last[i], last[n], current[n], current[i]);
    }
    last = current;
  }

  // ---- rock -----------------------------------------------------------------
  const rock = new MeshBuilder();
  const layers = 9;
  let previous: number[] = [];
  for (let layer = 0; layer <= layers; layer++) {
    const t = layer / layers;
    const current: number[] = [];
    for (let i = 0; i < segments; i++) {
      const a = (i / segments) * Math.PI * 2 + (layer % 2) * (Math.PI / segments);
      const wobble = 0.82 + 0.36 * noise(Math.cos(a) * 3 + layer * 0.7, Math.sin(a) * 3 + 20);
      const taper = Math.pow(1 - t, 0.62);
      const r = layer === 0 ? edge(i) * 0.995 : edge(i) * taper * wobble;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const lip = turfHeight(x, z, radius, noise) - 0.5;
      const y = lip - t * depth * (0.8 + 0.4 * noise(Math.cos(a) * 1.6 + 3, Math.sin(a) * 1.6 + 3));
      if (layer <= 1) colour.copy(opts.soil);
      else colour.copy(opts.rockA).lerp(opts.rockB, Math.min(1, t * 1.1 + (layer % 2) * 0.12));
      current.push(rock.vertex(x, y, z, colour));
    }
    if (layer > 0) {
      for (let i = 0; i < segments; i++) {
        const n = (i + 1) % segments;
        rock.quad(previous[i], current[i], current[n], previous[n]);
      }
    }
    previous = current;
  }
  const bottom = rock.vertex(0, -depth * 1.12, 0, opts.rockB);
  for (let i = 0; i < segments; i++) {
    rock.triangle(previous[i], bottom, previous[(i + 1) % segments]);
  }

  return { turf: turf.build(), rock: rock.build() };
}

/** A lumpy unit blob — the clump of leaves or blossom every canopy is made of. */
export function foliageBlob(seed: number, detail = 1, lumpiness = 0.16): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(1, detail);
  const noise = makeNoise(seed);
  const position = geometry.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    const n = noise(v.x * 2.3 + v.z * 1.1 + 5, v.y * 2.3 - v.z * 0.7 + 5);
    v.multiplyScalar(1 - lumpiness / 2 + n * lumpiness);
    position.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * A clump with a rounded-square footprint, for the part of the canopy that
 * carries the code.
 *
 * Round clumps have to overlap a long way to close the canopy, and wherever
 * two overlap the taller one wins — so on a domed crown every module edge
 * drifts downhill. A cushion that is only slightly wider than its cell closes
 * the canopy with almost no overlap, which pins the edges in place no matter
 * how steep the crown is. That is what lets the crown be a real dome.
 */
export function foliageCushion(seed: number, segments = 4): THREE.BufferGeometry {
  // An even segment count puts a ring of vertices on the equator, where the
  // footprint is widest; an odd one silently leaves the cushion undersized.
  const geometry = new THREE.BoxGeometry(2, 2, 2, segments, segments, segments).toNonIndexed();
  const noise = makeNoise(seed);
  const position = geometry.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    // An eighth-power footprint: square enough to tile, round enough to be soft.
    const t = 1 / Math.sqrt(Math.pow(v.x ** 8 + v.z ** 8, 0.25) + v.y * v.y);
    v.multiplyScalar(t);
    // Ruffle the height only: the footprint is the part a scanner sees.
    v.y *= 0.86 + 0.3 * noise(v.x * 2.1 + 3, v.z * 2.1 + 3);
    position.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.deleteAttribute('uv');
  geometry.computeVertexNormals();
  return geometry;
}
