import { describe, it, expect, afterEach } from 'vitest';
import { loadEnv } from './env';

/**
 * Variáveis sem default no schema — precisam existir ou o loadEnv derruba o
 * processo (process.exit(1)). Não têm relação com o que se testa aqui.
 */
const REQUIRED = {
  GOOGLE_CLIENT_ID: 'client-id-de-teste',
  REDIS_URL: 'redis://localhost:6379',
  SES_SMTP_USER: 'smtp-user',
  SES_SMTP_PASS: 'smtp-pass',
};

const ORIGINAL = process.env;

function loadWith(overrides: Record<string, string | undefined>) {
  process.env = { ...ORIGINAL, ...REQUIRED, ...overrides } as NodeJS.ProcessEnv;
  return loadEnv();
}

afterEach(() => {
  process.env = ORIGINAL;
});

describe('loadEnv — RECAPTCHA_ENABLED', () => {
  // O `.env.example` do repo distribui RECAPTCHA_ENABLED=false para dev local.
  // Com z.coerce.boolean() isso virava `true` (Boolean("false") === true) e o
  // captcha ficava preso ligado — todo login local reprovava com CAPTCHA_FAILED.
  it('RECAPTCHA_ENABLED=false desliga a verificação', () => {
    expect(loadWith({ RECAPTCHA_ENABLED: 'false' }).RECAPTCHA_ENABLED).toBe(false);
  });

  it('RECAPTCHA_ENABLED=0 desliga a verificação', () => {
    expect(loadWith({ RECAPTCHA_ENABLED: '0' }).RECAPTCHA_ENABLED).toBe(false);
  });

  it('aceita maiúsculas e espaços ("  FALSE  ")', () => {
    expect(loadWith({ RECAPTCHA_ENABLED: '  FALSE  ' }).RECAPTCHA_ENABLED).toBe(false);
  });

  it('RECAPTCHA_ENABLED=true mantém a verificação ligada', () => {
    expect(loadWith({ RECAPTCHA_ENABLED: 'true' }).RECAPTCHA_ENABLED).toBe(true);
  });

  it('valor não reconhecido mantém ligada (fail-safe)', () => {
    expect(loadWith({ RECAPTCHA_ENABLED: 'talvez' }).RECAPTCHA_ENABLED).toBe(true);
  });

  // Fail-safe: é um controle de segurança. Ausente ou vazio ⇒ LIGADO. Antes,
  // string vazia era o ÚNICO valor que desligava — o inverso da intenção.
  it('ausente mantém ligada (default seguro)', () => {
    expect(loadWith({ RECAPTCHA_ENABLED: undefined }).RECAPTCHA_ENABLED).toBe(true);
  });

  it('string vazia mantém ligada (não é mais o bypass acidental)', () => {
    expect(loadWith({ RECAPTCHA_ENABLED: '' }).RECAPTCHA_ENABLED).toBe(true);
  });
});
