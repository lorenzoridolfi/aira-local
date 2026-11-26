import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { apiFetch } from '@/lib/api';

import {
  orquestracaoEventSource,
  solicitarOrquestracao,
} from './personas-orquestracao';

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }));

const API_BASE = 'http://localhost:3000';

// ─── EventSource fake (jsdom não implementa EventSource) ───
class FakeEventSource {
  static last: FakeEventSource | null = null;
  static abertos = 0;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  onopen: (() => void) | null = null;
  close = vi.fn();

  constructor(public url: string) {
    FakeEventSource.last = this;
    FakeEventSource.abertos += 1;
  }

  emit(data: unknown) {
    this.onmessage?.({
      data: typeof data === 'string' ? data : JSON.stringify(data),
    } as MessageEvent);
  }

  /** Simula a queda de conexão que o EventSource nativo tenta reconectar sozinho. */
  cair() {
    this.onerror?.();
  }
}

describe('solicitarOrquestracao', () => {
  it('delega ao apiFetch com POST + token + payload', async () => {
    vi.mocked(apiFetch).mockResolvedValue({ job_id: 'j1', ticket: 'tk', expires_in: 1800 });

    await expect(
      solicitarOrquestracao({ quantidade: 10 } as never, 'tok'),
    ).resolves.toEqual({ job_id: 'j1', ticket: 'tk', expires_in: 1800 });

    expect(apiFetch).toHaveBeenCalledWith('/personas/orquestracao', {
      method: 'POST',
      token: 'tok',
      body: JSON.stringify({ quantidade: 10 }),
    });
  });

  it('propaga o erro do backend (503 fila ausente / 502 falha ao publicar)', async () => {
    vi.mocked(apiFetch).mockRejectedValue(new Error('503'));
    await expect(solicitarOrquestracao({} as never, 't')).rejects.toThrow('503');
  });
});

describe('orquestracaoEventSource', () => {
  beforeEach(() => {
    FakeEventSource.last = null;
    FakeEventSource.abertos = 0;
    (globalThis as { EventSource?: unknown }).EventSource = FakeEventSource;
  });

  afterEach(() => {
    delete (globalThis as { EventSource?: unknown }).EventSource;
  });

  it('abre o stream do job com id e ticket encodados', () => {
    void orquestracaoEventSource('job 1/2', 'tk 1/2');
    expect(FakeEventSource.last?.url).toBe(
      `${API_BASE}/personas/orquestracao/${encodeURIComponent('job 1/2')}/stream` +
        `?ticket=${encodeURIComponent('tk 1/2')}`,
    );
  });

  it('encaminha progresso e resolve no terminal concluido', async () => {
    const onProgress = vi.fn();
    const promise = orquestracaoEventSource('j1', 'tk', { onProgress });
    const es = FakeEventSource.last!;

    es.emit({ tipo: 'progresso', progresso_percentual: 42 });
    es.emit({ tipo: 'concluido', quantidade: 10 });

    await expect(promise).resolves.toEqual({ status: 'concluido' });
    expect(onProgress).toHaveBeenCalledOnce();
    expect(es.close).toHaveBeenCalled();
  });

  it('resolve erro com a mensagem do terminal de falha', async () => {
    const promise = orquestracaoEventSource('j1', 'tk');
    FakeEventSource.last!.emit({ tipo: 'erro', mensagem: 'Job expirado' });
    await expect(promise).resolves.toEqual({ status: 'erro', mensagem: 'Job expirado' });
  });

  it('NÃO encerra na primeira queda — o job segue rodando nas lambdas', async () => {
    const promise = orquestracaoEventSource('j1', 'tk', { maxReconexoes: 2 });
    const es = FakeEventSource.last!;

    es.cair();
    es.cair();

    // Ainda não resolveu: a conexão pode voltar e retomar o acompanhamento.
    expect(es.close).not.toHaveBeenCalled();

    es.emit({ tipo: 'concluido' });
    await expect(promise).resolves.toEqual({ status: 'concluido' });
  });

  it('desiste como interrompido depois do teto de reconexões', async () => {
    const promise = orquestracaoEventSource('j1', 'tk', { maxReconexoes: 2 });
    const es = FakeEventSource.last!;

    es.cair();
    es.cair();
    es.cair(); // estoura o teto — causa permanente (ex.: ticket expirado → 401)

    await expect(promise).resolves.toEqual({ status: 'interrompido' });
    expect(es.close).toHaveBeenCalled();
  });

  it('reconexão bem-sucedida zera o contador de quedas', async () => {
    const promise = orquestracaoEventSource('j1', 'tk', { maxReconexoes: 1 });
    const es = FakeEventSource.last!;

    es.cair();
    es.onopen?.(); // reconectou
    es.cair(); // primeira queda da nova sequência, ainda dentro do teto

    expect(es.close).not.toHaveBeenCalled();
    es.emit({ tipo: 'concluido' });
    await expect(promise).resolves.toEqual({ status: 'concluido' });
  });

  it('abort externo resolve como cancelado', async () => {
    const controller = new AbortController();
    const promise = orquestracaoEventSource('j1', 'tk', { signal: controller.signal });
    controller.abort();
    await expect(promise).resolves.toEqual({ status: 'cancelado' });
  });
});
