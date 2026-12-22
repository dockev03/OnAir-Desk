import {
  ANTENNALIVE_CATALOG_SEARCH_LIMIT,
  normalizeCatalogText,
  type AntennaliveCatalogTrack,
} from '@onair-desk/shared';
import type { Db } from './database.js';

interface Row {
  media_id: string;
  title: string;
  artist: string;
  year: number | null;
  duration_ms: number;
  intro_ms: number | null;
  tags: string;
  note: string | null;
}

/**
 * Copie locale du catalogue AntennaLive : un seul lot à la fois, remplacé en entier dans une
 * transaction (le catalogue visible est toujours un lot complet : l'ancien ou le nouveau).
 */
export class AntennaliveCatalogRepo {
  constructor(private readonly db: Db) {}

  /**
   * Remplace tout le catalogue et enregistre la date de réception (RFC 3339, UTC). En cas
   * d'échec, la transaction est annulée : le lot et la date précédents restent en place.
   * Un titre sans champ `note` (lot version 1) efface la note précédente.
   */
  replace(
    tracks: readonly (Omit<AntennaliveCatalogTrack, 'note'> & { note?: string | null })[],
    publishedAt: string,
  ): void {
    const insert = this.db.prepare(
      `INSERT INTO antennalive_catalog
         (media_id, title, artist, year, duration_ms, intro_ms, tags,
          title_norm, artist_norm, tags_norm, year_text, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM antennalive_catalog').run();
      for (const t of tracks) {
        insert.run(
          t.mediaId,
          t.title,
          t.artist,
          t.year,
          t.durationMs,
          t.introMs,
          JSON.stringify(t.tags),
          normalizeCatalogText(t.title),
          normalizeCatalogText(t.artist),
          t.tags.map(normalizeCatalogText).join('\n'),
          t.year === null ? null : String(t.year),
          t.note ?? null,
        );
      }
      this.db
        .prepare(
          `INSERT INTO antennalive_catalog_meta (id, published_at) VALUES (1, ?)
           ON CONFLICT (id) DO UPDATE SET published_at = excluded.published_at`,
        )
        .run(publishedAt);
    })();
  }

  /** Date de la dernière publication reçue ; null avant la première. */
  publishedAt(): string | null {
    const r = this.db
      .prepare('SELECT published_at FROM antennalive_catalog_meta WHERE id = 1')
      .get() as { published_at: string } | undefined;
    return r?.published_at ?? null;
  }

  count(): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM antennalive_catalog').get() as { n: number })
      .n;
  }

  /**
   * Titres dont chaque mot (déjà normalisé) est une sous-chaîne littérale du titre, de l'artiste
   * ou d'une étiquette, ou le préfixe de l'année. `instr` : aucun caractère n'a de rôle spécial.
   * Tri par titre, artiste puis identifiant (comparaison binaire des textes normalisés).
   */
  search(words: readonly string[]): AntennaliveCatalogTrack[] {
    if (words.length === 0) return [];
    const params: string[] = [];
    const conditions = words.map((w) => {
      params.push(w, w, w);
      let c = 'instr(title_norm, ?) > 0 OR instr(artist_norm, ?) > 0 OR instr(tags_norm, ?) > 0';
      if (/^\d+$/.test(w)) {
        params.push(w, w);
        c += ' OR substr(year_text, 1, length(?)) = ?';
      }
      return `(${c})`;
    });
    const rows = this.db
      .prepare(
        `SELECT media_id, title, artist, year, duration_ms, intro_ms, tags, note
           FROM antennalive_catalog
          WHERE ${conditions.join(' AND ')}
          ORDER BY title_norm, artist_norm, media_id
          LIMIT ${ANTENNALIVE_CATALOG_SEARCH_LIMIT}`,
      )
      .all(...params) as Row[];
    return rows.map((r) => ({
      mediaId: r.media_id,
      title: r.title,
      artist: r.artist,
      year: r.year,
      durationMs: r.duration_ms,
      introMs: r.intro_ms,
      tags: JSON.parse(r.tags) as string[],
      note: r.note,
    }));
  }
}
