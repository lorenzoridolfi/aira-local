import { Test } from '@nestjs/testing';
import { SERVICE_UNSTABLE_MESSAGE } from '../../../../common/service-messages';
import { CustomersController } from '../customers.controller';
import { CreateCustomerUseCase } from '../../../../application/customer/create-customer.usecase';
import { ListCustomersUseCase } from '../../../../application/customer/list-customers.usecase';
import { AssignPlanUseCase } from '../../../../application/customer/assign-plan.usecase';
import { DisableCustomerUseCase } from '../../../../application/customer/disable-customer.usecase';
import { EnableCustomerUseCase } from '../../../../application/customer/enable-customer.usecase';
import { DeleteCustomerUseCase } from '../../../../application/customer/delete-customer.usecase';
import { UpdateCustomerUseCase } from '../../../../application/customer/update-customer.usecase';
import { UpdateTenantToolsUseCase } from '../../../../application/customer/update-tenant-tools.usecase';
import { UpdateTenantCapacityUseCase } from '../../../../application/customer/update-tenant-capacity.usecase';
import { ListTenantUsageUseCase } from '../../../../application/tenant-usage/list-tenant-usage.usecase';
import { GetCustomerOverviewUseCase } from '../../../../application/customer/get-customer-overview.usecase';
import { GetCustomerUsageHistoryUseCase } from '../../../../application/customer/get-customer-usage-history.usecase';
import { ProvisionCustomerAdminUseCase } from '../../../../application/customer/provision-customer-admin.usecase';
import { GetCustomerAuditUseCase } from '../../../../application/customer/get-customer-audit.usecase';
import { ValidationError } from '../../../../domain/errors';
import { MJV_ASSIGNMENT_REPOSITORY } from '../../../../domain/mjv-assignment/mjv-assignment.repository';
import { Reflector } from '@nestjs/core';
import { ForbiddenException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { RolesGuard } from '../../../../common/guards/roles.guard';
import { MjvMemberAssignmentGuard } from '../../../../common/guards/mjv-member-assignment.guard';

/** Roda o `RolesGuard` real contra o handler pedido, com as roles do token. */
function rodarRolesGuard(handler: (...args: any[]) => unknown, roles: string[]): boolean {
  const guard = new RolesGuard(new Reflector());
  const ctx = {
    getHandler: () => handler,
    getClass: () => CustomersController,
    switchToHttp: () => ({ getRequest: () => ({ user: { roles } }) }),
  } as unknown as ExecutionContext;
  return guard.canActivate(ctx);
}

function mockRequest(body: unknown = {}, user?: { name?: string; roles?: string[] }): any {
  return { body, user };
}

describe('CustomersController', () => {
  let controller: CustomersController;
  // `vi.Mocked<T>` NÃO existe como namespace — é resíduo textual da migração `jest.` →
  // `vi.` e gerava um erro de `tsc` neste arquivo. O que o teste precisa é do `execute`.
  // Test doubles: o `any` é deliberado. `vi.Mocked<T>` NÃO existe como namespace (resíduo
  // textual da migração `jest.` → `vi.`) e tipar com a interface real obrigaria a
  // implementar métodos que o teste não usa.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let updateTenantTools: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let updateTenantCapacity: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let usos: any;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      controllers: [CustomersController],
      providers: [
        { provide: CreateCustomerUseCase, useValue: { execute: vi.fn() } },
        { provide: ListCustomersUseCase, useValue: { execute: vi.fn() } },
        { provide: AssignPlanUseCase, useValue: { execute: vi.fn() } },
        { provide: DisableCustomerUseCase, useValue: { execute: vi.fn() } },
        { provide: EnableCustomerUseCase, useValue: { execute: vi.fn() } },
        { provide: DeleteCustomerUseCase, useValue: { execute: vi.fn() } },
        { provide: UpdateCustomerUseCase, useValue: { execute: vi.fn() } },
        { provide: UpdateTenantToolsUseCase, useValue: { execute: vi.fn() } },
        { provide: UpdateTenantCapacityUseCase, useValue: { execute: vi.fn() } },
        { provide: ListTenantUsageUseCase, useValue: { execute: vi.fn() } },
        { provide: GetCustomerOverviewUseCase, useValue: { execute: vi.fn() } },
        { provide: GetCustomerUsageHistoryUseCase, useValue: { execute: vi.fn() } },
        { provide: ProvisionCustomerAdminUseCase, useValue: { execute: vi.fn() } },
        { provide: GetCustomerAuditUseCase, useValue: { execute: vi.fn() } },
        // O `MjvMemberAssignmentGuard` do overview é instanciado pelo Nest junto
        // com o controller e pede o repositório de atribuições.
        { provide: MJV_ASSIGNMENT_REPOSITORY, useValue: { existsAssignment: vi.fn() } },
      ],
    }).compile();

    controller = module.get(CustomersController);
    updateTenantTools = module.get(UpdateTenantToolsUseCase);
    updateTenantCapacity = module.get(UpdateTenantCapacityUseCase);
    // Os demais use cases, para as rotas cobertas no bloco de baixo.
    usos = {
      create: module.get(CreateCustomerUseCase),
      list: module.get(ListCustomersUseCase),
      assignPlan: module.get(AssignPlanUseCase),
      disable: module.get(DisableCustomerUseCase),
      enable: module.get(EnableCustomerUseCase),
      remove: module.get(DeleteCustomerUseCase),
      update: module.get(UpdateCustomerUseCase),
      usage: module.get(ListTenantUsageUseCase),
      overview: module.get(GetCustomerOverviewUseCase),
      usageHistory: module.get(GetCustomerUsageHistoryUseCase),
      provisionAdmin: module.get(ProvisionCustomerAdminUseCase),
      audit: module.get(GetCustomerAuditUseCase),
    };
  });

  describe('PATCH /admin/customers/:id/tools', () => {
    it('deve delegar ao UpdateTenantToolsUseCase com payload válido e actor derivado de req.user', async () => {
      const expected = { id: 'customer-1', name: 'Acme' };
      updateTenantTools.execute.mockResolvedValue(expected as any);

      const toolsEnabled = {
        personas_sinteticas: true,
        workspaces: false,
        ai_squad: true,
      };
      const req = mockRequest({ toolsEnabled }, { name: 'Admin MJV', roles: ['mjv-admin'] });

      const result = await controller.updateTools('customer-1', req);

      expect(updateTenantTools.execute).toHaveBeenCalledWith({
        customerId: 'customer-1',
        toolsEnabled,
        actorName: 'Admin MJV',
        actorRole: 'mjv-admin',
      });
      expect(result).toEqual(expected);
    });

    // Sem a chave no schema o zod a descartava em silêncio, e o interruptor da
    // Quali no drill-in não gravava nada.
    it('deve repassar pesquisa_quali ao use case', async () => {
      updateTenantTools.execute.mockResolvedValue({} as any);

      const toolsEnabled = {
        personas_sinteticas: true,
        workspaces: true,
        ai_squad: true,
        pesquisa_quali: false,
      };
      await controller.updateTools('customer-1', mockRequest({ toolsEnabled }, { roles: ['mjv-admin'] }));

      expect(updateTenantTools.execute).toHaveBeenCalledWith(
        expect.objectContaining({ toolsEnabled }),
      );
    });

    it('deve lançar ValidationError quando toolsEnabled está ausente', async () => {
      const req = mockRequest({}, { roles: ['mjv-admin'] });

      await expect(controller.updateTools('customer-1', req)).rejects.toThrow(ValidationError);
      expect(updateTenantTools.execute).not.toHaveBeenCalled();
    });

    it('deve lançar ValidationError quando um campo não é booleano', async () => {
      const req = mockRequest(
        {
          toolsEnabled: {
            personas_sinteticas: 'sim',
            workspaces: false,
            ai_squad: true,
          },
        },
        { roles: ['mjv-admin'] }
      );

      await expect(controller.updateTools('customer-1', req)).rejects.toThrow(ValidationError);
      expect(updateTenantTools.execute).not.toHaveBeenCalled();
    });
  });

  describe('PATCH /admin/customers/:id/capacity', () => {
    const capacityLimits = {
      personas_grupos_max: 10,
      personas_por_grupo_max: null,
      pesquisas_quali_max: 3,
    };

    it('delega ao UpdateTenantCapacityUseCase com payload válido e actor derivado de req.user', async () => {
      const expected = { id: 'customer-1', capacityLimits };
      updateTenantCapacity.execute.mockResolvedValue(expected);

      const req = mockRequest({ capacityLimits }, { name: 'Admin MJV', roles: ['mjv-admin'] });
      const result = await controller.updateCapacity('customer-1', req);

      expect(updateTenantCapacity.execute).toHaveBeenCalledWith({
        customerId: 'customer-1',
        capacityLimits,
        actorName: 'Admin MJV',
        actorRole: 'mjv-admin',
      });
      expect(result).toEqual(expected);
    });

    it.each([
      ['zero', 0],
      ['negativo', -1],
      ['decimal', 2.5],
      ['texto', '10'],
      ['acima do máximo', 100_001],
    ])('lança ValidationError com teto %s', async (_caso, valor) => {
      const req = mockRequest(
        { capacityLimits: { ...capacityLimits, personas_grupos_max: valor } },
        { roles: ['mjv-admin'] },
      );

      await expect(controller.updateCapacity('customer-1', req)).rejects.toThrow(ValidationError);
      expect(updateTenantCapacity.execute).not.toHaveBeenCalled();
    });

    it('lança ValidationError quando falta um teto', async () => {
      const req = mockRequest(
        { capacityLimits: { personas_grupos_max: 1, personas_por_grupo_max: 1 } },
        { roles: ['mjv-admin'] },
      );

      await expect(controller.updateCapacity('customer-1', req)).rejects.toThrow(ValidationError);
    });

    it('só o mjv-admin passa', () => {
      expect(rodarRolesGuard(CustomersController.prototype.updateCapacity, ['mjv-admin'])).toBe(true);
      for (const role of ['mjv-member', 'customer-admin', 'customer-member']) {
        expect(() => rodarRolesGuard(CustomersController.prototype.updateCapacity, [role])).toThrow(
          ForbiddenException,
        );
      }
    });
  });

  describe('rotas de leitura', () => {
    it('GET / repassa as roles de req.user e o x-user-sub', async () => {
      usos.list.execute.mockResolvedValue([{ id: 'c-1' }]);

      await expect(
        controller.list(mockRequest({}, { roles: ['mjv-member'] }), 'user-1'),
      ).resolves.toEqual([{ id: 'c-1' }]);
      expect(usos.list.execute).toHaveBeenCalledWith({ roles: ['mjv-member'], userId: 'user-1' });
    });

    it('GET /:id/overview repassa o customerId', async () => {
      usos.overview.execute.mockResolvedValue({ id: 'c-1' });

      await controller.overview('c-1');

      expect(usos.overview.execute).toHaveBeenCalledWith({ customerId: 'c-1' });
    });

    it('GET /:id/usage-history repassa o customerId', async () => {
      usos.usageHistory.execute.mockResolvedValue({ items: [] });

      await expect(controller.usageHistory('c-1')).resolves.toEqual({ items: [] });

      expect(usos.usageHistory.execute).toHaveBeenCalledWith({ customerId: 'c-1' });
    });

    it('GET /usage aplica os defaults da paginação', async () => {
      await controller.usage({});

      // page 1, limit 10 e dir desc vêm do schema — o controller não os repete.
      expect(usos.usage.execute).toHaveBeenCalledWith(
        expect.objectContaining({ page: 1, limit: 10, dir: 'desc', onlyIssues: false })
      );
    });

    it('GET /usage aceita filtros válidos', async () => {
      await controller.usage({ status: 'trial', sort: 'health_score', dir: 'asc', page: '2' });

      expect(usos.usage.execute).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'trial', sort: 'health_score', dir: 'asc', page: 2 })
      );
    });

    it.each([
      ['sort fora do enum', { sort: 'banana' }],
      ['status fora do enum', { status: 'inventado' }],
      ['limit acima do máximo', { limit: '200' }],
      ['page zero', { page: '0' }],
    ])('GET /usage rejeita %s sem chamar o use case', async (_caso, query) => {
      await expect(controller.usage(query as Record<string, string>)).rejects.toThrow(
        ValidationError
      );
      expect(usos.usage.execute).not.toHaveBeenCalled();
    });

    it('GET /:id/audit-events junta o customerId aos parâmetros validados', async () => {
      await controller.auditEvents('c-1', { page: '2' });

      expect(usos.audit.execute).toHaveBeenCalledWith({ customerId: 'c-1', page: 2, limit: 10 });
    });

    it('GET /:id/audit-events rejeita limit acima do máximo', async () => {
      await expect(controller.auditEvents('c-1', { limit: '500' })).rejects.toThrow(
        ValidationError
      );
      expect(usos.audit.execute).not.toHaveBeenCalled();
    });
  });

  describe('POST / (criação de cliente)', () => {
    beforeEach(() => {
      usos.create.execute.mockResolvedValue({ id: 'c-1', slug: 'acme' });
    });

    it('sem dados de admin: cria só o tenant e não chama o provisionamento', async () => {
      const out = await controller.create(mockRequest({ name: 'Acme' }));

      expect(out).toEqual({ id: 'c-1', slug: 'acme' });
      expect(usos.provisionAdmin.execute).not.toHaveBeenCalled();
    });

    it('com admin: provisiona e devolve o id e o status do admin', async () => {
      usos.provisionAdmin.execute.mockResolvedValue({ userId: 'u-1', status: 'pending' });

      const out = await controller.create(
        mockRequest({ name: 'Acme', firstAdminEmail: 'a@acme.com', firstAdminName: 'Ana' })
      );

      expect(usos.provisionAdmin.execute).toHaveBeenCalledWith(
        expect.objectContaining({ customerId: 'c-1', email: 'a@acme.com', skipEmail: false })
      );
      expect(out).toMatchObject({ adminUserId: 'u-1', adminStatus: 'pending' });
    });

    it('sendWelcomeEmail: false vira skipEmail: true', async () => {
      usos.provisionAdmin.execute.mockResolvedValue({ userId: 'u-1', status: 'pending' });

      await controller.create(
        mockRequest({
          name: 'Acme',
          firstAdminEmail: 'a@acme.com',
          firstAdminName: 'Ana',
          sendWelcomeEmail: false,
        })
      );

      expect(usos.provisionAdmin.execute).toHaveBeenCalledWith(
        expect.objectContaining({ skipEmail: true })
      );
    });

    it('⚠️ provisionamento do admin falhando NÃO derruba a criação — volta com adminWarning', async () => {
      usos.provisionAdmin.execute.mockRejectedValue(
        new Error('Falha ao provisionar admin (404): Cannot POST /auth/internal/roles'),
      );

      const out = await controller.create(
        mockRequest({ name: 'Acme', firstAdminEmail: 'a@acme.com', firstAdminName: 'Ana' })
      );

      // O tenant já foi criado; devolver erro faria o operador tentar de novo e duplicar.
      // CPI-14: o aviso é a mensagem genérica — o detalhe do upstream fica só no log.
      expect(out).toMatchObject({ id: 'c-1', adminWarning: SERVICE_UNSTABLE_MESSAGE });
      const serializado = JSON.stringify(out);
      for (const proibido of ['internal/roles', 'api-auth', '404']) {
        expect(serializado).not.toContain(proibido);
      }
    });

    it('deriva o ator a partir do req.user, escolhendo a role mjv-', async () => {
      await controller.create(
        mockRequest({ name: 'Acme' }, { name: 'Diogo', roles: ['customer-admin', 'mjv-admin'] })
      );

      expect(usos.create.execute).toHaveBeenCalledWith(
        expect.objectContaining({ actorName: 'Diogo', actorRole: 'mjv-admin' })
      );
    });

    it('sem role mjv- o ator fica sem papel, e a criação segue', async () => {
      await controller.create(
        mockRequest({ name: 'Acme' }, { name: 'X', roles: ['customer-admin'] })
      );

      expect(usos.create.execute).toHaveBeenCalledWith(
        expect.objectContaining({ actorRole: undefined })
      );
    });

    it('rejeita nome vazio sem criar nada', async () => {
      await expect(controller.create(mockRequest({ name: '' }))).rejects.toThrow(ValidationError);
      expect(usos.create.execute).not.toHaveBeenCalled();
    });

    it('rejeita e-mail de admin inválido', async () => {
      await expect(
        controller.create(mockRequest({ name: 'Acme', firstAdminEmail: 'nao-eh-email' }))
      ).rejects.toThrow(ValidationError);
      expect(usos.create.execute).not.toHaveBeenCalled();
    });
  });

  describe('demais mutações', () => {
    it('POST /:id/plan exige planId em formato UUID', async () => {
      await expect(
        controller.assignPlanToCustomer('c-1', mockRequest({ planId: 'nao-uuid' }))
      ).rejects.toThrow(ValidationError);
      expect(usos.assignPlan.execute).not.toHaveBeenCalled();
    });

    it('POST /:id/plan delega com o par customerId/planId', async () => {
      const planId = '11111111-1111-4111-8111-111111111111';

      await controller.assignPlanToCustomer('c-1', mockRequest({ planId }));

      expect(usos.assignPlan.execute).toHaveBeenCalledWith({ customerId: 'c-1', planId });
    });

    it('PATCH /:id repassa os campos validados junto do ator', async () => {
      await controller.update(
        'c-1',
        mockRequest({ name: 'Novo nome' }, { name: 'Diogo', roles: ['mjv-member'] })
      );

      expect(usos.update.execute).toHaveBeenCalledWith(
        expect.objectContaining({
          customerId: 'c-1',
          name: 'Novo nome',
          actorName: 'Diogo',
          actorRole: 'mjv-member',
        })
      );
    });

    it('PATCH /:id rejeita e-mail de contato inválido', async () => {
      await expect(
        controller.update('c-1', mockRequest({ contactEmail: 'invalido' }))
      ).rejects.toThrow(ValidationError);
      expect(usos.update.execute).not.toHaveBeenCalled();
    });

    it('PATCH /:id/disable delega só o id', async () => {
      await controller.disable('c-1');

      expect(usos.disable.execute).toHaveBeenCalledWith({ customerId: 'c-1' });
    });

    it('PATCH /:id/enable delega só o id, e só o mjv-admin chama', async () => {
      await controller.enable('c-1');

      expect(usos.enable.execute).toHaveBeenCalledWith({ customerId: 'c-1' });
      expect(rodarRolesGuard(CustomersController.prototype.enable, ['mjv-admin'])).toBe(true);
      expect(() => rodarRolesGuard(CustomersController.prototype.enable, ['mjv-member'])).toThrow(
        ForbiddenException,
      );
    });

    it('DELETE /:id delega o id e o tenant de quem pede, e só o mjv-admin chama', async () => {
      await controller.remove('c-1', 'tenant-do-token');

      expect(usos.remove.execute).toHaveBeenCalledWith({ customerId: 'c-1', actorTenantId: 'tenant-do-token' });
      expect(rodarRolesGuard(CustomersController.prototype.remove, ['mjv-admin'])).toBe(true);
      expect(() => rodarRolesGuard(CustomersController.prototype.remove, ['mjv-member'])).toThrow(
        ForbiddenException,
      );
    });
  });

  // settings-somente-mjv-admin — SET-07 e SET-07b.
  describe('autorização de overview e audit-events', () => {
    it('audit-events é exclusivo do mjv-admin (SET-07)', () => {
      expect(rodarRolesGuard(CustomersController.prototype.auditEvents, ['mjv-admin'])).toBe(true);
      for (const role of ['mjv-member', 'customer-admin']) {
        expect(() => rodarRolesGuard(CustomersController.prototype.auditEvents, [role])).toThrow(
          ForbiddenException,
        );
      }
    });

    it('overview segue aceitando mjv-admin e mjv-member por role (SET-07b)', () => {
      expect(rodarRolesGuard(CustomersController.prototype.overview, ['mjv-admin'])).toBe(true);
      expect(rodarRolesGuard(CustomersController.prototype.overview, ['mjv-member'])).toBe(true);
      expect(() =>
        rodarRolesGuard(CustomersController.prototype.overview, ['customer-admin']),
      ).toThrow(ForbiddenException);
    });

    it('overview aplica o MjvMemberAssignmentGuard, depois do RolesGuard da classe (SET-07b)', () => {
      expect(Reflect.getMetadata('__guards__', CustomersController)).toEqual([RolesGuard]);
      expect(Reflect.getMetadata('__guards__', CustomersController.prototype.overview)).toEqual([
        MjvMemberAssignmentGuard,
      ]);
      // A listagem não recorta por atribuição no guard: quem recorta é o use case.
      expect(Reflect.getMetadata('__guards__', CustomersController.prototype.list)).toBeUndefined();
    });
  });
});
