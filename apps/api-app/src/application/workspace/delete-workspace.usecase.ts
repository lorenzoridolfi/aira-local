import { Inject, Injectable, Logger } from '@nestjs/common';
import { WORKSPACE_REPOSITORY, type WorkspaceRepository } from '../../domain/workspace';
import { DOCUMENT_REPOSITORY, type DocumentRepository } from '../../domain/document';
import { VECTORS_PORT, type VectorsPort } from '../ports/vectors.port';
import { STORAGE_PORT, type StoragePort } from '../upload/ports/storage.port';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { WorkspaceNotFoundError } from '../../domain/errors/workspace-errors';

export interface DeleteWorkspaceInput {
  tenantId: string;
  workspaceId: string;
}

@Injectable()
export class DeleteWorkspaceUseCase {
  private readonly logger = new Logger(DeleteWorkspaceUseCase.name);

  constructor(
    @Inject(WORKSPACE_REPOSITORY) private readonly workspaceRepo: WorkspaceRepository,
    @Inject(DOCUMENT_REPOSITORY) private readonly documentRepo: DocumentRepository,
    @Inject(VECTORS_PORT) private readonly vectorsPort: VectorsPort,
    @Inject(STORAGE_PORT) private readonly storagePort: StoragePort,
    private readonly prisma: PrismaService,
  ) {}

  async execute(input: DeleteWorkspaceInput): Promise<void> {
    const workspace = await this.workspaceRepo.findByIdAndTenant(input.workspaceId, input.tenantId);
    if (!workspace) {
      throw new WorkspaceNotFoundError(`workspace ${input.workspaceId} não encontrado`);
    }

    const docs = await this.documentRepo.findAllByWorkspace(input.workspaceId, input.tenantId);

    await this.vectorsPort.deleteByWorkspace(input.tenantId, input.workspaceId);

    for (const doc of docs) {
      if (!doc.s3Key) continue;
      try {
        await this.storagePort.deleteObject({ bucket: doc.s3Bucket, key: doc.s3Key });
      } catch (err) {
        this.logger.warn(`Failed to delete S3 object ${doc.s3Bucket}/${doc.s3Key}: ${err}`);
      }
    }

    await this.prisma.chatSession.deleteMany({
      where: { workspaceId: input.workspaceId, tenantId: input.tenantId },
    });

    await this.prisma.upload.deleteMany({
      where: { workspaceId: input.workspaceId, tenantId: input.tenantId },
    });

    await this.workspaceRepo.delete(input.workspaceId, input.tenantId);
  }
}
