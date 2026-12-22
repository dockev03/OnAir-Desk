import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ADMIN, TestServer } from './server.js';

/**
 * Catalogue AntennaLive (OAD-09) : AntennaLive publie ses métadonnées (PUT, jeton), l'éditeur de
 * conducteurs les cherche dans la copie SQLite locale et copie le titre choisi dans la ligne.
 */
const server = new TestServer(3197, { RADIODJ_DB_PASSWORD: 'mot-de-passe-base' });
let api: APIRequestContext;
let token: string;
let emptyRundown: number;
let filledRundown: number;

test.describe.configure({ mode: 'serial' });

const track = (over: Record<string, unknown>) => ({
  mediaId: '42',
  title: 'Été indien',
  artist: 'Joe Dassin',
  year: 1975,
  durationMs: 180_000,
  introMs: 12_000,
  tags: ['FR'],
  ...over,
});
const CATALOG = [
  track({}),
  track({
    mediaId: '7',
    title: 'Été sans repère',
    artist: 'Zoé',
    year: null,
    introMs: null,
    tags: [],
  }),
  track({ mediaId: '9', title: 'Moonlight', artist: 'The Band', year: 1999, tags: ['EN', 'Jazz'] }),
];

const publish = (body: unknown, bearer = token) =>
  fetch(`${server.url}/api/connectors/antennalive/catalog`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const baseItem = {
  typeId: 'titre',
  durationSeconds: 100,
  notes: '',
  scriptId: null,
};

async function createRundown(items: object[], title: string): Promise<number> {
  const res = await api.post('/api/rundowns', {
    data: { ownerId: null, title, airDate: '2026-12-20', startTime: '10:00', items },
  });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()).id;
}

test.beforeAll(async () => {
  await server.start();
  api = await server.setupAdmin();
  emptyRundown = await createRundown([{ ...baseItem, uid: 'vide', title: 'À remplir' }], 'Vide');
  filledRundown = await createRundown(
    [
      {
        ...baseItem,
        uid: 'plein',
        title: 'Ancien',
        artist: 'Ancien artiste',
        year: 1987,
        introSeconds: 20,
      },
    ],
    'Rempli',
  );
  token = (await (await api.post('/api/settings/antennalive/token')).json()).token;
});

test.afterAll(async () => {
  await api?.dispose();
  await server.dispose();
});

async function openEditor(page: Page, id: number) {
  await page.goto(`/rundowns/${id}`);
  await expect(page.locator('input.item-title').first()).toBeVisible();
}

async function login(page: Page) {
  const res = await page.request.post('/api/auth/login', {
    data: ADMIN,
    headers: { origin: server.url },
  });
  expect(res.ok()).toBe(true);
}

test('route machine : jeton obligatoire, lot validé, 204 ; la recherche exige une session', async () => {
  expect((await publish({ version: 1, tracks: CATALOG }, 'faux')).status).toBe(401);
  expect((await publish({ version: 3, tracks: [] })).status).toBe(400);
  expect((await publish({ version: 1, tracks: [CATALOG[0], CATALOG[0]] })).status).toBe(400);
  // Source non choisie : la publication est tout de même acceptée.
  expect((await publish({ version: 1, tracks: CATALOG })).status).toBe(204);
  // Le jeton machine seul ne donne aucun droit de recherche.
  const bearerOnly = await fetch(`${server.url}/api/antennalive/songs?q=ete`, {
    headers: { authorization: `Bearer ${token}` },
  });
  expect(bearerOnly.status).toBe(401);
  // Source d'automation non choisie : refus clair pour un utilisateur connecté.
  const refused = await api.get('/api/antennalive/songs?q=ete');
  expect(refused.status()).toBe(400);
  expect(await refused.json()).toMatchObject({ error: 'antennalive_not_source' });
});

