import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AntennaliveRundown,
  ConnectorTokenCreated,
  Rundown,
  RundownItemInput,
  RundownReportView,
} from '@onair-desk/shared';
import type { App } from '../src/app.js';
import { AntennaliveService } from '../src/antennalive.js';
import { client, cookieFrom, createTestApp, setupAdmin } from './helpers.js';

/**
 * Contrat AntennaLive 16b : lecture du conducteur de l'écran studio (GET .../rundown), état
 * version 3 et passages réels par identifiant de ligne (PUT .../plays/{eventId}).
 */

let built: App;
const S = 1000;
const MIN = 60_000;
/** 3 novembre 2026, 7 h à Paris (UTC+1). */
const SHOW = Date.UTC(2026, 10, 3, 6, 0, 0);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(SHOW - 5 * MIN);
});
afterEach(async () => {
  await built?.app.close();
  vi.useRealTimers();
});

const at = (ms: number) => vi.setSystemTime(ms);
const iso = (ms: number) => new Date(ms).toISOString();

const E1 = '3f1c2b4e-8a6d-4f0e-9b1a-2d7c5e9a1b01';
const E2 = '3f1c2b4e-8a6d-4f0e-9b1a-2d7c5e9a1b02';
const E3 = '3f1c2b4e-8a6d-4f0e-9b1a-2d7c5e9a1b03';

const item = (uid: string, over: Partial<RundownItemInput> = {}): RundownItemInput => ({
  uid,
  typeId: 'autre',
  title: `Ligne ${uid}`,
  durationSeconds: 60,
  notes: '',
  scriptId: null,
  artist: '',
  year: null,
  introSeconds: null,
  tags: [],
  cuttable: false,
  ...over,
});

const song = { typeId: 'titre', title: 'Été Indien', artist: 'Joe Dassin', durationSeconds: 180 };
const ITEMS = [
  item('j', { typeId: 'jingle', title: 'Jingle matin', durationSeconds: 10 }),
  item('s1', song),
  item('s2', song),
  item('p', { typeId: 'pub', title: 'Pub garage', durationSeconds: 30 }),
  item('c', { typeId: 'chronique', title: 'Chronique jardin', durationSeconds: 120 }),
  item('m', { title: 'Consigne micro', durationSeconds: 20, cuttable: true }),
];

async function start() {
  built = await createTestApp();
  const adminCookie = await setupAdmin(built);
  const admin = client(built.app, adminCookie);
  const gen = async (c: string) =>
    ((await admin('POST', `/api/settings/${c}/token`)).json() as ConnectorTokenCreated).token;
  const tokens = {
    antennalive: await gen('antennalive'),
    radiodj: await gen('radiodj'),
    onair: await gen('onair'),
  };
  expect(
    (await admin('PUT', '/api/settings', { automationSource: 'antennalive' })).statusCode,
  ).toBe(200);
  const { token } = (await admin('POST', '/api/devices', { name: 'Afficheur' })).json();
  const kiosk = client(
    built.app,
    cookieFrom(await client(built.app)('POST', '/api/kiosk/pair', { token }), 'oad_device'),
  );
  const create = async (title: string, items: RundownItemInput[], extra = {}) => {
    const res = await admin('POST', '/api/rundowns', {
      ownerId: null,
      title,
      airDate: '2026-11-03',
      startTime: '07:00',
      endTime: '07:10',
      items,
      ...extra,
    });
    expect(res.statusCode, res.body).toBe(201);
    return res.json() as Rundown;
  };
  const rundown = await create('Matinale', ITEMS);
  return { admin, kiosk, tokens, rundown, create };
}

const call = (
  method: 'GET' | 'PUT',
  url: string,
  token: string | null,
  payload?: unknown,
  extra: Record<string, string> = {},
) =>
  built.app.inject({
    method,
    url,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra },
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });
const getRundown = (token: string | null) =>
  call('GET', '/api/connectors/antennalive/rundown', token);
const putPlay = (token: string | null, eventId: string, body: unknown) =>
  call('PUT', `/api/connectors/antennalive/plays/${eventId}`, token, body);
