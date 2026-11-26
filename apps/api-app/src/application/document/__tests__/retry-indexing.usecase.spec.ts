import { vi } from 'vitest';

vi.mock('../../../config/env', () => ({
  env: {
    SQS_AI_QUEUE_URL: 'http://localhost:4566/queue/sqs-ai',
    USE_SERVERLESS_RAG_PIPELINE: true,
  },
}));

import { RetryIndexingUseCase } from '../retry-indexing.usecase';
import { InMemoryDocumentRepository } from '../../../infrastructure/persistence/__tests__/in-memory-document.repository';
import { Document, DocumentIndexingStatus } from '../../../domain/document';
import { DocumentNotFoundError } from '../../../domain/errors';
import type { QueuePort } from '../../ports/queue.port';
import type { IndexingSignalPort } from '../../ports/indexing-signal.port';
import type { PipelineDispatcherService } from '../pipeline-dispatcher.service';
import { env } from '../../../config/env';

class FakeQueuePort implements QueuePort {
  messages: Array<{ queueUrl: string; message: { type: string; payload: Record<string, unknown> } }> = [];

  async send(queueUrl: string, message: { type: string; payload: Record<string, unknown> }): Promise<void> {
    this.messages.push({ queueUrl, message });
  }
}

function makeDoc(overrides: Partial<{ id: string; tenantId: string; workspaceId: string }> = {}) {
  const doc = Document.create({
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
  doc.markIndexFailed();
  return doc;
}

describe('RetryIndexingUseCase', () => {
  let useCase: RetryIndexingUseCase;
  let repo: InMemoryDocumentRepository;
  let queue: FakeQueuePort;
  let indexingSignal: IndexingSignalPort;
  let pipelineDispatcher: PipelineDispatcherService;

  beforeEach(() => {
    repo = new InMemoryDocumentRepository();
    queue = new FakeQueuePort();
    indexingSignal = { notifyWork: vi.fn() };
    pipelineDispatcher = { dispatch: vi.fn() } as unknown as PipelineDispatcherService;
    useCase = new RetryIndexingUseCase(repo, queue, indexingSignal, pipelineDispatcher);
  });

  it('deve marcar documento como PENDING e publicar evento na fila', async () => {
    await repo.create(makeDoc());

    await useCase.execute({
      tenantId: 'tenant-001',
      workspaceId: 'ws-001',
      documentId: 'doc-001',
    });

    const doc = await repo.findById('doc-001');
    expect(doc!.indexingStatus).toBe(DocumentIndexingStatus.PENDING);
    expect(queue.messages).toHaveLength(1);
    expect(queue.messages[0].message.type).toBe('DOCUMENT_UPLOADED');
    expect(queue.messages[0].message.payload.documentId).toBe('doc-001');
    expect(indexingSignal.notifyWork).toHaveBeenCalled();
  });

  it('deve rejeitar documento inexistente', async () => {
    await expect(
      useCase.execute({
        tenantId: 'tenant-001',
        workspaceId: 'ws-001',
        documentId: 'nope',
      }),
    ).rejects.toThrow(DocumentNotFoundError);
  });

  it('não deve publicar na fila se SQS_AI_QUEUE_URL não estiver definida (legacy mode)', async () => {
    await repo.create(makeDoc());

    const original = env.SQS_AI_QUEUE_URL;
    (env as Record<string, unknown>).SQS_AI_QUEUE_URL = undefined;

    await useCase.execute({
      tenantId: 'tenant-001',
      workspaceId: 'ws-001',
      documentId: 'doc-001',
    });

    (env as Record<string, unknown>).SQS_AI_QUEUE_URL = original;

    const doc = await repo.findById('doc-001');
    expect(doc!.indexingStatus).toBe(DocumentIndexingStatus.PENDING);
    expect(queue.messages).toHaveLength(0);
    expect(indexingSignal.notifyWork).not.toHaveBeenCalled();
  });

  it('deve chamar pipelineDispatcher.dispatch quando USE_SERVERLESS_RAG_PIPELINE=false', async () => {
    await repo.create(makeDoc());

    const originalLegacy = (env as Record<string, unknown>).USE_SERVERLESS_RAG_PIPELINE;
    (env as Record<string, unknown>).USE_SERVERLESS_RAG_PIPELINE = false;

    await useCase.execute({
      tenantId: 'tenant-001',
      workspaceId: 'ws-001',
      documentId: 'doc-001',
    });

    (env as Record<string, unknown>).USE_SERVERLESS_RAG_PIPELINE = originalLegacy;

    expect(pipelineDispatcher.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-001',
        workspaceId: 'ws-001',
        documentId: 'doc-001',
      }),
    );
    expect(queue.messages).toHaveLength(0);
  });
});
