import { expect, test } from '@playwright/test';
import type { RundownReportView } from '@onair-desk/shared';
import { createShowNow } from '../server.js';
import { buildSimulator, startBench, STEP, type Simulation } from './bench.js';

/** Scénario « conducteur » : le simulateur passe chaque ligne audio du conducteur à l'écran. */
let bench: Awaited<ReturnType<typeof startBench>>;
let sim: Simulation | undefined;

const line = (uid: string, typeId: string, title: string, artist = '') => ({
  uid,
  typeId,
  title,
  artist,
  durationSeconds: 120,
  notes: '',
  scriptId: null,
});

/** La note n'a ni son ni script : elle ne doit recevoir aucune heure réelle. */
const ITEMS = [
  line('ouverture', 'jingle', 'Jingle d’ouverture'),
  line('consigne', 'autre', 'Consigne régie'),
  line('premier', 'titre', 'Premier morceau', 'Les Essais'),
  line('second', 'titre', 'Second morceau', 'La Maquette'),
];
const AUDIO = ITEMS.filter((i) => i.uid !== 'consigne');

test.beforeAll(async () => {
  buildSimulator();
  bench = await startBench(3202);
});

test.afterAll(async () => {
  sim?.stop();
  await bench?.close();
});

test('conducteur : une heure réelle par ligne audio, dans l’ordre, bilan à jour', async ({
  browser,
}) => {
  const rundownId = await createShowNow(bench.api, { items: ITEMS });
  const report = async () =>
    (await (await bench.api.get(`/api/rundowns/${rundownId}/report`)).json()) as RundownReportView;
  const sent = await bench.api.post('/api/prompter', {
    data: { rundownId, itemUid: ITEMS[0]!.uid },
  });
  expect(sent.ok()).toBe(true);
  const page = await browser.newPage({ baseURL: bench.server.url });
  await page.goto(bench.studioUrl);

  sim = bench.simulate('conducteur');
  await sim.step('direct on');

  const windows: { uid: string; from: number }[] = [];
  for (const item of AUDIO) {
    const from = await sim.step('suivant');
    windows.push({ uid: item.uid, from });
    await expect(page.getByTestId('now-title')).toHaveText(item.title);
    // L'heure du passage reçu remplace le pointage de l'écran (source « automation »).
    await expect
      .poll(
        async () => (await report()).report?.lines.find((l) => l.uid === item.uid)?.source ?? null,
      )
      .toBe('automation');
  }

  await sim.step('arret');
  await sim.step('direct off');
  expect(await sim.exitCode(), sim.output).toBe(0);
  expect(sim.output.match(/Passage enregistré/g)).toHaveLength(AUDIO.length);

  const lines = (await report()).report!.lines;
  expect(lines.map((l) => l.uid)).toEqual(ITEMS.map((i) => i.uid));
  for (const { uid, from } of windows) {
    const at = lines.find((l) => l.uid === uid)!.actualAt!;
    expect(at).toBeGreaterThanOrEqual(from - 1_000);
    expect(at).toBeLessThan(from + STEP * 1000);
  }
  const times = AUDIO.map((i) => lines.find((l) => l.uid === i.uid)!.actualAt!);
  expect(times).toEqual([...times].sort((a, b) => a - b));
  expect(lines.find((l) => l.uid === 'consigne')!.actualAt).toBeNull();
  // Les journaux sont bien capturés : l'absence du jeton n'est pas due à une sortie vide.
  expect(bench.server.logs.includes('/api/connectors/antennalive/state')).toBe(true);
  expect(sim.leaked(), 'jeton présent dans un journal').toBe(false);
  await page.close();
});
