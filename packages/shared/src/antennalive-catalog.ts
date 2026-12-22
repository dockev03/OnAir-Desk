import { z } from 'zod';
import { ANTENNALIVE_MAX_MS } from './antennalive.js';
import { MAX_INTRO_SECONDS, MAX_ITEM_SECONDS } from './rundown.js';

/**
 * Catalogue de titres publié par AntennaLive (OAD-09) : contrat décrit dans
 * docs/api/onair-desk.openapi.yaml (schémas `Catalog`, `CatalogTrack`, `CatalogSearch`).
 * AntennaLive reste maître de sa médiathèque ; OnAir-Desk n'en garde qu'une copie de
 * métadonnées (ni chemin, ni fichier audio). Sa version est indépendante de celle des états
 * poussés (`ANTENNALIVE_API_VERSION`).
 *
 * Version 2 (OAD-14) : chaque titre porte sa note. AntennaLive est la seule source des étiquettes
 * et des notes ; OnAir-Desk les affiche en lecture seule. La version 1 reste acceptée.
 */
export const ANTENNALIVE_CATALOG_VERSION = 2;

/** Longueur maximale d'une note de titre (unités UTF-16). */
export const ANTENNALIVE_CATALOG_NOTE_MAX = 4000;

/** Taille maximale d'un lot publié (octets) : 16 Mio. */
export const ANTENNALIVE_CATALOG_BODY_LIMIT = 16 * 1024 * 1024;

/** Nombre maximal de titres d'un lot. */
export const ANTENNALIVE_CATALOG_MAX_TRACKS = 50_000;

/** Nombre maximal d'étiquettes par titre. */
export const ANTENNALIVE_CATALOG_MAX_TAGS = 100;

/** Au-delà de ce délai sans publication, la copie est signalée comme ancienne (15 minutes). */
export const ANTENNALIVE_CATALOG_STALE_MS = 15 * 60_000;

/** Nombre maximal de titres renvoyés par une recherche. */
export const ANTENNALIVE_CATALOG_SEARCH_LIMIT = 50;

/** Longueur d'une recherche (après suppression des espaces de bord). */
export const ANTENNALIVE_CATALOG_QUERY_MIN = 2;
export const ANTENNALIVE_CATALOG_QUERY_MAX = 100;

/** Champs communs aux deux versions d'un titre. */
const trackShape = {
  /** Identifiant opaque côté AntennaLive, unique dans le lot. */
  mediaId: z.string().min(1).max(100),
  title: z.string().min(1).max(500),
  /** Chaîne vide si l'artiste est inconnu. */
  artist: z.string().max(500),
  year: z.number().int().min(1).max(9999).nullable(),
  /** Du cue-in au point de mix exploitable, sinon à la fin de la plage de lecture. */
  durationMs: z.number().int().min(0).max(ANTENNALIVE_MAX_MS),
  /** Mesurée depuis le cue-in (ou le début à défaut) ; jamais au-delà de la durée. */
  introMs: z.number().int().min(0).max(ANTENNALIVE_MAX_MS).nullable(),
  tags: z.array(z.string().min(1).max(100)).max(ANTENNALIVE_CATALOG_MAX_TAGS),
};

const introWithinDuration = (t: { introMs: number | null; durationMs: number }) =>
  t.introMs === null || t.introMs <= t.durationMs;
const introIssue = { path: ['introMs'], message: 'intro_beyond_duration' };

/** Titre d'un lot version 1 : exactement ces champs, sans note. */
const trackV1Schema = z.object(trackShape).strict().refine(introWithinDuration, introIssue);

/** Titre d'un lot version 2 : la note est obligatoire (null si le titre n'en a pas). */
export const antennaliveCatalogTrackSchema = z
  .object({
    ...trackShape,
    /** Texte brut, retours à la ligne permis ; jamais interprété, recopié ni journalisé. */
    note: z.string().min(1).max(ANTENNALIVE_CATALOG_NOTE_MAX).nullable(),
  })
  .strict()
  .refine(introWithinDuration, introIssue);
/** Titre de la copie locale et de la recherche (`note` null pour un lot version 1). */
export type AntennaliveCatalogTrack = z.infer<typeof antennaliveCatalogTrackSchema>;

const uniqueMediaIds = (catalog: { tracks: { mediaId: string }[] }, ctx: z.RefinementCtx) => {
  const seen = new Set<string>();
  catalog.tracks.forEach((track, i) => {
    if (seen.has(track.mediaId)) {
      ctx.addIssue({
        code: 'custom',
        path: ['tracks', i, 'mediaId'],
        message: 'duplicate_media_id',
      });
    }
    seen.add(track.mediaId);
  });
};

