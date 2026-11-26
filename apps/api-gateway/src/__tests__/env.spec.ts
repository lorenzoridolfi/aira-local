import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadEnv } from '../config/env.js';

/**
 * Cobre o caminho de RECUSA do boot por env inválida (env.ts:63-65) — o mais lido em
 * incidente e o único que decide se o container sobe.
 *
 * ⚠️ Arquivo PRÓPRIO de propósito: estes casos mexem em `process.env`, e o `env` exportado
 * pelo módulo é um Proxy com cache preguiçoso (`_env`). Num arquivo que também constrói o
 * app, o vazamento produziria falha dependente de ordem. O isolamento por arquivo do vitest
 * é a garantia mais barata; `vi.stubEnv`/`vi.unstubAllEnvs` faz a restauração.
 */
describe('loadEnv', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('recusa env inválida: loga os campos e encerra com código 1', () => {
    // `z.coerce.number().int().positive()` não coage isto — é o caminho mais curto para
    // reprovar um schema em que todo campo tem default.
    vi.stubEnv('PORT', 'nao-numerico');
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    loadEnv();

    expect(exit).toHaveBeenCalledWith(1);
    expect(error).toHaveBeenCalledWith(
      'Invalid environment variables:',
      expect.objectContaining({ PORT: expect.arrayContaining([expect.any(String)]) }),
    );
  });

  it('em produção, recusa AUTH_JWT_PUBLIC_KEY vazia', () => {
    // O refine da chave RS256 só morde com NODE_ENV=production: em dev/test a chave vazia é
    // deliberadamente aceita, para permitir boot sem par de chaves gerado.
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('AUTH_JWT_PUBLIC_KEY', '');
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    loadEnv();

    expect(exit).toHaveBeenCalledWith(1);
    expect(error).toHaveBeenCalledWith(
      'Invalid environment variables:',
      expect.objectContaining({ AUTH_JWT_PUBLIC_KEY: expect.arrayContaining([expect.any(String)]) }),
    );
  });

  it('aceita env válida e aplica os defaults do schema', () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);

    const parsed = loadEnv();

    expect(exit).not.toHaveBeenCalled();
    expect(parsed.PORT).toBeTypeOf('number');
    expect(parsed.API_AUTH_URL).toMatch(/^https?:\/\//);
    expect(parsed.CORS_ORIGIN).toBeTypeOf('string');
  });
});
