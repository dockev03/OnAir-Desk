import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  trackRemaining,
  type AuditPage,
  type ConnectorTokenCreated,
  type ConnectorTokenStatus,
} from '@onair-desk/shared';
import type { App } from '../src/app.js';
import { buildIngestServer } from '../src/connectors/ingest.js';
import { openDatabase } from '../src/db/database.js';
import { createRepos } from '../src/db/index.js';
import { migrations } from '../src/db/migrations.js';
import { ANTENNALIVE_RATE_PER_MINUTE } from '../src/routes/antennalive.js';
import { client, createTestApp, setupAdmin } from './helpers.js';
import { FakeReader } from './radiodj-fixtures.js';

let built: App | undefined;
let ingest: FastifyInstance | undefined;
const logs: string[] = [];
afterEach(async () => {
  vi.useRealTimers();
  await ingest?.close();
  await built?.app.close();
  ingest = built = undefined;
  logs.length = 0;
});

const capture = { write: (line: string) => void logs.push(line) };

/**
 * Application (journal complet capturé, sans masquage), admin, jetons AntennaLive, RadioDJ et
 * On Air, écoute dédiée aux connecteurs. Source : AntennaLive, sauf indication contraire.
 */
async function start(source: 'antennalive' | 'radiodj' | 'none' = 'antennalive') {
  const reader = new FakeReader();
  built = await createTestApp({
    env: { CONNECTOR_HTTP_PORT: '8081', RADIODJ_DB_PASSWORD: 'mot-de-passe-base' },
    connectorDeps: { radiodjReader: () => reader },
    logger: { level: 'trace', stream: capture },
  });
  const admin = await setupAdmin(built);
  const api = client(built.app, admin);
  const gen = async (c: string) =>
    ((await api('POST', `/api/settings/${c}/token`)).json() as ConnectorTokenCreated).token;
  const tokens = { antennalive: await gen('antennalive'), radiodj: await gen('radiodj') };
  const onair = await gen('onair');
  const settings: Record<string, unknown> = { automationSource: source };
  if (source === 'radiodj') {
    settings.radiodj = { host: 'studio-pc.lan', port: 3306, database: 'radiodj', user: 'u' };
  }
  expect((await api('PUT', '/api/settings', settings)).statusCode).toBe(200);
  ingest = await buildIngestServer({
    tokens: built.ctx.repos.connectorTokens,
    automation: built.ctx.automation,
    onAir: built.ctx.onAir,
    settings: built.ctx.repos.settings,
    logger: { level: 'trace', stream: capture },
  });
  return { api, reader, tokens: { ...tokens, onair } };
}

const STATE = {
  version: 1,
  nowPlaying: {
    title: 'Matin clair',
    artist: 'Les Ondes Courtes',
    durationMs: 214_000,
    elapsedMs: 40_000,
    introMs: 12_000,
    outroMs: 8_000,
  },
  next: {
    title: 'Route nationale',
    artist: 'Camille Ferrand',
    durationMs: 187_000,
    introMs: null,
    outroMs: 5_000,
  },
};

/** Requête d'AntennaLive : sans Origin ni cookie, jeton dans l'en-tête. */
const call = (
  method: 'GET' | 'PUT',
  url: string,
  token: string | null,
  payload?: unknown,
  extra: Record<string, string> = {},
) =>
  built!.app.inject({
    method,
    url,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra },
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });
const put = (token: string | null, payload: unknown = STATE) =>
  call('PUT', '/api/connectors/antennalive/state', token, payload);

const air = () => built!.ctx.air.get(1).state;

describe('jeton AntennaLive', () => {
  it('généré par l’admin, montré une fois, haché, tracé ; admin seulement', async () => {
    const { api, tokens } = await start();
    expect(tokens.antennalive).toMatch(/^[A-Za-z0-9_-]{32}$/);
    const status = (
      await api('GET', '/api/settings/antennalive/token')
    ).json() as ConnectorTokenStatus;
    expect(status).toMatchObject({ configured: true, httpPort: 8081 });
    expect(JSON.stringify(status)).not.toContain(tokens.antennalive);
    const row = built!.ctx.repos.db
      .prepare("SELECT token_hash FROM connector_tokens WHERE connector = 'antennalive'")
      .get() as { token_hash: string };
    expect(row.token_hash).not.toContain(tokens.antennalive);
    const audit = (await api('GET', '/api/audit?category=securite')).json() as AuditPage;
    expect(
      audit.entries.filter((e) => e.action === 'connector.token_generated').map((e) => e.details),
    ).toContainEqual({ connector: 'antennalive', replaced: false });
    // Sans session : refusé.
    expect((await client(built!.app)('GET', '/api/settings/antennalive/token')).statusCode).toBe(
      401,
    );
    // Régénéré : l'ancien cesse aussitôt de fonctionner.
    const next = (
      (await api('POST', '/api/settings/antennalive/token')).json() as ConnectorTokenCreated
    ).token;
    expect((await put(tokens.antennalive)).statusCode).toBe(401);
    expect((await put(next)).statusCode).toBe(204);
  });
});

