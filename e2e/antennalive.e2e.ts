import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import type { AntennaliveRundown, OnAirResponse } from '@onair-desk/shared';
import { ADMIN, TestServer, createShowNow } from './server.js';

/**
 * Connecteur AntennaLive : source choisie et jeton généré dans les paramètres, état poussé au
 * serveur principal (PUT /api/connectors/antennalive/state) et affiché sur l'écran studio,
 * voyant On Air piloté avec le même jeton, sur la même adresse HTTPS (POST /api/onair) ou sur
 * l'écoute dédiée aux connecteurs.
 */
const CONNECTOR_PORT = 3198;
const server = new TestServer(3199, { CONNECTOR_HTTP_PORT: String(CONNECTOR_PORT) });
let api: APIRequestContext;
let deviceToken: string;
let alToken: string;
let rundownId: number;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  await server.start();
  api = await server.setupAdmin();
  rundownId = await createShowNow(api);
  deviceToken = (await (await api.post('/api/devices', { data: { name: 'Afficheur' } })).json())
    .token;
});

test.afterAll(async () => {
  await api?.dispose();
  await server.dispose();
});

/** Requête d'AntennaLive : ni cookie ni Origin, jeton dans l'en-tête. */
const pushState = (token: string, body: unknown) =>
  fetch(`${server.url}/api/connectors/antennalive/state`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

/** Version 2 : `live` et `paused` obligatoires ; même titre que la version 1. */
const stateV2 = (elapsedMs: number, paused: boolean) => ({
  version: 2,
  live: true,
  nowPlaying: { ...state(0).nowPlaying, elapsedMs, paused },
  next: state(0).next,
});

const state = (elapsedMs: number) => ({
  version: 1,
  nowPlaying: {
    title: 'Matin clair',
    artist: 'Les Ondes Courtes',
    durationMs: 214_000,
    elapsedMs,
    introMs: null,
    outroMs: null,
  },
  next: { title: 'Route nationale', artist: 'Camille Ferrand', durationMs: 187_000 },
});

test('paramètres : source AntennaLive, jeton montré une fois, adresses à recopier', async ({
  browser,
}) => {
  const page = await browser.newPage({ baseURL: server.url });
  const login = await page.request.post('/api/auth/login', {
    data: ADMIN,
    headers: { origin: server.url },
  });
  expect(login.ok()).toBe(true);
  await page.goto('/admin/settings');
  await page.getByRole('combobox', { name: 'Source', exact: true }).selectOption('antennalive');
  await expect(page.getByRole('heading', { name: 'AntennaLive' })).toBeVisible();
  await expect(
    page.getByText(`Adresse HTTPS à renseigner dans AntennaLive : ${server.url}`),
  ).toBeVisible();
  await expect(
    page.getByText(
      `État : ${server.url}/api/connectors/antennalive/state · Voyant On Air (même jeton) : ${server.url}/api/onair`,
    ),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect
    .poll(async () => (await (await api.get('/api/settings')).json()).automationSource)
    .toBe('antennalive');

  await page.getByTestId('antennalive-token-generate').click();
  const shown = page.getByTestId('antennalive-token');
  await expect(shown).toHaveText(/^[A-Za-z0-9_-]{32}$/);
  alToken = (await shown.textContent())!;
  await page.close();
});

test('état poussé : titre en cours, temps restant et titre à venir sur l’écran studio', async ({
  browser,
}) => {
  const hello = await fetch(`${server.url}/api/connectors/antennalive`, {
    headers: { authorization: `Bearer ${alToken}` },
  });
  expect(await hello.json()).toEqual({ ok: true, version: 3, catalogVersion: 2 });
  expect((await pushState('faux', state(0))).status).toBe(401);
  expect((await pushState(alToken, { ...state(0), version: 4 })).status).toBe(400);
  const withoutPaused = stateV2(0, false);
  expect(
    (
      await pushState(alToken, {
        ...withoutPaused,
        nowPlaying: { ...withoutPaused.nowPlaying, paused: undefined },
      })
    ).status,
  ).toBe(400);
  expect((await pushState(alToken, state(60_000))).status).toBe(204);

  const page: Page = await browser.newPage({ baseURL: server.url });
  await page.goto(`/studio#token=${deviceToken}`);
  await expect(page.getByTestId('now-title')).toHaveText('Matin clair');
  await expect(page.getByTestId('next-title')).toHaveText('Route nationale');
  // 214 s - 60 s écoulées : 2:34 restantes (à une ou deux secondes près).
  await expect(page.locator('section.now .remaining')).toHaveText(/^2:3[0-4]$/);

  // Renvoi du même titre plus avancé : le temps restant suit.
  expect((await pushState(alToken, state(200_000))).status).toBe(204);
  await expect(page.locator('section.now .remaining')).toHaveText(/^0:1[0-4]$/);

  // Version 2 en pause à 100 s : la position est figée à l'écran, même quelques secondes après.
  expect((await pushState(alToken, stateV2(100_000, true))).status).toBe(204);
  await expect(page.locator('section.now .remaining')).toHaveText(/^1:5[34]$/);
  await page.waitForTimeout(3_000);
  await expect(page.locator('section.now .remaining')).toHaveText(/^1:5[34]$/);

  // Reprise à 100 s : le temps restant repart et recule à l'écran.
  expect((await pushState(alToken, stateV2(100_000, false))).status).toBe(204);
  await expect(page.locator('section.now .remaining')).toHaveText(/^1:5[0-4]$/);
  await page.close();
});

test('voyant On Air : même jeton sur l’écoute des connecteurs, on répété sans effet', async () => {
  const onair = (s: string) =>
    fetch(`http://127.0.0.1:${CONNECTOR_PORT}/api/onair`, {
      method: 'POST',
      headers: { authorization: `Bearer ${alToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ state: s }),
    });
  const on = (await (await onair('on')).json()) as OnAirResponse;
  expect(on.on).toBe(true);
  const again = (await (await onair('on')).json()) as OnAirResponse;
  expect(again.since).toBe(on.since);
  expect((await onair('toggle')).status).toBe(400);
  expect(((await (await onair('off')).json()) as OnAirResponse).on).toBe(false);
});

test('voyant On Air : même adresse HTTPS que l’état, comme AntennaLive l’envoie', async ({
  browser,
}) => {
  const onair = (s: string) =>
    fetch(`${server.url}/api/onair`, {
      method: 'POST',
      headers: { authorization: `Bearer ${alToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ state: s }),
    });
  const page: Page = await browser.newPage({ baseURL: server.url });
  await page.goto(`/studio#token=${deviceToken}`);
  const on = await onair('on');
  expect(on.status).toBe(200);
  expect(((await on.json()) as OnAirResponse).on).toBe(true);
  const lamp = page.locator('.clock-card').getByTestId('onair-lamp');
  await expect(lamp).toHaveClass(/\bon\b/);
  expect((await onair('toggle')).status).toBe(400);
  expect(((await (await onair('off')).json()) as OnAirResponse).on).toBe(false);
  await expect(lamp).not.toHaveClass(/\bon\b/);
  await page.close();
});

test('conducteur de l’écran studio et passage réel par identifiant de ligne (version 3)', async () => {
  const call = (method: string, path: string, token: string, body?: unknown) =>
    fetch(`${server.url}/api/connectors/antennalive${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  expect((await call('GET', '/rundown', 'faux')).status).toBe(401);
  // Aucun conducteur sur l'écran studio.
  const none = await call('GET', '/rundown', alToken);
  expect(none.status).toBe(404);
  expect(await none.json()).toMatchObject({ error: 'rundown_not_found' });

  expect((await api.post('/api/prompter', { data: { rundownId, itemUid: 'emission' } })).ok()).toBe(
    true,
  );
  const res = await call('GET', '/rundown', alToken);
  expect(res.status).toBe(200);
  const rundown = (await res.json()) as AntennaliveRundown;
  expect(rundown).toMatchObject({ id: String(rundownId), name: 'Émission en cours' });
  expect(rundown.items).toEqual([
    {
      id: 'emission',
      kind: 'audio',
      title: 'Émission',
      artist: null,
      durationMs: 7_200_000,
      cut: false,
    },
  ]);

  // État version 3 avec la référence de la ligne en cours.
  const v3 = {
    version: 3,
    live: true,
    nowPlaying: {
      ...state(0).nowPlaying,
      elapsedMs: 1_000,
      paused: false,
      rundownItem: { rundownId: rundown.id, itemId: 'emission' },
    },
    next: null,
  };
  expect((await call('PUT', '/state', alToken, v3)).status).toBe(204);

  const event = '3f1c2b4e-8a6d-4f0e-9b1a-2d7c5e9a1b01';
  const play = { rundownId: rundown.id, itemId: 'emission', startedAt: '2026-12-19T10:15:12.345Z' };
  expect((await call('PUT', `/plays/${event}`, alToken, play)).status).toBe(204);
  expect((await call('PUT', `/plays/${event}`, alToken, play)).status).toBe(204);
  const conflict = await call('PUT', `/plays/${event}`, alToken, {
    ...play,
    startedAt: '2026-12-19T10:15:13.345Z',
  });
  expect(conflict.status).toBe(409);
  expect(await conflict.json()).toMatchObject({ error: 'event_conflict' });
  const unknown = await call('PUT', `/plays/${event.replace(/1$/, '2')}`, alToken, {
    ...play,
    itemId: 'inconnue',
  });
  expect(unknown.status).toBe(404);
  expect(await unknown.json()).toMatchObject({ error: 'rundown_item_not_found' });
  expect((await call('PUT', '/plays/pas-un-uuid', alToken, play)).status).toBe(400);
});
