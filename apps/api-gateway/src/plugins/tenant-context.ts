import fp from 'fastify-plugin';
import { env } from '../config/env.js';
import { deriveAuthHeaders } from './auth.helpers.js';

/**
 * Sanitiza headers de contexto recebidos do cliente (KCR-01/02/03) e propaga
 * o contexto derivado do JWT (`x-tenant-id`, `x-app-roles`) para os serviços
 * upstream (api-app, api-personas-sinteticas-quali).
 *
 * Deve rodar DEPOIS do authPlugin (onRequest, a ordem importa).
 */
export const tenantContextPlugin = fp(async (app) => {
  app.addHook('onRequest', async (request, reply) => {
    // Sempre remove headers de contexto forjados pelo cliente, mesmo em rotas
    // públicas — nenhum cliente pode injetar contexto de auth no upstream.
    delete request.headers['x-app-role'];
    delete request.headers['x-app-roles'];
    delete request.headers['x-tenant-id'];
    delete request.headers['x-internal-token'];
    delete request.headers['x-user-name'];
    delete request.headers['x-user-sub'];
    delete request.headers['x-user-email'];
    // Prova de origem gateway→app: o cliente nunca pode injetá-la; só o gateway
    // a anexa, no registro do proxy `/app` (ver app.ts). Apagar aqui impede forja.
    delete request.headers['x-gateway-token'];

    if (request.routeOptions.config?.public) return;
    if (request.url === '/health') return;

    const claims = request.user;
    if (!claims) return;

    const derived = deriveAuthHeaders(claims, env.KEYCLOAK_CLIENT_ID);
    // Token autenticado sem `tenant_id` é recusado, não completado com um tenant
    // inventado. O fallback anterior propagava um id inexistente e transformava um
    // problema de emissão de token em perda silenciosa lá na ponta — ver o
    // comentário em `deriveAuthHeaders`.
    if (!derived['x-tenant-id']) {
      return reply.code(401).send({ message: 'Tenant não determinado no token' });
    }
    request.headers['x-tenant-id'] = derived['x-tenant-id'];
    if (derived['x-user-sub']) {
      request.headers['x-user-sub'] = derived['x-user-sub'];
    }
    if (derived['x-user-email']) {
      request.headers['x-user-email'] = derived['x-user-email'];
    }
    if (derived['x-app-roles']) {
      request.headers['x-app-roles'] = derived['x-app-roles'];
    }
    if (derived['x-user-name']) {
      request.headers['x-user-name'] = derived['x-user-name'];
    }
  });
});
