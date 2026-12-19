import { z } from 'zod';

/**
 * AntennaLive pousse son état (titre en cours, titre à venir) au serveur : contrat décrit dans
 * docs/api/onair-desk.openapi.yaml (schémas `State`, `StateV1`, `StateV2`). Hello annonce la
 * version maximale acceptée ; PUT accepte chaque version jusqu'à celle-ci, discriminée par
 * `version`. Champs inconnus refusés dans chaque version.
 */
export const ANTENNALIVE_API_VERSION = 2;

/** Taille maximale d'une requête AntennaLive (octets). */
export const ANTENNALIVE_BODY_LIMIT = 4 * 1024;

/** Borne des durées acceptées : 24 heures (ms). */
export const ANTENNALIVE_MAX_MS = 24 * 60 * 60_000;

/**
 * Durée de validité d'un `live` reçu en version 2 : au-delà, la règle hors direct existante
 * (indicateur de la source hors direct) reprend la main.
 */
export const ANTENNALIVE_LIVE_TTL_MS = 45_000;

const ms = z.number().int().min(0).max(ANTENNALIVE_MAX_MS);
/** Intro / outro : inconnue si absente ou null. */
const optionalMs = ms.nullable().optional();

const antennaliveTrackBase = {
  title: z.string().trim().min(1).max(500),
  artist: z.string().trim().max(500),
  /** Durée jusqu'au départ du titre suivant (point de mix s'il est connu). */
  durationMs: ms,
  introMs: optionalMs,
  outroMs: optionalMs,
};

// ---- Version 1 (conservée intégralement) --------------------------------------------------

/** Titre à l'antenne : `elapsedMs` = temps déjà joué au moment de l'envoi. */
export const antennaliveNowPlayingSchema = z
  .object({ ...antennaliveTrackBase, elapsedMs: ms })
  .strict();

/** Titre à venir : pas encore commencé. */
export const antennaliveNextSchema = z.object(antennaliveTrackBase).strict();

export const antennaliveStateV1Schema = z
  .object({
    version: z.literal(1),
    nowPlaying: antennaliveNowPlayingSchema.nullable(),
    next: antennaliveNextSchema.nullable(),
  })
  .strict();

// ---- Version 2 : live et pause ----------------------------------------------------------

/**
 * Titre à l'antenne en version 2 : `paused` vrai quand AntennaLive met le titre en pause (sa
 * position `elapsedMs` est alors figée côté écran).
 */
export const antennaliveNowPlayingV2Schema = z
  .object({ ...antennaliveTrackBase, elapsedMs: ms, paused: z.boolean() })
  .strict();

export const antennaliveStateV2Schema = z
  .object({
    version: z.literal(2),
    /** Antenne en direct (valeur reçue, vraie ou fausse : elle prime sur la source hors direct). */
    live: z.boolean(),
    nowPlaying: antennaliveNowPlayingV2Schema.nullable(),
    next: antennaliveNextSchema.nullable(),
  })
  .strict();

/** État reçu par PUT : version 1 ou 2, discriminée par `version`. */
export const antennaliveStateSchema = z.discriminatedUnion('version', [
  antennaliveStateV1Schema,
  antennaliveStateV2Schema,
]);
export type AntennaliveStateV1 = z.infer<typeof antennaliveStateV1Schema>;
export type AntennaliveStateV2 = z.infer<typeof antennaliveStateV2Schema>;
export type AntennaliveState = z.infer<typeof antennaliveStateSchema>;

/** Corps du voyant On Air envoyé par AntennaLive : allumer ou éteindre (idempotent). */
export const antennaliveOnAirSchema = z.object({ state: z.enum(['on', 'off']) }).strict();

/** Réponse de GET /api/connectors/antennalive (contrôle de la liaison et du jeton). */
export interface AntennaliveHello {
  ok: true;
  version: typeof ANTENNALIVE_API_VERSION;
}
