import { WorkspaceMember, type WorkspaceMemberRepository } from '../../../domain/workspace-member';

export class InMemoryWorkspaceMemberRepository implements WorkspaceMemberRepository {
  readonly members: WorkspaceMember[] = [];

  async add(member: WorkspaceMember): Promise<void> {
    this.members.push(member);
  }

  async findByWorkspaceAndUser(workspaceId: string, userId: string, tenantId: string): Promise<WorkspaceMember | null> {
    const found = this.members.find(
      (m) => m.workspaceId === workspaceId && m.userId === userId && m.tenantId === tenantId
    );
    return found ?? null;
  }

  async findAllByWorkspace(workspaceId: string, tenantId: string): Promise<WorkspaceMember[]> {
    return this.members.filter((m) => m.workspaceId === workspaceId && m.tenantId === tenantId);
  }

  async updateRole(member: WorkspaceMember): Promise<void> {
    const idx = this.members.findIndex((m) => m.id === member.id);
    if (idx >= 0) {
      this.members[idx] = member;
    }
  }

  async remove(workspaceId: string, userId: string, tenantId: string): Promise<void> {
    const idx = this.members.findIndex(
      (m) => m.workspaceId === workspaceId && m.userId === userId && m.tenantId === tenantId
    );
    if (idx >= 0) {
      this.members.splice(idx, 1);
    }
  }
}
