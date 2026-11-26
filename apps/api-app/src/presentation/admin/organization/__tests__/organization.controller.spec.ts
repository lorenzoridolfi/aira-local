import { Test } from '@nestjs/testing';
import { vi, type Mocked } from 'vitest';
import { Reflector } from '@nestjs/core';
import { ForbiddenException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { OrganizationController } from '../organization.controller';
import { GetOrganizationOverviewUseCase } from '../../../../application/organization/get-organization-overview.usecase';
import {
  ListInvitationsUseCase,
  type PendingInvitationView,
} from '../../../../application/invitation/manage-invitations.usecase';
import { UpdateCustomerMemberFeatureFlagsUseCase } from '../../../../application/customer-member';
import { RolesGuard } from '../../../../common/guards/roles.guard';
import { tenantIdFactory } from '../../../../common/decorators/tenant-id.decorator';
import type { OrganizationOverviewDto } from '../dto/organization-overview.dto';

const CAMPOS_FINANCEIROS = [
  'mrrBrl',
  'marginBrl',
  'aiCostBrl',
  'aiTokensConsumed',
  'aiTokensLimit',
  'aiTokensBreakdown',
  'storageUsedGb',
  'storageLimitGb',
  'kpis',
  'payment',
];

function overviewDto(over: Partial<OrganizationOverviewDto> = {}): OrganizationOverviewDto {
  return {
    organization: { id: 'org-1', name: 'Acme', status: 'active' },
    seats: { used: 7, limit: 10 },
    plan: { name: 'Growth' },
    members: [
      {
        id: 'usr-1',
        name: 'Ana Lima',
        email: 'ana@acme.com',
        role: 'customer-admin',
        status: 'active',
        lastAccessAt: '2026-09-01T12:00:00Z',
      },
    ],
    ...over,
  };
}

/** Resolve o `@TenantId()` como o Nest faria, a partir dos headers do gateway. */
function resolverTenant(headers: Record<string, string | undefined>): string | undefined {
  const ctx = {
    switchToHttp: () => ({ getRequest: () => ({ headers }) }),
  } as unknown as ExecutionContext;
  return tenantIdFactory(undefined, ctx);
}

function conviteView(over: Partial<PendingInvitationView> = {}): PendingInvitationView {
  return {
    id: 'inv-1',
    email: 'convidado@acme.com',
    role: 'customer-member',
    expiresAt: new Date('2026-09-18T12:00:00.000Z'),
    createdAt: new Date('2026-09-11T12:00:00.000Z'),
    invitedBy: 'Ana Lima',
    ...over,
  };
}

function rodarRolesGuard(
  roles: string[],
  handler: (...args: never[]) => unknown = OrganizationController.prototype.overview,
): boolean {
  const guard = new RolesGuard(new Reflector());
  const ctx = {
    getHandler: () => handler,
    getClass: () => OrganizationController,
    switchToHttp: () => ({ getRequest: () => ({ user: { roles } }) }),
  } as unknown as ExecutionContext;
  return guard.canActivate(ctx);
}

describe('OrganizationController', () => {
  let controller: OrganizationController;
  let getOverview: Mocked<GetOrganizationOverviewUseCase>;
  let listInvitations: Mocked<ListInvitationsUseCase>;
  let updateFeatureFlags: Mocked<UpdateCustomerMemberFeatureFlagsUseCase>;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      controllers: [OrganizationController],
      providers: [
        { provide: GetOrganizationOverviewUseCase, useValue: { execute: vi.fn() } },
        { provide: ListInvitationsUseCase, useValue: { execute: vi.fn() } },
        {
          provide: UpdateCustomerMemberFeatureFlagsUseCase,
          useValue: { execute: vi.fn() },
        },
      ],
    }).compile();

    controller = module.get(OrganizationController);
    getOverview = module.get(GetOrganizationOverviewUseCase);
    listInvitations = module.get(ListInvitationsUseCase);
    updateFeatureFlags = module.get(UpdateCustomerMemberFeatureFlagsUseCase);
  });

  describe('GET /admin/organization/overview', () => {
    it('devolve organization, seats, plan e members', async () => {
      const esperado = overviewDto();
      getOverview.execute.mockResolvedValue(esperado);

      const result = await controller.overview('org-1');

      expect(getOverview.execute).toHaveBeenCalledWith({ organizationId: 'org-1' });
      expect(result).toEqual(esperado);
    });

    // RN-OAM-002 — a organização é sempre a do token; a rota não tem parâmetro.
    it('a organização vem do @TenantId(), não de identificador enviado pelo cliente', async () => {
      getOverview.execute.mockResolvedValue(overviewDto());

      const organizationId = resolverTenant({
        'x-tenant-id': 'org-do-token',
        'x-customer-id': 'org-alheia',
      })!;
      await controller.overview(organizationId);

      expect(getOverview.execute).toHaveBeenCalledWith({ organizationId: 'org-do-token' });
    });

    it('a assinatura do handler não aceita identificador de organização', () => {
      // Um parâmetro a mais seria a porta de entrada que o controller existe para
      // fechar: `overview` recebe só o tenant injetado.
      expect(OrganizationController.prototype.overview).toHaveLength(1);
    });

    // D7 / C4 — o corte financeiro é o motivo de o payload ser próprio.
    it('nenhum campo financeiro aparece na resposta', async () => {
      getOverview.execute.mockResolvedValue(overviewDto());

      const result = await controller.overview('org-1');

      const serializado = JSON.stringify(result);
      for (const campo of CAMPOS_FINANCEIROS) {
        expect(serializado).not.toContain(campo);
      }
      expect(Object.keys(result).sort()).toEqual(['members', 'organization', 'plan', 'seats']);
    });
  });

  describe('GET /admin/organization/invitations', () => {
    it('devolve os convites pendentes da organização do token', async () => {
      listInvitations.execute.mockResolvedValue([conviteView()]);

      const result = await controller.invitations('org-1');

      expect(listInvitations.execute).toHaveBeenCalledWith({ tenantId: 'org-1' });
      expect(result).toEqual([
        {
          id: 'inv-1',
          email: 'convidado@acme.com',
          role: 'customer-member',
          expiresAt: '2026-09-18T12:00:00.000Z',
          createdAt: '2026-09-11T12:00:00.000Z',
          invitedBy: 'Ana Lima',
        },
      ]);
    });

    // ⚠️ O motivo de existir o DTO de saída. `tokenHash` é o material que valida
    // o aceite; quem lista convites tem sessão mas NÃO é a pessoa convidada.
    it('a resposta não carrega token nem hash', async () => {
      listInvitations.execute.mockResolvedValue([conviteView()]);

      const serializado = JSON.stringify(await controller.invitations('org-1'));

      expect(serializado.toLowerCase()).not.toContain('token');
      expect(serializado.toLowerCase()).not.toContain('hash');
    });

    // A validade restante ("expira em 3 dias") é derivada no front: mandá-la
    // pronta fixaria fuso e idioma no servidor e congelaria a contagem no
    // instante da resposta.
    it('manda o instante de expiração cru, não texto formatado', async () => {
      listInvitations.execute.mockResolvedValue([conviteView()]);

      const [convite] = await controller.invitations('org-1');

      expect(convite!.expiresAt).toBe('2026-09-18T12:00:00.000Z');
      expect(Object.keys(convite!).sort()).toEqual([
        'createdAt',
        'email',
        'expiresAt',
        'id',
        'invitedBy',
        'role',
      ]);
    });

    // RN-OAM-002 — vale para esta rota tanto quanto para a de overview: não há
    // parâmetro de organização, em path nem em query.
    it('a assinatura do handler não aceita identificador de organização', () => {
      expect(OrganizationController.prototype.invitations).toHaveLength(1);
    });

    it('organização sem convites devolve lista vazia', async () => {
      listInvitations.execute.mockResolvedValue([]);

      expect(await controller.invitations('org-1')).toEqual([]);
    });
  });

  // Supera o D4 de org-access-management: o Customer Admin edita as flags do
  // membro (sem teto do plano desde `ferramentas-so-no-tenant`, 30/09/2026).
  // Esta rota NÃO tem `:customerId` — é o que a diferencia do handler do
  // CustomerMembersController, que segue fechado a ele.
  describe('PATCH /admin/organization/members/:memberId/feature-flags', () => {
    const flags = [{ name: 'ai_squad', enable: false }];

    it('grava as flags do membro no tenant do token', async () => {
      updateFeatureFlags.execute.mockResolvedValue({} as never);

      await controller.updateMemberFeatureFlags('org-1', 'usr-1', {
        body: { flags },
      } as never);

      expect(updateFeatureFlags.execute).toHaveBeenCalledWith({
        customerId: 'org-1',
        memberId: 'usr-1',
        flags,
      });
    });

    // RN-OAM-002 — mesmo com o cliente mandando outra organização no header, o
    // que vale é o tenant. Um identificador alheio no corpo não tem para onde ir.
    it('a organização vem do @TenantId(), nunca do que o cliente manda', async () => {
      updateFeatureFlags.execute.mockResolvedValue({} as never);

      const organizationId = resolverTenant({
        'x-tenant-id': 'org-do-token',
        'x-customer-id': 'org-alheia',
      })!;
      await controller.updateMemberFeatureFlags(organizationId, 'usr-1', {
        body: { flags, customerId: 'org-alheia' },
      } as never);

      expect(updateFeatureFlags.execute).toHaveBeenCalledWith(
        expect.objectContaining({ customerId: 'org-do-token' }),
      );
    });

    it('corpo inválido é recusado antes de chegar ao use case', async () => {
      await expect(
        controller.updateMemberFeatureFlags('org-1', 'usr-1', {
          body: { flags: [{ name: 'ai_squad' }] },
        } as never),
      ).rejects.toThrow();

      expect(updateFeatureFlags.execute).not.toHaveBeenCalled();
    });

    it.each(['customer-member', 'role-desconhecida'])('%s recebe 403', (role) => {
      expect(() =>
        rodarRolesGuard([role], OrganizationController.prototype.updateMemberFeatureFlags),
      ).toThrow(ForbiddenException);
    });

    it('customer-admin tem acesso', () => {
      expect(
        rodarRolesGuard(
          ['customer-admin'],
          OrganizationController.prototype.updateMemberFeatureFlags,
        ),
      ).toBe(true);
    });
  });

  describe('roles', () => {
    it.each(['mjv-admin', 'customer-admin'])('%s tem acesso', (role) => {
      expect(rodarRolesGuard([role])).toBe(true);
    });

    // SET-09 (settings-somente-mjv-admin) — a organização é a do token; para o
    // mjv-member seria a própria MJV. Ele lê a Visão geral do cliente selecionado
    // pelo `GET /admin/customers/:customerId/overview`.
    it.each(['mjv-member', 'customer-member', 'role-desconhecida'])('%s recebe 403', (role) => {
      expect(() => rodarRolesGuard([role])).toThrow(ForbiddenException);
    });

    it('mjv-member recebe 403 também nos convites e nas flags', () => {
      for (const handler of [
        OrganizationController.prototype.invitations,
        OrganizationController.prototype.updateMemberFeatureFlags,
      ]) {
        expect(() => rodarRolesGuard(['mjv-member'], handler)).toThrow(ForbiddenException);
      }
    });

    // A listagem de convites herda o mesmo piso da classe — sem @Roles próprio
    // ela ficaria aberta a quem o guard já recusa no overview.
    it.each(['customer-member', 'role-desconhecida'])(
      '%s também recebe 403 na listagem de convites',
      (role) => {
        expect(() =>
          rodarRolesGuard([role], OrganizationController.prototype.invitations),
        ).toThrow(ForbiddenException);
      },
    );
  });
});
