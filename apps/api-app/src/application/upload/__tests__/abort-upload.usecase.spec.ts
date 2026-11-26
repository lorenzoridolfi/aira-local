import { AbortUploadUseCase } from '../abort-upload.usecase';
import { InMemoryUploadRepository } from '../../../infrastructure/persistence/__tests__/in-memory-upload.repository';
import { FakeStoragePort } from './fake-storage.port';
import { Upload, UploadStatus } from '../../../domain/upload';
import { UploadNotFoundError, UploadValidationError } from '../../../domain/errors';

function makeUpload(overrides: Record<string, unknown> = {}): Upload {
  return Upload.reconstitute({
    id: 'upload-001',
    tenantId: 'tenant-001',
    workspaceId: 'workspace-001',
    status: UploadStatus.INITIATED,
    fileName: 'doc.pdf',
    mimeType: 'application/pdf',
    fileSize: 10 * 1024 * 1024,
    s3UploadId: 's3-id',
    s3Bucket: 'bucket',
    s3Key: 'tenants/tenant-001/documents/upload-001/doc.pdf',
    totalParts: 2,
    parts: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    completedAt: null,
    ...overrides,
  });
}

describe('AbortUploadUseCase', () => {
  let useCase: AbortUploadUseCase;
  let repo: InMemoryUploadRepository;
  let storage: FakeStoragePort;

  beforeEach(() => {
    repo = new InMemoryUploadRepository();
    storage = new FakeStoragePort();
    useCase = new AbortUploadUseCase(repo, storage);
  });

  it('deve abortar upload com status INITIATED', async () => {
    await repo.create(makeUpload());

    await useCase.execute({ uploadId: 'upload-001', tenantId: 'tenant-001' });

    expect(repo.uploads[0].status).toBe(UploadStatus.ABORTED);
    expect(storage.calls.find((c) => c.method === 'abortMultipartUpload')).toBeDefined();
  });

  it('deve abortar upload com status IN_PROGRESS', async () => {
    await repo.create(makeUpload({ status: UploadStatus.IN_PROGRESS }));

    await useCase.execute({ uploadId: 'upload-001', tenantId: 'tenant-001' });

    expect(repo.uploads[0].status).toBe(UploadStatus.ABORTED);
  });

  it('deve rejeitar abort de upload COMPLETED', async () => {
    await repo.create(makeUpload({ status: UploadStatus.COMPLETED }));

    await expect(
      useCase.execute({ uploadId: 'upload-001', tenantId: 'tenant-001' })
    ).rejects.toThrow(UploadValidationError);
  });

  it('deve rejeitar upload não encontrado', async () => {
    await expect(
      useCase.execute({ uploadId: 'nope', tenantId: 'tenant-001' })
    ).rejects.toThrow(UploadNotFoundError);
  });

  it('deve rejeitar upload de outro tenant', async () => {
    await repo.create(makeUpload());

    await expect(
      useCase.execute({ uploadId: 'upload-001', tenantId: 'tenant-OTHER' })
    ).rejects.toThrow(UploadNotFoundError);
  });
});
