import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Settings } from '@onair-desk/shared';
import type { App } from '../src/app.js';
import { client, createTestApp, createUser, setupAdmin } from './helpers.js';

let built: App;
let admin: string;

beforeEach(async () => {
  built = await createTestApp();
  admin = await setupAdmin(built);
});
afterEach(() => built.app.close());

const put = (cookie: string, values: object) =>
  client(built.app, cookie)('PUT', '/api/settings', values);

describe('thème graphique et flux d’écoute', () => {
  it('valeurs par défaut : apparence d’origine, aucun flux', async () => {
    const s = (await client(built.app, admin)('GET', '/api/settings')).json() as Settings;
    expect(s.theme).toEqual({ preset: 'onair', custom: null });
    expect(s.listenStreamUrl).toBe('');
  });

  it('l’administrateur choisit un thème livré ou envoie un fichier', async () => {
    let res = await put(admin, { theme: { preset: 'vichyradio', custom: null } });
    expect(res.statusCode, res.body).toBe(200);
    expect((res.json() as Settings).theme.preset).toBe('vichyradio');

    const custom = { name: 'Radio Test', colors: { primary: '#FF8F00', secondary: '#0B0B77' } };
    res = await put(admin, { theme: { preset: 'custom', custom } });
    expect(res.statusCode, res.body).toBe(200);
    expect((res.json() as Settings).theme.custom).toEqual(custom);
  });

  it('refuse un thème invalide (couleur CSS déguisée, contraste, fichier manquant)', async () => {
    const colors = { primary: '#FF8F00', secondary: '#0B0B77' };
    const bad = [
      { preset: 'custom', custom: null },
      { preset: 'custom', custom: { name: 'x', colors: { ...colors, primary: 'red;}body{' } } },
      {
        preset: 'custom',
        custom: { name: 'x', colors: { ...colors, background: '#777777', text: '#888888' } },
      },
      { preset: 'custom', custom: { name: 'x', colors, extra: 1 } },
      { preset: 'inconnu', custom: null },
    ];
    for (const theme of bad) expect((await put(admin, { theme })).statusCode).toBe(400);
  });

  it('flux d’écoute : https uniquement', async () => {
    expect(
      (await put(admin, { listenStreamUrl: 'https://flux.example.org/radio.mp3' })).statusCode,
    ).toBe(200);
    expect(
      (await put(admin, { listenStreamUrl: 'http://flux.example.org/radio.mp3' })).statusCode,
    ).toBe(400);
    expect((await put(admin, { listenStreamUrl: 'javascript:alert(1)' })).statusCode).toBe(400);
    expect((await put(admin, { listenStreamUrl: '' })).statusCode).toBe(200);
  });

  it('un compte ordinaire ne peut pas modifier le thème, mais le lit', async () => {
    const jean = await createUser(built, admin, 'jean');
    expect(
      (await put(jean.cookie, { theme: { preset: 'vichyradio', custom: null } })).statusCode,
    ).toBe(403);
    await put(admin, { theme: { preset: 'vichyradio', custom: null } });
    const s = (await client(built.app, jean.cookie)('GET', '/api/settings')).json() as Settings;
    expect(s.theme.preset).toBe('vichyradio');
  });
});
