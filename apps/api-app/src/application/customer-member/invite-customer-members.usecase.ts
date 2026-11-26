import { Inject, Injectable, Logger } from '@nestjs/common';
import { CustomerMember } from '../../domain/customer-member/customer-member.entity';
import { CUSTOMER_MEMBER_REPOSITORY, type CustomerMemberRepository } from '../../domain/customer-member/customer-member.repository';
import { CUSTOMER_ACCOUNT_REPOSITORY, type CustomerAccountRepository } from '../../domain/customer/customer-account.repository';
import { SeatLimitExceededError } from '../../domain/customer-member/customer-member.errors';
import { NotFoundError } from '../../domain/errors/domain-error';
import { USER_PROVISION_PORT, type IUserProvisionPort } from '../../application/ports/user-provision.port';
import { MAILER_SERVICE, type IMailerService } from '../../infrastructure/mailer/ses-mailer.service';
import { INTERNAL_AUDIT_REPOSITORY, type InternalAuditRepository } from '../../domain/internal-audit/internal-audit.repository';
import { InternalAudit } from '../../domain/internal-audit/internal-audit.entity';
import { GetMessageUseCase } from '../email-template/get-message.usecase';
import { MJV_MEMBER_REPOSITORY, type MjvMemberRepository } from '../../domain/mjv-assignment/mjv-member.repository';
import { MJV_ASSIGNMENT_REPOSITORY, type MjvAssignmentRepository } from '../../domain/mjv-assignment/mjv-assignment.repository';
import { MjvAssignment } from '../../domain/mjv-assignment/mjv-assignment.entity';
import { UserRepository } from '../../infrastructure/prisma/user.repository';
import { DomainError } from '../../domain/errors/domain-error';
import { SERVICE_UNSTABLE_MESSAGE } from '../../common/service-messages';
import { env } from '../../config/env';
import { INVITATION_REPOSITORY, type InvitationRepository } from '../../domain/invitation/invitation.repository';
import { Invitation } from '../../domain/invitation/invitation.entity';
import { GetSeatUsageUseCase } from '../organization/get-seat-usage.usecase';
import { SendInvitationEmailService } from '../invitation/send-invitation-email.service';

export interface InviteItem {
  /**
   * Opcional desde que o convite virou link de aceite (D7): o nome é informado
   * pela própria pessoa convidada, na tela de aceite. O ramo MJV ainda precisa
   * dele para o e-mail, e recebe um fallback resolvido em `execute`.
   */
  name?: string;
  email: string;
  role?: string;
}

export type InviteResultStatus =
  // Convite de CLIENTE: linha em `invitations` criada (ou rotacionada), e-mail
  // com link de aceite a caminho. Substituiu `'created'`, que descrevia um
  // `User` nascendo no convite — o que não acontece mais (D1).
  | 'invited'
  | 'duplicate'
  | 'error'
  // Ramo MJV: vínculo `MjvAssignment`, não convite.
  | 'assigned'
  | 'already_assigned';

export interface InviteResult {
  email: string;
  status: InviteResultStatus;
  memberId?: string;
  warning?: string;
  error?: string;
}

export interface InviteCustomerMembersInput {
  customerId: string;
  members: InviteItem[];
  callerRole: string;
  actorName?: string;
}

@Injectable()
export class InviteCustomerMembersUseCase {
  constructor(
    @Inject(CUSTOMER_MEMBER_REPOSITORY) private readonly memberRepo: CustomerMemberRepository,
    @Inject(CUSTOMER_ACCOUNT_REPOSITORY) private readonly customerRepo: CustomerAccountRepository,
    @Inject(USER_PROVISION_PORT) private readonly authProvision: IUserProvisionPort,
    @Inject(MAILER_SERVICE) private readonly mailer: IMailerService,
    @Inject(INTERNAL_AUDIT_REPOSITORY) private readonly auditRepo: InternalAuditRepository,
    private readonly getMessage: GetMessageUseCase,
    @Inject(MJV_MEMBER_REPOSITORY) private readonly mjvMemberRepo: MjvMemberRepository,
    @Inject(MJV_ASSIGNMENT_REPOSITORY) private readonly assignmentRepo: MjvAssignmentRepository,
    private readonly userRepo: UserRepository,
    @Inject(INVITATION_REPOSITORY) private readonly invitationRepo: InvitationRepository,
    private readonly getSeatUsage: GetSeatUsageUseCase,
    private readonly sendInvitationEmail: SendInvitationEmailService,
  ) {}

