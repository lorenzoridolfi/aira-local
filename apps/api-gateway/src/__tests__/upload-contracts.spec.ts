import { describe, expect, it } from 'vitest';
import {
  AppError,
  UploadMimeNotAllowedError,
  UploadTooLargeError,
  UploadValidationError,
  UpstreamError,
} from '../errors/app-error.js';
import { UploadErrorSchema, UploadSuccessSchema } from '../routes/documents/upload.schema.js';

/**
 * Contratos do upload: classes de erro + schemas zod.
 *
 * Por que estes dois arquivos merecem um spec próprio, separado dos testes de rota:
 *
 * 1) `code` e `httpStatus` de cada AppError são CONTRATO DE API, não detalhe interno.
 *    O `error-handler.ts` copia os dois direto para a resposta
 *    (`reply.status(error.httpStatus).send({ code: error.code, ... })`), então o cliente
 *    do gateway ramifica em cima desses valores literais. Trocar 422 por 400, ou
 *    'UPLOAD_VALIDATION_ERROR' por 'VALIDATION_ERROR', quebra o consumidor sem quebrar
 *    nenhum teste de rota — que costuma checar só "deu erro". Aqui a string e o número
 *    ficam fixados explicitamente.
 *
 * 2) O `error instanceof AppError` do error-handler é o que decide entre o ramo de erro
 *    de aplicação (status/código específicos) e o fallback genérico 500 INTERNAL_ERROR.
 *    Se alguma subclasse deixar de herdar de AppError, o gateway passa a devolver 500
 *    para uma falha de validação. Vale provar a herança, não só os campos.
 *
 * 3) `upload.schema.ts` estava em 0% de cobertura. Um arquivo zerado é reprovação
 *    garantida do quality gate na primeira MR que o encostar, mesmo numa mudança de
 *    uma linha. São dois schemas puros: avaliá-los custa quase nada e tira o arquivo
 *    da zona de risco permanentemente.
 *
 * Teste de unidade puro de propósito: sem buildApp, sem inject, sem rede, sem mock.
 */

describe('app-error — contrato de code/httpStatus', () => {
  it('UploadValidationError expõe UPLOAD_VALIDATION_ERROR/422, preserva details e é um AppError', () => {
    const details = { campo: 'file', motivo: 'ausente' };
    const err = new UploadValidationError('arquivo inválido', details);

    expect(err.code).toBe('UPLOAD_VALIDATION_ERROR');
    expect(err.httpStatus).toBe(422);
    expect(err.message).toBe('arquivo inválido');
    // `details` viaja no corpo da resposta de erro — precisa chegar intacto ao handler.
    expect(err.details).toEqual(details);
    // O ramo de AppError do error-handler depende deste instanceof.
    expect(err).toBeInstanceOf(AppError);
    expect(err).toBeInstanceOf(Error);
    // `name` é derivado do construtor pela classe base — usado nos logs estruturados.
    expect(err.name).toBe('UploadValidationError');
  });

  it('UploadTooLargeError expõe UPLOAD_TOO_LARGE/413', () => {
    const err = new UploadTooLargeError('arquivo excede limite');

    expect(err.code).toBe('UPLOAD_TOO_LARGE');
    expect(err.httpStatus).toBe(413);
    expect(err).toBeInstanceOf(AppError);
    // O mesmo código literal é emitido pelo fallback de FST_REQ_FILE_TOO_LARGE no
    // error-handler; as duas origens precisam continuar convergindo para a mesma string.
    expect(err.name).toBe('UploadTooLargeError');
  });

  it('UploadMimeNotAllowedError expõe UPLOAD_MIME_NOT_ALLOWED/415', () => {
    const err = new UploadMimeNotAllowedError('tipo não permitido', { mime: 'application/x-msdownload' });

    expect(err.code).toBe('UPLOAD_MIME_NOT_ALLOWED');
    expect(err.httpStatus).toBe(415);
    expect(err.details).toEqual({ mime: 'application/x-msdownload' });
    expect(err).toBeInstanceOf(AppError);
  });

  it('UpstreamError expõe UPSTREAM_ERROR/502', () => {
    const err = new UpstreamError('falha no upstream de storage');

    expect(err.code).toBe('UPSTREAM_ERROR');
    expect(err.httpStatus).toBe(502);
    expect(err).toBeInstanceOf(AppError);
    expect(err.name).toBe('UpstreamError');
  });

  it('details é opcional e fica undefined quando não informado', () => {
    // O handler faz `send({ ..., details: error.details })`: sem argumento o campo
    // precisa sair undefined (e ser omitido do JSON), nunca virar {} ou null.
    const err = new UpstreamError('sem detalhes');

    expect(err.details).toBeUndefined();
  });

  it('cada subclasse mantém code/httpStatus distintos entre si', () => {
    // Guarda contra copy-paste: uma subclasse nova herdando o code de outra passaria
    // despercebida em testes que olham uma classe por vez.
    const erros = [
      new UploadValidationError('a'),
      new UploadTooLargeError('b'),
      new UploadMimeNotAllowedError('c'),
      new UpstreamError('d'),
    ];
    const codes = erros.map((e) => e.code);
    const statuses = erros.map((e) => e.httpStatus);

    expect(new Set(codes).size).toBe(codes.length);
    expect(new Set(statuses).size).toBe(statuses.length);
  });
});

