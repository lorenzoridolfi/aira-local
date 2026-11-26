import { GetUploadStatusUseCase } from '../get-upload-status.usecase';
import { InMemoryUploadRepository } from '../../../infrastructure/persistence/__tests__/in-memory-upload.repository';
import { Upload, UploadStatus } from '../../../domain/upload';
import { UploadNotFoundError } from '../../../domain/errors';

function makeUpload(): Upload {
  return Upload.reconstitute({
    id: 'upload-001',
    tenantId: 'tenant-001',
    workspaceId: 'workspace-001',
    status: UploadStatus.IN_PROGRESS,
    fileName: 'doc.pdf',
    mimeType: 'application/pdf',
    fileSize: 15 * 1024 * 1024,
    s3UploadId: 's3-id',
    s3Bucket: 'bucket',
    s3Key: 'key',
    totalParts: 3,
    parts: [
      { partNumber: 1, etag: 'e1', size: 5 * 1024 * 1024, uploadedAt: new Date() },
      { partNumber: 3, etag: 'e3', size: 5 * 1024 * 1024, uploadedAt: new Date() },
    ],
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date(),
    completedAt: null,
  });
}

describe('GetUploadStatusUseCase', () => {
  let useCase: GetUploadStatusUseCase;
  let repo: InMemoryUploadRepository;

  beforeEach(() => {
    repo = new InMemoryUploadRepository();
    useCase = new GetUploadStatusUseCase(repo);
  });

  it('deve retornar status e lista de parts enviadas', async () => {
    await repo.create(makeUpload());

    const result = await useCase.execute({ uploadId: 'upload-001', tenantId: 'tenant-001' });

    expect(result.uploadId).toBe('upload-001');
    expect(result.status).toBe(UploadStatus.IN_PROGRESS);
    expect(result.fileName).toBe('doc.pdf');
    expect(result.totalParts).toBe(3);
    expect(result.uploadedParts).toEqual([1, 3]);
    expect(result.createdAt).toEqual(new Date('2026-01-01'));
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
