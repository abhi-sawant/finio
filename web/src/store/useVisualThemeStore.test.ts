import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VISUAL_THEME,
  THEME_COLORS,
  VISUAL_THEMES,
  isVisualTheme,
  VISUAL_THEME_STORE_VERSION,
  resolveStoredVisualTheme,
} from './useVisualThemeStore';

describe('visual themes', () => {
  it('recognises exactly the themes it offers', () => {
    for (const t of VISUAL_THEMES) expect(isVisualTheme(t.value)).toBe(true);
    expect(isVisualTheme('neon')).toBe(false);
    expect(isVisualTheme(undefined)).toBe(false);
  });

  it('has a status-bar colour for every theme', () => {
    for (const t of VISUAL_THEMES) expect(THEME_COLORS[t.value]).toBeDefined();
  });

  it('keeps Mudra as the first, default theme', () => {
    expect(VISUAL_THEMES[0].value).toBe('mudra');
  });

  it('offers exactly Mudra, Shunya, Bidri, Khilona, Dabba, Patang and Sphatik', () => {
    expect(VISUAL_THEMES.map((t) => t.value)).toEqual([
      'mudra',
      'shunya',
      'bidri',
      'khilona',
      'dabba',
      'patang',
      'sphatik',
    ]);
  });

  it('does not recognise a retired theme, so its wearers fall back to Mudra', () => {
    const retired = [
      'khata',
      'parchi',
      'mahal',
      'ganak',
      'akhbaar',
      'khel',
      'tareekh',
      'safar',
      'ajrakh',
      'kolam',
      'maidan',
      'sector',
      'daak',
      'sargam',
      'takhti',
      'gulal',
      'bagh',
      'naksha',
    ];
    for (const id of retired) expect(isVisualTheme(id)).toBe(false);
    expect(DEFAULT_VISUAL_THEME).toBe('mudra');
  });

  it('migrates a stored Gulal, Bagh or Naksha to Mudra and keeps a live theme', () => {
    expect(VISUAL_THEME_STORE_VERSION).toBe(3);
    for (const id of ['gulal', 'bagh', 'naksha']) {
      expect(resolveStoredVisualTheme({ visualTheme: id })).toBe('mudra');
    }
    expect(resolveStoredVisualTheme({ visualTheme: 'shunya' })).toBe('shunya');
    expect(resolveStoredVisualTheme(undefined)).toBe('mudra');
  });
});
