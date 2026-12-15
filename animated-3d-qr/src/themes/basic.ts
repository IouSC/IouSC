import type { ModuleTheme } from './types';
import { TAU, post, slab } from './common';
import { rand } from '../util/rng';

/** The safest, most scannable look: extruded blocks with a chamfered cap. */
export const blocks: ModuleTheme = {
  id: 'blocks',
  name: 'Blocks',
  industry: 'Universal',
  blurb: 'Extruded modules with bevelled caps — maximum contrast, scans anywhere.',
  palette: { background: 0xeef0f3, ground: 0xf8f9fb, structure: 0x1d232b },
  maxHeight: 2.4,
  parts: () => [
    { name: 'block', geometry: post(0.88, 0.88), color: 0x232a33, roughness: 0.65 },
    { name: 'cap', geometry: slab(0.7, 0.07, 0.7), color: 0x39424e, roughness: 0.45 },
  ],
  build(ctx, out) {
    const { rng, x, z, noise } = ctx;
    const h = 0.5 + noise * 1.5;
    const anim = { kind: 'bob' as const, amp: rand(rng, 0.02, 0.07), speed: rand(rng, 0.6, 1.2), phase: rng() * TAU };
    out.push({ part: 0, position: [x, 0, z], scale: [1, h, 1], anim: { ...anim } });
    out.push({ part: 1, position: [x, h + 0.035, z], anim: { ...anim } });
  },
};
