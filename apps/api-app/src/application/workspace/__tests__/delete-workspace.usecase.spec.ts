import { vi, type Mocked } from 'vitest';
import { DeleteWorkspaceUseCase } from '../delete-workspace.usecase';
import { InMemoryWorkspaceRepository } from '../../../infrastructure/persistence/__tests__/in-memory-workspace.repository';
import { InMemoryDocumentRepository } from '../../../infrastructure/persistence/__tests__/in-memory-document.repository';
import { Workspace } from '../../../domain/workspace';
import { Document } from '../../../domain/document';
import { WorkspaceNotFoundError } from '../../../domain/errors/workspace-errors';
import type { VectorsPort } from '../../ports/vectors.port';
import type { StoragePort } from '../../upload/ports/storage.port';

function createMockVectorsPort() {
  return {
    upsert: vi.fn().mockResolvedValue(undefined),
    query: vi.fn().mockResolvedValue([]),
    deleteByAsset: vi.fn().mockResolvedValue(0),
    deleteByWorkspace: vi.fn().mockResolvedValue(0),
    deleteByVector: vi.fn().mockResolvedValue(undefined),
  } satisfies Record<keyof VectorsPort, any>;
}

function createMockStoragePort() {
  return {
    createMultipartUpload: vi.fn().mockResolvedValue({ s3UploadId: '' }),
    uploadPart: vi.fn().mockResolvedValue({ etag: '' }),
    completeMultipartUpload: vi.fn().mockResolvedValue(''),
    abortMultipartUpload: vi.fn().mockResolvedValue(undefined),
    deleteObject: vi.fn().mockResolvedValue(undefined),
  } satisfies Record<keyof StoragePort, any>;
}

