import { Inject, Injectable } from '@nestjs/common';
import type { MjvMemberProps } from '../../domain/mjv-assignment/mjv-member.types';
import { MJV_MEMBER_REPOSITORY, type MjvMemberRepository } from '../../domain/mjv-assignment/mjv-member.repository';

export interface ListInternalMembersInput {
  page: number;
  limit: number;
  search?: string;
  role?: 'admin' | 'member';
}

export interface ListInternalMembersOutput {
  data: MjvMemberProps[];
  total: number;
  page: number;
  limit: number;
}

@Injectable()
export class ListMjvMembersUseCase {
  constructor(
    @Inject(MJV_MEMBER_REPOSITORY) private readonly repo: MjvMemberRepository,
  ) {}

  async execute(input: ListInternalMembersInput): Promise<ListInternalMembersOutput> {
    let appRole: 'mjv-admin' | 'mjv-member' | undefined = undefined;
    if (input.role === 'admin') appRole = 'mjv-admin';
    else if (input.role === 'member') appRole = 'mjv-member';

    const result = await this.repo.findAll({
      page: input.page,
      limit: input.limit,
      search: input.search,
      appRole,
    });

    return {
      data: result.data,
      total: result.total,
      page: input.page,
      limit: input.limit,
    };
  }
}
