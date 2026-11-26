import { Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

export interface PaginatedMessages {
  messages: Array<{
    id: string;
    role: string;
    content: string;
    sourcesUsed: unknown;
    llmModel: string | null;
    tokensSpent: number | null;
    createdAt: Date;
  }>;
  nextCursor: string | null;
}

@Injectable()
export class ChatService {
  constructor(private readonly prisma: PrismaService) {}

  async createSession(tenantId: string, workspaceId: string, userId: string, name?: string) {
    return this.prisma.chatSession.create({
      data: {
        tenantId,
        workspaceId,
        userId,
        name: name || 'Nova conversa',
      },
    });
  }

  async listSessions(tenantId: string, workspaceId: string, userId: string) {
    return this.prisma.chatSession.findMany({
      where: { tenantId, workspaceId, userId },
      orderBy: { updatedAt: 'desc' },
    });
  }

  async renameSession(tenantId: string, sessionId: string, userId: string, name: string) {
    const session = await this.prisma.chatSession.findFirst({
      where: { id: sessionId, tenantId, userId },
    });
    if (!session) throw new NotFoundException('Sessão não encontrada');

    return this.prisma.chatSession.update({
      where: { id: sessionId },
      data: { name },
    });
  }

  async deleteSession(tenantId: string, sessionId: string, userId: string) {
    const session = await this.prisma.chatSession.findFirst({
      where: { id: sessionId, tenantId, userId },
    });
    if (!session) throw new NotFoundException('Sessão não encontrada');

    await this.prisma.chatSession.delete({ where: { id: sessionId } });
  }

  async listMessages(
    tenantId: string,
    sessionId: string,
    userId: string,
    cursor?: string,
    limit = 50,
  ): Promise<PaginatedMessages> {
    const session = await this.prisma.chatSession.findFirst({
      where: { id: sessionId, tenantId, userId },
    });
    if (!session) throw new NotFoundException('Sessão não encontrada');

    const messages = await this.prisma.chatMessage.findMany({
      where: { sessionId, tenantId },
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
      ...(cursor && {
        cursor: { id: cursor },
        skip: 1,
      }),
    });

    const hasMore = messages.length > limit;
    if (hasMore) messages.pop();

    // ⚠️ A inversão é um statement SOLTO, e não `const x = messages.reverse()`: a S4043
    // reclama de USAR o retorno de um método que muda o array no lugar — medido no probe,
    // a versão com `const` continuava disparando. Descartar o retorno e ler do próprio
    // `messages` satisfaz a regra.
    // ⚠️ E o `nextCursor` tem de ler DEPOIS da inversão: era isso que o código original
    // fazia (o campo `messages` era avaliado antes, e `reverse()` muda no lugar). Trocar
    // por cópia moveria o cursor do item mais antigo para o mais recente da página.
    messages.reverse();
    return {
      messages,
      nextCursor: hasMore ? messages[0]?.id ?? null : null,
    };
  }

  async getRecentHistory(sessionId: string, tenantId: string, maxMessages = 10) {
    const msgs = await this.prisma.chatMessage.findMany({
      where: { sessionId, tenantId },
      orderBy: { createdAt: 'desc' },
      take: maxMessages,
    });
    // Statement próprio pelo mesmo motivo do `listMessages` (typescript:S4043). `msgs` é
    // recém-criado pelo Prisma e ninguém mais o referencia, então inverter no lugar é seguro.
    return msgs.reverse();
  }

  async persistUserMessage(tenantId: string, sessionId: string, userId: string, content: string) {
    return this.prisma.chatMessage.create({
      data: {
        tenantId,
        sessionId,
        userId,
        role: 'user',
        content,
      },
    });
  }

  async persistAgentMessage(
    tenantId: string,
    sessionId: string,
    userId: string,
    content: string,
    sourcesUsed: unknown,
    llmModel: string,
    tokensSpent: number,
  ) {
    return this.prisma.chatMessage.create({
      data: {
        tenantId,
        sessionId,
        userId,
        role: 'agent',
        content,
        sourcesUsed: sourcesUsed as any,
        llmModel,
        tokensSpent,
      },
    });
  }

  async validateSessionOwnership(tenantId: string, sessionId: string, userId: string) {
    const session = await this.prisma.chatSession.findFirst({
      where: { id: sessionId, tenantId, userId },
    });
    if (!session) throw new ForbiddenException('Sessão não encontrada ou sem permissão');
    return session;
  }
}