const lotSchema = <V extends number, T extends z.ZodType<{ mediaId: string }>>(
  version: V,
  track: T,
) =>
  z
    .object({
      version: z.literal(version),
      tracks: z.array(track).max(ANTENNALIVE_CATALOG_MAX_TRACKS),
    })
    .strict()
    .superRefine(uniqueMediaIds);

/** Lot publié par AntennaLive (PUT /api/connectors/antennalive/catalog), version 1 ou 2. */
export const antennaliveCatalogSchema = z.discriminatedUnion('version', [
  lotSchema(1, trackV1Schema),
  lotSchema(ANTENNALIVE_CATALOG_VERSION, antennaliveCatalogTrackSchema),
]);
export type AntennaliveCatalog = z.infer<typeof antennaliveCatalogSchema>;

/** Réponse de GET /api/antennalive/songs : date de la copie (RFC 3339 UTC) et titres trouvés. */
export interface AntennaliveCatalogSearch {
  /** Réception de la dernière publication par le serveur ; null avant la première. */
  publishedAt: string | null;
  tracks: AntennaliveCatalogTrack[];
}

/** Paramètre `q` de la recherche : 2 à 100 caractères après suppression des espaces de bord. */
export const antennaliveCatalogQuerySchema = z.object({
  q: z.string().trim().min(ANTENNALIVE_CATALOG_QUERY_MIN).max(ANTENNALIVE_CATALOG_QUERY_MAX),
});

// ---- Recherche : normalisation et découpage ----------------------------------------------

const FOLDS: Record<string, string> = { œ: 'oe', æ: 'ae', ß: 'ss', ø: 'o', đ: 'd', ł: 'l' };

/** Texte comparable : sans casse ni accents (« Été » → « ete », « cœur » → « coeur »). */
export function normalizeCatalogText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .replace(/[œæßøđł]/g, (c) => FOLDS[c] ?? c);
}

/**
 * Mots d'une recherche : séparés par les espaces, normalisés. Chaque mot est une sous-chaîne
 * littérale (aucun caractère n'a de rôle spécial) ; l'année s'y compare par préfixe.
 */
export function catalogQueryWords(query: string): string[] {
  return query
    .trim()
    .split(/\s+/)
    .map(normalizeCatalogText)
    .filter((w) => w !== '');
}

/** Vrai si la copie date de plus de 15 minutes (ou si sa date est illisible). */
export function catalogCopyIsStale(publishedAt: string | null, nowMs: number): boolean {
  if (publishedAt === null) return false;
  const at = Date.parse(publishedAt);
  return Number.isNaN(at) || nowMs - at > ANTENNALIVE_CATALOG_STALE_MS;
}

// ---- Insertion dans une ligne de conducteur ---------------------------------------------

/** Titre proposé par une source (RadioDJ ou catalogue AntennaLive), prêt à être inséré. */
export interface SongChoice {
  title: string;
  artist: string;
  year: number | null;
  durationMs: number;
  introMs: number | null;
}

/** Champs d'une ligne de conducteur renseignés par un titre choisi (bornes de l'éditeur). */
export interface SongItemFields {
  title: string;
  artist: string;
  /** null : année non renseignée (ou hors des bornes de l'éditeur). */
  year: number | null;
  durationSeconds: number;
  introSeconds: number | null;
}

/**
 * Valeurs d'une ligne pour un titre choisi, dans les bornes de l'éditeur : titre et artiste
 * à 120 caractères, année de 1000 à 2999, durée à 4 h, intro à 10 min et jamais au-delà de la
 * durée. Une année hors bornes vaut « non renseignée ».
 */
export function songItemFields(song: SongChoice, fallbackTitle: string): SongItemFields {
  const durationSeconds = Math.min(
    MAX_ITEM_SECONDS,
    Math.max(0, Math.round(song.durationMs / 1000)),
  );
  const introSeconds =
    song.introMs === null
      ? null
      : Math.min(MAX_INTRO_SECONDS, durationSeconds, Math.max(0, Math.round(song.introMs / 1000)));
  return {
    title: song.title.trim().slice(0, 120) || fallbackTitle,
    artist: song.artist.trim().slice(0, 120),
    year: song.year !== null && song.year >= 1000 && song.year <= 2999 ? song.year : null,
    durationSeconds,
    introSeconds,
  };
}
