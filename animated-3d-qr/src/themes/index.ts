import type { ModuleTheme, OrganismTheme, Theme } from './types';
import { blocks } from './basic';
import { forest } from './nature';
import { dental, helix, molecule, orthopedics, spine } from './medical';
import { circuit, city, gears } from './industry';
import { TREES } from './tree';

/** The trees: one living sculpture per season. */
export const ARBOR: OrganismTheme[] = TREES;

/** The original per-module sculptures, one object on each dark module. */
export const CLASSIC: ModuleTheme[] = [
  spine,
  dental,
  orthopedics,
  helix,
  molecule,
  forest,
  city,
  gears,
  circuit,
  blocks,
];

/** Every theme, trees first. */
export const THEMES: Theme[] = [...ARBOR, ...CLASSIC];

export const THEME_BY_ID = new Map(THEMES.map((t) => [t.id, t]));

export function getTheme(id: string): Theme {
  return THEME_BY_ID.get(id) ?? THEMES[0];
}

export type { Theme } from './types';
