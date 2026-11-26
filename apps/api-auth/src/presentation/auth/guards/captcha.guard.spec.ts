import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import { CaptchaError } from '../../../domain/errors';
import type { ICaptchaPort } from '../../../domain/ports/captcha.port';
import { CaptchaGuard } from './captcha.guard';

// Isola o env para controlar RECAPTCHA_ENABLED por describe.
vi.mock('../../../config/env', () => ({
  env: {
    RECAPTCHA_ENABLED: true,
    RECAPTCHA_SECRET_KEY: 'test-secret',
    RECAPTCHA_SCORE_THRESHOLD: 0.5,
  },
}));

import { env } from '../../../config/env';

// ─── helpers ────────────────────────────────────────────────────────────────

function makeContext(body: Record<string, unknown> = {}, handlerName = 'google'): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ body }),
    }),
    getHandler: () => ({ name: handlerName }),
  } as unknown as ExecutionContext;
}

function makePort(result: { valid: boolean; score: number }): ICaptchaPort {
  return { verify: vi.fn().mockResolvedValue(result) };
}

// ─── testes ─────────────────────────────────────────────────────────────────

describe('CaptchaGuard', () => {
  describe('RECAPTCHA_ENABLED = true', () => {
    beforeEach(() => {
      (env as Record<string, unknown>).RECAPTCHA_ENABLED = true;
    });

    it('passa quando o port retorna valid=true', async () => {
      const port = makePort({ valid: true, score: 0.9 });
      const guard = new CaptchaGuard(port);

      const result = await guard.canActivate(
        makeContext({ captcha_token: 'valid-token' }, 'google'),
      );

      expect(result).toBe(true);
      expect(port.verify).toHaveBeenCalledWith('valid-token', 'google_login');
    });

    it('mapeia handler "login" para action "local_login"', async () => {
      const port = makePort({ valid: true, score: 0.8 });
      const guard = new CaptchaGuard(port);

      await guard.canActivate(makeContext({ captcha_token: 'tok' }, 'login'));

      expect(port.verify).toHaveBeenCalledWith('tok', 'local_login');
    });

    it('usa action "login" como fallback para handlers desconhecidos', async () => {
      const port = makePort({ valid: true, score: 0.7 });
      const guard = new CaptchaGuard(port);

      await guard.canActivate(makeContext({ captcha_token: 'tok' }, 'unknownHandler'));

      expect(port.verify).toHaveBeenCalledWith('tok', 'login');
    });

    it('lança CaptchaError quando captcha_token está ausente no body', async () => {
      const port = makePort({ valid: true, score: 1 });
      const guard = new CaptchaGuard(port);

      await expect(guard.canActivate(makeContext({}))).rejects.toBeInstanceOf(CaptchaError);
      expect(port.verify).not.toHaveBeenCalled();
    });

    it('lança CaptchaError quando captcha_token é string vazia', async () => {
      const port = makePort({ valid: true, score: 1 });
      const guard = new CaptchaGuard(port);

      await expect(
        guard.canActivate(makeContext({ captcha_token: '   ' })),
      ).rejects.toBeInstanceOf(CaptchaError);
      expect(port.verify).not.toHaveBeenCalled();
    });

    it('lança CaptchaError quando captcha_token não é string', async () => {
      const port = makePort({ valid: true, score: 1 });
      const guard = new CaptchaGuard(port);

      await expect(
        guard.canActivate(makeContext({ captcha_token: 12345 })),
      ).rejects.toBeInstanceOf(CaptchaError);
    });

    it('lança CaptchaError quando o port retorna valid=false (score baixo)', async () => {
      const port = makePort({ valid: false, score: 0.2 });
      const guard = new CaptchaGuard(port);

      await expect(
        guard.canActivate(makeContext({ captcha_token: 'low-score-token' })),
      ).rejects.toBeInstanceOf(CaptchaError);
      expect(port.verify).toHaveBeenCalledOnce();
    });

    it('lança CaptchaError quando o port retorna valid=false (token inválido)', async () => {
      const port = makePort({ valid: false, score: 0 });
      const guard = new CaptchaGuard(port);

      await expect(
        guard.canActivate(makeContext({ captcha_token: 'bad-token' })),
      ).rejects.toBeInstanceOf(CaptchaError);
    });

    it('faz trim no token antes de passar ao port', async () => {
      const port = makePort({ valid: true, score: 0.9 });
      const guard = new CaptchaGuard(port);

      await guard.canActivate(makeContext({ captcha_token: '  trimmed-token  ' }, 'google'));

      expect(port.verify).toHaveBeenCalledWith('trimmed-token', 'google_login');
    });
  });

  describe('RECAPTCHA_ENABLED = false (bypass)', () => {
    beforeEach(() => {
      (env as Record<string, unknown>).RECAPTCHA_ENABLED = false;
    });

    it('passa sem chamar o port quando RECAPTCHA_ENABLED=false', async () => {
      const port = makePort({ valid: false, score: 0 });
      const guard = new CaptchaGuard(port);

      // Mesmo sem captcha_token no body, deve passar.
      const result = await guard.canActivate(makeContext({}));

      expect(result).toBe(true);
      expect(port.verify).not.toHaveBeenCalled();
    });
  });
});
