import { Inject, Injectable } from '@nestjs/common';
import { MJV_ASSIGNMENT_REPOSITORY, type MjvAssignmentRepository } from '../../domain/mjv-assignment/mjv-assignment.repository';
import { INTERNAL_AUDIT_REPOSITORY, type InternalAuditRepository } from '../../domain/internal-audit/internal-audit.repository';
import { InternalAudit } from '../../domain/internal-audit/internal-audit.entity';
import { MjvAssignmentNotFoundError } from '../../domain/mjv-assignment/mjv-assignment.errors';

export interface RemoveMjvMemberFromCustomerInput {
  customerId: string;
  mjvUserId: string;
  actorName?: string;
  actorRole?: string;
}

/**
 * Tira o consultor MJV de UM cliente — desfaz a atribuição, nada mais. O
 * usuário MJV continua ativo e alocado nos demais clientes; desativá-lo de vez
 * é `DisableInternalMemberUseCase` (D4 de `mjv-admin-gerencia-membros-do-cliente`).
 */
@Injectable()
export class RemoveMjvMemberFromCustomerUseCase {
  constructor(
    @Inject(MJV_ASSIGNMENT_REPOSITORY) private readonly assignmentRepo: MjvAssignmentRepository,
    @Inject(INTERNAL_AUDIT_REPOSITORY) private readonly auditRepo: InternalAuditRepository,
  ) {}

  async execute(input: RemoveMjvMemberFromCustomerInput): Promise<void> {
    const removed = await this.assignmentRepo.deleteByUserAndCustomer(input.mjvUserId, input.customerId);
    if (!removed) throw new MjvAssignmentNotFoundError();

    try {
      const event = InternalAudit.create({
        event: 'Remoção de cliente',
        severity: 'warning',
        actor: input.actorName ?? 'mjv-admin',
        actorRole: input.actorRole,
        detail: `[${input.mjvUserId}] removido do cliente [${input.customerId}]`,
        timestamp: new Date(),
      });
      await this.auditRepo.save(event);
    } catch {
      // silencioso — mesmo contrato dos demais usecases de membro interno
    }
  }
}
