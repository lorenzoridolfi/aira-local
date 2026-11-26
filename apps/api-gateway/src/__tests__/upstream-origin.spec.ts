import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { upstreamUrlOrigin } from '../config/upstream-origin.js';

describe('upstreamUrlOrigin', () => {
  const ORIGINAL = { ...process.env };

  beforeEach(() => {
    process.env = { ...ORIGINAL };
  });

  afterEach(() => {
    process.env = { ...ORIGINAL };
  });

  it("retorna 'secret' quando a chave está no Set de chaves injetadas", () => {
    delete process.env.API_AUTH_URL;
    const injectedKeys = new Set(['API_AUTH_URL']);

    expect(upstreamUrlOrigin('API_AUTH_URL', injectedKeys)).toBe('secret');
  });

  it("retorna 'environment' quando não está no Set mas existe em process.env", () => {
    process.env.API_APP_URL = 'http://env-value';
    const injectedKeys = new Set<string>();

    expect(upstreamUrlOrigin('API_APP_URL', injectedKeys)).toBe('environment');
  });

  it("retorna 'default' quando não está em nenhum dos dois", () => {
    delete process.env.API_PERSONAS_URL;
    const injectedKeys = new Set<string>();

    expect(upstreamUrlOrigin('API_PERSONAS_URL', injectedKeys)).toBe('default');
  });
});
