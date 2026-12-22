import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ANTENNALIVE_CATALOG_BODY_LIMIT,
  ANTENNALIVE_CATALOG_MAX_TRACKS,
  ANTENNALIVE_CATALOG_SEARCH_LIMIT,
  type AntennaliveCatalogSearch,
  type AntennaliveCatalogTrack,
  type ConnectorTokenCreated,
} from '@onair-desk/shared';
import { buildApp, type App } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/database.js';
import { createRepos } from '../src/db/index.js';
import { migrations } from '../src/db/migrations.js';
import {
  ANTENNALIVE_CATALOG_RATE_PER_MINUTE,
  ANTENNALIVE_RATE_PER_MINUTE,
} from '../src/routes/antennalive.js';
import { ORIGIN, client, createTestApp, setupAdmin } from './helpers.js';

let built: App | undefined;
const logs: string[] = [];
afterEach(async () => {
  vi.useRealTimers();
  await built?.app.close();
  built = undefined;
  logs.length = 0;
});

const capture = { write: (line: string) => void logs.push(line) };

const track = (over: Partial<AntennaliveCatalogTrack> = {}): AntennaliveCatalogTrack => ({
  mediaId: '42',
  title: 'Été indien',
  artist: 'Joe Dassin',
  year: 1975,
  durationMs: 180_000,
  introMs: 12_000,
  tags: ['FR'],
  note: null,
  ...over,
});

const LOT: AntennaliveCatalogTrack[] = [
  track(),
  track({ mediaId: '7', title: 'Été 42', artist: 'Zoé', year: null, introMs: null, tags: [] }),
  track({ mediaId: '9', title: 'Eté', artist: 'Alpha', year: 1999, tags: ['FR', 'Jazz'] }),
  track({ mediaId: '10', title: '100% pur_jus', artist: 'A.C.D.C', year: 2001, tags: ['rock'] }),
  track({ mediaId: '11', title: 'Moonlight', artist: 'The Band', year: 1975, tags: ['EN'] }),
];

/** Application, admin, jetons, source AntennaLive (sauf indication contraire). */
async function start(source: 'antennalive' | 'radiodj' | 'none' = 'antennalive') {
  built = await createTestApp({
    env: { CONNECTOR_HTTP_PORT: '8081', RADIODJ_DB_PASSWORD: 'mot-de-passe-base' },
    logger: { level: 'trace', stream: capture },
  });
  const admin = await setupAdmin(built);
  const api = client(built.app, admin);
  const gen = async (c: string) =>
    ((await api('POST', `/api/settings/${c}/token`)).json() as ConnectorTokenCreated).token;
  const tokens = {
    antennalive: await gen('antennalive'),
    radiodj: await gen('radiodj'),
    onair: await gen('onair'),
  };
  const settings: Record<string, unknown> = { automationSource: source };
  if (source === 'radiodj') {
    settings.radiodj = { host: 'studio-pc.lan', port: 3306, database: 'radiodj', user: 'u' };
  }
  expect((await api('PUT', '/api/settings', settings)).statusCode).toBe(200);
  return { api, admin, tokens };
}

/** Requête d'AntennaLive : sans Origin ni cookie, jeton dans l'en-tête. */
const publish = (token: string | null, payload: unknown, extra: Record<string, string> = {}) =>
  built!.app.inject({
    method: 'PUT',
    url: '/api/connectors/antennalive/catalog',
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra },
    payload: payload as object,
  });
const lot = (tracks: unknown[]) => ({ version: 2, tracks });
/** Lot version 1 : les mêmes titres sans le champ `note`. */
const lotV1 = (tracks: AntennaliveCatalogTrack[]) => ({
  version: 1,
  tracks: tracks.map(({ note: _note, ...t }) => t),
});

