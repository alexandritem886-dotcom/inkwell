import type { ThemeChoice, ThemeId } from '../types';

export interface ThemeMeta {
  id: ThemeId;
  label: string;
  blurb: string;
  scheme: 'light' | 'dark';
  color: string;
  swatches: [string, string, string, string];
}

export const THEMES: ThemeMeta[] = [
  {
    id: 'light',
    label: 'Ink & Copper',
    blurb: 'Warm paper, pine bookcloth and copper foil.',
    scheme: 'light',
    color: '#f3eee4',
    swatches: ['#f3eee4', '#c45a36', '#244a40', '#9c6a12'],
  },
  {
    id: 'imperial',
    label: 'Imperial & Plum',
    blurb: 'Imperial blue and dusty plum over blush pink.',
    scheme: 'light',
    color: '#f7e3e8',
    swatches: ['#f7e3e8', '#1c4f8e', '#7d5a80', '#c9789a'],
  },
  {
    id: 'midnight',
    label: 'Midnight Moss',
    blurb: 'Midnight green with moss, beige and rosy brown.',
    scheme: 'dark',
    color: '#0c2a29',
    swatches: ['#0c2a29', '#8a9a5b', '#f1ead8', '#bc8f8f'],
  },
  {
    id: 'dark',
    label: 'Nocturne',
    blurb: 'Deep forest black with ember copper.',
    scheme: 'dark',
    color: '#121714',
    swatches: ['#121714', '#e27a52', '#86bcac', '#d7a650'],
  },
];

export function isThemeId(value: unknown): value is ThemeId {
  return THEMES.some((t) => t.id === value);
}

export function resolveTheme(choice: ThemeChoice, systemDark: boolean): ThemeId {
  if (choice === 'system') return systemDark ? 'dark' : 'light';
  return isThemeId(choice) ? choice : 'light';
}

export function themeMeta(id: ThemeId): ThemeMeta {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

export function nextTheme(current: ThemeChoice, systemDark: boolean): ThemeId {
  const resolved = resolveTheme(current, systemDark);
  const index = THEMES.findIndex((t) => t.id === resolved);
  return THEMES[(index + 1) % THEMES.length].id;
}
