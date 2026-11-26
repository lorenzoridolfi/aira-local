/** Resultado da verificação de um token de captcha. */
export interface CaptchaVerifyResult {
  /** true quando o token é válido e o score está acima do threshold configurado. */
  valid: boolean;
  /** Score de risco retornado pelo provedor (0.0 = bot, 1.0 = humano). */
  score: number;
}

/**
 * Port de verificação de captcha.
 *
 * Implementado pela infra (RecaptchaClient) e injetado via CAPTCHA_PORT.
 * O guard chama `verify` com o token recebido do cliente e a action esperada;
 * a implementação decide se o par (token, action, score) é aceitável.
 */
export interface ICaptchaPort {
  /**
   * Verifica o token de captcha gerado pelo frontend.
   *
   * @param token  Token gerado pelo cliente (ex.: resultado de grecaptcha.execute).
   * @param action Nome da action registrada no frontend (ex.: 'google_login').
   */
  verify(token: string, action: string): Promise<CaptchaVerifyResult>;
}
