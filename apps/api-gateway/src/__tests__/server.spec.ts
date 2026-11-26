import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Cobertura do bootstrap — `src/server.ts`.
 *
 * ⭐ ESTE ARQUIVO PRECISA CONTINUAR VERDE E COMPLETO. `server.ts` esteve em 0% de cobertura e
 * foi, sozinho, 15 dos 23 elementos descobertos que reprovaram o `new_coverage` do quality
 * gate em 2026-08-05. Pior: o Sonar marcou suas 44 linhas INTEIRAS como código novo, para um
 * diff real de 16 adições e 12 remoções — sem `blame` (o buildspec passa
 * `sonar.scm.disabled=true`), o recorte vem do casamento de hashes de linha, e um arquivo
 * reescrito em bloco pode ser remarcado por completo. É o caminho mais curto para derrubar o
 * gate de novo.
 *
 * ⭐ A COBERTURA VEM POR MOCK, E `server.ts` NÃO É TOCADO. Foi decisão medida: extrair um
 * `bootstrap.ts` "testável" deixaria a casca em 0% E criaria ~15 linhas novas que precisariam
 * nascer cobertas — pior nas duas pontas. Se você for refatorar o bootstrap, cubra ANTES de
 * mexer, não depois.
 *
 * Mecânica que o teste depende:
 *  - `vi.hoisted()` para os dublês — a factory de `vi.mock` é içada e não enxerga `const` de
 *    módulo; sem isso o erro é "Cannot access before initialization".
 *  - `vi.resetModules()` + `await import('../server.js')` por caso — é o que permite
 *    reexecutar o *top-level await* do módulo com estado diferente.
 *  - `vi.spyOn(process, 'exit')` — sem o dublê, o caminho de falha mata o processo do vitest.
 *  - `env` NÃO é mockado: todo campo do `EnvSchema` tem `default`, então `loadEnv()` não falha.
 *  - O dublê de `pino` captura as *options* para que `formatters.level` e `timestamp` sejam
 *    invocados no teste. Sem isso a cobertura para em 83,3% — eles só existem como callbacks.
 */

const h = vi.hoisted(() => ({
  loadSecretIntoEnv: vi.fn(),
  buildApp: vi.fn(),
  listen: vi.fn(),
  info: vi.fn(),
  pinoOptions: vi.fn(),
}));

vi.mock('../config/secret-loader.js', () => ({ loadSecretIntoEnv: h.loadSecretIntoEnv }));
vi.mock('../app.js', () => ({ buildApp: h.buildApp }));
vi.mock('pino', () => ({
  default: (options: unknown) => {
    h.pinoOptions(options);
    return { info: h.info };
  },
}));

describe('server bootstrap', () => {
  let exitSpy: ReturnType<typeof vi.spyOn>;
  let errSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.resetModules();
    h.loadSecretIntoEnv.mockReset().mockResolvedValue(new Set(['API_APP_URL']));
    h.listen.mockReset().mockResolvedValue(undefined);
    h.buildApp.mockReset().mockResolvedValue({ listen: h.listen });
    h.info.mockReset();
    h.pinoOptions.mockReset();
    exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sobe: carrega secret, loga StartupConfig e escuta', async () => {
    await import('../server.js');

    expect(h.loadSecretIntoEnv).toHaveBeenCalledOnce();
    expect(h.listen).toHaveBeenCalledOnce();
    expect(exitSpy).not.toHaveBeenCalled();

    const [payload, msg] = h.info.mock.calls[0]!;
    expect(msg).toContain('upstreams');
    expect(payload.context).toBe('StartupConfig');
    expect(payload.upstreams.API_APP_URL.origin).toBe('secret');
    expect(payload.upstreams.API_AUTH_URL.origin).toBe('default');
  });

  it('o logger de boot emite nivel e timestamp no formato estruturado', async () => {
    await import('../server.js');

    const options = h.pinoOptions.mock.calls[0]![0] as {
      base: { service: string };
      formatters: { level: (label: string) => unknown };
      timestamp: () => string;
    };

    expect(options.base.service).toBe('api-gateway');
    expect(options.formatters.level('warn')).toEqual({ level: 'warn' });
    expect(options.timestamp()).toMatch(/^,"timestamp":"\d{4}-\d{2}-\d{2}T[\d:.]+Z"$/);
  });

  it('falha de boot: loga fatal e sai com 1', async () => {
    h.loadSecretIntoEnv.mockRejectedValue(new Error('secret indisponivel'));

    await import('../server.js');

    expect(exitSpy).toHaveBeenCalledWith(1);
    const line = JSON.parse(errSpy.mock.calls[0]![0] as string);
    expect(line.level).toBe('fatal');
    expect(line.service).toBe('api-gateway');
    expect(line.err).toContain('secret indisponivel');
    expect(h.listen).not.toHaveBeenCalled();
  });
});
