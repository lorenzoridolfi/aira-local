/* Contagem de REQUISIÇÕES do `useFilteredFetch` sob `<StrictMode>` — o modo em
   que o app realmente roda (`src/main.tsx`).

   ⚠ NÃO troque `render()` por `renderHook({ wrapper: StrictMode })`. Medido
   nesta suíte (React 19 + @testing-library/react 16): `render` invoca o efeito
   2×, como o browser; `renderHook` invoca 1× mesmo com o StrictMode no wrapper.
   Um teste de contagem montado com `renderHook` fica VERDE contra o código
   bugado — foi assim que o disparo duplicado sobreviveu à suíte antes.

   ⚠ E a contagem NUNCA é asserida dentro de `waitFor`: o efeito do StrictMode
   dispara os dois requests de forma síncrona no mount, então
   `waitFor(() => expect(mock).toHaveBeenCalledTimes(1))` fica VERDE no instante
   em que a contagem passa por 1 a caminho de 2. Aqui o padrão é assentar
   (`assentar()`) e então asserir de forma síncrona o número EXATO.

   Por isso os casos abaixo usam um componente-sonda montado com `render()`.
   Os demais casos do hook (mapeamento, paginação, headers) seguem em
   `use-filtered-fetch.test.ts`, onde `renderHook` é adequado. */

import { StrictMode } from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import useFilteredFetch from './use-filtered-fetch';
import { apiFetch } from '@/lib/api';

vi.mock('@/lib/api', () => ({ apiFetch: vi.fn() }));

let token: string | null = 'fake-token';
vi.mock('@/providers/AuthProvider', () => ({
  useAuth: () => ({ accessToken: token }),
}));

const apiFetchMock = vi.mocked(apiFetch);

const identity = <T,>(row: T) => row;

function envelope(data: Array<{ id: string }>, total: number) {
  return { data, total, page: 1, limit: 20 };
}

/** Sonda: exerce o hook dentro de um componente de verdade e publica o estado. */
let ultimoEstado: { data: Array<{ id: string }>; loading: boolean } | null = null;

function Sonda({
  url,
  enabled = true,
  headers,
}: {
  url: string;
  enabled?: boolean;
  headers?: Record<string, string>;
}) {
  // Objeto literal de options a cada render — é o que os chamadores reais fazem.
  const { data, loading } = useFilteredFetch<{ id: string }, { id: string }>(url, identity, {
    enabled,
    headers,
  });
  ultimoEstado = { data, loading };
  return null;
}

/** Deixa efeitos e promises pendentes terminarem antes de contar requisições. */
async function assentar() {
  await act(async () => {
    await Promise.resolve();
  });
}

beforeEach(() => {
  token = 'fake-token';
  ultimoEstado = null;
  apiFetchMock.mockReset();
  apiFetchMock.mockResolvedValue(envelope([{ id: 'a' }], 1));
});

describe('useFilteredFetch sob StrictMode', () => {
  it('busca a lista UMA única vez no mount', async () => {
    render(
      <StrictMode>
        <Sonda url="/app/workspaces?page=1&limit=20&_v=0" />
      </StrictMode>,
    );

    await waitFor(() => expect(ultimoEstado?.loading).toBe(false));
    await assentar();
    expect(apiFetchMock).toHaveBeenCalledTimes(1);
  });

  it('o double-invoke não descarta a resposta: os dados chegam à tela', async () => {
    render(
      <StrictMode>
        <Sonda url="/app/workspaces?page=1&limit=20&_v=0" />
      </StrictMode>,
    );

    // Regressão da guarda de race: bloquear o 2º invoke sem mexer no contador
    // de requisições. Um `reqIdRef` incrementado pelo invoke bloqueado
    // invalidaria a resposta em voo do 1º — lista vazia para sempre.
    await waitFor(() => expect(ultimoEstado?.data).toEqual([{ id: 'a' }]));
  });

  it('url nova (outra página / refresh por `_v`) refaz a busca, uma vez cada', async () => {
    const { rerender } = render(
      <StrictMode>
        <Sonda url="/app/workspaces?page=1&limit=20&_v=0" />
      </StrictMode>,
    );
    await assentar();
    expect(apiFetchMock).toHaveBeenCalledTimes(1);

    rerender(
      <StrictMode>
        <Sonda url="/app/workspaces?page=1&limit=20&_v=1" />
      </StrictMode>,
    );

    await assentar();
    expect(apiFetchMock).toHaveBeenCalledTimes(2);
    expect(String(apiFetchMock.mock.calls[1][0])).toContain('_v=1');
  });

  it('trocar o cliente (header) refaz a busca, uma vez', async () => {
    const { rerender } = render(
      <StrictMode>
        <Sonda url="/app/workspaces?page=1" headers={{ 'x-customer-id': 'c1' }} />
      </StrictMode>,
    );
    await assentar();
    expect(apiFetchMock).toHaveBeenCalledTimes(1);

    rerender(
      <StrictMode>
        <Sonda url="/app/workspaces?page=1" headers={{ 'x-customer-id': 'c2' }} />
      </StrictMode>,
    );

    await assentar();
    expect(apiFetchMock).toHaveBeenCalledTimes(2);
    expect(apiFetchMock.mock.calls[1][1]).toMatchObject({
      headers: { 'x-customer-id': 'c2' },
    });
  });

  it('reabilitar depois de desabilitado volta a buscar (a guarda é zerada no gate)', async () => {
    const { rerender } = render(
      <StrictMode>
        <Sonda url="/app/workspaces?page=1" enabled={false} />
      </StrictMode>,
    );
    await waitFor(() => expect(ultimoEstado?.loading).toBe(false));
    expect(apiFetchMock).not.toHaveBeenCalled();

    rerender(
      <StrictMode>
        <Sonda url="/app/workspaces?page=1" enabled />
      </StrictMode>,
    );

    await assentar();
    expect(apiFetchMock).toHaveBeenCalledTimes(1);
  });

  it('token que chega tarde dispara a busca uma vez só', async () => {
    token = null;
    const { rerender } = render(
      <StrictMode>
        <Sonda url="/app/workspaces?page=1" />
      </StrictMode>,
    );
    await waitFor(() => expect(ultimoEstado?.loading).toBe(false));
    expect(apiFetchMock).not.toHaveBeenCalled();

    token = 'token-do-boot';
    rerender(
      <StrictMode>
        <Sonda url="/app/workspaces?page=1" />
      </StrictMode>,
    );

    await assentar();
    expect(apiFetchMock).toHaveBeenCalledTimes(1);
  });
});
