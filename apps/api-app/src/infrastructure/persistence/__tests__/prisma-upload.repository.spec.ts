import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PrismaUploadRepository } from '../prisma-upload.repository';
import type { PrismaService } from '../../prisma/prisma.service';
import { Upload } from '../../../domain/upload';
import { UploadStatus } from '../../../domain/upload/upload-status.enum';

// Upload multipart é o agregado com mais tradução manual do repositório, e todas as
// traduções são invisíveis para quem lê o domínio:
//
//  1. `fileSize` e `size` das partes atravessam a fronteira bigint↔number nos DOIS
//     sentidos — no `create`/`addPart` viram BigInt, na leitura voltam a number;
//  2. `addPart` é UPSERT com chave composta `uploadId_partNumber`. Reenvio de parte é
//     normal em multipart (retry do cliente); se fosse `create`, o retry estouraria com
//     violação de unicidade em vez de sobrescrever o etag;
//  3. `update` só toca status/updatedAt/completedAt — nunca o `s3UploadId`, que é a
//     referência da sessão multipart aberta na AWS.

const now = new Date('2026-01-01T00:00:00Z');

function makeUpload(over: Partial<Record<string, unknown>> = {}) {
  return Upload.reconstitute({
    id: 'up-1',
    tenantId: 'tenant-1',
    workspaceId: 'ws-1',
    status: UploadStatus.IN_PROGRESS,
    fileName: 'contrato.pdf',
    mimeType: 'application/pdf',
    fileSize: 10_485_760,
    s3UploadId: 's3-upload-1',
    s3Bucket: 'bucket-1',
    s3Key: 'tenant-1/up-1.pdf',
    totalParts: 2,
    parts: [],
    createdAt: now,
    updatedAt: now,
    completedAt: null,
    ...over,
  } as never);
}

function makeRow(over: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'up-1',
    tenantId: 'tenant-1',
    workspaceId: 'ws-1',
    status: 'IN_PROGRESS',
    fileName: 'contrato.pdf',
    mimeType: 'application/pdf',
    fileSize: BigInt(10_485_760),
    s3UploadId: 's3-upload-1',
    s3Bucket: 'bucket-1',
    s3Key: 'tenant-1/up-1.pdf',
    totalParts: 2,
    parts: [],
    createdAt: now,
    updatedAt: now,
    completedAt: null,
    ...over,
  };
}

