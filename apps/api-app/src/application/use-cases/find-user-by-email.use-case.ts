import { Inject, Injectable } from '@nestjs/common';
import { UserRepository } from '../../infrastructure/prisma/user.repository';
import { NotFoundError } from '../../domain/errors';
import { type AppUser, toAppUser } from './verify-credentials.use-case';
import {
  MJV_ASSIGNMENT_REPOSITORY,
  type MjvAssignmentRepository,
} from '../../domain/mjv-assignment/mjv-assignment.repository';
import { resolveUserFeatureFlags } from './resolve-user-feature-flags';
import { GetTenantToolsUseCase } from '../customer/get-tenant-tools.usecase';

@Injectable()
export class FindUserByEmailUseCase {
  constructor(
    private readonly userRepository: UserRepository,
    @Inject(MJV_ASSIGNMENT_REPOSITORY)
    private readonly assignmentRepo: MjvAssignmentRepository,
    private readonly getTenantTools: GetTenantToolsUseCase,
  ) {}

  async execute(email: string, tenantId?: string): Promise<AppUser> {
    const user = await this.userRepository.findByEmailGlobally(email);
    if (!user) {
      throw new NotFoundError('usuário não encontrado');
    }
    const flags = await resolveUserFeatureFlags(
      user,
      this.assignmentRepo,
      tenantId,
      this.getTenantTools,
    );
    return { ...toAppUser(user), ...flags };
  }
}
