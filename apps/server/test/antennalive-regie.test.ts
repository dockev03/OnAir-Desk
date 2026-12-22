import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AntennaliveRegie,
  ConnectorTokenCreated,
  RegieMessage,
  RegieSettings,
} from '@onair-desk/shared';
import type { App } from '../src/app.js';
import { client, cookieFrom, createTestApp, setupAdmin } from './helpers.js';

/** Régie vue par AntennaLive (étape 25d, OAD-12 et OAD-13) : lecture et accusé « Vu ». */

const URL = '/api/connectors/antennalive/regie';
const NOW = Date.UTC(2026, 11, 22, 8, 0, 0);
const MIN = 60_000;

let built: App;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(async () => {
  await built?.app.close();
  vi.useRealTimers();
});

const regieSettings = (kioskSeen: boolean): RegieSettings => ({
  messageTtlMinutes: 5,
  kioskSeen,
  orders: [{ id: 'conclus', label: 'Conclus', urgent: true, active: true }],
});

async function start() {
  built = await createTestApp();
  const cookie = await setupAdmin(built);
  const admin = client(built.app, cookie);
  const gen = async (c: string) =>
    ((await admin('POST', `/api/settings/${c}/token`)).json() as ConnectorTokenCreated).token;
  const tokens = {
    antennalive: await gen('antennalive'),
    radiodj: await gen('radiodj'),
    onair: await gen('onair'),
  };
  const { token } = (await admin('POST', '/api/devices', { name: 'Afficheur' })).json();
  const kiosk = client(
    built.app,
    cookieFrom(await client(built.app)('POST', '/api/kiosk/pair', { token }), 'oad_device'),
  );
  /** AntennaLive : ni cookie ni Origin, jeton dans l'en-tête. */
  const al = (
    method: 'GET' | 'POST',
    url: string,
    payload?: unknown,
    bearer = tokens.antennalive,
  ) =>
    built.app.inject({
      method,
      url,
      headers: bearer ? { authorization: `Bearer ${bearer}` } : {},
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const read = async () => {
    const res = await al('GET', URL);
    expect(res.statusCode, res.body).toBe(200);
    return res.json() as AntennaliveRegie;
  };
  const send = async (text: string) => {
    const res = await admin('POST', '/api/regie/message', { text, urgent: false });
    expect(res.statusCode, res.body).toBe(200);
    return res.json() as RegieMessage;
  };
  const seen = (id: unknown) => al('POST', `${URL}/seen`, { id });
  const journal = () =>
    built.ctx.repos.db
      .prepare(
        "SELECT actor_type, actor_id, actor_name FROM audit_log WHERE action = 'regie.message_seen'",
      )
      .all();
  return { admin, kiosk, tokens, al, read, send, seen, journal };
}

describe('authentification', () => {
  it('401 sans jeton, avec un autre jeton ou avec un cookie seul', async () => {
    const { admin, kiosk, tokens, al, send, journal } = await start();
    const m = await send('Conclus');
    for (const bearer of ['', 'faux', tokens.radiodj, tokens.onair]) {
      expect((await al('GET', URL, undefined, bearer)).statusCode).toBe(401);
      expect((await al('POST', `${URL}/seen`, { id: m.id }, bearer)).statusCode).toBe(401);
    }
    for (const api of [admin, kiosk]) {
      expect((await api('GET', URL)).statusCode).toBe(401);
      expect((await api('POST', `${URL}/seen`, { id: m.id })).statusCode).toBe(401);
    }
    expect(journal()).toEqual([]);
  });
});

describe('GET regie', () => {
  it('sans message ; AntennaLive n’a pas besoin d’être la source d’automation', async () => {
    const { read } = await start();
    expect(built.ctx.repos.settings.get().automationSource).toBe('none');
    expect(await read()).toEqual({ version: 1, message: null, seenAllowed: true, liners: [] });
  });

  it('message affiché, temps restant calculé par le serveur, puis expiré', async () => {
    const { read, send } = await start();
    const m = await send('Pub dans 1 min');
    vi.setSystemTime(NOW + MIN);
    expect((await read()).message).toEqual({
      id: m.id,
      kind: 'message',
      text: 'Pub dans 1 min',
      urgent: false,
      byName: 'Admin',
      sentAt: new Date(NOW).toISOString(),
      remainingMs: 4 * MIN,
      seen: false,
    });
    vi.setSystemTime(NOW + 5 * MIN - 1);
    expect((await read()).message?.remainingMs).toBe(1);
    vi.setSystemTime(NOW + 5 * MIN);
    expect((await read()).message).toBeNull();
  });

  it('message effacé : null', async () => {
    const { admin, read, send } = await start();
    await send('x');
    expect((await admin('DELETE', '/api/regie/message')).statusCode).toBe(204);
    expect((await read()).message).toBeNull();
  });

  it('liners actifs seulement, dans l’ordre des paramètres ; réglage « Vu »', async () => {
    const { admin, read } = await start();
    const saved = await admin('PUT', '/api/settings', {
      liners: {
        items: [
          { id: 'z', text: 'Premier', active: true },
          { id: 'inactif', text: 'Caché', active: false },
          { id: 'a', text: 'Second', active: true },
        ],
        rotationSeconds: 20,
      },
      regie: regieSettings(false),
    });
    expect(saved.statusCode, saved.body).toBe(200);
    const view = await read();
    expect(view.liners).toEqual([
      { id: 'z', text: 'Premier' },
      { id: 'a', text: 'Second' },
    ]);
    expect(view.seenAllowed).toBe(false);
  });
});

describe('POST regie/seen', () => {
  it('204, idempotent, même effet que l’écran studio, tracé au nom d’AntennaLive', async () => {
    const { read, send, seen, journal } = await start();
    const m = await send('Conclus');
    vi.setSystemTime(NOW + MIN);
    expect((await seen(m.id)).statusCode).toBe(204);
    expect(built.ctx.air.get(1).state.regie?.message?.seenAt).toBe(NOW + MIN);
    expect((await read()).message?.seen).toBe(true);

    vi.setSystemTime(NOW + 2 * MIN);
    expect((await seen(m.id)).statusCode).toBe(204);
    expect(built.ctx.regie.get(1).message?.seenAt).toBe(NOW + MIN);
    expect(journal()).toEqual([
      { actor_type: 'system', actor_id: null, actor_name: 'AntennaLive' },
    ]);
  });

  it('déjà marqué vu par l’écran studio : 204, sans nouvelle trace', async () => {
    const { kiosk, send, seen, journal } = await start();
    const m = await send('x');
    expect((await kiosk('POST', '/api/studio/regie/seen', { id: m.id })).statusCode).toBe(200);
    expect((await seen(m.id)).statusCode).toBe(204);
    expect(journal()).toHaveLength(1);
  });

  it('404 si ce n’est plus le message affiché (aucun, remplacé, expiré)', async () => {
    const { send, seen, journal } = await start();
    const none = await seen('inconnu');
    expect(none.statusCode).toBe(404);
    expect(none.json()).toMatchObject({ error: 'regie_message_not_found' });
    const first = await send('un');
    const second = await send('deux');
    expect((await seen(first.id)).statusCode).toBe(404);
    vi.setSystemTime(NOW + 5 * MIN);
    expect((await seen(second.id)).statusCode).toBe(404);
    expect(journal()).toEqual([]);
  });

  it('403 si « Vu » est désactivé', async () => {
    const { admin, send, seen, journal } = await start();
    expect((await admin('PUT', '/api/settings', { regie: regieSettings(false) })).statusCode).toBe(
      200,
    );
    const m = await send('x');
    const res = await seen(m.id);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ error: 'regie_seen_disabled' });
    expect(built.ctx.regie.get(1).message?.seenAt).toBeNull();
    expect(journal()).toEqual([]);
  });

  it('corps invalide (400) ou trop gros (413)', async () => {
    const { al, seen } = await start();
    for (const body of [{}, { id: 1 }, { id: 'a', autre: true }]) {
      expect((await al('POST', `${URL}/seen`, body)).statusCode).toBe(400);
    }
    expect((await seen('x'.repeat(5000))).statusCode).toBe(413);
  });
});