describe('GET /api/connectors/antennalive', () => {
  it('200 avec le jeton AntennaLive, 401 sinon', async () => {
    const { tokens } = await start();
    const res = await call('GET', '/api/connectors/antennalive', tokens.antennalive);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, version: 3, catalogVersion: 2 });
    for (const t of [null, 'faux', tokens.radiodj, tokens.onair]) {
      expect((await call('GET', '/api/connectors/antennalive', t)).statusCode).toBe(401);
    }
  });
});

describe('PUT /api/connectors/antennalive/state', () => {
  it('heure de début = heure serveur − elapsedMs ; durées reprises ; suivant sans début', async () => {
    // Horloge figée avant la construction : le serveur garde sa fonction Date.now.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_800_000_000_000);
    const { tokens } = await start();
    const res = await put(tokens.antennalive);
    expect(res.statusCode).toBe(204);
    expect(res.body).toBe('');
    expect(air().nowPlaying).toEqual({
      title: 'Matin clair',
      artist: 'Les Ondes Courtes',
      durationMs: 214_000,
      startedAt: 1_800_000_000_000 - 40_000,
      introMs: 12_000,
      outroMs: 8_000,
    });
    expect(air().next).toEqual({
      title: 'Route nationale',
      artist: 'Camille Ferrand',
      durationMs: 187_000,
      startedAt: null,
      introMs: null,
      outroMs: 5_000,
    });
    expect(air().source).toMatchObject({ id: 'antennalive', state: 'ok', error: null });
  });

  it('401 sans jeton, avec le jeton RadioDJ ou On Air ; rien n’est pris en compte', async () => {
    const { tokens } = await start();
    for (const t of [null, 'faux', tokens.radiodj, tokens.onair]) {
      const res = await put(t);
      expect(res.statusCode).toBe(401);
      expect(res.json()).toMatchObject({ error: 'unauthorized' });
    }
    // Jeton invalide et corps illisible : 401 (le corps n'est pas lu).
    const bad = await call('PUT', '/api/connectors/antennalive/state', 'faux', '{', {
      'content-type': 'application/json',
    });
    expect(bad.statusCode).toBe(401);
    expect(air().nowPlaying).toBeNull();
  });

  it('400 pour un corps invalide, une version 2 ou un champ inconnu', async () => {
    const { tokens } = await start();
    const bodies = [
      { ...STATE, version: 4 },
      { ...STATE, version: 3 },
      { ...STATE, version: 2 },
      { ...STATE, extra: 1 },
      { ...STATE, nowPlaying: { ...STATE.nowPlaying, elapsedMs: -1 } },
      { ...STATE, next: { ...STATE.next, rating: 3 } },
      { version: 1 },
      {},
    ];
    for (const b of bodies) {
      const res = await put(tokens.antennalive, b);
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ error: 'invalid_input' });
    }
    const unreadable = await call(
      'PUT',
      '/api/connectors/antennalive/state',
      tokens.antennalive,
      '{',
      { 'content-type': 'application/json' },
    );
    expect(unreadable.statusCode).toBe(400);
    expect(air().nowPlaying).toBeNull();
  });

  it('refuse un corps de plus de 4 Kio', async () => {
    const { tokens } = await start();
    const big = { ...STATE, nowPlaying: { ...STATE.nowPlaying, title: 'x'.repeat(5000) } };
    expect((await put(tokens.antennalive, big)).statusCode).toBe(413);
  });

  it('même état renvoyé 30 s plus tard, elapsedMs croissant : temps restant juste, affichage rafraîchi', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const t0 = 1_800_000_000_000;
    vi.setSystemTime(t0);
    const { tokens } = await start();
    await put(tokens.antennalive);
    const first = built!.ctx.air.get(1);
    const remaining = (now: number) =>
      air().nowPlaying!.startedAt! + air().nowPlaying!.durationMs - now;
    expect(remaining(t0)).toBe(214_000 - 40_000);

    vi.setSystemTime(t0 + 30_000);
    const again = { ...STATE, nowPlaying: { ...STATE.nowPlaying, elapsedMs: 70_000 } };
    expect((await put(tokens.antennalive, again)).statusCode).toBe(204);
    expect(remaining(t0 + 30_000)).toBe(214_000 - 70_000);
    expect(air().nowPlaying!.startedAt).toBe(first.state.nowPlaying!.startedAt);
    // Idempotent, mais l'envoi rafraîchit l'état (nouvelle version, heure de réception).
    const second = built!.ctx.air.get(1);
    expect(second.version).toBeGreaterThan(first.version);
    expect(air().source.updatedAt).toBe(t0 + 30_000);

    // Silence d'AntennaLive : pas d'erreur, l'état reste celui du dernier envoi.
    vi.setSystemTime(t0 + 30 * 60_000);
    expect(air().source.state).toBe('ok');
    expect(air().nowPlaying?.title).toBe('Matin clair');
  });

  it('titre en cours et à venir absents : affichage vidé', async () => {
    const { tokens } = await start();
    await put(tokens.antennalive);
    expect(
      (await put(tokens.antennalive, { version: 1, nowPlaying: null, next: null })).statusCode,
    ).toBe(204);
    expect(air().nowPlaying).toBeNull();
    expect(air().next).toBeNull();
  });

  it('409 si AntennaLive n’est pas la source choisie', async () => {
    const { tokens } = await start('none');
    const res = await put(tokens.antennalive);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'antennalive_not_source' });
  });

  it('sans Origin ni cookie ; une session de navigateur ne remplace pas le jeton', async () => {
    const { api } = await start();
    // Requête d'un navigateur connecté (cookie admin, bonne origine) sans jeton : refusée.
    expect((await api('PUT', '/api/connectors/antennalive/state', STATE)).statusCode).toBe(401);
  });

  it('limite le débit', async () => {
    const { tokens } = await start();
    let last = 0;
    for (let i = 0; i <= ANTENNALIVE_RATE_PER_MINUTE; i++) {
      last = (await call('GET', '/api/connectors/antennalive', tokens.antennalive)).statusCode;
    }
    expect(last).toBe(429);
  });
});

