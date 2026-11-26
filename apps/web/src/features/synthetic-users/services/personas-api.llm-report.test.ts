/**
 * Cliente do relatório de uso da LLM da geração de personas (spec
 * `api-personas-relatorio-uso-llm`, PRL-23): `GET /personas/grupos/{id}/llm-report` com token
 * e `x-customer-id`, pelo `apiFetch` (refresh + retry no 401), devolvendo o markdown e o nome
 * do arquivo no formato do backend.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { refreshMock } = vi.hoisted(() => ({ refreshMock: vi.fn() }));
vi.mock('@/lib/auth-session', () => ({ requestSingleFlightRefresh: refreshMock }));

import { ApiError } from '@/lib/api';
import { personasApi } from './personas-api';

function resposta(body: string, status = 200, headers: Record<string, string> = {}) {
  return new Response(body, { status, headers });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 10, 9, 12, 0, 0));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  refreshMock.mockReset();
});

describe('personasApi.exportarRelatorioLlm', () => {
  it('chama a rota do grupo com Bearer e x-customer-id e devolve o markdown', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(resposta('# relatório', 200, { 'Content-Type': 'text/markdown; charset=utf-8' }));

    const r = await personasApi.exportarRelatorioLlm('tok', '295c0c95-ed05-4688', { 'x-customer-id': 'c1' });

    expect(r).toEqual({ filename: 'relatorio-llm-2026-11-09-295c0c95.md', conteudo: '# relatório' });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url.replace(/^https?:\/\/[^/]+/, '')).toBe('/personas/grupos/295c0c95-ed05-4688/llm-report');
    expect(init.headers).toMatchObject({ Authorization: 'Bearer tok', 'x-customer-id': 'c1' });
  });

  it('401 com token expirado renova o token e repete a chamada', async () => {
    refreshMock.mockResolvedValue('tok-novo');
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(resposta('{"code":"UNAUTHORIZED"}', 401))
      .mockResolvedValueOnce(resposta('# relatório'));

    const r = await personasApi.exportarRelatorioLlm('tok-velho', 'g1');

    expect(r.conteudo).toBe('# relatório');
    expect(refreshMock).toHaveBeenCalledTimes(1);
    const [, retry] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(retry.headers).toMatchObject({ Authorization: 'Bearer tok-novo' });
  });

  it('404 vira ApiError com o detail do backend na mensagem', async () => {
    const detail = 'Relatório indisponível: este grupo não tem chamadas registradas.';
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      resposta(JSON.stringify({ detail }), 404, { 'Content-Type': 'application/json' }),
    );

    const erro = await personasApi.exportarRelatorioLlm('tok', 'g1').catch((e: unknown) => e);

    expect(erro).toBeInstanceOf(ApiError);
    expect((erro as ApiError).status).toBe(404);
    expect((erro as ApiError).message).toBe(detail);
  });

  it('404 sem detail legível vira ApiError com mensagem vazia', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(resposta('<html>not found</html>', 404));
    const erro = await personasApi.exportarRelatorioLlm('tok', 'g1').catch((e: unknown) => e);
    expect((erro as ApiError).status).toBe(404);
    expect((erro as ApiError).message).toBe('');
  });

  it('403 vira ApiError com o status', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(resposta(JSON.stringify({ detail: 'proibido' }), 403));
    const erro = await personasApi.exportarRelatorioLlm('tok', 'g1').catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ApiError);
    expect((erro as ApiError).status).toBe(403);
  });
});
