import { Inject, Injectable } from '@nestjs/common';
import { WORKSPACE_MEMBER_REPOSITORY, type WorkspaceMemberRepository, type WorkspaceMemberProps } from '../../domain/workspace-member';
import { WorkspaceMemberNotFoundError } from '../../domain/errors/workspace-member-errors';

export interface UpdateMemberRoleInput {
  tenantId: string;
  workspaceId: string;
  userId: string;
  role: string;
}

@Injectable()
export class UpdateMemberRoleUseCase {
  constructor(
    @Inject(WORKSPACE_MEMBER_REPOSITORY) private readonly memberRepo: WorkspaceMemberRepository
  ) {}

  async execute(input: UpdateMemberRoleInput): Promise<WorkspaceMemberProps> {
    const member = await this.memberRepo.findByWorkspaceAndUser(input.workspaceId, input.userId, input.tenantId);
    if (!member) {
      throw new WorkspaceMemberNotFoundError(`membro não encontrado no workspace ${input.workspaceId}`);
    }

    member.changeRole(input.role);
    await this.memberRepo.updateRole(member);

    return member.toProps();
  }
}
