import { expect, test, type Page } from '@playwright/test';
import { buildSimulator, startBench, STEP, type Simulation } from './bench.js';

/** Scénario « direct » du simulateur AntennaLive, vu depuis l'écran studio. */
let bench: Awaited<ReturnType<typeof startBench>>;
let sim: Simulation | undefined;

test.beforeAll(async () => {
  buildSimulator();
  bench = await startBench(3201);
});

test.afterAll(async () => {
  sim?.stop();
  await bench?.close();
});

/** « 2:45 » → 165. */
const remaining = async (page: Page) => {
  const [m, s] = (await page.locator('section.now .remaining').innerText()).split(':');
  return Number(m) * 60 + Number(s);
};

test('direct : titres, voyant, pause, avance, puis fin du direct', async ({ browser }) => {
  // Les vérifications d'une étape doivent tenir dans sa durée.
  expect(STEP).toBeGreaterThanOrEqual(5);
  const page = await browser.newPage({ baseURL: bench.server.url });
  await page.goto(bench.studioUrl);
  const standby = page.getByTestId('standby');
  const now = page.getByTestId('now-title');
  const next = page.getByTestId('next-title');
  const lamp = page.locator('.clock-card').getByTestId('onair-lamp');
  await expect(standby).toBeVisible();

  sim = bench.simulate('direct');
  await sim.step('direct on');
  await expect(standby).toHaveCount(0);
  await expect(now).toHaveCount(0);
  await expect(next).toHaveText('Jingle antenne');
  await expect(lamp).not.toHaveClass(/\bon\b/);

  await sim.step('suivant');
  await expect(now).toHaveText('Jingle antenne');
  await expect(next).toHaveText('Titre de test A');

  await sim.step('suivant');
  await expect(now).toHaveText('Titre de test A');
  await expect(page.locator('section.now .artist')).toHaveText('Artiste Simulé');
  await expect(next).toHaveText('Titre de test B');
  await expect(page.locator('section.now .remaining')).toHaveText(/^(3:00|2:5\d)$/);

  await sim.step('micro on');
  await expect(lamp).toHaveClass(/\bon\b/);
  await sim.step('micro off');
  await expect(lamp).not.toHaveClass(/\bon\b/);

  await sim.step('pause');
  // Le temps de recevoir la pause et de rafraîchir l'affichage (chaque seconde).
  await page.waitForTimeout(1_500);
  const bar = page.locator('section.now [role="progressbar"]');
  const frozen = { left: await remaining(page), progress: await bar.getAttribute('aria-valuenow') };
  await page.waitForTimeout(2_500);
  expect(await remaining(page)).toBe(frozen.left);
  expect(await bar.getAttribute('aria-valuenow')).toBe(frozen.progress);

  await sim.step('reprise');
  await expect.poll(() => remaining(page)).toBeLessThan(frozen.left);
  const before = await remaining(page);
  const readAt = Date.now();

  const seekAt = await sim.step('avance 30');
  await expect.poll(() => remaining(page)).toBeLessThanOrEqual(before - 30);
  // Pas plus que les 30 s demandées et le temps écoulé depuis la lecture précédente.
  const elapsed = Math.ceil((Math.max(Date.now(), seekAt) - readAt) / 1000);
  expect(await remaining(page)).toBeGreaterThanOrEqual(before - 30 - elapsed - 2);

  await sim.step('suivant');
  await expect(now).toHaveText('Titre de test B');
  await expect(next).toHaveText('Jingle antenne');
  await expect(page.locator('section.now .remaining')).toHaveText(/^3:(20|1\d)$/);

  await sim.step('arret');
  await expect(now).toHaveCount(0);
  // Le simulateur annonce encore le titre qu'il lancerait ensuite.
  await expect(next).toHaveText('Jingle antenne');

  await sim.step('direct off');
  await expect(standby).toBeVisible();
  await expect(now).toHaveCount(0);
  await expect(next).toHaveCount(0);
  await expect(page.getByTestId('standby-track')).toHaveCount(0);

  expect(await sim.exitCode(), sim.output).toBe(0);
  // Les journaux sont bien capturés : l'absence du jeton n'est pas due à une sortie vide.
  expect(bench.server.logs.includes('/api/connectors/antennalive/state')).toBe(true);
  expect(sim.leaked(), 'jeton présent dans un journal').toBe(false);
  await page.close();
});
