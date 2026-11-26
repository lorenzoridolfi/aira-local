import { Test } from '@nestjs/testing';
import { type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { UploadsController } from '../uploads.controller';
import {
  InitiateUploadUseCase,
  UploadPartUseCase,
  CompleteUploadUseCase,
  AbortUploadUseCase,
  GetUploadStatusUseCase,
  STORAGE_PORT,
} from '../../../application/upload';
import { CreateDocumentUseCase } from '../../../application/document';
import { UPLOAD_REPOSITORY } from '../../../domain/upload';
import { DOCUMENT_REPOSITORY } from '../../../domain/document';
import { Workspace, WORKSPACE_REPOSITORY } from '../../../domain/workspace';
import { InMemoryWorkspaceRepository } from '../../../infrastructure/persistence/__tests__/in-memory-workspace.repository';
import { InMemoryUploadRepository } from '../../../infrastructure/persistence/__tests__/in-memory-upload.repository';
import { InMemoryDocumentRepository } from '../../../infrastructure/persistence/__tests__/in-memory-document.repository';
import { FakeStoragePort } from '../../../application/upload/__tests__/fake-storage.port';
import { FakeQueuePort } from '../../../application/upload/__tests__/fake-queue.port';
import { QUEUE_PORT } from '../../../application/ports/queue.port';
import { INDEXING_SIGNAL_PORT } from '../../../application/ports/indexing-signal.port';
import { PipelineDispatcherService } from '../../../application/document/pipeline-dispatcher.service';
import { DomainExceptionFilter } from '../../filters/domain-exception.filter';

// ⚠️ POR QUE ESTE ARQUIVO É METADE HTTP E METADE CHAMADA DIRETA.
//
// Os testes de parte/complete/status trafegavam 5 MiB por requisição pelo `supertest`.
// Isolado o arquivo passa em ~2,7 s; na execução completa (129 arquivos, cobertura v8 +
// transform swc) os SETE que mandam buffer estouravam os 30 s de timeout — medido, e o
// efeito colateral era `uploads.controller.ts` aparecer a 40% no painel do Sonar como se
// faltasse teste. Falta não havia; faltava tempo.
//
// A conversão preserva o que cada teste afirmava. O que a chamada direta NÃO exercita é a
// tradução erro de domínio → status HTTP, então ela virou asserção explícita sobre o
// `httpStatus` do erro — que é exatamente o que o `DomainExceptionFilter` lê (ele tem
// spec própria em `filters/domain-exception.filter.spec.ts`). Na prática a prova ficou
// mais direta: antes o 404 vinha por dedução da resposta; agora é o contrato do erro.
//
// Os quatro testes de `POST /uploads` seguem por HTTP de propósito — são JSON pequeno,
// custam milissegundos, e são o que sobra provando a pilha real (roteamento, `@HttpCode`
// e o filtro montado). Sem eles nenhum teste unitário deste serviço tocaria a via HTTP.

describe('UploadsController', () => {
  let app: INestApplication;
  let controller: UploadsController;
  let repo: InMemoryUploadRepository;
  let docRepo: InMemoryDocumentRepository;
  let storage: FakeStoragePort;

  const TENANT = 'tenant-001';
  const CUSTOMER = 'tenant-customer';
  const WORKSPACE = '00000000-0000-0000-0000-000000000001';
  const CUSTOMER_WORKSPACE = '00000000-0000-0000-0000-000000000002';
  const DEZ_MB = 10 * 1024 * 1024;
  const CINCO_MB = 5 * 1024 * 1024;

  /** Corpo cru de uma parte: o handler consome `req` como stream assíncrono. */
  function corpoBinario(tamanho = CINCO_MB) {
    const buffer = Buffer.alloc(tamanho);
    return {
      async *[Symbol.asyncIterator]() {
        yield buffer;
      },
    } as never;
  }

  function corpoJson(body: unknown) {
    return { body } as never;
  }

  async function iniciarUpload() {
    return controller.initiate(
      corpoJson({
        workspaceId: WORKSPACE,
        fileName: 'doc.pdf',
        mimeType: 'application/pdf',
        fileSize: DEZ_MB,
      }),
      TENANT
    );
  }

  beforeAll(async () => {
    repo = new InMemoryUploadRepository();
    docRepo = new InMemoryDocumentRepository();
    storage = new FakeStoragePort();
    const workspaces = new InMemoryWorkspaceRepository();
    await workspaces.create(Workspace.create({ id: WORKSPACE, tenantId: TENANT, name: 'WS' }));
    await workspaces.create(
      Workspace.create({ id: CUSTOMER_WORKSPACE, tenantId: CUSTOMER, name: 'WS cliente' })
    );

    const module = await Test.createTestingModule({
      controllers: [UploadsController],
      providers: [
        InitiateUploadUseCase,
        UploadPartUseCase,
        CompleteUploadUseCase,
        AbortUploadUseCase,
        GetUploadStatusUseCase,
        CreateDocumentUseCase,
        { provide: UPLOAD_REPOSITORY, useValue: repo },
        { provide: DOCUMENT_REPOSITORY, useValue: docRepo },
        { provide: WORKSPACE_REPOSITORY, useValue: workspaces },
        { provide: STORAGE_PORT, useValue: storage },
        { provide: QUEUE_PORT, useValue: new FakeQueuePort() },
        { provide: INDEXING_SIGNAL_PORT, useValue: { notifyWork: () => {} } },
        { provide: PipelineDispatcherService, useValue: { dispatch: () => {} } },
      ],
    }).compile();

    controller = module.get(UploadsController);

    app = module.createNestApplication();
    app.useGlobalFilters(new DomainExceptionFilter());
    // O RolesGuard do controller lê req.user.roles (populado em prod pelo
    // GatewayContextGuard global). Este teste isola o controller, então injeta o
    // contexto de roles direto — o foco aqui é o comportamento de upload. O header
    // `x-test-roles` restringe as roles de uma requisição (troca de cliente).
    app.use(
      (
        req: { user?: unknown; headers: Record<string, string | undefined> },
        _res: unknown,
        next: () => void
      ) => {
        const roles = req.headers['x-test-roles']?.split(',') ?? [
          'mjv-admin',
          'mjv-member',
          'customer-admin',
          'customer-member',
        ];
        req.user = { roles };
        next();
      }
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    repo.uploads.length = 0;
    docRepo.documents.length = 0;
    storage.calls.length = 0;
  });

  describe('POST /uploads (via HTTP)', () => {
    it('deve retornar 201 com uploadId para input válido', async () => {
      const res = await request(app.getHttpServer())
        .post('/uploads')
        .set('x-tenant-id', TENANT)
        .send({
          workspaceId: WORKSPACE,
          fileName: 'doc.pdf',
          mimeType: 'application/pdf',
          fileSize: DEZ_MB,
        })
        .expect(201);

      expect(res.body.uploadId).toBeDefined();
      expect(res.body.totalParts).toBe(2);
      expect(res.body.s3Key).toContain(TENANT);
    });

    it('mjv-admin com x-customer-id grava o upload no cliente selecionado', async () => {
      const res = await request(app.getHttpServer())
        .post('/uploads')
        .set('x-tenant-id', TENANT)
        .set('x-test-roles', 'mjv-admin')
        .set('x-customer-id', CUSTOMER)
        .send({
          workspaceId: CUSTOMER_WORKSPACE,
          fileName: 'doc.pdf',
          mimeType: 'application/pdf',
          fileSize: DEZ_MB,
        })
        .expect(201);

      expect(res.body.s3Key).toContain(CUSTOMER);
      expect(repo.uploads[0]!.tenantId).toBe(CUSTOMER);
    });

    it('quem não é mjv-admin não troca de cliente pelo x-customer-id', async () => {
      // Segue no tenant do token, onde o espaço do cliente não existe: 404.
      await request(app.getHttpServer())
        .post('/uploads')
        .set('x-tenant-id', TENANT)
        .set('x-test-roles', 'customer-admin')
        .set('x-customer-id', CUSTOMER)
        .send({
          workspaceId: CUSTOMER_WORKSPACE,
          fileName: 'doc.pdf',
          mimeType: 'application/pdf',
          fileSize: DEZ_MB,
        })
        .expect(404);

      expect(repo.uploads).toHaveLength(0);
    });

    it('deve retornar 422 para MIME inválido', async () => {
      const res = await request(app.getHttpServer())
        .post('/uploads')
        .set('x-tenant-id', TENANT)
        .send({
          workspaceId: WORKSPACE,
          fileName: 'file.exe',
          mimeType: 'application/x-msdownload',
          fileSize: 1024,
        })
        .expect(422);

      expect(res.body.code).toBe('UPLOAD_VALIDATION_ERROR');
    });

    it('deve retornar 422 para fileSize > 500 MB', async () => {
      await request(app.getHttpServer())
        .post('/uploads')
        .set('x-tenant-id', TENANT)
        .send({
          workspaceId: WORKSPACE,
          fileName: 'big.pdf',
          mimeType: 'application/pdf',
          fileSize: 501 * 1024 * 1024,
        })
        .expect(422);
    });

    it('deve retornar 422 sem header x-tenant-id', async () => {
      await request(app.getHttpServer())
        .post('/uploads')
        .send({
          workspaceId: WORKSPACE,
          fileName: 'doc.pdf',
          mimeType: 'application/pdf',
          fileSize: 1024,
        })
        .expect(422);
    });
  });

  describe('PUT :uploadId/parts/:partNumber', () => {
    it('deve devolver etag para part válido', async () => {
      const { uploadId } = await iniciarUpload();

      const res = await controller.part(uploadId, '1', TENANT, corpoBinario());

      expect(res.partNumber).toBe(1);
      expect(res.etag).toBeDefined();
    });

    it('deve falhar com 404 para upload inexistente', async () => {
      await expect(
        controller.part('nonexistent', '1', TENANT, corpoBinario())
      ).rejects.toMatchObject({ httpStatus: 404, code: 'UPLOAD_NOT_FOUND' });
    });

    it('deve recusar partNumber não numérico antes de ler o corpo', async () => {
      const { uploadId } = await iniciarUpload();

      await expect(controller.part(uploadId, 'abc', TENANT, corpoBinario())).rejects.toMatchObject({
        httpStatus: 422,
        code: 'UPLOAD_VALIDATION_ERROR',
      });
    });

    it('deve exigir o header x-tenant-id', async () => {
      const { uploadId } = await iniciarUpload();

      await expect(controller.part(uploadId, '1', '', corpoBinario())).rejects.toMatchObject({
        httpStatus: 422,
        message: 'header x-tenant-id ausente',
      });
    });
  });

  describe('POST :uploadId/complete', () => {
    it('deve concluir quando todas as parts foram enviadas', async () => {
      const { uploadId } = await iniciarUpload();
      const part1 = await controller.part(uploadId, '1', TENANT, corpoBinario());
      const part2 = await controller.part(uploadId, '2', TENANT, corpoBinario());

      const res = await controller.complete(
        uploadId,
        TENANT,
        corpoJson({
          parts: [
            { partNumber: 1, etag: part1.etag },
            { partNumber: 2, etag: part2.etag },
          ],
        })
      );

      expect(res.etag).toBe('final-etag-abc');
      expect(res.uploadId).toBe(uploadId);
    });

    it('deve falhar com 422 quando faltam parts', async () => {
      const { uploadId } = await iniciarUpload();
      await controller.part(uploadId, '1', TENANT, corpoBinario());

      await expect(
        controller.complete(
          uploadId,
          TENANT,
          corpoJson({ parts: [{ partNumber: 1, etag: 'any' }] })
        )
      ).rejects.toMatchObject({ httpStatus: 422 });
    });

    it('deve recusar corpo sem a lista de parts', async () => {
      const { uploadId } = await iniciarUpload();

      await expect(controller.complete(uploadId, TENANT, corpoJson({}))).rejects.toMatchObject({
        httpStatus: 422,
        code: 'UPLOAD_VALIDATION_ERROR',
      });
    });
  });

  describe('DELETE :uploadId', () => {
    it('deve abortar o upload e não devolver corpo', async () => {
      const { uploadId } = await iniciarUpload();

      await expect(controller.abort(uploadId, TENANT)).resolves.toBeUndefined();
      expect(repo.uploads[0]!.status).toBe('ABORTED');
    });

    it('deve falhar com 404 ao abortar upload de outro tenant', async () => {
      const { uploadId } = await iniciarUpload();

      await expect(controller.abort(uploadId, 'tenant-OTHER')).rejects.toMatchObject({
        httpStatus: 404,
      });
    });
  });

  describe('GET :uploadId', () => {
    it('deve devolver status e parts enviadas', async () => {
      const { uploadId } = await iniciarUpload();
      await controller.part(uploadId, '1', TENANT, corpoBinario());

      const res = await controller.status(uploadId, TENANT);

      expect(res.status).toBe('IN_PROGRESS');
      expect(res.uploadedParts).toEqual([1]);
      expect(res.totalParts).toBe(2);
    });

    it('deve falhar com 404 para upload de outro tenant', async () => {
      // Isolamento entre clientes: o id existe, o tenant é outro, e a resposta tem de ser
      // 404 — não 403 — para não confirmar a existência do recurso.
      const { uploadId } = await iniciarUpload();

      await expect(controller.status(uploadId, 'tenant-OTHER')).rejects.toMatchObject({
        httpStatus: 404,
        code: 'UPLOAD_NOT_FOUND',
      });
    });
  });

  describe('status HTTP declarados nas rotas', () => {
    // A chamada direta não passa pelo `@HttpCode`, então o código declarado é conferido
    // pelos metadados. Sem isto, trocar o 204 do abort por 200 não quebraria nada aqui.
    it.each([
      ['initiate', 201],
      ['part', 200],
      ['complete', 200],
      ['abort', 204],
      ['status', 200],
    ])('%s responde %i', (metodo, esperado) => {
      const proto = UploadsController.prototype as unknown as Record<string, object>;
      expect(Reflect.getMetadata('__httpCode__', proto[metodo]!)).toBe(esperado);
    });
  });
});
