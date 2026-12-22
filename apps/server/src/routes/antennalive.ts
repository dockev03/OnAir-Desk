import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  ANTENNALIVE_API_VERSION,
  ANTENNALIVE_CATALOG_BODY_LIMIT,
  ANTENNALIVE_CATALOG_VERSION,
  ANTENNALIVE_BODY_LIMIT,
  ANTENNALIVE_REGIE_VERSION,
  antennaliveCatalogQuerySchema,
  antennaliveCatalogSchema,
  antennaliveEventIdSchema,
  antennaliveOnAirSchema,
  antennalivePlaySchema,
  antennaliveStateSchema,
  activeMessage,
  regieSeenSchema,
  sourcesInUse,
  type AntennaliveCatalogSearch,
  type AntennaliveHello,
  type AntennaliveRegie,
  type AntennaliveRundown,
  type ConnectorTokenCreated,
  type ConnectorTokenStatus,
  type OnAirResponse,
} from '@onair-desk/shared';
import { requireAdmin, requireUser } from '../auth/identity.js';
import { bearerToken, hashToken, randomToken } from '../auth/tokens.js';
import { DEFAULT_STUDIO_ID } from '../db/studios.js';
import { badRequest, conflict, forbidden, notFound, unauthorized } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { strictRateLimit, type RouteContext } from './context.js';

/** Débit maximal par adresse sur les routes AntennaLive (un envoi d'état toutes les 0,5 s). */
export const ANTENNALIVE_RATE_PER_MINUTE = 120;

/** Débit de la publication du catalogue (OAD-09), propre à la route : 6 requêtes par minute et par adresse. */
export const ANTENNALIVE_CATALOG_RATE_PER_MINUTE = 6;

/** Nombre de chemins cités dans le message d'une erreur de validation (jamais de valeur). */
const MAX_REPORTED_PATHS = 10;

/**
 * AntennaLive (voir docs/api/onair-desk.openapi.yaml) : il pousse son état au serveur HTTPS
 * principal, authentifié par son jeton (`Authorization: Bearer`). PUT accepte les versions 1,
 * 2 et 3 de l'état (discriminées par `version`, validées par `antennaliveStateSchema`) ; il lit
 * le conducteur de l'écran studio et remonte les passages réels par ligne. Ni cookie ni session : ces
 * routes ignorent l'identité de navigateur (`bearerOnly`). Le voyant On Air (POST /api/onair)
 * est servi ici aussi, pour le seul jeton AntennaLive : AntennaLive n'a qu'une adresse HTTPS et
 * son jeton ne circule jamais en clair. L'écoute des connecteurs l'accepte toujours (ingest.ts).
 * Le catalogue de titres (PUT /api/connectors/antennalive/catalog, OAD-09) est publié par le même
 * jeton ; le navigateur le cherche dans la copie SQLite (GET /api/antennalive/songs).
 */
