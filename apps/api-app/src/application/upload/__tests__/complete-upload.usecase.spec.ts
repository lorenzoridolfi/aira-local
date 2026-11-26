import { vi } from 'vitest';

const mockEnv = vi.hoisted(() => ({
  USE_SERVERLESS_RAG_PIPELINE: false as boolean | undefined,
  SQS_AI_QUEUE_URL: undefined as string | undefined,
}));

vi.mock('../../../config/env', () => ({
  env: mockEnv,
}));

import { CompleteUploadUseCase } from '../complete-upload.usecase';
import { CreateDocumentUseCase } from '../../document/create-document.usecase';
import { InMemoryUploadRepository } from '../../../infrastructure/persistence/__tests__/in-memory-upload.repository';
import { InMemoryDocumentRepository } from '../../../infrastructure/persistence/__tests__/in-memory-document.repository';
import { FakeStoragePort } from './fake-storage.port';
import { FakeQueuePort } from './fake-queue.port';
import { Upload, UploadStatus } from '../../../domain/upload';
import { UploadNotFoundError, UploadValidationError } from '../../../domain/errors';
import type { IndexingSignalPort } from '../../ports/indexing-signal.port';
import type { PipelineDispatcherService } from '../../document/pipeline-dispatcher.service';
import { env } from '../../../config/env';

function makeUploadWithParts(): Upload {
  return Upload.reconstitute({
    id: 'upload-001',
    tenantId: 'tenant-001',
    workspaceId: 'workspace-001',
    status: UploadStatus.IN_PROGRESS,
    fileName: 'doc.pdf',
    mimeType: 'application/pdf',
    fileSize: 10 * 1024 * 1024,
    s3UploadId: 's3-id',
    s3Bucket: 'bucket',
    s3Key: 'tenants/tenant-001/documents/upload-001/doc.pdf',
    totalParts: 2,
    parts: [
      { partNumber: 1, etag: 'etag-1', size: 5 * 1024 * 1024, uploadedAt: new Date() },
      { partNumber: 2, etag: 'etag-2', size: 5 * 1024 * 1024, uploadedAt: new Date() },
    ],
    createdAt: new Date(),
    updatedAt: new Date(),
    completedAt: null,
  });
}

