import type { ModuleTheme } from './types';
import { TAU, ball, spire, stem } from './common';
import { pick, rand } from '../util/rng';

const LEAF = [0x2f6d43, 0x27603b, 0x35784a, 0x1f5334, 0x3d854f];
const NEEDLE = [0x1f5136, 0x24603d, 0x1a4630];

/** The classic: a forest that reads as a QR code from above. */
export const forest: ModuleTheme = {
  id: 'forest',
  name: 'Forest',
  industry: 'Nature & Sustainability',
  blurb: 'Broadleaf and conifer canopies swaying in the wind — the original tree code.',
  palette: { background: 0xeef2ee, ground: 0xf4f6f2, structure: 0x3b4a3d },
  maxHeight: 2.4,
  parts: () => [
    { name: 'trunk', geometry: stem(0.06, 0.095, 6), color: 0x4a3527, roughness: 0.95 },
    { name: 'canopy', geometry: ball(0.4, 8, 6), color: 0x2f6d43, roughness: 0.85, flatShading: true },
    { name: 'conifer', geometry: spire(0.42, 7), color: 0x1f5136, roughness: 0.85, flatShading: true },
  ],
  build(ctx, out) {
    const { rng, x, z } = ctx;
    const phase = rng() * TAU;
    const sway = { kind: 'sway' as const, amp: rand(rng, 0.04, 0.085), speed: rand(rng, 0.8, 1.35), phase, pivotY: 0 };

    if (rng() < 0.42) {
      // conifer: a stubby trunk carrying one or two stacked cones
      const trunkH = rand(rng, 0.16, 0.3);
      out.push({ part: 0, position: [x, 0, z], scale: [1, trunkH, 1], anim: { ...sway } });
      const h = rand(rng, 0.85, 1.6);
      out.push({ part: 2, position: [x, trunkH, z], scale: [1, h, 1], color: pick(rng, NEEDLE), anim: { ...sway } });
      if (rng() < 0.55) {
        out.push({
          part: 2,
          position: [x, trunkH + h * 0.52, z],
          scale: [0.68, h * 0.72, 0.68],
          color: pick(rng, NEEDLE),
          anim: { ...sway },
        });
      }
      return;
    }

    const trunkH = rand(rng, 0.45, 0.95);
    out.push({ part: 0, position: [x, 0, z], scale: [1, trunkH, 1], anim: { ...sway } });
    const blobs = rng() < 0.5 ? 2 : 3;
    for (let i = 0; i < blobs; i++) {
      const s = rand(rng, 0.8, 1.05) * (i === 0 ? 1 : 0.82);
      out.push({
        part: 1,
        position: [
          x + rand(rng, -0.06, 0.06),
          trunkH + 0.26 + i * rand(rng, 0.14, 0.24),
          z + rand(rng, -0.06, 0.06),
        ],
        scale: [s, s, s],
        color: pick(rng, LEAF),
        anim: { ...sway },
      });
    }
  },
};
