import { z } from 'zod';
import type { ANTENNALIVE_CATALOG_VERSION } from './antennalive-catalog.js';
import type { RegieKind } from './regie.js';

/**
 * AntennaLive pousse son état (titre en cours, titre à venir) au serveur : contrat décrit dans
 * docs/api/onair-desk.openapi.yaml (schémas `State`, `StateV1`, `StateV2`, `StateV3`). Hello annonce la
 * version maximale acceptée ; PUT accepte chaque version jusqu'à celle-ci, discriminée par
 * `version`. Champs inconnus refusés dans chaque version.
 */
export const ANTENNALIVE_API_VERSION = 3;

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

// ---- Version 3 : référence de la ligne du conducteur --------------------------------------

/** Identifiant opaque (conducteur ou ligne) : chaîne non vide, jamais interprétée par le client. */
const opaqueId = z.string().min(1).max(100);

/** Ligne du conducteur de l'écran studio à laquelle correspond le titre à l'antenne. */
export const antennaliveRundownItemRefSchema = z
  .object({ rundownId: opaqueId, itemId: opaqueId })
  .strict();
export type AntennaliveRundownItemRef = z.infer<typeof antennaliveRundownItemRefSchema>;

/**
 * Titre à l'antenne en version 3 : comme la version 2, plus `rundownItem` (facultatif) qui
 * identifie la ligne en cours. Les heures réelles passent par PUT .../plays/{eventId}.
 */
export const antennaliveNowPlayingV3Schema = z
  .object({
    ...antennaliveTrackBase,
    elapsedMs: ms,
    paused: z.boolean(),
    rundownItem: antennaliveRundownItemRefSchema.optional(),
  })
  .strict();

export const antennaliveStateV3Schema = z
  .object({
    version: z.literal(3),
    live: z.boolean(),
    nowPlaying: antennaliveNowPlayingV3Schema.nullable(),
    /** Titre à venir : schéma de la version 2 (aucune référence). */
    next: antennaliveNextSchema.nullable(),
  })
  .strict();

/** État reçu par PUT : version 1, 2 ou 3, discriminée par `version`. */
export const antennaliveStateSchema = z.discriminatedUnion('version', [
  antennaliveStateV1Schema,
  antennaliveStateV2Schema,
  antennaliveStateV3Schema,
]);
export type AntennaliveStateV1 = z.infer<typeof antennaliveStateV1Schema>;
export type AntennaliveStateV2 = z.infer<typeof antennaliveStateV2Schema>;
export type AntennaliveStateV3 = z.infer<typeof antennaliveStateV3Schema>;
export type AntennaliveState = z.infer<typeof antennaliveStateSchema>;

// ---- Conducteur de l'écran studio (lecture) ------------------------------------------------

export const ANTENNALIVE_ITEM_KINDS = ['audio', 'stop', 'microphone', 'note', 'comment'] as const;
export type AntennaliveItemKind = (typeof ANTENNALIVE_ITEM_KINDS)[number];

/** Ligne exportée : exactement ces champs, aucun chemin machine ni URL de média. */
export interface AntennaliveRundownItem {
  /** Opaque, stable (renommage, déplacement), unique dans le conducteur, jamais réattribué. */
  id: string;
  kind: AntennaliveItemKind;
  /** Titre ; pour un type autre que `audio`, le texte de la ligne. */
  title: string;
  artist: string | null;
  durationMs: number;
  cut: boolean;
}

export interface AntennaliveRundown {
  id: string;
  name: string;
  /** AAAA-MM-JJ ou null. */
  airDate: string | null;
  /** Instant RFC 3339 avec décalage explicite, ou null. */
  targetEndAt: string | null;
  items: AntennaliveRundownItem[];
}

/**
 * Types natifs dont la ligne est un son préenregistré (identifiants des types par défaut ;
 * un type personnalisé suit les règles générales de `antennaliveItemKind`).
 */
export const ANTENNALIVE_AUDIO_TYPE_IDS: readonly string[] = ['jingle', 'pub', 'titre'];

/**
 * Correspondance des lignes natives (type paramétrable) avec les `kind` du contrat :
 * - un artiste renseigné, ou un type `jingle` / `pub` / `titre` → `audio` ;
 * - `chronique` → `audio` (enregistrée) sans script attaché, `microphone` avec un script ;
 * - tout autre type avec un script attaché → `microphone` ;
 * - tout autre type sans script → `note`.
 * `stop` et `comment` n'existent pas dans les types natifs : jamais émis pour l'instant.
 */
export function antennaliveItemKind(item: {
  typeId: string;
  artist: string;
  scriptId: number | null;
}): AntennaliveItemKind {
  if (item.artist.trim() !== '' || ANTENNALIVE_AUDIO_TYPE_IDS.includes(item.typeId)) return 'audio';
  if (item.typeId === 'chronique') return item.scriptId === null ? 'audio' : 'microphone';
  return item.scriptId !== null ? 'microphone' : 'note';
}

// ---- Régie : message affiché, accusé « Vu », cartes de liners --------------------------

/** Version de la réponse de GET /api/connectors/antennalive/regie. */
export const ANTENNALIVE_REGIE_VERSION = 1;

export interface AntennaliveRegieMessage {
  id: string;
  kind: RegieKind;
  text: string;
  urgent: boolean;
  byName: string | null;
  /** RFC 3339 UTC. */
  sentAt: string;
  /** Temps d'affichage restant, calculé par le serveur (> 0). */
  remainingMs: number;
  seen: boolean;
}

export interface AntennaliveRegie {
  version: typeof ANTENNALIVE_REGIE_VERSION;
  message: AntennaliveRegieMessage | null;
  /** Réglage « l'écran studio peut marquer vu » (`regie.kioskSeen`). */
  seenAllowed: boolean;
  /** Cartes de liners actives, dans l'ordre des paramètres. */
  liners: { id: string; text: string }[];
}

// ---- Passage réel (heure de la première trame audio) ---------------------------------------

/** UUID du passage, généré par AntennaLive (casse indifférente). */
export const antennaliveEventIdSchema = z.string().uuid();

const utcMillis = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  .refine((s) => {
    const t = Date.parse(s);
    return !Number.isNaN(t) && new Date(t).toISOString() === s;
  }, 'date');

/** Corps de PUT /api/connectors/antennalive/plays/{eventId}. */
export const antennalivePlaySchema = z
  .object({ rundownId: opaqueId, itemId: opaqueId, startedAt: utcMillis })
  .strict();
export type AntennalivePlay = z.infer<typeof antennalivePlaySchema>;

/** Corps du voyant On Air envoyé par AntennaLive : allumer ou éteindre (idempotent). */
export const antennaliveOnAirSchema = z.object({ state: z.enum(['on', 'off']) }).strict();

/** Réponse de GET /api/connectors/antennalive (contrôle de la liaison et du jeton). */
export interface AntennaliveHello {
  ok: true;
  version: typeof ANTENNALIVE_API_VERSION;
  /** Version maximale du catalogue de titres acceptée (indépendante de `version`). */
  catalogVersion: typeof ANTENNALIVE_CATALOG_VERSION;
}
