import { Inject, Injectable } from '@nestjs/common';
import {
  INVITATION_REPOSITORY,
  type InvitationRepository,
} from '../../domain/invitation/invitation.repository';
import { InvitationNotFoundError } from '../../domain/invitation/invitation.errors';
import {
  INTERNAL_AUDIT_REPOSITORY,
  type InternalAuditRepository,
} from '../../domain/internal-audit/internal-audit.repository';
import { InternalAudit } from '../../domain/internal-audit/internal-audit.entity';
import {
  CUSTOMER_ACCOUNT_REPOSITORY,
  type CustomerAccountRepository,
} from '../../domain/customer/customer-account.repository';
import { SendInvitationEmailService } from './send-invitation-email.service';
import type { Invitation } from '../../domain/invitation/invitation.entity';

export interface PendingInvitationView {
  id: string;
  email: string;
  role: string;
  expiresAt: Date;
  createdAt: Date;
  invitedBy: string | null;
}

/** ⚠️ Sem `tokenHash`. O que sai daqui vai para a tela de quem administra. */
function paraView(i: Invitation): PendingInvitationView {
  return {
    id: i.id,
    email: i.email,
    role: i.role,
    expiresAt: i.expiresAt,
    createdAt: i.createdAt,
    invitedBy: i.invitedBy,
  };
}

/**
 * Listagem de convites pendentes de uma organização.
 *
 * Só os USÁVEIS (RN-CLA-006): expirado não aparece. É o que permite reconvidar o
 * mesmo e-mail sem a tela mostrar duas linhas para a mesma pessoa — e é também o
 * motivo de "reenviar um expirado" não existir como caminho legítimo (ver
 * `ResendInvitationUseCase`).
 */
@Injectable()
export class ListInvitationsUseCase {
  constructor(
    @Inject(INVITATION_REPOSITORY) private readonly invitationRepo: InvitationRepository,
  ) {}

  async execute(input: { tenantId: string; now?: Date }): Promise<PendingInvitationView[]> {
    const convites = await this.invitationRepo.listUsableByTenant(
      input.tenantId,
      input.now ?? new Date(),
    );
    return convites.map(paraView);
  }
}

/**
 * Reenvia: rotaciona o token e reinicia a validade cheia.
 *
 * **O token anterior deixa de valer IMEDIATAMENTE** (RN-CLA-011) — a validação é
 * por igualdade de hash, e o hash antigo some da linha. Quem recebeu dois e-mails
 * só consegue entrar pelo último.
 */
@Injectable()
export class ResendInvitationUseCase {
  constructor(
    @Inject(INVITATION_REPOSITORY) private readonly invitationRepo: InvitationRepository,
    @Inject(CUSTOMER_ACCOUNT_REPOSITORY) private readonly customerRepo: CustomerAccountRepository,
    @Inject(INTERNAL_AUDIT_REPOSITORY) private readonly auditRepo: InternalAuditRepository,
    private readonly sendEmail: SendInvitationEmailService,
  ) {}

  async execute(input: {
    invitationId: string;
    tenantId: string;
    actor: string;
    now?: Date;
  }): Promise<void> {
    const agora = input.now ?? new Date();
    const convite = await this.invitationRepo.findById(input.invitationId, input.tenantId);

    // `findById` já é escopado por tenant, então convite de outra organização cai
    // aqui como "não encontrado" — sem comparação manual de tenant (RN-CLA-024).
    if (!convite || !convite.isUsable(agora)) {
      // Reenviar um convite expirado, aceito ou revogado NÃO é caminho legítimo:
      // a listagem nunca mostra nenhum dos três, então a requisição só pode vir
      // fabricada. Para um e-mail com convite vencido, o caminho é CONVIDAR de
      // novo — que reaproveita a mesma linha e rotaciona (design §5.2).
      throw new InvitationNotFoundError();
    }

    const novoToken = convite.rotate(agora);
    await this.invitationRepo.save(convite);

    await this.auditRepo.save(
      InternalAudit.create({
        event: 'Convite reenviado',
        severity: 'info',
        actor: input.actor,
        detail: convite.email,
        timestamp: agora,
        tenantId: input.tenantId,
      }),
    );

    const customer = await this.customerRepo.findById(input.tenantId);
    await this.sendEmail.send({
      to: convite.email,
      plainToken: novoToken,
      customerName: customer?.name ?? 'sua organização',
      invitedBy: convite.invitedBy,
      tenantId: input.tenantId,
      actor: input.actor,
    });
  }
}

/**
 * Revoga: o link para de funcionar e o assento é liberado na hora.
 *
 * Idempotente por fora: revogar duas vezes, ou revogar algo que já expirou,
 * devolve `InvitationNotFoundError` em vez de explodir — para quem administra, o
 * efeito desejado ("este convite não vale mais") já está valendo nos dois casos.
 */
@Injectable()
export class RevokeInvitationUseCase {
  constructor(
    @Inject(INVITATION_REPOSITORY) private readonly invitationRepo: InvitationRepository,
    @Inject(INTERNAL_AUDIT_REPOSITORY) private readonly auditRepo: InternalAuditRepository,
  ) {}

  async execute(input: {
    invitationId: string;
    tenantId: string;
    actor: string;
    now?: Date;
  }): Promise<void> {
    const agora = input.now ?? new Date();
    const convite = await this.invitationRepo.findById(input.invitationId, input.tenantId);

    if (!convite || convite.status !== 'pending') {
      throw new InvitationNotFoundError();
    }

    // Um convite expirado AINDA é revogável, de propósito: ele continua
    // `status='pending'` (D3) e por isso continua ocupando a chave do índice
    // único parcial. Revogá-lo libera o e-mail para um convite novo em linha
    // nova — é a única via de limpeza que existe sem job de housekeeping.
    convite.revoke(agora);
    await this.invitationRepo.save(convite);

    await this.auditRepo.save(
      InternalAudit.create({
        event: 'Convite revogado',
        severity: 'info',
        actor: input.actor,
        detail: convite.email,
        timestamp: agora,
        tenantId: input.tenantId,
      }),
    );
  }
}
