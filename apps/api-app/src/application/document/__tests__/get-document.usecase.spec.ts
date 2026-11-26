import { GetDocumentUseCase } from '../get-document.usecase';
import { InMemoryDocumentRepository } from '../../../infrastructure/persistence/__tests__/in-memory-document.repository';
import { Document } from '../../../domain/document';
import { DocumentNotFoundError } from '../../../domain/errors';
import type { DocumentUrlPort } from '../ports/document-url.port';

const fakeUrlService: DocumentUrlPort = {
  generateSignedUrl: async (bucket, key) => `https://signed.test/${bucket}/${key}`,
};

function makeDoc(id = 'doc-001') {
  return Document.create({
    id,
    tenantId: 'tenant-001',
    workspaceId: 'ws-001',
    title: 'Meu Documento',
    fileName: 'doc.pdf',
    mimeType: 'application/pdf',
    fileSize: 2048,
    s3Bucket: 'bucket',
    s3Key: 'key/doc.pdf',
    s3Etag: '"etag"',
  });
}

describe('GetDocumentUseCase', () => {
  let useCase: GetDocumentUseCase;
  let repo: InMemoryDocumentRepository;

  beforeEach(() => {
    repo = new InMemoryDocumentRepository();
    useCase = new GetDocumentUseCase(repo, fakeUrlService);
  });

  it('deve retornar documento existente com signedUrl', async () => {
    await repo.create(makeDoc());

    const result = await useCase.execute({ tenantId: 'tenant-001', documentId: 'doc-001' });

    expect(result.id).toBe('doc-001');
    expect(result.title).toBe('Meu Documento');
    expect(result.signedUrl).toBe('https://signed.test/bucket/key/doc.pdf');
  });

  it('deve rejeitar documento inexistente', async () => {
    await expect(
      useCase.execute({ tenantId: 'tenant-001', documentId: 'nope' }),
    ).rejects.toThrow(DocumentNotFoundError);
  });

  it('deve rejeitar documento de outro tenant', async () => {
    await repo.create(makeDoc());

    await expect(
      useCase.execute({ tenantId: 'tenant-OTHER', documentId: 'doc-001' }),
    ).rejects.toThrow(DocumentNotFoundError);
  });

  it('deve rejeitar documento soft-deleted', async () => {
    const doc = makeDoc();
    doc.softDelete();
    await repo.create(doc);

    await expect(
      useCase.execute({ tenantId: 'tenant-001', documentId: 'doc-001' }),
    ).rejects.toThrow(DocumentNotFoundError);
  });
});
