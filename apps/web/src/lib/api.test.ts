import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { apiFetch, ApiError } from './api';
import { requestSingleFlightRefresh } from './auth-session';

vi.mock('./auth-session', () => ({
  requestSingleFlightRefresh: vi.fn(),
}));

// `USE_MOCKS` é `false` por construção sob vitest (`env.ts` exige
// `import.meta.env.MODE !== 'test'`), o que deixava TODO o ramo da camada de
// mock do `apiFetch` sem cobertura. O getter abaixo permite ligá-lo por teste
// sem tocar no resto de `./env` (que continua real via `importOriginal`).
const { envFlags } = vi.hoisted(() => ({ envFlags: { useMocks: false } }));

vi.mock('./env', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./env')>();
  return {
    ...actual,
    get USE_MOCKS() {
      return envFlags.useMocks;
    },
  };
});

// Ambiente padrão do projeto é jsdom (globals.document real). Quando este
// arquivo é rodado com --environment=node (workaround para o problema
// pré-existente de undici/jsdom — ver CLAUDE.md do repo), não há `document`
// global; instalamos um stub mínimo só para o teste de leitura de cookie
// (item 6) continuar validando a lógica de getCookie.
if (typeof document === 'undefined') {
  (globalThis as unknown as { document: { cookie: string } }).document = { cookie: '' };
}

// `contentLength` alimenta o header que o `apiFetch` consulta para decidir por corpo vazio
// (`api.ts`: `res.status === 204 || res.headers.get('content-length') === '0'`). Default `null`
// = header ausente, que é o caso da maioria das respostas mockadas aqui.
function jsonResponse(
  status: number,
  body: unknown,
  ok = status >= 200 && status < 300,
  contentLength: string | null = null,
) {
  return {
    ok,
    status,
    headers: {
      get: (name: string) => (name.toLowerCase() === 'content-length' ? contentLength : null),
    },
    text: async () => JSON.stringify(body),
    json: async () => body,
  } as unknown as Response;
}

