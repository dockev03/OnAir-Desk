import { describe, expect, it } from 'vitest';
import { antennaliveOnAirSchema, antennaliveStateSchema } from './antennalive.js';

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

describe('état AntennaLive (schéma State, version 1)', () => {
  it('accepte un état complet, intro / outro absentes ou nulles, et des titres absents', () => {
    expect(antennaliveStateSchema.safeParse(valid).success).toBe(true);
    expect(
      antennaliveStateSchema.safeParse({ version: 1, nowPlaying: null, next: null }).success,
    ).toBe(true);
  });

  it('refuse une autre version, un champ inconnu, un champ manquant ou hors bornes', () => {
    const bad = [
      { ...valid, version: 2 },
      { ...valid, extra: true },
      { ...valid, nowPlaying: { ...valid.nowPlaying, rating: 5 } },
      { ...valid, next: { ...valid.next, elapsedMs: 0 } },
      { ...valid, nowPlaying: { ...valid.nowPlaying, elapsedMs: undefined } },
      { ...valid, nowPlaying: { ...valid.nowPlaying, durationMs: -1 } },
      { ...valid, nowPlaying: { ...valid.nowPlaying, durationMs: 1.5 } },
      { ...valid, nowPlaying: { ...valid.nowPlaying, title: ' ' } },
      { version: 1, nowPlaying: null },
    ];
    for (const b of bad) expect(antennaliveStateSchema.safeParse(b).success).toBe(false);
  });

  it('voyant On Air : on ou off seulement', () => {
    expect(antennaliveOnAirSchema.safeParse({ state: 'on' }).success).toBe(true);
    expect(antennaliveOnAirSchema.safeParse({ state: 'toggle' }).success).toBe(false);
  });
});
