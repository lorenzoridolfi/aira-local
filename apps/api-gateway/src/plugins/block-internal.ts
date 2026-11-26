import fp from 'fastify-plugin';

/**
 * Bloqueia a superfície externa de `/app/internal/*`. As rotas internas do
 * api-app (`/internal/*`) são service-to-service e não devem ser alcançáveis
 * via gateway. Responde 404 (não revela a existência da rota interna). ARP-05.
 */
export const blockInternalPlugin = fp(async (app) => {
  app.addHook('onRequest', async (request, reply) => {
    // Case-insensitive: o api-app (Express) roteia sem diferenciar maiúsculas,
    // então `/app/Internal/...` chegaria ao mesmo controller — normalizamos para
    // o bloqueio não ser contornável por variação de caixa.
    const path = (request.url.split('?')[0] ?? '').toLowerCase();
    if (path === '/app/internal' || path.startsWith('/app/internal/')) {
      await reply.code(404).send({ code: 'NOT_FOUND', message: 'recurso não encontrado' });
    }
  });
});
