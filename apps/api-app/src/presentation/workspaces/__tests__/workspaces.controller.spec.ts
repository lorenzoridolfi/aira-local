import type { ExecutionContext, INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { WorkspacesController } from '../workspaces.controller';
import {
  CreateWorkspaceUseCase,
  GetWorkspaceUseCase,
  ListWorkspacesUseCase,
  UpdateWorkspaceUseCase,
  DeleteWorkspaceUseCase,
} from '../../../application/workspace';
import { CustomerScopeGuard } from '../../../common/guards/customer-scope.guard';
import { GatewayContextGuard } from '../../../common/guards/gateway-context.guard';
import { env } from '../../../config/env';
import { WorkspaceValidationError, WorkspaceNotFoundError } from '../../../domain/errors/workspace-errors';

function mockRequest(body: unknown = {}): any {
  return { body };
}

describe('WorkspacesController', () => {
  let controller: WorkspacesController;
  let createUseCase: vi.Mocked<CreateWorkspaceUseCase>;
  let getUseCase: vi.Mocked<GetWorkspaceUseCase>;
  let listUseCase: vi.Mocked<ListWorkspacesUseCase>;
  let updateUseCase: vi.Mocked<UpdateWorkspaceUseCase>;
  let deleteUseCase: vi.Mocked<DeleteWorkspaceUseCase>;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      controllers: [WorkspacesController],
      providers: [
        { provide: CreateWorkspaceUseCase, useValue: { execute: vi.fn() } },
        { provide: GetWorkspaceUseCase, useValue: { execute: vi.fn() } },
        { provide: ListWorkspacesUseCase, useValue: { execute: vi.fn() } },
        { provide: UpdateWorkspaceUseCase, useValue: { execute: vi.fn() } },
        { provide: DeleteWorkspaceUseCase, useValue: { execute: vi.fn() } },
      ],
    }).compile();

    controller = module.get(WorkspacesController);
    createUseCase = module.get(CreateWorkspaceUseCase);
    getUseCase = module.get(GetWorkspaceUseCase);
    listUseCase = module.get(ListWorkspacesUseCase);
    updateUseCase = module.get(UpdateWorkspaceUseCase);
    deleteUseCase = module.get(DeleteWorkspaceUseCase);
  });

  describe('POST /workspaces', () => {
    it('deve criar workspace com dados válidos', async () => {
      const expected = { id: 'ws-1', name: 'WS', icon: null, color: null, context: null, createdAt: new Date() };
      createUseCase.execute.mockResolvedValue(expected);

      const result = await controller.create(mockRequest({ name: 'WS' }), 'tenant-001');

      expect(createUseCase.execute).toHaveBeenCalledWith({ tenantId: 'tenant-001', name: 'WS', icon: undefined, color: undefined, context: undefined });
      expect(result).toEqual(expected);
    });

    it('repassa o x-tenant-id recebido sem substituição (sem fallback de dev)', async () => {
      const expected = { id: 'ws-1', name: 'WS', icon: null, color: null, context: null, createdAt: new Date() };
      createUseCase.execute.mockResolvedValue(expected);

      const result = await controller.create(mockRequest({ name: 'WS' }), 'tenant-002');

      expect(createUseCase.execute).toHaveBeenCalledWith({ tenantId: 'tenant-002', name: 'WS', icon: undefined, color: undefined, context: undefined });
      expect(result).toEqual(expected);
    });

    it('deve lançar erro quando name ausente no body', async () => {
      await expect(controller.create(mockRequest({}), 'tenant-001'))
        .rejects.toThrow(WorkspaceValidationError);
    });
  });

  describe('GET /workspaces', () => {
    it('deve listar workspaces com paginação default', async () => {
      const expected = { data: [], total: 0, page: 1, limit: 20 };
      listUseCase.execute.mockResolvedValue(expected);

      const result = await controller.list('tenant-001', {});

      expect(listUseCase.execute).toHaveBeenCalledWith({ tenantId: 'tenant-001', page: 1, limit: 20 });
      expect(result).toEqual(expected);
    });

    it('deve rejeitar limit > 100', async () => {
      await expect(controller.list('tenant-001', { limit: '101' }))
        .rejects.toThrow(WorkspaceValidationError);
    });
  });

  describe('GET /workspaces/:id', () => {
    it('deve retornar workspace por id', async () => {
      const props = { id: 'ws-1', tenantId: 'tenant-001', name: 'WS', icon: null, color: null, context: null, createdAt: new Date(), updatedAt: new Date() };
      getUseCase.execute.mockResolvedValue(props);

      const result = await controller.get('ws-1', 'tenant-001');

      expect(getUseCase.execute).toHaveBeenCalledWith({ tenantId: 'tenant-001', workspaceId: 'ws-1' });
      expect(result).toEqual(props);
    });
  });

  describe('PUT /workspaces/:id', () => {
    it('deve atualizar workspace com todos os campos', async () => {
      const props = { id: 'ws-1', tenantId: 'tenant-001', name: 'Novo', icon: 'Rocket', color: '#ef4444', context: 'Contexto', createdAt: new Date(), updatedAt: new Date() };
      updateUseCase.execute.mockResolvedValue(props);

      const body = { name: 'Novo', icon: 'Rocket', color: '#ef4444', context: 'Contexto' };
      const result = await controller.update('ws-1', mockRequest(body), 'tenant-001');

      expect(updateUseCase.execute).toHaveBeenCalledWith({
        tenantId: 'tenant-001',
        workspaceId: 'ws-1',
        name: 'Novo',
        icon: 'Rocket',
        color: '#ef4444',
        context: 'Contexto',
      });
      expect(result).toEqual(props);
    });

    it('deve lançar erro quando name vazio', async () => {
      await expect(controller.update('ws-1', mockRequest({ name: '', icon: 'Box', color: '#6366f1', context: null }), 'tenant-001'))
        .rejects.toThrow(WorkspaceValidationError);
    });

    it('deve lançar erro quando color inválido', async () => {
      await expect(controller.update('ws-1', mockRequest({ name: 'X', icon: 'Box', color: 'invalid', context: null }), 'tenant-001'))
        .rejects.toThrow(WorkspaceValidationError);
    });
  });

  describe('DELETE /workspaces/:id', () => {
    it('deve deletar workspace existente', async () => {
      deleteUseCase.execute.mockResolvedValue(undefined);

      await controller.remove('ws-1', 'tenant-001');

      expect(deleteUseCase.execute).toHaveBeenCalledWith({ tenantId: 'tenant-001', workspaceId: 'ws-1' });
    });

    it('repassa o x-tenant-id recebido no delete sem substituição', async () => {
      deleteUseCase.execute.mockResolvedValue(undefined);

      await controller.remove('ws-1', 'tenant-002');

      expect(deleteUseCase.execute).toHaveBeenCalledWith({ tenantId: 'tenant-002', workspaceId: 'ws-1' });
    });
  });
});