// ---- Version 2 : live, pause, reprise, sauts (serveur HTTPS principal) ----------------

/** État version 2 : `live` et `paused` obligatoires. */
const V2 = (
  over: { live?: boolean; paused?: boolean; elapsedMs?: number } = {},
): Record<string, unknown> => ({
  version: 2,
  live: over.live ?? true,
  nowPlaying: {
    ...STATE.nowPlaying,
    elapsedMs: over.elapsedMs ?? 40_000,
    paused: over.paused ?? false,
  },
  next: STATE.next,
});

describe('PUT /api/connectors/antennalive/state, version 2', () => {
  const T0 = 1_800_000_000_000;

  it('acceptée ; lecture : heure de début = serveur − elapsedMs, pas de pause', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(T0);
    const { tokens } = await start();
    expect((await put(tokens.antennalive, V2())).statusCode).toBe(204);
    expect(air().nowPlaying).toEqual({
      title: 'Matin clair',
      artist: 'Les Ondes Courtes',
      durationMs: 214_000,
      startedAt: T0 - 40_000,
      introMs: 12_000,
      outroMs: 8_000,
    });
    expect(air().nowPlaying).not.toHaveProperty('pausedElapsedMs');
    expect(air().source).toMatchObject({ id: 'antennalive', state: 'ok' });
  });

  it('live faux accepté comme live vrai (pas de rejet)', async () => {
    const { tokens } = await start();
    expect((await put(tokens.antennalive, V2({ live: false }))).statusCode).toBe(204);
    expect(air().nowPlaying?.title).toBe('Matin clair');
  });

  it('pause : position figée ; renvois répétés et heure qui passe gardent les compteurs fixes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(T0);
    const { tokens } = await start();
    await put(tokens.antennalive, V2({ paused: true, elapsedMs: 40_000 }));
    const remaining = (now: number) => trackRemaining(air().nowPlaying!, now);
    expect(air().nowPlaying!.pausedElapsedMs).toBe(40_000);
    expect(remaining(T0)).toBe(214_000 - 40_000);

    vi.setSystemTime(T0 + 30_000);
    expect(
      (await put(tokens.antennalive, V2({ paused: true, elapsedMs: 40_000 }))).statusCode,
    ).toBe(204);
    expect(remaining(T0 + 30_000)).toBe(214_000 - 40_000);
    vi.setSystemTime(T0 + 3_600_000);
    expect(remaining(T0 + 3_600_000)).toBe(214_000 - 40_000);
    expect(air().nowPlaying!.pausedElapsedMs).toBe(40_000);
  });

  it('pause : la position reçue remplace la position figée (AntennaLive l’a corrigée)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(T0);
    const { tokens } = await start();
    await put(tokens.antennalive, V2({ paused: true, elapsedMs: 40_000 }));
    await put(tokens.antennalive, V2({ paused: true, elapsedMs: 60_000 }));
    expect(air().nowPlaying!.pausedElapsedMs).toBe(60_000);
    expect(trackRemaining(air().nowPlaying!, T0 + 90_000)).toBe(214_000 - 60_000);
  });

  it('reprise : heure de début recalée depuis la position reçue, compteurs de nouveau mobiles', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(T0);
    const { tokens } = await start();
    await put(tokens.antennalive, V2({ paused: true, elapsedMs: 40_000 }));
    vi.setSystemTime(T0 + 60_000);
    await put(tokens.antennalive, V2({ paused: false, elapsedMs: 40_000 }));
    expect(air().nowPlaying!.startedAt).toBe(T0 + 60_000 - 40_000);
    expect(air().nowPlaying).not.toHaveProperty('pausedElapsedMs');
    const remaining = (now: number) => trackRemaining(air().nowPlaying!, now);
    expect(remaining(T0 + 60_000)).toBe(214_000 - 40_000);
    expect(remaining(T0 + 90_000)).toBe(214_000 - 70_000);
  });

  it('sauts de position dans les deux sens : heure de début recalée à chaque envoi', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(T0);
    const { tokens } = await start();
    const remaining = (now: number) => trackRemaining(air().nowPlaying!, now);

    vi.setSystemTime(T0 + 10_000);
    await put(tokens.antennalive, V2({ elapsedMs: 100_000 }));
    expect(remaining(T0 + 10_000)).toBe(214_000 - 100_000);

    // Saut en avant (+50 s).
    vi.setSystemTime(T0 + 11_000);
    await put(tokens.antennalive, V2({ elapsedMs: 150_000 }));
    expect(remaining(T0 + 11_000)).toBe(214_000 - 150_000);

    // Saut en arrière (position recule à 20 s) : l'affichage suit, il n'est pas bloqué.
    vi.setSystemTime(T0 + 12_000);
    await put(tokens.antennalive, V2({ elapsedMs: 20_000 }));
    expect(remaining(T0 + 12_000)).toBe(214_000 - 20_000);
    expect(remaining(T0 + 22_000)).toBe(214_000 - 30_000);
  });

  it('titre à l’antenne absent (null) en version 2 : affichage vidé', async () => {
    const { tokens } = await start();
    await put(tokens.antennalive, V2());
    expect(
      (await put(tokens.antennalive, { version: 2, live: false, nowPlaying: null, next: null }))
        .statusCode,
    ).toBe(204);
    expect(air().nowPlaying).toBeNull();
    expect(air().next).toBeNull();
  });

  it('corps version 2 invalides refusés (400), rien n’est pris en compte', async () => {
    const { tokens } = await start();
    const bad: unknown[] = [
      { ...V2(), live: undefined },
      { ...V2(), live: 'oui' },
      { ...V2(), nowPlaying: { ...(V2().nowPlaying as object), paused: undefined } },
      { ...V2(), nowPlaying: { ...(V2().nowPlaying as object), paused: 'non' } },
      { ...V2(), next: { ...STATE.next, paused: false } },
      { ...V2(), extra: 1 },
      { ...V2(), version: 4 },
      { version: 2, live: true, next: null },
    ];
    for (const b of bad) {
      const res = await put(tokens.antennalive, b);
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ error: 'invalid_input' });
    }
    expect(air().nowPlaying).toBeNull();
  });

  it('corps de plus de 4 Kio refusé en version 2 aussi', async () => {
    const { tokens } = await start();
    const big = V2();
    (big.nowPlaying as { title: string }).title = 'x'.repeat(5000);
    expect((await put(tokens.antennalive, big)).statusCode).toBe(413);
  });
});

