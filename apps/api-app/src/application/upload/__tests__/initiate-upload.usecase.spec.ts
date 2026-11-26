import { InitiateUploadUseCase } from '../initiate-upload.usecase';
import { InMemoryUploadRepository } from '../../../infrastructure/persistence/__tests__/in-memory-upload.repository';
import { FakeStoragePort } from './fake-storage.port';
import { UploadValidationError } from '../../../domain/errors';
import { WorkspaceNotFoundError } from '../../../domain/errors/workspace-errors';
import { Workspace } from '../../../domain/workspace';
import { InMemoryWorkspaceRepository } from '../../../infrastructure/persistence/__tests__/in-memory-workspace.repository';

describe('InitiateUploadUseCase', () => {
  let useCase: InitiateUploadUseCase;
  let repo: InMemoryUploadRepository;
  let storage: FakeStoragePort;

  beforeEach(async () => {
    repo = new InMemoryUploadRepository();
    storage = new FakeStoragePort();
    const workspaces = new InMemoryWorkspaceRepository();
    await workspaces.create(Workspace.create({ id: 'workspace-001', tenantId: 'tenant-001', name: 'WS' }));
    useCase = new InitiateUploadUseCase(repo, storage, workspaces);
  });

  const validInput = {
    tenantId: 'tenant-001',
    workspaceId: 'workspace-001',
    fileName: 'doc.pdf',
    mimeType: 'application/pdf',
    fileSize: 10 * 1024 * 1024,
  };

  it('deve criar upload com status INITIATED para input válido', async () => {
    const result = await useCase.execute(validInput);

    expect(result.uploadId).toBeDefined();
    expect(result.totalParts).toBe(2);
    expect(result.s3Key).toContain('tenant-001');
    expect(repo.uploads).toHaveLength(1);
    expect(repo.uploads[0].status).toBe('INITIATED');
  });

  it('deve chamar createMultipartUpload no storage', async () => {
    await useCase.execute(validInput);

    const call = storage.calls.find((c) => c.method === 'createMultipartUpload');
    expect(call).toBeDefined();
  });

  it('deve rejeitar MIME type não permitido', async () => {
    await expect(
      useCase.execute({ ...validInput, mimeType: 'application/zip' })
    ).rejects.toThrow(UploadValidationError);
  });

  it('deve rejeitar fileSize > 500 MB', async () => {
    await expect(
      useCase.execute({ ...validInput, fileSize: 501 * 1024 * 1024 })
    ).rejects.toThrow(UploadValidationError);
  });

  it('deve rejeitar fileSize <= 0', async () => {
    await expect(
      useCase.execute({ ...validInput, fileSize: 0 })
    ).rejects.toThrow(UploadValidationError);
  });

  it('deve rejeitar fileName vazio', async () => {
    await expect(
      useCase.execute({ ...validInput, fileName: '' })
    ).rejects.toThrow(UploadValidationError);
  });

  it('deve gerar S3 key com tenantId e uploadId', async () => {
    const result = await useCase.execute(validInput);
    expect(result.s3Key).toMatch(/^tenants\/tenant-001\/documents\/[\w-]+\/doc\.pdf$/);
  });

  it('deve recusar espaço de outro tenant sem criar upload nem tocar o storage', async () => {
    // O documento herdaria o tenant do upload e ficaria invisível no espaço.
    await expect(
      useCase.execute({ ...validInput, tenantId: 'tenant-OTHER' })
    ).rejects.toThrow(WorkspaceNotFoundError);
    expect(repo.uploads).toHaveLength(0);
    expect(storage.calls).toHaveLength(0);
  });

  it('deve recusar espaço inexistente', async () => {
    await expect(
      useCase.execute({ ...validInput, workspaceId: 'workspace-404' })
    ).rejects.toThrow(WorkspaceNotFoundError);
  });
});