describe('CompleteUploadUseCase', () => {
  let useCase: CompleteUploadUseCase;
  let repo: InMemoryUploadRepository;
  let docRepo: InMemoryDocumentRepository;
  let storage: FakeStoragePort;
  let queue: FakeQueuePort;
  let indexingSignal: IndexingSignalPort;
  let pipelineDispatcher: PipelineDispatcherService;

  beforeEach(() => {
    repo = new InMemoryUploadRepository();
    docRepo = new InMemoryDocumentRepository();
    storage = new FakeStoragePort();
    queue = new FakeQueuePort();
    indexingSignal = { notifyWork: vi.fn() };
    pipelineDispatcher = { dispatch: vi.fn() } as unknown as PipelineDispatcherService;
    (env as any).USE_SERVERLESS_RAG_PIPELINE = false;
    (env as any).SQS_AI_QUEUE_URL = undefined;
    const createDocument = new CreateDocumentUseCase(docRepo);
    useCase = new CompleteUploadUseCase(repo, storage, queue, indexingSignal, createDocument, pipelineDispatcher);
  });

  it('deve completar upload quando todas as parts estão corretas', async () => {
    await repo.create(makeUploadWithParts());

    const result = await useCase.execute({
      uploadId: 'upload-001',
      tenantId: 'tenant-001',
      parts: [
        { partNumber: 1, etag: 'etag-1' },
        { partNumber: 2, etag: 'etag-2' },
      ],
    });

    expect(result.etag).toBe('final-etag-abc');
    expect(result.uploadId).toBe('upload-001');
    expect(repo.uploads[0].status).toBe(UploadStatus.COMPLETED);
    expect(repo.uploads[0].completedAt).toBeInstanceOf(Date);
  });

  it('deve criar Document ao completar upload com workspaceId', async () => {
    await repo.create(makeUploadWithParts());

    const result = await useCase.execute({
      uploadId: 'upload-001',
      tenantId: 'tenant-001',
      parts: [
        { partNumber: 1, etag: 'etag-1' },
        { partNumber: 2, etag: 'etag-2' },
      ],
    });

    expect(result.documentId).toBeDefined();
    expect(docRepo.documents).toHaveLength(1);
    expect(docRepo.documents[0].workspaceId).toBe('workspace-001');
    expect(docRepo.documents[0].uploadId).toBe('upload-001');
    expect(docRepo.documents[0].s3Etag).toBe('final-etag-abc');
  });

  it('deve retornar documentId null quando upload não tem workspaceId', async () => {
    const uploadWithoutWorkspace = Upload.reconstitute({
      id: 'upload-no-ws',
      tenantId: 'tenant-001',
      workspaceId: null,
      status: UploadStatus.IN_PROGRESS,
      fileName: 'doc.pdf',
      mimeType: 'application/pdf',
      fileSize: 10 * 1024 * 1024,
      s3UploadId: 's3-id',
      s3Bucket: 'bucket',
      s3Key: 'tenants/tenant-001/documents/upload-no-ws/doc.pdf',
      totalParts: 2,
      parts: [
        { partNumber: 1, etag: 'etag-1', size: 5 * 1024 * 1024, uploadedAt: new Date() },
        { partNumber: 2, etag: 'etag-2', size: 5 * 1024 * 1024, uploadedAt: new Date() },
      ],
      createdAt: new Date(),
      updatedAt: new Date(),
      completedAt: null,
    });
    await repo.create(uploadWithoutWorkspace);

    const result = await useCase.execute({
      uploadId: 'upload-no-ws',
      tenantId: 'tenant-001',
      parts: [
        { partNumber: 1, etag: 'etag-1' },
        { partNumber: 2, etag: 'etag-2' },
      ],
    });

    expect(result.documentId).toBeNull();
    expect(docRepo.documents).toHaveLength(0);
  });

  it('deve chamar completeMultipartUpload no storage', async () => {
    await repo.create(makeUploadWithParts());

    await useCase.execute({
      uploadId: 'upload-001',
      tenantId: 'tenant-001',
      parts: [
        { partNumber: 1, etag: 'etag-1' },
        { partNumber: 2, etag: 'etag-2' },
      ],
    });

    const call = storage.calls.find((c) => c.method === 'completeMultipartUpload');
    expect(call).toBeDefined();
  });

  it('deve rejeitar upload não encontrado', async () => {
    await expect(
      useCase.execute({
        uploadId: 'nope',
        tenantId: 'tenant-001',
        parts: [{ partNumber: 1, etag: 'x' }],
      })
    ).rejects.toThrow(UploadNotFoundError);
  });

  it('deve rejeitar upload de outro tenant', async () => {
    await repo.create(makeUploadWithParts());

    await expect(
      useCase.execute({
        uploadId: 'upload-001',
        tenantId: 'tenant-OTHER',
        parts: [
          { partNumber: 1, etag: 'etag-1' },
          { partNumber: 2, etag: 'etag-2' },
        ],
      })
    ).rejects.toThrow(UploadNotFoundError);
  });

  it('deve rejeitar se faltam parts', async () => {
    await repo.create(makeUploadWithParts());

    await expect(
      useCase.execute({
        uploadId: 'upload-001',
        tenantId: 'tenant-001',
        parts: [{ partNumber: 1, etag: 'etag-1' }],
      })
    ).rejects.toThrow(UploadValidationError);
  });

  it('deve rejeitar se etag não confere', async () => {
    await repo.create(makeUploadWithParts());

    await expect(
      useCase.execute({
        uploadId: 'upload-001',
        tenantId: 'tenant-001',
        parts: [
          { partNumber: 1, etag: 'etag-1' },
          { partNumber: 2, etag: 'WRONG' },
        ],
      })
    ).rejects.toThrow(UploadValidationError);
  });

  it('deve rejeitar upload com status INITIATED', async () => {
    const upload = Upload.reconstitute({
      id: 'upload-002',
      tenantId: 'tenant-001',
      workspaceId: 'workspace-001',
      status: UploadStatus.INITIATED,
      fileName: 'doc.pdf',
      mimeType: 'application/pdf',
      fileSize: 10 * 1024 * 1024,
      s3UploadId: 's3-id',
      s3Bucket: 'bucket',
      s3Key: 'key',
      totalParts: 2,
      parts: [
        { partNumber: 1, etag: 'e1', size: 5 * 1024 * 1024, uploadedAt: new Date() },
        { partNumber: 2, etag: 'e2', size: 5 * 1024 * 1024, uploadedAt: new Date() },
      ],
      createdAt: new Date(),
      updatedAt: new Date(),
      completedAt: null,
    });
    await repo.create(upload);

    await expect(
      useCase.execute({
        uploadId: 'upload-002',
        tenantId: 'tenant-001',
        parts: [
          { partNumber: 1, etag: 'e1' },
          { partNumber: 2, etag: 'e2' },
        ],
      })
    ).rejects.toThrow(UploadValidationError);
  });

  it('deve publicar DOCUMENT_UPLOADED na fila quando USE_SERVERLESS_RAG_PIPELINE=true', async () => {
    (env as any).USE_SERVERLESS_RAG_PIPELINE = true;
    (env as any).SQS_AI_QUEUE_URL = 'http://localhost:4566/queue/sqs-ai-local';

    await repo.create(makeUploadWithParts());

    await useCase.execute({
      uploadId: 'upload-001',
      tenantId: 'tenant-001',
      parts: [
        { partNumber: 1, etag: 'etag-1' },
        { partNumber: 2, etag: 'etag-2' },
      ],
    });

    expect(queue.messages).toHaveLength(1);
    expect(queue.messages[0].message.type).toBe('DOCUMENT_UPLOADED');
    expect(queue.messages[0].message.payload).toMatchObject({
      tenantId: 'tenant-001',
      workspaceId: 'workspace-001',
      s3Bucket: 'bucket',
    });
    expect(indexingSignal.notifyWork).toHaveBeenCalled();
  });

  it('deve chamar pipelineDispatcher.dispatch quando USE_SERVERLESS_RAG_PIPELINE=false', async () => {
    (env as any).USE_SERVERLESS_RAG_PIPELINE = false;

    await repo.create(makeUploadWithParts());

    await useCase.execute({
      uploadId: 'upload-001',
      tenantId: 'tenant-001',
      parts: [
        { partNumber: 1, etag: 'etag-1' },
        { partNumber: 2, etag: 'etag-2' },
      ],
    });

    expect(pipelineDispatcher.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-001',
        workspaceId: 'workspace-001',
        s3Bucket: 'bucket',
      }),
    );
    expect(queue.messages).toHaveLength(0);
  });
});