const search = async (api: ReturnType<typeof client>, q: string) => {
  const res = await api('GET', `/api/antennalive/songs?q=${encodeURIComponent(q)}`);
  expect(res.statusCode).toBe(200);
  return res.json() as AntennaliveCatalogSearch;
};
const ids = (r: AntennaliveCatalogSearch) => r.tracks.map((t) => t.mediaId);

describe('PUT /api/connectors/antennalive/catalog : authentification', () => {
  it('refuse l’absence de jeton, un faux jeton, les jetons RadioDJ et On Air, un cookie seul', async () => {
    const { admin, tokens } = await start();
    expect((await publish(null, lot(LOT))).statusCode).toBe(401);
    expect((await publish('faux', lot(LOT))).statusCode).toBe(401);
    expect((await publish(tokens.radiodj, lot(LOT))).statusCode).toBe(401);
    expect((await publish(tokens.onair, lot(LOT))).statusCode).toBe(401);
    // Cookie d'admin avec l'Origin : la route ignore l'identité de navigateur.
    expect((await publish(null, lot(LOT), { cookie: admin, origin: ORIGIN })).statusCode).toBe(401);
    expect(built!.ctx.repos.catalog.publishedAt()).toBeNull();
    expect(built!.ctx.repos.catalog.count()).toBe(0);
  });

  it('contrôle le jeton avant de lire le corps (même un corps trop gros ou illisible)', async () => {
    await start();
    const huge = JSON.stringify(
      lot([track({ title: 'x'.repeat(ANTENNALIVE_CATALOG_BODY_LIMIT) })]),
    );
    const res = await built!.app.inject({
      method: 'PUT',
      url: '/api/connectors/antennalive/catalog',
      headers: { 'content-type': 'application/json' },
      payload: huge,
    });
    expect(res.statusCode).toBe(401);
    const broken = await built!.app.inject({
      method: 'PUT',
      url: '/api/connectors/antennalive/catalog',
      headers: { 'content-type': 'application/json' },
      payload: '{',
    });
    expect(broken.statusCode).toBe(401);
  });

  it('est indépendant de la source d’automation (aucune, RadioDJ)', async () => {
    for (const source of ['none', 'radiodj'] as const) {
      const { tokens } = await start(source);
      expect((await publish(tokens.antennalive, lot(LOT))).statusCode).toBe(204);
      expect(built!.ctx.repos.catalog.count()).toBe(LOT.length);
      await built!.app.close();
      built = undefined;
    }
  });
});

describe('PUT /api/connectors/antennalive/catalog : publication', () => {
  it('répond 204, date la réception avec l’horloge du serveur (UTC) et remplace le catalogue', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse('2026-12-19T10:00:00.250Z'));
    const { api, tokens } = await start();
    const res = await publish(tokens.antennalive, lot(LOT));
    expect(res.statusCode).toBe(204);
    expect(res.body).toBe('');
    const first = await search(api, 'indien');
    expect(first.publishedAt).toBe('2026-12-19T10:00:00.250Z');
    expect(first.tracks).toEqual([track()]);

    vi.setSystemTime(Date.parse('2026-12-19T10:05:00.000Z'));
    await publish(tokens.antennalive, lot([track({ mediaId: '1', title: 'Autre', tags: [] })]));
    const second = await search(api, 'indien');
    expect(second).toEqual({ publishedAt: '2026-12-19T10:05:00.000Z', tracks: [] });
    expect(ids(await search(api, 'autre'))).toEqual(['1']);
  });

  it('le même lot répété ne crée aucun doublon', async () => {
    const { api, tokens } = await start();
    for (let i = 0; i < 3; i++) {
      expect((await publish(tokens.antennalive, lot(LOT))).statusCode).toBe(204);
    }
    expect(built!.ctx.repos.catalog.count()).toBe(LOT.length);
    expect(ids(await search(api, 'fr'))).toEqual(['9', '42']);
  });

  it('un lot vide valide vide le catalogue et vaut publication', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse('2026-12-19T10:00:00.000Z'));
    const { api, tokens } = await start();
    await publish(tokens.antennalive, lot(LOT));
    vi.setSystemTime(Date.parse('2026-12-19T10:10:00.000Z'));
    expect((await publish(tokens.antennalive, lot([]))).statusCode).toBe(204);
    expect(await search(api, 'ete')).toEqual({
      publishedAt: '2026-12-19T10:10:00.000Z',
      tracks: [],
    });
  });

  it('retire une ligne absente du lot suivant', async () => {
    const { api, tokens } = await start();
    await publish(tokens.antennalive, lot(LOT));
    expect(ids(await search(api, 'zoe'))).toEqual(['7']);
    await publish(tokens.antennalive, lot(LOT.filter((t) => t.mediaId !== '7')));
    expect(await search(api, 'zoe')).toMatchObject({ tracks: [] });
    expect(built!.ctx.repos.catalog.count()).toBe(LOT.length - 1);
  });

  it('accepte 50 000 titres', async () => {
    const { tokens } = await start();
    const many = Array.from({ length: ANTENNALIVE_CATALOG_MAX_TRACKS }, (_, i) =>
      track({ mediaId: `m${i}`, title: `Titre ${i}`, tags: ['t'] }),
    );
    expect((await publish(tokens.antennalive, lot(many))).statusCode).toBe(204);
    expect(built!.ctx.repos.catalog.count()).toBe(ANTENNALIVE_CATALOG_MAX_TRACKS);
  });
});

