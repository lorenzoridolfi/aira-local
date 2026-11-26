import { UploadPartUseCase } from '../upload-part.usecase';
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

describe('UploadPartUseCase', () => {
  let useCase: UploadPartUseCase;
  let repo: InMemoryUploadRepository;
  let storage: FakeStoragePort;

  beforeEach(() => {
    repo = new InMemoryUploadRepository();
    storage = new FakeStoragePort();
    useCase = new UploadPartUseCase(repo, storage);
  });

  it('deve registrar part e retornar etag', async () => {
    await repo.create(makeUpload());
    const body = Buffer.alloc(5 * 1024 * 1024);

    const result = await useCase.execute({
      uploadId: 'upload-001',
      tenantId: 'tenant-001',
      partNumber: 1,
      body,
    });

    expect(result.partNumber).toBe(1);
    expect(result.etag).toContain('etag-1');
    expect(repo.uploads[0].status).toBe(UploadStatus.IN_PROGRESS);
  });

  it('deve rejeitar upload não encontrado', async () => {
    const body = Buffer.alloc(5 * 1024 * 1024);

    await expect(
      useCase.execute({ uploadId: 'nope', tenantId: 'tenant-001', partNumber: 1, body })
    ).rejects.toThrow(UploadNotFoundError);
  });

  it('deve rejeitar upload de outro tenant', async () => {
    await repo.create(makeUpload());
    const body = Buffer.alloc(5 * 1024 * 1024);

    await expect(
      useCase.execute({ uploadId: 'upload-001', tenantId: 'tenant-OTHER', partNumber: 1, body })
    ).rejects.toThrow(UploadNotFoundError);
  });

  it('deve rejeitar partNumber fora do range', async () => {
    await repo.create(makeUpload());
    const body = Buffer.alloc(5 * 1024 * 1024);

    await expect(
      useCase.execute({ uploadId: 'upload-001', tenantId: 'tenant-001', partNumber: 5, body })
    ).rejects.toThrow(UploadValidationError);
  });

  it('deve rejeitar upload com status COMPLETED', async () => {
    await repo.create(makeUpload({ status: UploadStatus.COMPLETED }));
    const body = Buffer.alloc(5 * 1024 * 1024);

    await expect(
      useCase.execute({ uploadId: 'upload-001', tenantId: 'tenant-001', partNumber: 1, body })
    ).rejects.toThrow(UploadValidationError);
  });

  it('deve rejeitar upload com status ABORTED', async () => {
    await repo.create(makeUpload({ status: UploadStatus.ABORTED }));
    const body = Buffer.alloc(5 * 1024 * 1024);

    await expect(
      useCase.execute({ uploadId: 'upload-001', tenantId: 'tenant-001', partNumber: 1, body })
    ).rejects.toThrow(UploadValidationError);
  });

  it('deve rejeitar chunk < 5 MB que não é o último', async () => {
    await repo.create(makeUpload());
    const body = Buffer.alloc(1024);

    await expect(
      useCase.execute({ uploadId: 'upload-001', tenantId: 'tenant-001', partNumber: 1, body })
    ).rejects.toThrow(UploadValidationError);
  });

  it('deve aceitar chunk < 5 MB se for o último part', async () => {
    await repo.create(makeUpload());
    const body = Buffer.alloc(1024);

    const result = await useCase.execute({
      uploadId: 'upload-001',
      tenantId: 'tenant-001',
      partNumber: 2,
      body,
    });

    expect(result.partNumber).toBe(2);
  });
});
