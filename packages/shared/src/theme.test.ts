import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_THEME,
  VICHY_RADIO_THEME,
  contrastRatio,
  mixColors,
  parseThemeFile,
  readableOn,
  themeCssVars,
  themeSettingsSchema,
  listenStreamUrlSchema,
} from './index.js';

describe('couleurs', () => {
  it('mélange et mesure le contraste', () => {
    expect(mixColors('#000000', '#FFFFFF', 0.5)).toBe('#808080');
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 0);
    expect(readableOn('#FF8F00')).toBe('#000000');
    expect(readableOn('#0B0B77')).toBe('#FFFFFF');
  });
});

describe('thème', () => {
  it("l'apparence d'origine ne surcharge rien", () => {
    expect(themeCssVars(DEFAULT_THEME)).toEqual({});
  });

  it('Vichy Radio : orange et bleu nuit, tout reste lisible', () => {
    const v = themeCssVars({ preset: 'vichyradio', custom: null });
    expect(v['--accent']).toBe('#FF8F00');
    expect(v['--brand-2']).toBe('#0B0B77');
    expect(contrastRatio(v['--text']!, v['--bg']!)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(v['--muted']!, v['--surface']!)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(v['--link']!, v['--bg']!)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(v['--accent-text']!, v['--accent']!)).toBeGreaterThanOrEqual(4.5);
  });

  it('une couleur de marque sombre reste utilisable comme lien', () => {
    const v = themeCssVars({
      preset: 'custom',
      custom: { name: 'Sombre', colors: { primary: '#0B0B77', secondary: '#0B0B77' } },
    });
    expect(contrastRatio(v['--link']!, v['--bg']!)).toBeGreaterThanOrEqual(4.5);
  });

  it('le fichier docs/themes/vichyradio.json est celui livré', () => {
    const file = readFileSync(
      new URL('../../../docs/themes/vichyradio.json', import.meta.url),
      'utf8',
    );
    const r = parseThemeFile(file);
    expect(r).toEqual({ ok: true, theme: VICHY_RADIO_THEME });
  });

  it('refuse un fichier invalide', () => {
    expect(parseThemeFile('pas du json')).toEqual({ ok: false, error: 'theme_json' });
    expect(parseThemeFile('{"name":"x","colors":{"primary":"red","secondary":"#000000"}}')).toEqual(
      {
        ok: false,
        error: 'theme_invalid',
      },
    );
    // Valeur CSS déguisée en couleur, champ inconnu : refusés.
    expect(
      parseThemeFile(
        '{"name":"x","colors":{"primary":"#FF8F00;}body{display:none","secondary":"#000000"}}',
      ).ok,
    ).toBe(false);
    expect(
      parseThemeFile('{"name":"x","extra":1,"colors":{"primary":"#FF8F00","secondary":"#0B0B77"}}')
        .ok,
    ).toBe(false);
    expect(parseThemeFile(' '.repeat(5000)).ok).toBe(false);
  });

  it('exige un texte lisible sur le fond choisi', () => {
    const bad = {
      name: 'Gris',
      colors: { primary: '#FF8F00', secondary: '#0B0B77', background: '#777777', text: '#888888' },
    };
    expect(parseThemeFile(JSON.stringify(bad))).toEqual({ ok: false, error: 'theme_contrast' });
  });

  it('« custom » sans fichier est refusé', () => {
    expect(themeSettingsSchema.safeParse({ preset: 'custom', custom: null }).success).toBe(false);
    expect(themeSettingsSchema.safeParse({ preset: 'vichyradio', custom: null }).success).toBe(
      true,
    );
  });
});

describe('flux d’écoute', () => {
  it('accepte https ou vide, refuse le reste', () => {
    expect(listenStreamUrlSchema.safeParse('').success).toBe(true);
    expect(listenStreamUrlSchema.safeParse('https://flux.example.org/radio.mp3').success).toBe(
      true,
    );
    expect(listenStreamUrlSchema.safeParse('http://flux.example.org/radio.mp3').success).toBe(
      false,
    );
    expect(listenStreamUrlSchema.safeParse('https://u:p@flux.example.org/x').success).toBe(false);
    expect(listenStreamUrlSchema.safeParse('javascript:alert(1)').success).toBe(false);
  });
});