const putState = (token: string | null, body: unknown) =>
  call('PUT', '/api/connectors/antennalive/state', token, body);

const show = (kiosk: ReturnType<typeof client>, rundownId: number, itemUid: string) =>
  kiosk('POST', '/api/prompter', { rundownId, itemUid });
const air = () => built.ctx.air.get(1).state;

/** Heure réelle (ms) de chaque ligne d'après le bilan du déroulé d'antenne. */
async function actual(admin: ReturnType<typeof client>, rundownId: number) {
  const view = (
    await admin('GET', `/api/rundowns/${rundownId}/report`)
  ).json() as RundownReportView;
  return Object.fromEntries((view.report?.lines ?? []).map((l) => [l.uid, l.actualAt]));
}

describe('GET /api/connectors/antennalive/rundown', () => {
  it('jeton AntennaLive seul : RadioDJ, On Air, absent, faux et session de navigateur refusés', async () => {
    const { admin, kiosk, tokens, rundown } = await start();
    await show(kiosk, rundown.id, 'j');
    expect((await getRundown(tokens.antennalive)).statusCode).toBe(200);
    for (const t of [null, 'faux', tokens.radiodj, tokens.onair]) {
      const res = await getRundown(t);
      expect(res.statusCode).toBe(401);
      expect(res.json()).toMatchObject({ error: 'unauthorized' });
    }
    expect((await admin('GET', '/api/connectors/antennalive/rundown')).statusCode).toBe(401);
    // Le jeton ne donne aucun accès aux routes studio.
    const studio = await call('GET', `/api/rundowns/${rundown.id}`, tokens.antennalive);
    expect(studio.statusCode).toBe(401);
  });

  it('404 rundown_not_found tant qu’aucun conducteur n’est suivi, ou s’il est à la corbeille', async () => {
    const { admin, kiosk, tokens, rundown } = await start();
    const none = await getRundown(tokens.antennalive);
    expect(none.statusCode).toBe(404);
    expect(none.json()).toMatchObject({ error: 'rundown_not_found' });
    await show(kiosk, rundown.id, 'j');
    expect((await getRundown(tokens.antennalive)).statusCode).toBe(200);
    expect((await admin('DELETE', `/api/rundowns/${rundown.id}`)).statusCode).toBe(204);
    expect((await getRundown(tokens.antennalive)).json()).toMatchObject({
      error: 'rundown_not_found',
    });
  });

  it('contrat exact : champs, ordre, durées en ms, fin imposée, correspondance des types', async () => {
    const { kiosk, tokens, rundown } = await start();
    await show(kiosk, rundown.id, 'j');
    const body = (await getRundown(tokens.antennalive)).json() as AntennaliveRundown;
    expect(Object.keys(body)).toEqual(['id', 'name', 'airDate', 'targetEndAt', 'items']);
    expect(body).toMatchObject({
      id: String(rundown.id),
      name: 'Matinale',
      airDate: '2026-11-03',
      targetEndAt: '2026-11-03T06:10:00.000Z',
    });
    for (const i of body.items) {
      expect(Object.keys(i)).toEqual(['id', 'kind', 'title', 'artist', 'durationMs', 'cut']);
    }
    expect(body.items).toEqual([
      {
        id: 'j',
        kind: 'audio',
        title: 'Jingle matin',
        artist: null,
        durationMs: 10_000,
        cut: false,
      },
      {
        id: 's1',
        kind: 'audio',
        title: 'Été Indien',
        artist: 'Joe Dassin',
        durationMs: 180_000,
        cut: false,
      },
      {
        id: 's2',
        kind: 'audio',
        title: 'Été Indien',
        artist: 'Joe Dassin',
        durationMs: 180_000,
        cut: false,
      },
      { id: 'p', kind: 'audio', title: 'Pub garage', artist: null, durationMs: 30_000, cut: false },
      {
        id: 'c',
        kind: 'audio',
        title: 'Chronique jardin',
        artist: null,
        durationMs: 120_000,
        cut: false,
      },
      {
        id: 'm',
        kind: 'note',
        title: 'Consigne micro',
        artist: null,
        durationMs: 20_000,
        cut: true,
      },
    ]);
    // Aucun chemin machine ni URL de média, aucun jeton.
    expect(JSON.stringify(body)).not.toMatch(/https?:|\\\\|\/home|scriptId|notes/);
  });

  it('sans fin imposée : targetEndAt null', async () => {
    const { kiosk, tokens, create } = await start();
    const open = await create('Sans fin', [item('x')], { endTime: null });
    await show(kiosk, open.id, 'x');
    const body = (await getRundown(tokens.antennalive)).json() as AntennaliveRundown;
    expect(body.targetEndAt).toBeNull();
    expect(body.items.map((i) => i.id)).toEqual(['x']);
  });

  it('IDs stables après renommage et déplacement ; deux occurrences identiques distinctes', async () => {
    const { admin, kiosk, tokens, rundown } = await start();
    await show(kiosk, rundown.id, 'j');
    const before = (await getRundown(tokens.antennalive)).json() as AntennaliveRundown;
    expect(new Set(before.items.map((i) => i.id)).size).toBe(before.items.length);
    expect(before.items.filter((i) => i.title === 'Été Indien').map((i) => i.id)).toEqual([
      's1',
      's2',
    ]);

    const moved = [...ITEMS].reverse().map((i) => ({ ...i, title: `${i.title} (v2)` }));
    const saved = await admin('PATCH', `/api/rundowns/${rundown.id}`, {
      version: rundown.version,
      title: 'Matinale renommée',
      items: moved,
    });
    expect(saved.statusCode, saved.body).toBe(200);
    const after = (await getRundown(tokens.antennalive)).json() as AntennaliveRundown;
    expect(after.id).toBe(before.id);
    expect(after.name).toBe('Matinale renommée');
    expect(after.items.map((i) => i.id)).toEqual(before.items.map((i) => i.id).reverse());
    expect(after.items.every((i) => i.title.endsWith('(v2)'))).toBe(true);
  });

  it('un ID supprimé n’est jamais réattribué, même si le client réutilise l’uid', async () => {
    const { admin, kiosk, tokens, rundown } = await start();
    await show(kiosk, rundown.id, 'j');
    const without = ITEMS.filter((i) => i.uid !== 'm');
    const v2 = (
      await admin('PATCH', `/api/rundowns/${rundown.id}`, {
        version: rundown.version,
        items: without,
      })
    ).json() as Rundown;
    const readded = await admin('PATCH', `/api/rundowns/${rundown.id}`, {
      version: v2.version,
      items: [...without, item('m', { title: 'Autre ligne' })],
    });
    expect(readded.statusCode, readded.body).toBe(200);
    const ids = ((await getRundown(tokens.antennalive)).json() as AntennaliveRundown).items.map(
      (i) => i.id,
    );
    expect(ids).toEqual(['j', 's1', 's2', 'p', 'c', 'm.1']);
    // L'ancien ID n'existe plus : il ne désigne pas la nouvelle ligne.
    const body = { rundownId: String(rundown.id), itemId: 'm', startedAt: iso(SHOW + 5 * S) };
    const old = await putPlay(tokens.antennalive, E1, body);
    expect(old.statusCode).toBe(404);
    expect(old.json()).toMatchObject({ error: 'rundown_item_not_found' });
    expect((await putPlay(tokens.antennalive, E2, { ...body, itemId: 'm.1' })).statusCode).toBe(
      204,
    );
    // Forme non canonique : refusée comme inconnue.
    expect(
      (await putPlay(tokens.antennalive, E3, { ...body, itemId: 'm.0' })).json(),
    ).toMatchObject({
      error: 'rundown_item_not_found',
    });
  });
});

