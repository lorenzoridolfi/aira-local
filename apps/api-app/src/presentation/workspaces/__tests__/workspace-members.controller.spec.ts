import { Test } from '@nestjs/testing';
import { WorkspaceMembersController } from '../workspace-members.controller';
import {
  AddMemberUseCase,
  ListMembersUseCase,
  UpdateMemberRoleUseCase,
  RemoveMemberUseCase,
} from '../../../application/workspace-member';
import { WorkspaceValidationError } from '../../../domain/errors/workspace-errors';
import { WorkspaceMemberRole } from '../../../domain/workspace-member';

function mockRequest(body: unknown = {}): any {
  return { body };
}

describe('WorkspaceMembersController', () => {
  let controller: WorkspaceMembersController;
  let addUseCase: vi.Mocked<AddMemberUseCase>;
  let listUseCase: vi.Mocked<ListMembersUseCase>;
  let updateRoleUseCase: vi.Mocked<UpdateMemberRoleUseCase>;
  let removeUseCase: vi.Mocked<RemoveMemberUseCase>;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      controllers: [WorkspaceMembersController],
      providers: [
        { provide: AddMemberUseCase, useValue: { execute: vi.fn() } },
        { provide: ListMembersUseCase, useValue: { execute: vi.fn() } },
        { provide: UpdateMemberRoleUseCase, useValue: { execute: vi.fn() } },
        { provide: RemoveMemberUseCase, useValue: { execute: vi.fn() } },
      ],
    }).compile();

    controller = module.get(WorkspaceMembersController);
    addUseCase = module.get(AddMemberUseCase);
    listUseCase = module.get(ListMembersUseCase);
    updateRoleUseCase = module.get(UpdateMemberRoleUseCase);
    removeUseCase = module.get(RemoveMemberUseCase);
  });

  describe('POST /workspaces/:workspaceId/members', () => {
    it('deve adicionar membro com dados válidos', async () => {
      const expected = {
        id: 'm-1',
        tenantId: 'tenant-1',
        workspaceId: 'ws-1',
        userId: '550e8400-e29b-41d4-a716-446655440000',
        role: WorkspaceMemberRole.MEMBER,
        createdAt: new Date(),
      };
      addUseCase.execute.mockResolvedValue(expected);

      const result = await controller.add(
        'ws-1',
        mockRequest({ userId: '550e8400-e29b-41d4-a716-446655440000', role: 'member' }),
        'tenant-1'
      );

      expect(addUseCase.execute).toHaveBeenCalledWith({
        tenantId: 'tenant-1',
        workspaceId: 'ws-1',
        userId: '550e8400-e29b-41d4-a716-446655440000',
        role: 'member',
      });
      expect(result).toEqual(expected);
    });

    it('repassa o x-tenant-id recebido sem substituição (sem fallback de dev)', async () => {
      const expected = { id: 'm-1', tenantId: 'tenant-2', workspaceId: 'ws-1', userId: '550e8400-e29b-41d4-a716-446655440000', role: WorkspaceMemberRole.MEMBER, createdAt: new Date() };
      addUseCase.execute.mockResolvedValue(expected);

      const result = await controller.add('ws-1', mockRequest({ userId: '550e8400-e29b-41d4-a716-446655440000', role: 'member' }), 'tenant-2');

      expect(addUseCase.execute).toHaveBeenCalledWith({ tenantId: 'tenant-2', workspaceId: 'ws-1', userId: '550e8400-e29b-41d4-a716-446655440000', role: 'member' });
      expect(result).toEqual(expected);
    });

    it('deve lançar erro quando userId não é UUID', async () => {
      await expect(controller.add('ws-1', mockRequest({ userId: 'not-uuid', role: 'member' }), 'tenant-1'))
        .rejects.toThrow(WorkspaceValidationError);
    });

    it('deve lançar erro quando role é inválida', async () => {
      await expect(controller.add('ws-1', mockRequest({ userId: '550e8400-e29b-41d4-a716-446655440000', role: 'superuser' }), 'tenant-1'))
        .rejects.toThrow(WorkspaceValidationError);
    });
  });

  describe('GET /workspaces/:workspaceId/members', () => {
    it('deve listar membros do workspace', async () => {
      listUseCase.execute.mockResolvedValue([]);

      const result = await controller.list('ws-1', 'tenant-1');

      expect(listUseCase.execute).toHaveBeenCalledWith({ tenantId: 'tenant-1', workspaceId: 'ws-1' });
      expect(result).toEqual([]);
    });
  });

  describe('PATCH /workspaces/:workspaceId/members/:userId', () => {
    it('deve atualizar role do membro', async () => {
      const expected = {
        id: 'm-1',
        tenantId: 'tenant-1',
        workspaceId: 'ws-1',
        userId: 'u-1',
        role: WorkspaceMemberRole.ADMIN,
        createdAt: new Date(),
      };
      updateRoleUseCase.execute.mockResolvedValue(expected);

      const result = await controller.updateRole('ws-1', 'u-1', mockRequest({ role: 'admin' }), 'tenant-1');

      expect(updateRoleUseCase.execute).toHaveBeenCalledWith({
        tenantId: 'tenant-1',
        workspaceId: 'ws-1',
        userId: 'u-1',
        role: 'admin',
      });
      expect(result).toEqual(expected);
    });

    it('deve lançar erro quando role é inválida', async () => {
      await expect(controller.updateRole('ws-1', 'u-1', mockRequest({ role: 'invalid' }), 'tenant-1'))
        .rejects.toThrow(WorkspaceValidationError);
    });
  });

  describe('DELETE /workspaces/:workspaceId/members/:userId', () => {
    it('deve remover membro', async () => {
      removeUseCase.execute.mockResolvedValue(undefined);

      await controller.remove('ws-1', 'u-1', 'tenant-1');

      expect(removeUseCase.execute).toHaveBeenCalledWith({
        tenantId: 'tenant-1',
        workspaceId: 'ws-1',
        userId: 'u-1',
      });
    });

    it('repassa o x-tenant-id recebido no remove sem substituição', async () => {
      removeUseCase.execute.mockResolvedValue(undefined);

      await controller.remove('ws-1', 'u-1', 'tenant-2');

      expect(removeUseCase.execute).toHaveBeenCalledWith({ tenantId: 'tenant-2', workspaceId: 'ws-1', userId: 'u-1' });
    });
  });
});
