import { beforeEach, describe, expect, it, vi } from 'vitest';

// O gateway instancia o `WsJwtGuard` DENTRO de `handleConnection` (não é injetado), então
// o único jeito de exercitar o caminho autorizado é controlar o que o guard consulta:
// a verificação do `jose` e a chave pública do `env`.
vi.mock('jose', () => ({
  importSPKI: vi.fn(async () => ({ type: 'public' })),
  jwtVerify: vi.fn(async () => ({
    payload: { sub: 'user-1', tenant_id: 'tenant-1', email: 'user@aira.test' },
  })),
}));

vi.mock('../../../config/env', () => ({
  env: {
    AUTH_JWT_PUBLIC_KEY: '-----BEGIN PUBLIC KEY-----fake-----END PUBLIC KEY-----',
    AUTH_ISSUER: 'https://auth.aira.test/realms/aira',
  },
}));

import { jwtVerify } from 'jose';
import { ChatGateway } from '../chat.gateway';
import type { ChatResponseChunk } from '../../../application/chat/chat-response.usecase';

interface Emitido {
  event: string;
  payload: unknown;
}

/** Socket falso com só o que o gateway usa. `emit` guarda os eventos para asserção. */
function makeClient(
  overrides: {
    token?: string | null;
    workspace?: string | null;
    customer?: string;
    id?: string;
  } = {}
) {
  const emitted: Emitido[] = [];
  const client = {
    id: overrides.id ?? 'socket-1',
    data: {} as Record<string, unknown>,
    handshake: {
      query: {
        ...(overrides.token === null ? {} : { token: overrides.token ?? 'jwt-valido' }),
        ...(overrides.workspace === null ? {} : { workspace: overrides.workspace ?? 'ws-1' }),
        ...(overrides.customer === undefined ? {} : { customer: overrides.customer }),
      },
      auth: {},
      headers: {},
    },
    emit: vi.fn((event: string, payload: unknown) => {
      emitted.push({ event, payload });
      return true;
    }),
    disconnect: vi.fn(),
    join: vi.fn(),
    emitted,
  };
  return client;
}

// Test double: o `any` é deliberado. Tipar a fábrica com a interface real obrigaria a
// implementar métodos que o teste não usa, e o `vi.fn()` inferiria assinatura vazia —
// que é de onde vinham os erros de `mock.calls[0][0]` e `mockResolvedValue(null)`.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeDeps(): any {
  const chatService = {
    validateSessionOwnership: vi.fn(async () => undefined),
    persistUserMessage: vi.fn(async () => ({ id: 'msg-user', role: 'user' })),
    persistAgentMessage: vi.fn(async () => ({ id: 'msg-agent', role: 'agent' })),
    getRecentHistory: vi.fn(async () => [
      { role: 'user', content: 'pergunta anterior' },
      { role: 'agent', content: 'resposta anterior' },
      { role: 'user', content: 'pergunta atual' },
    ]),
  };
  const chatResponse = { execute: vi.fn() };
  const redis = {
    set: vi.fn(async () => undefined),
    del: vi.fn(async () => undefined),
    sadd: vi.fn(async () => 1),
    srem: vi.fn(async () => 1),
    incr: vi.fn(async () => 1),
  };
  return { chatService, chatResponse, redis };
}

/** Gera um stream assíncrono a partir de uma lista de chunks. */
function streamOf(chunks: ChatResponseChunk[]) {
  return (async function* () {
    for (const chunk of chunks) yield chunk;
  })();
}

function makeGateway(deps = makeDeps()) {
  const gateway = new ChatGateway(
    deps.chatService as never,
    deps.chatResponse as never,
    deps.redis as never
  );
  return { gateway, ...deps };
}

