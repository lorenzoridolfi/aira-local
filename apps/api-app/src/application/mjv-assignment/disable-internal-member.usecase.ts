import { Inject, Injectable } from '@nestjs/common';
import type { MjvMemberProps } from '../../domain/mjv-assignment/mjv-member.types';
import { MJV_MEMBER_REPOSITORY, type MjvMemberRepository } from '../../domain/mjv-assignment/mjv-member.repository';
import { INTERNAL_AUDIT_REPOSITORY, type InternalAuditRepository } from '../../domain/internal-audit/internal-audit.repository';
import { InternalAudit } from '../../domain/internal-audit/internal-audit.entity';
import { MjvMemberNotFoundError } from '../../domain/mjv-assignment/mjv-assignment.errors';

export interface DisableInternalMemberInput {
  memberId: string;
  actorName?: string;
  actorRole?: string;
}

@Injectable()
export class DisableInternalMemberUseCase {
  constructor(
    @Inject(MJV_MEMBER_REPOSITORY) private readonly repo: MjvMemberRepository,
    @Inject(INTERNAL_AUDIT_REPOSITORY) private readonly auditRepo: InternalAuditRepository,
  ) {}

  async execute(input: DisableInternalMemberInput): Promise<MjvMemberProps> {
    const member = await this.repo.findById(input.memberId);
    if (!member) throw new MjvMemberNotFoundError();

    const updated = await this.repo.disable(input.memberId);

    try {
      const event = InternalAudit.create({
        event: 'Desativação de usuário',
        severity: 'warning',
        actor: input.actorName ?? 'mjv-admin',
        actorRole: input.actorRole,
        detail: `[${member.name}] desativado`,
        timestamp: new Date(),
      });
      await this.auditRepo.save(event);
    } catch {
      // silencioso
    }

    return updated;
  }
}
