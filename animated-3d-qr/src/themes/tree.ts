import * as THREE from 'three';
import type { OrganismContext, OrganismExtras, OrganismTheme, Placement } from './types';
import { TAU } from './common';
import {
  MeshBuilder,
  addLimb,
  buildIsland,
  foliageBlob,
  foliageCushion,
  makeNoise,
  turfHeight,
} from '../tree/geometry';
import { makeRng, pick, rand, type Rng } from '../util/rng';

/**
 * A tree whose crown is the code.
 *
 * The earlier attempts drew only the dark modules, which left every branch
 * exposed over the light ones — and anything over a light module stops a code
 * scanning. This tree paints the light modules too: dark leaves and pale
 * blossom together make one continuous canopy. From above that canopy is the
 * code; underneath it the trunk and boughs are free to sprawl like a real
 * tree's, because nothing below a closed canopy can be seen from the sky.
 */
export interface Season {
  id: string;
  name: string;
  blurb: string;
  /** Foliage that reads as a dark module. */
  dark: number[];
  /** Blossom, snow or pale leaf that reads as a light module. */
  light: number[];
  darkAccent: number;
  lightAccent: number;
  /** Foliage inside and underneath the crown — never seen from above. */
  under: number[];
  bark: [number, number];
  moss: number;
  grass: [number, number];
  grassShade: number;
  soil: number;
  rock: [number, number];
  /** What drifts down: petals, leaves or snow. */
  fall: number[];
  fallCount: number;
  sky: number;
  horizon: number;
  sun: number;
}

const SAKURA: Season = {
  id: 'sakura',
  name: 'Sakura',
  blurb: 'Spring. Deep green leaf and cherry blossom, petals coming down on the wind.',
  dark: [0x1f5235, 0x24603c, 0x1a4630, 0x2a6b43, 0x18402b],
  light: [0xffe4ec, 0xffd6e2, 0xfff0f4, 0xffcddc, 0xfff7f9],
  darkAccent: 0x3a8a55,
  lightAccent: 0xffb0c8,
  under: [0x1b4a30, 0x215a39, 0x163d28, 0xf7b9cc, 0xffd3e0],
  bark: [0x4b342b, 0x6a4b3c],
  moss: 0x54733f,
  grass: [0x86c06c, 0xa3d47c],
  grassShade: 0x5f9a5a,
  soil: 0x7a5a44,
  rock: [0x8d7f76, 0x4f4743],
  fall: [0xffd0de, 0xffe6ee, 0xffb9cd],
  fallCount: 170,
  sky: 0x8fc4f5,
  horizon: 0xffeaf1,
  sun: 0xfff1e0,
};

const SUMMER: Season = {
  id: 'summer',
  name: 'Magnolia',
  blurb: 'High summer. Glossy leaf and cream magnolia under a clear sky.',
  dark: [0x1d5a2a, 0x226732, 0x174a25, 0x2a7438, 0x134020],
  light: [0xfff8e3, 0xfffbee, 0xfff3d2, 0xffffff, 0xffefc4],
  darkAccent: 0x46a04e,
  lightAccent: 0xffe08a,
  under: [0x174a25, 0x1d5a2a, 0x123a1c, 0x2a7438, 0xfff0c9],
  bark: [0x54402f, 0x77604a],
  moss: 0x5d8a3c,
  grass: [0x6fbf55, 0x97d862],
  grassShade: 0x4a9447,
  soil: 0x80603f,
  rock: [0x94897a, 0x555049],
  fall: [0xfff6dc, 0xffffff, 0xd8f0b8],
  fallCount: 90,
  sky: 0x58aef2,
  horizon: 0xe9f7ff,
  sun: 0xfffbea,
};

