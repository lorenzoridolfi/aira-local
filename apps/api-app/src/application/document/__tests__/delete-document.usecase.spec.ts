import { DeleteDocumentUseCase } from '../delete-document.usecase';
import { InMemoryDocumentRepository } from '../../../infrastructure/persistence/__tests__/in-memory-document.repository';
import { FakeStoragePort } from '../../upload/__tests__/fake-storage.port';
import { FakeQueuePort } from '../../upload/__tests__/fake-queue.port';
import { InMemoryVectorRepository } from '../../vectors/__tests__/fakes';
import { Document } from '../../../domain/document';
import { DocumentNotFoundError } from '../../../domain/errors';
import { EVENT_NAMES } from '../../../config/constants';

vi.mock('../../../config/env', () => ({
  env: {
    SQS_AI_QUEUE_URL: 'https://sqs.us-east-1.amazonaws.com/123/ai-queue',
  },
}));

function makeDoc(overrides?: Partial<{ id: string; tenantId: string }>) {
  return Document.create({
    id: overrides?.id ?? 'doc-001',
    tenantId: overrides?.tenantId ?? 'tenant-001',
    workspaceId: 'ws-001',
    title: 'Documento',
    fileName: 'doc.pdf',
    mimeType: 'application/pdf',
    fileSize: 2048,
    s3Bucket: 'bucket',
    s3Key: 'key/doc.pdf',
  });
}

describe('DeleteDocumentUseCase', () => {
  let useCase: DeleteDocumentUseCase;
  let repo: InMemoryDocumentRepository;
  let storage: FakeStoragePort;
  let vectors: InMemoryVectorRepository;
  let queue: FakeQueuePort;

  beforeEach(() => {
    repo = new InMemoryDocumentRepository();
    storage = new FakeStoragePort();
    vectors = new InMemoryVectorRepository();
    queue = new FakeQueuePort();
    useCase = new DeleteDocumentUseCase(repo, storage, vectors, queue);
  });

  it('deve deletar embeddings, S3 e registro do banco', async () => {
    const doc = makeDoc();
    await repo.create(doc);
    vectors.records.push({
      vectorId: 'vec-1',
      tenantId: 'tenant-001',
      workspaceId: 'ws-001',
      assetId: 'doc-001',
      chunkOrdinal: 0,
      contentHash: 'hash-1',
      embedding: [0.1, 0.2],
      metadata: {},
    });

    await useCase.execute({ tenantId: 'tenant-001', documentId: 'doc-001' });

    expect(vectors.records).toHaveLength(0);
    expect(storage.calls.find((c) => c.method === 'deleteObject')).toBeDefined();
    expect(repo.documents).toHaveLength(0);
  });

  it('deve publicar evento DOCUMENT_DELETED na fila SQS', async () => {
    const doc = makeDoc();
    await repo.create(doc);

    await useCase.execute({ tenantId: 'tenant-001', documentId: 'doc-001' });

    expect(queue.messages).toHaveLength(1);
    expect(queue.messages[0].message.type).toBe(EVENT_NAMES.DOCUMENT_DELETED);
    expect(queue.messages[0].message.payload).toMatchObject({
      tenantId: 'tenant-001',
      documentId: 'doc-001',
      workspaceId: 'ws-001',
    });
  });

  it('deve rejeitar documento inexistente', async () => {
    await expect(
      useCase.execute({ tenantId: 'tenant-001', documentId: 'nope' }),
    ).rejects.toThrow(DocumentNotFoundError);

    expect(storage.calls).toHaveLength(0);
    expect(queue.messages).toHaveLength(0);
  });

  it('deve rejeitar documento de outro tenant', async () => {
    await repo.create(makeDoc());

    await expect(
      useCase.execute({ tenantId: 'tenant-OTHER', documentId: 'doc-001' }),
    ).rejects.toThrow(DocumentNotFoundError);

    expect(repo.documents).toHaveLength(1);
  });

  it('não deve encontrar documento já deletado (double delete)', async () => {
    const doc = makeDoc();
    doc.softDelete();
    await repo.create(doc);

    await expect(
      useCase.execute({ tenantId: 'tenant-001', documentId: 'doc-001' }),
    ).rejects.toThrow(DocumentNotFoundError);
  });

  it('não deve deletar S3/banco se deleteByAsset falhar', async () => {
    const doc = makeDoc();
    await repo.create(doc);

    const original = vectors.deleteByAsset.bind(vectors);
    vectors.deleteByAsset = async () => { throw new Error('pgvector error'); };

    await expect(
      useCase.execute({ tenantId: 'tenant-001', documentId: 'doc-001' }),
    ).rejects.toThrow('pgvector error');

    expect(storage.calls).toHaveLength(0);
    expect(repo.documents).toHaveLength(1);

    vectors.deleteByAsset = original;
  });

  it('não deve deletar banco se S3 falhar', async () => {
    const doc = makeDoc();
    await repo.create(doc);
    storage.shouldFail = true;

    await expect(
      useCase.execute({ tenantId: 'tenant-001', documentId: 'doc-001' }),
    ).rejects.toThrow('S3 error');

    expect(repo.documents).toHaveLength(1);
  });
});
