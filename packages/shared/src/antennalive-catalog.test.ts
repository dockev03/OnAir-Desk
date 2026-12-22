import { describe, expect, it } from 'vitest';
import {
  ANTENNALIVE_CATALOG_MAX_TRACKS,
  antennaliveCatalogQuerySchema,
  antennaliveCatalogSchema,
  antennaliveCatalogTrackSchema,
  catalogCopyIsStale,
  catalogQueryWords,
  normalizeCatalogText,
  songItemFields,
} from './antennalive-catalog.js';

const TRACK = {
  mediaId: '42',
  title: 'Été indien',
  artist: 'Joe Dassin',
  year: 1975,
  durationMs: 180000,
  introMs: 12000,
  tags: ['FR'],
};
/** Titre version 2 : note obligatoire. */
const TRACK_V2 = { ...TRACK, note: null };

describe('schéma du catalogue', () => {
  it('accepte l’exemple du contrat, un lot vide et les bornes', () => {
    expect(antennaliveCatalogSchema.safeParse({ version: 1, tracks: [TRACK] }).success).toBe(true);
    expect(antennaliveCatalogSchema.safeParse({ version: 1, tracks: [] }).success).toBe(true);
    const edge = {
      mediaId: 'm'.repeat(100),
      title: 't'.repeat(500),
      artist: '',
      year: 9999,
      durationMs: 86_400_000,
      introMs: 86_400_000,
      tags: Array.from({ length: 100 }, () => 'e'.repeat(100)),
      note: 'n'.repeat(4000),
    };
    expect(antennaliveCatalogTrackSchema.safeParse(edge).success).toBe(true);
    expect(
      antennaliveCatalogTrackSchema.safeParse({ ...edge, year: 1, durationMs: 0, introMs: 0 })
        .success,
    ).toBe(true);
    expect(
      antennaliveCatalogTrackSchema.safeParse({ ...edge, year: null, introMs: null }).success,
    ).toBe(true);
  });

  it('refuse les écarts au contrat', () => {
    const refused = (t: unknown) => !antennaliveCatalogTrackSchema.safeParse(t).success;
    expect(refused({ ...TRACK_V2, mediaId: '' })).toBe(true);
    expect(refused({ ...TRACK_V2, title: '' })).toBe(true);
    expect(refused({ ...TRACK_V2, year: 0 })).toBe(true);
    expect(refused({ ...TRACK_V2, year: 10_000 })).toBe(true);
    expect(refused({ ...TRACK_V2, durationMs: 86_400_001 })).toBe(true);
    expect(refused({ ...TRACK_V2, durationMs: 1000, introMs: 1001 })).toBe(true);
    expect(refused({ ...TRACK_V2, notes: 'x' })).toBe(true);
    expect(refused({ ...TRACK_V2, tags: Array.from({ length: 101 }, () => 'a') })).toBe(true);
    expect(refused({ ...TRACK_V2, tags: [''] })).toBe(true);
    const { introMs: _i, ...missing } = TRACK_V2;
    expect(refused(missing)).toBe(true);
  });

  it('version 2 : note obligatoire, de 1 à 4000 caractères ou null ; interdite en version 1', () => {
    const v2 = (note: unknown) =>
      antennaliveCatalogSchema.safeParse({ version: 2, tracks: [{ ...TRACK, note }] }).success;
    for (const note of [null, 'x', 'deux\nlignes', 'n'.repeat(4000)]) expect(v2(note)).toBe(true);
    for (const note of [undefined, '', 'n'.repeat(4001), 1]) expect(v2(note)).toBe(false);
    expect(antennaliveCatalogSchema.safeParse({ version: 1, tracks: [TRACK_V2] }).success).toBe(
      false,
    );
  });

  it('refuse version inconnue, champs inconnus, identifiants dupliqués, plus de 50 000 titres', () => {
    const ok = (b: unknown) => antennaliveCatalogSchema.safeParse(b).success;
    expect(ok({ version: 3, tracks: [] })).toBe(false);
    expect(ok({ version: 1, tracks: [], x: 1 })).toBe(false);
    expect(ok({ version: 1, tracks: [TRACK, { ...TRACK, title: 'Autre' }] })).toBe(false);
    const many = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ ...TRACK, mediaId: String(i) }));
    expect(ok({ version: 1, tracks: many(ANTENNALIVE_CATALOG_MAX_TRACKS) })).toBe(true);
    expect(ok({ version: 1, tracks: many(ANTENNALIVE_CATALOG_MAX_TRACKS + 1) })).toBe(false);
  });

  it('paramètre q : 2 à 100 caractères après trim', () => {
    const q = (v: unknown) => antennaliveCatalogQuerySchema.safeParse({ q: v });
    expect(q('a').success).toBe(false);
    expect(q('  a ').success).toBe(false);
    expect(q(' ab ')).toMatchObject({ success: true, data: { q: 'ab' } });
    expect(q('x'.repeat(100)).success).toBe(true);
    expect(q('x'.repeat(101)).success).toBe(false);
    expect(antennaliveCatalogQuerySchema.safeParse({}).success).toBe(false);
  });
});