const AUTUMN: Season = {
  id: 'autumn',
  name: 'Maple',
  blurb: 'Autumn. Burgundy and ember against pale gold, leaves letting go.',
  dark: [0x7d1f1b, 0x8f2a18, 0x6a1820, 0x9b3413, 0x5c141c],
  light: [0xfff3c8, 0xffeab0, 0xfff8dc, 0xffe39a, 0xfffbe8],
  darkAccent: 0xc8501a,
  lightAccent: 0xffc85a,
  under: [0x6a1820, 0x8f2a18, 0x4f1218, 0xb5471a, 0xf2c05a],
  bark: [0x3f2d26, 0x5e4436],
  moss: 0x6a6a38,
  grass: [0xb9b862, 0xd3c873],
  grassShade: 0x8f9452,
  soil: 0x6f4c36,
  rock: [0x8a7b6f, 0x4a403b],
  fall: [0xd9541e, 0xf2a23a, 0xa82a1c, 0xffd277],
  fallCount: 150,
  sky: 0xf3b27a,
  horizon: 0xfff0dc,
  sun: 0xffe2bd,
};

const WINTER: Season = {
  id: 'winter',
  name: 'Frost',
  blurb: 'Winter. Dark evergreen under fresh snow, flakes still falling.',
  dark: [0x163f3a, 0x1b4b45, 0x113330, 0x20564d, 0x0e2b29],
  light: [0xffffff, 0xf4f9ff, 0xeaf3ff, 0xfbfdff, 0xe3eefc],
  darkAccent: 0x2f7468,
  lightAccent: 0xd3e6fb,
  under: [0x113330, 0x163f3a, 0x0e2b29, 0x1b4b45, 0xe6f0fb],
  bark: [0x3b3431, 0x5a504b],
  moss: 0x8fa3b0,
  grass: [0xeef4fa, 0xfafcff],
  grassShade: 0xcfdcea,
  soil: 0x8b8a8c,
  rock: [0x8e97a3, 0x4b525c],
  fall: [0xffffff, 0xf0f6ff],
  fallCount: 260,
  sky: 0x9fbbd6,
  horizon: 0xf2f6fb,
  sun: 0xf4f6ff,
};

export const SEASONS: Season[] = [SAKURA, SUMMER, AUTUMN, WINTER];

/** What the ground and everything on it fades to in the scanning view. */
const SURROUND = 0xf3f1ec;

/** Part indices, in the order `parts()` returns them. */
const LEAF = 0;
const BLOSSOM = 1;
const SPRIG = 2;
const PUFF = 3;
const UNDER = 4;
const FALL = 5;
const TUFT = 6;
const STONE = 7;
const LITTER = 8;

/** The shape of the crown: where it is, and how high its surface sits. */
function crownField(ctx: OrganismContext, noise: (x: number, y: number) => number) {
  const { size, quiet, heightScale: hs } = ctx;
  // Wider than the quiet zone needs, so the outline can be round rather than
  // the square the code would otherwise impose.
  const W = size / 2 + quiet + 2.6;
  const S = W / 21;
  const top = 24 * S * hs;
  const rim = 13.6 * S * hs;
  // The underside is vaulted — higher at the trunk than at the rim — so from
  // eye level you look up into the crown and see the boughs holding it.
  const base = 16.4 * S * hs;

  const s = (x: number, z: number) =>
    Math.pow(Math.pow(Math.abs(x) / W, 3) + Math.pow(Math.abs(z) / W, 3), 1 / 3);
  /** The outline bulges and tucks like a real crown's. */
  const edge = (x: number, z: number) => {
    const a = Math.atan2(z, x);
    return (
      1 +
      0.07 * (noise(Math.cos(a) * 1.7 + 21, Math.sin(a) * 1.7 + 21) - 0.5) * 2 +
      0.035 * (noise(x * 0.4 + 3, z * 0.4 + 11) - 0.5) * 2
    );
  };
  const height = (x: number, z: number) => {
    const d = s(x, z) / edge(x, z);
    const lumps =
      (noise(x / 8.5 + 13, z / 8.5 + 7) - 0.5) * 1.9 * S * hs +
      (noise(x / 3.6 + 31, z / 3.6 + 5) - 0.5) * 0.55 * S * hs;
    if (d >= 1) return rim - (d - 1) * 16 * S + lumps * 0.3;
    return rim + (top - rim) * Math.pow(1 - d * d, 0.58) + lumps * (1 - d * d * 0.7);
  };
  /** The underside of the crown — where the boughs live. */
  const belly = (x: number, z: number) => {
    const d = Math.min(1, s(x, z));
    return base + (rim - 1.1 * S * hs - base) * Math.pow(d, 2.2);
  };
  const inside = (x: number, z: number) => s(x, z) <= edge(x, z);
  return { W, S, top, base, rim, s, height, belly, inside };
}

