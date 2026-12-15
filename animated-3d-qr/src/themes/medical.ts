import type { ModuleTheme } from './types';
import { TAU, ball, disc, slab, stem } from './common';
import { rand, randInt } from '../util/rng';

/** Lumbar-style vertebral columns: bodies, discs, pedicles, spinous process. */
export const spine: ModuleTheme = {
  id: 'spine',
  name: 'Spine',
  industry: 'Medical Technology',
  blurb: 'Stacked vertebral bodies with discs and spinous processes, breathing gently.',
  palette: { background: 0xeef1f5, ground: 0xf6f8fb, structure: 0x2f4256 },
  maxHeight: 1.4,
  parts: () => [
    { name: 'vertebral-body', geometry: disc(0.36, 16), color: 0x34485f, roughness: 0.72 },
    { name: 'intervertebral-disc', geometry: disc(0.4, 16), color: 0x5b7a99, roughness: 0.5 },
    { name: 'spinous-process', geometry: slab(0.3, 0.13, 0.22), color: 0x2c3d51, roughness: 0.75 },
    { name: 'pedicle', geometry: slab(0.13, 0.12, 0.2), color: 0x3d5670, roughness: 0.75 },
  ],
  build(ctx, out) {
    const { rng, x, z } = ctx;
    const yaw = (rng() < 0.5 ? 0 : Math.PI / 2) + rand(rng, -0.22, 0.22);
    const anim = { kind: 'sway' as const, amp: rand(rng, 0.018, 0.04), speed: rand(rng, 0.7, 1.1), phase: rng() * TAU, pivotY: 0 };
    const levels = randInt(rng, 2, 3);
    const dir = { x: -Math.sin(yaw), z: -Math.cos(yaw) };
    const side = { x: Math.cos(yaw), z: -Math.sin(yaw) };
    let y = 0;
    for (let i = 0; i <= levels; i++) {
      const bodyH = rand(rng, 0.19, 0.26);
      out.push({ part: 0, position: [x, y, z], rotation: [0, yaw, 0], scale: [1, bodyH, 1], anim: { ...anim } });
      const midY = y + bodyH * 0.55;
      out.push({
        part: 2,
        position: [x + dir.x * 0.34, midY, z + dir.z * 0.34],
        rotation: [0, yaw, 0],
        anim: { ...anim },
      });
      for (const s of [-1, 1]) {
        out.push({
          part: 3,
          position: [x + side.x * 0.26 * s + dir.x * 0.16, midY, z + side.z * 0.26 * s + dir.z * 0.16],
          rotation: [0, yaw, 0],
          anim: { ...anim },
        });
      }
      y += bodyH;
      if (i < levels) {
        const discH = 0.06;
        out.push({ part: 1, position: [x, y, z], rotation: [0, yaw, 0], scale: [1, discH, 1], anim: { ...anim } });
        y += discH;
      }
    }
  },
};