export function registerAntennaliveRoutes(app: FastifyInstance, ctx: RouteContext) {
  const { repos, config } = ctx;

  const tokenStatus = (): ConnectorTokenStatus => {
    const createdAt = repos.connectorTokens.createdAt('antennalive') ?? null;
    return { configured: createdAt !== null, createdAt, httpPort: config.connectorHttpPort };
  };

  // ---- Jeton (paramètres, admin) ------------------------------------------------------

  app.get('/api/settings/antennalive/token', async (req): Promise<ConnectorTokenStatus> => {
    requireAdmin(req);
    return tokenStatus();
  });

  app.post(
    '/api/settings/antennalive/token',
    { config: strictRateLimit },
    async (req): Promise<ConnectorTokenCreated> => {
      const admin = requireAdmin(req);
      const replaced = repos.connectorTokens.createdAt('antennalive') !== undefined;
      const token = randomToken(24);
      repos.connectorTokens.set('antennalive', hashToken(token));
      repos.audit.write({ type: 'user', id: admin.id }, 'connector.token_generated', {
        connector: 'antennalive',
        replaced,
      });
      return { status: tokenStatus(), token };
    },
  );

  // ---- Routes appelées par AntennaLive ------------------------------------------------

  /**
   * Contrôle du jeton avant la lecture du corps : une requête sans jeton valide est refusée
   * sans être analysée. Jamais le jeton reçu dans le journal.
   */
  const authenticate = async (req: FastifyRequest, _reply: FastifyReply) => {
    const token = bearerToken(req.headers.authorization);
    if (token === null || !repos.connectorTokens.matches('antennalive', hashToken(token))) {
      req.log.warn('Requête AntennaLive refusée : jeton absent ou invalide.');
      throw unauthorized();
    }
  };
  const machine = {
    bodyLimit: ANTENNALIVE_BODY_LIMIT,
    onRequest: authenticate,
    config: {
      bearerOnly: true,
      rateLimit: { max: ANTENNALIVE_RATE_PER_MINUTE, timeWindow: '1 minute' },
    },
  };

  app.get('/api/connectors/antennalive', machine, async (): Promise<AntennaliveHello> => {
    return {
      ok: true,
      version: ANTENNALIVE_API_VERSION,
      catalogVersion: ANTENNALIVE_CATALOG_VERSION,
    };
  });

  /**
   * Conducteur suivi sur l'écran du studio, tel qu'AntennaLive l'importe (404 `rundown_not_found`
   * si aucun). Lecture seule : aucun droit studio ni d'administration n'est touché.
   */
  app.get('/api/connectors/antennalive/rundown', machine, async (): Promise<AntennaliveRundown> =>
    ctx.antennalive.rundown(DEFAULT_STUDIO_ID),
  );

  /** Passage réel d'une ligne (heure UTC de la première trame audio), idempotent par UUID. */
  app.put('/api/connectors/antennalive/plays/:eventId', machine, async (req, reply) => {
    const eventId = parse(antennaliveEventIdSchema, (req.params as { eventId: string }).eventId);
    const play = parse(antennalivePlaySchema, req.body);
    ctx.antennalive.recordPlay(eventId, play);
    return reply.code(204).send();
  });

  app.put('/api/connectors/antennalive/state', machine, async (req, reply) => {
    const state = parse(antennaliveStateSchema, req.body);
    // Source non choisie dans les paramètres : l'état n'est pas pris en compte.
    if (!ctx.automation.push('antennalive', state)) {
      throw conflict('antennalive_not_source');
    }
    return reply.code(204).send();
  });

  /**
   * Voyant On Air piloté par le micro d'AntennaLive : `on` ou `off` seulement (idempotent, un
   * `on` répété ne remet pas `since` à zéro). Même effet que sur l'écoute des connecteurs.
   * Le jeton On Air (Stream Deck) n'est pas accepté ici : il reste sur l'écoute dédiée.
   */
  app.post('/api/onair', machine, async (req): Promise<OnAirResponse> => {
    const { state } = parse(antennaliveOnAirSchema, req.body);
    const result = ctx.onAir.set(DEFAULT_STUDIO_ID, state, 'http', null);
    return { on: result.on, since: result.since };
  });

  // ---- Régie : message affiché, « Vu », cartes de liners ----------------------------------

  /** Lecture seule, quelle que soit la source d'automation (pas de 409). */
  app.get('/api/connectors/antennalive/regie', machine, async (): Promise<AntennaliveRegie> => {
    const settings = ctx.repos.settings.get();
    const now = Date.now();
    const message = activeMessage(ctx.regie.get(DEFAULT_STUDIO_ID), now);
    return {
      version: ANTENNALIVE_REGIE_VERSION,
      message: message && {
        id: message.id,
        kind: message.kind,
        text: message.text,
        urgent: message.urgent,
        byName: message.byName,
        sentAt: new Date(message.sentAt).toISOString(),
        remainingMs: message.expiresAt - now,
        seen: message.seenAt !== null,
      },
      seenAllowed: settings.regie.kioskSeen,
      liners: settings.liners.items
        .filter((l) => l.active)
        .map((l) => ({ id: l.id, text: l.text })),
    };
  });

  /** Même effet et même réglage que le « Vu » de l'écran studio ; idempotent. */
  app.post('/api/connectors/antennalive/regie/seen', machine, async (req, reply) => {
    const { id } = parse(regieSeenSchema, req.body);
    if (!ctx.repos.settings.get().regie.kioskSeen) throw forbidden('regie_seen_disabled');
    const actor = { type: 'system', name: 'AntennaLive' } as const;
    if (!ctx.regie.seen(DEFAULT_STUDIO_ID, actor, id)) throw notFound('regie_message_not_found');
    return reply.code(204).send();
  });

  // ---- Catalogue de titres (OAD-09) -------------------------------------------------------

  /**
   * Remplace la copie locale du catalogue (une transaction), indépendamment de la source
   * d'automation choisie. Jeton contrôlé avant la lecture du corps (jusqu'à 16 Mio) ; ni le
   * jeton ni le contenu du lot ne sont journalisés, et l'erreur de validation ne cite que des
   * chemins de champs.
   */
  app.put(
    '/api/connectors/antennalive/catalog',
    {
      ...machine,
      bodyLimit: ANTENNALIVE_CATALOG_BODY_LIMIT,
      config: {
        bearerOnly: true,
        rateLimit: { max: ANTENNALIVE_CATALOG_RATE_PER_MINUTE, timeWindow: '1 minute' },
      },
    },
    async (req, reply) => {
      const parsed = antennaliveCatalogSchema.safeParse(req.body);
      if (!parsed.success) {
        const paths = [...new Set(parsed.error.issues.map((i) => i.path.join('.')))];
        const shown = paths.slice(0, MAX_REPORTED_PATHS).join(', ');
        throw badRequest(
          'invalid_input',
          `Champs invalides : ${shown}${paths.length > MAX_REPORTED_PATHS ? ', …' : ''}`,
        );
      }
      ctx.antennalive.publishCatalog(parsed.data.tracks);
      req.log.info({ tracks: parsed.data.tracks.length }, 'Catalogue AntennaLive remplacé.');
      return reply.code(204).send();
    },
  );

  /**
   * Recherche d'un titre pour l'éditeur de conducteurs : réservée aux utilisateurs connectés
   * (le jeton machine seul ne donne aucun droit), dans la copie SQLite locale.
   */
  app.get('/api/antennalive/songs', async (req): Promise<AntennaliveCatalogSearch> => {
    requireUser(req);
    const { q } = parse(antennaliveCatalogQuerySchema, req.query);
    if (!sourcesInUse(ctx.repos.settings.get()).includes('antennalive')) {
      throw badRequest('antennalive_not_source');
    }
    return ctx.antennalive.searchCatalog(q);
  });
}