describe('ChatGateway', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(jwtVerify).mockResolvedValue({
      payload: { sub: 'user-1', tenant_id: 'tenant-1', email: 'user@aira.test' },
    } as never);
  });

  describe('handleConnection', () => {
    it('registra a conexão no Redis e entra na sala do workspace', async () => {
      const { gateway, redis } = makeGateway();
      const client = makeClient();

      await gateway.handleConnection(client as never);

      expect(client.data.workspaceId).toBe('ws-1');
      expect(redis.set).toHaveBeenCalledWith(
        'ws:conn:socket-1',
        JSON.stringify({ userId: 'user-1', tenantId: 'tenant-1', workspaceId: 'ws-1' }),
        86400
      );
      expect(redis.sadd).toHaveBeenCalledWith('ws:user:user-1:conns', 'socket-1');
      expect(redis.sadd).toHaveBeenCalledWith('ws:workspace:ws-1:conns', 'socket-1');
      expect(client.join).toHaveBeenCalledWith('workspace:ws-1');
    });

    it('sem token: o guard recusa, nada é registrado e o socket é desconectado', async () => {
      const { gateway, redis } = makeGateway();
      const client = makeClient({ token: null });

      await gateway.handleConnection(client as never);

      expect(client.disconnect).toHaveBeenCalledWith(true);
      expect(client.emitted[0]).toEqual({
        event: 'error',
        payload: { code: 4001, message: 'Token ausente' },
      });
      expect(redis.set).not.toHaveBeenCalled();
      expect(client.join).not.toHaveBeenCalled();
    });

    it('token inválido: o guard recusa e nada é registrado', async () => {
      vi.mocked(jwtVerify).mockRejectedValueOnce(new Error('signature verification failed'));
      const { gateway, redis } = makeGateway();
      const client = makeClient();

      await gateway.handleConnection(client as never);

      expect(client.emitted[0]).toEqual({
        event: 'error',
        payload: { code: 4001, message: 'Token inválido' },
      });
      expect(redis.set).not.toHaveBeenCalled();
    });

    it('claims incompletas: recusa mesmo com token verificado', async () => {
      vi.mocked(jwtVerify).mockResolvedValueOnce({ payload: { sub: 'user-1' } } as never);
      const { gateway, redis } = makeGateway();
      const client = makeClient();

      await gateway.handleConnection(client as never);

      expect(client.emitted[0]).toEqual({
        event: 'error',
        payload: { code: 4001, message: 'Claims incompletas' },
      });
      expect(redis.set).not.toHaveBeenCalled();
    });

    it('autenticado mas sem workspace na query: erro 4002 e desconexão', async () => {
      const { gateway, redis } = makeGateway();
      const client = makeClient({ workspace: null });

      await gateway.handleConnection(client as never);

      expect(client.emitted[0]).toEqual({
        event: 'error',
        payload: { code: 4002, message: 'workspace ausente' },
      });
      expect(client.disconnect).toHaveBeenCalledWith(true);
      expect(redis.set).not.toHaveBeenCalled();
    });
  });

  describe('escopo do cliente selecionado (query.customer)', () => {
    function comRole(role: string) {
      vi.mocked(jwtVerify).mockResolvedValue({
        payload: {
          sub: 'user-1',
          tenant_id: 'tenant-mjv',
          email: 'user@aira.test',
          realm_access: { roles: [role] },
        },
      } as never);
    }

    async function enviar(client: ReturnType<typeof makeClient>) {
      const deps = makeDeps();
      deps.chatResponse.execute.mockReturnValue(
        streamOf([
          { type: 'text', text: 'ok' },
          { type: 'done', model: 'gpt-4o', totalTokens: 1 },
        ] as ChatResponseChunk[])
      );
      const { gateway } = makeGateway(deps);
      await gateway.handleConnection(client as never);
      await gateway.handleSend(client as never, { sessionId: 'sess-1', content: 'oi' });
      return deps;
    }

    it('mjv-admin com cliente: sessão, mensagens, histórico e RAG no tenant do cliente', async () => {
      comRole('mjv-admin');
      const client = makeClient({ customer: 'tenant-cliente' });

      const deps = await enviar(client);

      expect(deps.redis.set).toHaveBeenCalledWith(
        'ws:conn:socket-1',
        JSON.stringify({ userId: 'user-1', tenantId: 'tenant-cliente', workspaceId: 'ws-1' }),
        86400
      );
      expect(deps.chatService.validateSessionOwnership).toHaveBeenCalledWith(
        'tenant-cliente',
        'sess-1',
        'user-1'
      );
      expect(deps.chatService.persistUserMessage).toHaveBeenCalledWith(
        'tenant-cliente',
        'sess-1',
        'user-1',
        'oi'
      );
      expect(deps.chatService.getRecentHistory).toHaveBeenCalledWith('sess-1', 'tenant-cliente', 10);
      expect(deps.chatResponse.execute).toHaveBeenCalledWith(
        expect.objectContaining({ tenantId: 'tenant-cliente' })
      );
      expect(deps.chatService.persistAgentMessage.mock.calls[0][0]).toBe('tenant-cliente');
    });

    it('mjv-member com cliente: o customer é ignorado e vale o tenant do token', async () => {
      comRole('mjv-member');
      const client = makeClient({ customer: 'tenant-cliente' });

      const deps = await enviar(client);

      expect(deps.chatService.validateSessionOwnership).toHaveBeenCalledWith(
        'tenant-mjv',
        'sess-1',
        'user-1'
      );
      expect(deps.chatResponse.execute).toHaveBeenCalledWith(
        expect.objectContaining({ tenantId: 'tenant-mjv' })
      );
    });

    it('customer-admin forjando customer: ignorado (sem escalonamento)', async () => {
      comRole('customer-admin');
      const client = makeClient({ customer: 'tenant-alheio' });

      const deps = await enviar(client);

      expect(deps.chatService.validateSessionOwnership).toHaveBeenCalledWith(
        'tenant-mjv',
        'sess-1',
        'user-1'
      );
    });

    it('mjv-admin sem cliente selecionado: fica no tenant do token', async () => {
      comRole('mjv-admin');
      const client = makeClient();

      const deps = await enviar(client);

      expect(deps.chatService.validateSessionOwnership).toHaveBeenCalledWith(
        'tenant-mjv',
        'sess-1',
        'user-1'
      );
    });
  });

  describe('handleDisconnect', () => {
    it('limpa as chaves do Redis quando havia contexto', async () => {
      const { gateway, redis } = makeGateway();
      const client = makeClient();
      await gateway.handleConnection(client as never);
      vi.clearAllMocks();

      await gateway.handleDisconnect(client as never);

      expect(redis.del).toHaveBeenCalledWith('ws:conn:socket-1');
      expect(redis.srem).toHaveBeenCalledWith('ws:user:user-1:conns', 'socket-1');
      expect(redis.srem).toHaveBeenCalledWith('ws:workspace:ws-1:conns', 'socket-1');
    });

    it('sem contexto de usuário: não toca o Redis', async () => {
      const { gateway, redis } = makeGateway();
      const client = makeClient();

      await gateway.handleDisconnect(client as never);

      expect(redis.del).not.toHaveBeenCalled();
      expect(redis.srem).not.toHaveBeenCalled();
    });
  });

  describe('handleSend', () => {
    async function connected(deps = makeDeps()) {
      const g = makeGateway(deps);
      const client = makeClient();
      await g.gateway.handleConnection(client as never);
      return { ...g, client };
    }

    it('fluxo completo: persiste, emite chunks e fecha com chat:done', async () => {
      const deps = makeDeps();
      deps.chatResponse.execute.mockReturnValue(
        streamOf([
          { type: 'text', text: 'Olá' },
          { type: 'text', text: ', mundo' },
          { type: 'sources', sources: [{ id: 'doc-1' }] },
          { type: 'done', model: 'gpt-4o', totalTokens: 42 },
        ] as ChatResponseChunk[])
      );
      const { gateway, client, chatService } = await connected(deps);

      await gateway.handleSend(client as never, { sessionId: 'sess-1', content: 'oi' });

      const eventos = client.emitted.map((e: Emitido) => e.event);
      expect(eventos).toContain('chat:user_message');
      expect(eventos).toContain('chat:typing');
      expect(client.emitted.filter((e: Emitido) => e.event === 'chat:chunk')).toHaveLength(2);
      expect(eventos).toContain('chat:done');

      // O histórico enviado ao LLM descarta a última mensagem (a que acabou de chegar).
      expect(deps.chatResponse.execute).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: 'tenant-1',
          workspaceId: 'ws-1',
          query: 'oi',
          history: [
            { role: 'user', content: 'pergunta anterior' },
            { role: 'assistant', content: 'resposta anterior' },
          ],
        })
      );
      expect(chatService.persistAgentMessage).toHaveBeenCalledWith(
        'tenant-1',
        'sess-1',
        'user-1',
        'Olá, mundo',
        [{ id: 'doc-1' }],
        'gpt-4o',
        42
      );
    });

    it('acima de 10 mensagens no minuto: RATE_LIMITED e nada é persistido', async () => {
      const deps = makeDeps();
      deps.redis.incr.mockResolvedValue(11);
      const { gateway, client, chatService } = await connected(deps);

      await gateway.handleSend(client as never, { sessionId: 'sess-1', content: 'oi' });

      expect(client.emitted.at(-1)).toEqual({
        event: 'chat:error',
        payload: {
          sessionId: 'sess-1',
          code: 'RATE_LIMITED',
          message: 'Limite de 10 mensagens por minuto excedido',
        },
      });
      expect(chatService.persistUserMessage).not.toHaveBeenCalled();
    });

    it('sessão de outro usuário: SESSION_NOT_FOUND e nada é persistido', async () => {
      const deps = makeDeps();
      deps.chatService.validateSessionOwnership.mockRejectedValue(new Error('nao encontrada'));
      const { gateway, client, chatService } = await connected(deps);

      await gateway.handleSend(client as never, { sessionId: 'sess-alheia', content: 'oi' });

      expect(client.emitted.at(-1)).toEqual({
        event: 'chat:error',
        payload: {
          sessionId: 'sess-alheia',
          code: 'SESSION_NOT_FOUND',
          message: 'Sessão não encontrada',
        },
      });
      expect(chatService.persistUserMessage).not.toHaveBeenCalled();
    });

    it('SERVER_BUSY vira código próprio, e não INTERNAL_ERROR', async () => {
      const deps = makeDeps();
      deps.chatResponse.execute.mockImplementation(() => {
        throw new Error('SERVER_BUSY');
      });
      const { gateway, client } = await connected(deps);

      await gateway.handleSend(client as never, { sessionId: 'sess-1', content: 'oi' });

      expect(client.emitted.at(-1)).toEqual({
        event: 'chat:error',
        payload: { sessionId: 'sess-1', code: 'SERVER_BUSY', message: 'SERVER_BUSY' },
      });
    });

    it('qualquer outro erro vira INTERNAL_ERROR', async () => {
      const deps = makeDeps();
      deps.chatResponse.execute.mockImplementation(() => {
        throw new Error('conexao caiu');
      });
      const { gateway, client } = await connected(deps);

      await gateway.handleSend(client as never, { sessionId: 'sess-1', content: 'oi' });

      expect(client.emitted.at(-1)).toEqual({
        event: 'chat:error',
        payload: { sessionId: 'sess-1', code: 'INTERNAL_ERROR', message: 'conexao caiu' },
      });
    });

    it('stream sem texto: não persiste resposta do agente nem emite chat:done', async () => {
      const deps = makeDeps();
      deps.chatResponse.execute.mockReturnValue(
        streamOf([{ type: 'done', model: 'gpt-4o', totalTokens: 0 }] as ChatResponseChunk[])
      );
      const { gateway, client, chatService } = await connected(deps);

      await gateway.handleSend(client as never, { sessionId: 'sess-1', content: 'oi' });

      expect(chatService.persistAgentMessage).not.toHaveBeenCalled();
      expect(client.emitted.map((e: Emitido) => e.event)).not.toContain('chat:done');
    });
  });

  describe('handleCancel', () => {
    it('cancelar durante o stream interrompe a resposta e não persiste', async () => {
      const deps = makeDeps();
      const gatewayRef: { current?: ChatGateway } = {};
      const client = makeClient();

      // O cancelamento chega ENTRE dois chunks: o segundo não deve virar evento.
      deps.chatResponse.execute.mockImplementation(() =>
        (async function* () {
          yield { type: 'text', text: 'parcial' } as ChatResponseChunk;
          gatewayRef.current!.handleCancel(client as never, { sessionId: 'sess-1' });
          yield { type: 'text', text: 'nao deveria sair' } as ChatResponseChunk;
        })()
      );

      const { gateway, chatService } = makeGateway(deps);
      gatewayRef.current = gateway;
      await gateway.handleConnection(client as never);

      await gateway.handleSend(client as never, { sessionId: 'sess-1', content: 'oi' });

      expect(client.emitted.filter((e: Emitido) => e.event === 'chat:chunk')).toHaveLength(1);
      expect(chatService.persistAgentMessage).not.toHaveBeenCalled();
    });

    it('cancelar sessão sem stream ativo é no-op', async () => {
      const { gateway } = makeGateway();
      const client = makeClient();

      expect(() =>
        gateway.handleCancel(client as never, { sessionId: 'inexistente' })
      ).not.toThrow();
    });
  });
});
