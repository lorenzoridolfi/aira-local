import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { WorkspaceDocumentsController } from '../workspace-documents.controller';
import { GatewayContextGuard } from '../../../common/guards/gateway-context.guard';
import { env } from '../../../config/env';
import {
  ListDocumentsUseCase,
  GetDocumentUseCase,
  RenameDocumentUseCase,
  DeleteDocumentUseCase,
  RetryIndexingUseCase,
} from '../../../application/document';
import { DocumentValidationError } from '../../../domain/errors';

// O que este controller decide, e portanto o que estes testes travam:
//  1. o tenant vem do header `x-tenant-id` e é repassado a TODO caso de uso — é a
//     fronteira de isolamento entre clientes;
//  2. a paginação da listagem tem default (page 1, limit 20) e teto (limit 100);
//  3. `retry` — e só ele — exige o header explicitamente.
//
// Chamada direta ao método, sem `supertest`: é o padrão da suíte unitária deste serviço
// (ver `admin/customers/__tests__/customers.controller.spec.ts`). Os guards de
// `@UseGuards` não rodam nesse caminho; a autorização de workspaces é verificada à parte.

// Test doubles: o `any` é deliberado. `vi.fn(async () => x)` infere assinatura VAZIA e
// tipar com a classe real obrigaria a implementar dependências que o teste não usa.
/* eslint-disable @typescript-eslint/no-explicit-any */

const TENANT = 'tenant-1';
const WORKSPACE = 'ws-1';

describe('WorkspaceDocumentsController', () => {
  let controller: WorkspaceDocumentsController;
  let listDocuments: any;
  let getDocument: any;
  let renameDocument: any;
  let deleteDocument: any;
  let retryIndexing: any;

  beforeEach(async () => {
    listDocuments = { execute: vi.fn().mockResolvedValue({ items: [], total: 0 }) };
    getDocument = { execute: vi.fn().mockResolvedValue(null) };
    renameDocument = { execute: vi.fn().mockResolvedValue(undefined) };
    deleteDocument = { execute: vi.fn().mockResolvedValue(undefined) };
    retryIndexing = { execute: vi.fn().mockResolvedValue(undefined) };

    const module = await Test.createTestingModule({
      controllers: [WorkspaceDocumentsController],
      providers: [
        { provide: ListDocumentsUseCase, useValue: listDocuments },
        { provide: GetDocumentUseCase, useValue: getDocument },
        { provide: RenameDocumentUseCase, useValue: renameDocument },
        { provide: DeleteDocumentUseCase, useValue: deleteDocument },
        { provide: RetryIndexingUseCase, useValue: retryIndexing },
      ],
    }).compile();

    controller = module.get(WorkspaceDocumentsController);
  });

  describe('list', () => {
    it('aplica os defaults de paginação quando a query vem vazia', async () => {
      await controller.list(WORKSPACE, TENANT, {});

      expect(listDocuments.execute).toHaveBeenCalledWith({
        tenantId: TENANT,
        workspaceId: WORKSPACE,
        page: 1,
        limit: 20,
      });
    });

    it('coage page e limit de string para número', async () => {
      await controller.list(WORKSPACE, TENANT, { page: '3', limit: '50' });

      expect(listDocuments.execute).toHaveBeenCalledWith(
        expect.objectContaining({ page: 3, limit: 50 })
      );
    });

    it('devolve o resultado do caso de uso sem reembrulhar', async () => {
      const pagina = { items: [{ id: 'doc-1' }], total: 1 };
      listDocuments.execute.mockResolvedValue(pagina);

      await expect(controller.list(WORKSPACE, TENANT, {})).resolves.toBe(pagina);
    });

    it('rejeita limit acima do teto de 100 sem chamar o caso de uso', async () => {
      await expect(controller.list(WORKSPACE, TENANT, { limit: '101' })).rejects.toBeInstanceOf(
        DocumentValidationError
      );
      expect(listDocuments.execute).not.toHaveBeenCalled();
    });

    it('rejeita page zero', async () => {
      await expect(controller.list(WORKSPACE, TENANT, { page: '0' })).rejects.toBeInstanceOf(
        DocumentValidationError
      );
    });

    it('rejeita page não numérico', async () => {
      await expect(controller.list(WORKSPACE, TENANT, { page: 'abc' })).rejects.toBeInstanceOf(
        DocumentValidationError
      );
    });

    it('repassa o tenant do header, não um valor fixo', async () => {
      await controller.list(WORKSPACE, 'outro-tenant', {});

      expect(listDocuments.execute).toHaveBeenCalledWith(
        expect.objectContaining({ tenantId: 'outro-tenant' })
      );
    });
  });

  describe('get', () => {
    it('combina o id da rota com o tenant do header', async () => {
      const doc = { id: 'doc-1', title: 'Contrato' };
      getDocument.execute.mockResolvedValue(doc);

      const resultado = await controller.get('doc-1', TENANT);

      expect(getDocument.execute).toHaveBeenCalledWith({
        tenantId: TENANT,
        documentId: 'doc-1',
      });
      expect(resultado).toBe(doc);
    });

    it('propaga a falha do caso de uso (documento de outro tenant vira erro dele)', async () => {
      getDocument.execute.mockRejectedValue(new Error('Documento não encontrado'));

      await expect(controller.get('doc-1', TENANT)).rejects.toThrow('Documento não encontrado');
    });
  });

  describe('rename', () => {
    it('repassa título validado e devolve o par id/título', async () => {
      const resultado = await controller.rename(
        'doc-1',
        { body: { title: 'Novo título' } } as any,
        TENANT
      );

      expect(renameDocument.execute).toHaveBeenCalledWith({
        tenantId: TENANT,
        documentId: 'doc-1',
        title: 'Novo título',
      });
      expect(resultado).toEqual({ id: 'doc-1', title: 'Novo título' });
    });

    it('rejeita título vazio sem chamar o caso de uso', async () => {
      await expect(
        controller.rename('doc-1', { body: { title: '' } } as any, TENANT)
      ).rejects.toBeInstanceOf(DocumentValidationError);
      expect(renameDocument.execute).not.toHaveBeenCalled();
    });

    it('rejeita título acima de 255 caracteres', async () => {
      await expect(
        controller.rename('doc-1', { body: { title: 'a'.repeat(256) } } as any, TENANT)
      ).rejects.toBeInstanceOf(DocumentValidationError);
    });

    it('rejeita corpo sem title', async () => {
      await expect(controller.rename('doc-1', { body: {} } as any, TENANT)).rejects.toBeInstanceOf(
        DocumentValidationError
      );
    });
  });

  describe('retry', () => {
    it('encaminha workspace, documento e tenant', async () => {
      await controller.retry(WORKSPACE, 'doc-1', TENANT);

      expect(retryIndexing.execute).toHaveBeenCalledWith({
        tenantId: TENANT,
        workspaceId: WORKSPACE,
        documentId: 'doc-1',
      });
    });

    it('exige x-tenant-id: header vazio vira DocumentValidationError', async () => {
      await expect(controller.retry(WORKSPACE, 'doc-1', '')).rejects.toThrow(
        'header x-tenant-id ausente'
      );
      expect(retryIndexing.execute).not.toHaveBeenCalled();
    });

    it('exige x-tenant-id: header ausente vira DocumentValidationError', async () => {
      await expect(
        controller.retry(WORKSPACE, 'doc-1', undefined as unknown as string)
      ).rejects.toBeInstanceOf(DocumentValidationError);
      expect(retryIndexing.execute).not.toHaveBeenCalled();
    });

    it('não devolve corpo (202 sem payload)', async () => {
      await expect(controller.retry(WORKSPACE, 'doc-1', TENANT)).resolves.toBeUndefined();
    });
  });

  describe('remove', () => {
    it('combina o id da rota com o tenant do header', async () => {
      await controller.remove('doc-1', TENANT);

      expect(deleteDocument.execute).toHaveBeenCalledWith({
        tenantId: TENANT,
        documentId: 'doc-1',
      });
    });

    it('não devolve corpo (204)', async () => {
      await expect(controller.remove('doc-1', TENANT)).resolves.toBeUndefined();
    });

    it('propaga a falha do caso de uso', async () => {
      deleteDocument.execute.mockRejectedValue(new Error('documento em indexação'));

      await expect(controller.remove('doc-1', TENANT)).rejects.toThrow('documento em indexação');
    });
  });
});

