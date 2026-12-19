import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  ANTENNALIVE_API_VERSION,
  ANTENNALIVE_BODY_LIMIT,
  antennaliveEventIdSchema,
  antennaliveOnAirSchema,
  antennalivePlaySchema,
  antennaliveStateSchema,
  type AntennaliveHello,
  type AntennaliveRundown,
  type ConnectorTokenCreated,
  type ConnectorTokenStatus,
  type OnAirResponse,
} from '@onair-desk/shared';
import { requireAdmin } from '../auth/identity.js';
import { bearerToken, hashToken, randomToken } from '../auth/tokens.js';
import { DEFAULT_STUDIO_ID } from '../db/studios.js';
import { conflict, unauthorized } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { strictRateLimit, type RouteContext } from './context.js';

/** Débit maximal par adresse sur les routes AntennaLive (un envoi d'état toutes les 0,5 s). */
export const ANTENNALIVE_RATE_PER_MINUTE = 120;

/**
 * AntennaLive (voir docs/api/onair-desk.openapi.yaml) : il pousse son état au serveur HTTPS
 * principal, authentifié par son jeton (`Authorization: Bearer`). PUT accepte les versions 1,
 * 2 et 3 de l'état (discriminées par `version`, validées par `antennaliveStateSchema`) ; il lit
 * le conducteur de l'écran studio et remonte les passages réels par ligne. Ni cookie ni session : ces
 * routes ignorent l'identité de navigateur (`bearerOnly`). Le voyant On Air (POST /api/onair)
 * est servi ici aussi, pour le seul jeton AntennaLive : AntennaLive n'a qu'une adresse HTTPS et
 * son jeton ne circule jamais en clair. L'écoute des connecteurs l'accepte toujours (ingest.ts).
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
    return { ok: true, version: ANTENNALIVE_API_VERSION };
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
}
