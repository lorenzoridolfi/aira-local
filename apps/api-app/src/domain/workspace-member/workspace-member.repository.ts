import type { WorkspaceMember } from './workspace-member.entity';

export interface WorkspaceMemberRepository {
  add(member: WorkspaceMember): Promise<void>;
  findByWorkspaceAndUser(workspaceId: string, userId: string, tenantId: string): Promise<WorkspaceMember | null>;
  findAllByWorkspace(workspaceId: string, tenantId: string): Promise<WorkspaceMember[]>;
  updateRole(member: WorkspaceMember): Promise<void>;
  remove(workspaceId: string, userId: string, tenantId: string): Promise<void>;
}

export const WORKSPACE_MEMBER_REPOSITORY = Symbol('WorkspaceMemberRepository');
