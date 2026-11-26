import { Injectable, Logger } from '@nestjs/common';
import { env } from '../../config/env';
import type { CaptchaVerifyResult, ICaptchaPort } from '../../domain/ports/captcha.port';

/** Resposta da API de verificação do reCAPTCHA v3. */
interface RecaptchaApiResponse {
  success: boolean;
  score: number;
  action: string;
  challenge_ts: string;
  hostname: string;
  'error-codes'?: string[];
}

const RECAPTCHA_VERIFY_URL = 'https://www.google.com/recaptcha/api/siteverify';

/**
 * Implementação do ICaptchaPort usando Google reCAPTCHA v3.
 *
 * Faz um POST server-side para a API do Google com a secret key e o token
 * recebido do cliente. Valida:
 *   - `success`: token reconhecido pelo Google.
 *   - `action`: deve casar com a action esperada (evita reuso cross-action).
 *   - `score`: deve ser >= RECAPTCHA_SCORE_THRESHOLD (default 0.5).
 *
 * O token nunca é logado (dado sensível).
 */
@Injectable()
export class RecaptchaClient implements ICaptchaPort {
  private readonly logger = new Logger(RecaptchaClient.name);

  async verify(token: string, action: string): Promise<CaptchaVerifyResult> {
    const secretKey = env.RECAPTCHA_SECRET_KEY;
    const threshold = env.RECAPTCHA_SCORE_THRESHOLD;

    // Sem secret key configurada o cliente não pode verificar — falha segura.
    if (!secretKey) {
      this.logger.warn('RECAPTCHA_SECRET_KEY não configurada; rejeitando token.');
      return { valid: false, score: 0 };
    }

    let data: RecaptchaApiResponse;

    try {
      const body = new URLSearchParams({ secret: secretKey, response: token });
      const res = await fetch(RECAPTCHA_VERIFY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });

      if (!res.ok) {
        this.logger.warn({ status: res.status }, 'reCAPTCHA API retornou status inesperado');
        return { valid: false, score: 0 };
      }

      data = (await res.json()) as RecaptchaApiResponse;
    } catch (err) {
      // Falha de rede: não logamos o token, apenas o erro genérico.
      this.logger.error({ err }, 'Erro ao contatar a API do reCAPTCHA');
      return { valid: false, score: 0 };
    }

    if (!data.success) {
      this.logger.warn(
        { errorCodes: data['error-codes'] },
        'reCAPTCHA retornou success=false',
      );
      return { valid: false, score: data.score ?? 0 };
    }

    // Valida a action para evitar reuso de tokens gerados em outros contextos.
    if (data.action !== action) {
      this.logger.warn(
        { expected: action, received: data.action },
        'reCAPTCHA action não corresponde',
      );
      return { valid: false, score: data.score };
    }

    const valid = data.score >= threshold;

    if (!valid) {
      this.logger.warn(
        { score: data.score, threshold },
        'reCAPTCHA score abaixo do threshold',
      );
    }

    return { valid, score: data.score };
  }
}
