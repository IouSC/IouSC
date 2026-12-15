import type { ModuleTheme } from './types';
import { TAU, ball, disc, post, slab, stem } from './common';
import { pick, rand, randInt } from '../util/rng';

/** A skyline that reads as a QR code from the helicopter. */
export const city: ModuleTheme = {
  id: 'city',
  name: 'Skyline',
  industry: 'Architecture & Real Estate',
  blurb: 'Setback towers with glowing window bands and the odd antenna mast.',
  palette: { background: 0xeceef2, ground: 0xf6f7fa, structure: 0x2b3340 },
  maxHeight: 3.2,
  parts: () => [
    { name: 'tower-base', geometry: post(0.84, 0.84), color: 0x37414f, roughness: 0.6 },
    { name: 'tower-mid', geometry: post(0.62, 0.62), color: 0x2f3846, roughness: 0.6 },
    { name: 'tower-top', geometry: post(0.42, 0.42), color: 0x28303c, roughness: 0.55 },
    // A recessed groove between tower segments: glows from the side, and stays
    // completely hidden from directly above, where the code is read.
    { name: 'window-band', geometry: post(0.72, 0.72), color: 0xb9843f, roughness: 0.35, emissive: 0xffb347, emissiveIntensity: 0.8, castShadow: false },
    { name: 'mast', geometry: stem(0.015, 0.035, 5), color: 0x4a5462, roughness: 0.4, castShadow: false },
  ],
  build(ctx, out) {
    const { rng, x, z } = ctx;
    const anim = { kind: 'bob' as const, amp: rand(rng, 0.008, 0.025), speed: rand(rng, 0.4, 0.8), phase: rng() * TAU };
    const h1 = rand(rng, 0.6, 1.5);
    // The base is stacked in segments with a lit groove between each pair.
    const grooves = randInt(rng, 1, 3);
    const grooveH = 0.05;
    const segment = Math.max(0.12, (h1 - grooves * grooveH) / (grooves + 1));
    let y = 0;
    for (let i = 0; i <= grooves; i++) {
      out.push({ part: 0, position: [x, y, z], scale: [1, segment, 1], anim: { ...anim } });
      y += segment;
      if (i < grooves) {
        out.push({ part: 3, position: [x, y, z], scale: [1, grooveH, 1], anim: { ...anim } });
        y += grooveH;
      }
    }
    if (rng() < 0.7) {
      const h2 = rand(rng, 0.3, 1.0);
      out.push({ part: 1, position: [x, y, z], scale: [1, h2, 1], anim: { ...anim } });
      y += h2;
      if (rng() < 0.5) {
        const h3 = rand(rng, 0.2, 0.7);
        out.push({ part: 2, position: [x, y, z], scale: [1, h3, 1], anim: { ...anim } });
        y += h3;
      }
    }
    if (rng() < 0.35) {
      out.push({ part: 4, position: [x, y, z], scale: [1, rand(rng, 0.25, 0.7), 1], anim: { ...anim } });
    }
  },
};

/** Meshing gear trains — neighbouring gears turn in opposite directions. */
export const gears: ModuleTheme = {
  id: 'gears',
  name: 'Gearworks',
  industry: 'Manufacturing & Robotics',
  blurb: 'Toothed wheels on posts, counter-rotating like a real gear train.',
  palette: { background: 0xf0eeea, ground: 0xfaf8f4, structure: 0x3b3630 },
  maxHeight: 1.4,
  parts: () => [
    { name: 'post', geometry: stem(0.07, 0.09, 8), color: 0x3c3833, roughness: 0.6, metalness: 0.3 },
    { name: 'gear-body', geometry: disc(0.28, 18), color: 0x4a443c, roughness: 0.45, metalness: 0.55 },
    { name: 'gear-tooth', geometry: slab(0.12, 0.14, 0.14), color: 0x565046, roughness: 0.45, metalness: 0.55 },
    { name: 'hub', geometry: disc(0.1, 10), color: 0x6b6355, roughness: 0.35, metalness: 0.7 },
  ],
  build(ctx, out) {
    const { rng, x, z, row, col } = ctx;
    const dir = (row + col) % 2 === 0 ? 1 : -1;
    const y = rand(rng, 0.22, 0.75);
    const teeth = randInt(rng, 8, 10);
    const speed = 0.55;
    const anim = { kind: 'spin' as const, amp: dir, speed, phase: rng() * TAU };
    out.push({ part: 0, position: [x, 0, z], scale: [1, y, 1] });
    out.push({ part: 1, position: [x, y, z], scale: [1, 0.15, 1], anim: { ...anim } });
    for (let i = 0; i < teeth; i++) {
      const a = (i / teeth) * TAU;
      out.push({
        part: 2,
        position: [x + Math.cos(a) * 0.31, y + 0.075, z + Math.sin(a) * 0.31],
        rotation: [0, -a, 0],
        anim: { ...anim, pivotX: x, pivotZ: z, kind: 'orbit' as const },
      });
    }
    out.push({ part: 3, position: [x, y + 0.15, z], scale: [1, 0.09, 1], anim: { ...anim } });
  },
};