/** Molars, premolars and the occasional titanium implant. */
export const dental: ModuleTheme = {
  id: 'dental',
  name: 'Dental',
  industry: 'Medical Technology',
  blurb: 'Crowns, cusps and roots — with titanium implants scattered through the arch.',
  palette: { background: 0xeff3f4, ground: 0xf7fafa, structure: 0x27414c },
  maxHeight: 1.2,
  parts: () => [
    { name: 'root', geometry: stem(0.17, 0.08, 8), color: 0x2a3f4c, roughness: 0.85 },
    { name: 'crown', geometry: ball(0.4, 14, 10), color: 0x3a5566, roughness: 0.42 },
    { name: 'cusp', geometry: ball(0.12, 8, 6), color: 0x486a7d, roughness: 0.35 },
    { name: 'implant-post', geometry: stem(0.1, 0.12, 10), color: 0x5c6b76, roughness: 0.3, metalness: 0.75 },
    { name: 'implant-collar', geometry: disc(0.2, 12), color: 0x6d7d88, roughness: 0.25, metalness: 0.8 },
  ],
  build(ctx, out) {
    const { rng, x, z } = ctx;
    const anim = { kind: 'sway' as const, amp: rand(rng, 0.012, 0.03), speed: rand(rng, 0.9, 1.4), phase: rng() * TAU, pivotY: 0 };

    if (rng() < 0.16) {
      // implant: post, collar, then the restoration on top
      const postH = rand(rng, 0.4, 0.62);
      out.push({ part: 3, position: [x, 0, z], scale: [1, postH, 1], anim: { ...anim } });
      out.push({ part: 4, position: [x, postH, z], scale: [1, 0.08, 1], anim: { ...anim } });
      out.push({ part: 1, position: [x, postH + 0.28, z], scale: [1, 0.66, 1], anim: { ...anim } });
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * TAU + rng();
        out.push({
          part: 2,
          position: [x + Math.cos(a) * 0.19, postH + 0.42, z + Math.sin(a) * 0.19],
          anim: { ...anim },
        });
      }
      return;
    }

    const rootH = rand(rng, 0.3, 0.5);
    const roots = rng() < 0.6 ? 2 : 1;
    const yaw = rng() * TAU;
    for (let i = 0; i < roots; i++) {
      const a = yaw + i * Math.PI;
      const off = roots === 1 ? 0 : 0.14;
      out.push({
        part: 0,
        position: [x + Math.cos(a) * off, 0, z + Math.sin(a) * off],
        scale: [roots === 1 ? 1.15 : 1, rootH, roots === 1 ? 1.15 : 1],
        anim: { ...anim },
      });
    }
    const crownY = rootH + 0.16;
    out.push({ part: 1, position: [x, crownY, z], scale: [1, rand(rng, 0.58, 0.7), 1], anim: { ...anim } });
    const cusps = randInt(rng, 3, 4);
    for (let i = 0; i < cusps; i++) {
      const a = yaw + (i / cusps) * TAU;
      out.push({
        part: 2,
        position: [x + Math.cos(a) * 0.2, crownY + 0.16, z + Math.sin(a) * 0.2],
        scale: rand(rng, 0.85, 1.15),
        anim: { ...anim },
      });
    }
  },
};

/** Long-bone segments alongside plates, screws and washers. */
export const orthopedics: ModuleTheme = {
  id: 'orthopedics',
  name: 'Orthopedics',
  industry: 'Medical Technology',
  blurb: 'Long bones and titanium hardware — screws turning slowly in their washers.',
  palette: { background: 0xf0f1f3, ground: 0xf8f9fb, structure: 0x33414d },
  maxHeight: 1.5,
  parts: () => [
    { name: 'shaft', geometry: stem(0.16, 0.18, 12), color: 0x3a4854, roughness: 0.8 },
    { name: 'epiphysis', geometry: ball(0.38, 14, 10), color: 0x44535f, roughness: 0.78 },
    { name: 'screw', geometry: stem(0.07, 0.12, 8), color: 0x63737f, roughness: 0.3, metalness: 0.8 },
    { name: 'screw-head', geometry: disc(0.19, 12), color: 0x76868a, roughness: 0.25, metalness: 0.85 },
    { name: 'washer', geometry: disc(0.4, 16), color: 0x4e5e6b, roughness: 0.3, metalness: 0.7 },
  ],
  build(ctx, out) {
    const { rng, x, z } = ctx;
    if (rng() < 0.7) {
      const anim = { kind: 'sway' as const, amp: rand(rng, 0.015, 0.035), speed: rand(rng, 0.7, 1.1), phase: rng() * TAU, pivotY: 0 };
      const shaftH = rand(rng, 0.45, 0.9);
      out.push({ part: 0, position: [x, 0, z], scale: [1, shaftH, 1], anim: { ...anim } });
      out.push({ part: 1, position: [x, 0.13, z], scale: [0.82, 0.62, 0.82], anim: { ...anim } });
      out.push({ part: 1, position: [x, shaftH, z], scale: [1, rand(rng, 0.62, 0.8), 1], anim: { ...anim } });
      return;
    }
    const spinDir = rng() < 0.5 ? 1 : -1;
    const anim = { kind: 'spin' as const, amp: spinDir, speed: rand(rng, 0.35, 0.7), phase: rng() * TAU };
    const h = rand(rng, 0.5, 0.95);
    out.push({ part: 4, position: [x, 0, z], scale: [1, 0.09, 1] });
    out.push({ part: 2, position: [x, 0.09, z], scale: [1, h, 1], anim: { ...anim } });
    out.push({ part: 3, position: [x, 0.09 + h, z], scale: [1, 0.1, 1], anim: { ...anim } });
  },
};