  private readonly logger = new Logger(InviteCustomerMembersUseCase.name);

  async execute(input: InviteCustomerMembersInput): Promise<InviteResult[]> {
    const customer = await this.customerRepo.findById(input.customerId);
    if (!customer) throw new NotFoundError('Cliente não encontrado');

    // Cap do lote INTEIRO, antes de criar qualquer coisa: ou o lote cabe, ou
    // nenhum item é processado. A conta vem do `GetSeatUsageUseCase` — a mesma
    // que a Visão geral exibe —, e agora soma os convites pendentes além dos
    // usuários ativos (RN-CLA-005). Antes era `countActiveByTenant` direto, em
    // duas cópias que divergiriam na primeira mudança.
    const { used, limit } = await this.getSeatUsage.execute({ tenantId: input.customerId });
    const nonMjvCount = input.members.filter(m => !m.email.toLowerCase().endsWith('@mjv.com.br')).length;
    if (limit != null && used + nonMjvCount > limit) {
      throw new SeatLimitExceededError();
    }

    const actor = input.actorName ?? 'sistema';
    const results: InviteResult[] = [];

    const callerIsMjv = input.callerRole.startsWith('mjv-');

    for (const item of input.members) {
      try {
        const isMjvEmail = item.email.toLowerCase().endsWith('@mjv.com.br');
        // Vincular um consultor MJV a um cliente decide alocação de time da MJV —
        // operação interna (D5). Um caller de cliente recebe o item recusado, e
        // nem `MjvAssignment` nem usuário MJV chegam a ser criados.
        if (isMjvEmail && !callerIsMjv) {
          results.push({
            email: item.email,
            status: 'error',
            error: 'Vincular um consultor MJV é uma operação interna. Solicite ao time MJV.',
          });
          continue;
        }
        // O nome deixou de ser obrigatório no convite de cliente (D7), mas o ramo
        // MJV usa `item.name` no e-mail do consultor. O fallback é resolvido AQUI,
        // antes do despacho, justamente para `handleMjvInvite` seguir recebendo um
        // nome definido e não precisar ser tocado (RN-CLA-022).
        const itemMjv: InviteItem & { name: string } = {
          ...item,
          name: item.name?.trim() || item.email.split('@')[0] || item.email,
        };
        const result = isMjvEmail
          ? await this.handleMjvInvite(itemMjv, input.customerId, customer.name, actor)
          : await this.handleCustomerMemberInvite(item, input.customerId, customer.name, actor);
        results.push(result);
      } catch (err) {
        results.push({
          email: item.email,
          status: 'error',
          error: await this.reportUnexpected(err, item.email, input.customerId),
        });
      }
    }

    return results;
  }

  /**
   * Traduz a exceção de um item do lote na mensagem que vai para o cliente.
   *
   * `DomainError` é regra de negócio — a mensagem é escrita para o usuário agir e passa
   * intacta. Qualquer outra coisa é defeito ou indisponibilidade: o detalhe fica no log e
   * na auditoria, e o cliente recebe a mensagem genérica. Sem essa separação, o erro cru
   * do upstream chegava à resposta HTTP com rota interna e status embutidos.
   */
  private async reportUnexpected(err: unknown, email: string, customerId: string): Promise<string> {
    if (err instanceof DomainError) {
      return err.message;
    }

    const reason = err instanceof Error ? err.message : String(err);
    this.logger.error({ event: 'invite-member.unexpected-error', customerId, email, reason });

    try {
      await this.auditRepo.save(InternalAudit.create({
        event: 'Falha inesperada no convite',
        // `InternalAuditSeverity` é 'info' | 'warning' | 'critical' — não há 'error'.
        severity: 'critical',
        actor: 'sistema',
        detail: `${email}: ${reason}`,
        timestamp: new Date(),
        tenantId: customerId,
      }));
    } catch {
      // A auditoria não pode transformar uma falha de item em falha do lote.
    }

    return SERVICE_UNSTABLE_MESSAGE;
  }

