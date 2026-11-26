import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { ChatController } from '../chat.controller';
import { ChatService } from '../../../application/chat/chat.service';
import { GatewayContextGuard } from '../../../common/guards/gateway-context.guard';
import { env } from '../../../config/env';

// O ChatController é fino de propósito: toda a regra vive no ChatService. O que ele
// decide — e o que estes testes travam — é a MONTAGEM da chamada: quais headers viram
// quais argumentos posicionais, e o que a validação de query/corpo deixa passar.
//
// ⚠️ Os três handlers validam de formas diferentes, e a diferença é intencional:
//   - `createSession` usa `safeParse` e IGNORA corpo inválido (o nome é opcional);
//   - `renameSession` e `listMessages` usam `parse` e LANÇAM ZodError.
// Há teste para cada um dos dois comportamentos, senão uma uniformização acidental
// passaria despercebida.

// Test doubles: o `any` é deliberado. `vi.fn(async () => x)` infere assinatura VAZIA e
// tipar com a classe real obrigaria a implementar dependências que o teste não usa.
/* eslint-disable @typescript-eslint/no-explicit-any */

const WS = 'ws-1';
const TENANT = 'tenant-1';
const USER = 'user-sub-1';
const SESSION = 'a3f1c2d4-5b6e-4f70-8a91-2c3d4e5f6071';

describe('ChatController', () => {
  let controller: ChatController;
  let chatService: any;

  beforeEach(async () => {
    chatService = {
      listSessions: vi.fn().mockResolvedValue([]),
      createSession: vi.fn().mockResolvedValue({ id: SESSION }),
      renameSession: vi.fn().mockResolvedValue({ id: SESSION }),
      deleteSession: vi.fn().mockResolvedValue(undefined),
      listMessages: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    };

    const module = await Test.createTestingModule({
      controllers: [ChatController],
      providers: [{ provide: ChatService, useValue: chatService }],
    }).compile();

    controller = module.get(ChatController);
  });

  describe('listSessions', () => {
    it('passa tenant, workspace e usuário nessa ordem', async () => {
      await controller.listSessions(WS, TENANT, USER);

      expect(chatService.listSessions).toHaveBeenCalledWith(TENANT, WS, USER);
    });

    it('devolve o que o serviço retorna', async () => {
      const sessoes = [{ id: SESSION, name: 'Sessão 1' }];
      chatService.listSessions.mockResolvedValue(sessoes);

      await expect(controller.listSessions(WS, TENANT, USER)).resolves.toBe(sessoes);
    });
  });

  describe('createSession', () => {
    it('repassa o nome quando o corpo é válido', async () => {
      await controller.createSession(WS, TENANT, USER, { body: { name: 'Pesquisa' } } as any);

      expect(chatService.createSession).toHaveBeenCalledWith(TENANT, WS, USER, 'Pesquisa');
    });

    it('passa nome undefined quando o corpo vem vazio', async () => {
      await controller.createSession(WS, TENANT, USER, { body: {} } as any);

      expect(chatService.createSession).toHaveBeenCalledWith(TENANT, WS, USER, undefined);
    });

    it('IGNORA corpo inválido em vez de lançar — o nome é opcional', async () => {
      // `safeParse` sem checagem de sucesso: nome acima de 255 não derruba a criação,
      // ela só perde o nome. Se alguém trocar por `parse`, este teste fica vermelho.
      await controller.createSession(WS, TENANT, USER, {
        body: { name: 'a'.repeat(256) },
      } as any);

      expect(chatService.createSession).toHaveBeenCalledWith(TENANT, WS, USER, undefined);
    });

    it('devolve a sessão criada', async () => {
      const criada = { id: SESSION, name: 'Pesquisa' };
      chatService.createSession.mockResolvedValue(criada);

      await expect(controller.createSession(WS, TENANT, USER, { body: {} } as any)).resolves.toBe(
        criada
      );
    });
  });

  describe('renameSession', () => {
    it('passa tenant, id da sessão, usuário e nome', async () => {
      await controller.renameSession(SESSION, TENANT, USER, {
        body: { name: 'Novo nome' },
      } as any);

      expect(chatService.renameSession).toHaveBeenCalledWith(TENANT, SESSION, USER, 'Novo nome');
    });

    it('LANÇA quando o nome é vazio — aqui a validação é obrigatória', async () => {
      await expect(
        controller.renameSession(SESSION, TENANT, USER, { body: { name: '' } } as any)
      ).rejects.toThrow();
      expect(chatService.renameSession).not.toHaveBeenCalled();
    });

    it('lança quando o corpo não traz name', async () => {
      await expect(
        controller.renameSession(SESSION, TENANT, USER, { body: {} } as any)
      ).rejects.toThrow();
      expect(chatService.renameSession).not.toHaveBeenCalled();
    });
  });

  describe('deleteSession', () => {
    it('passa tenant, id da sessão e usuário', async () => {
      await controller.deleteSession(SESSION, TENANT, USER);

      expect(chatService.deleteSession).toHaveBeenCalledWith(TENANT, SESSION, USER);
    });

    it('não devolve corpo (204)', async () => {
      await expect(controller.deleteSession(SESSION, TENANT, USER)).resolves.toBeUndefined();
    });
  });

  describe('listMessages', () => {
    it('aplica o limit default de 50 e cursor undefined', async () => {
      await controller.listMessages(SESSION, TENANT, USER, {});

      expect(chatService.listMessages).toHaveBeenCalledWith(TENANT, SESSION, USER, undefined, 50);
    });

    it('coage limit de string para número e repassa o cursor', async () => {
      await controller.listMessages(SESSION, TENANT, USER, {
        cursor: SESSION,
        limit: '10',
      });

      expect(chatService.listMessages).toHaveBeenCalledWith(TENANT, SESSION, USER, SESSION, 10);
    });

    it('lança quando o cursor não é um uuid', async () => {
      await expect(
        controller.listMessages(SESSION, TENANT, USER, { cursor: 'nao-e-uuid' })
      ).rejects.toThrow();
      expect(chatService.listMessages).not.toHaveBeenCalled();
    });

    it('lança quando o limit passa do teto de 100', async () => {
      await expect(
        controller.listMessages(SESSION, TENANT, USER, { limit: '101' })
      ).rejects.toThrow();
      expect(chatService.listMessages).not.toHaveBeenCalled();
    });

    it('devolve a página do serviço', async () => {
      const pagina = { items: [{ id: 'm-1' }], nextCursor: null };
      chatService.listMessages.mockResolvedValue(pagina);

      await expect(controller.listMessages(SESSION, TENANT, USER, {})).resolves.toBe(pagina);
    });
  });
});

