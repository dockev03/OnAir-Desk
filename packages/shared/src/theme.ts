import { z } from 'zod';

/**
 * Thème graphique de l'application web des comptes (tableau de bord, scripts, conducteurs,
 * administration). Il ne s'applique JAMAIS à l'écran studio : son code couleur d'alerte
 * (orange = bientôt, rouge = maintenant) doit rester identique d'une station à l'autre.
 *
 * Un thème est un fichier JSON (`ThemeFile`) : deux couleurs de marque obligatoires, deux
 * couleurs facultatives. Les autres teintes sont déduites ici, par calcul pur, pour qu'un
 * thème ne puisse pas produire un texte illisible. Aucune valeur n'est reprise telle quelle
 * dans une feuille de style : seules des couleurs hexadécimales de 6 chiffres sont acceptées.
 */

export const THEME_NAME_MAX = 40;
/** Contraste minimal (WCAG AA, texte courant) entre le texte et le fond d'un thème. */
export const THEME_MIN_CONTRAST = 4.5;
/** Taille maximale d'un fichier de thème (largement suffisante pour 4 couleurs). */
export const MAX_THEME_FILE_BYTES = 4 * 1024;

export const hexColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'theme_color')
  .transform((v) => v.toUpperCase());

type Rgb = [number, number, number];

function toRgb(hex: string): Rgb {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
}

function toHex(rgb: Rgb): string {
  const part = (c: number) =>
    Math.round(Math.min(255, Math.max(0, c)))
      .toString(16)
      .padStart(2, '0');
  return `#${rgb.map(part).join('')}`.toUpperCase();
}

/** Mélange : `ratio` de `b` dans `a` (0 = a, 1 = b). */
export function mixColors(a: string, b: string, ratio: number): string {
  const ra = toRgb(a);
  const rb = toRgb(b);
  return toHex(ra.map((c, i) => c + (rb[i]! - c) * ratio) as Rgb);
}

/** Luminance relative (WCAG 2). */
export function luminance(hex: string): number {
  const [r, g, b] = toRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Rapport de contraste (1 à 21) entre deux couleurs. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Texte noir ou blanc, selon le plus lisible sur ce fond. */
export function readableOn(background: string): string {
  return contrastRatio('#000000', background) >= contrastRatio('#FFFFFF', background)
    ? '#000000'
    : '#FFFFFF';
}

/** Éclaircit `color` jusqu'à ce qu'il soit lisible (contraste ≥ `min`) sur `background`. */
export function legibleOn(color: string, background: string, min = THEME_MIN_CONTRAST): string {
  let c = color;
  for (let i = 0; i < 20 && contrastRatio(c, background) < min; i++) {
    c = mixColors(c, '#FFFFFF', 0.15);
  }
  return c;
}

// ---- Fichier de thème --------------------------------------------------------------

const themeFileBase = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(THEME_NAME_MAX)
      // eslint-disable-next-line no-control-regex
      .refine((v) => !/[\u0000-\u001f\u007f]/.test(v), 'control_char'),
    colors: z
      .object({
        /** Couleur de marque : boutons, repères, liens (ex. l'orange de la station). */
        primary: hexColorSchema,
        /** Couleur de fond de la marque : le fond et les cartes en sont déduits. */
        secondary: hexColorSchema,
        /** Facultatif : fond de page. Sinon déduit de `secondary`. */
        background: hexColorSchema.optional(),
        /** Facultatif : texte. Sinon clair. Contraste minimal exigé avec le fond. */
        text: hexColorSchema.optional(),
      })
      .strict(),
  })
  .strict();

export type ThemeFile = z.infer<typeof themeFileBase>;

function resolvedBackground(f: ThemeFile): string {
  return f.colors.background ?? mixColors(f.colors.secondary, '#000000', 0.7);
}

function resolvedText(f: ThemeFile): string {
  return f.colors.text ?? '#F4F4F8';
}

export const themeFileSchema = themeFileBase.refine(
  (f) => contrastRatio(resolvedText(f), resolvedBackground(f)) >= THEME_MIN_CONTRAST,
  'theme_contrast',
);

/** Thèmes livrés avec l'application. `onair` : l'apparence d'origine (aucune surcharge). */
export const THEME_PRESETS = ['onair', 'vichyradio'] as const;
export type ThemePreset = (typeof THEME_PRESETS)[number];

/** Thème Vichy Radio : orange #FF8F00 et bleu nuit #0B0B77. Copie : `docs/themes/vichyradio.json`. */
export const VICHY_RADIO_THEME: ThemeFile = {
  name: 'Vichy Radio',
  colors: { primary: '#FF8F00', secondary: '#0B0B77' },
};

export const themeSettingsSchema = z
  .object({
    /** Thème livré, ou `custom` : le fichier envoyé par l'administrateur. */
    preset: z.enum([...THEME_PRESETS, 'custom']),
    custom: themeFileSchema.nullable(),
  })
  .strict()
  .refine((v) => v.preset !== 'custom' || v.custom !== null, 'theme_custom_missing');
export type ThemeSettings = z.infer<typeof themeSettingsSchema>;

export const DEFAULT_THEME: ThemeSettings = { preset: 'onair', custom: null };

/** Fichier du thème en service ; null : apparence d'origine. */
export function activeThemeFile(theme: ThemeSettings): ThemeFile | null {
  if (theme.preset === 'custom') return theme.custom;
  if (theme.preset === 'vichyradio') return VICHY_RADIO_THEME;
  return null;
}

/** Variables CSS d'un thème. Vide : l'apparence d'origine reste en place. */
export function themeCssVars(theme: ThemeSettings): Record<string, string> {
  const file = activeThemeFile(theme);
  if (!file) return {};
  const { primary, secondary } = file.colors;
  const bg = resolvedBackground(file);
  const text = resolvedText(file);
  const surface = file.colors.background
    ? mixColors(bg, '#FFFFFF', 0.06)
    : mixColors(secondary, '#000000', 0.35);
  const surface2 = file.colors.background
    ? mixColors(bg, '#FFFFFF', 0.12)
    : mixColors(secondary, '#FFFFFF', 0.08);
  return {
    '--bg': bg,
    '--surface': surface,
    '--surface-2': surface2,
    '--border': mixColors(surface2, '#FFFFFF', 0.18),
    '--text': text,
    '--muted': legibleOn(mixColors(text, surface, 0.4), surface),
    '--accent': primary,
    '--accent-text': readableOn(primary),
    '--link': legibleOn(primary, bg),
    '--brand': primary,
    '--brand-2': secondary,
  };
}

/** Lit un fichier de thème (texte JSON) et dit pourquoi il est refusé le cas échéant. */
export function parseThemeFile(
  raw: string,
): { ok: true; theme: ThemeFile } | { ok: false; error: string } {
  if (raw.length > MAX_THEME_FILE_BYTES) return { ok: false, error: 'theme_too_large' };
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'theme_json' };
  }
  const r = themeFileSchema.safeParse(json);
  if (r.success) return { ok: true, theme: r.data };
  const issue = r.error.issues[0]?.message ?? '';
  return { ok: false, error: issue === 'theme_contrast' ? 'theme_contrast' : 'theme_invalid' };
}