// ---------------------------------------------------------------------------
// MTFG-04 — troca de cliente do mjv-admin.
//
// Os blocos acima chamam os métodos DIRETO, e por isso não exercitam nem o
// `@TenantId()` (decorator de parâmetro) nem o `@UseGuards`. O escopo por
// cliente só existe na composição dos dois, então aqui a requisição sobe pelo
// HTTP de verdade — com o `GatewayContextGuard` registrado como `APP_GUARD`,
// exatamente como no `app.module.ts`.
// ---------------------------------------------------------------------------
describe('WorkspacesController — escopo de cliente sobre HTTP', () => {
  const TENANT_DO_TOKEN = 'tenant-do-token';
  const CLIENTE = 'cliente-selecionado';

  let app: INestApplication;
  let listUseCase: { execute: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    listUseCase = {
      execute: vi.fn().mockResolvedValue({ data: [], total: 0, page: 1, limit: 20 }),
    };

    const module = await Test.createTestingModule({
      controllers: [WorkspacesController],
      providers: [
        { provide: CreateWorkspaceUseCase, useValue: { execute: vi.fn() } },
        { provide: GetWorkspaceUseCase, useValue: { execute: vi.fn() } },
        { provide: ListWorkspacesUseCase, useValue: listUseCase },
        { provide: UpdateWorkspaceUseCase, useValue: { execute: vi.fn() } },
        { provide: DeleteWorkspaceUseCase, useValue: { execute: vi.fn() } },
        { provide: APP_GUARD, useClass: GatewayContextGuard },
      ],
    }).compile();

    app = module.createNestApplication();
    app.useLogger(false);
    await app.init();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app?.close();
  });

  /** GET /workspaces com o contexto que o gateway propaga. */
  function listar(roles: string, customerId?: string) {
    const req = request(app.getHttpServer())
      .get('/workspaces')
      .set('x-gateway-token', env.GATEWAY_APP_TOKEN)
      .set('x-tenant-id', TENANT_DO_TOKEN)
      .set('x-app-roles', roles);
    return customerId ? req.set('x-customer-id', customerId) : req;
  }

  it('mjv-admin com x-customer-id: o use case recebe o CLIENTE selecionado', async () => {
    const res = await listar('mjv-admin', CLIENTE);

    expect(res.status).toBe(200);
    expect(listUseCase.execute).toHaveBeenCalledWith({ tenantId: CLIENTE, page: 1, limit: 20 });
  });

  it('mjv-member com x-customer-id: o use case recebe o x-tenant-id do token', async () => {
    const res = await listar('mjv-member', CLIENTE);

    expect(res.status).toBe(200);
    expect(listUseCase.execute).toHaveBeenCalledWith({
      tenantId: TENANT_DO_TOKEN,
      page: 1,
      limit: 20,
    });
  });

  it('sem x-customer-id: o mjv-admin segue no tenant do próprio token', async () => {
    const res = await listar('mjv-admin');

    expect(res.status).toBe(200);
    expect(listUseCase.execute).toHaveBeenCalledWith({
      tenantId: TENANT_DO_TOKEN,
      page: 1,
      limit: 20,
    });
  });

  // ORDEM: o `CustomerScopeGuard` lê `req.user.roles`, que só existe depois do
  // `GatewayContextGuard` (global) rodar. Invertida a ordem, o guard cairia no
  // fallback do header e o defeito passaria calado — daí travar a ordem aqui,
  // e não só o resultado.
  it('o CustomerScopeGuard roda DEPOIS do GatewayContextGuard (req.user já populado)', async () => {
    const original = CustomerScopeGuard.prototype.canActivate;
    let userNoMomentoDoScope: unknown;

    const scopeSpy = vi
      .spyOn(CustomerScopeGuard.prototype, 'canActivate')
      .mockImplementation(function (this: CustomerScopeGuard, context: ExecutionContext) {
        // Cópia rasa: o `req.user` é populado uma vez só, mas guardar a
        // referência deixaria o teste passar mesmo com a ordem invertida.
        const user = context.switchToHttp().getRequest<{ user?: object }>().user;
        userNoMomentoDoScope = user ? { ...user } : undefined;
        return original.call(this, context);
      });
    const gatewaySpy = vi.spyOn(GatewayContextGuard.prototype, 'canActivate');

    const res = await listar('mjv-admin', CLIENTE);

    expect(res.status).toBe(200);
    // `?? -1` só pra manter o tipo `number`: o `toBeGreaterThan(0)` logo abaixo
    // já reprova o caso em que o guard nem foi chamado.
    const ordemGateway = gatewaySpy.mock.invocationCallOrder.at(0) ?? -1;
    const ordemScope = scopeSpy.mock.invocationCallOrder.at(0) ?? -1;
    expect(ordemGateway).toBeGreaterThan(0);
    expect(ordemScope).toBeGreaterThan(ordemGateway);
    expect(userNoMomentoDoScope).toMatchObject({ roles: ['mjv-admin'] });
  });
});