describe('voyant micro (POST /api/onair) et état live version 2', () => {
  it('le live annoncé ne touche pas au voyant ; le voyant ne dépend pas du live', async () => {
    const { tokens } = await start();
    await put(tokens.antennalive, V2({ live: true }));
    expect(air().onAir.on).toBe(false);
    const res = await built!.app.inject({
      method: 'POST',
      url: '/api/onair',
      headers: { authorization: `Bearer ${tokens.antennalive}` },
      payload: { state: 'on' },
    });
    expect(res.statusCode).toBe(200);
    expect(air().onAir).toMatchObject({ on: true, source: 'http' });
    // Un live faux ensuite n'éteint pas le voyant.
    await put(tokens.antennalive, V2({ live: false }));
    expect(air().onAir.on).toBe(true);
  });
});

describe('POST /api/onair avec le jeton AntennaLive (écoute des connecteurs)', () => {
  const post = (token: string | null, payload: unknown) =>
    ingest!.inject({
      method: 'POST',
      url: '/api/onair',
      headers: token ? { authorization: `Bearer ${token}` } : {},
      payload: payload as object,
    });

  it('voyant et chronomètre micro mis à jour ; on répété sans effet sur since', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const t0 = 1_800_000_000_000;
    vi.setSystemTime(t0);
    const { tokens } = await start();
    let res = await post(tokens.antennalive, { state: 'on' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ on: true, since: t0 });
    expect(air().onAir).toMatchObject({ on: true, since: t0, source: 'http' });

    vi.setSystemTime(t0 + 5_000);
    res = await post(tokens.antennalive, { state: 'on' });
    expect(res.json()).toEqual({ on: true, since: t0 });

    vi.setSystemTime(t0 + 65_000);
    res = await post(tokens.antennalive, { state: 'off' });
    expect(res.json()).toEqual({ on: false, since: t0 + 65_000 });
    expect(air().onAir.lastDurationMs).toBe(65_000);
  });

  it('corps on / off seulement ; jeton RadioDJ refusé ; jeton On Air inchangé', async () => {
    const { tokens } = await start();
    for (const b of [{ state: 'toggle' }, { state: 'on', x: 1 }, {}]) {
      expect((await post(tokens.antennalive, b)).statusCode).toBe(400);
    }
    expect((await post(tokens.radiodj, { state: 'on' })).statusCode).toBe(401);
    expect((await post(null, { state: 'on' })).statusCode).toBe(401);
    expect((await post(tokens.onair, { state: 'toggle' })).statusCode).toBe(200);
    // Le jeton AntennaLive ne vaut que pour POST : la lecture reste au jeton On Air.
    const get = await ingest!.inject({
      method: 'GET',
      url: '/api/onair',
      headers: { authorization: `Bearer ${tokens.antennalive}` },
    });
    expect(get.statusCode).toBe(401);
  });
});

