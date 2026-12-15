# Arbor — living QR codes

Grow a link into a tree. From any side it is a tree in blossom on a floating
island; from straight above, its canopy is a working QR code. Export the
reveal as a video, a GIF, a still, or an AR model for iPhone.

![A cherry tree in blossom on a floating island](docs/hero.jpg)

## The idea

A QR code is read from directly above, and a scanner only asks one thing of
every module: is it dark or light?

The obvious way to build a tree out of that is to put foliage on the dark
modules and leave the light ones empty. It does not work. The branches have to
cross the gaps, and anything drawn over a light module — even a twig 5 % of a
module wide — stops the code scanning. You end up with a field of little
trees, or a thicket of poles, but not a tree.

Arbor paints the light modules too. **Dark leaf and pale blossom together make
one continuous canopy.** From above, that canopy is the code. Underneath it,
the trunk and boughs are free to fork and sprawl like a real tree's, because
nothing under a closed canopy can be seen from the sky.

![The reveal: flat code, dolly out, tree](docs/reveal.jpg)

Every clip opens flat on the code, pulls back through a dolly zoom as the
camera tilts, circles the tree down to eye level, and closes flat on the code
again — so the first and last frame of any export is something you can scan.

## Seasons

![Four seasons, and what a scanner sees of each](docs/seasons.jpg)

| | Dark modules | Light modules | Falling |
| --- | --- | --- | --- |
| **Sakura** | deep green leaf | cherry blossom | petals |
| **Magnolia** | glossy summer leaf | cream bloom | petals |
| **Maple** | burgundy and ember | pale gold | leaves |
| **Frost** | dark evergreen | fresh snow | snow |

Each tree is grown from the link itself: the code decides where leaf and
blossom go, and a seed decides everything else — how the trunk leans, where the
boughs fork, how the crown bulges. *Regrow* tries another seed.

## Keeping it scannable

Looking like a tree and reading like a code pull in opposite directions. These
are the things that reconcile them, all found by measuring rather than
guessing:

- **A closed canopy.** Every module in the code and its quiet zone carries a
  clump, so there is never a gap to see the wood through.
- **Cushions, not balls.** Round clumps must overlap heavily to close a
  canopy, and wherever two overlap the taller one wins — so on a domed crown
  every module edge slides downhill. The clumps over the code have a
  rounded-square footprint only slightly wider than a module, which pins the
  edges in place however steep the crown is. That is what lets the crown be a
  real dome instead of a tabletop.
- **Everything underneath stays underneath.** Inner foliage is placed against
  the lowest point of the canopy around it, never the height at its centre.
- **A scanning look.** As the camera flattens, light goes shadowless, leaf
  tones even out and darken, blossom pales, falling petals vanish, and wind
  only ever moves clumps vertically — which, seen from above, moves nothing.
- **An orthographic top view.** The scan frames have no perspective, so the
  dome does not distort the code.
- **Supersampled captures.** A canopy is all small silhouettes; it was their
  aliasing, not the tree, that made marginal frames fail.
- **Verified, not assumed.** The pill in the corner renders the top view and
  decodes it with a real QR reader ([jsQR](https://github.com/cozmo/jsQR)) at
  several sizes, every time the tree changes.

## Taking it with you

| Export | Format | For |
| --- | --- | --- |
| **Video** | MP4 (H.264), square, story, portrait or wide | Photos, Messages, Instagram, a booth screen |
| **GIF** | GIF | email, Slack, chat |
| **Portrait of the tree** | PNG | a still of the 3D view |
| **Scan still** | PNG, 2048² | the top view, straight down |
| **AR for iPhone** | USDZ | Quick Look places the tree on your desk |
| **3D model** | GLB | Blender, Unity, the web |
| **Plain QR** | PNG | a print-safe fallback |

On an iPhone, exports go through the share sheet: tap **Share…** when a file
is ready and choose *Save Video* or *Save Image*.

## Classic sculptures

The earlier style is still here under **More**: one small object on every dark
module, standing on a plate — vertebrae, teeth, bone screws, helices,
molecules, towers, gears, chips. They are simpler and stricter than the trees,
and useful when the subject matters more than the scene.

## Running it

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + production bundle into dist/
npm run preview    # serve the production bundle on :4173
```

The end-to-end check drives a headless browser through every theme and every
exporter, decoding each top view as it goes:

```bash
npm run build && npm run preview &
node scripts/smoke.mjs http://localhost:4173/
```

Settings live in the URL hash, so a grown tree is a shareable link.

## How it fits together

```
src/
  qr/matrix.ts        text → module grid
  qr/verify.ts        decode a rendered frame with jsQR, at several scales
  tree/geometry.ts    carved limbs, the island, leaf clumps and cushions
  themes/tree.ts      the tree: crown field, wood, canopy, seasons
  themes/*.ts         the classic per-module sculptures
  scene/build.ts      theme → instanced meshes, scan tones
  scene/animator.ts   wind, falling petals, the growing-in
  scene/viewer.ts     sky, light, camera rig, dolly zoom, captures
  export/             mp4 · gif · png · glb · usdz · share sheet
  main.ts             the interface
```

A tree is a *scene theme*: it implements `grow(ctx, out)`, is handed the whole
code, and is responsible for every module, dark and light. A classic sculpture
is a *module theme*: it implements `build(ctx, out)` and is called once per
dark module. Both declare their parts and emit placements; the builder turns
those into instanced meshes and the animator moves them.

## Limits worth knowing

- **AR is a still pose, seen in perspective.** A phone held close above the AR
  tree sees the dome with parallax; scanning it works best from a little
  distance, or use the scan still.
- **Model exports carry a lighter canopy.** On screen the tree is about 4,500
  instanced pieces, which costs almost nothing; baked into a file that is half
  a million triangles. The USDZ and GLB use simpler clumps and leave out the
  grass, sprigs and falling petals, which brings them to roughly 7–8 MB.
- **Long links grow big trees.** The crown scales with the code, and a long
  URL means more, smaller modules. Past roughly 150 characters, shorten the
  link first.
- **WebM is a poor fallback on iOS.** Browsers without WebCodecs or MP4
  recording produce WebM, which iPhones will not save to Photos; use the GIF.

## Licence

MIT.
