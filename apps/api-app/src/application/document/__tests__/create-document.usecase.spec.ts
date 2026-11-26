import { CreateDocumentUseCase, type CreateDocumentInput } from '../create-document.usecase';
import { InMemoryDocumentRepository } from '../../../infrastructure/persistence/__tests__/in-memory-document.repository';
import { DocumentIndexingStatus } from '../../../domain/document';

function makeValidInput(overrides: Partial<CreateDocumentInput> = {}): CreateDocumentInput {
  return {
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

describe('CreateDocumentUseCase', () => {
  let useCase: CreateDocumentUseCase;
  let repo: InMemoryDocumentRepository;

  beforeEach(() => {
    repo = new InMemoryDocumentRepository();
    useCase = new CreateDocumentUseCase(repo);
  });

  it('deve criar documento e retornar documentId', async () => {
    const result = await useCase.execute(makeValidInput());

    expect(result.documentId).toBeDefined();
    expect(repo.documents).toHaveLength(1);
    expect(repo.documents[0].id).toBe(result.documentId);
  });

  it('deve persistir todos os campos corretamente', async () => {
    const input = makeValidInput({ metadata: { pages: 42 } });
    await useCase.execute(input);

    const doc = repo.documents[0];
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
    expect(doc.metadata).toEqual({ pages: 42 });
    expect(doc.indexingStatus).toBe(DocumentIndexingStatus.PENDING);
    expect(doc.deletedAt).toBeNull();
  });

  it('deve criar documento sem uploadId', async () => {
    const input = makeValidInput({ uploadId: undefined });
    await useCase.execute(input);

    expect(repo.documents[0].uploadId).toBeNull();
  });

  it('deve criar documento sem metadata', async () => {
    const input = makeValidInput({ metadata: undefined });
    await useCase.execute(input);

    expect(repo.documents[0].metadata).toBeNull();
  });

  it('deve gerar IDs únicos para cada documento', async () => {
    const result1 = await useCase.execute(makeValidInput());
    const result2 = await useCase.execute(makeValidInput({ uploadId: 'upload-002' }));

    expect(result1.documentId).not.toBe(result2.documentId);
  });
});