describe('POST /api/onair avec le jeton AntennaLive (serveur HTTPS principal)', () => {
  /** Comme AntennaLive : même adresse que l'état, sans Origin ni cookie. */
  const post = (token: string | null, payload: unknown, extra: Record<string, string> = {}) =>
    built!.app.inject({
      method: 'POST',
      url: '/api/onair',
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra },
      payload: payload as object,
    });

  it('voyant allumé puis éteint ; on répété sans effet sur since', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const t0 = 1_800_000_000_000;
    vi.setSystemTime(t0);
    const { tokens } = await start();
    let res = await post(tokens.antennalive, { state: 'on' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ on: true, since: t0 });
    expect(air().onAir).toMatchObject({ on: true, since: t0, source: 'http' });

    vi.setSystemTime(t0 + 5_000);
    res = await post(tokens.antennalive, { state: 'on' });
    expect(res.json()).toEqual({ on: true, since: t0 });

    vi.setSystemTime(t0 + 30_000);
    res = await post(tokens.antennalive, { state: 'off' });
    expect(res.json()).toEqual({ on: false, since: t0 + 30_000 });
    expect(air().onAir.lastDurationMs).toBe(30_000);
  });

  it('jeton AntennaLive seulement (On Air et RadioDJ refusés), corps on / off seulement', async () => {
    const { tokens } = await start();
    for (const t of [null, 'faux', tokens.radiodj, tokens.onair]) {
      expect((await post(t, { state: 'on' })).statusCode).toBe(401);
    }
    expect(air().onAir.on).toBe(false);
    for (const b of [{ state: 'toggle' }, { state: 'on', x: 1 }, {}]) {
      expect((await post(tokens.antennalive, b)).statusCode).toBe(400);
    }
    // Une session de navigateur ne remplace pas le jeton, même avec une Origin valide.
    expect((await post(null, { state: 'on' }, { origin: 'https://localhost' })).statusCode).toBe(
      401,
    );
  });

  it('indépendant de la source choisie : le micro reste un signal studio', async () => {
    const { tokens } = await start('none');
    const res = await post(tokens.antennalive, { state: 'on' });
    expect(res.statusCode).toBe(200);
    expect(air().onAir.on).toBe(true);
  });
});