test('AntennaLive seule : recherche sans casse ni accents, étiquettes et date de copie, insertion complète', async ({
  browser,
}) => {
  expect((await api.put('/api/settings', { data: { automationSource: 'antennalive' } })).ok()).toBe(
    true,
  );
  const page = await browser.newPage({ baseURL: server.url });
  await login(page);
  const radiodj: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/radiodj/')) radiodj.push(r.url());
  });
  await openEditor(page, emptyRundown);

  // Un seul fournisseur : un seul bouton, celui d'AntennaLive.
  await expect(page.getByTestId('pick-song-radiodj')).toHaveCount(0);
  await page.getByTestId('pick-song-antennalive').click();
  await page.getByRole('searchbox').fill('ETE FR');
  await expect(
    page.getByRole('button', { name: /Joe Dassin — Été indien \(1975\)/ }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /Zoé/ })).toHaveCount(0);
  await expect(page.locator('.picker .tag', { hasText: 'FR' })).toBeVisible();
  await expect(page.getByTestId('song-copy-date')).toContainText(
    'Copie du catalogue AntennaLive du',
  );
  await expect(page.getByTestId('song-copy-stale')).toHaveCount(0);

  await page.getByRole('button', { name: /Joe Dassin — Été indien/ }).click();
  await expect(page.locator('input.item-title')).toHaveValue('Été indien');
  await expect(page.getByLabel('Artiste')).toHaveValue('Joe Dassin');
  await expect(page.getByLabel('Année')).toHaveValue('1975');
  await expect(page.getByLabel('Intro')).toHaveValue('0:12');
  await expect(page.getByLabel('Durée', { exact: true })).toHaveValue('3:00');
  expect(radiodj).toEqual([]);

  // Enregistrement automatique : le conducteur garde son format 0.14.0.
  await expect
    .poll(async () => (await (await api.get(`/api/rundowns/${emptyRundown}`)).json()).items[0])
    .toMatchObject({
      title: 'Été indien',
      artist: 'Joe Dassin',
      year: 1975,
      introSeconds: 12,
      durationSeconds: 180,
    });
  await page.close();
});

test('un titre sans année ni intro efface les anciennes valeurs de la ligne', async ({
  browser,
}) => {
  const page = await browser.newPage({ baseURL: server.url });
  await login(page);
  await openEditor(page, filledRundown);
  await expect(page.getByLabel('Année')).toHaveValue('1987');
  await expect(page.getByLabel('Intro')).toHaveValue('0:20');
  await page.getByTestId('pick-song-antennalive').click();
  await page.getByRole('searchbox').fill('repère');
  await page.getByRole('button', { name: /Zoé — Été sans repère/ }).click();
  await expect(page.locator('input.item-title')).toHaveValue('Été sans repère');
  await expect(page.getByLabel('Année')).toHaveValue('');
  await expect(page.getByLabel('Intro')).toHaveValue('');
  await expect
    .poll(async () => (await (await api.get(`/api/rundowns/${filledRundown}`)).json()).items[0])
    .toMatchObject({ artist: 'Zoé', year: null, introSeconds: null });
  await page.close();
});

test('absence de copie, résultat vide, copie ancienne signalée mais consultable', async ({
  browser,
}) => {
  // Lot vide : publication valide (la date existe, plus aucun titre).
  expect((await publish({ version: 1, tracks: [] })).status).toBe(204);
  const page = await browser.newPage({ baseURL: server.url });
  await login(page);
  await openEditor(page, emptyRundown);
  await page.getByTestId('pick-song-antennalive').click();
  await page.getByRole('searchbox').fill('moonlight');
  await expect(page.getByText('Aucun titre trouvé.')).toBeVisible();
  await expect(page.getByTestId('song-copy-date')).toContainText('Copie du catalogue');

  expect((await publish({ version: 1, tracks: CATALOG })).status).toBe(204);
  // Horloge du navigateur 20 minutes plus tard : la copie est ancienne, mais lisible.
  await page.clock.setFixedTime(Date.now() + 20 * 60_000);
  await page.getByRole('searchbox').fill('moonlight');
  await expect(page.getByRole('button', { name: /The Band — Moonlight \(1999\)/ })).toBeVisible();
  await expect(page.locator('.picker .tag', { hasText: 'Jazz' })).toBeVisible();
  await expect(page.getByTestId('song-copy-stale')).toContainText('plus de 15 minutes');
  await page.close();
});

