import { Test } from '@nestjs/testing';
import { type Mocked } from 'vitest';
import { Reflector } from '@nestjs/core';
import { ForbiddenException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { SERVICE_UNSTABLE_MESSAGE } from '../../../../common/service-messages';
import { RolesGuard } from '../../../../common/guards/roles.guard';
import { MjvMemberAssignmentGuard } from '../../../../common/guards/mjv-member-assignment.guard';
import { MJV_ASSIGNMENT_REPOSITORY } from '../../../../domain/mjv-assignment/mjv-assignment.repository';
import { managedCustomerIdFactory } from '../../../../common/decorators/managed-customer-id.decorator';
import { CustomerMembersController } from '../customer-members.controller';
import {
  InviteCustomerMembersUseCase,
  ListCustomerMembersUseCase,
  UpdateCustomerMemberRoleUseCase,
  RemoveCustomerMemberUseCase,
  DisableCustomerMemberUseCase,
  EnableCustomerMemberUseCase,
  UpdateCustomerMemberFeatureFlagsUseCase,
} from '../../../../application/customer-member';
import {
  ListInvitationsUseCase,
  ResendInvitationUseCase,
  RevokeInvitationUseCase,
  type PendingInvitationView,
} from '../../../../application/invitation/manage-invitations.usecase';
import { InvitationNotFoundError } from '../../../../domain/invitation/invitation.errors';
import { ValidationError } from '../../../../domain/errors';
import { MemberRoleForbiddenError } from '../../../../domain/customer-member/customer-member.errors';

function mockRequest(
  body: unknown = {},
  headers: Record<string, string> = {},
  user?: { sub?: string; roles?: string[]; name?: string },
): any {
  return { body, headers, user };
}

function mockResponse(): any {
  return { status: vi.fn().mockReturnThis() };
}

/**
 * Resolve o `customerId` do jeito que o Nest resolveria em runtime, para que o
 * teste unitario do controller exercite o `@ManagedCustomerId()` em vez de
 * assumir o valor. `roles` e o que o `GatewayContextGuard` colocou em
 * `req.user`; `param` e o `:customerId` que o cliente mandou na URL.
 */
function resolverEscopo(roles: string[], tenantId: string, param?: string): string {
  const ctx = {
    switchToHttp: () => ({
      getRequest: () => ({
        headers: { 'x-tenant-id': tenantId },
        params: { customerId: param },
        user: { roles },
      }),
    }),
  } as unknown as ExecutionContext;
  return managedCustomerIdFactory(undefined, ctx);
}

/** Roda o `RolesGuard` real contra o handler pedido, com as roles do token. */
function rodarRolesGuard(handler: (...args: any[]) => unknown, roles: string[]): boolean {
  const guard = new RolesGuard(new Reflector());
  const ctx = {
    getHandler: () => handler,
    getClass: () => CustomerMembersController,
    switchToHttp: () => ({ getRequest: () => ({ user: { roles } }) }),
  } as unknown as ExecutionContext;
  return guard.canActivate(ctx);
}

describe('CustomerMembersController', () => {
  let controller: CustomerMembersController;
  let inviteMembers: Mocked<InviteCustomerMembersUseCase>;
  let listMembers: Mocked<ListCustomerMembersUseCase>;
  let updateRole: Mocked<UpdateCustomerMemberRoleUseCase>;
  let removeMember: Mocked<RemoveCustomerMemberUseCase>;
  let disableMember: Mocked<DisableCustomerMemberUseCase>;
  let enableMember: Mocked<EnableCustomerMemberUseCase>;
  let updateFeatureFlags: Mocked<UpdateCustomerMemberFeatureFlagsUseCase>;
  let listInvitations: Mocked<ListInvitationsUseCase>;
  let resendInvitation: Mocked<ResendInvitationUseCase>;
  let revokeInvitation: Mocked<RevokeInvitationUseCase>;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      controllers: [CustomerMembersController],
      providers: [
        { provide: InviteCustomerMembersUseCase, useValue: { execute: vi.fn() } },
        { provide: ListCustomerMembersUseCase, useValue: { execute: vi.fn() } },
        { provide: UpdateCustomerMemberRoleUseCase, useValue: { execute: vi.fn() } },
        { provide: RemoveCustomerMemberUseCase, useValue: { execute: vi.fn() } },
        { provide: DisableCustomerMemberUseCase, useValue: { execute: vi.fn() } },
        { provide: EnableCustomerMemberUseCase, useValue: { execute: vi.fn() } },
        { provide: UpdateCustomerMemberFeatureFlagsUseCase, useValue: { execute: vi.fn() } },
        { provide: ListInvitationsUseCase, useValue: { execute: vi.fn() } },
        { provide: ResendInvitationUseCase, useValue: { execute: vi.fn() } },
        { provide: RevokeInvitationUseCase, useValue: { execute: vi.fn() } },
        // O `MjvMemberAssignmentGuard` da classe é instanciado pelo Nest junto
        // com o controller e pede o repositório de atribuições.
        { provide: MJV_ASSIGNMENT_REPOSITORY, useValue: { existsAssignment: vi.fn() } },
      ],
    }).compile();

    controller = module.get(CustomerMembersController);
    inviteMembers = module.get(InviteCustomerMembersUseCase);
    listMembers = module.get(ListCustomerMembersUseCase);
    updateRole = module.get(UpdateCustomerMemberRoleUseCase);
    removeMember = module.get(RemoveCustomerMemberUseCase);
    disableMember = module.get(DisableCustomerMemberUseCase);
    enableMember = module.get(EnableCustomerMemberUseCase);
    updateFeatureFlags = module.get(UpdateCustomerMemberFeatureFlagsUseCase);
    listInvitations = module.get(ListInvitationsUseCase);
    resendInvitation = module.get(ResendInvitationUseCase);
    revokeInvitation = module.get(RevokeInvitationUseCase);
  });

  describe('GET /:customerId/members', () => {
    it('deve delegar ao ListCustomerMembersUseCase', async () => {
      const expected = [{ id: 'member-1', name: 'João', email: 'joao@ex.com', role: 'customer-member' }];
      listMembers.execute.mockResolvedValue(expected as any);

      const result = await controller.list('customer-1');

      expect(listMembers.execute).toHaveBeenCalledWith({ customerId: 'customer-1' });
      expect(result).toEqual(expected);
    });
  });

  describe('POST /:customerId/members/invite', () => {
    it('deve delegar ao InviteCustomerMembersUseCase com callerRole derivado de req.user.roles', async () => {
      const expected = [{ email: 'joao@ex.com', status: 'created' }];
      inviteMembers.execute.mockResolvedValue(expected as any);

      const body = { members: [{ name: 'João', email: 'joao@ex.com', role: 'customer-member' }] };
      const req = mockRequest(body, {}, { roles: ['mjv-admin'] });
      const res = mockResponse();

      const result = await controller.invite('customer-1', req, res);

      expect(inviteMembers.execute).toHaveBeenCalledWith({
        customerId: 'customer-1',
        members: body.members,
        callerRole: 'mjv-admin',
        actorName: undefined,
      });
      expect(res.status).toHaveBeenCalledWith(201);
      expect(result).toEqual(expected);
    });

    // CPI-13 — o resultado parcial é preservado: o 400 não pode apagar quem foi criado.
    it('lote parcial devolve 400 E mantém o item criado na resposta', async () => {
      const results = [
        { email: 'a@ex.com', status: 'created', memberId: 'm-1' },
        { email: 'b@ex.com', status: 'error', error: SERVICE_UNSTABLE_MESSAGE },
      ];
      inviteMembers.execute.mockResolvedValue(results as any);

      const body = { members: [{ name: 'A', email: 'a@ex.com' }, { name: 'B', email: 'b@ex.com' }] };
      const req = mockRequest(body, {}, { roles: ['mjv-admin'] });
      const res = mockResponse();

      const out = await controller.invite('customer-1', req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(out).toHaveLength(2);
      expect(out[0]).toMatchObject({ status: 'created', memberId: 'm-1' });
    });

    // CPI-14 — a resposta é a superfície pública: nada de rota, serviço ou status interno.
    it('a resposta não carrega rota, serviço nem status de upstream', async () => {
      const results = [{ email: 'b@ex.com', status: 'error', error: SERVICE_UNSTABLE_MESSAGE }];
      inviteMembers.execute.mockResolvedValue(results as any);

      const body = { members: [{ name: 'B', email: 'b@ex.com' }] };
      const req = mockRequest(body, {}, { roles: ['mjv-admin'] });
      const res = mockResponse();

      const out = await controller.invite('customer-1', req, res);

      const serializado = JSON.stringify(out);
      for (const proibido of ['provision-admin', 'internal/roles', 'api-auth', 'Keycloak', 'statusCode']) {
        expect(serializado).not.toContain(proibido);
      }
    });

    it('retorna 400 quando há erros parciais', async () => {
      const results = [
        { email: 'a@ex.com', status: 'created' },
        { email: 'b@ex.com', status: 'error', error: 'Usuário já está cadastrado em outro cliente' },
      ];
      inviteMembers.execute.mockResolvedValue(results as any);

      const body = { members: [{ name: 'A', email: 'a@ex.com' }, { name: 'B', email: 'b@ex.com' }] };
      const req = mockRequest(body, {}, { roles: ['mjv-admin'] });
      const res = mockResponse();

      await controller.invite('customer-1', req, res);

      expect(res.status).toHaveBeenCalledWith(400);
    });

    it('ignora o header x-app-role e deriva callerRole apenas de req.user.roles', async () => {
      const expected = [{ email: 'joao@ex.com', status: 'created' }];
      inviteMembers.execute.mockResolvedValue(expected as any);

      const body = { members: [{ name: 'João', email: 'joao@ex.com', role: 'customer-member' }] };
      // Header forjado tentando elevar privilégio; deve ser ignorado.
      const req = mockRequest(body, { 'x-app-role': 'mjv-admin' }, { roles: ['customer-admin'] });
      const res = mockResponse();

      await controller.invite('customer-1', req, res);

      expect(inviteMembers.execute).toHaveBeenCalledWith({
        customerId: 'customer-1',
        members: body.members,
        callerRole: 'customer-admin',
        actorName: undefined,
      });
    });

    it('usa callerRole vazio quando req.user não tem roles', async () => {
      inviteMembers.execute.mockResolvedValue([] as any);

      const body = { members: [{ name: 'João', email: 'joao@ex.com', role: 'customer-member' }] };
      const req = mockRequest(body, {});
      const res = mockResponse();

      await controller.invite('customer-1', req, res);

      expect(inviteMembers.execute).toHaveBeenCalledWith({
        customerId: 'customer-1',
        members: body.members,
        callerRole: '',
        actorName: undefined,
      });
    });

    it('deve lançar ValidationError com body inválido', async () => {
      const req = mockRequest({ members: [] });
      const res = mockResponse();

      await expect(controller.invite('customer-1', req, res)).rejects.toThrow(ValidationError);
    });

    it('deve passar actorName ao use case quando usuário tem name', async () => {
      inviteMembers.execute.mockResolvedValue([] as any);

      const body = { members: [{ name: 'João', email: 'joao@ex.com', role: 'customer-member' }] };
      const req = mockRequest(body, {}, { roles: ['mjv-admin'], name: 'Admin MJV' });
      const res = mockResponse();

      await controller.invite('customer-1', req, res);

      expect(inviteMembers.execute).toHaveBeenCalledWith({
        customerId: 'customer-1',
        members: body.members,
        callerRole: 'mjv-admin',
        actorName: 'Admin MJV',
      });
    });
  });

  describe('PATCH /:customerId/members/:memberId/role', () => {
    it('deve delegar ao UpdateCustomerMemberRoleUseCase com callerRole de req.user.roles (mjv-admin permitido)', async () => {
      const expected = { id: 'member-1', role: 'customer-admin' };
      updateRole.execute.mockResolvedValue(expected as any);

      const req = mockRequest({ role: 'customer-admin' }, {}, { roles: ['mjv-admin'] });

      const result = await controller.updateMemberRole('customer-1', 'member-1', req);

      expect(updateRole.execute).toHaveBeenCalledWith({
        customerId: 'customer-1',
        memberId: 'member-1',
        role: 'customer-admin',
        callerRole: 'mjv-admin',
      });
      expect(result).toEqual(expected);
    });

    // RN-OAM-006 substitui a RN-GMC-010: promover a customer-admin passou a ser o
    // caso de uso central da US, não mais escalonamento a bloquear.
    it('customer-admin atribuindo customer-admin é permitido e chega ao use case', async () => {
      const expected = { id: 'member-1', role: 'customer-admin' };
      updateRole.execute.mockResolvedValue(expected as any);

      const req = mockRequest({ role: 'customer-admin' }, {}, { roles: ['customer-admin'] });

      await expect(
        controller.updateMemberRole('customer-1', 'member-1', req),
      ).resolves.toEqual(expected);

      expect(updateRole.execute).toHaveBeenCalledWith({
        customerId: 'customer-1',
        memberId: 'member-1',
        role: 'customer-admin',
        callerRole: 'customer-admin',
      });
    });

    // RN-OAM-008 — o escalonamento que sobra é o das roles internas da MJV.
    // `mjv-admin` nem chega ao use case: o `UpdateMemberRoleSchema` não o aceita
    // (422 antes do handler). Quem atravessa o DTO e é barrado pela regra de
    // negócio é o `mjv-member`.
    it('propaga o callerRole real ao tentar atribuir mjv-member, bloqueando escalonamento', async () => {
      updateRole.execute.mockRejectedValue(new MemberRoleForbiddenError());

      const req = mockRequest({ role: 'mjv-member' }, {}, { roles: ['customer-admin'] });

      await expect(
        controller.updateMemberRole('customer-1', 'member-1', req),
      ).rejects.toThrow(MemberRoleForbiddenError);

      expect(updateRole.execute).toHaveBeenCalledWith({
        customerId: 'customer-1',
        memberId: 'member-1',
        role: 'mjv-member',
        callerRole: 'customer-admin',
      });
    });

    it('mjv-admin é recusado no DTO, sem chegar ao use case', async () => {
      const req = mockRequest({ role: 'mjv-admin' }, {}, { roles: ['customer-admin'] });

      await expect(
        controller.updateMemberRole('customer-1', 'member-1', req),
      ).rejects.toThrow(ValidationError);

      expect(updateRole.execute).not.toHaveBeenCalled();
    });

    it('ignora header x-app-role forjado e deriva callerRole de req.user.roles', async () => {
      updateRole.execute.mockResolvedValue({ id: 'member-1', role: 'mjv-member' } as any);

      // Header tenta forjar mjv-admin; token real é customer-admin.
      const req = mockRequest({ role: 'mjv-member' }, { 'x-app-role': 'mjv-admin' }, { roles: ['customer-admin'] });

      await controller.updateMemberRole('customer-1', 'member-1', req);

      expect(updateRole.execute).toHaveBeenCalledWith({
        customerId: 'customer-1',
        memberId: 'member-1',
        role: 'mjv-member',
        callerRole: 'customer-admin',
      });
    });
  });

  // RN-OAM-002 / D2 — o `:customerId` da URL é inerte para perfis de cliente.
  describe('escopo da organização (@ManagedCustomerId)', () => {
    it('customer-admin apontando para outra organização opera na própria', async () => {
      listMembers.execute.mockResolvedValue([] as any);

      const customerId = resolverEscopo(['customer-admin'], 'org-do-token', 'org-alheia');
      await controller.list(customerId);

      expect(listMembers.execute).toHaveBeenCalledWith({ customerId: 'org-do-token' });
    });

    it('mjv-admin segue operando pelo parâmetro de rota', async () => {
      listMembers.execute.mockResolvedValue([] as any);

      const customerId = resolverEscopo(['mjv-admin'], 'org-do-token', 'org-alheia');
      await controller.list(customerId);

      expect(listMembers.execute).toHaveBeenCalledWith({ customerId: 'org-alheia' });
    });

    it('mjv-member segue operando pelo parâmetro de rota', async () => {
      listMembers.execute.mockResolvedValue([] as any);

      const customerId = resolverEscopo(['mjv-member'], 'org-do-token', 'org-alheia');
      await controller.list(customerId);

      expect(listMembers.execute).toHaveBeenCalledWith({ customerId: 'org-alheia' });
    });
  });

  // SET-08 (settings-somente-mjv-admin) — o guard de atribuição vale para a
  // classe inteira, DEPOIS do RolesGuard; nenhum handler declara guard próprio
  // que o substitua.
  it('aplica RolesGuard e MjvMemberAssignmentGuard na classe, nessa ordem', () => {
    expect(Reflect.getMetadata('__guards__', CustomerMembersController)).toEqual([
      RolesGuard,
      MjvMemberAssignmentGuard,
    ]);
  });

  // RN-OAM-009 / D3 e D4 — o piso de roles da classe não alcança estes handlers.
  describe('roles por handler', () => {
    const restritos: Array<[string, (...args: any[]) => unknown]> = [
      ['disable', CustomerMembersController.prototype.disable],
      ['enable', CustomerMembersController.prototype.enable],
      ['feature-flags', CustomerMembersController.prototype.updateMemberFeatureFlags],
    ];

    it.each(restritos)('customer-admin recebe 403 em %s', (_nome, handler) => {
      expect(() => rodarRolesGuard(handler, ['customer-admin'])).toThrow(ForbiddenException);
    });

    it('mjv-member recebe 403 em disable e enable, mas passa em feature-flags', () => {
      expect(() =>
        rodarRolesGuard(CustomerMembersController.prototype.disable, ['mjv-member']),
      ).toThrow(ForbiddenException);
      expect(() =>
        rodarRolesGuard(CustomerMembersController.prototype.enable, ['mjv-member']),
      ).toThrow(ForbiddenException);
      expect(
        rodarRolesGuard(CustomerMembersController.prototype.updateMemberFeatureFlags, ['mjv-member']),
      ).toBe(true);
    });

    // MGM-07 — mjv-member é somente leitura: nenhuma mutação de membro ou convite.
    const mutacoesSemMjvMember: Array<[string, (...args: any[]) => unknown]> = [
      ['role', CustomerMembersController.prototype.updateMemberRole],
      ['remove', CustomerMembersController.prototype.remove],
      ['invite', CustomerMembersController.prototype.invite],
      ['resend', CustomerMembersController.prototype.resendPendingInvitation],
      ['revoke', CustomerMembersController.prototype.revokePendingInvitation],
    ];

    it.each(mutacoesSemMjvMember)('mjv-member recebe 403 em %s', (_nome, handler) => {
      expect(() => rodarRolesGuard(handler, ['mjv-member'])).toThrow(ForbiddenException);
    });

    it.each(mutacoesSemMjvMember)('mjv-admin e customer-admin passam em %s', (_nome, handler) => {
      expect(rodarRolesGuard(handler, ['mjv-admin'])).toBe(true);
      expect(rodarRolesGuard(handler, ['customer-admin'])).toBe(true);
    });

    it('mjv-member segue lendo membros e convites', () => {
      expect(rodarRolesGuard(CustomerMembersController.prototype.list, ['mjv-member'])).toBe(true);
      expect(
        rodarRolesGuard(CustomerMembersController.prototype.listPendingInvitations, ['mjv-member']),
      ).toBe(true);
    });

    it('mjv-admin passa em todos os handlers restritos', () => {
      for (const [, handler] of restritos) {
        expect(rodarRolesGuard(handler, ['mjv-admin'])).toBe(true);
      }
    });

    it('customer-admin segue passando nos handlers que herdam o piso da classe', () => {
      expect(rodarRolesGuard(CustomerMembersController.prototype.list, ['customer-admin'])).toBe(true);
      expect(rodarRolesGuard(CustomerMembersController.prototype.invite, ['customer-admin'])).toBe(true);
      expect(
        rodarRolesGuard(CustomerMembersController.prototype.updateMemberRole, ['customer-admin']),
      ).toBe(true);
      expect(rodarRolesGuard(CustomerMembersController.prototype.remove, ['customer-admin'])).toBe(true);
    });
  });

  describe('DELETE /:customerId/members/:memberId', () => {
    it('deve delegar ao RemoveCustomerMemberUseCase', async () => {
      removeMember.execute.mockResolvedValue(undefined as any);

      await controller.remove('customer-1', 'member-1', mockRequest({}, {}, { roles: ['customer-admin'] }));

      expect(removeMember.execute).toHaveBeenCalledWith({
        customerId: 'customer-1',
        memberId: 'member-1',
        callerRole: 'customer-admin',
      });
    });

    it('repassa callerRole mjv-admin, que libera a guarda de último admin (D1)', async () => {
      removeMember.execute.mockResolvedValue(undefined as any);

      await controller.remove('customer-1', 'member-1', mockRequest({}, { 'x-app-role': 'customer-admin' }, { roles: ['mjv-admin'] }));

      expect(removeMember.execute).toHaveBeenCalledWith(
        expect.objectContaining({ callerRole: 'mjv-admin' }),
      );
    });
  });

  describe('PATCH /:customerId/members/:memberId/disable', () => {
    it('deve delegar ao DisableCustomerMemberUseCase', async () => {
      const expected = { id: 'member-1', status: 'disabled' };
      disableMember.execute.mockResolvedValue(expected as any);

      const result = await controller.disable('customer-1', 'member-1');

      expect(disableMember.execute).toHaveBeenCalledWith({ customerId: 'customer-1', memberId: 'member-1' });
      expect(result).toEqual(expected);
    });
  });

  describe('PATCH /:customerId/members/:memberId/enable', () => {
    it('deve delegar ao EnableCustomerMemberUseCase', async () => {
      const expected = { id: 'member-1', status: 'active' };
      enableMember.execute.mockResolvedValue(expected as any);

      const result = await controller.enable('customer-1', 'member-1');

      expect(enableMember.execute).toHaveBeenCalledWith({ customerId: 'customer-1', memberId: 'member-1' });
      expect(result).toEqual(expected);
    });
  });

  // ── Convites pendentes (RN-CLA-024, RN-CLA-026) ───────────────────────────

  function conviteView(over: Partial<PendingInvitationView> = {}): PendingInvitationView {
    return {
      id: 'inv-1',
      email: 'convidado@cliente.com',
      role: 'customer-member',
      expiresAt: new Date('2026-09-18T12:00:00.000Z'),
      createdAt: new Date('2026-09-11T12:00:00.000Z'),
      invitedBy: 'Ana Lima',
      ...over,
    };
  }

  describe('GET /:customerId/invitations', () => {
    it('delega ao ListInvitationsUseCase e devolve o DTO de saída', async () => {
      listInvitations.execute.mockResolvedValue([conviteView()]);

      const result = await controller.listPendingInvitations('customer-1');

      expect(listInvitations.execute).toHaveBeenCalledWith({ tenantId: 'customer-1' });
      expect(result).toEqual([
        {
          id: 'inv-1',
          email: 'convidado@cliente.com',
          role: 'customer-member',
          expiresAt: '2026-09-18T12:00:00.000Z',
          createdAt: '2026-09-11T12:00:00.000Z',
          invitedBy: 'Ana Lima',
        },
      ]);
    });

    // ⚠️ A razão de existir do DTO de saída: devolver a entidade crua colocaria
    // `tokenHash` na resposta de quem administra, que não é a pessoa convidada.
    it('a resposta não carrega token nem hash', async () => {
      listInvitations.execute.mockResolvedValue([conviteView()]);

      const serializado = JSON.stringify(await controller.listPendingInvitations('customer-1'));

      expect(serializado.toLowerCase()).not.toContain('token');
      expect(serializado.toLowerCase()).not.toContain('hash');
    });

    // RN-CLA-024 — o isolamento vem do `@ManagedCustomerId()`, não de comparação
    // manual: para perfil de cliente o `:customerId` da URL é inerte e o tenant
    // sai do token. Comparar à mão reintroduziria na superfície exatamente o
    // identificador que o decorator tira do alcance.
    it('caller de cliente lista a PRÓPRIA organização mesmo apontando outra na URL', async () => {
      listInvitations.execute.mockResolvedValue([]);

      const escopo = resolverEscopo(['customer-admin'], 'tenant-do-token', 'tenant-alheio');
      await controller.listPendingInvitations(escopo);

      expect(listInvitations.execute).toHaveBeenCalledWith({ tenantId: 'tenant-do-token' });
    });

    it('caller MJV segue escopando pela URL', async () => {
      listInvitations.execute.mockResolvedValue([]);

      const escopo = resolverEscopo(['mjv-admin'], 'tenant-mjv', 'cliente-alvo');
      await controller.listPendingInvitations(escopo);

      expect(listInvitations.execute).toHaveBeenCalledWith({ tenantId: 'cliente-alvo' });
    });
  });

  describe('POST /:customerId/invitations/:invitationId/resend', () => {
    it('delega ao ResendInvitationUseCase com o ator do token', async () => {
      resendInvitation.execute.mockResolvedValue(undefined as any);

      await controller.resendPendingInvitation(
        'customer-1',
        'inv-1',
        mockRequest({}, {}, { name: 'Ana Lima' }),
      );

      expect(resendInvitation.execute).toHaveBeenCalledWith({
        invitationId: 'inv-1',
        tenantId: 'customer-1',
        actor: 'Ana Lima',
      });
    });

    it('sem x-user-name o ator cai em "sistema" em vez de ficar vazio na auditoria', async () => {
      resendInvitation.execute.mockResolvedValue(undefined as any);

      await controller.resendPendingInvitation('customer-1', 'inv-1', mockRequest({}, {}, {}));

      expect(resendInvitation.execute).toHaveBeenCalledWith(
        expect.objectContaining({ actor: 'sistema' }),
      );
    });

    // Convite de outra organização resolve em 404 pelo repositório escopado —
    // não em 403. O status não confirma que aquele convite existe em algum lugar.
    it('propaga InvitationNotFoundError (404) para convite fora do escopo', async () => {
      resendInvitation.execute.mockRejectedValue(new InvitationNotFoundError());

      await expect(
        controller.resendPendingInvitation('customer-1', 'inv-de-outro', mockRequest()),
      ).rejects.toBeInstanceOf(InvitationNotFoundError);
    });

    it('caller de cliente reenvia sempre no escopo do próprio token', async () => {
      resendInvitation.execute.mockResolvedValue(undefined as any);

      const escopo = resolverEscopo(['customer-admin'], 'tenant-do-token', 'tenant-alheio');
      await controller.resendPendingInvitation(escopo, 'inv-1', mockRequest());

      expect(resendInvitation.execute).toHaveBeenCalledWith(
        expect.objectContaining({ tenantId: 'tenant-do-token' }),
      );
    });
  });

  describe('DELETE /:customerId/invitations/:invitationId', () => {
    it('delega ao RevokeInvitationUseCase com o ator do token', async () => {
      revokeInvitation.execute.mockResolvedValue(undefined as any);

      await controller.revokePendingInvitation(
        'customer-1',
        'inv-1',
        mockRequest({}, {}, { name: 'Ana Lima' }),
      );

      expect(revokeInvitation.execute).toHaveBeenCalledWith({
        invitationId: 'inv-1',
        tenantId: 'customer-1',
        actor: 'Ana Lima',
      });
    });

    it('não devolve corpo — 204', async () => {
      revokeInvitation.execute.mockResolvedValue(undefined as any);

      const result = await controller.revokePendingInvitation('customer-1', 'inv-1', mockRequest());

      expect(result).toBeUndefined();
    });

    it('caller de cliente revoga sempre no escopo do próprio token', async () => {
      revokeInvitation.execute.mockResolvedValue(undefined as any);

      const escopo = resolverEscopo(['customer-admin'], 'tenant-do-token', 'tenant-alheio');
      await controller.revokePendingInvitation(escopo, 'inv-1', mockRequest());

      expect(revokeInvitation.execute).toHaveBeenCalledWith(
        expect.objectContaining({ tenantId: 'tenant-do-token' }),
      );
    });
  });

  describe('roles das rotas de convite', () => {
    it.each(['mjv-admin', 'customer-admin'])('%s alcança as três', (role) => {
      expect(
        rodarRolesGuard(CustomerMembersController.prototype.listPendingInvitations, [role]),
      ).toBe(true);
      expect(
        rodarRolesGuard(CustomerMembersController.prototype.resendPendingInvitation, [role]),
      ).toBe(true);
      expect(
        rodarRolesGuard(CustomerMembersController.prototype.revokePendingInvitation, [role]),
      ).toBe(true);
    });

    // MGM-07 — mjv-member só lista; reenviar e revogar são mutações.
    it('mjv-member lista, mas não reenvia nem revoga', () => {
      expect(
        rodarRolesGuard(CustomerMembersController.prototype.listPendingInvitations, ['mjv-member']),
      ).toBe(true);
      expect(() =>
        rodarRolesGuard(CustomerMembersController.prototype.resendPendingInvitation, ['mjv-member']),
      ).toThrow(ForbiddenException);
      expect(() =>
        rodarRolesGuard(CustomerMembersController.prototype.revokePendingInvitation, ['mjv-member']),
      ).toThrow(ForbiddenException);
    });

    it('customer-member não alcança nenhuma', () => {
      for (const handler of [
        CustomerMembersController.prototype.listPendingInvitations,
        CustomerMembersController.prototype.resendPendingInvitation,
        CustomerMembersController.prototype.revokePendingInvitation,
      ]) {
        expect(() => rodarRolesGuard(handler, ['customer-member'])).toThrow();
      }
    });
  });
});
