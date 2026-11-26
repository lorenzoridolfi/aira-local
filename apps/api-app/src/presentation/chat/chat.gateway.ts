import { Logger } from '@nestjs/common';
import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  ConnectedSocket,
  MessageBody,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { WsJwtGuard, type WsUser } from './guards/ws-jwt.guard';
import { ChatService } from '../../application/chat/chat.service';
import { ChatResponseUseCase, type ChatResponseChunk } from '../../application/chat/chat-response.usecase';
import { RedisService } from '../../infrastructure/redis/redis.service';
import { resolveTenantScope } from '../../common/tenant-scope';

interface ChatSendPayload {
  sessionId: string;
  content: string;
}

interface ChatCancelPayload {
  sessionId: string;
}

@WebSocketGateway({ namespace: '/chat', cors: true })
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer() server!: Server;
  private readonly logger = new Logger(ChatGateway.name);
  private readonly abortControllers = new Map<string, AbortController>();

  constructor(
    private readonly chatService: ChatService,
    private readonly chatResponse: ChatResponseUseCase,
    private readonly redis: RedisService,
  ) {}

  async handleConnection(client: Socket) {
    const guard = new WsJwtGuard();
    const fakeContext = {
      switchToWs: () => ({ getClient: () => client }),
      getHandler: () => ({}),
      getClass: () => ({}),
    } as any;

    const allowed = await guard.canActivate(fakeContext);
    if (!allowed) return;

    const user = client.data.user as WsUser;
    const workspaceId = client.handshake.query?.workspace as string;

    if (!workspaceId) {
      client.emit('error', { code: 4002, message: 'workspace ausente' });
      client.disconnect(true);
      return;
    }

    // Mesma regra do `CustomerScopeGuard` no HTTP: o cliente selecionado chega do
    // front (`query.customer`, espelho do `x-customer-id`) e só o `mjv-admin` o
    // honra. Sem isso a sessão criada via HTTP no tenant do cliente não era achada
    // aqui, que lia o `tenant_id` cru do JWT — e o RAG buscava no tenant errado.
    const customer = client.handshake.query?.customer;
    const tenantId = resolveTenantScope({
      roles: user.roles,
      tenantId: user.tenantId,
      customerId: typeof customer === 'string' ? customer : undefined,
    });

    client.data.workspaceId = workspaceId;
    client.data.tenantId = tenantId;

    await Promise.all([
      this.redis.set(`ws:conn:${client.id}`, JSON.stringify({ userId: user.userId, tenantId, workspaceId }), 86400),
      this.redis.sadd(`ws:user:${user.userId}:conns`, client.id),
      this.redis.sadd(`ws:workspace:${workspaceId}:conns`, client.id),
    ]);

    client.join(`workspace:${workspaceId}`);
    this.logger.log(`Client connected: ${client.id} user=${user.userId}`);
  }

  async handleDisconnect(client: Socket) {
    const user = client.data?.user as WsUser | undefined;
    const workspaceId = client.data?.workspaceId as string | undefined;

    if (user && workspaceId) {
      await Promise.all([
        this.redis.del(`ws:conn:${client.id}`),
        this.redis.srem(`ws:user:${user.userId}:conns`, client.id),
        this.redis.srem(`ws:workspace:${workspaceId}:conns`, client.id),
      ]);
    }

    const activeKey = `${client.id}:active`;
    const ctrl = this.abortControllers.get(activeKey);
    if (ctrl) {
      ctrl.abort();
      this.abortControllers.delete(activeKey);
    }

    this.logger.log(`Client disconnected: ${client.id}`);
  }

  @SubscribeMessage('chat:send')
  async handleSend(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: ChatSendPayload,
  ) {
    const user = client.data.user as WsUser;
    const workspaceId = client.data.workspaceId as string;
    const tenantId = client.data.tenantId as string;

    const rateLimitKey = `ws:ratelimit:${user.userId}:chat`;
    const count = await this.redis.incr(rateLimitKey, 60);
    if (count > 10) {
      client.emit('chat:error', {
        sessionId: payload.sessionId,
        code: 'RATE_LIMITED',
        message: 'Limite de 10 mensagens por minuto excedido',
      });
      return;
    }

    try {
      await this.chatService.validateSessionOwnership(tenantId, payload.sessionId, user.userId);
    } catch {
      client.emit('chat:error', {
        sessionId: payload.sessionId,
        code: 'SESSION_NOT_FOUND',
        message: 'Sessão não encontrada',
      });
      return;
    }

    const userMsg = await this.chatService.persistUserMessage(
      tenantId,
      payload.sessionId,
      user.userId,
      payload.content,
    );

    client.emit('chat:user_message', { message: userMsg });
    client.emit('chat:typing', { sessionId: payload.sessionId });

    const abortController = new AbortController();
    const abortKey = `${client.id}:${payload.sessionId}`;
    this.abortControllers.set(abortKey, abortController);

    try {
      const history = await this.chatService.getRecentHistory(payload.sessionId, tenantId, 10);
      const llmHistory = history.slice(0, -1).map((m) => ({
        role: m.role === 'user' ? 'user' as const : 'assistant' as const,
        content: m.content,
      }));

      const stream = this.chatResponse.execute({
        tenantId,
        workspaceId,
        query: payload.content,
        history: llmHistory,
        signal: abortController.signal,
      });

      const { fullContent, sources, model, totalTokens } = await this.consumeStream(
        stream,
        client,
        payload.sessionId,
        abortController.signal,
      );

      if (!abortController.signal.aborted && fullContent) {
        const agentMsg = await this.chatService.persistAgentMessage(
          tenantId,
          payload.sessionId,
          user.userId,
          fullContent,
          sources,
          model,
          totalTokens,
        );
        client.emit('chat:done', { message: agentMsg });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro interno';
      const code = message === 'SERVER_BUSY' ? 'SERVER_BUSY' : 'INTERNAL_ERROR';
      client.emit('chat:error', { sessionId: payload.sessionId, code, message });
      this.logger.error(`Chat error for session ${payload.sessionId}: ${message}`);
    } finally {
      this.abortControllers.delete(`${client.id}:${payload.sessionId}`);
    }
  }

  private async consumeStream(
    stream: AsyncIterable<ChatResponseChunk>,
    client: Socket,
    sessionId: string,
    signal: AbortSignal,
  ): Promise<{ fullContent: string; sources: unknown; model: string; totalTokens: number }> {
    let fullContent = '';
    let sources: unknown = null;
    let model = '';
    let totalTokens = 0;

    for await (const chunk of stream) {
      if (signal.aborted) break;

      if (chunk.type === 'text') {
        fullContent += chunk.text;
        client.emit('chat:chunk', { sessionId, text: chunk.text });
      } else if (chunk.type === 'sources') {
        sources = chunk.sources;
      } else if (chunk.type === 'done') {
        model = chunk.model;
        totalTokens = chunk.totalTokens;
      }
    }

    return { fullContent, sources, model, totalTokens };
  }

  @SubscribeMessage('chat:cancel')
  handleCancel(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: ChatCancelPayload,
  ) {
    const abortKey = `${client.id}:${payload.sessionId}`;
    const ctrl = this.abortControllers.get(abortKey);
    if (ctrl) {
      ctrl.abort();
      this.abortControllers.delete(abortKey);
    }
  }
}
