import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PrismaWorkspaceMemberRepository } from '../prisma-workspace-member.repository';
import type { PrismaService } from '../../prisma/prisma.service';
import { WorkspaceMember, WorkspaceMemberRole } from '../../../domain/workspace-member';

// Duas coisas só existem aqui e é o que os testes travam:
//
//  1. `role` sai do banco como `string` e entra no domínio como enum via cast. O cast é
//     silencioso — não valida. O teste registra esse contrato para que a mudança seja
//     deliberada se alguém quiser passar a validar.
//  2. `updateRole` endereça pelo id do MEMBRO, sem tenant no `where`. É a única operação
//     do arquivo assim, e é intencional (o id do membro já é único). O teste fixa isso
//     para que a assimetria seja visível em vez de parecer esquecimento.

const now = new Date('2026-01-01T00:00:00Z');

function makeRow(over: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'wm-1',
    tenantId: 'tenant-1',
    workspaceId: 'ws-1',
    userId: 'user-1',
    role: 'member',
    createdAt: now,
    ...over,
  };
}

function makeMember(over: Partial<Record<string, unknown>> = {}) {
  return WorkspaceMember.reconstitute({
    id: 'wm-1',
    tenantId: 'tenant-1',
    workspaceId: 'ws-1',
    userId: 'user-1',
    role: WorkspaceMemberRole.MEMBER,
    createdAt: now,
    ...over,
  } as never);
}

describe('PrismaWorkspaceMemberRepository', () => {
  let create: ReturnType<typeof vi.fn>;
  let findFirst: ReturnType<typeof vi.fn>;
  let findMany: ReturnType<typeof vi.fn>;
  let update: ReturnType<typeof vi.fn>;
  let deleteMany: ReturnType<typeof vi.fn>;
  let prisma: PrismaService;
  let repo: PrismaWorkspaceMemberRepository;

  beforeEach(() => {
    create = vi.fn().mockResolvedValue({});
    findFirst = vi.fn().mockResolvedValue(null);
    findMany = vi.fn().mockResolvedValue([]);
    update = vi.fn().mockResolvedValue({});
    deleteMany = vi.fn().mockResolvedValue({ count: 1 });
    prisma = {
      workspaceMember: { create, findFirst, findMany, update, deleteMany },
    } as unknown as PrismaService;
    repo = new PrismaWorkspaceMemberRepository(prisma);
  });

  describe('add', () => {
    it('grava o vínculo completo (id, tenant, workspace, usuário, papel)', async () => {
      await repo.add(makeMember());

      expect(create).toHaveBeenCalledWith({
        data: {
          id: 'wm-1',
          tenantId: 'tenant-1',
          workspaceId: 'ws-1',
          userId: 'user-1',
          role: WorkspaceMemberRole.MEMBER,
        },
      });
    });

    it('preserva o papel de owner', async () => {
      await repo.add(makeMember({ role: WorkspaceMemberRole.OWNER }));

      expect(create.mock.calls[0]![0].data.role).toBe('owner');
    });
  });

  describe('findByWorkspaceAndUser', () => {
    it('filtra por workspace, usuário E tenant', async () => {
      await repo.findByWorkspaceAndUser('ws-1', 'user-1', 'tenant-1');

      expect(findFirst).toHaveBeenCalledWith({
        where: { workspaceId: 'ws-1', userId: 'user-1', tenantId: 'tenant-1' },
      });
    });

    it('devolve null quando o vínculo não existe', async () => {
      await expect(repo.findByWorkspaceAndUser('ws-1', 'user-1', 'tenant-1')).resolves.toBeNull();
    });

    it('reconstitui a entidade com o papel vindo do banco', async () => {
      findFirst.mockResolvedValue(makeRow({ role: 'admin' }));

      const membro = await repo.findByWorkspaceAndUser('ws-1', 'user-1', 'tenant-1');

      expect(membro).toBeInstanceOf(WorkspaceMember);
      expect(membro!.role).toBe(WorkspaceMemberRole.ADMIN);
      expect(membro!.userId).toBe('user-1');
      expect(membro!.createdAt).toBe(now);
    });

    it('não valida o papel na leitura: string desconhecida passa pelo cast', async () => {
      // Contrato registrado, não elogiado. Se um dia o repositório passar a validar, este
      // teste é o lugar onde a mudança aparece.
      findFirst.mockResolvedValue(makeRow({ role: 'papel-inexistente' }));

      const membro = await repo.findByWorkspaceAndUser('ws-1', 'user-1', 'tenant-1');

      expect(membro!.role).toBe('papel-inexistente');
    });
  });

  describe('findAllByWorkspace', () => {
    it('filtra por workspace e tenant, do mais antigo para o mais novo', async () => {
      await repo.findAllByWorkspace('ws-1', 'tenant-1');

      expect(findMany).toHaveBeenCalledWith({
        where: { workspaceId: 'ws-1', tenantId: 'tenant-1' },
        orderBy: { createdAt: 'asc' },
      });
    });

    it('mapeia todas as linhas para entidades', async () => {
      findMany.mockResolvedValue([makeRow(), makeRow({ id: 'wm-2', userId: 'user-2' })]);

      const membros = await repo.findAllByWorkspace('ws-1', 'tenant-1');

      expect(membros).toHaveLength(2);
      expect(membros[0]).toBeInstanceOf(WorkspaceMember);
      expect(membros[1]!.userId).toBe('user-2');
    });

    it('devolve lista vazia quando o workspace não tem membros', async () => {
      await expect(repo.findAllByWorkspace('ws-1', 'tenant-1')).resolves.toEqual([]);
    });
  });

  describe('updateRole', () => {
    it('endereça pelo id do membro e grava só o papel', async () => {
      await repo.updateRole(makeMember({ role: WorkspaceMemberRole.ADMIN }));

      expect(update).toHaveBeenCalledWith({
        where: { id: 'wm-1' },
        data: { role: WorkspaceMemberRole.ADMIN },
      });
    });

    it('não reescreve workspace, usuário nem tenant', async () => {
      await repo.updateRole(makeMember());

      const data = update.mock.calls[0]![0].data;
      expect(data).not.toHaveProperty('workspaceId');
      expect(data).not.toHaveProperty('userId');
      expect(data).not.toHaveProperty('tenantId');
    });
  });

  describe('remove', () => {
    it('apaga restrito a workspace, usuário e tenant', async () => {
      await repo.remove('ws-1', 'user-1', 'tenant-1');

      expect(deleteMany).toHaveBeenCalledWith({
        where: { workspaceId: 'ws-1', userId: 'user-1', tenantId: 'tenant-1' },
      });
    });

    it('não estoura quando o vínculo já não existe', async () => {
      deleteMany.mockResolvedValue({ count: 0 });

      await expect(repo.remove('ws-1', 'user-1', 'tenant-1')).resolves.toBeUndefined();
    });
  });
});