function createMockPrisma() {
  return {
    chatSession: {
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    upload: {
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
  } as any;
}

describe('DeleteWorkspaceUseCase', () => {
  let useCase: DeleteWorkspaceUseCase;
  let workspaceRepo: InMemoryWorkspaceRepository;
  let documentRepo: InMemoryDocumentRepository;
  let vectorsPort: Mocked<VectorsPort>;
  let storagePort: Mocked<StoragePort>;
  let prisma: ReturnType<typeof createMockPrisma>;

  beforeEach(() => {
    workspaceRepo = new InMemoryWorkspaceRepository();
    documentRepo = new InMemoryDocumentRepository();
    vectorsPort = createMockVectorsPort();
    storagePort = createMockStoragePort();
    prisma = createMockPrisma();
    useCase = new DeleteWorkspaceUseCase(workspaceRepo, documentRepo, vectorsPort, storagePort, prisma);
  });

  it('deve deletar workspace e limpar todos os recursos associados', async () => {
    const ws = Workspace.create({ id: 'ws-001', tenantId: 'tenant-001', name: 'WS' });
    await workspaceRepo.create(ws);

    const doc = Document.reconstitute({
      id: 'doc-001',
      tenantId: 'tenant-001',
      workspaceId: 'ws-001',
      uploadId: null,
      title: 'test.pdf',
      fileName: 'test.pdf',
      mimeType: 'application/pdf',
      fileSize: 1024,
      s3Bucket: 'bucket-1',
      s3Key: 'key-1',
      s3Etag: null,
      indexingStatus: 'INDEXED',
      metadata: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    });
    await documentRepo.create(doc);

    await useCase.execute({ tenantId: 'tenant-001', workspaceId: 'ws-001' });

    expect(workspaceRepo.workspaces).toHaveLength(0);
    expect(vectorsPort.deleteByWorkspace).toHaveBeenCalledWith('tenant-001', 'ws-001');
    expect(storagePort.deleteObject).toHaveBeenCalledWith({ bucket: 'bucket-1', key: 'key-1' });
    expect(prisma.chatSession.deleteMany).toHaveBeenCalledWith({
      where: { workspaceId: 'ws-001', tenantId: 'tenant-001' },
    });
    expect(prisma.upload.deleteMany).toHaveBeenCalledWith({
      where: { workspaceId: 'ws-001', tenantId: 'tenant-001' },
    });
  });

  it('deve lançar WorkspaceNotFoundError quando workspace não existe', async () => {
    await expect(useCase.execute({ tenantId: 'tenant-001', workspaceId: 'inexistente' }))
      .rejects.toThrow(WorkspaceNotFoundError);
  });

  it('deve lançar WorkspaceNotFoundError quando tenantId não corresponde', async () => {
    const ws = Workspace.create({ id: 'ws-001', tenantId: 'tenant-001', name: 'WS' });
    await workspaceRepo.create(ws);

    await expect(useCase.execute({ tenantId: 'tenant-outro', workspaceId: 'ws-001' }))
      .rejects.toThrow(WorkspaceNotFoundError);
  });

  it('deve continuar deletando quando S3 falha para um objeto (best-effort)', async () => {
    const ws = Workspace.create({ id: 'ws-001', tenantId: 'tenant-001', name: 'WS' });
    await workspaceRepo.create(ws);

    const doc1 = Document.reconstitute({
      id: 'doc-001', tenantId: 'tenant-001', workspaceId: 'ws-001',
      uploadId: null, title: 'a.pdf', fileName: 'a.pdf', mimeType: 'application/pdf',
      fileSize: 1024, s3Bucket: 'bucket-1', s3Key: 'key-1', s3Etag: null,
      indexingStatus: 'INDEXED', metadata: null,
      createdAt: new Date(), updatedAt: new Date(), deletedAt: null,
    });
    const doc2 = Document.reconstitute({
      id: 'doc-002', tenantId: 'tenant-001', workspaceId: 'ws-001',
      uploadId: null, title: 'b.pdf', fileName: 'b.pdf', mimeType: 'application/pdf',
      fileSize: 2048, s3Bucket: 'bucket-1', s3Key: 'key-2', s3Etag: null,
      indexingStatus: 'INDEXED', metadata: null,
      createdAt: new Date(), updatedAt: new Date(), deletedAt: null,
    });
    await documentRepo.create(doc1);
    await documentRepo.create(doc2);

    storagePort.deleteObject
      .mockRejectedValueOnce(new Error('S3 timeout'))
      .mockResolvedValueOnce(undefined);

    await useCase.execute({ tenantId: 'tenant-001', workspaceId: 'ws-001' });

    expect(workspaceRepo.workspaces).toHaveLength(0);
    expect(storagePort.deleteObject).toHaveBeenCalledTimes(2);
  });

  it('deve pular documentos sem s3Key', async () => {
    const ws = Workspace.create({ id: 'ws-001', tenantId: 'tenant-001', name: 'WS' });
    await workspaceRepo.create(ws);

    vi.spyOn(documentRepo, 'findAllByWorkspace').mockResolvedValueOnce([
      { id: 'doc-001', s3Bucket: 'bucket-1', s3Key: null },
    ]);

    await useCase.execute({ tenantId: 'tenant-001', workspaceId: 'ws-001' });

    expect(storagePort.deleteObject).not.toHaveBeenCalled();
    expect(workspaceRepo.workspaces).toHaveLength(0);
  });

  it('deve funcionar quando workspace não tem documentos nem sessões', async () => {
    const ws = Workspace.create({ id: 'ws-001', tenantId: 'tenant-001', name: 'WS' });
    await workspaceRepo.create(ws);

    await useCase.execute({ tenantId: 'tenant-001', workspaceId: 'ws-001' });

    expect(workspaceRepo.workspaces).toHaveLength(0);
    expect(vectorsPort.deleteByWorkspace).toHaveBeenCalledWith('tenant-001', 'ws-001');
    expect(storagePort.deleteObject).not.toHaveBeenCalled();
    expect(prisma.chatSession.deleteMany).toHaveBeenCalled();
  });
});
