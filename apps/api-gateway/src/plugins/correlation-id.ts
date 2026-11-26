import { randomUUID } from 'node:crypto';
import fp from 'fastify-plugin';

const HEADER = 'x-correlation-id';

declare module 'fastify' {
  interface FastifyRequest {
    correlationId: string;
  }
}

/**
 * Garante que toda request tenha um `x-correlation-id`. Se o cliente já enviou,
 * preserva; caso contrário gera UUID v4. O id é injetado no logger child para
 * correlacionar logs entre serviços.
 */
export const correlationIdPlugin = fp(async (app) => {
  app.decorateRequest('correlationId', '');

  app.addHook('onRequest', async (request) => {
    const incoming = request.headers[HEADER];
    const id = typeof incoming === 'string' && incoming.length > 0 ? incoming : randomUUID();
    request.correlationId = id;
    request.headers[HEADER] = id;
    request.log = request.log.child({ correlation_id: id });
  });

  app.addHook('onSend', async (request, reply) => {
    reply.header(HEADER, request.correlationId);
  });
});
