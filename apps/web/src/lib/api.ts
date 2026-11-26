import { USE_MOCKS } from './env';
import { resolveMock } from './api-mocks';
import { mockDelayMs, mockErrorRate } from './mock-config';
import { randomUnitFloat } from './random';
import { requestSingleFlightRefresh } from './auth-session';

const API_BASE = (import.meta as any).env?.VITE_API_URL ?? 'http://localhost:3000';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
  }
}

/** Opções do `apiFetch`: um `RequestInit` acrescido de token e flag de CSRF. */
type FetchOptions = RequestInit & {
  token?: string | null;
  csrf?: boolean;
  /** `blob` para resposta binária (a página do PDF em PNG); o padrão é JSON. */
  responseType?: 'json' | 'blob';
};

// Lê um cookie legível por JS (ex.: aira_csrf, que NÃO é HttpOnly). O refresh
// (aira_rt) é HttpOnly e nunca aparece aqui — só vai no cabeçalho do browser.
export function getCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const prefix = `${name}=`;
  for (const part of document.cookie.split('; ')) {
    if (part.startsWith(prefix)) return decodeURIComponent(part.slice(prefix.length));
  }
  return null;
}

export async function apiFetch<T>(path: string, init: FetchOptions = {}): Promise<T> {
  return doFetch<T>(path, init, 0);
}

/**
 * Cabeçalhos base: Content-Type só quando há corpo, Authorization só quando há
 * token. O CSRF NÃO entra aqui — ele é aplicado depois da camada de mock, para
 * que uma chamada atendida por mock não chegue a ler o cookie (ver `doFetch`).
 */
function buildHeaders(init: RequestInit, token: string | null | undefined): Record<string, string> {
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string>),
  };

  // Multipart (`FormData`) fica sem `Content-Type`: quem escreve o limite é o navegador.
  if (init.body && !(init.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  return headers;
}

/**
 * Double-submit CSRF: ecoa o valor do cookie legível aira_csrf no header.
 * O backend compara header vs cookie em refresh/logout.
 */
function csrfHeaders(csrf: boolean | undefined): Record<string, string> {
  if (!csrf) return {};
  const csrfToken = getCookie('aira_csrf');
  return csrfToken ? { 'X-CSRF-Token': csrfToken } : {};
}

/** Corpo da requisição como objeto; `undefined` se ausente ou não-JSON. */
function parseJsonBody(body: BodyInit | null | undefined): Record<string, unknown> | undefined {
  if (!body) return undefined;
  // O mock recebe os campos do multipart como estão (o `File` inteiro), para ler o arquivo.
  if (body instanceof FormData) return Object.fromEntries(body.entries());
  try {
    return JSON.parse(body as string);
  } catch {
    return undefined;
  }
}

/** `hit: false` = nenhum mock casou; siga para a chamada real. */
type MockOutcome<T> = { hit: true; data: T } | { hit: false };

/**
 * Dev local sem backend: se o endpoint estiver registrado em api-mocks, devolve
 * o mock; senão, segue pra chamada real. Off por padrão (USE_MOCKS exige IS_DEV
 * + VITE_USE_MOCKS=1) → produção e backend real intocados.
 */
async function resolveMockOutcome<T>(path: string, init: RequestInit): Promise<MockOutcome<T>> {
  if (!USE_MOCKS) return { hit: false };

  const method = (init.method ?? 'GET').toUpperCase();
  const mock = resolveMock(path, method, parseJsonBody(init.body));
  if (!mock) return { hit: false };

  // Latência + falha configuráveis (lib/mock-config) — QA de loading/erro.
  await new Promise((resolve) => setTimeout(resolve, mockDelayMs()));
  if (randomUnitFloat() < mockErrorRate()) {
    throw new ApiError(500, 'Erro simulado (mock layer)');
  }

  return { hit: true, data: mock.data as T };
}

/** 204 ou content-length 0: não há corpo para desserializar. */
function isEmptyResponse(res: Response): boolean {
  return res.status === 204 || res.headers.get('content-length') === '0';
}

/**
 * Resposta não-ok. Um 401 autenticado, fora de /auth e na primeira tentativa
 * dispara UM refresh e UM retry; qualquer outro caso (inclusive refresh que
 * devolve null) vira ApiError com o corpo da resposta.
 */
async function handleErrorResponse<T>(
  res: Response,
  path: string,
  options: FetchOptions,
  attempt: number,
  isAuthPath: boolean
): Promise<T> {
  const podeRenovar = res.status === 401 && !!options.token && attempt === 0 && !isAuthPath;

  if (podeRenovar) {
    const newToken = await requestSingleFlightRefresh();
    if (newToken) {
      return doFetch<T>(path, { ...options, token: newToken }, attempt + 1);
    }
  }

  const text = await res.text().catch(() => '');
  throw new ApiError(res.status, text || res.statusText);
}

async function doFetch<T>(path: string, options: FetchOptions, attempt: number): Promise<T> {
  const { token, csrf, responseType, ...init } = options;

  const headers = buildHeaders(init, token);

  const mocked = await resolveMockOutcome<T>(path, init);
  if (mocked.hit) return mocked.data;

  // Rotas /auth usam cookies (refresh HttpOnly + CSRF). credentials:'include'
  // garante envio/recebimento dos cookies cross-port em dev (mesmo site).
  const isAuthPath = path.startsWith('/auth');

  Object.assign(headers, csrfHeaders(csrf));

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
    ...(isAuthPath ? { credentials: 'include' as RequestCredentials } : {}),
  });

  if (!res.ok) {
    return handleErrorResponse<T>(res, path, options, attempt, isAuthPath);
  }

  if (isEmptyResponse(res)) {
    return undefined as T;
  }

  return responseType === 'blob' ? (res.blob() as Promise<T>) : res.json();
}
