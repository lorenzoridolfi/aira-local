import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PrismaDocumentRepository } from '../prisma-document.repository';
import type { PrismaService } from '../../prisma/prisma.service';
import { Document } from '../../../domain/document';

// O valor deste teste não é "cobrir o Prisma" — é travar as duas coisas que só existem
// aqui e que nenhum outro teste vê:
//
//  1. o **soft delete**: toda leitura tem de filtrar `deletedAt: null`. Sem isso um
//     documento excluído reaparece na listagem e no download;
//  2. a **fronteira bigint↔number** do `fileSize`. O Prisma devolve `bigint` e o domínio
//     trabalha com `number`; o mapeamento nos dois sentidos é feito à mão neste arquivo.
//
// Padrão da casa: `PrismaService` é um objeto literal com os métodos usados
// (ver `prisma-customer.repository.spec.ts`), não um mock do cliente inteiro.

const now = new Date('2026-01-01T00:00:00Z');

function makeRow(over: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'doc-1',
    tenantId: 'tenant-1',
    workspaceId: 'ws-1',
    uploadId: 'up-1',
    title: 'Contrato',
    fileName: 'contrato.pdf',
    mimeType: 'application/pdf',
    fileSize: BigInt(2048),
    s3Bucket: 'bucket-1',
    s3Key: 'tenant-1/doc-1.pdf',
    s3Etag: 'etag-1',
    indexingStatus: 'INDEXED',
    metadata: { paginas: 3 },
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ...over,
  };
}

function makeDocument() {
  return Document.reconstitute({
    id: 'doc-1',
    tenantId: 'tenant-1',
    workspaceId: 'ws-1',
    uploadId: 'up-1',
    title: 'Contrato',
    fileName: 'contrato.pdf',
    mimeType: 'application/pdf',
    fileSize: 2048,
    s3Bucket: 'bucket-1',
    s3Key: 'tenant-1/doc-1.pdf',
    s3Etag: 'etag-1',
    indexingStatus: 'INDEXED',
    metadata: { paginas: 3 },
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  } as never);
}