describe('PUT /api/connectors/antennalive/catalog : notes (version 2)', () => {
  const noteOf = async (api: ReturnType<typeof client>) =>
    (await search(api, 'indien')).tracks[0]!.note;

  it('Hello annonce catalogVersion 2 sans changer version', async () => {
    const { tokens } = await start();
    const res = await built!.app.inject({
      method: 'GET',
      url: '/api/connectors/antennalive',
      headers: { authorization: `Bearer ${tokens.antennalive}` },
    });
    expect(res.json()).toEqual({ ok: true, version: 3, catalogVersion: 2 });
  });

  it('garde le texte tel quel ; modification et retrait visibles au PUT suivant', async () => {
    const { api, tokens } = await start();
    for (const note of ['Ligne 1\nLigne 2\r\n<b>brut</b>', 'n'.repeat(4000), 'x', null]) {
      expect((await publish(tokens.antennalive, lot([track({ note })]))).statusCode).toBe(204);
      expect(await noteOf(api)).toBe(note);
    }
  });

  it('un lot version 1 reste accepté et efface les notes', async () => {
    const { api, tokens } = await start();
    await publish(tokens.antennalive, lot([track({ note: 'À effacer' })]));
    expect((await publish(tokens.antennalive, lotV1(LOT))).statusCode).toBe(204);
    expect(await noteOf(api)).toBeNull();
    expect(built!.ctx.repos.catalog.count()).toBe(LOT.length);
  });

  it('la note n’est pas un critère de recherche', async () => {
    const { api, tokens } = await start();
    await publish(tokens.antennalive, lot([track({ note: 'zanzibar' })]));
    expect((await search(api, 'zanzibar')).tracks).toEqual([]);
  });

  it('un refus laisse les notes précédentes intactes', async () => {
    const { api, tokens } = await start();
    await publish(tokens.antennalive, lot([track({ note: 'Conservée' })]));
    expect((await publish(tokens.antennalive, lot([track({ note: '' })]))).statusCode).toBe(400);
    expect(await noteOf(api)).toBe('Conservée');
  });
});