  /**
   * Convite de membro de cliente: cria uma `Invitation`, NÃO um `User` (D1).
   *
   * O que saiu daqui e por quê:
   * - `memberRepo.save` — é a mudança que fecha o problema. Nenhum usuário nasce
   *   no convite; ele passa a existir só quando a pessoa define a senha.
   * - `authProvision.provisionAdminUser` — o provedor de identidade não participa
   *   mais deste caminho. A dependência CONTINUA injetada porque
   *   `handleMjvInvite` a usa (linha ~252).
   * - o e-mail de senha temporária — deu lugar ao link de aceite, em cenário
   *   próprio (D8).
   */
  private async handleCustomerMemberInvite(
    item: InviteItem,
    customerId: string,
    customerName: string,
    actor: string,
  ): Promise<InviteResult> {
    const agora = new Date();

    const isDuplicate = await this.memberRepo.existsByEmail(item.email, customerId);
    if (isDuplicate) {
      return { email: item.email, status: 'duplicate' };
    }

    const globalExisting = await this.memberRepo.findByEmailGlobally(item.email);
    if (globalExisting && globalExisting.tenantId !== customerId) {
      return { email: item.email, status: 'error', error: 'Usuário já está cadastrado em outro cliente' };
    }

    const preparado = await this.criarOuRotacionar(item, customerId, actor, agora);
    if (preparado === null) {
      // Já existe convite vivo para este e-mail (RN-CLA-013). Não é erro: é o
      // mesmo pedido feito duas vezes. Quem administra reenvia pela listagem se
      // quiser um token novo — e é por lá que o token antigo é invalidado.
      return { email: item.email, status: 'duplicate' };
    }
    const { invitation, plainToken } = preparado;

    await this.invitationRepo.save(invitation);

    await this.auditRepo.save(InternalAudit.create({
      event: 'Convite enviado',
      severity: 'info',
      actor,
      detail: item.email,
      timestamp: agora,
      tenantId: customerId,
    }));

    // Falha de envio NÃO reverte o convite (RN-CLA-021): o serviço audita e segue,
    // e existe reenvio para tentar de novo.
    await this.sendInvitationEmail.send({
      to: invitation.email,
      plainToken,
      customerName,
      invitedBy: actor,
      tenantId: customerId,
      actor,
    });

    return { email: item.email, status: 'invited', memberId: invitation.id };
  }

  /**
   * Decide entre reusar a linha existente e criar uma nova.
   *
   * ⚠️ Reconvidar um e-mail com convite VENCIDO **atualiza a linha existente** em
   * vez de inserir outra. Não é otimização: o índice único parcial
   * `invitations_pending_unique` proíbe um segundo `pending` para o mesmo
   * (tenant, e-mail), e um convite expirado continua `pending`, porque a
   * expiração é derivada e não muda o status (D3). Reusar é o único caminho —
   * sem isto, o AC 5 da CLA-US-06 não passa e o INSERT estoura em constraint.
   */
  private async criarOuRotacionar(
    item: InviteItem,
    customerId: string,
    actor: string,
    agora: Date,
  ): Promise<{ invitation: Invitation; plainToken: string } | null> {
    const existente = await this.invitationRepo.findPendingByEmail(item.email, customerId);

    // `null` = já há convite vivo; quem chama devolve `duplicate`.
    if (existente?.isUsable(agora)) return null;

    if (existente) {
      const plainToken = existente.rotate(agora);
      // O perfil escolhido AGORA prevalece sobre o de semanas atrás. Sem isto,
      // reconvidar alguém como Admin o traria de volta como User, em silêncio.
      if (item.role) existente.updateRole(item.role, agora);
      return { invitation: existente, plainToken };
    }

    return Invitation.create({
      tenantId: customerId,
      email: item.email,
      role: item.role,
      invitedBy: actor,
      now: agora,
    });
  }