describe('PrismaDocumentRepository', () => {
  let create: ReturnType<typeof vi.fn>;
  let findFirst: ReturnType<typeof vi.fn>;
  let findMany: ReturnType<typeof vi.fn>;
  let count: ReturnType<typeof vi.fn>;
  let update: ReturnType<typeof vi.fn>;
  let deleteMany: ReturnType<typeof vi.fn>;
  let prisma: PrismaService;
  let repo: PrismaDocumentRepository;

  beforeEach(() => {
    create = vi.fn().mockResolvedValue({});
    findFirst = vi.fn().mockResolvedValue(null);
    findMany = vi.fn().mockResolvedValue([]);
    count = vi.fn().mockResolvedValue(0);
    update = vi.fn().mockResolvedValue({});
    deleteMany = vi.fn().mockResolvedValue({ count: 1 });
    prisma = {
      document: { create, findFirst, findMany, count, update, deleteMany },
    } as unknown as PrismaService;
    repo = new PrismaDocumentRepository(prisma);
  });

  describe('create', () => {
    it('converte fileSize de number para BigInt antes de gravar', async () => {
      await repo.create(makeDocument());

      expect(create).toHaveBeenCalledTimes(1);
      expect(create.mock.calls[0]![0].data.fileSize).toBe(BigInt(2048));
    });

    it('grava todos os campos de identidade e de storage', async () => {
      await repo.create(makeDocument());

      expect(create.mock.calls[0]![0].data).toMatchObject({
        id: 'doc-1',
        tenantId: 'tenant-1',
        workspaceId: 'ws-1',
        uploadId: 'up-1',
        s3Bucket: 'bucket-1',
        s3Key: 'tenant-1/doc-1.pdf',
        s3Etag: 'etag-1',
        indexingStatus: 'INDEXED',
      });
    });

    it('manda metadata undefined quando o documento não tem metadados', async () => {
      const doc = Document.reconstitute({
        ...makeDocument().toProps(),
        metadata: null,
      });

      await repo.create(doc);

      // `undefined` e não `null`: no Prisma, `null` grava JSON null na coluna e
      // `undefined` deixa o default. São coisas diferentes no banco.
      expect(create.mock.calls[0]![0].data.metadata).toBeUndefined();
    });
  });

  describe('findById', () => {
    it('filtra por deletedAt null — documento apagado não é encontrado', async () => {
      await repo.findById('doc-1');

      expect(findFirst).toHaveBeenCalledWith({ where: { id: 'doc-1', deletedAt: null } });
    });

    it('devolve null quando não há linha', async () => {
      findFirst.mockResolvedValue(null);

      await expect(repo.findById('doc-1')).resolves.toBeNull();
    });

    it('converte fileSize de bigint para number ao reconstituir', async () => {
      findFirst.mockResolvedValue(makeRow({ fileSize: BigInt(9_007_199_254) }));

      const doc = await repo.findById('doc-1');

      expect(doc!.fileSize).toBe(9_007_199_254);
      expect(typeof doc!.fileSize).toBe('number');
    });

    it('mapeia o restante da linha para a entidade', async () => {
      findFirst.mockResolvedValue(makeRow());

      const doc = await repo.findById('doc-1');

      expect(doc!.id).toBe('doc-1');
      expect(doc!.tenantId).toBe('tenant-1');
      expect(doc!.title).toBe('Contrato');
      expect(doc!.metadata).toEqual({ paginas: 3 });
      expect(doc!.indexingStatus).toBe('INDEXED');
    });

    it('normaliza metadata ausente para null', async () => {
      findFirst.mockResolvedValue(makeRow({ metadata: null }));

      const doc = await repo.findById('doc-1');

      expect(doc!.metadata).toBeNull();
    });
  });

  describe('findByIdAndTenant', () => {
    it('inclui o tenant no where — é o filtro que impede leitura cruzada', async () => {
      await repo.findByIdAndTenant('doc-1', 'tenant-1');

      expect(findFirst).toHaveBeenCalledWith({
        where: { id: 'doc-1', tenantId: 'tenant-1', deletedAt: null },
      });
    });

    it('devolve null quando o documento é de outro tenant', async () => {
      findFirst.mockResolvedValue(null);

      await expect(repo.findByIdAndTenant('doc-1', 'outro-tenant')).resolves.toBeNull();
    });

    it('reconstitui a entidade quando a linha existe', async () => {
      findFirst.mockResolvedValue(makeRow());

      const doc = await repo.findByIdAndTenant('doc-1', 'tenant-1');

      expect(doc).toBeInstanceOf(Document);
      expect(doc!.workspaceId).toBe('ws-1');
    });
  });

  describe('findByWorkspace', () => {
    it('traduz page/limit em skip/take', async () => {
      await repo.findByWorkspace('ws-1', 'tenant-1', 3, 20);

      expect(findMany.mock.calls[0]![0]).toMatchObject({ skip: 40, take: 20 });
    });

    it('a primeira página não pula nada', async () => {
      await repo.findByWorkspace('ws-1', 'tenant-1', 1, 20);

      expect(findMany.mock.calls[0]![0].skip).toBe(0);
    });

    it('ordena do mais recente para o mais antigo', async () => {
      await repo.findByWorkspace('ws-1', 'tenant-1', 1, 20);

      expect(findMany.mock.calls[0]![0].orderBy).toEqual({ createdAt: 'desc' });
    });

    it('usa o MESMO where na busca e na contagem', async () => {
      await repo.findByWorkspace('ws-1', 'tenant-1', 1, 20);

      const where = { workspaceId: 'ws-1', tenantId: 'tenant-1', deletedAt: null };
      expect(findMany.mock.calls[0]![0].where).toEqual(where);
      expect(count).toHaveBeenCalledWith({ where });
    });

    it('devolve as entidades mapeadas e o total da contagem', async () => {
      findMany.mockResolvedValue([makeRow(), makeRow({ id: 'doc-2' })]);
      count.mockResolvedValue(42);

      const pagina = await repo.findByWorkspace('ws-1', 'tenant-1', 1, 20);

      expect(pagina.total).toBe(42);
      expect(pagina.data).toHaveLength(2);
      expect(pagina.data[0]).toBeInstanceOf(Document);
      expect(pagina.data[1]!.id).toBe('doc-2');
    });
  });

  describe('update', () => {
    it('endereça pelo id e grava só os campos mutáveis', async () => {
      await repo.update(makeDocument());

      expect(update.mock.calls[0]![0].where).toEqual({ id: 'doc-1' });
      expect(update.mock.calls[0]![0].data).toMatchObject({
        title: 'Contrato',
        indexingStatus: 'INDEXED',
      });
    });

    it('NÃO reescreve tenantId nem s3Key no update', async () => {
      await repo.update(makeDocument());

      const data = update.mock.calls[0]![0].data;
      expect(data).not.toHaveProperty('tenantId');
      expect(data).not.toHaveProperty('s3Key');
    });

    it('propaga o deletedAt — é assim que o soft delete é gravado', async () => {
      const apagado = Document.reconstitute({
        ...makeDocument().toProps(),
        deletedAt: now,
      });

      await repo.update(apagado);

      expect(update.mock.calls[0]![0].data.deletedAt).toBe(now);
    });
  });

  describe('findAllByWorkspace', () => {
    it('seleciona só o que o expurgo do S3 precisa', async () => {
      await repo.findAllByWorkspace('ws-1', 'tenant-1');

      expect(findMany).toHaveBeenCalledWith({
        where: { workspaceId: 'ws-1', tenantId: 'tenant-1', deletedAt: null },
        select: { id: true, s3Bucket: true, s3Key: true },
      });
    });

    it('devolve as linhas cruas, sem reconstituir a entidade', async () => {
      const linhas = [{ id: 'doc-1', s3Bucket: 'bucket-1', s3Key: 'k1' }];
      findMany.mockResolvedValue(linhas);

      await expect(repo.findAllByWorkspace('ws-1', 'tenant-1')).resolves.toBe(linhas);
    });
  });

  describe('delete', () => {
    it('apaga em definitivo restrito ao tenant', async () => {
      await repo.delete('doc-1', 'tenant-1');

      expect(deleteMany).toHaveBeenCalledWith({ where: { id: 'doc-1', tenantId: 'tenant-1' } });
    });

    it('não estoura quando nada casa (deleteMany devolve count 0)', async () => {
      deleteMany.mockResolvedValue({ count: 0 });

      await expect(repo.delete('doc-1', 'outro-tenant')).resolves.toBeUndefined();
    });
  });
});
