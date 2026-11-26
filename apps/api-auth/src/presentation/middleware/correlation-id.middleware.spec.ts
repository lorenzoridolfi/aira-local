import { describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { CorrelationIdMiddleware } from './correlation-id.middleware';

const HEADER = 'x-correlation-id';

function makeCtx(incoming?: string) {
  const headers: Record<string, string | undefined> = {};
  const req = {
    headers,
    header: vi.fn((nome: string) => (nome === HEADER ? incoming : undefined)),
  } as unknown as Request & { headers: Record<string, string | undefined> };
  const setHeader = vi.fn();
  const res = { setHeader } as unknown as Response;
  const next = vi.fn() as unknown as NextFunction;
  return { req, res, next, setHeader };
}

describe('CorrelationIdMiddleware', () => {
  const middleware = new CorrelationIdMiddleware();

  it('reaproveita o x-correlation-id recebido, na requisição e na resposta', () => {
    const { req, res, next, setHeader } = makeCtx('corr-do-gateway');

    middleware.use(req, res, next);

    expect(req.headers[HEADER]).toBe('corr-do-gateway');
    expect(setHeader).toHaveBeenCalledWith(HEADER, 'corr-do-gateway');
    expect(next).toHaveBeenCalledTimes(1);
  });

  // Os dois ramos que geram id novo. O segundo (`''`) é o que a condição
  // `incoming && incoming.length > 0` existe para tratar: header presente e vazio
  // não é um id de correlação, é ruído — e reaproveitá-lo juntaria requisições
  // distintas no mesmo rastro.
  // A tabela é anotada porque `[undefined, string]` e `[string, string]` na mesma
  // lista viram uma união de tuplas, e o `it.each` do vitest não aceita a aridade
  // variável que isso produz.
  const SEM_ID: Array<[string | undefined, string]> = [
    [undefined, 'header ausente'],
    ['', 'header presente porém vazio'],
  ];
  it.each(SEM_ID)('gera um UUID novo quando %s (%s)', (incoming) => {
    const { req, res, next, setHeader } = makeCtx(incoming);

    middleware.use(req, res, next);

    const gerado = req.headers[HEADER];
    expect(gerado).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(setHeader).toHaveBeenCalledWith(HEADER, gerado);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('gera ids distintos em requisições distintas', () => {
    const a = makeCtx();
    const b = makeCtx();

    middleware.use(a.req, a.res, a.next);
    middleware.use(b.req, b.res, b.next);

    expect(a.req.headers[HEADER]).not.toBe(b.req.headers[HEADER]);
  });
});
