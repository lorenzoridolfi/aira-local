import { randomBytes } from 'node:crypto';
import {
  Body,
  Controller,
  Headers,
  HttpCode,
  NotImplementedException,
  Post,
  Get,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { CookieOptions, Request, Response } from 'express';
import { LoginGoogleUseCase } from '../../application/auth/login-google.usecase';
import { LoginLocalUseCase } from '../../application/auth/login-local.usecase';
import { LogoutUseCase } from '../../application/auth/logout.usecase';
import { RefreshTokenUseCase } from '../../application/auth/refresh-token.usecase';
import { env } from '../../config/env';
import type { AppUser } from '../../domain/ports/app-provision.port';
import { InvalidAccessTokenError, TokenRefreshError, ValidationError } from '../../domain/errors';
import { JwtTokenService } from '../../infrastructure/token/jwt-token.service';
import { CaptchaGuard } from './guards/captcha.guard';
import { CsrfGuard } from './guards/csrf.guard';

const REFRESH_COOKIE = 'aira_rt';
const CSRF_COOKIE = 'aira_csrf';
// Refresh (HttpOnly) é restrito ao path de auth — só trafega para os endpoints
// de auth. Configurável (env) porque, atrás do gateway com base-path /api, o
// browser chama `/api/auth/refresh` e o Path do cookie precisa acompanhar
// (`/api/auth`), senão o cookie não é enviado no refresh. Default `/auth` (dev).
const REFRESH_COOKIE_PATH = env.REFRESH_COOKIE_PATH;
// CSRF (legível por JS) precisa de Path=/ para a SPA (que roda em /) conseguir lê-lo
// via document.cookie e ecoá-lo no header X-CSRF-Token (double-submit). Com /auth a
// SPA não enxergaria o cookie e o /auth/refresh falharia com CSRF ausente.
const CSRF_COOKIE_PATH = '/';
// Path legado do `aira_rt` na era COOKIE_DOMAIN vazio (default antigo `/auth`),
// antes de o cookie passar a acompanhar o base-path do gateway (`/api/auth`).
const LEGACY_REFRESH_COOKIE_PATH = '/auth';
/**
 * Teto de tamanho do e-mail aceito no login. 254 é o maior endereço válido pela
 * RFC 5321 (o `path` de 256 octetos menos os delimitadores `<` e `>`), então
 * rejeitar acima disso não descarta usuário legítimo nenhum — e faz a validação
 * abaixo custar O(1) para qualquer corpo grande que chegue à rota pública.
 */
const EMAIL_MAX_LENGTH = 254;

/**
 * Validação de e-mail de custo LINEAR.
 *
 * ⚠️ POR QUE NÃO É MAIS UMA REGEX: até 2026-08-04 isto era
 * `/^[^\s@]+@[^\s@]+\.[^\s@]+$/`, aplicado a `body.email` de `POST /auth/login` —
 * requisição NÃO autenticada e sem limite de tamanho. O padrão é ambíguo (`[^\s@]`
 * também casa `.`), e o motor precisa testar cada posição de ponto antes de
 * desistir: custo quadrático. Medido no Node 24.15 com a entrada de ataque
 * `'a@' + 'b.'.repeat(k) + ' '`, construída para não casar:
 *
 *   k=1 000 → 4,20 ms · k=4 000 → 64,74 ms · k=8 000 → 315,39 ms · k=16 000 → 979,90 ms
 *
 * Quase 1 s de CPU do event loop single-threaded por requisição de 32 KB. O
 * `ThrottlerGuard` da rota limita a frequência por origem, mas não o custo unitário.
 *
 * As regras aceitas/rejeitadas são as MESMAS de antes: exatamente um `@`, com pelo
 * menos um caractere antes; domínio com um ponto que não é nem o primeiro nem o
 * último caractere; nenhum espaço em branco. A única diferença observável é o teto
 * de tamanho acima.
 */
function isValidEmail(value: string): boolean {
  if (value.length === 0 || value.length > EMAIL_MAX_LENGTH) return false;
  // `\s` sem quantificador não tem ponto de backtracking: uma varredura, custo linear.
  if (/\s/.test(value)) return false;

  const at = value.indexOf('@');
  if (at <= 0 || at !== value.lastIndexOf('@') || at === value.length - 1) return false;

  const domain = value.slice(at + 1);
  const lastDot = domain.lastIndexOf('.');
  return lastDot > 0 && lastDot < domain.length - 1;
}
/** Mensagem para stubs ainda não reimplementados (fora do escopo de T14). */
const REIMPL_MESSAGE = 'Funcionalidade em reimplementação';

/**
 * Header com o cliente SELECIONADO pelo usuário mjv-* (cross-tenant). Convenção
 * já existente no produto: o front (TenantProvider) envia o `currentTenantId`
 * neste header; o gateway o encaminha intacto e o upstream valida contra os
 * assignments. Distinto de `x-tenant-id` (derivado/sobrescrito pelo gateway a
 * partir do claim `tenant_id`). Usado aqui para resolver as `featureFlags`
 * efetivas do contexto.
 */
const CUSTOMER_ID_HEADER = 'x-customer-id';

/**
 * Resposta pública de login/google/refresh. As feature flags vão num único campo
 * camelCase `featureFlags` (mapa plano efetivo do contexto), herdado do
 * {@link AppUser} e omitido quando indefinido — o JWT permanece inalterado
 * (flags NÃO viram claim).
 */
interface AuthLoginResponse {
  access_token: string;
  expires_in: number;
  user: AppUser;
}

/** Normaliza o header do cliente selecionado (string única, não-vazia) ou `undefined`. */
function selectedCustomerId(raw?: string): string | undefined {
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly loginLocal: LoginLocalUseCase,
    private readonly loginGoogle: LoginGoogleUseCase,
    private readonly refreshToken: RefreshTokenUseCase,
    private readonly logoutUseCase: LogoutUseCase,
    private readonly jwt: JwtTokenService,
  ) {}

  /**
   * Login local por e-mail/senha.
   * Protegido por CaptchaGuard (reCAPTCHA v3) + ThrottlerGuard.
   * O campo `captcha_token` é consumido pelo guard e ignorado pelo handler.
   */
  @Post('login')
  @UseGuards(CaptchaGuard, ThrottlerGuard)
  @Throttle({ default: { limit: env.AUTH_RATE_LIMIT_MAX, ttl: env.AUTH_RATE_LIMIT_TTL * 1000 } })
  @HttpCode(200)
  async login(
    @Body() body: { email?: unknown; password?: unknown; captcha_token?: unknown },
    @Headers(CUSTOMER_ID_HEADER) selectedCustomer: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthLoginResponse> {
    const email = typeof body?.email === 'string' ? body.email.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    if (!isValidEmail(email)) {
      throw new ValidationError('Informe um e-mail válido');
    }
    if (!password) {
      throw new ValidationError('Informe a senha');
    }

    const result = await this.loginLocal.execute({
      email,
      password,
      tenantId: selectedCustomerId(selectedCustomer),
    });
    this.setAuthCookies(res, result.refresh);
    return {
      access_token: result.accessToken,
      expires_in: result.expiresIn,
      user: result.user,
    };
  }

  /**
   * Login via Google ID token. Rota canônica `POST /auth/google`; o alias
   * `POST /auth/google/verify` (legado) aponta ao mesmo handler (SD-2).
   * Aceita `id_token` ou `idToken` no corpo por tolerância.
   * Protegido por CaptchaGuard (reCAPTCHA v3) + ThrottlerGuard.
   * O campo `captcha_token` é consumido pelo guard e ignorado pelo handler.
   */
  @Post(['google', 'google/verify'])
  @UseGuards(CaptchaGuard, ThrottlerGuard)
  @Throttle({ default: { limit: env.AUTH_RATE_LIMIT_MAX, ttl: env.AUTH_RATE_LIMIT_TTL * 1000 } })
  @HttpCode(200)
  async google(
    @Body() body: { id_token?: unknown; idToken?: unknown; captcha_token?: unknown },
    @Headers(CUSTOMER_ID_HEADER) selectedCustomer: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthLoginResponse> {
    const raw = body?.id_token ?? body?.idToken;
    const idToken = typeof raw === 'string' ? raw.trim() : '';
    if (!idToken) {
      throw new ValidationError('Informe o token de identidade do Google');
    }

    const result = await this.loginGoogle.execute({
      idToken,
      tenantId: selectedCustomerId(selectedCustomer),
    });
    this.setAuthCookies(res, result.refresh);
    return {
      access_token: result.accessToken,
      expires_in: result.expiresIn,
      user: result.user,
    };
  }

  /** Rotação do refresh token. Protegido por CSRF double-submit + throttle. */
  @Post('refresh')
  @UseGuards(CsrfGuard, ThrottlerGuard)
  @Throttle({ default: { limit: env.AUTH_RATE_LIMIT_MAX, ttl: env.AUTH_RATE_LIMIT_TTL * 1000 } })
  @HttpCode(200)
  async refresh(
    @Req() req: Request,
    @Headers(CUSTOMER_ID_HEADER) selectedCustomer: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthLoginResponse> {
    const parsed = parseRefreshCookie(req.cookies?.[REFRESH_COOKIE]);
    if (!parsed) {
      throw new TokenRefreshError('Refresh token inválido');
    }

    const result = await this.refreshToken.execute({
      ...parsed,
      tenantId: selectedCustomerId(selectedCustomer),
    });
    this.setAuthCookies(res, result.refresh);
    // Espelha o login: `user` com `featureFlags` único (mapa plano efetivo do
    // cliente selecionado via x-customer-id). O JWT permanece inalterado.
    return {
      access_token: result.accessToken,
      expires_in: result.expiresIn,
      user: result.user,
    };
  }

  /** Logout idempotente: revoga a família (se houver) e limpa os cookies. */
  @Post('logout')
  @UseGuards(CsrfGuard)
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const parsed = parseRefreshCookie(req.cookies?.[REFRESH_COOKIE]);
    await this.logoutUseCase.execute({ familyId: parsed?.familyId });
    this.clearAuthCookies(res);
  }

  /** Decodifica o access token do header Authorization e devolve o perfil. */
  @Get('me')
  me(@Headers('authorization') authorization?: string): {
    sub: string;
    email: string;
    name: string;
    roles: string[];
    tenant_id: string;
  } {
    const token = extractBearer(authorization);
    if (!token) {
      throw new InvalidAccessTokenError('Access token ausente');
    }

    const claims = this.jwt.verifyAccessToken(token);
    return {
      sub: claims.sub,
      email: claims.email,
      name: claims.name,
      roles: claims.realm_access?.roles ?? [],
      tenant_id: claims.tenant_id,
    };
  }

  // --- Stubs fora do escopo de T14 (sem use-case ainda) ---

  @Post('forgot-password')
  forgotPasswordHandler(): never {
    throw new NotImplementedException(REIMPL_MESSAGE);
  }

  @Post('reset-password')
  resetPasswordHandler(): never {
    throw new NotImplementedException(REIMPL_MESSAGE);
  }

  // --- Helpers de cookie (nunca logam valores) ---

  private setAuthCookies(res: Response, refresh: { familyId: string; secret: string }): void {
    // Purga cookies host-only remanescentes da era COOKIE_DOMAIN vazio ANTES de
    // setar os domain-scoped: senão coexistem dois `aira_csrf` (host-only +
    // domain) e o double-submit quebra com CSRF_INVALID — o SPA, num subdomínio
    // distinto, só lê o domain-scoped e o ecoa no header, enquanto o
    // cookie-parser do servidor pega o host-only (1ª ocorrência no header
    // Cookie). Login/Google não passam pelo CsrfGuard, então relogar recupera
    // o usuário travado.
    this.evictLegacyHostOnlyCookies(res);
    res.cookie(
      REFRESH_COOKIE,
      `${refresh.familyId}.${refresh.secret}`,
      this.cookieOptions(true, REFRESH_COOKIE_PATH),
    );
    res.cookie(CSRF_COOKIE, randomBytes(32).toString('hex'), this.cookieOptions(false, CSRF_COOKIE_PATH));
  }

  private clearAuthCookies(res: Response): void {
    res.clearCookie(REFRESH_COOKIE, this.cookieOptions(true, REFRESH_COOKIE_PATH));
    res.clearCookie(CSRF_COOKIE, this.cookieOptions(false, CSRF_COOKIE_PATH));
    this.evictLegacyHostOnlyCookies(res);
  }

  /**
   * Expira as variantes HOST-ONLY (sem atributo `domain`) de `aira_csrf` e
   * `aira_rt` deixadas pela era `COOKIE_DOMAIN` vazio. Só roda quando há
   * `COOKIE_DOMAIN` configurado — em dev/local (domain vazio) os cookies reais
   * SÃO host-only e expulsá-los apagaria os legítimos. `clearCookie` sem
   * `domain` casa exatamente o escopo host-only; cobre o path legado `/auth` do
   * refresh além do path atual.
   */
  private evictLegacyHostOnlyCookies(res: Response): void {
    if (!env.COOKIE_DOMAIN) {
      return;
    }
    res.clearCookie(CSRF_COOKIE, { path: CSRF_COOKIE_PATH });
    res.clearCookie(REFRESH_COOKIE, { path: REFRESH_COOKIE_PATH });
    if (REFRESH_COOKIE_PATH !== LEGACY_REFRESH_COOKIE_PATH) {
      res.clearCookie(REFRESH_COOKIE, { path: LEGACY_REFRESH_COOKIE_PATH });
    }
  }

  private cookieOptions(httpOnly: boolean, path: string): CookieOptions {
    const options: CookieOptions = {
      httpOnly,
      secure: env.COOKIE_SECURE,
      sameSite: 'lax',
      path,
      maxAge: env.REFRESH_TOKEN_TTL * 1000,
    };
    if (env.COOKIE_DOMAIN) {
      options.domain = env.COOKIE_DOMAIN;
    }
    return options;
  }
}

/** Divide o cookie `aira_rt` em `familyId.secret` (1º '.'); null se malformado. */
function parseRefreshCookie(
  raw: string | undefined,
): { familyId: string; secret: string } | null {
  if (!raw) {
    return null;
  }
  const dot = raw.indexOf('.');
  if (dot <= 0 || dot === raw.length - 1) {
    return null;
  }
  return { familyId: raw.slice(0, dot), secret: raw.slice(dot + 1) };
}

/** Extrai o token de `Authorization: Bearer <token>`; null se ausente/malformado. */
function extractBearer(authorization: string | undefined): string | null {
  if (!authorization) {
    return null;
  }
  const [scheme, token] = authorization.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) {
    return null;
  }
  return token;
}