// MTFG-04 — a troca de cliente do mjv-admin depende do `CustomerScopeGuard` e do
// `@TenantId()`, e nenhum dos dois roda na chamada direta ao método. Este bloco
// sobe o HTTP com o `GatewayContextGuard` como `APP_GUARD`, igual ao `app.module.ts`.
describe('ChatController — escopo de cliente sobre HTTP', () => {
  const TENANT_DO_TOKEN = 'tenant-do-token';
  const CLIENTE = 'cliente-selecionado';

  let app: INestApplication;
  let chatService: any;

  beforeEach(async () => {
    chatService = { listSessions: vi.fn().mockResolvedValue([]) };

    const module = await Test.createTestingModule({
      controllers: [ChatController],
      providers: [
        { provide: ChatService, useValue: chatService },
        { provide: APP_GUARD, useClass: GatewayContextGuard },
      ],
    }).compile();

    app = module.createNestApplication();
    app.useLogger(false);
    await app.init();
  });

  afterEach(async () => {
    await app?.close();
  });

  function listarSessoes(roles: string) {
    return request(app.getHttpServer())
      .get(`/workspaces/${WS}/chat/sessions`)
      .set('x-gateway-token', env.GATEWAY_APP_TOKEN)
      .set('x-tenant-id', TENANT_DO_TOKEN)
      .set('x-app-roles', roles)
      .set('x-user-sub', USER)
      .set('x-customer-id', CLIENTE);
  }

  it('mjv-admin com x-customer-id: o serviço recebe o CLIENTE selecionado', async () => {
    const res = await listarSessoes('mjv-admin');

    expect(res.status).toBe(200);
    expect(chatService.listSessions).toHaveBeenCalledWith(CLIENTE, WS, USER);
  });

  it('customer-member com x-customer-id: o serviço recebe o x-tenant-id do token', async () => {
    const res = await listarSessoes('customer-member');

    expect(res.status).toBe(200);
    expect(chatService.listSessions).toHaveBeenCalledWith(TENANT_DO_TOKEN, WS, USER);
  });
});
