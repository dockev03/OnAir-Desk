import { describe, expect, it } from 'vitest';
import {
  ANTENNALIVE_API_VERSION,
  ANTENNALIVE_LIVE_TTL_MS,
  antennaliveEventIdSchema,
  antennaliveItemKind,
  antennaliveOnAirSchema,
  antennalivePlaySchema,
  antennaliveStateSchema,
} from './antennalive.js';

const valid = {
  version: 1,
  nowPlaying: {
    title: 'Matin clair',
    artist: 'Les Ondes Courtes',
    durationMs: 214_000,
    elapsedMs: 42_000,
    introMs: 12_000,
    outroMs: null,
  },
  next: { title: 'Route nationale', artist: 'Camille Ferrand', durationMs: 187_000 },
};

const validV2 = {
  version: 2,
  live: true,
  nowPlaying: { ...valid.nowPlaying, paused: false },
  next: valid.next,
};

describe('état AntennaLive, version 1 (inchangée)', () => {
  it('accepte un état complet, intro / outro absentes ou nulles, et des titres absents', () => {
    expect(antennaliveStateSchema.safeParse(valid).success).toBe(true);
    expect(
      antennaliveStateSchema.safeParse({ version: 1, nowPlaying: null, next: null }).success,
    ).toBe(true);
  });

  it('refuse un champ inconnu, un champ manquant ou hors bornes', () => {
    const bad = [
      { ...valid, extra: true },
      { ...valid, nowPlaying: { ...valid.nowPlaying, rating: 5 } },
      { ...valid, next: { ...valid.next, elapsedMs: 0 } },
      { ...valid, nowPlaying: { ...valid.nowPlaying, elapsedMs: undefined } },
      { ...valid, nowPlaying: { ...valid.nowPlaying, durationMs: -1 } },
      { ...valid, nowPlaying: { ...valid.nowPlaying, durationMs: 1.5 } },
      { ...valid, nowPlaying: { ...valid.nowPlaying, title: ' ' } },
      { version: 1, nowPlaying: null },
      // Les champs de la version 2 ne se mélangent pas à la version 1.
      { ...valid, live: true },
      { ...valid, nowPlaying: { ...valid.nowPlaying, paused: false } },
    ];
    for (const b of bad) expect(antennaliveStateSchema.safeParse(b).success).toBe(false);
  });
});

describe('état AntennaLive, version 2', () => {
  it('accepte live vrai ou faux, titre en lecture ou en pause, titres absents', () => {
    expect(ANTENNALIVE_API_VERSION).toBe(3);
    expect(antennaliveStateSchema.safeParse(validV2).success).toBe(true);
    expect(
      antennaliveStateSchema.safeParse({
        ...validV2,
        live: false,
        nowPlaying: { ...validV2.nowPlaying, paused: true },
      }).success,
    ).toBe(true);
    expect(
      antennaliveStateSchema.safeParse({ version: 2, live: false, nowPlaying: null, next: null })
        .success,
    ).toBe(true);
  });

  it('refuse live absent ou non booléen, paused absent ou non booléen dans nowPlaying', () => {
    const bad = [
      { ...validV2, live: undefined },
      { ...validV2, live: 'true' },
      { ...validV2, live: 1 },
      { ...validV2, nowPlaying: { ...validV2.nowPlaying, paused: undefined } },
      { ...validV2, nowPlaying: { ...validV2.nowPlaying, paused: 'false' } },
      { ...validV2, nowPlaying: { ...validV2.nowPlaying, paused: null } },
    ];
    for (const b of bad) expect(antennaliveStateSchema.safeParse(b).success).toBe(false);
  });

  it('nowPlaying et next obligatoires (peuvent être null) ; paused interdit dans next', () => {
    expect(antennaliveStateSchema.safeParse({ version: 2, live: true, next: null }).success).toBe(
      false,
    );
    expect(
      antennaliveStateSchema.safeParse({ version: 2, live: true, nowPlaying: null }).success,
    ).toBe(false);
    expect(
      antennaliveStateSchema.safeParse({
        ...validV2,
        next: { ...validV2.next, paused: false },
      }).success,
    ).toBe(false);
  });

  it('refuse un champ inconnu, une autre version, des bornes dépassées', () => {
    const bad = [
      { ...validV2, extra: 1 },
      { ...validV2, nowPlaying: { ...validV2.nowPlaying, rating: 5 } },
      { ...validV2, nowPlaying: { ...validV2.nowPlaying, elapsedMs: -1 } },
      { ...validV2, version: 4 },
      { ...validV2, version: 0 },
      { ...validV2, version: '2' },
      { ...validV2, next: { ...validV2.next, durationMs: 86_400_001 } },
    ];
    for (const b of bad) expect(antennaliveStateSchema.safeParse(b).success).toBe(false);
  });

  it('la durée de validité du live est de 45 s', () => {
    expect(ANTENNALIVE_LIVE_TTL_MS).toBe(45_000);
  });
});

