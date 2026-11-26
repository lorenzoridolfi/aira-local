import { RenameDocumentUseCase } from '../rename-document.usecase';
import { InMemoryDocumentRepository } from '../../../infrastructure/persistence/__tests__/in-memory-document.repository';
import { Document } from '../../../domain/document';
import { DocumentNotFoundError } from '../../../domain/errors';

function makeDoc() {
  return Document.create({
    id: 'doc-001',
    tenantId: 'tenant-001',
    workspaceId: 'ws-001',
    title: 'Título Original',
    fileName: 'doc.pdf',
    mimeType: 'application/pdf',
    fileSize: 2048,
    s3Bucket: 'bucket',
    s3Key: 'key/doc.pdf',
  });
}

describe('RenameDocumentUseCase', () => {
  let useCase: RenameDocumentUseCase;
  let repo: InMemoryDocumentRepository;

  beforeEach(() => {
    repo = new InMemoryDocumentRepository();
    useCase = new RenameDocumentUseCase(repo);
  });

  it('deve renomear documento existente', async () => {
    await repo.create(makeDoc());

    await useCase.execute({
      tenantId: 'tenant-001',
      documentId: 'doc-001',
      title: 'Novo Título',
    });

    const updated = await repo.findByIdAndTenant('doc-001', 'tenant-001');
    expect(updated!.title).toBe('Novo Título');
  });

  it('deve rejeitar documento inexistente', async () => {
    await expect(
      useCase.execute({ tenantId: 'tenant-001', documentId: 'nope', title: 'X' }),
    ).rejects.toThrow(DocumentNotFoundError);
  });

  it('deve rejeitar documento de outro tenant', async () => {
    await repo.create(makeDoc());

    await expect(
      useCase.execute({ tenantId: 'tenant-OTHER', documentId: 'doc-001', title: 'X' }),
    ).rejects.toThrow(DocumentNotFoundError);
  });
});
