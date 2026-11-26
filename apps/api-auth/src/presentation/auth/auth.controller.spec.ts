import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// `env` real (config/env.ts) valida vars via Zod e chama process.exit fora do
// runtime. Mockamos só o que o controller lê (cookies/rate-limit). vi.mock é
// içado acima dos imports.
vi.mock('../../config/env', () => ({
  env: {
    COOKIE_SECURE: false,
    COOKIE_DOMAIN: '',
    REFRESH_COOKIE_PATH: '/auth',
    REFRESH_TOKEN_TTL: 604800,
    AUTH_RATE_LIMIT_TTL: 60,
    AUTH_RATE_LIMIT_MAX: 10,
    // reCAPTCHA — desligado nos testes unitários do controller (guard é testado
    // separadamente em captcha.guard.spec.ts).
    RECAPTCHA_ENABLED: false,
    RECAPTCHA_SECRET_KEY: '',
    RECAPTCHA_SCORE_THRESHOLD: 0.5,
  },
}));

import type { Request, Response } from 'express';
import type { LoginGoogleUseCase } from '../../application/auth/login-google.usecase';
import type { LoginLocalUseCase } from '../../application/auth/login-local.usecase';
import type { LogoutUseCase } from '../../application/auth/logout.usecase';
import type { RefreshTokenUseCase } from '../../application/auth/refresh-token.usecase';
import type { AppUser } from '../../domain/ports/app-provision.port';
import { InvalidAccessTokenError, TokenRefreshError, ValidationError } from '../../domain/errors';
import type { JwtTokenService } from '../../infrastructure/token/jwt-token.service';
import { env } from '../../config/env';
import { AuthController } from './auth.controller';

const USER: AppUser = {
  id: 'user-1',
  email: 'alice@customer.com',
  name: 'Alice',
  appRole: 'customer-member',
  tenantId: 'tenant-1',
  status: 'active',
};

const REFRESH = { familyId: 'fam-1', secret: 'sec-1' };

function makeRes() {
  const cookie = vi.fn();
  const clearCookie = vi.fn();
  return { cookie, clearCookie } as unknown as Response & {
    cookie: ReturnType<typeof vi.fn>;
    clearCookie: ReturnType<typeof vi.fn>;
  };
}

function makeReq(cookies: Record<string, string> = {}) {
  return { cookies } as unknown as Request;
}

/**
 * Verifica clearCookie host-only (objeto de opções SEM `domain`). Vive no escopo do
 * módulo, e não dentro do `describe` que a usa, por `typescript:S7721` — a função não
 * captura nada do escopo do bloco.
 */
function hostOnlyClear(res: ReturnType<typeof makeRes>, name: string, path: string) {
  return res.clearCookie.mock.calls.find(
    (c) => c[0] === name && c[1]?.path === path && c[1]?.domain === undefined,
  );
}

function makeController() {
  const loginLocal = { execute: vi.fn() } as unknown as LoginLocalUseCase & {
    execute: ReturnType<typeof vi.fn>;
  };
  const loginGoogle = { execute: vi.fn() } as unknown as LoginGoogleUseCase & {
    execute: ReturnType<typeof vi.fn>;
  };
  const refreshToken = { execute: vi.fn() } as unknown as RefreshTokenUseCase & {
    execute: ReturnType<typeof vi.fn>;
  };
  const logoutUseCase = { execute: vi.fn() } as unknown as LogoutUseCase & {
    execute: ReturnType<typeof vi.fn>;
  };
  const jwt = { verifyAccessToken: vi.fn() } as unknown as JwtTokenService & {
    verifyAccessToken: ReturnType<typeof vi.fn>;
  };
  const controller = new AuthController(
    loginLocal,
    loginGoogle,
    refreshToken,
    logoutUseCase,
    jwt,
  );
  return { controller, loginLocal, loginGoogle, refreshToken, logoutUseCase, jwt };
}