describe('PUT /api/connectors/antennalive/catalog : refus', () => {
  const bad: [string, unknown][] = [
    ['version 3', { version: 3, tracks: [] }],
    ['version en texte', { version: '2', tracks: [] }],
    ['v2 sans note', lot([{ ...track(), note: undefined }])],
    ['v2 note vide', lot([track({ note: '' })])],
    ['v2 note de 4001 caractères', lot([track({ note: 'n'.repeat(4001) })])],
    ['v2 note numérique', lot([{ ...track(), note: 1 }])],
    ['v1 avec note', { version: 1, tracks: [track()] }],
    ['sans version', { tracks: [] }],
    ['sans tracks', { version: 1 }],
    ['champ inconnu à la racine', { version: 1, tracks: [], extra: 1 }],
    ['champ inconnu dans un titre', lot([{ ...track(), path: '/musique/a.mp3' }])],
    ['champ manquant', lot([{ ...track(), tags: undefined }])],
    ['mediaId vide', lot([track({ mediaId: '' })])],
    ['mediaId de 101 caractères', lot([track({ mediaId: 'm'.repeat(101) })])],
    ['mediaId numérique', lot([{ ...track(), mediaId: 42 }])],
    ['titre vide', lot([track({ title: '' })])],
    ['titre de 501 caractères', lot([track({ title: 't'.repeat(501) })])],
    ['artiste de 501 caractères', lot([track({ artist: 'a'.repeat(501) })])],
    ['artiste null', lot([{ ...track(), artist: null }])],
    ['année 0', lot([track({ year: 0 })])],
    ['année 10000', lot([track({ year: 10_000 })])],
    ['année décimale', lot([track({ year: 1975.5 })])],
    ['durée négative', lot([track({ durationMs: -1 })])],
    ['durée de plus de 24 h', lot([track({ durationMs: 86_400_001 })])],
    ['durée décimale', lot([track({ durationMs: 1000.5 })])],
    ['intro au-delà de la durée', lot([track({ durationMs: 1000, introMs: 1001 })])],
    ['intro négative', lot([track({ introMs: -1 })])],
    ['101 étiquettes', lot([track({ tags: Array.from({ length: 101 }, (_, i) => `t${i}`) })])],
    ['étiquette vide', lot([track({ tags: [''] })])],
    ['étiquette de 101 caractères', lot([track({ tags: ['e'.repeat(101)] })])],
    ['mediaId dupliqué', lot([track(), track({ title: 'Autre' })])],
    ['tableau à la racine', [track()]],
  ];
  it.each(bad)(
    '400 invalid_input : %s, catalogue et date précédents conservés',
    async (_n, body) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(Date.parse('2026-12-19T10:00:00.000Z'));
      const { api, tokens } = await start();
      await publish(tokens.antennalive, lot(LOT));
      vi.setSystemTime(Date.parse('2026-12-19T10:20:00.000Z'));
      const res = await publish(tokens.antennalive, body);
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ error: 'invalid_input' });
      const after = await search(api, 'fr');
      expect(after.publishedAt).toBe('2026-12-19T10:00:00.000Z');
      expect(built!.ctx.repos.catalog.count()).toBe(LOT.length);
    },
  );

  it('400 pour 50 001 titres ; corps JSON illisible ou vide', async () => {
    const { tokens } = await start();
    const many = Array.from({ length: ANTENNALIVE_CATALOG_MAX_TRACKS + 1 }, (_, i) =>
      track({ mediaId: `m${i}` }),
    );
    const res = await publish(tokens.antennalive, lot(many));
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: 'invalid_input' });
    for (const payload of ['{', '']) {
      const r = await built!.app.inject({
        method: 'PUT',
        url: '/api/connectors/antennalive/catalog',
        headers: {
          authorization: `Bearer ${tokens.antennalive}`,
          'content-type': 'application/json',
        },
        payload,
      });
      expect(r.statusCode).toBe(400);
      expect(r.json()).toMatchObject({ error: 'invalid_input' });
    }
  });

  it('la liste des champs fautifs reste courte, sans valeur', async () => {
    const { tokens } = await start();
    const res = await publish(
      tokens.antennalive,
      lot(Array.from({ length: 5000 }, (_, i) => track({ mediaId: `m${i}`, title: '' }))),
    );
    expect(res.statusCode).toBe(400);
    expect(res.body.length).toBeLessThan(1000);
  });

  it('413 au-delà de 16 Mio, catalogue précédent conservé', async () => {
    const { tokens } = await start();
    await publish(tokens.antennalive, lot(LOT));
    const huge = lot([track({ mediaId: 'g', title: 'x'.repeat(ANTENNALIVE_CATALOG_BODY_LIMIT) })]);
    const res = await publish(tokens.antennalive, huge);
    expect(res.statusCode).toBe(413);
    expect(res.json()).toMatchObject({ error: 'payload_too_large' });
    expect(built!.ctx.repos.catalog.count()).toBe(LOT.length);
  });

  it('un échec en cours de remplacement garde le dernier lot valide et sa date', () => {
    const repos = createRepos(openDatabase(fs.mkdtempSync(path.join(os.tmpdir(), 'onair-db-'))));
    try {
      repos.catalog.replace(LOT, '2026-12-19T10:00:00.000Z');
      const before = repos.catalog.search(['ete']);
      // Doublon de mediaId bypassant le schéma : l'INSERT échoue après la suppression.
      expect(() =>
        repos.catalog.replace(
          [track({ mediaId: 'n1' }), track({ mediaId: 'n1' })],
          '2026-12-19T11:00:00.000Z',
        ),
      ).toThrow();
      expect(repos.catalog.publishedAt()).toBe('2026-12-19T10:00:00.000Z');
      expect(repos.catalog.count()).toBe(LOT.length);
      expect(repos.catalog.search(['ete'])).toEqual(before);
    } finally {
      repos.db.close();
    }
  });
});

