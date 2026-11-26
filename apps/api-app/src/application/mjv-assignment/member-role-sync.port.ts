export const MEMBER_ROLE_SYNC_PORT = 'MEMBER_ROLE_SYNC_PORT';

export interface IMemberRoleSyncPort {
  swapMemberRole(userId: string, oldRole: string, newRole: string): Promise<void>;
}
