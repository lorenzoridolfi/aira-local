import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ChatService } from '../chat.service';

// Test double: o `any` é deliberado. Tipar a fábrica com a interface real obrigaria a
// implementar métodos que o teste não usa, e o `vi.fn()` inferiria assinatura vazia —
// que é de onde vinham os erros de `mock.calls[0][0]` e `mockResolvedValue(null)`.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makePrisma(): any {
  return {
    chatSession: {
      create: vi.fn(async () => ({ id: 'sess-1', name: 'Nova conversa' })),
      findMany: vi.fn(async () => []),
      findFirst: vi.fn(async () => ({ id: 'sess-1', tenantId: 'tenant-1', userId: 'user-1' })),
      update: vi.fn(async () => ({ id: 'sess-1', name: 'Renomeada' })),
      delete: vi.fn(async () => ({ id: 'sess-1' })),
    },
    chatMessage: {
      create: vi.fn(async () => ({ id: 'msg-1' })),
      findMany: vi.fn(async () => []),
    },
  };
}

function makeService(prisma = makePrisma()) {
  return { service: new ChatService(prisma as never), prisma };
}

function mensagens(n: number) {
  return Array.from({ length: n }, (_, i) => ({ id: `m-${i}`, content: `msg ${i}` }));
}

describe('ChatService', () => {
  beforeEach(() => vi.clearAllMocks());

  describe('sessões', () => {
    it('createSession usa "Nova conversa" quando o nome vem vazio', async () => {
      const { service, prisma } = makeService();

      await service.createSession('tenant-1', 'ws-1', 'user-1');
      await service.createSession('tenant-1', 'ws-1', 'user-1', '');
      await service.createSession('tenant-1', 'ws-1', 'user-1', 'Contrato');

      expect(prisma.chatSession.create.mock.calls[0]![0].data.name).toBe('Nova conversa');
      expect(prisma.chatSession.create.mock.calls[1]![0].data.name).toBe('Nova conversa');
      expect(prisma.chatSession.create.mock.calls[2]![0].data.name).toBe('Contrato');
    });

    it('listSessions filtra por tenant, workspace e usuário, mais recentes primeiro', async () => {
      const { service, prisma } = makeService();

      await service.listSessions('tenant-1', 'ws-1', 'user-1');

      expect(prisma.chatSession.findMany).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', workspaceId: 'ws-1', userId: 'user-1' },
        orderBy: { updatedAt: 'desc' },
      });
    });

    it('renameSession exige que a sessão seja do usuário no tenant', async () => {
      const { service, prisma } = makeService();

      await service.renameSession('tenant-1', 'sess-1', 'user-1', 'Renomeada');

      // ⚠️ O `findFirst` é a checagem de posse: sem tenantId+userId no where, um usuário
      // renomearia sessão alheia só sabendo o id.
      expect(prisma.chatSession.findFirst).toHaveBeenCalledWith({
        where: { id: 'sess-1', tenantId: 'tenant-1', userId: 'user-1' },
      });
      expect(prisma.chatSession.update).toHaveBeenCalledWith({
        where: { id: 'sess-1' },
        data: { name: 'Renomeada' },
      });
    });

    it('renameSession de sessão alheia: 404 e nenhuma escrita', async () => {
      const prisma = makePrisma();
      prisma.chatSession.findFirst.mockResolvedValue(null);
      const { service } = makeService(prisma);

      await expect(service.renameSession('tenant-1', 'alheia', 'user-1', 'x')).rejects.toThrow(
        NotFoundException
      );
      expect(prisma.chatSession.update).not.toHaveBeenCalled();
    });

    it('deleteSession de sessão alheia: 404 e nada é apagado', async () => {
      const prisma = makePrisma();
      prisma.chatSession.findFirst.mockResolvedValue(null);
      const { service } = makeService(prisma);

      await expect(service.deleteSession('tenant-1', 'alheia', 'user-1')).rejects.toThrow(
        NotFoundException
      );
      expect(prisma.chatSession.delete).not.toHaveBeenCalled();
    });

    it('deleteSession apaga quando a posse confere', async () => {
      const { service, prisma } = makeService();

      await service.deleteSession('tenant-1', 'sess-1', 'user-1');

      expect(prisma.chatSession.delete).toHaveBeenCalledWith({ where: { id: 'sess-1' } });
    });
  });

  describe('validateSessionOwnership', () => {
    it('devolve a sessão quando a posse confere', async () => {
      const { service } = makeService();

      await expect(
        service.validateSessionOwnership('tenant-1', 'sess-1', 'user-1')
      ).resolves.toMatchObject({
        id: 'sess-1',
      });
    });

    it('⚠️ lança 403 (não 404) — é a guarda que o gateway de chat usa', async () => {
      const prisma = makePrisma();
      prisma.chatSession.findFirst.mockResolvedValue(null);
      const { service } = makeService(prisma);

      await expect(
        service.validateSessionOwnership('tenant-1', 'alheia', 'user-1')
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('listMessages', () => {
    it('devolve em ordem cronológica e sem cursor quando cabe tudo na página', async () => {
      const prisma = makePrisma();
      prisma.chatMessage.findMany.mockResolvedValue(mensagens(3));
      const { service } = makeService(prisma);

      const out = await service.listMessages('tenant-1', 'sess-1', 'user-1');

      // O banco devolve desc; o serviço inverte para o consumidor ler de cima para baixo.
      expect(out.messages.map((m) => m.id)).toEqual(['m-2', 'm-1', 'm-0']);
      expect(out.nextCursor).toBeNull();
    });

    it('busca limit+1 para saber se há mais, e não devolve o registro extra', async () => {
      const prisma = makePrisma();
      prisma.chatMessage.findMany.mockResolvedValue(mensagens(4));
      const { service } = makeService(prisma);

      const out = await service.listMessages('tenant-1', 'sess-1', 'user-1', undefined, 3);

      expect(prisma.chatMessage.findMany.mock.calls[0]![0].take).toBe(4);
      expect(out.messages).toHaveLength(3);
      expect(out.nextCursor).not.toBeNull();
    });

    // ⚠️ Teste de caracterização, não de desejo. O `nextCursor` é lido DEPOIS do `reverse()`
    // do campo `messages` — mesma referência de array, mutada no lugar —, então ele aponta
    // para o item mais ANTIGO da página, não para o mais recente. Trocar o `reverse()` por
    // uma cópia mudaria esse valor em silêncio: o teste acima só exige "não nulo" e ficaria
    // verde. Este fixa o id exato.
    it('nextCursor aponta para o primeiro item DEPOIS da inversao (o mais antigo da pagina)', async () => {
      const prisma = makePrisma();
      // O Prisma devolve em `desc`: m-0 é o mais recente. Com limit 3, m-3 é o extra que sai
      // no `pop()`, e a página exibida vira [m-2, m-1, m-0] após a inversão.
      prisma.chatMessage.findMany.mockResolvedValue(mensagens(4));
      const { service } = makeService(prisma);

      const out = await service.listMessages('tenant-1', 'sess-1', 'user-1', undefined, 3);

      expect(out.messages.map((m) => m.id)).toEqual(['m-2', 'm-1', 'm-0']);
      expect(out.nextCursor).toBe('m-2');
    });

    it('com cursor: pula o próprio registro do cursor', async () => {
      const prisma = makePrisma();
      prisma.chatMessage.findMany.mockResolvedValue(mensagens(2));
      const { service } = makeService(prisma);

      await service.listMessages('tenant-1', 'sess-1', 'user-1', 'm-9');

      const args = prisma.chatMessage.findMany.mock.calls[0]![0];
      expect(args.cursor).toEqual({ id: 'm-9' });
      expect(args.skip).toBe(1);
    });

    it('sem cursor: não manda cursor nem skip', async () => {
      const { service, prisma } = makeService();

      await service.listMessages('tenant-1', 'sess-1', 'user-1');

      const args = prisma.chatMessage.findMany.mock.calls[0]![0];
      expect(args.cursor).toBeUndefined();
      expect(args.skip).toBeUndefined();
    });

    it('sessão alheia: 404 antes de tocar nas mensagens', async () => {
      const prisma = makePrisma();
      prisma.chatSession.findFirst.mockResolvedValue(null);
      const { service } = makeService(prisma);

      await expect(service.listMessages('tenant-1', 'alheia', 'user-1')).rejects.toThrow(
        NotFoundException
      );
      expect(prisma.chatMessage.findMany).not.toHaveBeenCalled();
    });
  });

  describe('getRecentHistory', () => {
    it('busca as N mais recentes e devolve em ordem cronológica', async () => {
      const prisma = makePrisma();
      prisma.chatMessage.findMany.mockResolvedValue(mensagens(3));
      const { service } = makeService(prisma);

      const out = await service.getRecentHistory('sess-1', 'tenant-1', 3);

      expect(prisma.chatMessage.findMany).toHaveBeenCalledWith({
        where: { sessionId: 'sess-1', tenantId: 'tenant-1' },
        orderBy: { createdAt: 'desc' },
        take: 3,
      });
      expect(out.map((m: { id: string }) => m.id)).toEqual(['m-2', 'm-1', 'm-0']);
    });

    it('usa 10 como padrão', async () => {
      const { service, prisma } = makeService();

      await service.getRecentHistory('sess-1', 'tenant-1');

      expect(prisma.chatMessage.findMany.mock.calls[0]![0].take).toBe(10);
    });
  });

  describe('persistência de mensagem', () => {
    it('persistUserMessage grava com papel "user"', async () => {
      const { service, prisma } = makeService();

      await service.persistUserMessage('tenant-1', 'sess-1', 'user-1', 'oi');

      expect(prisma.chatMessage.create).toHaveBeenCalledWith({
        data: {
          tenantId: 'tenant-1',
          sessionId: 'sess-1',
          userId: 'user-1',
          role: 'user',
          content: 'oi',
        },
      });
    });

    it('persistAgentMessage grava papel "agent" com fontes, modelo e tokens', async () => {
      const { service, prisma } = makeService();

      await service.persistAgentMessage(
        'tenant-1',
        'sess-1',
        'user-1',
        'resposta',
        [{ vectorId: 'v-1' }],
        'gpt-4o',
        140
      );

      expect(prisma.chatMessage.create).toHaveBeenCalledWith({
        data: {
          tenantId: 'tenant-1',
          sessionId: 'sess-1',
          userId: 'user-1',
          role: 'agent',
          content: 'resposta',
          sourcesUsed: [{ vectorId: 'v-1' }],
          llmModel: 'gpt-4o',
          tokensSpent: 140,
        },
      });
    });
  });
});