describe('limites de débit', () => {
  it('6 publications par minute et par adresse, 429 too_many_requests ; les autres routes gardent leur limite', async () => {
    const { tokens } = await start();
    const codes: number[] = [];
    for (let i = 0; i <= ANTENNALIVE_CATALOG_RATE_PER_MINUTE; i++) {
      codes.push((await publish(tokens.antennalive, lot(LOT))).statusCode);
    }
    expect(codes).toEqual([204, 204, 204, 204, 204, 204, 429]);
    const limited = await publish(tokens.antennalive, lot(LOT));
    expect(limited.json()).toEqual({ error: 'too_many_requests' });
    // La limite du catalogue ne consomme pas celle des routes existantes.
    let last = 0;
    for (let i = 0; i < ANTENNALIVE_RATE_PER_MINUTE; i++) {
      last = (
        await built!.app.inject({
          method: 'GET',
          url: '/api/connectors/antennalive',
          headers: { authorization: `Bearer ${tokens.antennalive}` },
        })
      ).statusCode;
    }
    expect(last).toBe(200);
  });
});

describe('journal', () => {
  it('ni le jeton ni le contenu du catalogue (valide, invalide ou illisible)', async () => {
    const { tokens } = await start();
    const marker = 'MARQUEUR_SECRET_CATALOGUE';
    await publish(
      tokens.antennalive,
      lot([track({ title: marker, artist: marker, note: marker })]),
    );
    await publish(tokens.antennalive, lot([track({ title: marker, year: 0 })]));
    await publish(
      tokens.antennalive,
      lot([track({ mediaId: marker }), track({ mediaId: marker })]),
    );
    await built!.app.inject({
      method: 'PUT',
      url: '/api/connectors/antennalive/catalog',
      headers: {
        authorization: `Bearer ${tokens.antennalive}`,
        'content-type': 'application/json',
      },
      payload: `{"version":2,"tracks":[{"note":"${marker}"`,
    });
    await publish(`${tokens.antennalive}x`, lot([track({ title: marker })]));
    const all = logs.join('\n');
    expect(all).toContain('/api/connectors/antennalive/catalog');
    expect(all).not.toContain(marker);
    expect(all).not.toContain(tokens.antennalive);
  });
});