describe('journal', () => {
  it('le jeton AntennaLive n’apparaît jamais, même refusé ou mal formé', async () => {
    const { tokens } = await start();
    await put(tokens.antennalive);
    await put(tokens.antennalive, { version: 2 });
    await call('GET', '/api/connectors/antennalive', tokens.antennalive);
    await put(`${tokens.antennalive}x`);
    await ingest!.inject({
      method: 'POST',
      url: '/api/onair',
      headers: { authorization: `Bearer ${tokens.antennalive}` },
      payload: { state: 'on' },
    });
    const all = logs.join('\n');
    expect(all).toContain('/api/connectors/antennalive/state');
    expect(all).toContain('Requête AntennaLive refusée');
    expect(all).not.toContain(tokens.antennalive);
  });
});

describe('bascule de source', () => {
  it('de RadioDJ à AntennaLive : l’ancien connecteur est arrêté proprement', async () => {
    const { api, tokens, reader } = await start('radiodj');
    // Source RadioDJ : l'état AntennaLive n'est pas pris en compte.
    expect((await put(tokens.antennalive)).statusCode).toBe(409);
    expect(air().source.id).toBe('radiodj');

    expect(
      (await api('PUT', '/api/settings', { automationSource: 'antennalive' })).statusCode,
    ).toBe(200);
    await vi.waitFor(() => expect(reader.closed).toBe(true));
    const reads = reader.reads;
    // En attente du premier envoi : rien d'affiché de l'ancienne source.
    expect(air().source).toMatchObject({ id: 'antennalive', state: 'stopped' });
    expect(air().nowPlaying).toBeNull();

    expect((await put(tokens.antennalive)).statusCode).toBe(204);
    expect(air().nowPlaying?.title).toBe('Matin clair');
    expect(air().source).toMatchObject({ id: 'antennalive', state: 'ok' });
    // Le signal RadioDJ n'est plus transmis à aucune source, la base n'est plus lue.
    expect(built!.ctx.automation.signal('radiodj', 'X - Y')).toBe(false);
    await new Promise((r) => setTimeout(r, 50));
    expect(reader.reads).toBe(reads);

    const audit = (await api('GET', '/api/audit?category=antenne')).json() as AuditPage;
    expect(
      audit.entries.find((e) => e.action === 'automation.source_changed')?.details,
    ).toMatchObject({ to: 'antennalive' });
  });

  it('d’AntennaLive à aucune source : états suivants ignorés (409)', async () => {
    const { api, tokens } = await start();
    await put(tokens.antennalive);
    await api('PUT', '/api/settings', { automationSource: 'none' });
    expect(air().nowPlaying).toBeNull();
    expect((await put(tokens.antennalive)).statusCode).toBe(409);
    expect(air().nowPlaying).toBeNull();
  });
});

describe('migration 13', () => {
  it('jetons RadioDJ et On Air conservés ; jeton AntennaLive accepté', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onair-db-'));
    try {
      let db = openDatabase(dir, () => {}, migrations.slice(0, 12));
      db.prepare(
        "INSERT INTO connector_tokens (connector, token_hash) VALUES ('radiodj', 'r'), ('onair', 'o')",
      ).run();
      expect(() =>
        db
          .prepare(
            "INSERT INTO connector_tokens (connector, token_hash) VALUES ('antennalive', 'a')",
          )
          .run(),
      ).toThrow();
      db.close();
      db = openDatabase(dir);
      const repos = createRepos(db);
      expect(repos.connectorTokens.matches('radiodj', 'r')).toBe(true);
      expect(repos.connectorTokens.matches('onair', 'o')).toBe(true);
      repos.connectorTokens.set('antennalive', 'a');
      expect(repos.connectorTokens.matches('antennalive', 'a')).toBe(true);
      expect(repos.connectorTokens.matches('onair', 'a')).toBe(false);
      db.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