/** Double helices, one per module, turning in place. */
export const helix: ModuleTheme = {
  id: 'helix',
  name: 'DNA Helix',
  industry: 'Medical Technology',
  blurb: 'Rotating double helices with base-pair rungs across every module centre.',
  palette: { background: 0xedf1f6, ground: 0xf6f9fc, structure: 0x24405c },
  maxHeight: 1.3,
  parts: () => [
    { name: 'nucleotide', geometry: ball(0.135, 10, 8), color: 0x2f5d8a, roughness: 0.4 },
    { name: 'base-pair', geometry: slab(0.46, 0.075, 0.075), color: 0x4d7fa2, roughness: 0.5 },
    { name: 'anchor', geometry: disc(0.34, 14), color: 0x2a3f52, roughness: 0.7 },
  ],
  build(ctx, out) {
    const { rng, x, z } = ctx;
    const dir = rng() < 0.5 ? 1 : -1;
    const anim = { kind: 'orbit' as const, amp: dir, speed: rand(rng, 0.35, 0.6), phase: rng() * TAU, pivotX: x, pivotZ: z };
    out.push({ part: 2, position: [x, 0, z], scale: [1, 0.08, 1] });
    const rungs = randInt(rng, 5, 8);
    const step = rand(rng, 0.12, 0.15);
    const radius = 0.23;
    const a0 = rng() * TAU;
    for (let i = 0; i < rungs; i++) {
      const y = 0.12 + i * step;
      const a = a0 + i * 0.62;
      out.push({ part: 1, position: [x, y, z], rotation: [0, -a, 0], anim: { ...anim } });
      for (const s of [1, -1]) {
        out.push({
          part: 0,
          position: [x + Math.cos(a) * radius * s, y, z + Math.sin(a) * radius * s],
          anim: { ...anim },
        });
      }
    }
  },
};

/** Ball-and-stick compounds with orbiting satellites. */
export const molecule: ModuleTheme = {
  id: 'molecule',
  name: 'Molecule',
  industry: 'Medical Technology',
  blurb: 'Ball-and-stick compounds on pedestals, electrons sweeping around each nucleus.',
  palette: { background: 0xeef0f6, ground: 0xf7f8fc, structure: 0x27395c },
  maxHeight: 1.4,
  parts: () => [
    { name: 'pedestal', geometry: stem(0.06, 0.09, 8), color: 0x24384d, roughness: 0.8 },
    { name: 'nucleus', geometry: ball(0.26, 14, 10), color: 0x2e4f75, roughness: 0.35 },
    { name: 'satellite', geometry: ball(0.15, 10, 8), color: 0x40819f, roughness: 0.35 },
    { name: 'bond', geometry: slab(0.3, 0.055, 0.055), color: 0x51708c, roughness: 0.5 },
  ],
  build(ctx, out) {
    const { rng, x, z } = ctx;
    const stemH = rand(rng, 0.32, 0.7);
    const y = stemH + 0.26;
    const dir = rng() < 0.5 ? 1 : -1;
    const anim = { kind: 'orbit' as const, amp: dir, speed: rand(rng, 0.4, 0.8), phase: rng() * TAU, pivotX: x, pivotZ: z };
    out.push({ part: 0, position: [x, 0, z], scale: [1, stemH, 1] });
    out.push({
      part: 1,
      position: [x, y, z],
      anim: { kind: 'pulse', amp: 0.05, speed: rand(rng, 1.2, 2), phase: rng() * TAU, pivotY: y },
    });
    const n = randInt(rng, 3, 4);
    const a0 = rng() * TAU;
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * TAU;
      out.push({ part: 3, position: [x + Math.cos(a) * 0.16, y, z + Math.sin(a) * 0.16], rotation: [0, -a, 0], anim: { ...anim } });
      out.push({ part: 2, position: [x + Math.cos(a) * 0.31, y, z + Math.sin(a) * 0.31], anim: { ...anim } });
    }
  },
};