type Crown = ReturnType<typeof crownField>;

interface Wood {
  geometry: THREE.BufferGeometry;
  /** A point on a low bough, for hanging the swing. */
  perch: THREE.Vector3;
}

/** Trunk, roots, boughs, branches and twigs as one piece of carved wood. */
function growWood(crown: Crown, season: Season, rng: Rng, hs: number): Wood {
  const { W, S } = crown;
  const builder = new MeshBuilder();
  const barkA = new THREE.Color(season.bark[0]);
  const barkB = new THREE.Color(season.bark[1]);
  const moss = new THREE.Color(season.moss);
  const fork = crown.base - 6.6 * S * hs;
  const lean = { x: rand(rng, -0.5, 0.5) * S, z: rand(rng, -0.5, 0.5) * S };

  // Keep every bit of wood inside the crown and under its surface.
  const tuck = (p: THREE.Vector3, clearance: number) => {
    const d = crown.s(p.x, p.z);
    if (d > 0.9) p.multiply(new THREE.Vector3(0.9 / d, 1, 0.9 / d));
    p.y = Math.min(p.y, crown.height(p.x, p.z) - clearance);
    return p;
  };

  // ---- trunk ---------------------------------------------------------------
  const trunkPath = [
    new THREE.Vector3(0, -0.8, 0),
    new THREE.Vector3(lean.x * 0.2, fork * 0.3, lean.z * 0.2),
    new THREE.Vector3(lean.x * 0.9, fork * 0.68, lean.z * 0.9),
    new THREE.Vector3(lean.x, fork + 0.4 * S, lean.z),
  ];
  const girth = 2.25 * S;
  addLimb(builder, trunkPath, {
    radius: (t) => girth * (0.74 + 0.9 * Math.pow(1 - t, 5) + 0.18 * (1 - t)),
    sides: 10,
    density: 0.8,
    colorA: barkA,
    colorB: barkB,
    footColor: moss,
    rng,
  });

  // ---- roots ---------------------------------------------------------------
  const roots = 6;
  for (let i = 0; i < roots; i++) {
    const a = (i / roots) * TAU + rand(rng, -0.3, 0.3);
    const reach = rand(rng, 2.6, 4.2) * S;
    addLimb(
      builder,
      [
        new THREE.Vector3(Math.cos(a) * girth * 0.5, 1.5 * S, Math.sin(a) * girth * 0.5),
        new THREE.Vector3(Math.cos(a) * girth * 1.15, 0.35 * S, Math.sin(a) * girth * 1.15),
        new THREE.Vector3(Math.cos(a + 0.15) * reach * 0.7, -0.1, Math.sin(a + 0.15) * reach * 0.7),
        new THREE.Vector3(Math.cos(a + 0.3) * reach, -0.9, Math.sin(a + 0.3) * reach),
      ],
      {
        radius: (t) => girth * (0.46 - 0.34 * t),
        sides: 6,
        density: 1.1,
        colorA: barkA,
        colorB: barkB,
        footColor: moss,
        rng,
      },
    );
  }

  // ---- boughs → branches → twigs --------------------------------------------
  const origin = new THREE.Vector3(lean.x, fork, lean.z);
  let perch = new THREE.Vector3(W * 0.35, fork + 1, 0);
  const boughs = 6;
  for (let i = 0; i <= boughs; i++) {
    const leader = i === boughs;
    const a = (i / boughs) * TAU + rand(rng, -0.25, 0.25);
    const reach = leader ? rand(rng, 0.04, 0.1) * W : rand(rng, 0.5, 0.68) * W;
    const end = tuck(
      new THREE.Vector3(Math.cos(a) * reach, 1e9, Math.sin(a) * reach),
      rand(rng, 1.5, 2.2) * S,
    );
    const rise = end.y - origin.y;
    const path = [
      origin.clone().add(new THREE.Vector3(0, -0.6 * S, 0)),
      new THREE.Vector3(
        origin.x + Math.cos(a) * reach * 0.16,
        origin.y + rise * 0.42,
        origin.z + Math.sin(a) * reach * 0.16,
      ),
      new THREE.Vector3(
        Math.cos(a + rand(rng, -0.2, 0.2)) * reach * 0.56,
        origin.y + rise * (0.82 + rand(rng, -0.06, 0.06)),
        Math.sin(a + rand(rng, -0.2, 0.2)) * reach * 0.56,
      ),
      end,
    ];
    const boughRadius = (leader ? 0.95 : 0.85) * S;
    addLimb(builder, path, {
      radius: (t) => boughRadius * (1 - 0.72 * t),
      sides: 7,
      density: 0.9,
      colorA: barkA,
      colorB: barkB,
      rng,
    });
    const boughCurve = new THREE.CatmullRomCurve3(path, false, 'centripetal');
    if (i === 1) perch = boughCurve.getPointAt(0.62);

    const branches = leader ? 3 : 4;
    for (let b = 0; b < branches; b++) {
      const t = leader ? 0.45 + b * 0.2 : 0.38 + b * 0.18 + rand(rng, -0.04, 0.04);
      const start = boughCurve.getPointAt(Math.min(0.96, t));
      const side = (b % 2 ? 1 : -1) * rand(rng, 0.55, 1.15);
      const heading = leader ? (b / branches) * TAU + a : a + side;
      const length = rand(rng, 0.2, 0.34) * W;
      const tip = tuck(
        new THREE.Vector3(start.x + Math.cos(heading) * length, 1e9, start.z + Math.sin(heading) * length),
        rand(rng, 1.0, 1.5) * S,
      );
      const mid = start.clone().lerp(tip, 0.5);
      mid.y = start.y + (tip.y - start.y) * 0.72 + rand(rng, -0.2, 0.3) * S;
      const branchRadius = boughRadius * (1 - 0.72 * t) * 0.62;
      const branchPath = [start, mid, tip];
      addLimb(builder, branchPath, {
        radius: (u) => branchRadius * (1 - 0.7 * u),
        sides: 5,
        density: 0.8,
        colorA: barkA,
        colorB: barkB,
        rng,
      });

      const branchCurve = new THREE.CatmullRomCurve3(branchPath, false, 'centripetal');
      for (let k = 0; k < 2; k++) {
        const from = branchCurve.getPointAt(0.5 + k * 0.3);
        const turn = heading + (k ? 1 : -1) * rand(rng, 0.6, 1.2);
        const span = rand(rng, 0.09, 0.15) * W;
        const twigTip = tuck(
          new THREE.Vector3(from.x + Math.cos(turn) * span, 1e9, from.z + Math.sin(turn) * span),
          rand(rng, 0.7, 1.0) * S,
        );
        addLimb(builder, [from, from.clone().lerp(twigTip, 0.55).add(new THREE.Vector3(0, 0.25 * S, 0)), twigTip], {
          radius: (u) => branchRadius * 0.42 * (1 - 0.75 * u),
          sides: 4,
          density: 0.7,
          colorA: barkA,
          colorB: barkB,
          rng,
        });
      }
    }
  }

  return { geometry: builder.build(), perch };
}

