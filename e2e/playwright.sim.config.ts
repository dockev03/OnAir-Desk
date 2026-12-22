import { defineConfig } from '@playwright/test';
import base from './playwright.config.js';

/**
 * Tests avec le simulateur console d'AntennaLive (dépôt à part, SDK .NET 10) : à la demande,
 * hors de `npm run test:e2e`. Voir README, « Essais avec le simulateur AntennaLive ».
 *
 * Ni trace, ni capture, ni rapport HTML : ces fichiers pourraient contenir le jeton AntennaLive.
 */
export default defineConfig({
  ...base,
  testDir: './simulateur',
  testMatch: '**/*.sim.ts',
  outputDir: '../test-results/simulateur',
  reporter: 'list',
  timeout: 180_000,
  use: { ...base.use, trace: 'off', screenshot: 'off', video: 'off', ignoreHTTPSErrors: true },
});
