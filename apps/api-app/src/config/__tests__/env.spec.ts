import { describe, it, expect, beforeEach, afterEach } from 'vitest';

/**
 * `env` é um Proxy com cache de módulo (`_env`), então cada caso reimporta o
 * módulo com `vi.resetModules()` — senão o primeiro parse congela o resultado
 * para todos os outros.
 */
async function loadEnvWith(overrides: Record<string, string | undefined>) {
  const { vi } = await import('vitest');
  vi.resetModules();
  const backup = { ...process.env };
  for (const [k, v] of Object.entries(overrides)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    const mod = await import('../env');
    return mod.loadEnv();
  } finally {
    process.env = backup;
  }
}

describe('env — convite por link de aceite', () => {
  let original: NodeJS.ProcessEnv;

  beforeEach(() => {
    original = { ...process.env };
  });

  afterEach(() => {
    process.env = original;
  });

  it('APP_PUBLIC_URL cai no default de desenvolvimento quando ausente', async () => {
    const env = await loadEnvWith({ APP_PUBLIC_URL: undefined });

    // ⚠️ Este default é exatamente o risco operacional documentado no env.ts:
    // um ambiente sem a variável no secret SOBE, e o e-mail de convite sai com
    // link para localhost. O teste fixa o comportamento, não o aprova.
    expect(env.APP_PUBLIC_URL).toBe('http://localhost:5173');
  });

  it('APP_PUBLIC_URL respeita o valor do ambiente', async () => {
    const env = await loadEnvWith({ APP_PUBLIC_URL: 'https://app.aira.com.br' });

    expect(env.APP_PUBLIC_URL).toBe('https://app.aira.com.br');
  });

  it('os limites de convite têm default e são coeridos de string', async () => {
    const padrao = await loadEnvWith({
      INVITE_RATE_LIMIT_TTL: undefined,
      INVITE_RATE_LIMIT_MAX: undefined,
    });
    expect(padrao.INVITE_RATE_LIMIT_TTL).toBe(60);
    expect(padrao.INVITE_RATE_LIMIT_MAX).toBe(10);

    const custom = await loadEnvWith({
      INVITE_RATE_LIMIT_TTL: '30',
      INVITE_RATE_LIMIT_MAX: '3',
    });
    expect(custom.INVITE_RATE_LIMIT_TTL).toBe(30);
    expect(custom.INVITE_RATE_LIMIT_MAX).toBe(3);
  });
});
