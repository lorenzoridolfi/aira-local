import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { WorkspaceMember, WORKSPACE_MEMBER_REPOSITORY, type WorkspaceMemberRepository, type WorkspaceMemberProps } from '../../domain/workspace-member';
import { WORKSPACE_REPOSITORY, type WorkspaceRepository } from '../../domain/workspace';
import { WorkspaceNotFoundError } from '../../domain/errors/workspace-errors';
import { WorkspaceMemberAlreadyExistsError } from '../../domain/errors/workspace-member-errors';

export interface AddMemberInput {
  tenantId: string;
  workspaceId: string;
  userId: string;
  role: string;
}

@Injectable()
export class AddMemberUseCase {
  constructor(
    @Inject(WORKSPACE_MEMBER_REPOSITORY) private readonly memberRepo: WorkspaceMemberRepository,
    @Inject(WORKSPACE_REPOSITORY) private readonly workspaceRepo: WorkspaceRepository
  ) {}

  async execute(input: AddMemberInput): Promise<WorkspaceMemberProps> {
    const workspace = await this.workspaceRepo.findByIdAndTenant(input.workspaceId, input.tenantId);
    if (!workspace) {
      throw new WorkspaceNotFoundError(`workspace ${input.workspaceId} não encontrado`);
    }

    const existing = await this.memberRepo.findByWorkspaceAndUser(input.workspaceId, input.userId, input.tenantId);
    if (existing) {
      throw new WorkspaceMemberAlreadyExistsError(`usuário ${input.userId} já é membro deste workspace`);
    }

    const member = WorkspaceMember.create({
      id: randomUUID(),
      tenantId: input.tenantId,
      workspaceId: input.workspaceId,
      userId: input.userId,
      role: input.role,
    });

    await this.memberRepo.add(member);

    return member.toProps();
  }
}
