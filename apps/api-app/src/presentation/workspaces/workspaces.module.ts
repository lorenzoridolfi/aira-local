import { Module } from '@nestjs/common';
import { WorkspacesController } from './workspaces.controller';
import { WorkspaceMembersController } from './workspace-members.controller';
import { WorkspaceDocumentsController } from './workspace-documents.controller';
import { PersistenceModule } from '../../infrastructure/persistence/persistence.module';
import { StorageModule } from '../../infrastructure/storage/storage.module';
import { QueueModule } from '../../infrastructure/queue/queue.module';
import { VectorsModule } from '../../infrastructure/vectors/vectors.module';
import {
  CreateWorkspaceUseCase,
  GetWorkspaceUseCase,
  ListWorkspacesUseCase,
  UpdateWorkspaceUseCase,
  DeleteWorkspaceUseCase,
} from '../../application/workspace';
import {
  AddMemberUseCase,
  ListMembersUseCase,
  UpdateMemberRoleUseCase,
  RemoveMemberUseCase,
} from '../../application/workspace-member';
import {
  ListDocumentsUseCase,
  GetDocumentUseCase,
  RenameDocumentUseCase,
  DeleteDocumentUseCase,
  RetryIndexingUseCase,
} from '../../application/document';

@Module({
  imports: [PersistenceModule, StorageModule, QueueModule, VectorsModule],
  controllers: [WorkspacesController, WorkspaceMembersController, WorkspaceDocumentsController],
  providers: [
    CreateWorkspaceUseCase,
    GetWorkspaceUseCase,
    ListWorkspacesUseCase,
    UpdateWorkspaceUseCase,
    DeleteWorkspaceUseCase,
    AddMemberUseCase,
    ListMembersUseCase,
    UpdateMemberRoleUseCase,
    RemoveMemberUseCase,
    ListDocumentsUseCase,
    GetDocumentUseCase,
    RenameDocumentUseCase,
    DeleteDocumentUseCase,
    RetryIndexingUseCase,
  ],
})
export class WorkspacesModule {}
