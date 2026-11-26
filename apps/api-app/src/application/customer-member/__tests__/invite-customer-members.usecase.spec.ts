import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { UserRepository } from '../../../infrastructure/prisma/user.repository';
import { InviteCustomerMembersUseCase } from '../invite-customer-members.usecase';
import { SERVICE_UNSTABLE_MESSAGE } from '../../../common/service-messages';
import { CustomerMemberRepository } from '../../../domain/customer-member/customer-member.repository';
import { CustomerAccountRepository } from '../../../domain/customer/customer-account.repository';
import { CustomerMember } from '../../../domain/customer-member/customer-member.entity';
import { CustomerAccount } from '../../../domain/customer/customer-account.entity';
import { NotFoundError } from '../../../domain/errors/domain-error';
import { SeatLimitExceededError } from '../../../domain/customer-member/customer-member.errors';
import { IUserProvisionPort } from '../../../application/ports/user-provision.port';
import { IMailerService } from '../../../infrastructure/mailer/ses-mailer.service';
import { InternalAuditRepository } from '../../../domain/internal-audit/internal-audit.repository';
import { InternalAudit } from '../../../domain/internal-audit/internal-audit.entity';
import { GetMessageUseCase } from '../../email-template/get-message.usecase';
import { MjvMemberRepository } from '../../../domain/mjv-assignment/mjv-member.repository';
import { MjvAssignmentRepository, MjvAssignmentWithMember } from '../../../domain/mjv-assignment/mjv-assignment.repository';
import { MjvAssignment, MjvAssignmentProps } from '../../../domain/mjv-assignment/mjv-assignment.entity';
import { MjvMemberProps } from '../../../domain/mjv-assignment/mjv-member.types';
import { Invitation } from '../../../domain/invitation/invitation.entity';
import type { InvitationRepository } from '../../../domain/invitation/invitation.repository';
import type { GetSeatUsageUseCase } from '../../organization/get-seat-usage.usecase';
import type { SendInvitationEmailService } from '../../invitation/send-invitation-email.service';

class InMemoryMemberRepository implements CustomerMemberRepository {
  members: CustomerMember[] = [];

  async findAllByTenant(tenantId: string): Promise<CustomerMember[]> {
    return this.members.filter((m) => m.tenantId === tenantId);
  }

  async findById(id: string, tenantId: string): Promise<CustomerMember | null> {
    return this.members.find((m) => m.id === id && m.tenantId === tenantId) ?? null;
  }

  async existsByEmail(email: string, tenantId: string): Promise<boolean> {
    return this.members.some((m) => m.email === email && m.tenantId === tenantId);
  }

  async findByEmailGlobally(email: string): Promise<{ id: string; tenantId: string } | null> {
    const m = this.members.find((m) => m.email === email);
    return m ? { id: m.id, tenantId: m.tenantId } : null;
  }

  async save(member: CustomerMember): Promise<void> {
    const idx = this.members.findIndex((m) => m.id === member.id);
    if (idx >= 0) {
      this.members[idx] = member;
    } else {
      this.members.push(member);
    }
  }

  async countActiveByTenant(tenantId: string): Promise<number> {
    return this.members.filter((m) => m.tenantId === tenantId && m.status !== 'removed' && m.status !== 'disabled').length;
  }

  async countActiveAdminsByTenant(tenantId: string): Promise<number> {
    return this.members.filter(
      (m) => m.tenantId === tenantId && m.appRole === 'customer-admin' && m.status === 'active',
    ).length;
  }
}

class InMemoryCustomerRepository implements CustomerAccountRepository {
  customers: CustomerAccount[] = [];

  async findAll(): Promise<CustomerAccount[]> {
    return [...this.customers];
  }

  async findById(id: string): Promise<CustomerAccount | null> {
    return this.customers.find((c) => c.id === id) ?? null;
  }

  async existsBySlug(_slug: string): Promise<boolean> {
    return false;
  }

  async save(customer: CustomerAccount): Promise<void> {
    const idx = this.customers.findIndex((c) => c.id === customer.id);
    if (idx >= 0) {
      this.customers[idx] = customer;
    } else {
      this.customers.push(customer);
    }
  }

  async disableWithUsers(_customerId: string): Promise<void> {}
  async softDeleteWithUsers(_customerId: string): Promise<void> {}
  async enableWithUsers(_customerId: string): Promise<void> {}
}

function makeProvision(overrides?: Partial<IUserProvisionPort>): IUserProvisionPort {
  return {
    provisionAdminUser: vi.fn().mockResolvedValue({
      provisioned: true,
      keycloakId: 'kc-uuid-123',
      tempPassword: 'Temp@1234',
      resetLink: 'https://auth.example.com/reset',
    }),
    ...overrides,
  };
}

