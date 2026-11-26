import type { FastifyError, FastifyInstance } from 'fastify';
import { AppError } from './app-error.js';

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError, request, reply) => {
    const correlationId = (request.headers['x-correlation-id'] as string | undefined) ?? null;

    // Requisição abortada pelo cliente (SSE cancelado/navegação) ou resposta já
    // em streaming: não há cliente para receber corpo algum. Tentar `.send({obj})`
    // aqui QUEBRA o processo: nas rotas SSE proxiadas (ex.: /squad/sessions/analyze)
    // o content-type já é `text/event-stream`, e o Fastify só serializa objeto para
    // JSON quando o content-type contém "json" (reply.js). Com event-stream ele passa
    // o objeto cru adiante e lança FST_ERR_REP_INVALID_PAYLOAD_TYPE — um throw síncrono
    // dentro do errorHandler, não capturado, que derruba o gateway INTEIRO (todas as
    // rotas caem em ERR_CONNECTION_REFUSED). Abortou/streaming ⇒ só loga e retorna.
    // `destroyed && !complete` é o substituto NÃO deprecado de `request.raw.aborted`
    // (Node ≥16.12/17 — @types/node: "Check message.destroyed"). O `!complete` NÃO é
    // opcional: `destroyed` sozinho também fica true no término NORMAL da mensagem, e usá-lo
    // puro faria TODA resposta de erro cair no ramo silencioso abaixo, deixando o cliente
    // sem corpo. `complete` é o discriminante documentado para "a mensagem terminou de
    // chegar antes de a conexão cair".
    const clientGone = request.raw.destroyed && !request.raw.complete;

    if (reply.raw.headersSent || clientGone || error.code === 'UND_ERR_ABORTED') {
      request.log.warn(
        { err: error, correlation_id: correlationId, code: error.code },
        'request aborted or response already streaming — no reply body'
      );
      return;
    }

    if (error instanceof AppError) {
      request.log.warn(
        { err: error, correlation_id: correlationId, code: error.code, details: error.details },
        'app error'
      );
      reply
        .status(error.httpStatus)
        .send({ code: error.code, message: error.message, details: error.details });
      return;
    }

    if (error.statusCode === 413 || error.code === 'FST_REQ_FILE_TOO_LARGE') {
      request.log.warn({ correlation_id: correlationId }, 'upload too large');
      reply.status(413).send({ code: 'UPLOAD_TOO_LARGE', message: 'arquivo excede limite' });
      return;
    }

    request.log.error({ err: error, correlation_id: correlationId }, 'unhandled error');
    // `.type('application/json')` explícito: garante o serializador JSON mesmo que um
    // content-type residual (ex.: text/event-stream herdado de um proxy) esteja no reply,
    // evitando FST_ERR_REP_INVALID_PAYLOAD_TYPE ao enviar o objeto de erro.
    reply
      .status(error.statusCode ?? 500)
      .type('application/json')
      .send({ code: 'INTERNAL_ERROR', message: 'erro interno' });
  });
}
