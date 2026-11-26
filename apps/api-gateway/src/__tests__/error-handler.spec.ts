import { describe, expect, it, vi } from 'vitest';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import { registerErrorHandler } from '../errors/error-handler.js';

/**
 * Regressão do crash do gateway em rotas SSE proxiadas (ex.: /squad/sessions/analyze).
 *
 * Bug: quando o reply já carrega `content-type: text/event-stream` (herdado do upstream
 * via reply-from) e um erro cai no setErrorHandler, o `.send({obj})` do handler passava
 * o objeto CRU ao Fastify — que só serializa JSON quando o content-type contém "json" —
 * lançando FST_ERR_REP_INVALID_PAYLOAD_TYPE. Por ser um throw síncrono não capturado
 * dentro do errorHandler, derrubava o processo inteiro do gateway → ERR_CONNECTION_REFUSED
 * em todas as rotas. Além disso, aborts do cliente (UND_ERR_ABORTED) não têm cliente para
 * receber corpo algum e não devem tentar responder.
 */

describe('error handler — resiliência em rotas SSE/abort', () => {
  it('não crasha e responde JSON 500 quando o reply já é text/event-stream', async () => {
    const app: FastifyInstance = Fastify();
    registerErrorHandler(app);
    app.get('/sse', async (_req, reply) => {
      // Simula o estado deixado pelo proxy SSE antes do erro.
      void reply.type('text/event-stream');
      throw new Error('boom após headers de SSE preparados');
    });
    await app.ready();

    const res = await app.inject({ method: 'GET', url: '/sse' });

    expect(res.statusCode).toBe(500);
    expect(res.headers['content-type']).toContain('application/json');
    expect(res.json()).toEqual({ code: 'INTERNAL_ERROR', message: 'erro interno' });

    await app.close();
  });

  it('não tenta responder (nem send) quando a requisição foi abortada (UND_ERR_ABORTED)', () => {
    // Captura o callback registrado no setErrorHandler para exercitar o guard isoladamente.
    let handler: ((error: FastifyError, request: unknown, reply: unknown) => void) | undefined;
    const fakeApp = {
      setErrorHandler: (fn: typeof handler) => {
        handler = fn;
      },
    } as unknown as FastifyInstance;
    registerErrorHandler(fakeApp);
    expect(handler).toBeTypeOf('function');

    const send = vi.fn();
    const status = vi.fn().mockReturnThis();
    const type = vi.fn().mockReturnThis();
    const reply = { status, type, send, raw: { headersSent: false } };
    const request = { headers: {}, raw: { aborted: true }, log: { warn: vi.fn(), error: vi.fn() } };
    const abortErr = { code: 'UND_ERR_ABORTED', message: 'Request aborted' } as unknown as FastifyError;

    expect(() => handler!(abortErr, request, reply)).not.toThrow();
    expect(send).not.toHaveBeenCalled();
  });
});

/**
 * Guard de "não há cliente para receber corpo", isolado.
 *
 * ⚠️ O caso acima NÃO prova o ramo do abort: ele monta `raw.aborted` E um erro
 * `UND_ERR_ABORTED`, e o terceiro termo da disjunção o mantém verde sozinho. Medido: a suíte
 * seguiu 131/131 com `raw.aborted` removido do handler. Por isso TODO caso abaixo usa um
 * `error.code` diferente de 'UND_ERR_ABORTED' — do contrário mediria a mesma ilusão.
 *
 * `request.raw.destroyed && !request.raw.complete` é o substituto não deprecado de
 * `request.raw.aborted` (@types/node: "Check message.destroyed"). O `!complete` é
 * obrigatório: `destroyed` sozinho também é true no término NORMAL da mensagem, e usá-lo puro
 * faria TODA resposta de erro cair no ramo silencioso.
 */
describe('error handler — guard de cliente ausente', () => {
  function captureHandler() {
    let handler: ((error: FastifyError, request: unknown, reply: unknown) => void) | undefined;
    const fakeApp = {
      setErrorHandler: (fn: typeof handler) => {
        handler = fn;
      },
    } as unknown as FastifyInstance;
    registerErrorHandler(fakeApp);
    return handler!;
  }

  function fakeReply() {
    const send = vi.fn();
    return { send, status: vi.fn().mockReturnThis(), type: vi.fn().mockReturnThis(), raw: { headersSent: false } };
  }

  function fakeRequest(raw: { destroyed: boolean; complete: boolean }) {
    return { headers: {}, raw, log: { warn: vi.fn(), error: vi.fn() } };
  }

  // Erro comum de propósito: sem 'UND_ERR_ABORTED' o guard só passa pelo estado da conexão.
  const plainError = { code: 'ERR_QUALQUER', message: 'falha comum' } as unknown as FastifyError;

  it('cliente sumiu no meio da mensagem (destroyed sem complete): não envia corpo', () => {
    const reply = fakeReply();

    captureHandler()(plainError, fakeRequest({ destroyed: true, complete: false }), reply);

    expect(reply.send).not.toHaveBeenCalled();
  });

  it('mensagem completa e conexão encerrada depois: responde 500 normalmente', () => {
    const reply = fakeReply();

    captureHandler()(plainError, fakeRequest({ destroyed: true, complete: true }), reply);

    expect(reply.status).toHaveBeenCalledWith(500);
    expect(reply.send).toHaveBeenCalledWith({ code: 'INTERNAL_ERROR', message: 'erro interno' });
  });

  it('conexão viva: responde 500 normalmente', () => {
    const reply = fakeReply();

    captureHandler()(plainError, fakeRequest({ destroyed: false, complete: false }), reply);

    expect(reply.status).toHaveBeenCalledWith(500);
    expect(reply.send).toHaveBeenCalledWith({ code: 'INTERNAL_ERROR', message: 'erro interno' });
  });

  it('upload acima do limite responde 413 com o codigo de contrato', () => {
    const reply = fakeReply();
    const tooLarge = { code: 'FST_REQ_FILE_TOO_LARGE', message: 'too large' } as unknown as FastifyError;

    captureHandler()(tooLarge, fakeRequest({ destroyed: false, complete: true }), reply);

    expect(reply.status).toHaveBeenCalledWith(413);
    expect(reply.send).toHaveBeenCalledWith({ code: 'UPLOAD_TOO_LARGE', message: 'arquivo excede limite' });
  });

  it('statusCode 413 sem code do Fastify tambem responde 413', () => {
    const reply = fakeReply();
    const tooLarge = { statusCode: 413, message: 'too large' } as unknown as FastifyError;

    captureHandler()(tooLarge, fakeRequest({ destroyed: false, complete: true }), reply);

    expect(reply.status).toHaveBeenCalledWith(413);
    expect(reply.send).toHaveBeenCalledWith({ code: 'UPLOAD_TOO_LARGE', message: 'arquivo excede limite' });
  });
});