describe('GET /api/antennalive/songs : droits et source', () => {
  it('réservé aux utilisateurs connectés : ni cookie, ni jeton machine, ni appareil kiosk', async () => {
    const { api, admin, tokens } = await start();
    await publish(tokens.antennalive, lot(LOT));
    const url = '/api/antennalive/songs?q=ete';
    expect((await client(built!.app)('GET', url)).statusCode).toBe(401);
    const machine = await built!.app.inject({
      method: 'GET',
      url,
      headers: { authorization: `Bearer ${tokens.antennalive}` },
    });
    expect(machine.statusCode).toBe(401);
    const device = (await api('POST', '/api/devices', { name: 'Afficheur' })).json() as {
      token: string;
    };
    const kiosk = await built!.app.inject({
      method: 'GET',
      url,
      headers: { cookie: `oad_device=${device.token}` },
    });
    expect(kiosk.statusCode).toBe(401);
    expect(admin).toBeTruthy();
    expect((await api('GET', url)).statusCode).toBe(200);
  });

  it('400 antennalive_not_source si AntennaLive n’est pas en service (aucune source, RadioDJ)', async () => {
    for (const source of ['none', 'radiodj'] as const) {
      const { api, tokens } = await start(source);
      await publish(tokens.antennalive, lot(LOT));
      const res = await api('GET', '/api/antennalive/songs?q=ete');
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ error: 'antennalive_not_source' });
      await built!.app.close();
      built = undefined;
    }
  });

  it('en service via la bascule AntennaLive/RadioDJ (sourcesInUse)', async () => {
    const { api, tokens } = await start('radiodj');
    await publish(tokens.antennalive, lot(LOT));
    const res = await api('PUT', '/api/settings', {
      automationSource: 'radiodj',
      airSwitch: {
        enabled: true,
        liveSource: 'antennalive',
        offAirSource: 'radiodj',
        force: 'auto',
      },
    });
    expect(res.statusCode).toBe(200);
    expect(ids(await search(api, 'indien'))).toEqual(['42']);
    // Et l'inverse : RadioDJ en service avec AntennaLive en rôle de secours.
    await api('PUT', '/api/settings', {
      airSwitch: {
        enabled: true,
        liveSource: 'radiodj',
        offAirSource: 'antennalive',
        force: 'auto',
      },
    });
    expect(ids(await search(api, 'indien'))).toEqual(['42']);
  });

  it('q obligatoire, de 2 à 100 caractères après trim', async () => {
    const { api } = await start();
    for (const q of ['', ' ', 'a', '  a  ', 'x'.repeat(101)]) {
      const res = await api('GET', `/api/antennalive/songs?q=${encodeURIComponent(q)}`);
      expect(res.statusCode, `q=${JSON.stringify(q)}`).toBe(400);
      expect(res.json()).toMatchObject({ error: 'invalid_input' });
    }
    expect((await api('GET', '/api/antennalive/songs')).statusCode).toBe(400);
    expect((await api('GET', `/api/antennalive/songs?q=${'x'.repeat(100)}`)).statusCode).toBe(200);
    expect(
      (await api('GET', `/api/antennalive/songs?q=${encodeURIComponent('  ab  ')}`)).statusCode,
    ).toBe(200);
  });
});

