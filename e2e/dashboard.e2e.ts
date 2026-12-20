import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { TestServer, parisTime } from './server.js';

/**
 * Tableau de bord des comptes, de bout en bout : page d'accueil, conducteur du jour suivi par
 * l'horloge (sans connecteur) puis par le simulateur, filtres, thème graphique (Vichy Radio,
 * jamais appliqué à l'écran studio) et lecteur du flux d'écoute.
 */
const server = new TestServer();
let api: APIRequestContext;
let page: Page;
let token: string;

test.describe.configure({ mode: 'serial' });

const item = (
  uid: string,
  typeId: string,
  title: string,
  durationSeconds: number,
  artist = '',
) => ({
  uid,
  typeId,
  title,
  artist,
  durationSeconds,
  notes: '',
  scriptId: null,
});

test.beforeAll(async ({ browser }) => {
  await server.start();
  api = await server.setupAdmin();
  // Émission commencée il y a 10 minutes : « Passé » (5 min), « En cours » (1 h), puis la suite.
  const { date, time } = parisTime(-10 * 60_000);
  const res = await api.post('/api/rundowns', {
    data: {
      ownerId: null,
      title: 'Matinale',
      airDate: date,
      startTime: time,
      items: [
        item('jingle', 'jingle', 'Jingle ouverture', 300),
        item('chro', 'chronique', 'Chronique du jour', 3600),
        item('t1', 'titre', 'One More Time', 200, 'Daft Punk'),
        item('t2', 'titre', 'Freed from Desire', 200, 'Gala'),
      ],
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  token = (await (await api.post('/api/devices', { data: { name: 'Afficheur' } })).json()).token;
  const context = await browser.newContext({
    baseURL: server.url,
    storageState: await api.storageState(),
    ignoreHTTPSErrors: true,
  });
  page = await context.newPage();
});

test.afterAll(async () => {
  await page?.context().close();
  await api?.dispose();
  await server.dispose();
});

test('la page d’accueil est le tableau de bord, suivi par l’horloge sans connecteur', async () => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByTestId('no-connector')).toBeVisible();
  await expect(page.locator('.row')).toHaveCount(4);
  await expect(page.locator('.row.past')).toHaveCount(1);
  const current = page.locator('.row.current');
  await expect(current).toContainText('Chronique du jour');
  await expect(current.locator('.pill')).toHaveText("À l'antenne");
  await expect(page.locator('.row.next')).toContainText('One More Time');
  await expect(page.getByTestId('now-title')).toHaveText('Chronique du jour');
  await expect(page.getByTestId('remaining')).toHaveText(/^\d+:\d{2}$/);
  await expect(page.getByTestId('prev')).toContainText('Jingle ouverture');
  await expect(page.getByTestId('upnext')).toContainText('One More Time');
  await expect(page.getByTestId('dash-clock')).toHaveText(/^\d{2}:\d{2}:\d{2}$/);
});

test('filtres par type et recherche', async () => {
  await page.getByRole('button', { name: 'Titre', exact: true }).click();
  await expect(page.locator('.row')).toHaveCount(2);
  await page.getByRole('button', { name: 'Tout afficher' }).click();
  await expect(page.locator('.row')).toHaveCount(4);
  await page.getByPlaceholder('Titre ou artiste').fill('gala');
  await expect(page.locator('.row')).toHaveCount(1);
  await expect(page.locator('.row')).toContainText('Freed from Desire');
  await page.getByPlaceholder('Titre ou artiste').fill('');
});

test('avec le simulateur, le titre à l’antenne vient du connecteur', async () => {
  const res = await api.put('/api/settings', {
    data: { automationSource: 'simulator', simulatorSpeed: 1 },
  });
  expect(res.ok()).toBe(true);
  await expect(page.getByTestId('no-connector')).toHaveCount(0);
  await expect(page.getByTestId('now-title')).not.toHaveText('Chronique du jour', {
    timeout: 15_000,
  });
  await expect(page.getByTestId('remaining')).toHaveText(/^\d+:\d{2}$/);
  await api.put('/api/settings', { data: { automationSource: 'none' } });
});

test('thème Vichy Radio : appliqué à l’application, jamais à l’écran studio', async () => {
  const root = page.locator('html');
  await expect(root).not.toHaveAttribute('style', /--accent/);

  const res = await api.put('/api/settings', {
    data: { theme: { preset: 'vichyradio', custom: null } },
  });
  expect(res.ok()).toBe(true);
  await page.reload();
  await expect(root).toHaveAttribute('style', /--accent:\s*#FF8F00/i);
  await expect(root).toHaveAttribute('style', /--brand-2:\s*#0B0B77/i);
  // L'écran studio garde ses couleurs (code d'alerte orange / rouge).
  const studio = await page.context().newPage();
  await studio.goto(`/studio#token=${token}`);
  await expect(studio.locator('.link.online')).toBeVisible();
  await expect(studio.locator('html')).not.toHaveAttribute('style', /--accent|--brand/);
  await studio.close();
});

test('flux d’écoute : lecteur affiché seulement si l’adresse est renseignée', async () => {
  await page.reload();
  await expect(page.getByTestId('listen')).toHaveCount(0);
  await api.put('/api/settings', {
    data: { listenStreamUrl: 'https://flux.example.org/radio.mp3' },
  });
  await page.reload();
  await expect(page.getByTestId('listen').locator('audio')).toHaveAttribute(
    'src',
    'https://flux.example.org/radio.mp3',
  );
  // Rien n'est téléchargé avant l'appui sur lecture.
  await expect(page.getByTestId('listen').locator('audio')).toHaveAttribute('preload', 'none');
});

test('page Paramètres : envoi d’un fichier de thème, refus d’un fichier invalide', async () => {
  await page.goto('/admin/settings');
  const input = page.locator('input[type=file][accept*="json"]');
  await input.setInputFiles({
    name: 'bad.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"name":"x","colors":{"primary":"rouge","secondary":"#000000"}}'),
  });
  await expect(
    page.getByRole('alert').filter({ hasText: 'Fichier de thème invalide' }),
  ).toBeVisible();

  await input.setInputFiles({
    name: 'station.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({ name: 'Radio Démo', colors: { primary: '#22AA66', secondary: '#102030' } }),
    ),
  });
  await expect(
    page.locator('select').filter({ hasText: 'Thème envoyé : Radio Démo' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Enregistrer' }).first().click();
  await expect
    .poll(
      async () =>
        (
          (await (await api.get('/api/settings')).json()) as {
            theme: { custom: { name: string } | null };
          }
        ).theme.custom?.name,
    )
    .toBe('Radio Démo');
});
