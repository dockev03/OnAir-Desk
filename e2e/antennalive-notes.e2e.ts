import { expect, test, type APIRequestContext } from '@playwright/test';
import { ADMIN, TestServer } from './server.js';

/**
 * Notes de titre (OAD-14, catalogue version 2). Fichier à part : la publication est limitée à
 * 6 requêtes par minute, déjà consommées par les scénarios du catalogue.
 */
const server = new TestServer(3196);
let api: APIRequestContext;
let token: string;
let rundownId: number;

const CATALOG = [
  {
    mediaId: '9',
    title: 'Moonlight',
    artist: 'The Band',
    year: 1999,
    durationMs: 180_000,
    introMs: null,
    tags: ['EN'],
  },
];

const publish = (body: unknown) =>
  fetch(`${server.url}/api/connectors/antennalive/catalog`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

test.beforeAll(async () => {
  await server.start();
  api = await server.setupAdmin();
  const res = await api.post('/api/rundowns', {
    data: {
      ownerId: null,
      title: 'Notes',
      airDate: '2026-12-20',
      startTime: '10:00',
      items: [
        {
          uid: 'vide',
          typeId: 'titre',
          title: 'À remplir',
          durationSeconds: 100,
          notes: '',
          scriptId: null,
        },
      ],
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  rundownId = (await res.json()).id;
  token = (await (await api.post('/api/settings/antennalive/token')).json()).token;
  expect((await api.put('/api/settings', { data: { automationSource: 'antennalive' } })).ok()).toBe(
    true,
  );
});

test.afterAll(async () => {
  await api?.dispose();
  await server.dispose();
});

test('note de titre : texte brut en lecture seule, jamais recopiée, retirée au lot suivant', async ({
  browser,
}) => {
  const note = 'Ne pas couper la fin.\n<img src=x onerror=alert(1)>';
  const v2 = (value: string | null) => ({
    version: 2,
    tracks: CATALOG.map((t) => ({ ...t, note: t.mediaId === '9' ? value : null })),
  });
  expect((await publish(v2(note))).status).toBe(204);
  const page = await browser.newPage({ baseURL: server.url });
  const logged = await page.request.post('/api/auth/login', {
    data: ADMIN,
    headers: { origin: server.url },
  });
  expect(logged.ok()).toBe(true);
  await page.goto(`/rundowns/${rundownId}`);
  await expect(page.locator('input.item-title').first()).toBeVisible();
  await page.getByTestId('pick-song-antennalive').click();
  const box = page.getByRole('searchbox');
  await box.fill('moonlight');
  const shown = page.getByTestId('song-note');
  await expect(shown.locator('span')).toHaveText(note, { useInnerText: true });
  await expect(shown.locator('img')).toHaveCount(0);
  await page.getByRole('button', { name: /The Band — Moonlight/ }).click();
  await expect(page.locator('input.item-title')).toHaveValue('Moonlight');
  await expect
    .poll(async () => (await (await api.get(`/api/rundowns/${rundownId}`)).json()).items[0].title)
    .toBe('Moonlight');
  const saved = await (await api.get(`/api/rundowns/${rundownId}`)).text();
  expect(saved).not.toContain('Ne pas couper');

  expect((await publish(v2(null))).status).toBe(204);
  await page.getByTestId('pick-song-antennalive').click();
  await page.getByRole('searchbox').fill('moonlight');
  await expect(page.getByRole('button', { name: /Moonlight/ })).toBeVisible();
  await expect(page.getByTestId('song-note')).toHaveCount(0);
  await page.close();
});