describe('GET /api/antennalive/songs : recherche', () => {
  it('avant la première publication : publishedAt null et aucun titre', async () => {
    const { api } = await start();
    expect(await search(api, 'ete')).toEqual({ publishedAt: null, tracks: [] });
  });

  it('ignore casse et accents, garde les graphies d’origine', async () => {
    const { api, tokens } = await start();
    await publish(tokens.antennalive, lot(LOT));
    for (const q of ['ete', 'ETE', 'été', 'Été', 'ÉTÉ']) {
      expect(ids(await search(api, q)), q).toEqual(['9', '7', '42']);
    }
    const found = (await search(api, 'indien')).tracks[0]!;
    expect(found).toEqual(track());
    expect(found.title).toBe('Été indien');
  });

  it('cherche dans l’artiste, l’année (préfixe) et les étiquettes', async () => {
    const { api, tokens } = await start();
    await publish(tokens.antennalive, lot(LOT));
    expect(ids(await search(api, 'dassin'))).toEqual(['42']);
    expect(ids(await search(api, 'zoé'))).toEqual(['7']);
    expect(ids(await search(api, '1975'))).toEqual(['42', '11']);
    expect(ids(await search(api, '19'))).toEqual(['9', '42', '11']);
    // L'année se compare par préfixe : « 75 » ne la trouve pas.
    expect(ids(await search(api, '75'))).toEqual([]);
  });

  it('cherche une étiquette (FR) sans casse', async () => {
    const { api, tokens } = await start();
    await publish(tokens.antennalive, lot(LOT));
    expect(ids(await search(api, 'FR'))).toEqual(['9', '42']);
    expect(ids(await search(api, 'jazz'))).toEqual(['9']);
  });

  it('combine les mots (tous requis, dans n’importe quel champ)', async () => {
    const { api, tokens } = await start();
    await publish(tokens.antennalive, lot(LOT));
    expect(ids(await search(api, 'ete fr 1975'))).toEqual(['42']);
    expect(ids(await search(api, 'indien   dassin'))).toEqual(['42']);
    expect(ids(await search(api, 'ete rock'))).toEqual([]);
    expect(ids(await search(api, 'jazz 1999'))).toEqual(['9']);
  });

  it('traite les caractères spéciaux comme du texte littéral', async () => {
    const { api, tokens } = await start();
    await publish(tokens.antennalive, lot(LOT));
    expect(ids(await search(api, '100%'))).toEqual(['10']);
    expect(ids(await search(api, 'pur_jus'))).toEqual(['10']);
    expect(ids(await search(api, 'a.c'))).toEqual(['10']);
    for (const q of ['%%', '__', '..', '\\\\', "d'", '""', 'ete%', 'p_r']) {
      expect(ids(await search(api, q)), q).toEqual([]);
    }
    expect(ids(await search(api, "'; DROP TABLE antennalive_catalog; --"))).toEqual([]);
    expect(built!.ctx.repos.catalog.count()).toBe(LOT.length);
  });

  it('trie par titre normalisé, artiste normalisé puis mediaId', async () => {
    const { api, tokens } = await start();
    const same = [
      track({ mediaId: 'b', title: 'Zèbre', artist: 'Anna' }),
      track({ mediaId: 'c', title: 'zebre', artist: 'Émile' }),
      track({ mediaId: 'a', title: 'ZEBRE', artist: 'emile' }),
      track({ mediaId: 'd', title: 'Abeille', artist: 'zzz' }),
      track({ mediaId: '10', title: 'Zebre', artist: 'Émile' }),
      track({ mediaId: '2', title: 'Zebre', artist: 'Émile' }),
    ].map((t) => ({ ...t, tags: ['animal'] }));
    await publish(tokens.antennalive, lot(same));
    // Titres : abeille, puis zebre ×5 (Anna, puis Émile ×4 par mediaId binaire).
    expect(ids(await search(api, 'animal'))).toEqual(['d', 'b', '10', '2', 'a', 'c']);
  });

  it('renvoie au plus 50 titres', async () => {
    const { api, tokens } = await start();
    const many = Array.from({ length: 120 }, (_, i) =>
      track({
        mediaId: `m${String(i).padStart(3, '0')}`,
        title: `Titre ${String(i).padStart(3, '0')}`,
        tags: ['x'],
      }),
    );
    await publish(tokens.antennalive, lot(many));
    const res = await search(api, 'titre');
    expect(res.tracks).toHaveLength(ANTENNALIVE_CATALOG_SEARCH_LIMIT);
    expect(res.tracks[0]!.mediaId).toBe('m000');
    expect(res.tracks[49]!.mediaId).toBe('m049');
  });

  it('un résultat vide après publication reste un résultat normal', async () => {
    const { api, tokens } = await start();
    await publish(tokens.antennalive, lot(LOT));
    const res = await search(api, 'introuvable');
    expect(res.tracks).toEqual([]);
    expect(res.publishedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  it('une copie ancienne reste lisible et sa date inchangée', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse('2026-12-19T08:00:00.000Z'));
    const { api, tokens } = await start();
    await publish(tokens.antennalive, lot(LOT));
    vi.setSystemTime(Date.parse('2026-12-19T08:40:00.000Z'));
    const res = await search(api, 'indien');
    expect(res.publishedAt).toBe('2026-12-19T08:00:00.000Z');
    expect(ids(res)).toEqual(['42']);
  });

  it('ne dépend ni du poste studio ni de RadioDJ : aucune sortie réseau', async () => {
    const { api, tokens } = await start();
    await publish(tokens.antennalive, lot(LOT));
    const spy = vi.spyOn(built!.ctx.automation, 'openRadiodj');
    await search(api, 'ete');
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('persistance et migration 15', () => {
  it('le catalogue et sa date survivent à un redémarrage du serveur', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onair-db-'));
    const config = loadConfig({
      NODE_ENV: 'test',
      PUBLIC_ORIGIN: ORIGIN,
      DATA_DIR: '/nonexistent',
      WEB_DIR: '/nonexistent',
    });
    try {
      let db = openDatabase(dir);
      built = await buildApp({ config, db, logger: false });
      built.ctx.setup.ensure(true);
      const admin = await setupAdmin(built);
      const token = (
        (
          await client(built.app, admin)('POST', '/api/settings/antennalive/token')
        ).json() as ConnectorTokenCreated
      ).token;
      await client(built.app, admin)('PUT', '/api/settings', { automationSource: 'antennalive' });
      expect((await publish(token, lot(LOT))).statusCode).toBe(204);
      const before = await search(client(built.app, admin), 'ete');
      await built.app.close();
      built = undefined;
      db.close();

      db = openDatabase(dir);
      built = await buildApp({ config, db, logger: false });
      const login = await client(built.app)('POST', '/api/auth/login', {
        username: 'admin',
        password: 'mot-de-passe-admin-solide',
      });
      const cookie = login.cookies.find((c) => c.name === 'oad_session')!;
      const after = await search(client(built.app, `oad_session=${cookie.value}`), 'ete');
      expect(after).toEqual(before);
      expect(after.tracks).toHaveLength(3);
    } finally {
      await built?.app.close();
      built = undefined;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('migration depuis la version 15 : les titres existants sont gardés, sans note', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onair-db-'));
    try {
      let db = openDatabase(dir, () => {}, migrations.slice(0, 15));
      db.prepare(
        `INSERT INTO antennalive_catalog
           (media_id, title, artist, year, duration_ms, intro_ms, tags,
            title_norm, artist_norm, tags_norm, year_text)
         VALUES ('1', 'Ancien', 'A', NULL, 1000, NULL, '[]', 'ancien', 'a', '', NULL)`,
      ).run();
      db.close();
      db = openDatabase(dir);
      expect(createRepos(db).catalog.search(['ancien'])).toMatchObject([
        { mediaId: '1', note: null },
      ]);
      db.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('migration depuis la version 14 : tables créées, vides, sans date', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onair-db-'));
    try {
      let db = openDatabase(dir, () => {}, migrations.slice(0, 14));
      expect(() => db.prepare('SELECT 1 FROM antennalive_catalog').get()).toThrow();
      db.close();
      db = openDatabase(dir);
      const repos = createRepos(db);
      expect(repos.catalog.count()).toBe(0);
      expect(repos.catalog.publishedAt()).toBeNull();
      repos.catalog.replace(LOT, '2026-12-19T10:00:00.000Z');
      expect(repos.catalog.count()).toBe(LOT.length);
      // La ligne de date est unique.
      expect(() =>
        db.prepare("INSERT INTO antennalive_catalog_meta (id, published_at) VALUES (2, 'x')").run(),
      ).toThrow();
      db.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