describe('PUT /api/connectors/antennalive/plays/{eventId}', () => {
  const body = (rundownId: number, itemId: string, ms: number) => ({
    rundownId: String(rundownId),
    itemId,
    startedAt: iso(ms),
  });

  it('jeton dédié seulement ; corps et UUID invalides : 400 invalid_input', async () => {
    const { tokens, rundown } = await start();
    const ok = body(rundown.id, 'j', SHOW + 5 * S);
    for (const t of [null, 'faux', tokens.radiodj, tokens.onair]) {
      expect((await putPlay(t, E1, ok)).statusCode).toBe(401);
    }
    const bad: [string, unknown][] = [
      [E1, { ...ok, extra: 1 }],
      [E1, { rundownId: ok.rundownId, itemId: 'j' }],
      [E1, { ...ok, startedAt: '2026-11-03T06:00:05Z' }],
      [E1, { ...ok, startedAt: '2026-11-03T07:00:05.000+01:00' }],
      [E1, { ...ok, startedAt: '2026-02-31T06:00:05.000Z' }],
      [E1, { ...ok, startedAt: SHOW }],
      [E1, { ...ok, itemId: '' }],
      [E1, { ...ok, rundownId: 12 }],
      [E1, {}],
      ['pas-un-uuid', ok],
    ];
    for (const [id, b] of bad) {
      const res = await putPlay(tokens.antennalive, id, b);
      expect(res.statusCode, JSON.stringify(b)).toBe(400);
      expect(res.json()).toMatchObject({ error: 'invalid_input' });
    }
    const unreadable = await call(
      'PUT',
      `/api/connectors/antennalive/plays/${E1}`,
      tokens.antennalive,
      '{',
      {
        'content-type': 'application/json',
      },
    );
    expect(unreadable.statusCode).toBe(400);
    // Rien d'enregistré par les refus.
    expect(built.ctx.repos.plays.find(E1)).toBeUndefined();
  });

  it('204 ; renvoi du même corps (même UUID) : 204 sans doublon ; UUID en majuscules identique', async () => {
    const { tokens, rundown } = await start();
    const b = body(rundown.id, 'j', SHOW + 5 * S);
    const first = await putPlay(tokens.antennalive, E1, b);
    expect(first.statusCode).toBe(204);
    expect(first.body).toBe('');
    expect((await putPlay(tokens.antennalive, E1, b)).statusCode).toBe(204);
    expect((await putPlay(tokens.antennalive, E1.toUpperCase(), b)).statusCode).toBe(204);
    const rows = built.ctx.repos.db
      .prepare('SELECT COUNT(*) AS n FROM antennalive_plays')
      .get() as {
      n: number;
    };
    expect(rows.n).toBe(1);
  });

  it('même UUID, contenu différent : 409 event_conflict, rien n’est modifié', async () => {
    const { tokens, rundown } = await start();
    const b = body(rundown.id, 'j', SHOW + 5 * S);
    await putPlay(tokens.antennalive, E1, b);
    for (const other of [
      { ...b, startedAt: iso(SHOW + 6 * S) },
      { ...b, itemId: 's1' },
      { ...b, rundownId: String(rundown.id + 1) },
      { ...b, itemId: 'inconnu' },
    ]) {
      const res = await putPlay(tokens.antennalive, E1, other);
      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ error: 'event_conflict' });
    }
    expect(built.ctx.repos.plays.find(E1)).toMatchObject({ itemUid: 'j', startedAt: SHOW + 5 * S });
  });

  it('référence absente : 404 rundown_item_not_found (ligne, conducteur, conducteur non numérique)', async () => {
    const { tokens, rundown } = await start();
    for (const b of [
      body(rundown.id, 'inconnue', SHOW),
      { ...body(rundown.id, 'j', SHOW), rundownId: String(rundown.id + 100) },
      { ...body(rundown.id, 'j', SHOW), rundownId: 'abc' },
      { ...body(rundown.id, 'j', SHOW), rundownId: '0' },
    ]) {
      const res = await putPlay(tokens.antennalive, E1, b);
      expect(res.statusCode).toBe(404);
      expect(res.json()).toMatchObject({ error: 'rundown_item_not_found' });
    }
    expect(built.ctx.repos.plays.find(E1)).toBeUndefined();
  });

  it('jingle, pub et chronique pointés par ID ; deux occurrences identiques distinguées', async () => {
    const { admin, kiosk, tokens, rundown } = await start();
    at(SHOW + 1 * S);
    await show(kiosk, rundown.id, 'j');
    const times = { j: 3, s2: 20, p: 200, c: 230 } as const;
    let n = 0;
    for (const [uid, sec] of Object.entries(times)) {
      const e = `3f1c2b4e-8a6d-4f0e-9b1a-2d7c5e9a2b0${n++}`;
      expect(
        (await putPlay(tokens.antennalive, e, body(rundown.id, uid, SHOW + sec * S))).statusCode,
      ).toBe(204);
    }
    const lines = await actual(admin, rundown.id);
    // Jingle : l'heure de première trame remplace celle de l'écran (SHOW + 1 s).
    expect(lines).toMatchObject({
      j: SHOW + 3 * S,
      s2: SHOW + 20 * S,
      p: SHOW + 200 * S,
      c: SHOW + 230 * S,
    });
    // La première occurrence du titre n'est pas pointée à la place de la seconde.
    expect(lines.s1).toBeNull();
  });

  it('passage rejoué (autre UUID) : tous conservés, le premier chronologiquement fait foi', async () => {
    const { admin, kiosk, tokens, rundown } = await start();
    at(SHOW + 1 * S);
    await show(kiosk, rundown.id, 'j');
    await putPlay(tokens.antennalive, E1, body(rundown.id, 'p', SHOW + 100 * S));
    // Rejoué plus tard : l'heure réelle ne bouge pas.
    await putPlay(tokens.antennalive, E2, body(rundown.id, 'p', SHOW + 150 * S));
    expect((await actual(admin, rundown.id)).p).toBe(SHOW + 100 * S);
    // Reçu en retard mais antérieur : il devient l'heure réelle.
    await putPlay(tokens.antennalive, E3, body(rundown.id, 'p', SHOW + 90 * S));
    expect((await actual(admin, rundown.id)).p).toBe(SHOW + 90 * S);
    const n = built.ctx.repos.db.prepare('SELECT COUNT(*) AS n FROM antennalive_plays').get() as {
      n: number;
    };
    expect(n.n).toBe(3);
  });

  it('arrivée tardive : un autre conducteur a été ouvert entre-temps, la ligne existe encore', async () => {
    const { admin, kiosk, tokens, rundown, create } = await start();
    at(SHOW + 1 * S);
    await show(kiosk, rundown.id, 'j');
    const other = await create('Autre émission', [item('o')]);
    at(SHOW + 2 * MIN);
    await show(kiosk, other.id, 'o');
    expect(air().run?.rundownId).toBe(other.id);
    at(SHOW + 3 * MIN);
    const res = await putPlay(tokens.antennalive, E1, body(rundown.id, 'c', SHOW + 90 * S));
    expect(res.statusCode).toBe(204);
    expect((await actual(admin, rundown.id)).c).toBe(SHOW + 90 * S);
    // Le conducteur ouvert n'est pas touché.
    expect(air().run?.rundownId).toBe(other.id);
    expect(air().run?.passages.map((p) => p.uid)).toEqual(['o']);
  });

  it('ligne supprimée depuis : 404 ; l’événement déjà reçu reste un renvoi valide', async () => {
    const { admin, kiosk, tokens, rundown } = await start();
    await show(kiosk, rundown.id, 'j');
    const b = body(rundown.id, 'm', SHOW + 5 * S);
    expect((await putPlay(tokens.antennalive, E1, b)).statusCode).toBe(204);
    await admin('PATCH', `/api/rundowns/${rundown.id}`, {
      version: rundown.version,
      items: ITEMS.filter((i) => i.uid !== 'm'),
    });
    expect((await putPlay(tokens.antennalive, E1, b)).statusCode).toBe(204);
    const late = await putPlay(tokens.antennalive, E2, b);
    expect(late.statusCode).toBe(404);
    expect(late.json()).toMatchObject({ error: 'rundown_item_not_found' });
  });

  it('état antenne mis à jour (avance / retard) et enregistrement durable après « redémarrage »', async () => {
    const { kiosk, tokens, rundown } = await start();
    at(SHOW + 1 * S);
    await show(kiosk, rundown.id, 'j');
    const b = body(rundown.id, 's1', SHOW + 12 * S);
    await putPlay(tokens.antennalive, E1, b);
    expect(air().run?.passages).toContainEqual({
      uid: 's1',
      at: SHOW + 12 * S,
      source: 'automation',
    });
    // Nouvelle instance du service sur la même base : l'UUID est retrouvé dans la base.
    const fresh = new AntennaliveService(built.ctx.repos, built.ctx.runs);
    expect(() => fresh.recordPlay(E1, b)).not.toThrow();
    expect(() => fresh.recordPlay(E1, { ...b, startedAt: iso(SHOW + 13 * S) })).toThrow(
      expect.objectContaining({ statusCode: 409, code: 'event_conflict' }),
    );
  });

  it('un événement sans déroulé d’antenne est enregistré, sans bilan', async () => {
    const { admin, tokens, rundown } = await start();
    expect(
      (await putPlay(tokens.antennalive, E1, body(rundown.id, 'j', SHOW + 5 * S))).statusCode,
    ).toBe(204);
    expect(built.ctx.repos.plays.find(E1)).toMatchObject({ itemUid: 'j' });
    expect(await actual(admin, rundown.id)).toEqual({});
  });
});

