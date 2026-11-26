import { ProcessDocumentPipelineUseCase } from '../process-document-pipeline.usecase';
import { InMemoryDocumentRepository } from '../../../infrastructure/persistence/__tests__/in-memory-document.repository';
import { FakeTextExtractorPort } from './fake-text-extractor.port';
import { TextChunker } from '../../../infrastructure/text/text-chunker';
import { IndexDocumentUseCase } from '../../vectors/index-document.usecase';
import { Document, DocumentIndexingStatus } from '../../../domain/document';

function makeFakeLogger() {
  return { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as any;
}

function makeFakeIndexDocumentUseCase() {
  return { execute: vi.fn().mockResolvedValue({ indexed: 2, skipped: 0 }) } as unknown as IndexDocumentUseCase;
}

function makeDocument(overrides?: Partial<{ id: string; tenantId: string }>): Document {
  return Document.create({
    id: overrides?.id ?? 'doc-001',
    tenantId: overrides?.tenantId ?? 'tenant-001',
    workspaceId: 'workspace-001',
    title: 'test.pdf',
    fileName: 'test.pdf',
    mimeType: 'application/pdf',
    fileSize: 1024,
    s3Bucket: 'bucket',
    s3Key: 'tenants/tenant-001/documents/doc-001/test.pdf',
  });
}

describe('ProcessDocumentPipelineUseCase', () => {
  let useCase: ProcessDocumentPipelineUseCase;
  let docRepo: InMemoryDocumentRepository;
  let extractor: FakeTextExtractorPort;
  let indexDocument: IndexDocumentUseCase;

  beforeEach(() => {
    docRepo = new InMemoryDocumentRepository();
    extractor = new FakeTextExtractorPort();
    indexDocument = makeFakeIndexDocumentUseCase();
    useCase = new ProcessDocumentPipelineUseCase(
      docRepo,
      extractor,
      new TextChunker(),
      indexDocument,
      makeFakeLogger(),
    );
  });

  it('deve extrair texto, chunkar e indexar documento com sucesso', async () => {
    const doc = makeDocument();
    await docRepo.create(doc);

    await useCase.execute({
      tenantId: 'tenant-001',
      workspaceId: 'workspace-001',
      documentId: 'doc-001',
      s3Bucket: 'bucket',
      s3Key: 'tenants/tenant-001/documents/doc-001/test.pdf',
    });

    const updated = await docRepo.findById('doc-001');
    expect(updated!.indexingStatus).toBe(DocumentIndexingStatus.INDEXED);
    expect(indexDocument.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-001',
        workspaceId: 'workspace-001',
        assetId: 'doc-001',
      }),
    );
  });

  it('deve marcar PROCESSING antes de iniciar extração', async () => {
    const doc = makeDocument();
    await docRepo.create(doc);

    let statusDuringExtraction: DocumentIndexingStatus | undefined;
    extractor.result = 'Some text';
    const originalExtract = extractor.extract.bind(extractor);
    extractor.extract = async (b, k) => {
      const current = await docRepo.findById('doc-001');
      statusDuringExtraction = current?.indexingStatus;
      return originalExtract(b, k);
    };

    await useCase.execute({
      tenantId: 'tenant-001',
      workspaceId: 'workspace-001',
      documentId: 'doc-001',
      s3Bucket: 'bucket',
      s3Key: 'key',
    });

    expect(statusDuringExtraction).toBe(DocumentIndexingStatus.PROCESSING);
  });

  it('deve marcar FAILED quando extração falhar', async () => {
    const doc = makeDocument();
    await docRepo.create(doc);
    extractor.shouldFail = true;

    await expect(
      useCase.execute({
        tenantId: 'tenant-001',
        workspaceId: 'workspace-001',
        documentId: 'doc-001',
        s3Bucket: 'bucket',
        s3Key: 'key',
      }),
    ).rejects.toThrow('extraction failed');

    const updated = await docRepo.findById('doc-001');
    expect(updated!.indexingStatus).toBe(DocumentIndexingStatus.FAILED);
  });

  it('deve marcar FAILED quando nenhum texto é extraído', async () => {
    const doc = makeDocument();
    await docRepo.create(doc);
    extractor.result = '';

    await useCase.execute({
      tenantId: 'tenant-001',
      workspaceId: 'workspace-001',
      documentId: 'doc-001',
      s3Bucket: 'bucket',
      s3Key: 'key',
    });

    const updated = await docRepo.findById('doc-001');
    expect(updated!.indexingStatus).toBe(DocumentIndexingStatus.FAILED);
    expect(indexDocument.execute).not.toHaveBeenCalled();
  });

  it('deve rejeitar documento não encontrado', async () => {
    await expect(
      useCase.execute({
        tenantId: 'tenant-001',
        workspaceId: 'workspace-001',
        documentId: 'nope',
        s3Bucket: 'bucket',
        s3Key: 'key',
      }),
    ).rejects.toThrow('documento não encontrado');
  });

  it('deve rejeitar documento de outro tenant', async () => {
    const doc = makeDocument();
    await docRepo.create(doc);

    await expect(
      useCase.execute({
        tenantId: 'tenant-OTHER',
        workspaceId: 'workspace-001',
        documentId: 'doc-001',
        s3Bucket: 'bucket',
        s3Key: 'key',
      }),
    ).rejects.toThrow('documento não encontrado');
  });
});
