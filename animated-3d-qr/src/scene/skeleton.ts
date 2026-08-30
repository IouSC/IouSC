import type { ModuleTarget } from '../themes/types';
import type { Rng } from '../util/rng';

/**
 * A branching skeleton that reaches every dark module as one connected body.
 *
 * This is what makes a code read as a single organism rather than a field of
 * separate objects — but it is constrained by a hard fact about scanning:
 * *anything* drawn above the plate and over a light module stops the code
 * being readable, however thin. (Measured, not assumed: a 0.05-module twig
 * across the gaps leaves every module centre correct and still defeats the
 * decoder's pattern detection.)
 *
 * So the body is built in two halves. Above the plate, limbs only ever step
 * between dark modules that share an edge, where the code itself hides them.
 * The dark modules of a QR code are not one connected region — a 29×29 code
 * typically has around 60 separate islands — so the islands are joined
 * *underneath* the plate, each dropping a single stem, the way a banyan holds
 * its crown up on aerial roots.
 */
export interface SkeletonNode {
  x: number;
  y: number;
  z: number;
  /** Set by the taper pass; tips are thinnest. */
  radius: number;
  depth: number;
  children: SkeletonNode[];
  /** The module this node stands on, or null for the trunk's foot. */
  target: ModuleTarget | null;
}

export interface SkeletonEdge {
  from: SkeletonNode;
  to: SkeletonNode;
}

export interface SkeletonSegment {
  from: [number, number, number];
  to: [number, number, number];
  radius: number;
}

export interface Skeleton {
  /** Limbs above the plate. Every one runs from a dark tile onto its neighbour. */
  limbs: SkeletonSegment[];
  /** The vertical stems that hold each island up, and the trunk itself. */
  stems: SkeletonSegment[];
  /** Hidden links under the plate that make the whole thing one body. */
  roots: SkeletonSegment[];
  /** One per dark module — where the foliage, tissue or fixtures go. */
  tips: SkeletonNode[];
  /** Where the trunk meets the ground. */
  trunk: { x: number; z: number };
}

export interface SkeletonOptions {
  rng: Rng;
  /** Height the canopy — and so the code — sits at. */
  canopyY: number;
  /** Radius of a twig; everything thicker is derived from it. */
  tipRadius: number;
  /** Leonardo's branching exponent — 2 conserves cross-section exactly. */
  taper?: number;
  /**
   * How much the crown domes: 0 is a flat sheet, 0.3 drops the rim to 70 % of
   * the centre's height. The scanning view is orthographic, so this reshapes
   * the silhouette without moving a single module.
   */
  crown?: number;
  /** Vertical wobble per node, in world units. */
  jitter?: number;
  /** Thickest a limb may get — wider than a module would spill onto light ones. */
  maxRadius?: number;
  /** How far under the plate the hidden links run. */
  underY?: number;
}

interface Island {
  members: ModuleTarget[];
  anchor: ModuleTarget;
}

/** Split the dark modules into edge-connected islands. */
function findIslands(targets: ModuleTarget[], size: number): Island[] {
  const key = (row: number, col: number) => row * size + col;
  const byKey = new Map<number, ModuleTarget>();
  for (const t of targets) byKey.set(key(t.row, t.col), t);

  const seen = new Set<number>();
  const islands: Island[] = [];
  for (const start of targets) {
    const startKey = key(start.row, start.col);
    if (seen.has(startKey)) continue;
    const members: ModuleTarget[] = [];
    const stack = [start];
    seen.add(startKey);
    while (stack.length) {
      const node = stack.pop()!;
      members.push(node);
      for (const [dr, dc] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const neighbour = byKey.get(key(node.row + dr, node.col + dc));
        if (!neighbour) continue;
        const nk = key(neighbour.row, neighbour.col);
        if (seen.has(nk)) continue;
        seen.add(nk);
        stack.push(neighbour);
      }
    }
    // The island hangs from the member closest to its own middle.
    let cx = 0;
    let cz = 0;
    for (const m of members) {
      cx += m.x;
      cz += m.z;
    }
    cx /= members.length;
    cz /= members.length;
    let anchor = members[0];
    let best = Infinity;
    for (const m of members) {
      const d = (m.x - cx) ** 2 + (m.z - cz) ** 2;
      if (d < best) {
        best = d;
        anchor = m;
      }
    }
    islands.push({ members, anchor });
  }
  return islands;
}