// MTFG-04 — a troca de cliente do mjv-admin só existe na composição do
// `CustomerScopeGuard` com o `@TenantId()`, e nenhum dos dois roda na chamada
// direta ao método. Por isso este bloco sobe o HTTP, com o `GatewayContextGuard`
// registrado como `APP_GUARD` igual ao `app.module.ts`.
describe('WorkspaceDocumentsController — escopo de cliente sobre HTTP', () => {
  const TENANT_DO_TOKEN = 'tenant-do-token';
  const CLIENTE = 'cliente-selecionado';

  let app: INestApplication;
  let listDocuments: any;

  beforeEach(async () => {
    listDocuments = { execute: vi.fn().mockResolvedValue({ items: [], total: 0 }) };

    const module = await Test.createTestingModule({
      controllers: [WorkspaceDocumentsController],
      providers: [
        { provide: ListDocumentsUseCase, useValue: listDocuments },
        { provide: GetDocumentUseCase, useValue: { execute: vi.fn() } },
        { provide: RenameDocumentUseCase, useValue: { execute: vi.fn() } },
        { provide: DeleteDocumentUseCase, useValue: { execute: vi.fn() } },
        { provide: RetryIndexingUseCase, useValue: { execute: vi.fn() } },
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

  function listar(roles: string) {
    return request(app.getHttpServer())
      .get(`/workspaces/${WORKSPACE}/documents`)
      .set('x-gateway-token', env.GATEWAY_APP_TOKEN)
      .set('x-tenant-id', TENANT_DO_TOKEN)
      .set('x-app-roles', roles)
      .set('x-customer-id', CLIENTE);
  }

  it('mjv-admin com x-customer-id: o use case recebe o CLIENTE selecionado', async () => {
    const res = await listar('mjv-admin');

    expect(res.status).toBe(200);
    expect(listDocuments.execute).toHaveBeenCalledWith({
      tenantId: CLIENTE,
      workspaceId: WORKSPACE,
      page: 1,
      limit: 20,
    });
  });

  it('customer-admin com x-customer-id: o use case recebe o x-tenant-id do token', async () => {
    const res = await listar('customer-admin');

    expect(res.status).toBe(200);
    expect(listDocuments.execute).toHaveBeenCalledWith({
      tenantId: TENANT_DO_TOKEN,
      workspaceId: WORKSPACE,
      page: 1,
      limit: 20,
    });
  });
});
