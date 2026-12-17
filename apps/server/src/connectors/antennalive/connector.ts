import type { AntennaliveState, Track } from '@onair-desk/shared';
import type { AutomationConnector, ConnectorContext } from '../types.js';

type PushedTrack = NonNullable<AntennaliveState['next']> & { elapsedMs?: number };

/**
 * AntennaLive pousse son état (PUT /api/connectors/antennalive/state) : le connecteur ne
 * l'interroge jamais. Il garde le dernier état reçu et le transmet au cœur. Un silence
 * d'AntennaLive n'est pas une panne : l'affichage reste celui du dernier envoi (pas de fail).
 */
export class AntennaliveConnector implements AutomationConnector {
  private ctx: ConnectorContext | null = null;
  /** Dernier état reçu, tel quel. */
  private last: AntennaliveState | null = null;

  start(ctx: ConnectorContext): void {
    this.ctx = ctx;
  }

  stop(): void {
    this.ctx = null;
  }

  /**
   * Nouvel état reçu (déjà validé). Chaque envoi recalcule l'heure de début à partir du temps
   * écoulé annoncé : un envoi identique, ou répété après une coupure, rafraîchit l'affichage.
   */
  push(state: AntennaliveState): void {
    this.last = state;
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.now();
    ctx.update({
      nowPlaying: state.nowPlaying
        ? toTrack(state.nowPlaying, now - state.nowPlaying.elapsedMs)
        : null,
      next: state.next ? toTrack(state.next, null) : null,
    });
  }

  /** Dernier état reçu (diagnostic, tests). */
  get lastState(): AntennaliveState | null {
    return this.last;
  }
}

function toTrack(t: PushedTrack, startedAt: number | null): Track {
  return {
    title: t.title,
    artist: t.artist,
    durationMs: t.durationMs,
    startedAt,
    introMs: t.introMs ?? null,
    outroMs: t.outroMs ?? null,
  };
}