/** Minimum spanning tree over a small point set, as parent indices. */
function spanningParents(points: Array<{ x: number; z: number }>): Int32Array {
  const count = points.length;
  const parent = new Int32Array(count).fill(-1);
  const best = new Float64Array(count).fill(Infinity);
  const inTree = new Uint8Array(count);
  best[0] = 0;
  for (let added = 0; added < count; added++) {
    let pick = -1;
    let pickCost = Infinity;
    for (let i = 0; i < count; i++) {
      if (!inTree[i] && best[i] < pickCost) {
        pickCost = best[i];
        pick = i;
      }
    }
    if (pick < 0) break;
    inTree[pick] = 1;
    for (let i = 0; i < count; i++) {
      if (inTree[i]) continue;
      const cost = (points[pick].x - points[i].x) ** 2 + (points[pick].z - points[i].z) ** 2;
      if (cost < best[i]) {
        best[i] = cost;
        parent[i] = pick;
      }
    }
  }
  return parent;
}

export function growSkeleton(
  targets: ModuleTarget[],
  size: number,
  opts: SkeletonOptions,
): Skeleton {
  const {
    rng,
    canopyY,
    tipRadius,
    taper = 2.3,
    crown = 0.32,
    jitter = 0.12,
    maxRadius = 0.44,
    underY = -0.55,
  } = opts;

  const empty: Skeleton = { limbs: [], stems: [], roots: [], tips: [], trunk: { x: 0, z: 0 } };
  if (!targets.length) return empty;

  const heightAt = (t: ModuleTarget) =>
    canopyY * (1 - crown * t.radial * t.radial) + (rng() - 0.5) * 2 * jitter;

  const nodeOf = new Map<ModuleTarget, SkeletonNode>();
  for (const t of targets) {
    nodeOf.set(t, {
      x: t.x,
      y: heightAt(t),
      z: t.z,
      radius: tipRadius,
      depth: 0,
      children: [],
      target: t,
    });
  }

  const islands = findIslands(targets, size);
  // The island nearest the middle of the code carries the trunk.
  let mainIsland = islands[0];
  let bestRadial = Infinity;
  for (const island of islands) {
    if (island.anchor.radial < bestRadial) {
      bestRadial = island.anchor.radial;
      mainIsland = island;
    }
  }

  const limbs: SkeletonSegment[] = [];
  const stems: SkeletonSegment[] = [];
  const roots: SkeletonSegment[] = [];

  const thicken = (node: SkeletonNode): number => {
    let total = Math.pow(tipRadius, taper);
    for (const child of node.children) total += Math.pow(thicken(child), taper);
    node.radius = Math.min(maxRadius, Math.pow(total, 1 / taper));
    return node.radius;
  };

  for (const island of islands) {
    // Walk the island outwards from its anchor: every step is onto a module
    // that shares an edge, so the limb is hidden by the code.
    const key = (row: number, col: number) => row * size + col;
    const members = new Map<number, ModuleTarget>();
    for (const m of island.members) members.set(key(m.row, m.col), m);
    const visited = new Set<number>([key(island.anchor.row, island.anchor.col)]);
    const queue: ModuleTarget[] = [island.anchor];
    while (queue.length) {
      const current = queue.shift()!;
      const node = nodeOf.get(current)!;
      for (const [dr, dc] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const next = members.get(key(current.row + dr, current.col + dc));
        if (!next) continue;
        const nk = key(next.row, next.col);
        if (visited.has(nk)) continue;
        visited.add(nk);
        node.children.push(nodeOf.get(next)!);
        queue.push(next);
      }
    }
    thicken(nodeOf.get(island.anchor)!);
  }

  for (const island of islands) {
    const walk = (node: SkeletonNode) => {
      for (const child of node.children) {
        limbs.push({
          from: [node.x, node.y, node.z],
          to: [child.x, child.y, child.z],
          radius: child.radius,
        });
        walk(child);
      }
    };
    walk(nodeOf.get(island.anchor)!);
  }

  // One stem per island: the trunk for the main one, an aerial root for the
  // rest. They are vertical and stand on a dark module, so from above each is
  // just a dot inside a module that is dark anyway.
  for (const island of islands) {
    const anchor = nodeOf.get(island.anchor)!;
    const main = island === mainIsland;
    stems.push({
      from: [anchor.x, underY, anchor.z],
      to: [anchor.x, anchor.y, anchor.z],
      radius: main ? maxRadius : Math.min(anchor.radius * 0.85, maxRadius * 0.42),
    });
  }

  // Hidden under the plate: the links that make the islands one organism.
  const anchors = islands.map((i) => ({ x: i.anchor.x, z: i.anchor.z }));
  const parents = spanningParents(anchors);
  for (let i = 0; i < anchors.length; i++) {
    const p = parents[i];
    if (p < 0) continue;
    roots.push({
      from: [anchors[i].x, underY, anchors[i].z],
      to: [anchors[p].x, underY, anchors[p].z],
      radius: tipRadius * 1.6,
    });
  }

  return {
    limbs,
    stems,
    roots,
    tips: targets.map((t) => nodeOf.get(t)!),
    trunk: { x: mainIsland.anchor.x, z: mainIsland.anchor.z },
  };
}