const TRACE = [0x2f4a3d, 0x35564a, 0x294038];

/** Board-level components: packages, capacitors and blinking indicators. */
export const circuit: ModuleTheme = {
  id: 'circuit',
  name: 'Circuit',
  industry: 'Electronics & Semiconductors',
  blurb: 'Chip packages, electrolytics and status LEDs pulsing on a board.',
  palette: { background: 0xedf1ee, ground: 0xf6f9f6, structure: 0x24382f },
  maxHeight: 1.1,
  parts: () => [
    { name: 'pad', geometry: post(0.84, 0.84), color: 0x2f4a3d, roughness: 0.85 },
    { name: 'package', geometry: post(0.6, 0.6), color: 0x22282b, roughness: 0.55 },
    { name: 'pin', geometry: slab(0.09, 0.05, 0.14), color: 0x8a8f7d, roughness: 0.3, metalness: 0.8, castShadow: false },
    { name: 'capacitor', geometry: stem(0.19, 0.19, 12), color: 0x2c3f52, roughness: 0.45 },
    { name: 'led', geometry: ball(0.13, 10, 8), color: 0x3fa87a, roughness: 0.25, emissive: 0x27d18a, emissiveIntensity: 0.85 },
  ],
  build(ctx, out) {
    const { rng, x, z } = ctx;
    out.push({ part: 0, position: [x, 0, z], scale: [1, 0.07, 1], color: pick(rng, TRACE) });
    const roll = rng();
    if (roll < 0.5) {
      const h = rand(rng, 0.16, 0.3);
      out.push({
        part: 1,
        position: [x, 0.07, z],
        rotation: [0, rng() < 0.5 ? 0 : Math.PI / 2, 0],
        scale: [1, h, 1],
        anim: { kind: 'bob', amp: 0.02, speed: rand(rng, 0.8, 1.4), phase: rng() * TAU },
      });
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU + Math.PI / 4;
        out.push({ part: 2, position: [x + Math.cos(a) * 0.33, 0.1, z + Math.sin(a) * 0.33], rotation: [0, -a, 0] });
      }
    } else if (roll < 0.8) {
      const h = rand(rng, 0.35, 0.75);
      out.push({ part: 3, position: [x, 0.07, z], scale: [1, h, 1] });
      out.push({ part: 3, position: [x, 0.07 + h, z], scale: [1.05, 0.05, 1.05], color: 0x9aa7b3 });
    } else {
      const h = rand(rng, 0.25, 0.5);
      out.push({ part: 3, position: [x, 0.07, z], scale: [0.45, h, 0.45], color: 0x2b3540 });
      // Offset so the brightest thing on the module is never its centre —
      // that is the pixel a decoder samples.
      const a = rng() * TAU;
      out.push({
        part: 4,
        position: [x + Math.cos(a) * 0.22, 0.07 + h + 0.08, z + Math.sin(a) * 0.22],
        anim: { kind: 'pulse', amp: 0.22, speed: rand(rng, 1.5, 3), phase: rng() * TAU, pivotY: 0.07 + h },
      });
    }
  },
};