const validV3 = {
  version: 3,
  live: true,
  nowPlaying: {
    ...valid.nowPlaying,
    paused: false,
    rundownItem: { rundownId: '12', itemId: 'a1' },
  },
  next: valid.next,
};

describe('état AntennaLive, version 3', () => {
  it('reprend la version 2 ; rundownItem facultatif, strict, absent de next', () => {
    expect(antennaliveStateSchema.safeParse(validV3).success).toBe(true);
    const { rundownItem: _r, ...bare } = validV3.nowPlaying;
    expect(antennaliveStateSchema.safeParse({ ...validV3, nowPlaying: bare }).success).toBe(true);
    expect(
      antennaliveStateSchema.safeParse({ version: 3, live: false, nowPlaying: null, next: null })
        .success,
    ).toBe(true);
    const bad = [
      { ...validV3, nowPlaying: { ...bare, rundownItem: null } },
      { ...validV3, nowPlaying: { ...bare, rundownItem: { rundownId: '1' } } },
      { ...validV3, nowPlaying: { ...bare, rundownItem: { rundownId: '1', itemId: '' } } },
      {
        ...validV3,
        nowPlaying: { ...bare, rundownItem: { rundownId: '1', itemId: 'a', extra: 1 } },
      },
      { ...validV3, next: { ...valid.next, rundownItem: { rundownId: '1', itemId: 'a' } } },
      { ...validV3, nowPlaying: { ...bare, paused: undefined } },
      { ...validV3, live: undefined },
      { ...validV3, extra: 1 },
      { ...validV3, version: 4 },
    ];
    for (const b of bad) expect(antennaliveStateSchema.safeParse(b).success).toBe(false);
    // Un rundownItem n'existe pas dans les versions précédentes.
    expect(
      antennaliveStateSchema.safeParse({ ...validV2, nowPlaying: validV3.nowPlaying }).success,
    ).toBe(false);
  });
});

describe('passage réel', () => {
  const ok = { rundownId: '12', itemId: 'a1', startedAt: '2026-12-19T10:15:12.345Z' };

  it('UUID et corps stricts, heure UTC avec millisecondes', () => {
    const uuid = '3f1c2b4e-8a6d-4f0e-9b1a-2d7c5e9a1b01';
    expect(antennaliveEventIdSchema.safeParse(uuid).success).toBe(true);
    expect(antennaliveEventIdSchema.safeParse(uuid.toUpperCase()).success).toBe(true);
    expect(antennaliveEventIdSchema.safeParse('abc').success).toBe(false);
    expect(antennalivePlaySchema.safeParse(ok).success).toBe(true);
    const bad = [
      { ...ok, extra: 1 },
      { ...ok, startedAt: '2026-12-19T10:15:12Z' },
      { ...ok, startedAt: '2026-12-19T10:15:12.3Z' },
      { ...ok, startedAt: '2026-12-19T11:15:12.345+01:00' },
      { ...ok, startedAt: '2026-12-19 10:15:12.345Z' },
      { ...ok, startedAt: '2026-02-30T10:15:12.345Z' },
      { ...ok, startedAt: 1_800_000_000_000 },
      { ...ok, itemId: '' },
      { ...ok, rundownId: 12 },
      { rundownId: '12', itemId: 'a1' },
    ];
    for (const b of bad) expect(antennalivePlaySchema.safeParse(b).success).toBe(false);
  });
});

describe('correspondance des lignes natives avec les kind du contrat', () => {
  const kind = (typeId: string, artist = '', scriptId: number | null = null) =>
    antennaliveItemKind({ typeId, artist, scriptId });

  it('jingle, pub, titre et chronique enregistrée : audio', () => {
    expect(kind('jingle')).toBe('audio');
    expect(kind('pub')).toBe('audio');
    expect(kind('titre')).toBe('audio');
    expect(kind('chronique')).toBe('audio');
    expect(kind('autre', 'Joe Dassin')).toBe('audio');
    // Jingle ou pub avec un script attaché : toujours un son.
    expect(kind('jingle', '', 4)).toBe('audio');
  });

  it('parole : script attaché → microphone ; texte seul → note', () => {
    expect(kind('chronique', '', 7)).toBe('microphone');
    expect(kind('interview', '', 7)).toBe('microphone');
    expect(kind('flash')).toBe('note');
    expect(kind('personnalise')).toBe('note');
    expect(kind('personnalise', '  ')).toBe('note');
  });
});

describe('voyant On Air', () => {
  it('on ou off seulement', () => {
    expect(antennaliveOnAirSchema.safeParse({ state: 'on' }).success).toBe(true);
    expect(antennaliveOnAirSchema.safeParse({ state: 'toggle' }).success).toBe(false);
  });
});
