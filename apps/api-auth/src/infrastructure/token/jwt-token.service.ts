import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { env } from '../../config/env';
import { InvalidAccessTokenError } from '../../domain/errors';

/**
 * Claims do access token RS256 emitido pela api-auth (Authorization Server).
 * Formato mimetiza o Keycloak (`realm_access.roles`, `azp`) para reuso do
 * `extractNativeRoles`/`deriveAuthHeaders` e da allowlist no api-gateway (D1).
 * Ver `.specs/features/auth-jwt-rs256/design.md` § "Access token claims".
 */
export interface AccessTokenClaims {
  /** = JWT_ISSUER (api-auth) */
  iss: string;
  /** user.id (UUID api-app) */
  sub: string;
  /** = JWT_AUDIENCE */
  aud: string;
  /** já na allowlist de azp do gateway */
  azp: 'aira-auth';
  email: string;
  name: string;
  /** gateway → x-tenant-id */
  tenant_id: string;
  /** gateway extractNativeRoles → x-app-roles */
  realm_access: { roles: string[] };
  /** epoch (s); preenchido pela assinatura */
  iat: number;
  /** epoch (s) = iat + ACCESS_TOKEN_TTL; preenchido pela assinatura */
  exp: number;
}

/** Claims fornecidos por quem emite o token (iat/exp/iss/aud são da assinatura). */
export type AccessTokenInput = Omit<AccessTokenClaims, 'iss' | 'aud' | 'iat' | 'exp'>;

/**
 * Configuração injetável do serviço. Permite testar com um par de chaves de
 * teste sem depender de variáveis de ambiente reais (env é um Proxy lazy).
 */
export interface JwtTokenConfig {
  privateKey: string;
  publicKey: string;
  issuer: string;
  audience: string;
  /** TTL do access token, em segundos */
  accessTokenTtl: number;
}

/**
 * Conta de demonstração do totem da Febraban Tech. Exceção deliberadamente
 * HARDCODED — ver `.specs/features/auth-sessao-longa-por-usuario/spec.md` e
 * D-LONGSESS-01: é uma conta, um evento, uma data, então trocar o e-mail ou
 * remover a exceção passa por deploy (trade-off aceito em vez de allowlist em
 * env). ⚠ E-mail errado aqui torna a exceção INERTE, sem erro nenhum.
 */
const DEMO_EMAIL = 'demo@febraban2026.com.br';

/** TTL do access token da conta de demo: 1 dia (o global é `ACCESS_TOKEN_TTL`, 900s). */
const DEMO_ACCESS_TOKEN_TTL = 86400;

/**
 * TTL do access token de `email`: o longo para a conta de demo, `defaultTtl`
 * para todos os demais.
 *
 * `defaultTtl` entra por PARÂMETRO em vez de ler `env.ACCESS_TOKEN_TTL` aqui: o
 * {@link JwtTokenService} recebe `JwtTokenConfig` injetável justamente para ser
 * testável sem variáveis de ambiente reais, e ler o Proxy lazy por dentro
 * furaria isso.
 *
 * A comparação normaliza os dois lados (`trim`/`toLowerCase`) e deve receber o
 * e-mail CANÔNICO (o do `AppUser` vindo da api-app), nunca o digitado no corpo
 * da requisição — o controller só faz `trim()` no login, sem `lowercase`.
 *
 * ⚠ O access token do demo vive 1 dia e o api-gateway o valida OFFLINE (PEM
 * estática, sem introspection): logout ou desativação revogam a família de
 * refresh, mas o access já emitido segue aceito até o `exp`. Risco aceito para
 * uma conta de demo — e a razão de NÃO subir o `ACCESS_TOKEN_TTL` global.
 */
export function accessTokenTtlFor(email: string, defaultTtl: number): number {
  return email.trim().toLowerCase() === DEMO_EMAIL ? DEMO_ACCESS_TOKEN_TTL : defaultTtl;
}

@Injectable()
export class JwtTokenService {
  private readonly jwt: JwtService;

  /**
   * Por padrão lê a config do `env`. Em testes, passe um `JwtTokenConfig`
   * explícito (par RS256 gerado no spec) — assim o serviço é testável sem
   * variáveis de ambiente reais nem PEM commitado.
   */
  constructor(private readonly config: JwtTokenConfig = defaultConfigFromEnv()) {
    this.jwt = new JwtService({
      privateKey: config.privateKey,
      publicKey: config.publicKey,
      signOptions: { algorithm: 'RS256' },
      verifyOptions: { algorithms: ['RS256'] },
    });
  }

  /**
   * Assina um access token RS256 com os claims do design. O TTL sai de
   * {@link accessTokenTtlFor} — a conta de demo do totem recebe 1 dia; todas as
   * demais, o `accessTokenTtl` da config.
   */
  signAccessToken(claims: AccessTokenInput): string {
    return this.jwt.sign(claims, {
      expiresIn: accessTokenTtlFor(claims.email, this.config.accessTokenTtl),
      issuer: this.config.issuer,
      audience: this.config.audience,
    });
  }

  /**
   * Verifica assinatura (RS256), `exp`, `issuer` e `audience`. Retorna os
   * claims tipados ou lança `InvalidAccessTokenError` (401) em token
   * inválido/expirado. Nunca loga o token nem as chaves.
   */
  verifyAccessToken(token: string): AccessTokenClaims {
    try {
      return this.jwt.verify<AccessTokenClaims>(token, {
        algorithms: ['RS256'],
        issuer: this.config.issuer,
        audience: this.config.audience,
      });
    } catch {
      throw new InvalidAccessTokenError('Access token inválido ou expirado');
    }
  }
}

function defaultConfigFromEnv(): JwtTokenConfig {
  return {
    privateKey: env.JWT_PRIVATE_KEY,
    publicKey: env.JWT_PUBLIC_KEY,
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
    accessTokenTtl: env.ACCESS_TOKEN_TTL,
  };
}
