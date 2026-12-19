import { describe, expect, it } from 'vitest';
import {
  ANTENNALIVE_API_VERSION,
  ANTENNALIVE_LIVE_TTL_MS,
  antennaliveOnAirSchema,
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
    expect(ANTENNALIVE_API_VERSION).toBe(2);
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
      { ...validV2, version: 3 },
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

describe('voyant On Air', () => {
  it('on ou off seulement', () => {
    expect(antennaliveOnAirSchema.safeParse({ state: 'on' }).success).toBe(true);
    expect(antennaliveOnAirSchema.safeParse({ state: 'toggle' }).success).toBe(false);
  });
});
