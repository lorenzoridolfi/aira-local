import { Test } from '@nestjs/testing';
import { vi } from 'vitest';
import { MjvAssignmentsController } from '../mjv-assignments.controller';
import {
  ListMjvMembersByCustomerUseCase,
  AddMjvMemberToCustomerUseCase,
  ListMjvMembersUseCase,
  UpdateMjvMemberRoleUseCase,
  DisableInternalMemberUseCase,
  EnableInternalMemberUseCase,
  UpdateMjvMemberFeatureFlagsUseCase,
  RemoveMjvMemberFromCustomerUseCase,
} from '../../../../application/mjv-assignment';
import { ValidationError } from '../../../../domain/errors';
import { MjvMemberNotFoundError, LastMjvAdminError } from '../../../../domain/mjv-assignment/mjv-assignment.errors';

function mockRequest(body: unknown = {}): any {
  return { body };
}

type MockedUseCase = { execute: ReturnType<typeof vi.fn> };

describe('MjvAssignmentsController', () => {
  let controller: MjvAssignmentsController;
  let listByCustomer: MockedUseCase;
  let addToCustomer: MockedUseCase;
  let listAll: MockedUseCase;
  let updateRole: MockedUseCase;
  let updateFeatureFlags: MockedUseCase;
  let removeFromCustomer: MockedUseCase;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      controllers: [MjvAssignmentsController],
      providers: [
        { provide: ListMjvMembersByCustomerUseCase, useValue: { execute: vi.fn() } },
        { provide: AddMjvMemberToCustomerUseCase, useValue: { execute: vi.fn() } },
        { provide: ListMjvMembersUseCase, useValue: { execute: vi.fn() } },
        { provide: UpdateMjvMemberRoleUseCase, useValue: { execute: vi.fn() } },
        { provide: DisableInternalMemberUseCase, useValue: { execute: vi.fn() } },
        { provide: EnableInternalMemberUseCase, useValue: { execute: vi.fn() } },
        { provide: UpdateMjvMemberFeatureFlagsUseCase, useValue: { execute: vi.fn() } },
        { provide: RemoveMjvMemberFromCustomerUseCase, useValue: { execute: vi.fn() } },
      ],
    }).compile();

    controller = module.get(MjvAssignmentsController);
    listByCustomer = module.get(ListMjvMembersByCustomerUseCase);
    addToCustomer = module.get(AddMjvMemberToCustomerUseCase);
    listAll = module.get(ListMjvMembersUseCase);
    updateRole = module.get(UpdateMjvMemberRoleUseCase);
    updateFeatureFlags = module.get(UpdateMjvMemberFeatureFlagsUseCase);
    removeFromCustomer = module.get(RemoveMjvMemberFromCustomerUseCase);
  });

  describe('DELETE /admin/customers/:customerId/mjv-members/:mjvUserId', () => {
    it('delega ao RemoveMjvMemberFromCustomerUseCase com o ator do token', async () => {
      removeFromCustomer.execute.mockResolvedValue(undefined);

      const req = { body: {}, user: { name: 'Admin', roles: ['mjv-admin'] } };
      await expect(controller.removeMjvMember('customer-abc', 'mjv-1', req as any)).resolves.toBeUndefined();

      expect(removeFromCustomer.execute).toHaveBeenCalledWith({
        customerId: 'customer-abc',
        mjvUserId: 'mjv-1',
        actorName: 'Admin',
        actorRole: 'mjv-admin',
      });
    });
  });

  describe('GET /admin/customers/:customerId/mjv-members', () => {
    it('deve delegar ao ListMjvMembersByCustomerUseCase', async () => {
      const expected = [{ id: 'mjv-1', name: 'MJV User' }];
      listByCustomer.execute.mockResolvedValue(expected as any);

      const result = await controller.listMjvByCustomer('customer-abc');

      expect(listByCustomer.execute).toHaveBeenCalledWith({ customerId: 'customer-abc' });
      expect(result).toEqual(expected);
    });
  });

  describe('POST /admin/customers/:customerId/mjv-members', () => {
    it('deve delegar ao AddMjvMemberToCustomerUseCase com mjvUserId válido', async () => {
      const expected = { id: 'assign-1', customerId: 'customer-abc', mjvUserId: '550e8400-e29b-41d4-a716-446655440000' };
      addToCustomer.execute.mockResolvedValue(expected as any);

      const result = await controller.addMjvMember(
        'customer-abc',
        mockRequest({ mjvUserId: '550e8400-e29b-41d4-a716-446655440000' }),
      );

      expect(addToCustomer.execute).toHaveBeenCalledWith({
        customerId: 'customer-abc',
        mjvUserId: '550e8400-e29b-41d4-a716-446655440000',
      });
      expect(result).toEqual(expected);
    });

    it('deve lançar ValidationError quando mjvUserId não é UUID', async () => {
      await expect(
        controller.addMjvMember('customer-abc', mockRequest({ mjvUserId: 'nao-e-uuid' })),
      ).rejects.toThrow(ValidationError);
    });
  });

  describe('GET /admin/members/internals', () => {
    it('deve repassar o DTO parseado (com defaults) ao ListMjvMembersUseCase e retornar o resultado', async () => {
      const envelope = { data: [{ id: 'mjv-1' }, { id: 'mjv-2' }], total: 2, page: 1, limit: 10 };
      listAll.execute.mockResolvedValue(envelope as any);

      const result = await controller.listInternalMembers({});

      expect(listAll.execute).toHaveBeenCalledWith({ page: 1, limit: 10 });
      expect(result).toEqual(envelope);
    });

    it('deve repassar page/limit/search/role coeridos quando informados', async () => {
      const envelope = { data: [], total: 0, page: 2, limit: 5 };
      listAll.execute.mockResolvedValue(envelope as any);

      await controller.listInternalMembers({ page: '2', limit: '5', search: 'ana', role: 'admin' });

      expect(listAll.execute).toHaveBeenCalledWith({ page: 2, limit: 5, search: 'ana', role: 'admin' });
    });

    it('deve lançar ValidationError quando role é inválido', async () => {
      await expect(controller.listInternalMembers({ role: 'owner' })).rejects.toThrow(ValidationError);
    });
  });

  describe('PATCH /admin/members/internals/:memberId/role', () => {
    it('deve retornar MjvMemberProps no happy path', async () => {
      const expected = { id: 'mjv-1', name: 'MJV User', appRole: 'mjv-member' };
      updateRole.execute.mockResolvedValue(expected as any);

      const result = await controller.updateInternalMemberRole(
        'mjv-1',
        mockRequest({ role: 'mjv-member' }),
      );

      expect(updateRole.execute).toHaveBeenCalledWith({ memberId: 'mjv-1', role: 'mjv-member' });
      expect(result).toEqual(expected);
    });

    it('deve incluir actorName quando fornecido no body', async () => {
      const expected = { id: 'mjv-1', name: 'MJV User', appRole: 'mjv-admin' };
      updateRole.execute.mockResolvedValue(expected as any);

      await controller.updateInternalMemberRole(
        'mjv-1',
        mockRequest({ role: 'mjv-admin', actorName: 'admin@mjv.com.br' }),
      );

      expect(updateRole.execute).toHaveBeenCalledWith({
        memberId: 'mjv-1',
        role: 'mjv-admin',
        actorName: 'admin@mjv.com.br',
      });
    });

    it('deve lançar ValidationError quando role é inválida', async () => {
      await expect(
        controller.updateInternalMemberRole('mjv-1', mockRequest({ role: 'super-admin' })),
      ).rejects.toThrow(ValidationError);
    });

    it('deve propagar MjvMemberNotFoundError lançado pelo use case', async () => {
      updateRole.execute.mockRejectedValue(new MjvMemberNotFoundError());

      await expect(
        controller.updateInternalMemberRole('mjv-inexistente', mockRequest({ role: 'mjv-member' })),
      ).rejects.toThrow(MjvMemberNotFoundError);
    });

    it('deve propagar LastMjvAdminError lançado pelo use case', async () => {
      updateRole.execute.mockRejectedValue(new LastMjvAdminError());

      await expect(
        controller.updateInternalMemberRole('mjv-1', mockRequest({ role: 'mjv-member' })),
      ).rejects.toThrow(LastMjvAdminError);
    });
  });

  describe('PATCH /admin/customers/:customerId/mjv-members/:mjvUserId/feature-flags', () => {
    it('deve delegar ao UpdateMjvMemberFeatureFlagsUseCase com flags válidas', async () => {
      const expected = { customerId: 'cust-1', mjvUserId: 'user-1' };
      updateFeatureFlags.execute.mockResolvedValue(expected as any);

      const result = await controller.updateMjvMemberFeatureFlags(
        'cust-1',
        'user-1',
        mockRequest({ flags: [{ name: 'dark-mode', enable: true }] }),
      );

      expect(updateFeatureFlags.execute).toHaveBeenCalledWith({
        customerId: 'cust-1',
        mjvUserId: 'user-1',
        flags: [{ name: 'dark-mode', enable: true }],
      });
      expect(result).toEqual(expected);
    });

    it('deve lançar ValidationError quando flags não é array', async () => {
      await expect(
        controller.updateMjvMemberFeatureFlags('cust-1', 'user-1', mockRequest({ flags: 'invalid' })),
      ).rejects.toThrow(ValidationError);
    });

    it('deve lançar ValidationError quando um item de flags não tem name', async () => {
      await expect(
        controller.updateMjvMemberFeatureFlags('cust-1', 'user-1', mockRequest({ flags: [{ enable: true }] })),
      ).rejects.toThrow(ValidationError);
    });
  });
});
