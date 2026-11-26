import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PrismaWorkspaceRepository } from '../prisma-workspace.repository';
import type { PrismaService } from '../../prisma/prisma.service';
import { Workspace } from '../../../domain/workspace';

// Workspace é o agregado onde o `tenantId` aparece em TODA operação — inclusive nas que
// já têm o id do próprio workspace. Isso não é redundância: sem o tenant no `where`, o id
// de um workspace vazado dá leitura e escrita cruzada entre clientes. É esse par
// `{ id, tenantId }` que os testes abaixo travam, um método de cada vez.

const now = new Date('2026-01-01T00:00:00Z');

function makeRow(over: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'ws-1',
    tenantId: 'tenant-1',
    name: 'Pesquisa',
    icon: 'folder',
    color: '#112233',
    context: 'Contexto do workspace',
    createdAt: now,
    updatedAt: now,
    ...over,
  };
}

function makeWorkspace(over: Partial<Record<string, unknown>> = {}) {
  return Workspace.reconstitute({
    id: 'ws-1',
    tenantId: 'tenant-1',
    name: 'Pesquisa',
    icon: 'folder',
    color: '#112233',
    context: 'Contexto do workspace',
    createdAt: now,
    updatedAt: now,
    ...over,
  } as never);
}

describe('PrismaWorkspaceRepository', () => {
  let create: ReturnType<typeof vi.fn>;
  let findFirst: ReturnType<typeof vi.fn>;
  let findMany: ReturnType<typeof vi.fn>;
  let count: ReturnType<typeof vi.fn>;
  let update: ReturnType<typeof vi.fn>;
  let deleteMany: ReturnType<typeof vi.fn>;
  let prisma: PrismaService;
  let repo: PrismaWorkspaceRepository;

  beforeEach(() => {
    create = vi.fn().mockResolvedValue({});
    findFirst = vi.fn().mockResolvedValue(null);
    findMany = vi.fn().mockResolvedValue([]);
    count = vi.fn().mockResolvedValue(0);
    update = vi.fn().mockResolvedValue({});
    deleteMany = vi.fn().mockResolvedValue({ count: 1 });
    prisma = {
      workspace: { create, findFirst, findMany, count, update, deleteMany },
    } as unknown as PrismaService;
    repo = new PrismaWorkspaceRepository(prisma);
  });

  describe('create', () => {
    it('grava id, tenant e os campos de apresentação', async () => {
      await repo.create(makeWorkspace());

      expect(create).toHaveBeenCalledWith({
        data: {
          id: 'ws-1',
          tenantId: 'tenant-1',
          name: 'Pesquisa',
          icon: 'folder',
          color: '#112233',
          context: 'Contexto do workspace',
        },
      });
    });

    it('preserva icon/color/context nulos em vez de omiti-los', async () => {
      await repo.create(makeWorkspace({ icon: null, color: null, context: null }));

      expect(create.mock.calls[0]![0].data).toMatchObject({
        icon: null,
        color: null,
        context: null,
      });
    });
  });

  describe('findByIdAndTenant', () => {
    it('filtra por id E tenant — o id sozinho não basta', async () => {
      await repo.findByIdAndTenant('ws-1', 'tenant-1');

      expect(findFirst).toHaveBeenCalledWith({ where: { id: 'ws-1', tenantId: 'tenant-1' } });
    });

    it('devolve null quando o workspace é de outro tenant', async () => {
      findFirst.mockResolvedValue(null);

      await expect(repo.findByIdAndTenant('ws-1', 'outro-tenant')).resolves.toBeNull();
    });

    it('reconstitui a entidade com todos os campos da linha', async () => {
      findFirst.mockResolvedValue(makeRow());

      const ws = await repo.findByIdAndTenant('ws-1', 'tenant-1');

      expect(ws).toBeInstanceOf(Workspace);
      expect(ws!.id).toBe('ws-1');
      expect(ws!.name).toBe('Pesquisa');
      expect(ws!.icon).toBe('folder');
      expect(ws!.color).toBe('#112233');
      expect(ws!.context).toBe('Contexto do workspace');
      expect(ws!.createdAt).toBe(now);
    });

    it('não valida o nome ao reconstituir — dado já gravado não é rejeitado na leitura', async () => {
      // `Workspace.create` valida o nome; `reconstitute` não. Se o repositório trocasse
      // um pelo outro, uma linha antiga com nome fora do padrão passaria a estourar na
      // leitura em vez de aparecer na tela.
      findFirst.mockResolvedValue(makeRow({ name: 'x' }));

      await expect(repo.findByIdAndTenant('ws-1', 'tenant-1')).resolves.not.toBeNull();
    });
  });

  describe('findAllByTenant', () => {
    it('traduz page/limit em skip/take', async () => {
      await repo.findAllByTenant('tenant-1', 3, 10);

      expect(findMany.mock.calls[0]![0]).toMatchObject({ skip: 20, take: 10 });
    });

    it('a primeira página não pula nada', async () => {
      await repo.findAllByTenant('tenant-1', 1, 10);

      expect(findMany.mock.calls[0]![0].skip).toBe(0);
    });

    it('ordena do mais recente para o mais antigo', async () => {
      await repo.findAllByTenant('tenant-1', 1, 10);

      expect(findMany.mock.calls[0]![0].orderBy).toEqual({ createdAt: 'desc' });
    });

    it('conta com o MESMO filtro de tenant da busca', async () => {
      await repo.findAllByTenant('tenant-1', 1, 10);

      expect(findMany.mock.calls[0]![0].where).toEqual({ tenantId: 'tenant-1' });
      expect(count).toHaveBeenCalledWith({ where: { tenantId: 'tenant-1' } });
    });

    it('mapeia cada linha para entidade e devolve o total da contagem', async () => {
      findMany.mockResolvedValue([makeRow(), makeRow({ id: 'ws-2', name: 'Outro' })]);
      count.mockResolvedValue(7);

      const pagina = await repo.findAllByTenant('tenant-1', 1, 10);

      expect(pagina.total).toBe(7);
      expect(pagina.data).toHaveLength(2);
      expect(pagina.data[0]).toBeInstanceOf(Workspace);
      expect(pagina.data[1]!.name).toBe('Outro');
    });

    it('devolve lista vazia e total zero quando o tenant não tem workspace', async () => {
      const pagina = await repo.findAllByTenant('tenant-vazio', 1, 10);

      expect(pagina).toEqual({ data: [], total: 0 });
    });
  });

  describe('update', () => {
    it('endereça pelo id e grava os campos mutáveis mais o updatedAt', async () => {
      await repo.update(makeWorkspace());

      expect(update.mock.calls[0]![0].where).toEqual({ id: 'ws-1' });
      expect(update.mock.calls[0]![0].data).toEqual({
        name: 'Pesquisa',
        icon: 'folder',
        color: '#112233',
        context: 'Contexto do workspace',
        updatedAt: now,
      });
    });

    it('NÃO reescreve o tenantId — workspace não troca de dono por update', async () => {
      await repo.update(makeWorkspace());

      expect(update.mock.calls[0]![0].data).not.toHaveProperty('tenantId');
    });
  });

  describe('delete', () => {
    it('apaga restrito ao par id+tenant', async () => {
      await repo.delete('ws-1', 'tenant-1');

      expect(deleteMany).toHaveBeenCalledWith({ where: { id: 'ws-1', tenantId: 'tenant-1' } });
    });

    it('não estoura quando nada casa', async () => {
      deleteMany.mockResolvedValue({ count: 0 });

      await expect(repo.delete('ws-1', 'outro-tenant')).resolves.toBeUndefined();
    });
  });
});
