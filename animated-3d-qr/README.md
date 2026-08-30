# Animated 3D QR Studio

Turn a link into an **animated 3D sculpture that is still a working QR code when
you look at it from straight above** — then export it as an MP4, GIF, PNG, GLB
or USDZ you can carry around on an iPhone.

Same idea as the tree-shaped animated codes you may have seen, with one
difference: the sculpture is **pluggable**, so the code can be built out of
whatever your industry actually cares about. Eleven styles ship today,
including five for medical technology.

Themes come in two kinds, and each declares which it is:

- **Per-module** (ten of them) — one self-contained object per dark module: a
  vertebra, a tooth, a gear. Nothing crosses a cell boundary, so scannability
  is structural and adding a theme cannot break a code.
- **One piece** (marked in the picker) — a *single connected structure* whose
  extremities land on the modules. **Banyan** is one tree, not a field of
  little trees: a braided trunk, a domed crown, and prop roots holding it up.

```
              ▲  studio view                    ▲  top view
              │  trees / vertebrae / gears      │  a plain, scannable QR code
              │  swaying, spinning, growing     │  (this is what a camera reads)
```

![The ten sculpture styles, all encoding the same link](docs/themes.png)

---

## Why it scans

A QR reader only cares about one thing: seen from above, is each dark module
dark and each light module light? So the renderer treats the top-down
orthographic projection as the source of truth.

