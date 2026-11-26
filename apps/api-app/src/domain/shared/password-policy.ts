/**
 * Política de força mínima de senha — lado servidor.
 *
 * ⚠️ ESPELHO de `apps/web/src/lib/password-strength.ts`. A regra é a mesma
 * (≥8 chars + 1 maiúscula + 1 número) e as duas precisam mudar juntas: se
 * divergirem, a pessoa passa numa tela e falha na outra — no aceite de convite
 * ou ao trocar a senha depois.
 *
 * Não há pacote compartilhado de regra de domínio entre `apps/web` e
 * `apps/api-app`, então a sincronia é DETECTÁVEL, não automática: as duas suítes
 * carregam os mesmos casos de borda. Ao alterar aqui, alterar lá.
 *
 * Esta é a barreira real — a validação do front é conveniência, e um cliente
 * fabricado não passa por ela.
 */

export type PasswordError = 'too_short' | 'no_uppercase' | 'no_number';

export interface PasswordValidationResult {
  valid: boolean;
  errors: PasswordError[];
}

const UPPER_RE = /[A-Z]/;
const DIGIT_RE = /[0-9]/;
const MIN_LEN = 8;

export function validatePassword(value: string): PasswordValidationResult {
  const errors: PasswordError[] = [];
  if (value.length < MIN_LEN) errors.push('too_short');
  if (!UPPER_RE.test(value)) errors.push('no_uppercase');
  if (!DIGIT_RE.test(value)) errors.push('no_number');

  return { valid: errors.length === 0, errors };
}
