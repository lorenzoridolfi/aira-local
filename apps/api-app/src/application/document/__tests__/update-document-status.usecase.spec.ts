import { UpdateDocumentStatusUseCase } from '../update-document-status.usecase';
import { InMemoryDocumentRepository } from '../../../infrastructure/persistence/__tests__/in-memory-document.repository';
import { FakeQueuePort } from '../../upload/__tests__/fake-queue.port';
import { Document, DocumentIndexingStatus } from '../../../domain/document';
import { DocumentNotFoundError } from '../../../domain/errors';
import { WS_EVENTS } from '../../../config/constants';

vi.mock('../../../config/env', () => ({
  env: {
    SQS_WEBSOCKET_DISPATCH_URL: 'https://sqs.us-east-1.amazonaws.com/123/ws-dispatch',
  },
}));

function makeDoc(overrides: Partial<{ id: string; tenantId: string; workspaceId: string }> = {}) {
  return Document.create({
    id: overrides.id ?? 'doc-001',
    tenantId: overrides.tenantId ?? 'tenant-001',
    workspaceId: overrides.workspaceId ?? 'ws-001',
    title: 'Test Doc',
    fileName: 'doc.pdf',
    mimeType: 'application/pdf',
    fileSize: 2048,
    s3Bucket: 'bucket',
    s3Key: 'key/doc.pdf',
  });
}

describe('UpdateDocumentStatusUseCase', () => {
  let useCase: UpdateDocumentStatusUseCase;
  let repo: InMemoryDocumentRepository;
  let queue: FakeQueuePort;

  beforeEach(() => {
    repo = new InMemoryDocumentRepository();
    queue = new FakeQueuePort();
    useCase = new UpdateDocumentStatusUseCase(repo, queue);
  });

  it('deve transicionar para PROCESSING', async () => {
    await repo.create(makeDoc());

    await useCase.execute({
      documentId: 'doc-001',
      status: DocumentIndexingStatus.PROCESSING,
    });

    const doc = await repo.findById('doc-001');
    expect(doc!.indexingStatus).toBe(DocumentIndexingStatus.PROCESSING);
  });

  it('deve transicionar para INDEXED', async () => {
    await repo.create(makeDoc());

    await useCase.execute({
      documentId: 'doc-001',
      status: DocumentIndexingStatus.INDEXED,
    });

    const doc = await repo.findById('doc-001');
    expect(doc!.indexingStatus).toBe(DocumentIndexingStatus.INDEXED);
  });

  it('deve transicionar para FAILED', async () => {
    await repo.create(makeDoc());

    await useCase.execute({
      documentId: 'doc-001',
      status: DocumentIndexingStatus.FAILED,
    });

    const doc = await repo.findById('doc-001');
    expect(doc!.indexingStatus).toBe(DocumentIndexingStatus.FAILED);
  });

  it('deve rejeitar documento inexistente', async () => {
    await expect(
      useCase.execute({
        documentId: 'nope',
        status: DocumentIndexingStatus.PROCESSING,
      }),
    ).rejects.toThrow(DocumentNotFoundError);
  });

  it('deve rejeitar status PENDING como transição', async () => {
    await repo.create(makeDoc());

    await expect(
      useCase.execute({
        documentId: 'doc-001',
        status: DocumentIndexingStatus.PENDING,
      }),
    ).rejects.toThrow(DocumentNotFoundError);
  });

  it('deve emitir evento WebSocket ao atualizar status', async () => {
    await repo.create(makeDoc());

    await useCase.execute({
      documentId: 'doc-001',
      status: DocumentIndexingStatus.INDEXED,
    });

    expect(queue.messages).toHaveLength(1);
    expect(queue.messages[0].queueUrl).toBe(
      'https://sqs.us-east-1.amazonaws.com/123/ws-dispatch',
    );
    expect(queue.messages[0].message.type).toBe(WS_EVENTS.DOCUMENT_STATUS_CHANGED);
    expect(queue.messages[0].message.payload).toMatchObject({
      tenantId: 'tenant-001',
      workspaceId: 'ws-001',
      channel: 'workspace:ws-001',
      event: WS_EVENTS.DOCUMENT_STATUS_CHANGED,
      data: {
        documentId: 'doc-001',
        status: DocumentIndexingStatus.INDEXED,
        workspaceId: 'ws-001',
      },
    });
  });

  it('não deve emitir evento quando SQS_WEBSOCKET_DISPATCH_URL não está configurado', async () => {
    vi.resetModules();
    vi.doMock('../../../config/env', () => ({
      env: { SQS_WEBSOCKET_DISPATCH_URL: undefined },
    }));
    const { UpdateDocumentStatusUseCase: Fresh } = await import('../update-document-status.usecase');
    const freshQueue = new FakeQueuePort();
    const freshUseCase = new Fresh(repo, freshQueue);

    await repo.create(makeDoc({ id: 'doc-002' }));
    await freshUseCase.execute({
      documentId: 'doc-002',
      status: DocumentIndexingStatus.PROCESSING,
    });

    expect(freshQueue.messages).toHaveLength(0);
  });
});
