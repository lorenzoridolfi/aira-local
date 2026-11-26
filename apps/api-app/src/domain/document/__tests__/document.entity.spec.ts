import { Document } from '../document.entity';
import { DocumentIndexingStatus } from '../document-indexing-status.enum';

function makeValidInput(overrides: Record<string, unknown> = {}) {
  return {
    id: 'doc-001',
    tenantId: 'tenant-001',
    workspaceId: 'workspace-001',
    uploadId: 'upload-001',
    title: 'Relatório Mensal',
    fileName: 'relatorio.pdf',
    mimeType: 'application/pdf',
    fileSize: 10 * 1024 * 1024,
    s3Bucket: 'aira-documents-local',
    s3Key: 'tenants/tenant-001/documents/upload-001/relatorio.pdf',
    s3Etag: '"abc123"',
    ...overrides,
  };
}

describe('Document Entity', () => {
  describe('create', () => {
    it('deve criar documento com status PENDING', () => {
      const doc = Document.create(makeValidInput());

      expect(doc.id).toBe('doc-001');
      expect(doc.tenantId).toBe('tenant-001');
      expect(doc.workspaceId).toBe('workspace-001');
      expect(doc.uploadId).toBe('upload-001');
      expect(doc.title).toBe('Relatório Mensal');
      expect(doc.fileName).toBe('relatorio.pdf');
      expect(doc.mimeType).toBe('application/pdf');
      expect(doc.fileSize).toBe(10 * 1024 * 1024);
      expect(doc.s3Bucket).toBe('aira-documents-local');
      expect(doc.s3Key).toBe('tenants/tenant-001/documents/upload-001/relatorio.pdf');
      expect(doc.s3Etag).toBe('"abc123"');
      expect(doc.indexingStatus).toBe(DocumentIndexingStatus.PENDING);
      expect(doc.metadata).toBeNull();
      expect(doc.deletedAt).toBeNull();
      expect(doc.isDeleted).toBe(false);
    });

    it('deve criar documento sem uploadId', () => {
      const doc = Document.create(makeValidInput({ uploadId: undefined }));

      expect(doc.uploadId).toBeNull();
    });

    it('deve criar documento com metadata', () => {
      const metadata = { pages: 42, language: 'pt-BR' };
      const doc = Document.create(makeValidInput({ metadata }));

      expect(doc.metadata).toEqual(metadata);
    });
  });

  describe('rename', () => {
    it('deve alterar o título do documento', () => {
      const doc = Document.create(makeValidInput());
      const before = doc.updatedAt;

      doc.rename('Novo Título');

      expect(doc.title).toBe('Novo Título');
      expect(doc.updatedAt.getTime()).toBeGreaterThanOrEqual(before.getTime());
    });
  });

  describe('indexing lifecycle', () => {
    it('deve transicionar PENDING → PROCESSING → INDEXED', () => {
      const doc = Document.create(makeValidInput());
      expect(doc.indexingStatus).toBe(DocumentIndexingStatus.PENDING);

      doc.markIndexing();
      expect(doc.indexingStatus).toBe(DocumentIndexingStatus.PROCESSING);

      doc.markIndexed();
      expect(doc.indexingStatus).toBe(DocumentIndexingStatus.INDEXED);
    });

    it('deve transicionar para FAILED', () => {
      const doc = Document.create(makeValidInput());
      doc.markIndexing();
      doc.markIndexFailed();

      expect(doc.indexingStatus).toBe(DocumentIndexingStatus.FAILED);
    });
  });

  describe('softDelete', () => {
    it('deve marcar deletedAt e isDeleted como true', () => {
      const doc = Document.create(makeValidInput());

      doc.softDelete();

      expect(doc.deletedAt).toBeInstanceOf(Date);
      expect(doc.isDeleted).toBe(true);
    });
  });

  describe('reconstitute', () => {
    it('deve reconstituir documento a partir de props', () => {
      const now = new Date();
      const doc = Document.reconstitute({
        id: 'doc-002',
        tenantId: 'tenant-001',
        workspaceId: 'workspace-001',
        uploadId: null,
        title: 'Doc reconstituído',
        fileName: 'doc.pdf',
        mimeType: 'application/pdf',
        fileSize: 5000,
        s3Bucket: 'bucket',
        s3Key: 'key',
        s3Etag: null,
        indexingStatus: DocumentIndexingStatus.INDEXED,
        metadata: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });

      expect(doc.id).toBe('doc-002');
      expect(doc.indexingStatus).toBe(DocumentIndexingStatus.INDEXED);
      expect(doc.uploadId).toBeNull();
    });
  });

  describe('toProps', () => {
    it('deve retornar cópia das props', () => {
      const doc = Document.create(makeValidInput());
      const props = doc.toProps();

      expect(props.id).toBe(doc.id);
      expect(props.title).toBe(doc.title);
      expect(props).not.toBe(doc);
    });
  });
});
