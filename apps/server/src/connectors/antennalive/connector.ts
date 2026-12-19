import { ANTENNALIVE_LIVE_TTL_MS, type AntennaliveState, type Track } from '@onair-desk/shared';
import type { AutomationConnector, ConnectorContext } from '../types.js';

/** Champs d'un titre reçu : `elapsedMs` et `paused` existent en version 2 (titre à l'antenne). */
type PushedTrack = {
  title: string;
  artist: string;
  durationMs: number;
  introMs?: number | null;
  outroMs?: number | null;
  elapsedMs?: number;
  paused?: boolean;
  /** Version 3 : ligne du conducteur en cours. */
  rundownItem?: { rundownId: string; itemId: string };
};

/**
 * AntennaLive pousse son état (PUT /api/connectors/antennalive/state) : le connecteur ne
 * l'interroge jamais. Il garde le dernier état reçu et le transmet au cœur. Un silence
 * d'AntennaLive n'est pas une panne : l'affichage reste celui du dernier envoi (pas de fail).
 */
export class AntennaliveConnector implements AutomationConnector {
  private ctx: ConnectorContext | null = null;
  /** Dernier état reçu, tel quel. */
  private last: AntennaliveState | null = null;
  /** `live` d'une version 2 reçue : valeur et échéance (heure serveur, ms). Null : aucun. */
  private live: { on: boolean; expiresAt: number } | null = null;

  start(ctx: ConnectorContext): void {
    this.ctx = ctx;
  }

  stop(): void {
    this.ctx = null;
  }

  /**
   * Nouvel état reçu (déjà validé). Chaque envoi recalcule l'heure de début à partir du temps
   * écoulé annoncé, même si la position recule. Un envoi en version 1 retire le `live` précédent.
   */
  push(state: AntennaliveState): void {
    this.last = state;
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.now();
    // `live` (versions 2 et 3) : même priorité de 45 s ; un client version 1 le retire.
    this.live =
      state.version !== 1 ? { on: state.live, expiresAt: now + ANTENNALIVE_LIVE_TTL_MS } : null;
    ctx.update({
      nowPlaying: state.nowPlaying
        ? toTrack(state.nowPlaying, now - (state.nowPlaying.elapsedMs ?? 0), state.version === 3)
        : null,
      next: state.next ? toTrack(state.next, null, false) : null,
    });
  }

  /**
   * `live` annoncé par une version 2 encore fraîche (vrai ou faux). Undefined : pas de live frais
   * (version 1, expiration, aucun envoi) : la règle hors direct existante s'applique.
   */
  liveIndicator(now: number): boolean | undefined {
    if (!this.live || now >= this.live.expiresAt) return undefined;
    return this.live.on;
  }

  /** Échéance du `live` en cours (heure serveur, ms) ; null : aucun. */
  get liveExpiresAt(): number | null {
    return this.live?.expiresAt ?? null;
  }

  /** Dernier état reçu (diagnostic, tests). */
  get lastState(): AntennaliveState | null {
    return this.last;
  }
}

/**
 * Titre transmis au cœur. En pause (version 2), la position reçue est figée dans
 * `pausedElapsedMs` : les compteurs l'utilisent à la place de l'heure de début, qui reste
 * renseignée (recalée à chaque envoi, comme en lecture). Version 3 : la référence de ligne
 * (ou null si absente) est reportée ; elle désactive le pointage par artiste / titre, les heures
 * réelles venant alors des passages.
 */
function toTrack(t: PushedTrack, startedAt: number | null, v3: boolean): Track {
  const track: Track = {
    title: t.title,
    artist: t.artist,
    durationMs: t.durationMs,
    startedAt,
    introMs: t.introMs ?? null,
    outroMs: t.outroMs ?? null,
  };
  if (t.paused === true) track.pausedElapsedMs = t.elapsedMs ?? 0;
  if (v3) track.rundownItem = t.rundownItem ?? null;
  return track;
}
