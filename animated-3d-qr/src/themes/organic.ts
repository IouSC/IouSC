import type { OrganismTheme, Placement } from './types';
import { TAU, aim, ball, limb } from './common';
import { growSkeleton, type SkeletonSegment } from '../scene/skeleton';
import { pick, rand } from '../util/rng';

const LEAF = [0x2f6d43, 0x27603b, 0x35784a, 0x1f5334, 0x3d854f];

/**
 * One tree, not a field of them.
 *
 * A banyan is the honest shape for this problem: limbs may only travel between
 * dark modules that touch, because anything crossing a light module — even a
 * hairline — stops the code scanning. A QR code's dark modules come in dozens
 * of separate islands, so the crown is carried on aerial roots that drop
 * through the plate and join up out of sight, exactly as a real banyan holds
 * its canopy up on prop roots.
 */
export const banyan: OrganismTheme = {
  id: 'banyan',
  name: 'Banyan',
  industry: 'Nature & Sustainability',
  blurb: 'One tree: a braided trunk, a domed crown, and aerial roots holding it up.',
  style: 'organism',
  palette: { background: 0xeef2ee, ground: 0xf4f6f2, structure: 0x3b4a3d },
  maxHeight: 10,
  parts: () => [
    { name: 'wood', geometry: limb(6), color: 0x4a3527, roughness: 0.95 },
    { name: 'canopy', geometry: ball(0.46, 8, 6), color: 0x2f6d43, roughness: 0.85, flatShading: true },
  ],
  grow(ctx, out) {
    const { rng, extent, heightScale } = ctx;
    const canopyY = extent * 0.2 * heightScale;
    const skeleton = growSkeleton(ctx.targets, ctx.size, {
      rng,
      canopyY,
      tipRadius: 0.055,
      taper: 2.4,
      crown: 0.34,
      jitter: 0.12,
      maxRadius: 0.4,
    });

    // The whole tree leans as one body, pivoting on its own trunk; the foliage
    // is given a little more travel than the wood it hangs from.
    const wind = {
      kind: 'sway' as const,
      speed: 0.85,
      phase: 0,
      pivotY: 0,
      pivotX: skeleton.trunk.x,
      pivotZ: skeleton.trunk.z,
    };

    const wood = (segment: SkeletonSegment, extra?: Partial<Placement>) => {
      const [fx, fy, fz] = segment.from;
      const dx = segment.to[0] - fx;
      const dy = segment.to[1] - fy;
      const dz = segment.to[2] - fz;
      const length = Math.hypot(dx, dy, dz);
      if (length < 1e-4) return;
      out.push({
        part: 0,
        position: [fx, fy, fz],
        rotation: aim(dx, dy, dz),
        scale: [segment.radius, length, segment.radius],
        anim: { ...wind, amp: 0.016 },
        ...extra,
      });
    };

    for (const segment of skeleton.limbs) wood(segment);
    for (const segment of skeleton.roots) wood(segment);

    for (const segment of skeleton.stems) {
      const isTrunk =
        Math.abs(segment.from[0] - skeleton.trunk.x) < 1e-6 &&
        Math.abs(segment.from[2] - skeleton.trunk.z) < 1e-6;
      if (!isTrunk) {
        wood(segment);
        continue;
      }
      // A banyan's trunk is a braid of fused stems rather than one column.
      const strands = 6;
      for (let i = 0; i < strands; i++) {
        const a = (i / strands) * TAU + rng();
        const spread = rand(rng, 0.1, 0.24);
        wood({
          from: [segment.from[0] + Math.cos(a) * spread, segment.from[1], segment.from[2] + Math.sin(a) * spread],
          to: [
            segment.to[0] + Math.cos(a) * spread * 0.25,
            segment.to[1] - rand(rng, 0, 0.6),
            segment.to[2] + Math.sin(a) * spread * 0.25,
          ],
          radius: rand(rng, 0.12, 0.2),
        });
      }
    }

    // Foliage is layered rather than one blob per module: a crown with depth
    // reads as a canopy, and it clothes the roots passing through it.
    for (const tip of skeleton.tips) {
      const blobs = rng() < 0.5 ? 4 : 3;
      for (let i = 0; i < blobs; i++) {
        const s = rand(rng, 0.88, 1.0) * (i === 0 ? 1 : rand(rng, 0.66, 0.92));
        out.push({
          part: 1,
          position: [
            tip.x + (i === 0 ? 0 : rand(rng, -0.06, 0.06)),
            tip.y + (i === 0 ? 0.05 : rand(rng, -0.9, 0.4)),
            tip.z + (i === 0 ? 0 : rand(rng, -0.06, 0.06)),
          ],
          scale: [s, s, s],
          color: pick(rng, LEAF),
          anim: { ...wind, amp: 0.026, phase: (rng() * TAU) / 40 },
        });
      }
    }
  },
};