describe('apiFetch — retry único após 401', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.mocked(requestSingleFlightRefresh).mockReset();
    document.cookie = 'aira_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  });

  it('1. 401 com token + refresh bem-sucedido: refaz a chamada e retorna o resultado da 2ª (GET)', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(401, { message: 'expired' }))
      .mockResolvedValueOnce(jsonResponse(200, { ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    vi.mocked(requestSingleFlightRefresh).mockResolvedValueOnce('novo-token');

    const result = await apiFetch<{ ok: boolean }>('/workspaces', { token: 'token-velho' });

    expect(result).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('2. 401 com token em POST com body: refaz a chamada e retorna o resultado da 2ª', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(401, { message: 'expired' }))
      .mockResolvedValueOnce(jsonResponse(201, { created: true }));
    vi.stubGlobal('fetch', fetchMock);
    vi.mocked(requestSingleFlightRefresh).mockResolvedValueOnce('novo-token');

    const result = await apiFetch<{ created: boolean }>('/workspaces', {
      method: 'POST',
      body: JSON.stringify({ name: 'x' }),
      token: 'token-velho',
    });

    expect(result).toEqual({ created: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const secondCallInit = fetchMock.mock.calls[1][1];
    expect(secondCallInit.method).toBe('POST');
    expect(secondCallInit.headers['Authorization']).toBe('Bearer novo-token');
  });

  it('3. 401 com refresh falhando (null): lança ApiError(401) original, fetch chamado só 1x', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(401, { message: 'expired' }));
    vi.stubGlobal('fetch', fetchMock);
    vi.mocked(requestSingleFlightRefresh).mockResolvedValueOnce(null);

    let caught: unknown;
    try {
      await apiFetch('/workspaces', { token: 'token-velho' });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ApiError);
    expect((caught as ApiError).status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('4. 401 persistente após retry: requestSingleFlightRefresh chamado só 1 vez, erro final propagado', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(401, { message: 'expired' }))
      .mockResolvedValueOnce(jsonResponse(401, { message: 'still expired' }));
    vi.stubGlobal('fetch', fetchMock);
    vi.mocked(requestSingleFlightRefresh).mockResolvedValueOnce('novo-token');

    await expect(apiFetch('/workspaces', { token: 'token-velho' })).rejects.toBeInstanceOf(
      ApiError
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(requestSingleFlightRefresh).toHaveBeenCalledTimes(1);
  });

  it('5. 401 sem token (chamada não autenticada): lança ApiError direto, sem chamar refresh', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(401, { message: 'expired' }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiFetch('/public/info')).rejects.toBeInstanceOf(ApiError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(requestSingleFlightRefresh).not.toHaveBeenCalled();
  });

  it('6. retry bem-sucedido relê o header CSRF do cookie na 2ª chamada', async () => {
    document.cookie = 'aira_csrf=csrf-abc123';
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(401, { message: 'expired' }))
      .mockResolvedValueOnce(jsonResponse(200, { ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    vi.mocked(requestSingleFlightRefresh).mockResolvedValueOnce('novo-token');

    await apiFetch('/workspaces', { token: 'token-velho', csrf: true });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondCallInit = fetchMock.mock.calls[1][1];
    expect(secondCallInit.headers['X-CSRF-Token']).toBe('csrf-abc123');
  });

  // Cobre o ramo `res.headers.get('content-length') === '0'` de `api.ts`, que até aqui nenhum
  // teste exercitava: o mock devolvia `null` para qualquer header (SonarQube typescript:S3923).
  it('7. resposta com content-length "0" resolve para undefined sem ler o corpo', async () => {
    const res = jsonResponse(200, { nunca: 'lido' }, true, '0');
    const jsonSpy = vi.fn(async () => ({ nunca: 'lido' }));
    (res as unknown as { json: () => Promise<unknown> }).json = jsonSpy;
    const fetchMock = vi.fn().mockResolvedValueOnce(res);
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiFetch('/workspaces', { token: 'token-velho' })).resolves.toBeUndefined();
    expect(jsonSpy).not.toHaveBeenCalled();
    expect(requestSingleFlightRefresh).not.toHaveBeenCalled();
  });
});

describe('apiFetch — camada de mock (USE_MOCKS)', () => {
  beforeEach(() => {
    envFlags.useMocks = true;
    // Sem isto cada chamada mockada dorme os 200ms de default de `mockDelayMs`.
    localStorage.setItem('aira_mock_delay', '0');
    localStorage.removeItem('aira_mock_error');
  });

  afterEach(() => {
    envFlags.useMocks = false;
    localStorage.removeItem('aira_mock_delay');
    localStorage.removeItem('aira_mock_error');
    vi.unstubAllGlobals();
  });

  /** Pega um workspace real do store em memória de `api-mocks`. */
  async function primeiroWorkspaceId(): Promise<string> {
    const lista = await apiFetch<{ data: { id: string }[] }>('/app/workspaces');
    return lista.data[0].id;
  }

  it('8. endpoint registrado devolve o mock e NÃO chama fetch', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const res = await apiFetch<{ data: unknown[]; total: number }>('/app/workspaces');

    expect(fetchMock).not.toHaveBeenCalled();
    expect(Array.isArray(res.data)).toBe(true);
    expect(res.total).toBe(res.data.length);
  });

  it('9. endpoint NÃO registrado cai na chamada real (mock não intercepta tudo)', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(200, { ok: true }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiFetch('/workspaces')).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('10. método é normalizado para maiúsculas antes de casar o handler', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const res = await apiFetch<{ total: number }>('/app/workspaces', { method: 'get' });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(typeof res.total).toBe('number');
  });

  it('11. mockErrorRate=1 faz a chamada mockada falhar com ApiError(500)', async () => {
    localStorage.setItem('aira_mock_error', '1');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    let caught: unknown;
    try {
      await apiFetch('/app/workspaces');
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ApiError);
    expect((caught as ApiError).status).toBe(500);
    expect((caught as ApiError).message).toBe('Erro simulado (mock layer)');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('12. body JSON válido é entregue parseado ao resolver do mock', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const id = await primeiroWorkspaceId();

    const atualizado = await apiFetch<{ id: string; name: string }>(`/app/workspaces/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ name: 'Renomeado pelo teste' }),
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(atualizado.name).toBe('Renomeado pelo teste');
  });

  it('13. body não-JSON é tolerado: resolver recebe body undefined em vez de estourar', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const id = await primeiroWorkspaceId();

    // O handler PUT retorna `null` quando não recebe body — o que prova que o
    // `JSON.parse` falhou e caiu no `catch` sem propagar o SyntaxError.
    await expect(
      apiFetch(`/app/workspaces/${id}`, { method: 'PUT', body: 'não-é-json' })
    ).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
