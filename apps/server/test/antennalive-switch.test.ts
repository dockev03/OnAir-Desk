import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AirState, AntennaliveState, ServerMessage, Settings } from '@onair-desk/shared';
import { AirStateStore } from '../src/air/state.js';
import { AutomationManager } from '../src/connectors/manager.js';
import { defaultSettings } from '../src/db/settings.js';
import type { Hub } from '../src/ws/hub.js';
import { LIVE, MemoryAzuracast } from './azuracast-fixtures.js';

/**
 * Bascule direct / hors direct avec AntennaLive (version 2) : son `live` prime sur l'indicateur
 * AzuraCast, vrai ou faux, pendant 45 s après le dernier envoi v2 ; ensuite, ou avec un client
 * v1, la règle AzuraCast existante reprend la main.
 */

const T0 = 1_800_000_000_000;
const TTL = 45_000;

const v2 = (live: boolean): AntennaliveState => ({
  version: 2,
  live,
  nowPlaying: null,
  next: null,
});
const v1: AntennaliveState = { version: 1, nowPlaying: null, next: null };

describe('AntennaLive prime sur AzuraCast (bascule)', () => {
  beforeEach(() => vi.useFakeTimers({ now: T0 }));
  afterEach(() => vi.useRealTimers());

  const settings = (over: Partial<Settings['airSwitch']> = {}): Settings => ({
    ...defaultSettings(),
    azuracast: { url: 'https://azuracast.test', station: 'vichyradio', streamDelaySeconds: 0 },
    airSwitch: {
      enabled: true,
      liveSource: 'antennalive',
      offAirSource: 'azuracast',
      force: 'auto',
      ...over,
    },
  });

  const setup = () => {
    const sent: ServerMessage[] = [];
    const hub = {
      broadcastStudio: (_: number, m: ServerMessage) => sent.push(m),
    } as unknown as Hub;
    const air = new AirStateStore(hub);
    const writes: { action: string; details: unknown }[] = [];
    const audit = {
      write: (_actor: unknown, action: string, details: unknown) =>
        writes.push({ action, details }),
    };
    const azuracast = new MemoryAzuracast();
    const manager = new AutomationManager(1, air, audit as never, Date.now, {
      azuracastClient: () => azuracast,
      radiodjPassword: null,
    });
    const state = (): AirState => air.get(1).state;
    return { manager, state, writes, azuracast };
  };

  /** Source du direct = AntennaLive, hors direct = AzuraCast (hors direct, pas de direct). */
  async function live(over?: Partial<Settings['airSwitch']>) {
    const ctx = setup();
    ctx.manager.apply(settings(over));
    await vi.advanceTimersByTimeAsync(0);
    return ctx;
  }

  it('live v2 vrai : le direct l’emporte sur AzuraCast hors direct', async () => {
    const { manager, state, writes } = await live();
    expect(state().live?.active).toBe(false);
    manager.push('antennalive', v2(true));
    expect(state().live?.active).toBe(true);
    expect(state().source.id).toBe('antennalive');
    expect(writes.filter((w) => w.action === 'automation.switched')).toEqual([
      {
        action: 'automation.switched',
        details: { to: 'live', source: 'antennalive', cause: 'auto' },
      },
    ]);
    manager.stop();
  });

  it('live v2 faux : prime aussi sur AzuraCast en direct (vrai ignoré)', async () => {
    const { manager, state, azuracast } = await live();
    azuracast.publish(LIVE);
    expect(state().live?.active).toBe(true);
    manager.push('antennalive', v2(false));
    expect(state().live?.active).toBe(false);
    expect(state().source.id).toBe('azuracast');
    manager.stop();
  });

  it('expiration à 45 s sans nouvel envoi : AzuraCast reprend la main, sans autre événement', async () => {
    const { manager, state } = await live();
    manager.push('antennalive', v2(true));
    await vi.advanceTimersByTimeAsync(TTL - 1);
    expect(state().live?.active).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(state().live?.active).toBe(false);
    expect(state().source.id).toBe('azuracast');
    manager.stop();
  });

  it('un nouvel envoi v2 prolonge la validité de 45 s', async () => {
    const { manager, state } = await live();
    manager.push('antennalive', v2(true));
    await vi.advanceTimersByTimeAsync(30_000);
    manager.push('antennalive', v2(true));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(state().live?.active).toBe(true);
    await vi.advanceTimersByTimeAsync(TTL - 30_000);
    expect(state().live?.active).toBe(false);
    manager.stop();
  });

  it('un live faux expire aussi : AzuraCast en direct reprend le direct', async () => {
    const { manager, state, azuracast } = await live();
    azuracast.publish(LIVE);
    manager.push('antennalive', v2(false));
    expect(state().live?.active).toBe(false);
    await vi.advanceTimersByTimeAsync(TTL);
    expect(state().live?.active).toBe(true);
    expect(state().source.id).toBe('antennalive');
    manager.stop();
  });

  it('client v1 : retire le live précédent, la règle AzuraCast s’applique aussitôt', async () => {
    const { manager, state } = await live();
    manager.push('antennalive', v2(true));
    expect(state().live?.active).toBe(true);
    manager.push('antennalive', v1);
    expect(state().live?.active).toBe(false);
    manager.stop();
  });

  it('client v1 seul (jamais de v2) : AzuraCast décide comme avant', async () => {
    const { manager, state, azuracast } = await live();
    manager.push('antennalive', v1);
    expect(state().live?.active).toBe(false);
    azuracast.publish(LIVE);
    expect(state().live?.active).toBe(true);
    manager.stop();
  });

  it('désaccord en hors direct : AntennaLive hors direct, son live prime sur AzuraCast en direct', async () => {
    const { manager, state, azuracast } = await live({
      liveSource: 'azuracast',
      offAirSource: 'antennalive',
    });
    azuracast.publish(LIVE);
    manager.push('antennalive', v2(false));
    expect(state().live?.active).toBe(false);
    expect(state().source.id).toBe('antennalive');
    manager.push('antennalive', v2(true));
    expect(state().live?.active).toBe(true);
    expect(state().source.id).toBe('azuracast');
    manager.stop();
  });

  it('forçage par l’admin : il l’emporte sur le live AntennaLive', async () => {
    const { manager, state } = await live({ force: 'offair' });
    manager.push('antennalive', v2(true));
    expect(state().live?.active).toBe(false);
    expect(state().live?.forced).toBe(true);
    manager.stop();
  });

  const v3 = (liveOn: boolean, withRef = true): AntennaliveState => ({
    version: 3,
    live: liveOn,
    nowPlaying: {
      title: 'Matin clair',
      artist: 'Les Ondes Courtes',
      durationMs: 214_000,
      elapsedMs: 10_000,
      paused: false,
      ...(withRef ? { rundownItem: { rundownId: '1', itemId: 'a' } } : {}),
    },
    next: null,
  });

  it('v3 : même priorité de 45 s que la v2, prolongée par chaque envoi, retirée par un client v1', async () => {
    const { manager, state } = await live();
    manager.push('antennalive', v3(true));
    expect(state().live?.active).toBe(true);
    expect(state().nowPlaying?.rundownItem).toEqual({ rundownId: '1', itemId: 'a' });
    await vi.advanceTimersByTimeAsync(30_000);
    manager.push('antennalive', v3(true, false));
    expect(state().nowPlaying?.rundownItem).toBeNull();
    await vi.advanceTimersByTimeAsync(TTL - 1);
    expect(state().live?.active).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(state().live?.active).toBe(false);
    manager.push('antennalive', v3(true));
    manager.push('antennalive', v1);
    expect(state().live?.active).toBe(false);
    expect(state().nowPlaying).toBeNull();
    manager.stop();
  });

  it('le live AntennaLive est sans effet hors bascule (source unique)', async () => {
    const ctx = setup();
    ctx.manager.apply({ ...settings({ enabled: false }), automationSource: 'antennalive' });
    await vi.advanceTimersByTimeAsync(0);
    expect(ctx.state().live).toBeNull();
    ctx.manager.push('antennalive', v2(true));
    expect(ctx.state().live).toBeNull();
    ctx.manager.stop();
  });
});
