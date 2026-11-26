import { Module } from '@nestjs/common';
import { PersistenceModule } from '../../../infrastructure/persistence/persistence.module';
import { MjvAssignmentsController } from './mjv-assignments.controller';
import {
  ListMjvMembersByCustomerUseCase,
  AddMjvMemberToCustomerUseCase,
  ListMjvMembersUseCase,
  UpdateMjvMemberRoleUseCase,
  DisableInternalMemberUseCase,
  EnableInternalMemberUseCase,
  UpdateMjvMemberFeatureFlagsUseCase,
  RemoveMjvMemberFromCustomerUseCase,
} from '../../../application/mjv-assignment';
import { MEMBER_ROLE_SYNC_PORT } from '../../../application/mjv-assignment/member-role-sync.port';
import { AuthRolesClient } from '../../../infrastructure/auth/auth-roles.client';

@Module({
  imports: [PersistenceModule],
  controllers: [MjvAssignmentsController],
  providers: [
    ListMjvMembersByCustomerUseCase,
    AddMjvMemberToCustomerUseCase,
    ListMjvMembersUseCase,
    UpdateMjvMemberRoleUseCase,
    DisableInternalMemberUseCase,
    EnableInternalMemberUseCase,
    UpdateMjvMemberFeatureFlagsUseCase,
    RemoveMjvMemberFromCustomerUseCase,
    { provide: MEMBER_ROLE_SYNC_PORT, useClass: AuthRolesClient },
  ],
})
export class MjvAssignmentsModule {}
