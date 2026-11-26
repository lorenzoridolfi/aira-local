/**
 * Cliente do relatório de uso da LLM da pesquisa (spec `api-personas-relatorio-llm-pesquisa`,
 * PRP-07/10): `GET /personas/entrevistas/{id}/llm-report` com token e `x-customer-id`, pelo
 * `apiFetch` (refresh + retry no 401), devolvendo o markdown e o nome do arquivo no formato do
 * backend.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { refreshMock } = vi.hoisted(() => ({ refreshMock: vi.fn() }));
vi.mock('@/lib/auth-session', () => ({ requestSingleFlightRefresh: refreshMock }));

import { ApiError } from '@/lib/api';
import { exportarRelatorioLlmPesquisa } from './entrevistas-api';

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

describe('exportarRelatorioLlmPesquisa', () => {
  it('chama a rota da pesquisa com Bearer e x-customer-id e devolve o markdown', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(resposta('# relatório', 200, { 'Content-Type': 'text/markdown; charset=utf-8' }));

    const r = await exportarRelatorioLlmPesquisa('a1b2c3d4-e5f6', 'tok', 'c1');

    expect(r).toEqual({ filename: 'relatorio-llm-pesquisa-2026-11-09-a1b2c3d4.md', conteudo: '# relatório' });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url.replace(/^https?:\/\/[^/]+/, '')).toBe('/personas/entrevistas/a1b2c3d4-e5f6/llm-report');
    expect(init.headers).toMatchObject({ Authorization: 'Bearer tok', 'x-customer-id': 'c1' });
  });

  it('sem cliente não manda x-customer-id', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(resposta('# r'));
    await exportarRelatorioLlmPesquisa('e1', 'tok', null);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.headers).not.toHaveProperty('x-customer-id');
  });

  it('401 com token expirado renova o token e repete a chamada', async () => {
    refreshMock.mockResolvedValue('tok-novo');
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(resposta('{"code":"UNAUTHORIZED"}', 401))
      .mockResolvedValueOnce(resposta('# relatório'));

    const r = await exportarRelatorioLlmPesquisa('e1', 'tok-velho');

    expect(r.conteudo).toBe('# relatório');
    expect(refreshMock).toHaveBeenCalledTimes(1);
    const [, retry] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(retry.headers).toMatchObject({ Authorization: 'Bearer tok-novo' });
  });

  it.each([
    'Relatório indisponível: esta pesquisa não tem chamadas registradas.',
    'Pesquisa não encontrada.',
  ])('404 vira ApiError com o detail do backend: %s', async (detail) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      resposta(JSON.stringify({ detail }), 404, { 'Content-Type': 'application/json' }),
    );

    const erro = await exportarRelatorioLlmPesquisa('e1', 'tok').catch((e: unknown) => e);

    expect(erro).toBeInstanceOf(ApiError);
    expect((erro as ApiError).status).toBe(404);
    expect((erro as ApiError).message).toBe(detail);
  });

  it('403 vira ApiError com o status', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(resposta(JSON.stringify({ detail: 'proibido' }), 403));
    const erro = await exportarRelatorioLlmPesquisa('e1', 'tok').catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ApiError);
    expect((erro as ApiError).status).toBe(403);
  });
});
