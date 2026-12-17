import { z } from 'zod';

/**
 * AntennaLive pousse son état (titre en cours, titre à venir) au serveur : contrat décrit dans
 * docs/api/onair-desk.openapi.yaml (schéma `State`). Version 1 seulement, champs inconnus refusés.
 */
export const ANTENNALIVE_API_VERSION = 1;

/** Taille maximale d'une requête AntennaLive (octets). */
export const ANTENNALIVE_BODY_LIMIT = 4 * 1024;

/** Borne des durées acceptées : 24 heures (ms). */
export const ANTENNALIVE_MAX_MS = 24 * 60 * 60_000;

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

/** Titre à l'antenne : `elapsedMs` = temps déjà joué au moment de l'envoi. */
export const antennaliveNowPlayingSchema = z
  .object({ ...antennaliveTrackBase, elapsedMs: ms })
  .strict();

/** Titre à venir : pas encore commencé. */
export const antennaliveNextSchema = z.object(antennaliveTrackBase).strict();

export const antennaliveStateSchema = z
  .object({
    version: z.literal(ANTENNALIVE_API_VERSION),
    nowPlaying: antennaliveNowPlayingSchema.nullable(),
    next: antennaliveNextSchema.nullable(),
  })
  .strict();
export type AntennaliveState = z.infer<typeof antennaliveStateSchema>;

/** Corps du voyant On Air envoyé par AntennaLive : allumer ou éteindre (idempotent). */
export const antennaliveOnAirSchema = z.object({ state: z.enum(['on', 'off']) }).strict();

/** Réponse de GET /api/connectors/antennalive (contrôle de la liaison et du jeton). */
export interface AntennaliveHello {
  ok: true;
  version: typeof ANTENNALIVE_API_VERSION;
}
