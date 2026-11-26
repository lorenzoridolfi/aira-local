import type { MjvMemberProps } from './mjv-member.types';

export const MJV_MEMBER_REPOSITORY = Symbol('MjvMemberRepository');

export interface ListInternalMembersFilter {
  page: number;
  limit: number;
  search?: string; // substring case-insensitive sobre name
  appRole?: string; // 'mjv-admin' | 'mjv-member' (já mapeado pelo use case)
}

export interface PaginatedMjvMembers {
  data: MjvMemberProps[];
  total: number;
}

export interface MjvMemberRepository {
  findAll(filter: ListInternalMembersFilter): Promise<PaginatedMjvMembers>;
  findById(id: string): Promise<MjvMemberProps | null>;
  findByEmail(email: string): Promise<MjvMemberProps | null>;
  findKeycloakId(memberId: string): Promise<string | null>;
  updateRole(id: string, role: string): Promise<MjvMemberProps>;
  countByRole(role: string): Promise<number>;
  disable(id: string): Promise<MjvMemberProps>;
  enable(id: string): Promise<MjvMemberProps>;
}
