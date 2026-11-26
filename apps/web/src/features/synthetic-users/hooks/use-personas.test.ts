import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { usePersonas, usePersonaDetalhe, usePersonaPreview } from './use-personas';
import { apiFetch } from '@/lib/api';
import type { PersonaProfile } from '@/features/users/types';

// Mocka a API: o foco é inspecionar QUAL URL o hook escolhe em função do grupo.
vi.mock('@/lib/api', () => ({
  apiFetch: vi.fn(),
}));

vi.mock('@/providers/AuthProvider', () => ({
  useAuth: () => ({ accessToken: 'fake-token' }),
}));

// Escopo do cliente selecionado (T4). Mockado no MÓDULO `TenantProvider` — e não
// via `AuthProvider` — porque `useTenantScope` chama `useIsMjvAdmin`, que por sua
// vez chama o `useAuth` INTERNO do módulo de auth: sobrescrever só `useAuth` não
// alcançaria. Aqui `escopo` é mutável para os testes de transição.
let escopo: { deferred: boolean; customerHeaders?: Record<string, string>; scopeKey: string } = {
  deferred: false,
  customerHeaders: undefined,
  scopeKey: '',
};
vi.mock('@/providers/TenantProvider', () => ({
  useTenantScope: () => escopo,
}));

/** mjv-admin SEM cliente escolhido: toda leitura de personas fica adiada. */
const SEM_CLIENTE = { deferred: true, customerHeaders: undefined, scopeKey: '' };
/** Cliente selecionado: busca liberada e carimbada com o `x-customer-id`. */
const comCliente = (id: string) => ({
  deferred: false,
  customerHeaders: { 'x-customer-id': id },
  scopeKey: id,
});

const apiFetchMock = vi.mocked(apiFetch);

function persona(id: string, extra: Partial<PersonaProfile> = {}): PersonaProfile {
  return { id, nome: id, sexo: 'Feminino', idade: 30, classe: 'B', profissao: 'Designer', ...extra } as PersonaProfile;
}

beforeEach(() => {
  apiFetchMock.mockReset();
  apiFetchMock.mockResolvedValue([]);
  escopo = { deferred: false, customerHeaders: undefined, scopeKey: '' };
});

describe('usePersonas', () => {
  it('sem grupoId, busca todas as personas em GET /personas', async () => {
    const { result } = renderHook(() => usePersonas());

    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(1));
    expect(String(apiFetchMock.mock.calls[0][0])).toBe('/personas');
    await waitFor(() => expect(result.current.loading).toBe(false));
  });

  it('com grupoId, filtra no servidor via GET /personas/grupos/{id}/personas', async () => {
    // grupo_id é UUID; o endpoint dedicado filtra por grupo_id, evitando o
    // mismatch nome(clusterId) × uuid(group.id) que zerava a aba.
    const grupoId = 'a1b2c3-uuid';
    renderHook(() => usePersonas(grupoId));

    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(1));
    expect(String(apiFetchMock.mock.calls[0][0])).toBe(`/personas/grupos/${grupoId}/personas`);
  });

  it('refaz o fetch com a URL do grupo quando grupoId muda (fallback → real)', async () => {
    // Regressão central: ao montar com o grupo de fallback e depois receber o
    // grupo real (ReviewContext carregou), a URL muda e o useFetch re-busca.
    let grupoId: string | undefined = 'fallback-id';
    const { rerender } = renderHook(() => usePersonas(grupoId));

    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(1));
    expect(String(apiFetchMock.mock.calls[0][0])).toBe('/personas/grupos/fallback-id/personas');

    grupoId = 'real-uuid';
    rerender();

    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(2));
    expect(String(apiFetchMock.mock.calls[1][0])).toBe('/personas/grupos/real-uuid/personas');
  });

  it('retorna as personas do grupo sem filtragem client-side adicional', async () => {
    apiFetchMock.mockResolvedValueOnce([persona('p1'), persona('p2')]);
    const { result } = renderHook(() => usePersonas('grupo-x'));

    await waitFor(() => expect(result.current.personas).toHaveLength(2));
    expect(result.current.personas?.map((p) => p.id)).toEqual(['p1', 'p2']);
  });

  it('preenche clusterId a partir de `grupo` (legado) quando ausente', async () => {
    apiFetchMock.mockResolvedValueOnce([
      { id: 'p1', nome: 'Ana', grupo: 'Ouvintes' } as unknown as PersonaProfile,
    ]);
    const { result } = renderHook(() => usePersonas('grupo-x'));

    await waitFor(() => expect(result.current.personas).toHaveLength(1));
    expect(result.current.personas?.[0].clusterId).toBe('Ouvintes');
  });
});