test('une réponse de recherche arrivée en retard n’écrase pas la plus récente', async ({
  browser,
}) => {
  const page = await browser.newPage({ baseURL: server.url });
  await login(page);
  await openEditor(page, emptyRundown);
  await page.getByTestId('pick-song-antennalive').click();
  await page.route('**/api/antennalive/songs?q=indien', async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  const box = page.getByRole('searchbox');
  await box.fill('indien');
  await page.waitForRequest('**/api/antennalive/songs?q=indien');
  await box.fill('moonlight');
  await expect(page.getByRole('button', { name: /Moonlight/ })).toBeVisible();
  // La réponse lente « indien » arrive ensuite : la liste reste celle de « moonlight ».
  await page.waitForTimeout(2000);
  await expect(page.getByRole('button', { name: /Moonlight/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Été indien/ })).toHaveCount(0);
  await page.close();
});

test('deux sources en service : choix explicite, la recherche AntennaLive n’appelle pas RadioDJ', async ({
  browser,
}) => {
  const res = await api.put('/api/settings', {
    data: {
      automationSource: 'radiodj',
      radiodj: { host: 'studio-pc.invalid', port: 3306, database: 'radiodj', user: 'u' },
      airSwitch: {
        enabled: true,
        liveSource: 'antennalive',
        offAirSource: 'radiodj',
        force: 'auto',
      },
    },
  });
  expect(res.ok(), await res.text()).toBe(true);
  const page = await browser.newPage({ baseURL: server.url });
  await login(page);
  const radiodj: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/radiodj/')) radiodj.push(r.url());
  });
  await openEditor(page, emptyRundown);
  await expect(page.getByTestId('pick-song-radiodj')).toBeVisible();
  await expect(page.getByTestId('pick-song-antennalive')).toBeVisible();
  // Aucun choix fait : aucun champ de recherche.
  await expect(page.getByRole('searchbox')).toHaveCount(0);

  await page.getByTestId('pick-song-antennalive').click();
  await expect(page.getByRole('searchbox')).toHaveAttribute('placeholder', /étiquette/);
  await page.getByRole('searchbox').fill('moonlight');
  await expect(page.getByRole('button', { name: /Moonlight/ })).toBeVisible();
  expect(radiodj).toEqual([]);

  // Changement de source : un autre sélecteur, sans les résultats précédents.
  await page.getByTestId('pick-song-radiodj').click();
  await expect(page.getByRole('searchbox')).toHaveAttribute('placeholder', /Artiste ou titre/);
  await expect(page.getByRole('button', { name: /Moonlight/ })).toHaveCount(0);
  await page.close();
});

test('régression RadioDJ : recherche par /api/radiodj/songs, année et intro absentes conservées', async ({
  browser,
}) => {
  const id = await createRundown(
    [{ ...baseItem, uid: 'rdj', title: 'Ancien', artist: 'X', year: 1987, introSeconds: 20 }],
    'RadioDJ',
  );
  const res = await api.put('/api/settings', {
    data: {
      automationSource: 'radiodj',
      radiodj: { host: 'studio-pc.invalid', port: 3306, database: 'radiodj', user: 'u' },
      airSwitch: {
        enabled: false,
        liveSource: 'antennalive',
        offAirSource: 'radiodj',
        force: 'auto',
      },
    },
  });
  expect(res.ok(), await res.text()).toBe(true);
  const page = await browser.newPage({ baseURL: server.url });
  await login(page);
  const antennalive: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/antennalive/songs')) antennalive.push(r.url());
  });
  await page.route('**/api/radiodj/songs?q=*', (route) =>
    route.fulfill({
      json: [
        {
          id: 5,
          artist: 'Gala',
          title: 'Freed from Desire',
          year: null,
          durationMs: 200_000,
          introMs: null,
        },
      ],
    }),
  );
  await openEditor(page, id);
  await expect(page.getByTestId('pick-song-antennalive')).toHaveCount(0);
  await page.getByTestId('pick-song-radiodj').click();
  await page.getByRole('searchbox').fill('gala');
  await page.getByRole('button', { name: /Gala — Freed from Desire/ }).click();
  await expect(page.locator('input.item-title')).toHaveValue('Freed from Desire');
  await expect(page.getByLabel('Artiste')).toHaveValue('Gala');
  await expect(page.getByLabel('Année')).toHaveValue('1987');
  await expect(page.getByLabel('Intro')).toHaveValue('0:20');
  await expect(page.getByLabel('Durée', { exact: true })).toHaveValue('3:20');
  expect(antennalive).toEqual([]);
  await page.close();
});