describe('normalisation', () => {
  it('sans casse ni accents', () => {
    expect(normalizeCatalogText('Été')).toBe('ete');
    expect(normalizeCatalogText('ÉTÉ')).toBe('ete');
    expect(normalizeCatalogText('cœur d’Åsa Ørn')).toBe('coeur d’asa orn');
    expect(normalizeCatalogText('İstanbul')).toBe('istanbul');
    expect(normalizeCatalogText('100% pur_jus')).toBe('100% pur_jus');
  });

  it('découpe sur les espaces, ignore les mots vides', () => {
    expect(catalogQueryWords('  Été   FR\t1975 ')).toEqual(['ete', 'fr', '1975']);
    expect(catalogQueryWords('\u0301\u0301')).toEqual([]);
  });
});

describe('copie ancienne', () => {
  const t0 = Date.parse('2026-12-19T10:00:00.000Z');
  it('au-delà de 15 minutes seulement', () => {
    expect(catalogCopyIsStale('2026-12-19T10:00:00.000Z', t0 + 15 * 60_000)).toBe(false);
    expect(catalogCopyIsStale('2026-12-19T10:00:00.000Z', t0 + 15 * 60_000 + 1)).toBe(true);
    expect(catalogCopyIsStale(null, t0)).toBe(false);
  });
});

describe('insertion dans une ligne de conducteur', () => {
  const song = {
    title: 'Été indien',
    artist: 'Joe Dassin',
    year: 1975,
    durationMs: 180_400,
    introMs: 12_600,
  };
  it('copie titre, artiste, année, durée et intro', () => {
    expect(songItemFields(song, 'Nouveau')).toEqual({
      title: 'Été indien',
      artist: 'Joe Dassin',
      year: 1975,
      durationSeconds: 180,
      introSeconds: 13,
    });
  });
  it('année ou intro absentes : null (l’éditeur efface les anciennes valeurs)', () => {
    expect(songItemFields({ ...song, year: null, introMs: null }, 'N')).toMatchObject({
      year: null,
      introSeconds: null,
    });
  });
  it('respecte les bornes de l’éditeur', () => {
    const f = songItemFields(
      {
        title: 't'.repeat(200),
        artist: 'a'.repeat(200),
        year: 5,
        durationMs: 86_400_000,
        introMs: 86_400_000,
      },
      'N',
    );
    expect(f.title).toHaveLength(120);
    expect(f.artist).toHaveLength(120);
    expect(f.year).toBeNull();
    expect(f.durationSeconds).toBe(4 * 3600);
    expect(f.introSeconds).toBe(600);
    expect(songItemFields({ ...song, year: 3000 }, 'N').year).toBeNull();
    expect(songItemFields({ ...song, durationMs: 5000, introMs: 9000 }, 'N').introSeconds).toBe(5);
    expect(songItemFields({ ...song, title: '   ' }, 'Nouveau').title).toBe('Nouveau');
  });
});