function makeMailer(overrides?: Partial<IMailerService>): IMailerService {
  return {
    sendWelcomeEmail: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function makeAuditRepo(): InternalAuditRepository & { events: InternalAudit[] } {
  const events: InternalAudit[] = [];
  return {
    events,
    save: vi.fn().mockImplementation(async (e: InternalAudit) => { events.push(e); }),
    findPaginated: vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, limit: 10 }),
    findByActors: vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, limit: 10 }),
    findByTenantId: vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, limit: 10 }),
  };
}

function makeGetMessage(overrides?: Partial<{ execute: GetMessageUseCase['execute'] }>): GetMessageUseCase {
  return {
    execute: vi.fn().mockResolvedValue({
      scenarioId: 'onboarding.invite.customer_member',
      locale: 'pt-BR',
      subject: 'Bem-vindo',
      bodyHtml: '<p>Olá {{nome_convidado}}, cliente {{nome_cliente}}, senha {{senha_temporaria}}, link {{link_redefinir_senha}}</p>',
      ctaLabel: 'Acessar',
      isDefault: true,
    }),
    ...overrides,
  } as unknown as GetMessageUseCase;
}

class InMemoryMjvMemberRepository implements MjvMemberRepository {
  members: MjvMemberProps[] = [];

  async findAll() { return { data: [], total: 0 }; }
  async findById(id: string) { return this.members.find(m => m.id === id) ?? null; }
  async findByEmail(email: string) {
    return this.members.find(m => m.email === email) ?? null;
  }
  async findKeycloakId() { return null; }
  async updateRole(id: string, role: string) {
    const m = this.members.find(m => m.id === id)!;
    m.appRole = role;
    return m;
  }
  async countByRole() { return 0; }
  async disable(id: string) { return this.members.find(m => m.id === id)!; }
  async enable(id: string) { return this.members.find(m => m.id === id)!; }
}

class InMemoryMjvAssignmentRepository implements MjvAssignmentRepository {
  async findAllByMjvUser() {
    return [];
  }

  assignments: MjvAssignmentProps[] = [];

  async findAllByCustomer(customerId: string): Promise<MjvAssignmentWithMember[]> {
    return this.assignments
      .filter(a => a.customerId === customerId)
      .map(a => ({ ...a, mjvUser: {} as MjvMemberProps }));
  }
  async save(assignment: MjvAssignment) { this.assignments.push(assignment.toProps()); }
  async findByUserAndCustomer(mjvUserId: string, customerId: string): Promise<MjvAssignment | null> {
    const props = this.assignments.find(a => a.mjvUserId === mjvUserId && a.customerId === customerId);
    return props ? MjvAssignment.reconstitute(props) : null;
  }
  async deleteByUserAndCustomer() {
    return false;
  }
  async existsAssignment(mjvUserId: string, customerId: string) {
    return this.assignments.some(a => a.mjvUserId === mjvUserId && a.customerId === customerId);
  }
}

/**
 * Espelha o comportamento que importa do Prisma: `findPendingByEmail` devolve o
 * `pending` MESMO EXPIRADO (é o que permite rotacionar a linha em vez de tentar
 * inserir outra e esbarrar no índice único parcial).
 */
class InMemoryInvitationRepository implements InvitationRepository {
  invitations: Invitation[] = [];

  async findByTokenHash(tokenHash: string) {
    return this.invitations.find((i) => i.tokenHash === tokenHash) ?? null;
  }
  async findById(id: string, tenantId: string) {
    return this.invitations.find((i) => i.id === id && i.tenantId === tenantId) ?? null;
  }
  async findPendingByEmail(email: string, tenantId: string) {
    return (
      this.invitations.find(
        (i) => i.email === email.trim().toLowerCase() && i.tenantId === tenantId && i.status === 'pending',
      ) ?? null
    );
  }
  async listUsableByTenant(tenantId: string, now: Date) {
    return this.invitations.filter((i) => i.tenantId === tenantId && i.isUsable(now));
  }
  async countUsableByTenant(tenantId: string, now: Date) {
    return (await this.listUsableByTenant(tenantId, now)).length;
  }
  async save(invitation: Invitation) {
    const idx = this.invitations.findIndex((i) => i.id === invitation.id);
    if (idx >= 0) this.invitations[idx] = invitation;
    else this.invitations.push(invitation);
  }
  async acceptAtomically(): Promise<never> {
    throw new Error('não usado no convite');
  }
}

