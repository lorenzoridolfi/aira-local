import fp from 'fastify-plugin';
import jwt from '@fastify/jwt';
import { env } from '../config/env.js';
import { azpAllowed, isPublicPath, parseAllowlist } from './auth.helpers.js';

/**
 * Plugin que verifica o access token RS256 emitido pela api-auth usando uma
 * chave pública estática (PEM via env) — sem JWKS remoto.
 *
 * Rotas públicas devem opt-out declarando `{ config: { public: true } }` ou `/health`.
 * Todas as demais passam por `fastify.authenticate`.
 *
 * Verificação reforçada: apenas RS256, `iss` igual ao issuer da api-auth e
 * `aud`/`azp` validados contra a allowlist de clients.
 */
export interface AuthenticatedClaims {
  sub: string;
  email?: string;
  tenant_id?: string;
  app_role?: string;
  iss: string;
  aud: string | string[];
  azp?: string;
  realm_access?: { roles: string[] };
  resource_access?: Record<string, { roles: string[] }>;
  exp: number;
  iat: number;
}

declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (request: import('fastify').FastifyRequest) => Promise<void>;
  }
  interface FastifyContextConfig {
    public?: boolean;
  }
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: AuthenticatedClaims;
    user: AuthenticatedClaims;
  }
}

export const authPlugin = fp(async (app) => {
  await app.register(jwt, {
    // Chave pública RS256 estática (PEM) da api-auth — validação offline, sem JWKS.
    // `@fastify/jwt` aceita a PEM pública na forma `{ public }` para verificação.
    secret: { public: env.AUTH_JWT_PUBLIC_KEY },
    // RS256 only + issuer obrigatório igual ao da api-auth.
    // O `aud`/`azp` contra a allowlist de clients é validado via azpAllowed
    // (o token traz `azp:'aira-auth'`, então allowedAud sozinho seria frágil).
    verify: {
      algorithms: ['RS256'],
      allowedIss: env.AUTH_ISSUER,
    },
  });

  app.decorate('authenticate', async (request) => {
    try {
      await request.jwtVerify();
    } catch (err) {
      // fast-jwt rejeita alg fora da allowlist / iss inválido com erros sem
      // statusCode (que o error-handler mapearia para 500). São falhas de
      // autenticação: normaliza para 401.
      const e = err as { statusCode?: number };
      if (typeof e.statusCode !== 'number') {
        e.statusCode = 401;
      }
      throw err;
    }
    if (!azpAllowed(request.user, parseAllowlist(env.KEYCLOAK_AZP_ALLOWLIST))) {
      throw Object.assign(new Error('audiência inválida'), {
        statusCode: 401,
        code: 'INVALID_AUDIENCE',
      });
    }
  });

  app.addHook('onRequest', async (request) => {
    // Rotas que declaram opt-out explícito (ex.: /health, /health/ready).
    if (request.routeOptions.config?.public) return;
    // Isenção por path (centralizada/testável). A URL já vem normalizada pelo
    // rewriteUrl (base-path removido), então `/auth` casa com ou sem prefixo.
    if (isPublicPath(request.url)) return;
    // Sem rota casada (404): NÃO exigir JWT — deixa o 404 fluir em vez de
    // mascarar com um 401 enganoso (este hook global roda também no 404).
    if (request.routeOptions.url === undefined) return;
    await app.authenticate(request);
  });
});