/** A rope swing — the thing every good tree has. */
function buildSwing(perch: THREE.Vector3, groundY: number, season: Season) {
  const pivot = new THREE.Group();
  pivot.position.copy(perch);
  const drop = Math.max(2, perch.y - groundY - 1.9);
  const rope = new THREE.MeshStandardMaterial({ color: 0xcdb58f, roughness: 1 });
  const wood = new THREE.MeshStandardMaterial({ color: season.bark[1], roughness: 0.9, flatShading: true });
  const ropeGeometry = new THREE.CylinderGeometry(0.035, 0.035, drop, 5).translate(0, -drop / 2, 0);
  for (const side of [-0.42, 0.42]) {
    const strand = new THREE.Mesh(ropeGeometry, rope);
    strand.position.z = side;
    strand.castShadow = true;
    pivot.add(strand);
  }
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.09, 1.1), wood);
  seat.position.y = -drop;
  seat.castShadow = true;
  pivot.add(seat);
  return pivot;
}

function makeTree(season: Season): OrganismTheme {
  return {
    id: `tree-${season.id}`,
    name: season.name,
    industry: 'Arbor',
    blurb: season.blurb,
    style: 'organism',
    swatch: [season.dark[0], season.light[0], season.lightAccent],
    palette: {
      sky: season.sky,
      sun: season.sun,
      background: season.horizon,
      ground: 0xfbfaf8,
      structure: season.dark[0],
    },
    maxHeight: 16,
    parts: () => [
      // The canopy a scanner reads. White material, tinted per instance, so
      // the scanning view can pull every leaf darker by changing one colour.
      { name: 'leaf', geometry: foliageCushion(11), exportGeometry: foliageCushion(11, 2), color: 0xffffff, roughness: 0.85, flatShading: true, tone: 'dark', scanColor: 0x8f8f8f, scanTint: season.dark[0] },
      { name: 'blossom', geometry: foliageCushion(23), exportGeometry: foliageCushion(23, 2), color: 0xffffff, roughness: 0.72, flatShading: true, tone: 'light', scanTint: season.light[0] },
      // Sprigs are a brighter green in the studio; for a scanner they sink back
      // into the leaf they sit on.
      { name: 'sprig', geometry: foliageBlob(41), exportGeometry: null, color: 0xffffff, roughness: 0.85, flatShading: true, tone: 'dark', scanColor: 0x8f8f8f, scanTint: season.dark[0] },
      { name: 'puff', geometry: foliageBlob(53), exportGeometry: foliageBlob(53, 0), color: 0xffffff, roughness: 0.72, flatShading: true, tone: 'light', scanTint: season.light[0] },
      { name: 'understory', geometry: foliageBlob(37, 1, 0.24), exportGeometry: foliageBlob(37, 0, 0.24), color: 0xffffff, roughness: 0.9, flatShading: true, tone: 'free' },
      { name: 'drift', geometry: new THREE.OctahedronGeometry(1, 0), exportGeometry: null, color: 0xffffff, roughness: 0.6, flatShading: true, tone: 'free', castShadow: false },
      // Everything dressing the island washes out to the same pale ground in
      // the scanning view, so the code sits on a clean surround.
      { name: 'tuft', geometry: new THREE.ConeGeometry(1, 1, 4).translate(0, 0.5, 0), exportGeometry: null, color: 0xffffff, roughness: 0.9, flatShading: true, tone: 'free', castShadow: false, scanEmissive: SURROUND },
      { name: 'stone', geometry: new THREE.DodecahedronGeometry(1, 0), color: 0xffffff, roughness: 0.95, flatShading: true, tone: 'free', scanEmissive: SURROUND },
      { name: 'litter', geometry: new THREE.OctahedronGeometry(1, 0), exportGeometry: null, color: 0xffffff, roughness: 0.7, flatShading: true, tone: 'free', castShadow: false, scanEmissive: SURROUND },
    ],
    grow(ctx, out) {
      return growTree(season, ctx, out);
    },
  };
}

