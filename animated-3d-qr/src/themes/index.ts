import type { Theme } from './types';
import { blocks } from './basic';
import { forest } from './nature';
import { banyan } from './organic';
import { dental, helix, molecule, orthopedics, spine } from './medical';
import { circuit, city, gears } from './industry';

/** Every sculpture style, in picker order. Add a file, add it here. */
export const THEMES: Theme[] = [
  blocks,
  forest,
  banyan,
  spine,
  dental,
  orthopedics,
  helix,
  molecule,
  city,
  gears,
  circuit,
];

export const THEME_BY_ID = new Map(THEMES.map((t) => [t.id, t]));

export function getTheme(id: string): Theme {
  return THEME_BY_ID.get(id) ?? THEMES[0];
}

/** Themes grouped by industry, preserving picker order. */
export function themesByIndustry(): Array<{ industry: string; themes: Theme[] }> {
  const groups = new Map<string, Theme[]>();
  for (const theme of THEMES) {
    const list = groups.get(theme.industry) ?? [];
    list.push(theme);
    groups.set(theme.industry, list);
  }
  return [...groups].map(([industry, themes]) => ({ industry, themes }));
}

export type { Theme } from './types';