| Rule | How it is enforced |
| --- | --- |
| Every dark module is covered | Each dark module is embossed with a flat tile (98 % of a cell) that the sculpture stands on — so the top-down silhouette *is* the code, whatever the theme does above it |
| Light modules stay light | Themes keep their geometry inside the module footprint (~0.8 of a cell), sway amplitudes are small, and nothing is placed on a light module |
| Corner markers are unmistakable | The three finder patterns are rendered as solid platforms by default |
| Motion never breaks a read | The top view (and the first/last frame of every clip) uses the **neutral pose** — animation amplitude ramps to zero |
| Shadows never fake a dark module | The view fades to flat, shadowless lighting as the camera flattens |
| A bright accent can't punch a hole in a module | Every module colour is pulled below a fixed luminance for the scanning view, so chrome, enamel and glowing windows are safe |
| Trust, but verify | **Verify it scans** renders the top-down frame and decodes it with a real QR decoder ([jsQR](https://github.com/cozmo/jsQR)) |

Error correction defaults to level **H** (30 % recoverable), which is what makes
a sculpted code forgiving in the real world.

Turning **embossed module tiles** off gives pure floating shapes. It reads for
square-footprint themes like Blocks, but rounded silhouettes (trees, vertebrae,
molecules) leave gaps between modules that decoders often refuse — always run
*Verify it scans* before publishing a tile-less code.

---

## Styles

| Style | Industry | What each module becomes |
| --- | --- | --- |
| **Blocks** | Universal | Extruded modules with bevelled caps — the safest, highest-contrast look |
| **Forest** | Nature & sustainability | Broadleaf canopies and conifers swaying in the wind |
| **Banyan** *(one piece)* | Nature & sustainability | A single tree: braided trunk, domed crown, aerial roots |
| **Spine** | Medical technology | Vertebral bodies, intervertebral discs, pedicles, spinous processes |
| **Dental** | Medical technology | Crowns and cusps on roots, with titanium implants mixed in |
| **Orthopedics** | Medical technology | Long-bone segments plus screws turning in their washers |
| **DNA Helix** | Medical technology | Double helices with base-pair rungs, rotating in place |
| **Molecule** | Medical technology | Ball-and-stick compounds with orbiting satellites |
| **Skyline** | Architecture & real estate | Setback towers, glowing window bands, antenna masts |
| **Gearworks** | Manufacturing & robotics | Toothed wheels that counter-rotate like a real gear train |
| **Circuit** | Electronics & semiconductors | Chip packages, electrolytics and pulsing status LEDs |

Adding your own is a single file — see [Writing a theme](#writing-a-theme).

---

## Exports, and getting them onto an iPhone

| Export | Format | Use it for |
| --- | --- | --- |
| **Animated video** | MP4 (H.264) via WebCodecs; MediaRecorder fallback | Instagram, LinkedIn, Messages, a screen in a booth |
| **Animated GIF** | GIF | Email signatures, Slack, chat |
| **Top-view PNG** | PNG, 2048² | The scannable still, rendered from the 3D scene |
| **Plain QR PNG** | PNG, 2048² | Print-safe fallback, no 3D at all |
| **USDZ** | USDZ | **AR Quick Look** — tap it on an iPhone and the code stands on your desk |
| **GLB** | glTF binary | Blender, Unity, three.js, product pages |

On iPhone the app uses the **Web Share API**: after an export finishes, tap
**Share…** and pick *Save Video* / *Save Image* to drop it into Photos, or send
it straight to a chat. (The share sheet is opened from that second tap on
purpose — iOS discards the original tap's permission during a long render.)

Every clip starts and ends flat on the code, so a viewer can always scan the
first or last frame — and a paused video is a working QR code.

---

## Running it

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + production bundle into dist/
npm run preview    # serve the production bundle on :4173
```

End-to-end check (headless Chromium: decodes every theme from the top view and
runs each exporter):

```bash
npm run build && npm run preview &
node scripts/smoke.mjs http://localhost:4173/
```

Settings live in the URL hash, so a configured code is a shareable link.

---

## Why a single organism is built the way it is

A one-piece theme cannot simply grow a tree and hope. Measured, not assumed:
**anything drawn above the plate and over a light module stops the code being
readable** — a limb 0.05 modules wide (5 % of a cell) leaves every module
centre reading correctly and still defeats the decoder's pattern detection.
Straight branches sprawling across the code, however delicate, are not
compatible with scanning it from above.

So the structure is built in two halves:

- **Above the plate**, a limb may only step between dark modules that share an
  edge — where the code's own tiles hide it completely.
- The dark modules of a QR code are not one region: a 29 × 29 code typically
  breaks into ~60 islands, 25 of them a single module. Each island therefore
  drops **one vertical stem** — invisible from above, since it stands on a dark
  module — and the islands are joined **under the plate**, out of sight.

Which is exactly how a banyan works, so that is what the first one-piece theme
is. The constraint chose the species.

## Writing a theme

A theme is declarative: it lists the parts it needs, then, for each dark
module, emits placements. The builder batches everything into one
`InstancedMesh` per part and animates the instance matrices, so a 45×45 code
with several thousand pieces still runs at 60 fps.

```ts
import type { Theme } from './types';
import { ball, stem } from './common';
import { rand } from '../util/rng';

export const lollipops: Theme = {
  id: 'lollipops',
  name: 'Lollipops',
  industry: 'Retail',
  blurb: 'One sweet per module.',
  palette: { background: 0xeef0f3, ground: 0xf8f9fb, structure: 0x22262e },
  maxHeight: 1.6,
  parts: () => [
    { name: 'stick', geometry: stem(0.05, 0.06, 6), color: 0x2b3038 },
    { name: 'candy', geometry: ball(0.38, 14, 10), color: 0x263043 },
  ],
  build(ctx, out) {
    const { rng, x, z } = ctx;                      // x/z are the module centre
    const h = rand(rng, 0.5, 1.1);
    const anim = { kind: 'sway' as const, amp: 0.06, speed: 1, phase: rng() * 6.28, pivotY: 0 };
    out.push({ part: 0, position: [x, 0, z], scale: [1, h, 1], anim });
    out.push({ part: 1, position: [x, h + 0.3, z], anim });
  },
};
```

Register it in `src/themes/index.ts` and it appears in the picker, grouped by
`industry`.

A one-piece theme instead declares `style: 'organism'` and implements
`grow(ctx, out)`, which is called once with every dark module as a target and
emits the whole sculpture in world space. `src/scene/skeleton.ts` does the
structural work — islands, spanning limbs, stems and hidden roots — so a new
one-piece theme is mostly a matter of what you hang on it.

Two rules keep a theme scannable:

1. **Stay inside the cell.** Anything visible from above should sit within
   roughly a 0.8-unit footprint centred on `(ctx.x, ctx.z)` — a module is 1 unit
   wide, so wider geometry bleeds onto a light neighbour.
2. **Cover the middle.** Decoders sample the centre of a module, so a ring of
   parts with a hole in the middle (a bare helix, say) needs something crossing
   the centre. This is what keeps a theme readable with the embossed tiles
   switched off.

`ctx` also carries `role` (whether the module is part of a finder, timing or
alignment pattern), `neighbours`, `noise` and `radial`, if you want the sculpture
to react to the structure of the code.

Motion kinds available per placement: `sway` (tips around a pivot), `bob`,
`spin` (turns on its own axis), `orbit` (turns around the module's axis, moving
position with it) and `pulse`. All of them scale to zero in the top view.

A placement's optional `color` is a per-instance tint *multiplied* with the
part colour, so tints can only darken — useful for scattering shades of green
through a canopy without any risk to the code.

---

## How it fits together

```
src/
  qr/matrix.ts      encode text → module grid + which modules are function patterns
  qr/verify.ts      decode a rendered frame with jsQR (the honesty check)
  themes/           one file per family; declarative parts + placements
  scene/skeleton.ts the connected structure behind one-piece themes
  scene/build.ts    grid + theme → InstancedMeshes, base plate, solid finders
  scene/animator.ts per-instance motion, neutral-pose settling, grow-in intro
  scene/viewer.ts   renderer, studio/top cameras, cinematic path, offline frames
  export/           mp4 · gif · png · glb · usdz · share sheet
  main.ts           the studio UI
```

## Known limits

- **USDZ is a still pose.** AR Quick Look gets the sculpture as it stands when
  you export it; the animation lives in the video and GIF.
- **Tile-less codes are fragile.** Rounded silhouettes without the embossed
  tiles frequently fail to decode — the app says so, and *Verify it scans* is
  the arbiter.
- **WebM is a poor fallback on iOS.** Browsers without WebCodecs and without
  MP4 recording produce WebM, which iPhones will not save to Photos; use the
  GIF export there.
- **Very long payloads make small modules.** Past roughly 150 characters the
  code climbs into higher versions, the sculpture gets dense, and printing it
  small stops being realistic.

## Browser support

Chrome, Edge, Safari 16.4+ and Firefox for the studio and every image export.
MP4 export uses WebCodecs where available (Chrome, Edge, Safari 16.4+) and falls
back to MediaRecorder elsewhere, which may produce WebM instead — use the GIF
export if you need a file that plays anywhere.

## Licence

MIT.
