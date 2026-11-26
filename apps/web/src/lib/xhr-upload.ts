/**
 * Envio de arquivo com progresso. O `fetch` não expõe o progresso do upload, por
 * isso o `XMLHttpRequest` e o `upload.onprogress`.
 *
 * Contrato: qualquer resposta do servidor (inclusive 413, 415, 5xx) e o erro de
 * rede (`status: 0`) voltam como resultado; só o cancelamento pelo `signal`
 * rejeita, com `AbortError`, como faz o `fetch`.
 */

export type XhrUploadOptions = {
  headers?: Record<string, string>;
  /** Percentual enviado, de 0 a 100. Só é chamado quando o tamanho é conhecido. */
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
};

export type XhrUploadResult = {
  /** Status HTTP; `0` quando a requisição nem chegou a ter resposta (erro de rede). */
  status: number;
  /** Corpo da resposta lido como JSON; `null` se vazio ou não-JSON. */
  json: unknown;
};

function abortError(): DOMException {
  return new DOMException('O envio foi cancelado.', 'AbortError');
}

function parseJson(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function xhrUpload(url: string, body: Blob, options: XhrUploadOptions = {}): Promise<XhrUploadResult> {
  const { headers = {}, onProgress, signal } = options;

  if (signal?.aborted) return Promise.reject(abortError());

  return new Promise<XhrUploadResult>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const onSignalAbort = () => xhr.abort();
    const cleanup = () => signal?.removeEventListener('abort', onSignalAbort);

    xhr.open('POST', url);
    for (const [name, value] of Object.entries(headers)) {
      xhr.setRequestHeader(name, value);
    }

    xhr.upload.onprogress = (e) => {
      if (onProgress && e.lengthComputable && e.total > 0) {
        onProgress(Math.round((e.loaded / e.total) * 100));
      }
    };
    xhr.onload = () => {
      cleanup();
      resolve({ status: xhr.status, json: parseJson(xhr.responseText) });
    };
    xhr.onerror = () => {
      cleanup();
      resolve({ status: 0, json: null });
    };
    xhr.onabort = () => {
      cleanup();
      reject(abortError());
    };

    signal?.addEventListener('abort', onSignalAbort, { once: true });
    xhr.send(body);
  });
}