describe('upload.schema — UploadSuccessSchema', () => {
  const valido = {
    bucket: 'aira-documents-dev',
    key: 'tenant-1/2026/08/arquivo.pdf',
    etag: '"9b2cf5d1e0a34f0c8a7b6d5e4f3a2b10"',
    size: 20480,
    correlationId: '7f1c2a90-6f4e-4d3b-9a1e-2c5d8b0f3a11',
  };

  it('aceita um payload completo de upload bem-sucedido', () => {
    const parsed = UploadSuccessSchema.safeParse(valido);

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual(valido);
    }
  });

  it('aceita size = 0 (arquivo vazio ainda é inteiro não negativo)', () => {
    // Fronteira do `.int().nonnegative()`: 0 é válido por definição do schema.
    expect(UploadSuccessSchema.safeParse({ ...valido, size: 0 }).success).toBe(true);
  });

  it('rejeita payload sem campo obrigatório', () => {
    const { correlationId, ...semCorrelation } = valido;
    void correlationId;

    const parsed = UploadSuccessSchema.safeParse(semCorrelation);

    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues.some((i) => i.path.includes('correlationId'))).toBe(true);
    }
  });

  it('rejeita size negativo e size fracionário', () => {
    expect(UploadSuccessSchema.safeParse({ ...valido, size: -1 }).success).toBe(false);
    expect(UploadSuccessSchema.safeParse({ ...valido, size: 12.5 }).success).toBe(false);
  });

  it('rejeita tipo errado em campo string', () => {
    // O upstream de storage devolve JSON: um `size` que chega como string, ou um
    // bucket numérico, precisa falhar aqui e não vazar para o cliente.
    const parsed = UploadSuccessSchema.safeParse({ ...valido, bucket: 42 });

    expect(parsed.success).toBe(false);
  });
});

describe('upload.schema — UploadErrorSchema', () => {
  it('aceita erro mínimo (code + message, sem details)', () => {
    // `details` é `.optional()`: o corpo de erro do gateway frequentemente sai sem ele.
    const parsed = UploadErrorSchema.safeParse({
      code: 'UPLOAD_TOO_LARGE',
      message: 'arquivo excede limite',
    });

    expect(parsed.success).toBe(true);
  });

  it('aceita erro com details como record de valores arbitrários', () => {
    const payload = {
      code: 'UPLOAD_VALIDATION_ERROR',
      message: 'arquivo inválido',
      details: { campo: 'file', limiteBytes: 10485760, permitido: ['application/pdf'] },
    };

    const parsed = UploadErrorSchema.safeParse(payload);

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.details).toEqual(payload.details);
    }
  });

  it('rejeita erro sem message', () => {
    const parsed = UploadErrorSchema.safeParse({ code: 'UPSTREAM_ERROR' });

    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues.some((i) => i.path.includes('message'))).toBe(true);
    }
  });

  it('rejeita details que não seja objeto', () => {
    const parsed = UploadErrorSchema.safeParse({
      code: 'UPSTREAM_ERROR',
      message: 'falha',
      details: 'texto solto',
    });

    expect(parsed.success).toBe(false);
  });

  it('o corpo emitido pelo error-handler para uma AppError satisfaz o schema', () => {
    // Fecha o ciclo entre as duas unidades deste spec: a forma que o handler monta
    // (`{ code, message, details }`) tem de ser exatamente a que o schema valida.
    const err = new UploadValidationError('arquivo inválido', { campo: 'file' });
    const corpo = { code: err.code, message: err.message, details: err.details };

    expect(UploadErrorSchema.safeParse(corpo).success).toBe(true);
  });
});
