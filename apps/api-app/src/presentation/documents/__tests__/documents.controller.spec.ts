import { beforeEach, describe, expect, it, vi } from 'vitest';

const envMock = vi.hoisted(() => ({
  UPLOAD_MAX_FILE_SIZE_BYTES: 500 * 1024 * 1024,
  S3_DOCUMENTS_BUCKET: 'aira-documents',
}));
vi.mock('../../../config/env', () => ({ env: envMock }));

import { DocumentsController } from '../documents.controller';
import { DocumentValidationError, UploadValidationError } from '../../../domain/errors';

const PDF = 'application/pdf';
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

// Test double: o `any` é deliberado. Tipar a fábrica com a interface real obrigaria a
// implementar métodos que o teste não usa, e o `vi.fn()` inferiria assinatura vazia —
// que é de onde vinham os erros de `mock.calls[0][0]` e `mockResolvedValue(null)`.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeDeps(): any {
  const uploader = {
    streamUpload: vi.fn(async () => ({
      bucket: 'aira-documents',
      key: 'k',
      etag: 'etag-1',
      size: 1024,
    })),
  };
  const updateStatus = { execute: vi.fn(async () => undefined) };
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  return { uploader, updateStatus, logger };
}

function makeController(deps = makeDeps()) {
  return {
    controller: new DocumentsController(
      deps.uploader as never,
      deps.updateStatus as never,
      deps.logger as never
    ),
    ...deps,
  };
}

/** Chama o upload com os headers, deixando os válidos como padrão. */
function upload(
  controller: DocumentsController,
  overrides: Partial<{
    fileName: string;
    mime: string;
    size: string;
    tenant: string;
    correlationId: string;
  }> = {}
) {
  return controller.upload(
    {} as never,
    overrides.correlationId ?? 'corr-1',
    overrides.fileName ?? 'contrato.pdf',
    overrides.mime ?? PDF,
    overrides.size ?? '1024',
    overrides.tenant ?? 'tenant-1'
  );
}

describe('DocumentsController', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    envMock.UPLOAD_MAX_FILE_SIZE_BYTES = 500 * 1024 * 1024;
  });

  describe('POST upload', () => {
    it('monta a chave do S3 isolada por tenant e devolve o correlationId', async () => {
      const { controller, uploader } = makeController();

      const out = await upload(controller);

      const args = uploader.streamUpload.mock.calls[0]![0];
      // ⚠️ O prefixo por tenant é o que garante o isolamento no bucket compartilhado.
      expect(args.key).toMatch(/^tenants\/tenant-1\/documents\/[0-9a-f-]{36}\/contrato\.pdf$/);
      expect(args.bucket).toBe('aira-documents');
      expect(args.contentType).toBe(PDF);
      expect(out).toMatchObject({ etag: 'etag-1', correlationId: 'corr-1' });
    });

    it('decodifica o nome do arquivo vindo percent-encoded no header', async () => {
      const { controller, uploader } = makeController();

      await upload(controller, { fileName: 'Relat%C3%B3rio%20Final.pdf' });

      expect(uploader.streamUpload.mock.calls[0]![0].key).toContain('Relatório Final.pdf');
    });

    it('sem x-tenant-id o arquivo vai para o prefixo "unknown", não para a raiz', async () => {
      const { controller, uploader } = makeController();

      await upload(controller, { tenant: '' });

      expect(uploader.streamUpload.mock.calls[0]![0].key).toMatch(/^tenants\/unknown\//);
    });

    it('propaga tenant, documentId e correlationId como metadados do objeto', async () => {
      const { controller, uploader } = makeController();

      await upload(controller);

      const { metadata, key } = uploader.streamUpload.mock.calls[0]![0];
      expect(metadata['tenant-id']).toBe('tenant-1');
      expect(metadata['correlation-id']).toBe('corr-1');
      // O documentId dos metadados é o MESMO que entra na chave.
      expect(key).toContain(metadata['document-id']);
    });

    it('aceita os outros mimes da lista', async () => {
      const { controller, uploader } = makeController();

      await upload(controller, { mime: DOCX, fileName: 'a.docx' });

      expect(uploader.streamUpload).toHaveBeenCalled();
    });

    it.each([
      ['sem x-file-name', { fileName: '' }],
      ['sem x-file-mime', { mime: '' }],
      ['mime não permitido', { mime: 'application/x-msdownload' }],
      ['tamanho não numérico', { size: 'abc' }],
      ['tamanho zero', { size: '0' }],
      ['tamanho negativo', { size: '-1' }],
      ['tamanho vazio', { size: '' }],
    ])('rejeita %s antes de tocar no S3', async (_caso, overrides) => {
      const { controller, uploader } = makeController();

      await expect(upload(controller, overrides)).rejects.toThrow(UploadValidationError);
      expect(uploader.streamUpload).not.toHaveBeenCalled();
    });

    it('rejeita arquivo acima do limite declarado, sem subir nada', async () => {
      envMock.UPLOAD_MAX_FILE_SIZE_BYTES = 1000;
      const { controller, uploader } = makeController();

      await expect(upload(controller, { size: '1001' })).rejects.toThrow(UploadValidationError);
      expect(uploader.streamUpload).not.toHaveBeenCalled();
    });

    it('aceita exatamente o limite — a comparação é estritamente maior', async () => {
      envMock.UPLOAD_MAX_FILE_SIZE_BYTES = 1000;
      const { controller, uploader } = makeController();

      await upload(controller, { size: '1000' });

      expect(uploader.streamUpload).toHaveBeenCalled();
    });
  });

  describe('PATCH status', () => {
    it.each(['PROCESSING', 'INDEXED', 'FAILED'])('aplica o status %s', async (status) => {
      const { controller, updateStatus } = makeController();

      const out = await controller.patchStatus('doc-1', { body: { status } } as never);

      expect(updateStatus.execute).toHaveBeenCalledWith({ documentId: 'doc-1', status });
      expect(out).toEqual({ documentId: 'doc-1', status });
    });

    it('⚠️ PENDING existe no enum de domínio mas NÃO é aceito por esta rota', async () => {
      const { controller, updateStatus } = makeController();

      // O pipeline só reporta transições que ele mesmo causa; voltar para PENDING
      // seria o worker desfazendo estado, e o DTO fecha essa porta de propósito.
      await expect(
        controller.patchStatus('doc-1', { body: { status: 'PENDING' } } as never)
      ).rejects.toThrow(DocumentValidationError);
      expect(updateStatus.execute).not.toHaveBeenCalled();
    });

    it.each([
      ['status fora do enum', { status: 'inventado' }],
      ['status em minúsculas', { status: 'indexed' }],
      ['body sem status', {}],
      ['body nulo', null],
    ])('rejeita %s sem chamar o use case', async (_caso, body) => {
      const { controller, updateStatus } = makeController();

      await expect(controller.patchStatus('doc-1', { body } as never)).rejects.toThrow(
        DocumentValidationError
      );
      expect(updateStatus.execute).not.toHaveBeenCalled();
    });
  });
});