describe('état version 3', () => {
  const v3 = (over: Record<string, unknown> = {}, ref?: { rundownId: string; itemId: string }) => ({
    version: 3,
    live: true,
    nowPlaying: {
      title: 'Été Indien',
      artist: 'Joe Dassin',
      durationMs: 180_000,
      elapsedMs: 5_000,
      introMs: null,
      outroMs: null,
      paused: false,
      ...(ref ? { rundownItem: ref } : {}),
      ...over,
    },
    next: { title: 'Suivant', artist: '', durationMs: 60_000 },
  });

  it('GET annonce la version 3 ; v1 et v2 restent acceptées', async () => {
    const { tokens } = await start();
    expect((await call('GET', '/api/connectors/antennalive', tokens.antennalive)).json()).toEqual({
      ok: true,
      version: 3,
      catalogVersion: 2,
    });
    const track = { title: 'T', artist: 'A', durationMs: 1000, elapsedMs: 0 };
    expect(
      (await putState(tokens.antennalive, { version: 1, nowPlaying: track, next: null }))
        .statusCode,
    ).toBe(204);
    expect(
      (
        await putState(tokens.antennalive, {
          version: 2,
          live: false,
          nowPlaying: { ...track, paused: false },
          next: null,
        })
      ).statusCode,
    ).toBe(204);
  });

  it('accepté avec ou sans rundownItem ; schémas stricts', async () => {
    const { tokens, rundown } = await start();
    const ref = { rundownId: String(rundown.id), itemId: 's2' };
    expect((await putState(tokens.antennalive, v3({}, ref))).statusCode).toBe(204);
    expect(air().nowPlaying?.rundownItem).toEqual(ref);
    expect((await putState(tokens.antennalive, v3())).statusCode).toBe(204);
    expect(air().nowPlaying?.rundownItem).toBeNull();
    expect(air().next?.title).toBe('Suivant');
    expect(air().next).not.toHaveProperty('rundownItem');
    const bad = [
      v3({ rundownItem: { rundownId: '1' } }),
      v3({ rundownItem: { rundownId: '1', itemId: 'a', extra: 1 } }),
      v3({ rundownItem: null }),
      v3({ paused: undefined }),
      { ...v3(), live: undefined },
      {
        ...v3(),
        next: {
          title: 'S',
          artist: '',
          durationMs: 1,
          rundownItem: { rundownId: '1', itemId: 'a' },
        },
      },
      { ...v3(), extra: 1 },
      { ...v3(), version: 4 },
    ];
    for (const b of bad) {
      const res = await putState(tokens.antennalive, b);
      expect(res.statusCode, JSON.stringify(b)).toBe(400);
      expect(res.json()).toMatchObject({ error: 'invalid_input' });
    }
  });

  it('pause et recalage comme en v2 ; l’écriture des heures réelles passe par les passages', async () => {
    const { kiosk, admin, tokens, rundown } = await start();
    at(SHOW + 1 * S);
    await show(kiosk, rundown.id, 'j');
    await putState(tokens.antennalive, v3({ paused: true, elapsedMs: 40_000 }));
    expect(air().nowPlaying?.pausedElapsedMs).toBe(40_000);
    at(SHOW + 31 * S);
    await putState(tokens.antennalive, v3({ paused: false, elapsedMs: 40_000 }));
    expect(air().nowPlaying?.startedAt).toBe(SHOW + 31 * S - 40_000);
    expect(air().nowPlaying).not.toHaveProperty('pausedElapsedMs');
    // La référence de ligne n'écrit aucune heure : seuls les passages le font.
    await putState(tokens.antennalive, v3({}, { rundownId: String(rundown.id), itemId: 's1' }));
    expect((await actual(admin, rundown.id)).s1).toBeNull();
  });

  it('pointage par artiste / titre préservé en v2, désactivé en v3 (ID obligatoires)', async () => {
    const { admin, kiosk, tokens, rundown } = await start();
    at(SHOW + 1 * S);
    await show(kiosk, rundown.id, 'j');
    // v3 : le titre en cours ne pointe rien par artiste / titre.
    at(SHOW + 60 * S);
    await putState(tokens.antennalive, v3({ elapsedMs: 0 }));
    expect((await actual(admin, rundown.id)).s1).toBeNull();
    // Passage par ID : la seconde occurrence, pas la première.
    await putPlay(tokens.antennalive, E1, {
      rundownId: String(rundown.id),
      itemId: 's2',
      startedAt: iso(SHOW + 60 * S),
    });
    expect(await actual(admin, rundown.id)).toMatchObject({ s1: null, s2: SHOW + 60 * S });
    // Ancien client v2 : pointage par artiste / titre inchangé (première occurrence libre).
    at(SHOW + 70 * S);
    await putState(tokens.antennalive, {
      version: 2,
      live: true,
      nowPlaying: {
        title: 'Été Indien',
        artist: 'Joe Dassin',
        durationMs: 180_000,
        elapsedMs: 0,
        paused: false,
      },
      next: null,
    });
    expect((await actual(admin, rundown.id)).s1).toBe(SHOW + 70 * S);
  });

  it('voyant micro : POST /api/onair inchangé, indépendant de l’état v3', async () => {
    const { tokens } = await start();
    await putState(tokens.antennalive, v3());
    expect(air().onAir.on).toBe(false);
    const res = await built.app.inject({
      method: 'POST',
      url: '/api/onair',
      headers: { authorization: `Bearer ${tokens.antennalive}` },
      payload: { state: 'on' },
    });
    expect(res.statusCode).toBe(200);
    expect(air().onAir.on).toBe(true);
    const refused = await built.app.inject({
      method: 'POST',
      url: '/api/onair',
      headers: { authorization: `Bearer ${tokens.onair}` },
      payload: { state: 'on' },
    });
    expect(refused.statusCode).toBe(401);
  });
});

describe('migration 14', () => {
  it('journal des IDs repris des conducteurs existants', async () => {
    const { rundown } = await start();
    const rows = built.ctx.repos.db
      .prepare(
        'SELECT uid, generation, active FROM rundown_item_ids WHERE rundown_id = ? ORDER BY uid',
      )
      .all(rundown.id) as { uid: string; generation: number; active: number }[];
    expect(rows.map((r) => r.uid)).toEqual(ITEMS.map((i) => i.uid).sort());
    expect(rows.every((r) => r.generation === 0 && r.active === 1)).toBe(true);
  });
});