function growTree(season: Season, ctx: OrganismContext, out: Placement[]): OrganismExtras {
  const { size, rng, heightScale: hs } = ctx;
  const noise = makeNoise((ctx.seed ^ 0x51ed270b) | 0);
  const crown = crownField(ctx, noise);
  const { W, S } = crown;
  const half = (size - 1) / 2;
  const islandRadius = W * 1.42;
  const ground = (x: number, z: number) => turfHeight(x, z, islandRadius, noise);

  // A gust is a wave crossing the crown, so the phase comes from position.
  const gust = (x: number, z: number, amp: number, y: number) => ({
    kind: 'wind' as const,
    amp,
    speed: 1.15,
    phase: -(x * 0.34 + z * 0.22) + rng() * 0.5,
    pivotY: y,
  });

  // ---- the canopy: one clump per module, light ones included ----------------
  const reach = Math.ceil(W * 1.12);
  const QUARTER = Math.PI / 2;
  for (let row = Math.floor(half - reach); row <= half + reach; row++) {
    for (let col = Math.floor(half - reach); col <= half + reach; col++) {
      const x = col - half;
      const z = row - half;
      if (!crown.inside(x, z)) continue;
      const d = crown.s(x, z);
      const bloom = 0.34 + 0.4 * Math.min(1, d);
      // Inside the code, and one module around it, a clump sits exactly on its
      // module. Further out it is all blossom, so it can be as loose as it likes.
      const exact = row >= -2 && col >= -2 && row <= size + 1 && col <= size + 1;

      if (exact) {
        const dark = ctx.isDark(row, col);
        const y = crown.height(x, z) + rand(rng, -0.1, 0.1);
        const tall = rand(rng, 0.52, 0.7);
        out.push({
          part: dark ? LEAF : BLOSSOM,
          position: [x, y - tall * 0.55, z],
          rotation: [0, Math.floor(rng() * 4) * QUARTER, 0],
          scale: [0.56, tall, 0.56],
          color: pick(rng, dark ? season.dark : season.light),
          anim: gust(x, z, 0.15, y - tall * 0.55),
          delay: bloom + rng() * 0.04,
        });
        // A sprig on top: texture for the eye, same tone for the scanner.
        if (rng() < 0.4) {
          const r = rand(rng, 0.17, 0.27);
          out.push({
            part: dark ? SPRIG : PUFF,
            position: [x + rand(rng, -0.2, 0.2), y + rand(rng, 0, 0.1), z + rand(rng, -0.2, 0.2)],
            rotation: [rng(), rng() * TAU, rng()],
            scale: [r, r * 0.8, r],
            color: dark ? season.darkAccent : season.lightAccent,
            anim: gust(x, z, 0.19, y),
            delay: bloom + 0.05 + rng() * 0.04,
          });
        }
        continue;
      }

      const px = x + rand(rng, -0.28, 0.28);
      const pz = z + rand(rng, -0.28, 0.28);
      const y = crown.height(px, pz) + rand(rng, -0.25, 0.2);
      const inQuiet =
        row >= -ctx.quiet - 1 && col >= -ctx.quiet - 1 && row <= size + ctx.quiet && col <= size + ctx.quiet;
      if (inQuiet) {
        // The quiet zone has to read clean, so a plain blossom cushion sits
        // under the loose ones and closes any gap between them.
        out.push({
          part: BLOSSOM,
          position: [x, crown.height(x, z) - 0.75, z],
          rotation: [0, Math.floor(rng() * 4) * QUARTER, 0],
          scale: [0.56, 0.5, 0.56],
          color: pick(rng, season.light),
          anim: gust(x, z, 0.1, y),
          delay: bloom,
        });
      }
      const r = rand(rng, 0.9, 1.3);
      out.push({
        part: PUFF,
        position: [px, y - r * 0.4, pz],
        rotation: [rng(), rng() * TAU, rng()],
        scale: [r, r * rand(rng, 0.62, 0.8), r],
        color: rng() < 0.12 ? season.lightAccent : pick(rng, season.light),
        anim: gust(x, z, 0.17, y),
        delay: bloom + rng() * 0.05,
      });

      // Blossom spilling down the flank of the crown and under its rim.
      if (d > 0.8) {
        const count = d > 0.92 ? 2 : 1;
        for (let k = 0; k < count; k++) {
          const inward = 1 - rand(rng, 0.01, 0.07);
          const rr = rand(rng, 0.75, 1.25);
          const leafy = rng() < 0.26;
          const hang = y - (leafy ? rand(rng, 2.2, 3.4) : rand(rng, 0.9, 2.6)) * S;
          out.push({
            part: leafy ? UNDER : PUFF,
            position: [px * inward * (leafy ? 0.95 : 1), hang, pz * inward * (leafy ? 0.95 : 1)],
            rotation: [rng(), rng() * TAU, rng()],
            scale: [rr, rr * 0.78, rr],
            color: pick(rng, leafy ? season.under : season.light),
            anim: gust(x, z, 0.15, hang),
            delay: bloom + 0.03,
          });
        }
      }
    }
  }

  // ---- the body of the crown: depth you can see into from the side ----------
  // Lowest point of the canopy surface around a spot, so nothing placed under
  // it can ever break through and be seen from above.
  const ceiling = (x: number, z: number, r: number) =>
    Math.min(
      crown.height(x, z),
      crown.height(x + r, z),
      crown.height(x - r, z),
      crown.height(x, z + r),
      crown.height(x, z - r),
      crown.height(x + r * 0.7, z + r * 0.7),
      crown.height(x - r * 0.7, z - r * 0.7),
      crown.height(x + r * 0.7, z - r * 0.7),
      crown.height(x - r * 0.7, z + r * 0.7),
    );
  const stride = 2;
  for (let gz = -W; gz <= W; gz += stride) {
    for (let gx = -W; gx <= W; gx += stride) {
      const x = gx + rand(rng, -0.7, 0.7);
      const z = gz + rand(rng, -0.7, 0.7);
      const d = crown.s(x, z);
      if (d > 0.9) continue;
      const r = rand(rng, 1.15, 1.65);
      const lid = ceiling(x, z, r + 0.5) - r * 0.8 - 1.0;
      const bellyY = crown.belly(x, z);
      if (lid <= bellyY) continue;
      const layers = lid - bellyY > 4 ? 3 : 2;
      for (let layer = 0; layer < layers; layer++) {
        const f = layer / (layers - 1);
        const y = bellyY + (lid - bellyY) * f + rand(rng, -0.3, 0);
        out.push({
          part: UNDER,
          position: [x + rand(rng, -0.3, 0.3), y, z + rand(rng, -0.3, 0.3)],
          rotation: [rng(), rng() * TAU, rng()],
          scale: [r, r * rand(rng, 0.62, 0.8), r],
          color: pick(rng, season.under),
          anim: gust(x, z, 0.07, y),
          delay: 0.26 + 0.38 * d + rng() * 0.05,
        });
      }
    }
  }

  // ---- what comes down on the wind ------------------------------------------
  for (let i = 0; i < season.fallCount; i++) {
    const a = rng() * TAU;
    const r = Math.sqrt(rng()) * W * 1.12;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const from = Math.min(crown.height(x, z) - 0.4, crown.belly(x, z) + rand(rng, -1, 4) * S);
    const to = ground(x, z) + 0.1;
    const s = rand(rng, 0.14, 0.24);
    out.push({
      part: FALL,
      position: [x, from, z],
      scale: [s, s * 0.22, s * 0.75],
      color: pick(rng, season.fall),
      anim: {
        kind: 'fall',
        amp: Math.max(1, from - to),
        speed: rand(rng, 0.9, 1.7),
        phase: rng(),
        pivotY: from,
      },
      delay: 0.75,
    });
  }

  // ---- the island's dressing -------------------------------------------------
  const scatter = (count: number, minR: number, maxR: number, place: (x: number, z: number, y: number) => void) => {
    for (let i = 0; i < count; i++) {
      const a = rng() * TAU;
      const r = minR + Math.sqrt(rng()) * (maxR - minR);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      place(x, z, ground(x, z));
    }
  };
  scatter(360, 2.4 * S, islandRadius * 0.9, (x, z, y) => {
    const h = rand(rng, 0.25, 0.6);
    out.push({
      part: TUFT,
      position: [x, y - 0.03, z],
      rotation: [0, rng() * TAU, 0],
      scale: [rand(rng, 0.1, 0.18), h, rand(rng, 0.1, 0.18)],
      color: pick(rng, season.grass),
      anim: { kind: 'sway', amp: 0.16, speed: rand(rng, 1.4, 2.2), phase: rng() * TAU, pivotY: y },
      delay: 0.04 + rng() * 0.3,
    });
  });
  // Stones stay in the crown's shadow: out in the open they would be dark
  // specks in an otherwise clean scanning frame.
  scatter(16, 3.2 * S, W * 0.86, (x, z, y) => {
    const r = rand(rng, 0.3, 0.85);
    out.push({
      part: STONE,
      position: [x, y + r * 0.2, z],
      rotation: [rng(), rng() * TAU, rng()],
      scale: [r, r * rand(rng, 0.5, 0.75), r * rand(rng, 0.8, 1.1)],
      color: pick(rng, season.rock),
      delay: 0.05 + rng() * 0.2,
    });
  });
  scatter(Math.round(season.fallCount * 1.6), 1.5 * S, W * 1.18, (x, z, y) => {
    const s = rand(rng, 0.1, 0.17);
    out.push({
      part: LITTER,
      position: [x, y + 0.03, z],
      rotation: [0, rng() * TAU, 0],
      scale: [s, 0.02, s * 0.8],
      color: pick(rng, season.fall),
      delay: 0.6 + rng() * 0.3,
    });
  });

  // ---- wood, ground, swing ---------------------------------------------------
  const woodRng = makeRng((ctx.seed ^ 0x2f6b1d3) >>> 0 || 7);
  const wood = growWood(crown, season, woodRng, hs);
  const woodMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  const tree = new THREE.Mesh(wood.geometry, woodMaterial);
  tree.name = 'wood';
  tree.castShadow = true;
  tree.receiveShadow = true;
  tree.position.y = ground(0, 0);

  const island = buildIsland({
    radius: islandRadius,
    depth: W * 0.95,
    noise,
    grassA: new THREE.Color(season.grass[0]),
    grassB: new THREE.Color(season.grass[1]),
    shade: new THREE.Color(season.grassShade),
    shadeRadius: W * 0.95,
    soil: new THREE.Color(season.soil),
    rockA: new THREE.Color(season.rock[0]),
    rockB: new THREE.Color(season.rock[1]),
  });
  const turfMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  // The turf is beyond the quiet zone, but a clean pale surround is kinder to
  // a scanner than a busy green one.
  turfMaterial.userData.scanEmissive = new THREE.Color(SURROUND);
  const turf = new THREE.Mesh(island.turf, turfMaterial);
  turf.name = 'turf';
  turf.receiveShadow = true;
  const rockMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  rockMaterial.userData.scanEmissive = new THREE.Color(SURROUND);
  const rock = new THREE.Mesh(island.rock, rockMaterial);
  rock.name = 'rock';
  rock.castShadow = true;

  const perch = wood.perch.clone();
  perch.y += tree.position.y;
  const swing = buildSwing(perch, ground(perch.x, perch.z), season);
  swing.rotation.y = Math.atan2(perch.x, perch.z);

  return {
    objects: [turf, rock, tree, swing],
    materials: [turfMaterial, rockMaterial],
    frame: { half: W * 1.02, top: crown.top + 1.0, bottom: -1.2 * S },
    codeY: crown.top,
    update(time, motion, intro) {
      // The trunk shoulders its way up first; the crown opens after it.
      const t = Math.max(0, Math.min(1, intro / 0.42));
      const grow = 1 - Math.pow(1 - t, 3);
      tree.scale.set(0.35 + 0.65 * grow, Math.max(0.001, grow), 0.35 + 0.65 * grow);
      swing.visible = intro > 0.6;
      swing.rotation.x = Math.sin(time * 1.3) * 0.22 * motion;
    },
  };
}

export const TREES: OrganismTheme[] = SEASONS.map(makeTree);