/** Extrai a chamada de res.cookie por nome de cookie. */
function cookieCall(res: ReturnType<typeof makeRes>, name: string) {
  return res.cookie.mock.calls.find((c) => c[0] === name);
}

describe('AuthController', () => {
  let ctx: ReturnType<typeof makeController>;

  beforeEach(() => {
    ctx = makeController();
  });

  describe('POST /auth/login', () => {
    it('inclui featureFlags (camelCase, plano) quando o user tem flags resolvidas', async () => {
      ctx.loginLocal.execute.mockResolvedValue({
        accessToken: 'at-1',
        expiresIn: 900,
        refresh: REFRESH,
        user: { ...USER, featureFlags: { quali: true, beta: false } },
      });

      const body = await ctx.controller.login(
        { email: 'alice@customer.com', password: 's3cret' },
        undefined,
        makeRes(),
      );

      expect(body.user.featureFlags).toEqual({ quali: true, beta: false });
      expect(body.user).not.toHaveProperty('feature_flags');
      expect(body.user).not.toHaveProperty('feature_flags_by_customer');
      expect(body.user).not.toHaveProperty('featureFlagsByCustomer');
    });

    it('devolve o tenantTools do user no corpo do login', async () => {
      const tenantTools = { personas_sinteticas: false, workspaces: true, ai_squad: true };
      ctx.loginLocal.execute.mockResolvedValue({
        accessToken: 'at-1',
        expiresIn: 900,
        refresh: REFRESH,
        user: { ...USER, tenantTools },
      });

      const body = await ctx.controller.login(
        { email: 'alice@customer.com', password: 's3cret' },
        undefined,
        makeRes(),
      );

      expect(body.user.tenantTools).toEqual(tenantTools);
    });

    it('propaga o cliente selecionado (x-customer-id) como tenantId ao use-case', async () => {
      ctx.loginLocal.execute.mockResolvedValue({
        accessToken: 'at-1',
        expiresIn: 900,
        refresh: REFRESH,
        user: { ...USER, appRole: 'mjv-admin', featureFlags: { quali: true } },
      });

      const body = await ctx.controller.login(
        { email: 'alice@customer.com', password: 's3cret' },
        'cust-1',
        makeRes(),
      );

      expect(ctx.loginLocal.execute).toHaveBeenCalledWith({
        email: 'alice@customer.com',
        password: 's3cret',
        tenantId: 'cust-1',
      });
      expect(body.user.featureFlags).toEqual({ quali: true });
    });

    it('omite as feature flags quando o user não as tem', async () => {
      ctx.loginLocal.execute.mockResolvedValue({
        accessToken: 'at-1',
        expiresIn: 900,
        refresh: REFRESH,
        user: USER,
      });

      const body = await ctx.controller.login(
        { email: 'alice@customer.com', password: 's3cret' },
        undefined,
        makeRes(),
      );

      expect(body.user).not.toHaveProperty('featureFlags');
      expect(body.user).not.toHaveProperty('feature_flags');
      expect(body.user).not.toHaveProperty('feature_flags_by_customer');
    });

    it('responde 200 com body camelCase e seta cookies aira_rt/aira_csrf', async () => {
      ctx.loginLocal.execute.mockResolvedValue({
        accessToken: 'at-1',
        expiresIn: 900,
        refresh: REFRESH,
        user: USER,
      });
      const res = makeRes();

      const body = await ctx.controller.login(
        { email: 'alice@customer.com', password: 's3cret' },
        undefined,
        res,
      );

      expect(ctx.loginLocal.execute).toHaveBeenCalledWith({
        email: 'alice@customer.com',
        password: 's3cret',
        tenantId: undefined,
      });
      expect(body).toEqual({ access_token: 'at-1', expires_in: 900, user: USER });

      const rt = cookieCall(res, 'aira_rt');
      const csrf = cookieCall(res, 'aira_csrf');
      expect(rt?.[1]).toBe('fam-1.sec-1');
      expect(rt?.[2]).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/auth' });
      // CSRF legível pela SPA (Path=/) — refresh HttpOnly restrito a /auth.
      expect(csrf?.[2]).toMatchObject({ httpOnly: false, sameSite: 'lax', path: '/' });
      // valor do csrf é aleatório (hex 64 chars), nunca o secret
      expect(csrf?.[1]).toMatch(/^[0-9a-f]{64}$/);
    });

    it('rejeita e-mail malformado com 422 antes de chamar o use-case', async () => {
      const res = makeRes();
      await expect(
        ctx.controller.login({ email: 'nao-email', password: 'x' }, undefined, res),
      ).rejects.toBeInstanceOf(ValidationError);
      expect(ctx.loginLocal.execute).not.toHaveBeenCalled();
    });

    it('rejeita senha ausente com 422', async () => {
      const res = makeRes();
      await expect(
        ctx.controller.login({ email: 'alice@customer.com' }, undefined, res),
      ).rejects.toBeInstanceOf(ValidationError);
      expect(ctx.loginLocal.execute).not.toHaveBeenCalled();
    });

    // ── Validação de e-mail: comportamento e CUSTO ────────────────────────────
    // A validação foi trocada de regex por varredura linear porque a regex antiga
    // (`/^[^\s@]+@[^\s@]+\.[^\s@]+$/`) tinha backtracking quadrático numa rota
    // pública. Os casos abaixo fixam as duas coisas que não podem mudar: o que é
    // aceito/rejeitado, e que entrada grande não vira tempo de CPU.
    it.each([
      ['nao-email', 'sem @'],
      ['a@b', 'domínio sem ponto'],
      ['@b.com', 'sem parte local'],
      ['a b@c.com', 'espaço no meio'],
      ['a@@b.com', 'dois @'],
      ['a@.com', 'ponto logo após o @'],
      ['a@b.', 'ponto no fim do domínio'],
      // Espaço no INÍCIO/FIM não entra aqui de propósito: o controller faz `trim()`
      // antes de validar, então ` alice@customer.com ` é aceito — era assim antes da
      // troca da regex e continua sendo. O espaço que importa é o do MEIO, acima.
    ])('rejeita %s com 422 (%s) e não chama o use-case', async (email) => {
      const res = makeRes();
      await expect(
        ctx.controller.login({ email, password: 'x' }, undefined, res),
      ).rejects.toBeInstanceOf(ValidationError);
      expect(ctx.loginLocal.execute).not.toHaveBeenCalled();
    });

    it.each([['alice@customer.com'], ['a@b.co'], ['nome.sobrenome@sub.dominio.com.br']])(
      'aceita %s e chega ao use-case',
      async (email) => {
        ctx.loginLocal.execute.mockResolvedValue({
          accessToken: 'at-1',
          expiresIn: 900,
          refresh: REFRESH,
          user: USER,
        });

        await ctx.controller.login({ email, password: 's3cret' }, undefined, makeRes());

        expect(ctx.loginLocal.execute).toHaveBeenCalledWith({
          email,
          password: 's3cret',
          tenantId: undefined,
        });
      },
    );

    it('rejeita e-mail acima de 254 caracteres antes de chamar o use-case', async () => {
      const longo = `${'a'.repeat(250)}@b.com`;
      const res = makeRes();
      await expect(
        ctx.controller.login({ email: longo, password: 'x' }, undefined, res),
      ).rejects.toBeInstanceOf(ValidationError);
      expect(ctx.loginLocal.execute).not.toHaveBeenCalled();
    });

    it('rejeita entrada de ataque de 32 KB em menos de 5 ms', async () => {
      // Entrada construída para NÃO casar: o espaço final força o motor a tentar
      // todas as posições de ponto antes de desistir. Com a regex anterior este
      // input custava 979,90 ms (medido no Node 24.15).
      const ataque = `a@${'b.'.repeat(16000)} `;
      expect(ataque.length).toBeGreaterThan(32000);

      const res = makeRes();
      const inicio = process.hrtime.bigint();
      await expect(
        ctx.controller.login({ email: ataque, password: 'x' }, undefined, res),
      ).rejects.toBeInstanceOf(ValidationError);
      const ms = Number(process.hrtime.bigint() - inicio) / 1e6;

      expect(ms).toBeLessThan(5);
      expect(ctx.loginLocal.execute).not.toHaveBeenCalled();
    });
  });

  describe('POST /auth/google', () => {
    it('aceita id_token, responde 200 e seta cookies', async () => {
      ctx.loginGoogle.execute.mockResolvedValue({
        accessToken: 'at-g',
        expiresIn: 900,
        refresh: REFRESH,
        user: USER,
      });
      const res = makeRes();

      const body = await ctx.controller.google({ id_token: 'google-jwt' }, undefined, res);

      expect(ctx.loginGoogle.execute).toHaveBeenCalledWith({ idToken: 'google-jwt', tenantId: undefined });
      expect(body).toEqual({ access_token: 'at-g', expires_in: 900, user: USER });
      expect(cookieCall(res, 'aira_rt')?.[1]).toBe('fam-1.sec-1');
      expect(cookieCall(res, 'aira_csrf')).toBeDefined();
    });

    it('aceita idToken (camelCase) e propaga x-customer-id', async () => {
      ctx.loginGoogle.execute.mockResolvedValue({
        accessToken: 'at-g',
        expiresIn: 900,
        refresh: REFRESH,
        user: USER,
      });
      await ctx.controller.google({ idToken: 'google-jwt' }, 'cust-7', makeRes());
      expect(ctx.loginGoogle.execute).toHaveBeenCalledWith({ idToken: 'google-jwt', tenantId: 'cust-7' });
    });

    it('devolve o tenantTools do user no corpo do login Google', async () => {
      const tenantTools = { personas_sinteticas: true, workspaces: true, ai_squad: false };
      ctx.loginGoogle.execute.mockResolvedValue({
        accessToken: 'at-g',
        expiresIn: 900,
        refresh: REFRESH,
        user: { ...USER, tenantTools },
      });

      const body = await ctx.controller.google({ id_token: 'google-jwt' }, 'cust-7', makeRes());

      expect(body.user.tenantTools).toEqual(tenantTools);
    });

    it('rejeita corpo sem token com 422', async () => {
      await expect(ctx.controller.google({}, undefined, makeRes())).rejects.toBeInstanceOf(
        ValidationError,
      );
      expect(ctx.loginGoogle.execute).not.toHaveBeenCalled();
    });
  });

  describe('POST /auth/refresh', () => {
    it('rotaciona e re-seta cookies quando o cookie aira_rt é válido', async () => {
      ctx.refreshToken.execute.mockResolvedValue({
        accessToken: 'at-r',
        expiresIn: 900,
        refresh: { familyId: 'fam-1', secret: 'sec-2' },
        user: USER,
      });
      const res = makeRes();

      const body = await ctx.controller.refresh(makeReq({ aira_rt: 'fam-1.sec-1' }), undefined, res);

      expect(ctx.refreshToken.execute).toHaveBeenCalledWith({
        familyId: 'fam-1',
        secret: 'sec-1',
        tenantId: undefined,
      });
      expect(body).toEqual({ access_token: 'at-r', expires_in: 900, user: USER });
      expect(cookieCall(res, 'aira_rt')?.[1]).toBe('fam-1.sec-2');
      expect(cookieCall(res, 'aira_csrf')).toBeDefined();
    });

    it('espelha o featureFlags (camelCase, plano) do user rebuscado no corpo do refresh', async () => {
      ctx.refreshToken.execute.mockResolvedValue({
        accessToken: 'at-r',
        expiresIn: 900,
        refresh: { familyId: 'fam-1', secret: 'sec-2' },
        user: { ...USER, featureFlags: { quali: true } },
      });

      const body = await ctx.controller.refresh(makeReq({ aira_rt: 'fam-1.sec-1' }), undefined, makeRes());

      expect(body.user?.featureFlags).toEqual({ quali: true });
      expect(body.user).not.toHaveProperty('feature_flags');
    });

    it('devolve o tenantTools do user rebuscado no corpo do refresh', async () => {
      const tenantTools = { personas_sinteticas: true, workspaces: false, ai_squad: false };
      ctx.refreshToken.execute.mockResolvedValue({
        accessToken: 'at-r',
        expiresIn: 900,
        refresh: { familyId: 'fam-1', secret: 'sec-2' },
        user: { ...USER, tenantTools },
      });

      const body = await ctx.controller.refresh(makeReq({ aira_rt: 'fam-1.sec-1' }), undefined, makeRes());

      expect(body.user?.tenantTools).toEqual(tenantTools);
    });

    it('propaga o cliente selecionado (x-customer-id) como tenantId ao refresh', async () => {
      ctx.refreshToken.execute.mockResolvedValue({
        accessToken: 'at-r',
        expiresIn: 900,
        refresh: { familyId: 'fam-1', secret: 'sec-2' },
        user: { ...USER, appRole: 'mjv-member', featureFlags: { workspaces: true } },
      });

      const body = await ctx.controller.refresh(makeReq({ aira_rt: 'fam-1.sec-1' }), 'cust-9', makeRes());

      expect(ctx.refreshToken.execute).toHaveBeenCalledWith({
        familyId: 'fam-1',
        secret: 'sec-1',
        tenantId: 'cust-9',
      });
      expect(body.user.featureFlags).toEqual({ workspaces: true });
    });

    it('divide o secret no primeiro ponto (secret pode conter pontos)', async () => {
      ctx.refreshToken.execute.mockResolvedValue({
        accessToken: 'at-r',
        expiresIn: 900,
        refresh: REFRESH,
        user: USER,
      });
      await ctx.controller.refresh(makeReq({ aira_rt: 'fam-1.a.b.c' }), undefined, makeRes());
      expect(ctx.refreshToken.execute).toHaveBeenCalledWith({
        familyId: 'fam-1',
        secret: 'a.b.c',
        tenantId: undefined,
      });
    });

    it('lança 401 (TokenRefreshError) quando o cookie está ausente', async () => {
      await expect(ctx.controller.refresh(makeReq({}), undefined, makeRes())).rejects.toBeInstanceOf(
        TokenRefreshError,
      );
      expect(ctx.refreshToken.execute).not.toHaveBeenCalled();
    });

    it('lança 401 quando o cookie é malformado (sem ponto)', async () => {
      await expect(
        ctx.controller.refresh(makeReq({ aira_rt: 'semponto' }), undefined, makeRes()),
      ).rejects.toBeInstanceOf(TokenRefreshError);
      expect(ctx.refreshToken.execute).not.toHaveBeenCalled();
    });
  });

  describe('POST /auth/logout', () => {
    it('revoga a família do cookie e limpa ambos os cookies', async () => {
      ctx.logoutUseCase.execute.mockResolvedValue(undefined);
      const res = makeRes();

      await ctx.controller.logout(makeReq({ aira_rt: 'fam-9.sec' }), res);

      expect(ctx.logoutUseCase.execute).toHaveBeenCalledWith({ familyId: 'fam-9' });
      expect(res.clearCookie).toHaveBeenCalledWith('aira_rt', expect.objectContaining({ path: '/auth' }));
      expect(res.clearCookie).toHaveBeenCalledWith('aira_csrf', expect.objectContaining({ path: '/' }));
    });

    it('é idempotente sem cookie: familyId undefined e ainda limpa cookies', async () => {
      ctx.logoutUseCase.execute.mockResolvedValue(undefined);
      const res = makeRes();

      await ctx.controller.logout(makeReq({}), res);

      expect(ctx.logoutUseCase.execute).toHaveBeenCalledWith({ familyId: undefined });
      expect(res.clearCookie).toHaveBeenCalledTimes(2);
    });
  });

  // Regressão CSRF_INVALID: após COOKIE_DOMAIN passar de vazio (host-only) para
  // domain-scoped, sobravam dois `aira_csrf`. As respostas de auth devem expirar
  // as variantes HOST-ONLY (clearCookie SEM domain) p/ o browser purgá-las.
  describe('expulsão de cookies host-only legados (COOKIE_DOMAIN setado)', () => {
    beforeEach(() => {
      env.COOKIE_DOMAIN = 'mjvmobile.com.br';
    });
    afterEach(() => {
      env.COOKIE_DOMAIN = '';
    });

    it('login Google expira o aira_csrf host-only e seta o domain-scoped', async () => {
      ctx.loginGoogle.execute.mockResolvedValue({
        accessToken: 'at-g',
        expiresIn: 900,
        refresh: REFRESH,
        user: USER,
      });
      const res = makeRes();

      await ctx.controller.google({ id_token: 'google-jwt' }, undefined, res);

      // host-only purgado (sem domain), nos paths legados
      expect(hostOnlyClear(res, 'aira_csrf', '/')).toBeDefined();
      expect(hostOnlyClear(res, 'aira_rt', '/auth')).toBeDefined();
      // o novo aira_csrf é domain-scoped
      expect(cookieCall(res, 'aira_csrf')?.[2]).toMatchObject({ domain: 'mjvmobile.com.br' });
    });

    it('logout limpa o domain-scoped e também expira os host-only legados', async () => {
      ctx.logoutUseCase.execute.mockResolvedValue(undefined);
      const res = makeRes();

      await ctx.controller.logout(makeReq({ aira_rt: 'fam-9.sec' }), res);

      expect(hostOnlyClear(res, 'aira_csrf', '/')).toBeDefined();
      expect(hostOnlyClear(res, 'aira_rt', '/auth')).toBeDefined();
    });
  });

  describe('GET /auth/me', () => {
    it('decodifica o Bearer token e retorna o perfil com roles de realm_access', () => {
      ctx.jwt.verifyAccessToken.mockReturnValue({
        sub: 'user-1',
        email: 'alice@customer.com',
        name: 'Alice',
        tenant_id: 'tenant-1',
        realm_access: { roles: ['customer-member'] },
      });

      const result = ctx.controller.me('Bearer good-token');

      expect(ctx.jwt.verifyAccessToken).toHaveBeenCalledWith('good-token');
      expect(result).toEqual({
        sub: 'user-1',
        email: 'alice@customer.com',
        name: 'Alice',
        roles: ['customer-member'],
        tenant_id: 'tenant-1',
      });
    });

    it('lança 401 quando o header Authorization está ausente', () => {
      // Sem argumento, e não `me(undefined)`: o parâmetro é opcional e passar
      // `undefined` explicitamente é `typescript:S4623`. O caso testado é o mesmo —
      // requisição sem header Authorization.
      expect(() => ctx.controller.me()).toThrow(InvalidAccessTokenError);
      expect(ctx.jwt.verifyAccessToken).not.toHaveBeenCalled();
    });

    it('lança 401 quando o esquema não é Bearer', () => {
      expect(() => ctx.controller.me('Basic abc')).toThrow(InvalidAccessTokenError);
      expect(ctx.jwt.verifyAccessToken).not.toHaveBeenCalled();
    });

    it('propaga 401 quando o token é inválido (verify lança)', () => {
      ctx.jwt.verifyAccessToken.mockImplementation(() => {
        throw new InvalidAccessTokenError('Access token inválido ou expirado');
      });
      expect(() => ctx.controller.me('Bearer bad')).toThrow(InvalidAccessTokenError);
    });
  });
});
