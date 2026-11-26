import { env } from '../../config/env';

// Corpo de erro do gateway pode ser uma página HTML inteira (o WAF devolve 403 em HTML).
const MAX_ERROR_BODY = 500;

/** POST no gateway LiteLLM (API OpenAI-compatível) por HTTP, sem o SDK. */
export async function litellmPost(path: string, body: unknown): Promise<Response> {
  const baseUrl = env.LITELLM_BASE_URL!.replace(/\/+$/, '');
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.LITELLM_API_KEY!}`,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      `LiteLLM ${path} falhou (${res.status}): ${text.slice(0, MAX_ERROR_BODY)}`,
    );
  }
  return res;
}

/** Eventos `data:` de um stream SSE, até o `[DONE]`. Um evento pode chegar partido entre chunks. */
export async function* parseSse<T>(body: ReadableStream<Uint8Array>): AsyncGenerator<T> {
  const decoder = new TextDecoder();
  const reader = body.getReader();
  let buffer = '';
  let finished = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      finished = done;
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      // A última linha pode estar incompleta: fica no buffer até o próximo chunk.
      buffer = done ? '' : lines.pop()!;

      for (const raw of lines) {
        const line = raw.trim();
        if (!line.startsWith('data:')) continue;
        const data = line.slice('data:'.length).trim();
        if (data === '[DONE]') return;
        if (data) yield JSON.parse(data) as T;
      }

      if (done) return;
    }
  } finally {
    // Saída antes do fim (`[DONE]`, erro ou consumidor que parou): libera a conexão.
    if (!finished) await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
