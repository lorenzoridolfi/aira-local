import { Inject, Injectable, Logger } from '@nestjs/common';
import type { MjvMemberProps } from '../../domain/mjv-assignment/mjv-member.types';
import { MJV_MEMBER_REPOSITORY, type MjvMemberRepository } from '../../domain/mjv-assignment/mjv-member.repository';
import { INTERNAL_AUDIT_REPOSITORY, type InternalAuditRepository } from '../../domain/internal-audit/internal-audit.repository';
import { InternalAudit } from '../../domain/internal-audit/internal-audit.entity';
import { MjvMemberNotFoundError, LastMjvAdminError } from '../../domain/mjv-assignment/mjv-assignment.errors';
import { MEMBER_ROLE_SYNC_PORT, type IMemberRoleSyncPort } from './member-role-sync.port';

export interface UpdateMjvMemberRoleInput {
  memberId: string;
  role: 'mjv-admin' | 'mjv-member';
  actorName?: string;
  actorRole?: string;
}

@Injectable()
export class UpdateMjvMemberRoleUseCase {
  private readonly logger = new Logger(UpdateMjvMemberRoleUseCase.name);

  constructor(
    @Inject(MJV_MEMBER_REPOSITORY) private readonly repo: MjvMemberRepository,
    @Inject(INTERNAL_AUDIT_REPOSITORY) private readonly auditRepo: InternalAuditRepository,
    @Inject(MEMBER_ROLE_SYNC_PORT) private readonly memberRoleSync: IMemberRoleSyncPort,
  ) {}

  async execute(input: UpdateMjvMemberRoleInput): Promise<MjvMemberProps> {
    const member = await this.repo.findById(input.memberId);
    if (!member) throw new MjvMemberNotFoundError();

    if (input.role === 'mjv-member' && member.appRole === 'mjv-admin') {
      const adminCount = await this.repo.countByRole('mjv-admin');
      if (adminCount === 1) throw new LastMjvAdminError();
    }

    const previousRole = member.appRole;
    const updated = await this.repo.updateRole(input.memberId, input.role);

    try {
      const event = InternalAudit.create({
        event: 'Alteração de role',
        severity: 'warning',
        actor: input.actorName ?? 'mjv-admin',
        actorRole: input.actorRole,
        detail: `de ${previousRole} para ${input.role} para [${member.name}]`,
        timestamp: new Date(),
      });
      await this.auditRepo.save(event);
    } catch {
      // silencioso
    }

    try {
      const keycloakId = await this.repo.findKeycloakId(input.memberId);
      if (keycloakId) {
        await this.memberRoleSync.swapMemberRole(keycloakId, previousRole, input.role);
      }
    } catch (err) {
      this.logger.warn(
        `Falha ao sincronizar role de identidade para membro ${input.memberId}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    return updated;
  }
}
