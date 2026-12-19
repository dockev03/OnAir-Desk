import type { Db } from './database.js';

/** Passage réel remonté par AntennaLive (heures en ms, horloge UTC). */
export interface PlayRecord {
  eventId: string;
  rundownId: number;
  itemUid: string;
  generation: number;
  startedAt: number;
}

interface Row {
  event_id: string;
  rundown_id: number;
  item_uid: string;
  generation: number;
  started_at: number;
}

/** Passages réels par événement : tous conservés, l'UUID de l'événement est la clé. */
export class AntennalivePlayRepo {
  constructor(private readonly db: Db) {}

  find(eventId: string): PlayRecord | undefined {
    const r = this.db.prepare('SELECT * FROM antennalive_plays WHERE event_id = ?').get(eventId) as
      Row | undefined;
    return (
      r && {
        eventId: r.event_id,
        rundownId: r.rundown_id,
        itemUid: r.item_uid,
        generation: r.generation,
        startedAt: r.started_at,
      }
    );
  }

  insert(play: PlayRecord, receivedAt: number): void {
    this.db
      .prepare(
        `INSERT INTO antennalive_plays (event_id, rundown_id, item_uid, generation, started_at,
                                        received_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(play.eventId, play.rundownId, play.itemUid, play.generation, play.startedAt, receivedAt);
  }

  /** Premier passage chronologique d'une ligne (tous événements confondus) ; null : aucun. */
  earliest(rundownId: number, itemUid: string, generation: number): number | null {
    const r = this.db
      .prepare(
        `SELECT MIN(started_at) AS at FROM antennalive_plays
          WHERE rundown_id = ? AND item_uid = ? AND generation = ?`,
      )
      .get(rundownId, itemUid, generation) as { at: number | null };
    return r.at;
  }
}
