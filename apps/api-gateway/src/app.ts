import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import httpProxy from '@fastify/http-proxy';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import type { HealthStatus, ReadinessStatus, CheckStatus } from '@aira/shared-types';
import { env } from './config/env.js';
import { TIMEOUTS } from './config/constants.js';
import { registerErrorHandler } from './errors/error-handler.js';
import { authPlugin } from './plugins/auth.js';
import { stripBasePath } from './plugins/auth.helpers.js';
import { correlationIdPlugin } from './plugins/correlation-id.js';
import { tenantContextPlugin } from './plugins/tenant-context.js';
import { blockInternalPlugin } from './plugins/block-internal.js';
import { registerDocumentsUploadRoute } from './routes/documents/upload.route.js';

/** Dependências de readiness (todas críticas: qualquer 'down' ⇒ gateway 'down').  */
const READINESS_UPSTREAMS = ['api-auth', 'api-app', 'api-personas'] as const;
type ReadinessUpstream = (typeof READINESS_UPSTREAMS)[number];

async function checkUpstream(url: string): Promise<HealthStatus['status']> {
  try {
    const res = await fetch(`${url}/health/ready`, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return 'down';
    const body = (await res.json()) as { status?: string };
    return body.status === 'ok' ? 'ok' : 'degraded';
  } catch {
    return 'down';
  }
}


export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    // Normaliza o path ANTES do routing: remove o base-path quando o gateway
    // está atrás de um stage/prefixo (GATEWAY_BASE_PATH). Sem isso, requests
    // como `/api/auth/google` não casam os proxies (404) nem a isenção de
    // `/auth` (401 mascarado). Vazio = no-op.
    rewriteUrl: (req) => stripBasePath(req.url ?? '/', env.GATEWAY_BASE_PATH),
    logger: {
      level: env.LOG_LEVEL,
      formatters: {
        level: (label) => ({ level: label }),
      },
      timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
      base: { service: 'api-gateway' },
    },
    disableRequestLogging: false,
    bodyLimit: env.UPLOAD_MAX_FILE_SIZE_BYTES,
  });

  await app.register(helmet, { global: true });
  // credentials:true habilita cookies cross-site (refresh HttpOnly em /auth/*).
  // ATENÇÃO: com credentials, o browser rejeita `Access-Control-Allow-Origin: *`.
  // Em produção CORS_ORIGIN DEVE ser explícito (ex.: https://app.aira...). O default
  // '*' só serve para dev; nesse caso refletimos a origin da request para manter
  // credentials funcionando sem expor uma allowlist coringa.
  await app.register(cors, {
    origin: env.CORS_ORIGIN === '*' ? true : env.CORS_ORIGIN,
    credentials: true,
  });
  await app.register(rateLimit, {
    global: false,
    max: 100,
    timeWindow: '1 minute',
  });

  await app.register(correlationIdPlugin);
  registerErrorHandler(app);

  // ARP-05: bloqueia /app/internal/* na superfície externa (antes do proxy /app).
  await app.register(blockInternalPlugin);

  if (env.NODE_ENV !== 'test') {
    await app.register(authPlugin);
    await app.register(tenantContextPlugin);
  }

  await app.register(multipart, {
    limits: {
      fileSize: env.UPLOAD_MAX_FILE_SIZE_BYTES,
      files: 1,
      fields: 5,
    },
    attachFieldsToBody: false,
  });

  // Passa o stream binário como request.body sem consumi-lo — reply-from
  // faz pipe direto ao upstream preservando backpressure.
  app.addContentTypeParser('application/octet-stream', (_req, payload, done) => {
    done(null, payload);
  });

  // Liveness puro: reflete só o processo do gateway. SEMPRE 200, sem fetch a upstream.
  app.get(
    '/health',
    { config: { public: true } },
    async (): Promise<HealthStatus> => ({
      service: 'api-gateway',
      status: 'ok',
      timestamp: new Date().toISOString(),
    })
  );

  // Readiness: agrega os 3 upstreams (todos críticos). Qualquer 'down' ⇒ 503.
  app.get(
    '/health/ready',
    { config: { public: true } },
    async (_req, reply): Promise<ReadinessStatus> => {
      const upstreamUrls: Record<ReadinessUpstream, string> = {
        'api-auth': env.API_AUTH_URL,
        'api-app': env.API_APP_URL,
        'api-personas': env.API_PERSONAS_URL,
      };

      const results = await Promise.all(
        READINESS_UPSTREAMS.map(async (name) => {
          const status = await checkUpstream(upstreamUrls[name]);
          // checks é 'ok' | 'down': qualquer não-'ok' (degraded incluso) vira 'down'.
          const check: CheckStatus = status === 'ok' ? 'ok' : 'down';
          return [name, check] as const;
        })
      );

      const checks = Object.fromEntries(results) as Record<ReadinessUpstream, CheckStatus>;
      const allOk = results.every(([, check]) => check === 'ok');

      reply.status(allOk ? 200 : 503);
      return {
        service: 'api-gateway',
        status: allOk ? 'ok' : 'down',
        timestamp: new Date().toISOString(),
        checks,
      };
    }
  );

  await registerDocumentsUploadRoute(app);

  // /auth/* é rota pública — o próprio api-auth emite tokens, sem JWT prévio.
  // O hook do authPlugin ignora URLs que começam com /auth.
  // f
  await app.register(httpProxy, {
    upstream: env.API_AUTH_URL,
    prefix: '/auth',
    rewritePrefix: '/auth',
    http2: false,
    proxyPayloads: false,
    undici: { bodyTimeout: TIMEOUTS.AUTH, headersTimeout: TIMEOUTS.AUTH },
    replyOptions: { onError: (reply) => { reply.status(502).send({ code: 'UPSTREAM_UNAVAILABLE', message: 'serviço indisponível' }); } },
  });

  // Em dev/homolog o API_APP_URL tem path (`https://<gateway>/app`, o ALB
  // encaminha `/app/*` ao api-app). O rewritePrefix precisa carregar esse path:
  // `/documents/events` seco sai do upstream e o reply-from responde 500
  // ("source must be a relative path string"). O proxy `/app` abaixo escapa
  // porque `rewritePrefix: ''` é falsy e o http-proxy cai no pathname do upstream.
  const apiAppBasePath = new URL(env.API_APP_URL).pathname.replace(/\/$/, '');
  await app.register(httpProxy, {
    upstream: env.API_APP_URL,
    prefix: '/app/documents/events',
    rewritePrefix: `${apiAppBasePath}/documents/events`,
    http2: false,
    proxyPayloads: false,
    undici: { bodyTimeout: TIMEOUTS.APP_SSE, headersTimeout: TIMEOUTS.APP_SSE },
    replyOptions: {
      rewriteRequestHeaders: (_req, headers) => ({
        ...headers,
        'x-gateway-token': env.GATEWAY_APP_TOKEN,
      }),
      onError: (reply) => { reply.status(502).send({ code: 'UPSTREAM_UNAVAILABLE', message: 'serviço indisponível' }); },
    },
  });

  await app.register(httpProxy, {
    upstream: env.API_APP_URL,
    prefix: '/app',
    rewritePrefix: '',
    http2: false,
    proxyPayloads: true,
    undici: { bodyTimeout: TIMEOUTS.APP, headersTimeout: TIMEOUTS.APP },
    replyOptions: {
      rewriteRequestHeaders: (_req, headers) => ({
        ...headers,
        'x-gateway-token': env.GATEWAY_APP_TOKEN,
      }),
      onError: (reply) => { reply.status(502).send({ code: 'UPSTREAM_UNAVAILABLE', message: 'serviço indisponível' }); },
    },
  });

  // Socket.IO proxy: o chat WebSocket (namespace /chat) vive no api-app e faz
  // sua própria validação JWT no handshake (WsJwtGuard). O gateway apenas
  // encaminha o upgrade sem injetar x-gateway-token (não é rota /app REST).
  await app.register(httpProxy, {
    upstream: env.API_APP_URL,
    prefix: '/socket.io',
    rewritePrefix: '/socket.io',
    websocket: true,
    http2: false,
    proxyPayloads: false,
    undici: { bodyTimeout: 0, headersTimeout: 0 },
    replyOptions: { onError: (reply) => { reply.status(502).send({ code: 'UPSTREAM_UNAVAILABLE', message: 'serviço indisponível' }); } },
  });

  // Mantém o prefixo /personas no upstream (simétrico ao proxy /auth). Em produção
  // API_PERSONAS_URL aponta para o ALB público (hairpin); o ALB só roteia /personas/* ao
  // serviço. Remover o prefixo (rewritePrefix:'') reenviaria /grupos sem regra no ALB → 404.
  await app.register(httpProxy, {
    upstream: env.API_PERSONAS_URL,
    prefix: '/personas',
    rewritePrefix: '/personas',
    http2: false,
    proxyPayloads: false,
    undici: { bodyTimeout: TIMEOUTS.PERSONAS, headersTimeout: TIMEOUTS.PERSONAS },
    config: { rateLimit: { max: 100, timeWindow: '1 minute' } },
    replyOptions: { onError: (reply) => { reply.status(502).send({ code: 'UPSTREAM_UNAVAILABLE', message: 'serviço indisponível' }); } },
  });

  // Mantém o prefixo /squad no upstream (simétrico ao proxy /personas). O serviço
  // api-ai-squad recebe /squad/* íntegro. Decisão explícita: NÃO acoplar este
  // upstream ao readiness do gateway (fora de READINESS_UPSTREAMS e /health/ready).
  await app.register(httpProxy, {
    upstream: env.API_AI_SQUAD_URL,
    prefix: '/squad',
    rewritePrefix: '/squad',
    http2: false,
    proxyPayloads: false,
    undici: { bodyTimeout: TIMEOUTS.SQUAD_STREAM, headersTimeout: TIMEOUTS.SQUAD },
    config: { rateLimit: { max: 100, timeWindow: '1 minute' } },
    replyOptions: { onError: (reply) => { reply.status(502).send({ code: 'UPSTREAM_UNAVAILABLE', message: 'serviço indisponível' }); } },
  });

  return app;
}