  // `name: string` (e não o `name?` do `InviteItem`) porque o ramo MJV usa o nome
  // no e-mail do consultor. Quem chama resolve o fallback ANTES do despacho, para
  // o corpo deste método seguir intocado (RN-CLA-022).
  private async handleMjvInvite(
    item: InviteItem & { name: string },
    customerId: string,
    customerName: string,
    actor: string,
  ): Promise<InviteResult> {
    const mjvUser = await this.mjvMemberRepo.findByEmail(item.email);

    if (!mjvUser) {
      // Usuário MJV ainda não cadastrado. Antes, a conta era criada no Keycloak e o
      // vínculo ficava para o primeiro login. Sem provedor externo, a api-app — que é a
      // fonte de verdade de usuários — cria o registro e o vínculo sai agora, não depois.
      const provision = await this.authProvision.provisionAdminUser(item.email, item.name, 'mjv-member');
      const { record } = await this.userRepo.createMjvUser({
        email: item.email,
        name: item.name,
        role: 'mjv-member',
      });

      const novoAssignment = MjvAssignment.create({ mjvUserId: record.id, customerId });
      await this.assignmentRepo.save(novoAssignment);

      await this.auditRepo.save(InternalAudit.create({
        event: 'Usuário MJV criado no convite',
        severity: provision.provisioned ? 'info' : 'warning',
        actor,
        detail: provision.provisioned
          ? item.email
          : `${item.email}: sem provedor de identidade — acesso pelo login Google`,
        timestamp: new Date(),
        tenantId: customerId,
      }));

      await this.sendMjvInviteEmail(item, null, customerName, actor, customerId);
      return { email: item.email, status: 'assigned' };
    }

    if (!['mjv-admin', 'mjv-member'].includes(mjvUser.appRole)) {
      return { email: item.email, status: 'error', error: 'E-mail não pertence a usuário interno MJV' };
    }

    const already = await this.assignmentRepo.existsAssignment(mjvUser.id, customerId);
    if (already) {
      return { email: item.email, status: 'error', error: 'Usuário MJV já está associado a este cliente' };
    }

    const assignment = MjvAssignment.create({ mjvUserId: mjvUser.id, customerId });
    await this.assignmentRepo.save(assignment);

    await this.sendMjvInviteEmail(item, mjvUser.name, customerName, actor, customerId);

    return { email: item.email, status: 'assigned' };
  }

  private async sendMjvInviteEmail(
    item: InviteItem & { name: string },
    _resolvedName: string | null,
    customerName: string,
    actor: string,
    customerId: string,
  ): Promise<void> {
    try {
      const template = await this.getMessage.execute({
        scenarioId: 'onboarding.invite.mjv_member',
        locale: 'pt-BR',
      });
      const bodyHtml = template.bodyHtml
        .replaceAll('{{nome_convidado}}', item.name)
        .replaceAll('{{nome_cliente}}', customerName)
        .replaceAll('{{link_plataforma}}', env.APP_PUBLIC_URL);
      await this.mailer.sendWelcomeEmail({
        to: item.email,
        subject: template.subject,
        bodyHtml,
      });
    } catch (emailError) {
      const message = emailError instanceof Error ? emailError.message : 'Erro desconhecido';
      await this.auditRepo.save(
        InternalAudit.create({
          event: 'Falha no envio de convite MJV',
          severity: 'warning',
          actor,
          detail: message,
          timestamp: new Date(),
          tenantId: customerId,
        }),
      );
    }
  }
}
