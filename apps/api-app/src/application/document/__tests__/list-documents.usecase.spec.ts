import { ListDocumentsUseCase } from '../list-documents.usecase';
import { InMemoryDocumentRepository } from '../../../infrastructure/persistence/__tests__/in-memory-document.repository';
import { Document } from '../../../domain/document';
import type { DocumentUrlPort } from '../ports/document-url.port';

const fakeUrlService: DocumentUrlPort = {
  generateSignedUrl: async (bucket, key) => `https://signed.test/${bucket}/${key}`,
};

function makeDoc(id: string, workspaceId = 'ws-001') {
  return Document.create({
    id,
    tenantId: 'tenant-001',
    workspaceId,
    title: `Doc ${id}`,
    fileName: `${id}.pdf`,
    mimeType: 'application/pdf',
    fileSize: 1024,
    s3Bucket: 'bucket',
    s3Key: `key/${id}`,
  });
}

describe('ListDocumentsUseCase', () => {
  let useCase: ListDocumentsUseCase;
  let repo: InMemoryDocumentRepository;

  beforeEach(() => {
    repo = new InMemoryDocumentRepository();
    useCase = new ListDocumentsUseCase(repo, fakeUrlService);
  });

  it('deve listar documentos de um workspace com paginação', async () => {
    await repo.create(makeDoc('doc-1'));
    await repo.create(makeDoc('doc-2'));
    await repo.create(makeDoc('doc-3'));

    const result = await useCase.execute({
      tenantId: 'tenant-001',
      workspaceId: 'ws-001',
      page: 1,
      limit: 2,
    });

    expect(result.data).toHaveLength(2);
    expect(result.total).toBe(3);
    expect(result.page).toBe(1);
    expect(result.limit).toBe(2);
  });

  it('deve retornar segunda página corretamente', async () => {
    await repo.create(makeDoc('doc-1'));
    await repo.create(makeDoc('doc-2'));
    await repo.create(makeDoc('doc-3'));

    const result = await useCase.execute({
      tenantId: 'tenant-001',
      workspaceId: 'ws-001',
      page: 2,
      limit: 2,
    });

    expect(result.data).toHaveLength(1);
    expect(result.total).toBe(3);
  });

  it('deve filtrar por workspace e incluir signedUrl', async () => {
    await repo.create(makeDoc('doc-1', 'ws-001'));
    await repo.create(makeDoc('doc-2', 'ws-002'));

    const result = await useCase.execute({
      tenantId: 'tenant-001',
      workspaceId: 'ws-001',
      page: 1,
      limit: 20,
    });

    expect(result.data).toHaveLength(1);
    expect(result.data[0]!.id).toBe('doc-1');
    expect(result.data[0]!.signedUrl).toBe('https://signed.test/bucket/key/doc-1');
  });

  it('deve filtrar por tenant', async () => {
    await repo.create(makeDoc('doc-1'));

    const result = await useCase.execute({
      tenantId: 'tenant-OTHER',
      workspaceId: 'ws-001',
      page: 1,
      limit: 20,
    });

    expect(result.data).toHaveLength(0);
    expect(result.total).toBe(0);
  });

  it('não deve retornar documentos soft-deleted', async () => {
    const doc = makeDoc('doc-1');
    doc.softDelete();
    await repo.create(doc);

    const result = await useCase.execute({
      tenantId: 'tenant-001',
      workspaceId: 'ws-001',
      page: 1,
      limit: 20,
    });

    expect(result.data).toHaveLength(0);
  });
});
