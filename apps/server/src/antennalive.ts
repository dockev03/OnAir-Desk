import {
  ANTENNALIVE_MAX_MS,
  catalogQueryWords,
  antennaliveItemKind,
  itemSeconds,
  zonedToEpoch,
  type AntennaliveCatalogSearch,
  type AntennaliveCatalogTrack,
  type AntennalivePlay,
  type AntennaliveRundown,
} from '@onair-desk/shared';
import type { Repos } from './db/index.js';
import { itemPublicId, parseItemPublicId } from './db/rundowns.js';
import { conflict, HttpError } from './lib/errors.js';
import type { RunService } from './runs.js';

/**
 * Contrat AntennaLive 16b (docs/api/onair-desk.openapi.yaml) : lecture du conducteur suivi par
 * l'écran studio, et heures réelles de passage par identifiant de ligne.
 */
export class AntennaliveService {
  constructor(
    private readonly repos: Repos,
    private readonly runs: RunService,
    private readonly now: () => number = Date.now,
  ) {}

  /** Conducteur suivi sur l'écran du studio (hors corbeille), ou 404 `rundown_not_found`. */
  rundown(studioId: number): AntennaliveRundown {
    const followed = this.repos.prompter.get(studioId).rundownId;
    const record = followed === null ? undefined : this.repos.rundowns.findById(followed);
    if (!record || record.deletedAt) throw new HttpError(404, 'rundown_not_found');
    const generations = this.repos.rundowns.itemGenerations(record.id);
    const tz = this.repos.settings.get().timezone;
    const end =
      record.endTime === null ? null : zonedToEpoch(`${record.airDate} ${record.endTime}`, tz);
    return {
      id: String(record.id),
      name: record.title,
      airDate: record.airDate,
      targetEndAt: end === null ? null : new Date(end).toISOString(),
      items: record.items.map((i) => ({
        id: itemPublicId(i.uid, generations.get(i.uid) ?? 0),
        kind: antennaliveItemKind(i),
        title: i.title,
        artist: i.artist.trim() === '' ? null : i.artist,
        durationMs: Math.min(Math.round(itemSeconds(i) * 1000), ANTENNALIVE_MAX_MS),
        cut: i.cuttable,
      })),
    };
  }

  /**
   * Enregistre un passage réel. Idempotent par UUID : même corps → rien de plus ; autre contenu
   * → 409 `event_conflict`. Le contrôle de l'UUID, l'enregistrement et la mise à jour du
   * déroulé se font dans une seule transaction (la clé primaire de l'UUID le garantit aussi
   * après redémarrage). Lève 404 `rundown_item_not_found` si la ligne n'existe plus.
   */
  recordPlay(eventId: string, body: AntennalivePlay): void {
    const id = eventId.toLowerCase();
    const startedAt = Date.parse(body.startedAt);
    const rundownId = /^[1-9]\d{0,14}$/.test(body.rundownId) ? Number(body.rundownId) : null;
    const ref = parseItemPublicId(body.itemId);

    const studio = this.repos.db.transaction((): number | null => {
      const existing = this.repos.plays.find(id);
      if (existing) {
        const same =
          rundownId !== null &&
          ref !== undefined &&
          existing.rundownId === rundownId &&
          existing.itemUid === ref.uid &&
          existing.generation === ref.generation &&
          existing.startedAt === startedAt;
        if (!same) throw conflict('event_conflict');
        return null;
      }
      const rundown = rundownId === null ? undefined : this.repos.rundowns.findById(rundownId);
      if (
        rundownId === null ||
        !rundown ||
        rundown.deletedAt ||
        !ref ||
        this.repos.rundowns.itemGenerations(rundownId).get(ref.uid) !== ref.generation
      ) {
        throw new HttpError(404, 'rundown_item_not_found');
      }
      this.repos.plays.insert(
        { eventId: id, rundownId, itemUid: ref.uid, generation: ref.generation, startedAt },
        this.now(),
      );
      // Heure réelle de la ligne : le plus ancien de tous ses passages.
      const first = this.repos.plays.earliest(rundownId, ref.uid, ref.generation) ?? startedAt;
      return this.runs.applyPlay(rundownId, ref.uid, first);
    })();
    if (studio !== null) this.runs.refresh(studio);
  }

  /**
   * Remplace le catalogue par le lot reçu (déjà validé) et date la réception avec l'horloge du
   * serveur. Un lot vide vide le catalogue : c'est une publication.
   */
  publishCatalog(tracks: readonly AntennaliveCatalogTrack[]): void {
    this.repos.catalog.replace(tracks, new Date(this.now()).toISOString());
  }

  /** Recherche dans la copie locale (SQLite) : ni AntennaLive ni RadioDJ ne sont interrogés. */
  searchCatalog(query: string): AntennaliveCatalogSearch {
    return {
      publishedAt: this.repos.catalog.publishedAt(),
      tracks: this.repos.catalog.search(catalogQueryWords(query)),
    };
  }
}
