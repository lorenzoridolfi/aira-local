import { Upload } from '../upload.entity';
import { UploadStatus } from '../upload-status.enum';
import { UploadValidationError } from '../../errors';

function makeValidInput(overrides: Record<string, unknown> = {}) {
  return {
    id: 'upload-001',
    tenantId: 'tenant-001',
    fileName: 'relatorio.pdf',
    mimeType: 'application/pdf',
    fileSize: 10 * 1024 * 1024,
    s3UploadId: 's3-upload-id',
    s3Bucket: 'aira-documents-local',
    s3Key: 'tenants/tenant-001/documents/upload-001/relatorio.pdf',
    chunkSizeBytes: 5 * 1024 * 1024,
    ...overrides,
  };
}

describe('Upload Entity', () => {
  describe('create', () => {
    it('deve criar upload com status INITIATED para MIME válido', () => {
      const upload = Upload.create(makeValidInput());

      expect(upload.id).toBe('upload-001');
      expect(upload.tenantId).toBe('tenant-001');
      expect(upload.status).toBe(UploadStatus.INITIATED);
      expect(upload.fileName).toBe('relatorio.pdf');
      expect(upload.totalParts).toBe(2);
      expect(upload.parts).toHaveLength(0);
    });

    it('deve calcular totalParts corretamente com ceil', () => {
      const upload = Upload.create(makeValidInput({ fileSize: 12 * 1024 * 1024 }));
      expect(upload.totalParts).toBe(3);
    });

    it('deve rejeitar MIME não permitido', () => {
      expect(() => Upload.create(makeValidInput({ mimeType: 'application/x-msdownload' })))
        .toThrow(UploadValidationError);
    });

    it('deve rejeitar fileSize > 500 MB', () => {
      expect(() => Upload.create(makeValidInput({ fileSize: 501 * 1024 * 1024 })))
        .toThrow(UploadValidationError);
    });

    it('deve rejeitar fileSize <= 0', () => {
      expect(() => Upload.create(makeValidInput({ fileSize: 0 })))
        .toThrow(UploadValidationError);
    });

    it('deve rejeitar fileName vazio', () => {
      expect(() => Upload.create(makeValidInput({ fileName: '' })))
        .toThrow(UploadValidationError);
    });

    it('deve sanitizar fileName removendo caracteres inseguros', () => {
      const upload = Upload.create(makeValidInput({ fileName: 'relat<ório>.pdf' }));
      expect(upload.fileName).toBe('relatrio.pdf');
    });

    it('deve gerar S3 key com prefixo do tenantId', () => {
      const upload = Upload.create(makeValidInput());
      expect(upload.s3Key).toContain('tenant-001');
    });

    it('deve aceitar todos os MIME types válidos', () => {
      const mimeTypes = [
        'image/png',
        'image/jpeg',
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ];
      for (const mimeType of mimeTypes) {
        expect(() => Upload.create(makeValidInput({ mimeType }))).not.toThrow();
      }
    });
  });

  describe('validatePartUpload', () => {
    it('deve aceitar part válido em upload INITIATED', () => {
      const upload = Upload.create(makeValidInput());
      expect(() => upload.validatePartUpload(1, 5 * 1024 * 1024)).not.toThrow();
    });

    it('deve rejeitar partNumber < 1', () => {
      const upload = Upload.create(makeValidInput());
      expect(() => upload.validatePartUpload(0, 5 * 1024 * 1024))
        .toThrow(UploadValidationError);
    });

    it('deve rejeitar partNumber > totalParts', () => {
      const upload = Upload.create(makeValidInput());
      expect(() => upload.validatePartUpload(3, 5 * 1024 * 1024))
        .toThrow(UploadValidationError);
    });

    it('deve rejeitar chunk < 5 MB que não é o último', () => {
      const upload = Upload.create(makeValidInput({ fileSize: 15 * 1024 * 1024 }));
      expect(() => upload.validatePartUpload(1, 1024))
        .toThrow(UploadValidationError);
    });

    it('deve aceitar chunk < 5 MB se for o último part', () => {
      const upload = Upload.create(makeValidInput({ fileSize: 7 * 1024 * 1024 }));
      expect(() => upload.validatePartUpload(2, 2 * 1024 * 1024)).not.toThrow();
    });
  });

  describe('registerPart', () => {
    it('deve transicionar status para IN_PROGRESS ao registrar primeiro part', () => {
      const upload = Upload.create(makeValidInput());
      upload.registerPart({ partNumber: 1, etag: 'etag-1', size: 5 * 1024 * 1024, uploadedAt: new Date() });
      expect(upload.status).toBe(UploadStatus.IN_PROGRESS);
      expect(upload.parts).toHaveLength(1);
    });

    it('deve substituir part existente com mesmo partNumber', () => {
      const upload = Upload.create(makeValidInput());
      upload.registerPart({ partNumber: 1, etag: 'etag-old', size: 5 * 1024 * 1024, uploadedAt: new Date() });
      upload.registerPart({ partNumber: 1, etag: 'etag-new', size: 5 * 1024 * 1024, uploadedAt: new Date() });
      expect(upload.parts).toHaveLength(1);
      expect(upload.parts[0].etag).toBe('etag-new');
    });
  });

  describe('transições de estado', () => {
    it('deve rejeitar transição COMPLETED → IN_PROGRESS', () => {
      const upload = Upload.reconstitute({
        ...makeReconstitutedProps(),
        status: UploadStatus.COMPLETED,
      });
      expect(() =>
        upload.registerPart({ partNumber: 1, etag: 'x', size: 5 * 1024 * 1024, uploadedAt: new Date() })
      ).toThrow(UploadValidationError);
    });

    it('deve rejeitar abort de upload COMPLETED', () => {
      const upload = Upload.reconstitute({
        ...makeReconstitutedProps(),
        status: UploadStatus.COMPLETED,
      });
      expect(() => upload.markAborted()).toThrow(UploadValidationError);
    });

    it('deve permitir abort de upload INITIATED', () => {
      const upload = Upload.create(makeValidInput());
      expect(() => upload.markAborted()).not.toThrow();
      expect(upload.status).toBe(UploadStatus.ABORTED);
    });

    it('deve permitir abort de upload IN_PROGRESS', () => {
      const upload = Upload.create(makeValidInput());
      upload.registerPart({ partNumber: 1, etag: 'e', size: 5 * 1024 * 1024, uploadedAt: new Date() });
      expect(() => upload.markAborted()).not.toThrow();
      expect(upload.status).toBe(UploadStatus.ABORTED);
    });
  });

  describe('validateComplete', () => {
    it('deve aceitar quando todas as parts conferem', () => {
      const upload = Upload.create(makeValidInput());
      upload.registerPart({ partNumber: 1, etag: 'e1', size: 5 * 1024 * 1024, uploadedAt: new Date() });
      upload.registerPart({ partNumber: 2, etag: 'e2', size: 5 * 1024 * 1024, uploadedAt: new Date() });

      expect(() =>
        upload.validateComplete([
          { partNumber: 1, etag: 'e1' },
          { partNumber: 2, etag: 'e2' },
        ])
      ).not.toThrow();
    });

    it('deve rejeitar quando faltam parts', () => {
      const upload = Upload.create(makeValidInput());
      upload.registerPart({ partNumber: 1, etag: 'e1', size: 5 * 1024 * 1024, uploadedAt: new Date() });

      expect(() =>
        upload.validateComplete([{ partNumber: 1, etag: 'e1' }])
      ).toThrow(UploadValidationError);
    });

    it('deve rejeitar quando etag não confere', () => {
      const upload = Upload.create(makeValidInput());
      upload.registerPart({ partNumber: 1, etag: 'e1', size: 5 * 1024 * 1024, uploadedAt: new Date() });
      upload.registerPart({ partNumber: 2, etag: 'e2', size: 5 * 1024 * 1024, uploadedAt: new Date() });

      expect(() =>
        upload.validateComplete([
          { partNumber: 1, etag: 'e1' },
          { partNumber: 2, etag: 'WRONG' },
        ])
      ).toThrow(UploadValidationError);
    });

    it('deve rejeitar se status não é IN_PROGRESS', () => {
      const upload = Upload.create(makeValidInput());
      expect(() =>
        upload.validateComplete([
          { partNumber: 1, etag: 'e1' },
          { partNumber: 2, etag: 'e2' },
        ])
      ).toThrow(UploadValidationError);
    });
  });

  describe('markCompleted', () => {
    it('deve atualizar status e completedAt', () => {
      const upload = Upload.create(makeValidInput());
      upload.registerPart({ partNumber: 1, etag: 'e1', size: 5 * 1024 * 1024, uploadedAt: new Date() });
      upload.registerPart({ partNumber: 2, etag: 'e2', size: 5 * 1024 * 1024, uploadedAt: new Date() });
      upload.markCompleted();

      expect(upload.status).toBe(UploadStatus.COMPLETED);
      expect(upload.completedAt).toBeInstanceOf(Date);
    });
  });

  describe('uploadedPartNumbers', () => {
    it('deve retornar array ordenado dos part numbers enviados', () => {
      const upload = Upload.create(makeValidInput({ fileSize: 15 * 1024 * 1024 }));
      upload.registerPart({ partNumber: 3, etag: 'e3', size: 5 * 1024 * 1024, uploadedAt: new Date() });
      upload.registerPart({ partNumber: 1, etag: 'e1', size: 5 * 1024 * 1024, uploadedAt: new Date() });

      expect(upload.uploadedPartNumbers).toEqual([1, 3]);
    });
  });
});

function makeReconstitutedProps() {
  return {
    id: 'upload-001',
    tenantId: 'tenant-001',
    workspaceId: 'workspace-001',
    status: UploadStatus.INITIATED,
    fileName: 'relatorio.pdf',
    mimeType: 'application/pdf',
    fileSize: 10 * 1024 * 1024,
    s3UploadId: 's3-upload-id',
    s3Bucket: 'aira-documents-local',
    s3Key: 'tenants/tenant-001/documents/upload-001/relatorio.pdf',
    totalParts: 2,
    parts: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    completedAt: null,
  };
}