describe('PrismaUploadRepository', () => {
  let create: ReturnType<typeof vi.fn>;
  let findFirst: ReturnType<typeof vi.fn>;
  let update: ReturnType<typeof vi.fn>;
  let partUpsert: ReturnType<typeof vi.fn>;
  let prisma: PrismaService;
  let repo: PrismaUploadRepository;

  beforeEach(() => {
    create = vi.fn().mockResolvedValue({});
    findFirst = vi.fn().mockResolvedValue(null);
    update = vi.fn().mockResolvedValue({});
    partUpsert = vi.fn().mockResolvedValue({});
    prisma = {
      upload: { create, findFirst, update },
      uploadPart: { upsert: partUpsert },
    } as unknown as PrismaService;
    repo = new PrismaUploadRepository(prisma);
  });

  describe('create', () => {
    it('converte fileSize para BigInt', async () => {
      await repo.create(makeUpload());

      expect(create.mock.calls[0]![0].data.fileSize).toBe(BigInt(10_485_760));
    });

    it('grava a referência da sessão multipart e o destino no S3', async () => {
      await repo.create(makeUpload());

      expect(create.mock.calls[0]![0].data).toMatchObject({
        id: 'up-1',
        tenantId: 'tenant-1',
        workspaceId: 'ws-1',
        status: UploadStatus.IN_PROGRESS,
        s3UploadId: 's3-upload-1',
        s3Bucket: 'bucket-1',
        s3Key: 'tenant-1/up-1.pdf',
        totalParts: 2,
      });
    });

    it('aceita upload sem workspace (workspaceId nulo)', async () => {
      await repo.create(makeUpload({ workspaceId: null }));

      expect(create.mock.calls[0]![0].data.workspaceId).toBeNull();
    });

    it('não grava as partes junto — elas entram por addPart', async () => {
      await repo.create(makeUpload());

      expect(create.mock.calls[0]![0].data).not.toHaveProperty('parts');
    });
  });

  describe('findByIdAndTenant', () => {
    it('filtra por id e tenant e traz as partes junto', async () => {
      await repo.findByIdAndTenant('up-1', 'tenant-1');

      expect(findFirst).toHaveBeenCalledWith({
        where: { id: 'up-1', tenantId: 'tenant-1' },
        include: { parts: true },
      });
    });

    it('devolve null quando o upload é de outro tenant', async () => {
      await expect(repo.findByIdAndTenant('up-1', 'outro-tenant')).resolves.toBeNull();
    });

    it('converte fileSize de bigint para number', async () => {
      findFirst.mockResolvedValue(makeRow());

      const upload = await repo.findByIdAndTenant('up-1', 'tenant-1');

      expect(upload!.fileSize).toBe(10_485_760);
      expect(typeof upload!.fileSize).toBe('number');
    });

    it('converte o size de CADA parte de bigint para number', async () => {
      findFirst.mockResolvedValue(
        makeRow({
          parts: [
            { partNumber: 1, etag: 'e1', size: BigInt(5_242_880), uploadedAt: now },
            { partNumber: 2, etag: 'e2', size: BigInt(5_242_880), uploadedAt: now },
          ],
        })
      );

      const upload = await repo.findByIdAndTenant('up-1', 'tenant-1');
      const partes = upload!.toProps().parts;

      expect(partes).toHaveLength(2);
      expect(partes[0]!.size).toBe(5_242_880);
      expect(typeof partes[0]!.size).toBe('number');
      expect(partes[1]!.etag).toBe('e2');
    });

    it('reconstitui com lista de partes vazia quando nada foi enviado ainda', async () => {
      findFirst.mockResolvedValue(makeRow({ parts: [] }));

      const upload = await repo.findByIdAndTenant('up-1', 'tenant-1');

      expect(upload!.toProps().parts).toEqual([]);
    });

    it('mapeia o status do banco para o enum do domínio', async () => {
      findFirst.mockResolvedValue(makeRow({ status: 'COMPLETED', completedAt: now }));

      const upload = await repo.findByIdAndTenant('up-1', 'tenant-1');

      expect(upload!.status).toBe(UploadStatus.COMPLETED);
      expect(upload!.toProps().completedAt).toBe(now);
    });
  });

  describe('update', () => {
    it('grava só status, updatedAt e completedAt', async () => {
      await repo.update(makeUpload({ status: UploadStatus.COMPLETED, completedAt: now }));

      expect(update.mock.calls[0]![0].where).toEqual({ id: 'up-1' });
      expect(update.mock.calls[0]![0].data).toEqual({
        status: UploadStatus.COMPLETED,
        updatedAt: now,
        completedAt: now,
      });
    });

    it('NÃO reescreve o s3UploadId — é a sessão multipart aberta na AWS', async () => {
      await repo.update(makeUpload());

      expect(update.mock.calls[0]![0].data).not.toHaveProperty('s3UploadId');
    });
  });

  describe('addPart', () => {
    const parte = { partNumber: 3, etag: 'etag-3', size: 5_242_880, uploadedAt: now };

    it('endereça pela chave composta uploadId+partNumber', async () => {
      await repo.addPart('up-1', parte);

      expect(partUpsert.mock.calls[0]![0].where).toEqual({
        uploadId_partNumber: { uploadId: 'up-1', partNumber: 3 },
      });
    });

    it('converte o size para BigInt nos dois blocos do upsert', async () => {
      await repo.addPart('up-1', parte);

      const { create: c, update: u } = partUpsert.mock.calls[0]![0];
      expect(c.size).toBe(BigInt(5_242_880));
      expect(u.size).toBe(BigInt(5_242_880));
    });

    it('o bloco update sobrescreve o etag — reenvio de parte é caminho normal', async () => {
      await repo.addPart('up-1', parte);

      expect(partUpsert.mock.calls[0]![0].update).toEqual({
        etag: 'etag-3',
        size: BigInt(5_242_880),
        uploadedAt: now,
      });
    });

    it('o bloco update NÃO reescreve uploadId nem partNumber', async () => {
      await repo.addPart('up-1', parte);

      const u = partUpsert.mock.calls[0]![0].update;
      expect(u).not.toHaveProperty('uploadId');
      expect(u).not.toHaveProperty('partNumber');
    });
  });
});
