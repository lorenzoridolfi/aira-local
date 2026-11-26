import { Inject, Injectable } from '@nestjs/common';
import type { MjvAssignmentProps } from '../../domain/mjv-assignment/mjv-assignment.entity';
import { MJV_ASSIGNMENT_REPOSITORY, type MjvAssignmentRepository } from '../../domain/mjv-assignment/mjv-assignment.repository';
import { MjvMemberNotFoundError } from '../../domain/mjv-assignment/mjv-assignment.errors';
import type { FeatureFlag } from '../../domain/shared/feature-flag.types';

export interface UpdateMjvMemberFeatureFlagsInput {
  customerId: string;
  mjvUserId: string;
  flags: FeatureFlag[];
}

/**
 * Grava as flags da atribuição de um consultor MJV num cliente. Sem teto: nem
 * o plano nem o `tools_enabled` do cliente barram (spec
 * `ferramentas-so-no-tenant`, FT-09) — o tenant decide o menu, a atribuição
 * decide as ações.
 */
@Injectable()
export class UpdateMjvMemberFeatureFlagsUseCase {
  constructor(
    @Inject(MJV_ASSIGNMENT_REPOSITORY) private readonly repo: MjvAssignmentRepository,
  ) {}

  async execute(input: UpdateMjvMemberFeatureFlagsInput): Promise<MjvAssignmentProps> {
    const assignment = await this.repo.findByUserAndCustomer(input.mjvUserId, input.customerId);
    if (!assignment) throw new MjvMemberNotFoundError();

    assignment.updateFeatureFlags(input.flags);
    await this.repo.save(assignment);
    return assignment.toProps();
  }
}
