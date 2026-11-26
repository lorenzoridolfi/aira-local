/**
 * Política de força mínima de senha — fonte única de verdade da regra.
 * Regra: ≥8 chars + 1 maiúscula + 1 número.
 * `strong` adicionalmente requer ≥12 chars OU 1 símbolo.
 *
 * ⚠️ ESPELHADA em `apps/api-app/src/domain/shared/password-policy.ts`, que é a
 * barreira real (um cliente fabricado não passa por esta aqui). As duas precisam
 * mudar juntas: divergindo, a pessoa passa numa tela e falha na outra. O lado
 * servidor não replica `strength` — medidor de força é afordância de UI, não
 * critério de aceitação.
 */

export type PasswordStrength = "weak" | "medium" | "strong";

export type PasswordError = "too_short" | "no_uppercase" | "no_number";

export interface PasswordValidationResult {
  valid: boolean;
  strength: PasswordStrength;
  errors: PasswordError[];
}

const SYMBOL_RE = /[^A-Za-z0-9]/;
const UPPER_RE = /[A-Z]/;
const DIGIT_RE = /[0-9]/;
const MIN_LEN = 8;
const STRONG_LEN = 12;

export function validatePassword(value: string): PasswordValidationResult {
  const errors: PasswordError[] = [];
  if (value.length < MIN_LEN) errors.push("too_short");
  if (!UPPER_RE.test(value)) errors.push("no_uppercase");
  if (!DIGIT_RE.test(value)) errors.push("no_number");

  const valid = errors.length === 0;
  let strength: PasswordStrength = "weak";
  if (valid) {
    strength =
      value.length >= STRONG_LEN || SYMBOL_RE.test(value) ? "strong" : "medium";
  }
  return { valid, strength, errors };
}
