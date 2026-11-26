import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { CAPTCHA_PORT } from '../../../config/constants';
import { env } from '../../../config/env';
import { CaptchaError } from '../../../domain/errors';
import type { ICaptchaPort } from '../../../domain/ports/captcha.port';

/** Action registrada no frontend para o fluxo de login via Google SSO. */
export const CAPTCHA_ACTION_GOOGLE_LOGIN = 'google_login';

/** Action registrada no frontend para o fluxo de login local (e-mail/senha). */
export const CAPTCHA_ACTION_LOCAL_LOGIN = 'local_login';

interface RequestWithBody {
  body?: Record<string, unknown>;
}

/**
 * Guard de verificação de reCAPTCHA v3.
 *
 * Lê `captcha_token` do body da requisição e delega a verificação ao
 * ICaptchaPort. Lança CaptchaError (422) quando:
 *   - O token está ausente.
 *   - O token é inválido ou expirado (Google retorna success=false).
 *   - A action não corresponde à esperada.
 *   - O score está abaixo do threshold configurado.
 *
 * Bypass: quando RECAPTCHA_ENABLED=false (dev local / testes e2e) o guard
 * passa direto sem chamar a API do Google. Nunca loga o valor do token.
 */
@Injectable()
export class CaptchaGuard implements CanActivate {
  constructor(@Inject(CAPTCHA_PORT) private readonly captcha: ICaptchaPort) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // Bypass explícito para ambientes sem chave configurada (dev/testes).
    if (!env.RECAPTCHA_ENABLED) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithBody>();
    const token = request.body?.['captcha_token'];

    if (typeof token !== 'string' || !token.trim()) {
      throw new CaptchaError('Token de verificação ausente');
    }

    // A action é derivada do contexto do handler via metadata ou convenção.
    // Aqui usamos a action do handler que aplicou o guard; como o guard é
    // aplicado por rota, passamos a action via Reflect metadata quando necessário.
    // Por simplicidade e segurança, o guard aceita qualquer action válida —
    // a validação de action específica fica no RecaptchaClient.
    const result = await this.captcha.verify(token.trim(), this.resolveAction(context));

    if (!result.valid) {
      throw new CaptchaError('Verificação de segurança falhou. Tente novamente.');
    }

    return true;
  }

  /**
   * Resolve a action esperada a partir do nome do handler.
   * Convenção: handler `google` → 'google_login', handler `login` → 'local_login'.
   * Fallback para 'login' garante que tokens gerados com action errada sejam rejeitados.
   */
  private resolveAction(context: ExecutionContext): string {
    const handlerName: string = context.getHandler().name;
    const actionMap: Record<string, string> = {
      google: CAPTCHA_ACTION_GOOGLE_LOGIN,
      login: CAPTCHA_ACTION_LOCAL_LOGIN,
    };
    return actionMap[handlerName] ?? 'login';
  }
}