describe('usePersonas — gate e contexto do cliente selecionado', () => {
  it('mjv-admin SEM cliente: não dispara GET /personas (a lista completa vazaria)', async () => {
    escopo = SEM_CLIENTE;
    const { result } = renderHook(() => usePersonas());

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(apiFetchMock).not.toHaveBeenCalled();
    expect(result.current.personas).toBeNull();
  });

  it('mjv-admin SEM cliente: também adia a busca por grupo', async () => {
    escopo = SEM_CLIENTE;
    const { result } = renderHook(() => usePersonas('grupo-x'));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(apiFetchMock).not.toHaveBeenCalled();
  });

  it('com cliente: busca e envia o x-customer-id junto', async () => {
    escopo = comCliente('cli-a');
    renderHook(() => usePersonas());

    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(1));
    expect(String(apiFetchMock.mock.calls[0][0])).toBe('/personas');
    expect(apiFetchMock.mock.calls[0][1]?.headers).toEqual({ 'x-customer-id': 'cli-a' });
  });

  it('o gate do escopo SOMA ao `enabled`: com cliente mas `enabled: false`, nada dispara', async () => {
    escopo = comCliente('cli-a');
    const { result } = renderHook(() => usePersonas(undefined, { enabled: false }));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(apiFetchMock).not.toHaveBeenCalled();
  });

  it('transição sem cliente → cliente A → cliente B refaz a carga com o header novo', async () => {
    // MTFG-07: montar já com o cliente definido NÃO provaria o requisito.
    escopo = SEM_CLIENTE;
    const { rerender } = renderHook(() => usePersonas());
    await waitFor(() => expect(apiFetchMock).not.toHaveBeenCalled());

    escopo = comCliente('cli-a');
    rerender();
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(1));
    expect(apiFetchMock.mock.calls[0][1]?.headers).toEqual({ 'x-customer-id': 'cli-a' });

    escopo = comCliente('cli-b');
    rerender();
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(2));
    expect(apiFetchMock.mock.calls[1][1]?.headers).toEqual({ 'x-customer-id': 'cli-b' });
  });
});

describe('usePersonaDetalhe — gate e contexto do cliente selecionado', () => {
  it('mjv-admin SEM cliente: não busca o detalhe mesmo com id', async () => {
    escopo = SEM_CLIENTE;
    const { result } = renderHook(() => usePersonaDetalhe('p1'));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(apiFetchMock).not.toHaveBeenCalled();
  });

  it('com cliente: busca o detalhe carimbado com o x-customer-id', async () => {
    escopo = comCliente('cli-a');
    apiFetchMock.mockResolvedValue(persona('p1'));
    renderHook(() => usePersonaDetalhe('p1'));

    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(1));
    expect(String(apiFetchMock.mock.calls[0][0])).toBe('/personas/p1');
    expect(apiFetchMock.mock.calls[0][1]?.headers).toEqual({ 'x-customer-id': 'cli-a' });
  });
});

describe('usePersonaPreview — gate e contexto do cliente selecionado', () => {
  it('mjv-admin SEM cliente: não busca o preview', async () => {
    escopo = SEM_CLIENTE;
    const { result } = renderHook(() => usePersonaPreview());

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(apiFetchMock).not.toHaveBeenCalled();
  });

  it('com cliente: busca o preview carimbado com o x-customer-id', async () => {
    escopo = comCliente('cli-a');
    renderHook(() => usePersonaPreview());

    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(1));
    expect(String(apiFetchMock.mock.calls[0][0])).toBe('/personas/preview');
    expect(apiFetchMock.mock.calls[0][1]?.headers).toEqual({ 'x-customer-id': 'cli-a' });
  });
});