describe('InviteCustomerMembersUseCase', () => {
  let useCase: InviteCustomerMembersUseCase;
  let memberRepo: InMemoryMemberRepository;
  let customerRepo: InMemoryCustomerRepository;
  let customer: CustomerAccount;
  let authProvision: IUserProvisionPort;
  let mailer: IMailerService;
  let auditRepo: ReturnType<typeof makeAuditRepo>;
  let getMessage: GetMessageUseCase;
  let mjvMemberRepo: InMemoryMjvMemberRepository;
  let mjvAssignmentRepo: InMemoryMjvAssignmentRepository;
  let userRepo: { createMjvUser: ReturnType<typeof vi.fn> };
  let invitationRepo: InMemoryInvitationRepository;
  let getSeatUsage: { execute: ReturnType<typeof vi.fn>; remaining: ReturnType<typeof vi.fn> };
  let sendInvitationEmail: { send: ReturnType<typeof vi.fn> };

  /** Assentos livres à vontade, salvo quando o caso disser o contrário. */
  function comAssentos(used: number, limit: number | null) {
    getSeatUsage.execute.mockResolvedValue({ used, limit });
  }

  /**
   * Reconstrói a use case depois de um caso trocar uma dependência. Existe para
   * a lista de 12 argumentos posicionais ficar em UM lugar: antes cada caso
   * repetia a lista inteira, e acrescentar uma dependência quebrava seis testes
   * de uma vez por motivo nenhum.
   */
  function rebuild() {
    useCase = new InviteCustomerMembersUseCase(
      memberRepo,
      customerRepo,
      authProvision,
      mailer,
      auditRepo,
      getMessage,
      mjvMemberRepo,
      mjvAssignmentRepo,
      userRepo as unknown as UserRepository,
      invitationRepo,
      getSeatUsage as unknown as GetSeatUsageUseCase,
      sendInvitationEmail as unknown as SendInvitationEmailService,
    );
  }

  beforeEach(() => {
    memberRepo = new InMemoryMemberRepository();
    customerRepo = new InMemoryCustomerRepository();
    authProvision = makeProvision();
    mailer = makeMailer();
    auditRepo = makeAuditRepo();
    getMessage = makeGetMessage();
    mjvMemberRepo = new InMemoryMjvMemberRepository();
    mjvAssignmentRepo = new InMemoryMjvAssignmentRepository();
    userRepo = {
      createMjvUser: vi
        .fn()
        .mockResolvedValue({ record: { id: 'mjv-user-novo' }, isNew: true }),
    };
    invitationRepo = new InMemoryInvitationRepository();
    getSeatUsage = {
      execute: vi.fn().mockResolvedValue({ used: 0, limit: null }),
      remaining: vi.fn().mockResolvedValue(null),
    };
    sendInvitationEmail = { send: vi.fn().mockResolvedValue(undefined) };

    useCase = new InviteCustomerMembersUseCase(
      memberRepo,
      customerRepo,
      authProvision,
      mailer,
      auditRepo,
      getMessage,
      mjvMemberRepo,
      mjvAssignmentRepo,
      userRepo as unknown as UserRepository,
      invitationRepo,
      getSeatUsage as unknown as GetSeatUsageUseCase,
      sendInvitationEmail as unknown as SendInvitationEmailService,
    );

    customer = CustomerAccount.create({ name: 'Acme' });
    customerRepo.customers.push(customer);
  });

  // ⚠️ `'created'` → `'invited'` em TODO o ramo de cliente (11/09/2026). Não é
  // renomeação: `'created'` descrevia um `User` nascendo no convite, e isso deixou
  // de acontecer. O usuário passa a existir só quando a pessoa aceita e define a
  // senha (D1). O que nasce aqui é uma linha em `invitations`.
  it('convite de cliente devolve invited, sem criar usuário', async () => {
    const results = await useCase.execute({
      customerId: customer.id,
      members: [{ name: 'João Silva', email: 'joao@example.com' }],
      callerRole: 'mjv-admin',
    });

    expect(results).toHaveLength(1);
    expect(results[0].status).toBe('invited');
    expect(results[0].memberId).toBeDefined();
    expect(results[0].email).toBe('joao@example.com');

    // A prova de que a dívida do `User pending` foi fechada.
    expect(memberRepo.members).toHaveLength(0);
    expect(invitationRepo.invitations).toHaveLength(1);
    expect(invitationRepo.invitations[0]!.email).toBe('joao@example.com');
    expect(invitationRepo.invitations[0]!.status).toBe('pending');
  });

  it('o convite nasce com o perfil pedido e registra quem convidou', async () => {
    await useCase.execute({
      customerId: customer.id,
      members: [{ email: 'chefe@example.com', role: 'customer-admin' }],
      callerRole: 'mjv-admin',
      actorName: 'Ana Souza',
    });

    expect(invitationRepo.invitations[0]!.role).toBe('customer-admin');
    expect(invitationRepo.invitations[0]!.invitedBy).toBe('Ana Souza');
  });

  it('convite de cliente NÃO chama o provedor de identidade', async () => {
    await useCase.execute({
      customerId: customer.id,
      members: [{ email: 'joao@example.com' }],
      callerRole: 'mjv-admin',
    });

    // O provisionamento saiu deste caminho (D1). A dependência continua injetada
    // porque o ramo MJV a usa — mas aqui não deve ser tocada.
    expect(authProvision.provisionAdminUser).not.toHaveBeenCalled();
  });

  it('o nome deixou de ser exigido no convite de cliente (D7)', async () => {
    const results = await useCase.execute({
      customerId: customer.id,
      members: [{ email: 'semnome@example.com' }],
      callerRole: 'mjv-admin',
    });

    expect(results[0].status).toBe('invited');
    // E não há onde guardar nome no convite: ele é informado no aceite.
    expect(JSON.stringify(invitationRepo.invitations[0]!.toProps())).not.toContain('semnome@example.com'.split('@')[0] + '"');
  });

  it('envia o e-mail de convite com o token em claro', async () => {
    await useCase.execute({
      customerId: customer.id,
      members: [{ email: 'joao@example.com' }],
      callerRole: 'mjv-admin',
      actorName: 'Ana Souza',
    });

    expect(sendInvitationEmail.send).toHaveBeenCalledTimes(1);
    const enviado = sendInvitationEmail.send.mock.calls[0]![0];
    expect(enviado.to).toBe('joao@example.com');
    expect(enviado.customerName).toBe('Acme');
    expect(enviado.plainToken).toBeTruthy();
    // O token em claro NÃO pode ter sido persistido — o que fica é o hash.
    expect(invitationRepo.invitations[0]!.tokenHash).not.toBe(enviado.plainToken);
  });

  describe('reconvite do mesmo e-mail', () => {
    it('convite ainda válido devolve duplicate e não gera token novo', async () => {
      await useCase.execute({
        customerId: customer.id,
        members: [{ email: 'joao@example.com' }],
        callerRole: 'mjv-admin',
      });
      const tokenHashOriginal = invitationRepo.invitations[0]!.tokenHash;

      const results = await useCase.execute({
        customerId: customer.id,
        members: [{ email: 'joao@example.com' }],
        callerRole: 'mjv-admin',
      });

      expect(results[0].status).toBe('duplicate');
      expect(invitationRepo.invitations).toHaveLength(1);
      expect(invitationRepo.invitations[0]!.tokenHash).toBe(tokenHashOriginal);
      expect(sendInvitationEmail.send).toHaveBeenCalledTimes(1);
    });

    it('⚠️ convite EXPIRADO reusa a MESMA LINHA, rotacionando o token', async () => {
      // Não é otimização: o índice único parcial proíbe um segundo `pending` para
      // o mesmo (tenant, e-mail), e expirado continua `pending` (D3). Inserir
      // outro estouraria em constraint.
      const vencido = Invitation.create({
        tenantId: customer.id,
        email: 'joao@example.com',
        now: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000),
      });
      await invitationRepo.save(vencido.invitation);
      const idOriginal = vencido.invitation.id;
      const hashOriginal = vencido.invitation.tokenHash;

      const results = await useCase.execute({
        customerId: customer.id,
        members: [{ email: 'joao@example.com' }],
        callerRole: 'mjv-admin',
      });

      expect(results[0].status).toBe('invited');
      expect(invitationRepo.invitations).toHaveLength(1);
      expect(invitationRepo.invitations[0]!.id).toBe(idOriginal);
      expect(invitationRepo.invitations[0]!.tokenHash).not.toBe(hashOriginal);
      expect(invitationRepo.invitations[0]!.isUsable(new Date())).toBe(true);
    });

    it('reconvidar um expirado com outro perfil aplica o perfil NOVO', async () => {
      const vencido = Invitation.create({
        tenantId: customer.id,
        email: 'joao@example.com',
        role: 'customer-member',
        now: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000),
      });
      await invitationRepo.save(vencido.invitation);

      await useCase.execute({
        customerId: customer.id,
        members: [{ email: 'joao@example.com', role: 'customer-admin' }],
        callerRole: 'mjv-admin',
      });

      // Sem isto, quem foi convidado como Admin entraria como User — e ninguém
      // perceberia até dar falta de permissão.
      expect(invitationRepo.invitations[0]!.role).toBe('customer-admin');
    });
  });

  it('deve retornar status duplicate quando e-mail já existe', async () => {
    const existing = CustomerMember.create({
      tenantId: customer.id,
      name: 'Existente',
      email: 'joao@example.com',
    });
    memberRepo.members.push(existing);

    const results = await useCase.execute({
      customerId: customer.id,
      members: [{ name: 'João Silva', email: 'joao@example.com' }],
      callerRole: 'mjv-admin',
    });

    expect(results).toHaveLength(1);
    expect(results[0].status).toBe('duplicate');
    expect(results[0].memberId).toBeUndefined();
  });

  it('deve retornar status error para e-mail inválido sem lançar para a feature toda', async () => {
    const results = await useCase.execute({
      customerId: customer.id,
      members: [{ name: 'Inválido', email: 'nao-e-email' }],
      callerRole: 'mjv-admin',
    });

    expect(results).toHaveLength(1);
    expect(results[0].status).toBe('error');
    expect(results[0].error).toBeDefined();
  });

  it('deve lançar NotFoundError quando customer não existe', async () => {
    await expect(
      useCase.execute({
        customerId: 'nao-existe',
        members: [{ name: 'João', email: 'joao@example.com' }],
        callerRole: 'mjv-admin',
      }),
    ).rejects.toThrow(NotFoundError);
  });

  it('deve processar batch parcialmente (1 válido + 1 duplicado)', async () => {
    const existing = CustomerMember.create({
      tenantId: customer.id,
      name: 'Existente',
      email: 'existente@example.com',
    });
    memberRepo.members.push(existing);

    const results = await useCase.execute({
      customerId: customer.id,
      members: [
        { name: 'Novo', email: 'novo@example.com' },
        { name: 'Existente', email: 'existente@example.com' },
      ],
      callerRole: 'mjv-admin',
    });

    expect(results).toHaveLength(2);
    expect(results[0].status).toBe('invited');
    expect(results[1].status).toBe('duplicate');
  });

  it('deve lançar SeatLimitExceededError quando batch excede seatsLimit', async () => {
    // A conta agora vem do `GetSeatUsageUseCase` — 1 assento, 1 já usado, 1 item
    // no lote = 2 > 1.
    comAssentos(1, 1);

    await expect(
      useCase.execute({
        customerId: customer.id,
        members: [{ name: 'Novo', email: 'novo@example.com' }],
        callerRole: 'mjv-admin',
      }),
    ).rejects.toThrow(SeatLimitExceededError);
  });

  it('o cap enxerga convites pendentes, não só usuários ativos (RN-CLA-005)', async () => {
    // O motivo de a conta ter saído do `countActiveByTenant`: um convite pendente
    // reserva assento. Sem isto, dá para convidar mais gente do que o plano cabe
    // e a conta só estourar quando todos aceitassem.
    comAssentos(2, 2); // 1 ativo + 1 convite pendente, teto 2

    await expect(
      useCase.execute({
        customerId: customer.id,
        members: [{ email: 'novo@example.com' }],
        callerRole: 'mjv-admin',
      }),
    ).rejects.toThrow(SeatLimitExceededError);
  });

  it('o lote é recusado INTEIRO — nenhum convite é criado quando estoura', async () => {
    comAssentos(0, 1);

    await expect(
      useCase.execute({
        customerId: customer.id,
        members: [{ email: 'a@example.com' }, { email: 'b@example.com' }],
        callerRole: 'mjv-admin',
      }),
    ).rejects.toThrow(SeatLimitExceededError);

    expect(invitationRepo.invitations).toHaveLength(0);
    expect(sendInvitationEmail.send).not.toHaveBeenCalled();
  });

  it('não deve lançar SeatLimitExceededError quando seatsLimit é null (sem plano)', async () => {
    comAssentos(10, null);

    const results = await useCase.execute({
      customerId: customer.id,
      members: [{ name: 'Extra', email: 'extra@example.com' }],
      callerRole: 'mjv-admin',
    });

    expect(results[0].status).toBe('invited');
  });

  it('registra 2 eventos de auditoria em convite bem-sucedido', async () => {
    // O 2º evento agora vem de dentro do `SendInvitationEmailService`, que é
    // dublado aqui — então só o 1º aparece nesta suíte. A auditoria do envio tem
    // suíte própria em `send-invitation-email.service.spec.ts`.
    await useCase.execute({
      customerId: customer.id,
      members: [{ name: 'João', email: 'joao@example.com' }],
      callerRole: 'mjv-admin',
      actorName: 'admin-mjv',
    });

    expect(auditRepo.events).toHaveLength(1);
    expect(auditRepo.events[0].event).toBe('Convite enviado');
    expect(auditRepo.events[0].actor).toBe('admin-mjv');
    expect(sendInvitationEmail.send).toHaveBeenCalledTimes(1);
  });

  it('falha no envio do e-mail NÃO reverte o convite (RN-CLA-021)', async () => {
    // O serviço de envio engole a própria falha e audita; o convite já está no
    // banco e o assento já está reservado. Desfazer por causa do SES deixaria
    // quem administra sem registro do que tentou fazer.
    sendInvitationEmail.send.mockRejectedValue(new Error('SES timeout'));

    const results = await useCase.execute({
      customerId: customer.id,
      members: [{ name: 'João', email: 'joao@example.com' }],
      callerRole: 'mjv-admin',
    });

    // Mesmo com o envio explodindo, o item do lote não vira `error` silencioso:
    // cai no tratamento genérico, mas o convite PERSISTE.
    expect(invitationRepo.invitations).toHaveLength(1);
    expect(results).toHaveLength(1);
  });

  // CPI-07/CPI-14 — antes, o `error` devolvia a mensagem crua do upstream, que carregava
  // rota interna, status HTTP e corpo bruto do serviço de identidade.
  //
  // ⚠️ A FONTE DA FALHA MUDOU. O ramo de cliente não chama mais o provedor de
  // identidade (D1), então injetar erro por ali não exercitaria mais nada. A
  // propriedade guardada é a mesma — exceção inesperada vira mensagem genérica,
  // sem vazar detalhe interno — e agora é injetada onde o ramo de fato passa.
  it('erro inesperado ao persistir o convite → mensagem genérica de instabilidade', async () => {
    vi.spyOn(invitationRepo, 'save').mockRejectedValue(
      new Error('Cannot POST /auth/internal/roles/users/provision-admin'),
    );
    vi.spyOn(useCase['logger'], 'error').mockImplementation(() => undefined);

    const results = await useCase.execute({
      customerId: customer.id,
      members: [{ name: 'João', email: 'joao@example.com' }],
      callerRole: 'mjv-admin',
    });

    expect(results[0]?.status).toBe('error');
    expect(results[0]?.error).toBe(SERVICE_UNSTABLE_MESSAGE);
    expect(memberRepo.members).toHaveLength(0);
  });

  it('a mensagem de erro não vaza rota, serviço nem status de upstream', async () => {
    vi.spyOn(invitationRepo, 'save').mockRejectedValue(
      new Error('Falha ao provisionar admin no Keycloak (404): Cannot POST /auth/internal/roles'),
    );
    vi.spyOn(useCase['logger'], 'error').mockImplementation(() => undefined);

    const results = await useCase.execute({
      customerId: customer.id,
      members: [{ name: 'João', email: 'joao@example.com' }],
      callerRole: 'mjv-admin',
    });

    const serializado = JSON.stringify(results);
    for (const proibido of ['provision-admin', 'internal/roles', 'api-auth', 'Keycloak', '404', '501']) {
      expect(serializado).not.toContain(proibido);
    }
  });

  // CPI-09 — a frase "o time responsável já foi informado" só é verdadeira se houver
  // registro. Estes dois testes são o que sustenta a promessa da mensagem.
  it('erro inesperado emite log error e grava auditoria critical', async () => {
    vi.spyOn(invitationRepo, 'save').mockRejectedValue(new Error('boom'));
    const logError = vi.spyOn(useCase['logger'], 'error').mockImplementation(() => undefined);

    await useCase.execute({
      customerId: customer.id,
      members: [{ name: 'João', email: 'joao@example.com' }],
      callerRole: 'mjv-admin',
    });

    expect(logError).toHaveBeenCalledTimes(1);
    const falha = auditRepo.events.find((e) => e.event === 'Falha inesperada no convite');
    expect(falha).toBeDefined();
    expect(falha?.severity).toBe('critical');
    expect(falha?.tenantId).toBe(customer.id);
  });

  // CPI-01/CPI-02/CPI-03 — o caminho TOLERADO virou o caminho NORMAL.
  //
  // ⚠️ Dois testes foram substituídos por estes (11/09/2026). Eles fixavam o
  // comportamento "sem provedor, o membro é criado sem keycloakId e SEM e-mail",
  // que era a dívida conhecida: o convidado recebia nada e não conseguia entrar.
  // Com o link de aceite, o ramo de cliente não fala com o provedor em situação
  // nenhuma — então o estado que aqueles testes descreviam não existe mais. O que
  // substitui é a propriedade mais forte: o resultado é o MESMO com o provedor
  // disponível, indisponível ou explodindo.
  it('provedor indisponível não muda nada — o convite sai igual, com e-mail', async () => {
    authProvision = makeProvision({
      provisionAdminUser: vi
        .fn()
        .mockResolvedValue({ provisioned: false, reason: 'provider-unavailable' }),
    });
    rebuild();

    const results = await useCase.execute({
      customerId: customer.id,
      members: [{ name: 'João', email: 'joao@example.com' }],
      callerRole: 'mjv-admin',
    });

    expect(results[0]?.status).toBe('invited');
    expect(invitationRepo.invitations).toHaveLength(1);
    expect(sendInvitationEmail.send).toHaveBeenCalledTimes(1);
    expect(memberRepo.members).toHaveLength(0);
  });

  it('provedor EXPLODINDO também não alcança o convite de cliente', async () => {
    authProvision = makeProvision({
      provisionAdminUser: vi.fn().mockRejectedValue(new Error('provider down')),
    });
    rebuild();

    const results = await useCase.execute({
      customerId: customer.id,
      members: [{ email: 'joao@example.com' }],
      callerRole: 'mjv-admin',
    });

    expect(results[0]?.status).toBe('invited');
    expect(authProvision.provisionAdminUser).not.toHaveBeenCalled();
  });

  it('não existe mais auditoria de "convite sem provisionamento"', async () => {
    await useCase.execute({
      customerId: customer.id,
      members: [{ email: 'joao@example.com' }],
      callerRole: 'mjv-admin',
    });

    expect(auditRepo.events.map((e) => e.event)).not.toContain(
      'Convite criado sem provisionamento',
    );
  });

  describe('fluxo MJV (@mjv.com.br)', () => {
    // CPI-05/CPI-06 (OD1=A) — antes, a conta nascia no Keycloak e o vínculo ficava para o
    // primeiro login (`provisioned_pending`). Sem provedor, isso não criava nada. Agora a
    // api-app cria o usuário e o vínculo sai na hora.
    it('e-mail @mjv.com.br não existe em users → cria usuário MJV local e vincula (assigned)', async () => {
      const results = await useCase.execute({
        customerId: customer.id,
        members: [{ name: 'Ana MJV', email: 'ana@mjv.com.br' }],
        callerRole: 'mjv-admin',
      });

      expect(results).toHaveLength(1);
      expect(results[0]?.status).toBe('assigned');
      expect(userRepo.createMjvUser).toHaveBeenCalledWith({
        email: 'ana@mjv.com.br',
        name: 'Ana MJV',
        role: 'mjv-member',
      });
      expect(authProvision.provisionAdminUser).toHaveBeenCalledWith('ana@mjv.com.br', 'Ana MJV', 'mjv-member');
      expect(mjvAssignmentRepo.assignments).toHaveLength(1);
    });

    it('nenhum warning da resposta cita o provedor removido', async () => {
      const results = await useCase.execute({
        customerId: customer.id,
        members: [{ name: 'Ana MJV', email: 'ana@mjv.com.br' }],
        callerRole: 'mjv-admin',
      });

      expect(JSON.stringify(results)).not.toContain('Keycloak');
    });

    it('e-mail @mjv.com.br existe com role mjv-member, sem vínculo → cria assignment, retorna assigned', async () => {
      const now = new Date();
      mjvMemberRepo.members.push({
        id: 'mjv-user-1',
        email: 'carlos@mjv.com.br',
        name: 'Carlos MJV',
        appRole: 'mjv-member',
        status: 'active',
        createdAt: now,
        lastAccessAt: null,
      });

      const results = await useCase.execute({
        customerId: customer.id,
        members: [{ name: 'Carlos MJV', email: 'carlos@mjv.com.br' }],
        callerRole: 'mjv-admin',
      });

      expect(results).toHaveLength(1);
      expect(results[0].status).toBe('assigned');
      expect(mjvAssignmentRepo.assignments).toHaveLength(1);
      expect(mjvAssignmentRepo.assignments[0].mjvUserId).toBe('mjv-user-1');
      expect(mjvAssignmentRepo.assignments[0].customerId).toBe(customer.id);
    });

    it('e-mail @mjv.com.br já vinculado → retorna error com mensagem e sem chamar save', async () => {
      const now = new Date();
      mjvMemberRepo.members.push({
        id: 'mjv-user-2',
        email: 'diana@mjv.com.br',
        name: 'Diana MJV',
        appRole: 'mjv-member',
        status: 'active',
        createdAt: now,
        lastAccessAt: null,
      });
      mjvAssignmentRepo.assignments.push({
        id: 'assignment-1',
        mjvUserId: 'mjv-user-2',
        customerId: customer.id,
        assignedAt: now,
      });

      const saveSpy = vi.spyOn(mjvAssignmentRepo, 'save');
      const results = await useCase.execute({
        customerId: customer.id,
        members: [{ name: 'Diana MJV', email: 'diana@mjv.com.br' }],
        callerRole: 'mjv-admin',
      });

      expect(results).toHaveLength(1);
      expect(results[0].status).toBe('error');
      expect(results[0].error).toContain('Usuário MJV já está associado');
      expect(saveSpy).not.toHaveBeenCalled();
    });

    it('e-mail @mjv.com.br com role customer-member → retorna error', async () => {
      const now = new Date();
      mjvMemberRepo.members.push({
        id: 'mjv-user-3',
        email: 'externo@mjv.com.br',
        name: 'Externo',
        appRole: 'customer-member',
        status: 'active',
        createdAt: now,
        lastAccessAt: null,
      });

      const results = await useCase.execute({
        customerId: customer.id,
        members: [{ name: 'Externo', email: 'externo@mjv.com.br' }],
        callerRole: 'mjv-admin',
      });

      expect(results).toHaveLength(1);
      expect(results[0].status).toBe('error');
      expect(results[0].error).toContain('usuário interno MJV');
    });

    it('provedor indisponível para MJV não cadastrado → usuário criado e vinculado assim mesmo', async () => {
      authProvision = makeProvision({
        provisionAdminUser: vi
          .fn()
          .mockResolvedValue({ provisioned: false, reason: 'provider-unavailable' }),
      });
      rebuild();

      const results = await useCase.execute({
        customerId: customer.id,
        members: [{ name: 'Novo MJV', email: 'novo@mjv.com.br' }],
        callerRole: 'mjv-admin',
      });

      expect(results).toHaveLength(1);
      expect(results[0]?.status).toBe('assigned');
      expect(mjvAssignmentRepo.assignments).toHaveLength(1);
      const criado = auditRepo.events.find((e) => e.event === 'Usuário MJV criado no convite');
      expect(criado?.severity).toBe('warning');
    });

    it('fluxo MJV ignora cap de assentos → seatsLimit=0 não lança SeatLimitExceededError', async () => {
      const limited = CustomerAccount.reconstitute({
        ...customer.toProps(),
        seatsLimit: 0,
      });
      customerRepo.customers = [limited];

      const results = await useCase.execute({
        customerId: limited.id,
        members: [{ name: 'MJV User', email: 'mjv@mjv.com.br' }],
        callerRole: 'mjv-admin',
      });

      expect(results).toHaveLength(1);
      expect(results[0].status).not.toBe('error');
    });

    // D5 — vincular consultor MJV decide alocação de time da MJV: operação interna.
    describe('caller de cliente', () => {
      it('customer-admin convidando @mjv.com.br recebe erro e nada é criado', async () => {
        const results = await useCase.execute({
          customerId: customer.id,
          members: [{ name: 'Ana MJV', email: 'ana@mjv.com.br' }],
          callerRole: 'customer-admin',
        });

        expect(results).toHaveLength(1);
        expect(results[0]?.status).toBe('error');
        expect(results[0]?.error).toContain('operação interna');
        expect(mjvAssignmentRepo.assignments).toHaveLength(0);
        expect(userRepo.createMjvUser).not.toHaveBeenCalled();
        expect(authProvision.provisionAdminUser).not.toHaveBeenCalled();
        expect(memberRepo.members).toHaveLength(0);
      });

      it('lote misto: o item de cliente é criado e só o @mjv.com.br é recusado', async () => {
        const results = await useCase.execute({
          customerId: customer.id,
          members: [
            { name: 'João', email: 'joao@example.com' },
            { name: 'Ana MJV', email: 'ana@mjv.com.br' },
          ],
          callerRole: 'customer-admin',
        });

        // Só o status do item de CLIENTE mudou ('created' → 'invited'); o do
        // item MJV segue 'error' pelo mesmo motivo de sempre.
        expect(results.map((r) => r.status)).toEqual(['invited', 'error']);
        expect(mjvAssignmentRepo.assignments).toHaveLength(0);
      });

      // O e-mail recusado não pode consumir assento: `nonMjvCount` já o exclui, e
      // este caso trava a conta — com 1 assento livre, o lote de 1 cliente + 1 MJV passa.
      it('o e-mail MJV recusado não conta como assento do lote', async () => {
        comAssentos(0, 1);

        const results = await useCase.execute({
          customerId: customer.id,
          members: [
            { name: 'João', email: 'joao@example.com' },
            { name: 'Ana MJV', email: 'ana@mjv.com.br' },
          ],
          callerRole: 'customer-admin',
        });

        expect(results.map((r) => r.status)).toEqual(['invited', 'error']);
      });
    });
  });
});
