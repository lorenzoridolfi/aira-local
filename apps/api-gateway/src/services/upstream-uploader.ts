import { Readable } from 'node:stream';
import { request as undiciRequest, type Dispatcher } from 'undici';
import { TIMEOUTS } from '../config/constants.js';
import { UpstreamError } from '../errors/app-error.js';

export interface ProxyUploadParams {
  upstreamUrl: string;
  body: Readable;
  headers: Record<string, string>;
  internalToken: string;
  fileSize: number;
}

export interface ProxyUploadResult {
  statusCode: number;
  body: unknown;
}

/**
 * Repassa um Readable para o api-app via undici sem buffer intermediário.
 * Backpressure é nativo: se o upstream pausar, o Readable também pausa,
 * o que se propaga até o socket do cliente original.
 */
export async function proxyUpload(params: ProxyUploadParams): Promise<ProxyUploadResult> {
  const { upstreamUrl, body, headers, internalToken, fileSize } = params;

  const finalHeaders: Record<string, string> = {
    ...headers,
    'content-type': 'application/octet-stream',
    'content-length': String(fileSize),
    'x-internal-token': internalToken,
  };

  let response: Dispatcher.ResponseData;
  try {
    response = await undiciRequest(upstreamUrl, {
      method: 'POST',
      headers: finalHeaders,
      body,
      bodyTimeout: TIMEOUTS.UPLOAD,
      headersTimeout: TIMEOUTS.UPLOAD,
    });
  } catch (err) {
    throw new UpstreamError('falha ao conectar ao api-app', { cause: String(err) });
  }

  const json = await response.body.json().catch(() => ({}));

  if (response.statusCode >= 400) {
    throw new UpstreamError('upstream rejeitou o upload', {
      statusCode: response.statusCode,
      upstreamBody: json,
    });
  }

  return { statusCode: response.statusCode, body: json };
}
