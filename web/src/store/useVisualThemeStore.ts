import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

export type VisualTheme = 'mudra' | 'shunya' | 'bidri' | 'khilona' | 'dabba' | 'patang' | 'sphatik';

export const DEFAULT_VISUAL_THEME: VisualTheme = 'mudra';

export const VISUAL_THEMES: readonly {
  value: VisualTheme;
  label: string;
  tagline: string;
  /** Paper, ink, accent, signal — a preview strip for the picker, light then dark. */
  swatch: readonly [string, string, string, string];
  swatchDark: readonly [string, string, string, string];
}[] = [
  {
    value: 'mudra',
    label: 'Mudra',
    tagline: 'Banknote printing. Frosted glass, guilloche engraving, one lavender accent.',
    swatch: ['#f1eefb', '#1d1747', '#4b36c7', '#0b7a55'],
    swatchDark: ['#161236', '#eeeaff', '#b9adff', '#5fe0ae'],
  },
  {
    value: 'shunya',
    label: 'Shunya',
    tagline:
      'Zero. No cards, no fills — light numerals, hairlines and a month line that shows pace.',
    swatch: ['#fcfcfa', '#0f0f10', '#2740ff', '#12805a'],
    swatchDark: ['#0a0a0b', '#f3f3ef', '#8f9dff', '#5fd3a0'],
  },
  {
    value: 'bidri',
    label: 'Bidri',
    tagline:
      'Bidar metalware. Near-black oxidised metal with silver wire inlay; the budget is a wire laid in a groove.',
    swatch: ['#ecebe7', '#161615', '#2a2c2e', '#2f6b55'],
    swatchDark: ['#0a0a09', '#e6e5e0', '#dfe1e3', '#8fb5a2'],
  },
  {
    value: 'khilona',
    label: 'Khilona',
    tagline:
      'Channapatna lacquer toys. Glossy beads on turned maple; the month’s budget stacks up on a spindle.',
    swatch: ['#f6efe2', '#2b1d3a', '#d8401f', '#2f8a4a'],
    swatchDark: ['#170d09', '#f5e9d8', '#ff6a45', '#5ec27a'],
  },
  {
    value: 'dabba',
    label: 'Dabba',
    tagline:
      'The steel tiffin. Sections stack like tiers, and every category wears a dabbawala’s painted lid code.',
    swatch: ['#e6e8e9', '#15191c', '#d8322a', '#1f6fc2'],
    swatchDark: ['#111416', '#eef0f1', '#ff6a5c', '#6aa8ee'],
  },
  {
    value: 'patang',
    label: 'Patang',
    tagline:
      'Kite day. Tissue-paper colour on a winter sky; the budget is manja paying out from a firki.',
    swatch: ['#eef5fa', '#14204a', '#e0287a', '#19a7d9'],
    swatchDark: ['#0b0e24', '#f1f3ff', '#ff5ea8', '#4cc9f0'],
  },
  {
    value: 'sphatik',
    label: 'Sphatik',
    tagline: 'Rock crystal. Frosted panels in ink and paper; colour only where money needs it.',
    swatch: ['#edecf2', '#16151a', '#ffffff', '#126a41'],
    swatchDark: ['#0e0d12', '#edecf2', '#22202c', '#72d8a5'],
  },
];

const VALID = new Set<string>(VISUAL_THEMES.map((t) => t.value));

export function isVisualTheme(value: unknown): value is VisualTheme {
  return typeof value === 'string' && VALID.has(value);
}

/** The page chrome colour (PWA status bar) each theme paints behind the app, per scheme. */
export const THEME_COLORS: Record<VisualTheme, { light: string; dark: string }> = {
  mudra: { light: '#f1edff', dark: '#1b1546' },
  shunya: { light: '#fcfcfa', dark: '#0a0a0b' },
  bidri: { light: '#ecebe7', dark: '#0a0a09' },
  khilona: { light: '#f6efe2', dark: '#170d09' },
  dabba: { light: '#e6e8e9', dark: '#111416' },
  patang: { light: '#e8f1f8', dark: '#0b0e24' },
  sphatik: { light: '#edecf2', dark: '#0e0d12' },
};

interface VisualThemeStore {
  visualTheme: VisualTheme;
  setVisualTheme: (theme: VisualTheme) => void;
}

/**
 * Which of the app's visual worlds is active, in its own store under `finio-visual-theme`.
 *
 * Deliberately **not** in `Settings`: settings are exported into every backup and uploaded to the
 * cloud, so adding a field there changes the backup contract (spec, web validator, Android
 * validator). A look is a device preference — a phone and a laptop restoring the same backup
 * should be free to wear different themes. `index.html` reads this key too, to avoid a flash of
 * the wrong theme before first paint, so keep the key and the `visualTheme` field name stable.
 */
/** Persisted schema version; bump when a theme id is retired. */
export const VISUAL_THEME_STORE_VERSION = 3;

/**
 * The stored theme to wear: the persisted id if it is still offered, otherwise Mudra. Exported so
 * the migration is testable without the persist API, which zustand only attaches when
 * `localStorage` exists (it does not under Node 22, where CI runs the suite).
 */
export function resolveStoredVisualTheme(persisted: unknown): VisualTheme {
  const stored = (persisted as Partial<VisualThemeStore> | undefined)?.visualTheme;
  return isVisualTheme(stored) ? stored : DEFAULT_VISUAL_THEME;
}

export const useVisualThemeStore = create<VisualThemeStore>()(
  persist(
    (set) => ({
      visualTheme: DEFAULT_VISUAL_THEME,
      setVisualTheme: (visualTheme) => set({ visualTheme }),
    }),
    {
      name: 'finio-visual-theme',
      storage: createJSONStorage(() => localStorage),
      version: VISUAL_THEME_STORE_VERSION,
      // v2 retired fifteen themes (Khata, Parchi, Mahal, Ganak, Akhbaar, Khel, Tareekh, Safar,
      // Ajrakh, Kolam, Maidan, Sector, Daak, Sargam, Takhti); v3 retired Gulal, Bagh and Naksha.
      // Anyone wearing a retired theme is moved to Mudra; persist writes the migrated value back,
      // so the stale id doesn't linger on disk.
      migrate: (persisted) => ({ visualTheme: resolveStoredVisualTheme(persisted) }),
      // Anything unrecognised (a downgrade, a hand-edited value) falls back to the default.
      merge: (persisted, current) => ({
        ...current,
        visualTheme: resolveStoredVisualTheme(persisted),
      }),
    },
  ),
);
