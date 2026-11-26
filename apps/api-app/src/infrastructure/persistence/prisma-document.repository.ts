import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { Document, type DocumentRepository, type DocumentStorageInfo, type PaginatedDocuments, type DocumentIndexingStatus } from '../../domain/document';

@Injectable()
export class PrismaDocumentRepository implements DocumentRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(document: Document): Promise<void> {
    const props = document.toProps();
    await this.prisma.document.create({
      data: {
        id: props.id,
        tenantId: props.tenantId,
        workspaceId: props.workspaceId,
        uploadId: props.uploadId,
        title: props.title,
        fileName: props.fileName,
        mimeType: props.mimeType,
        fileSize: BigInt(props.fileSize),
        s3Bucket: props.s3Bucket,
        s3Key: props.s3Key,
        s3Etag: props.s3Etag,
        indexingStatus: props.indexingStatus,
        metadata: (props.metadata as Prisma.InputJsonValue) ?? undefined,
        deletedAt: props.deletedAt,
      },
    });
  }

  async findById(id: string): Promise<Document | null> {
    const row = await this.prisma.document.findFirst({
      where: { id, deletedAt: null },
    });
    if (!row) return null;

    return this.toDomain(row);
  }

  async findByIdAndTenant(id: string, tenantId: string): Promise<Document | null> {
    const row = await this.prisma.document.findFirst({
      where: { id, tenantId, deletedAt: null },
    });
    if (!row) return null;

    return this.toDomain(row);
  }

  async findByWorkspace(workspaceId: string, tenantId: string, page: number, limit: number): Promise<PaginatedDocuments> {
    const where = { workspaceId, tenantId, deletedAt: null };
    const [rows, total] = await Promise.all([
      this.prisma.document.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.document.count({ where }),
    ]);

    return {
      data: rows.map((row) => this.toDomain(row)),
      total,
    };
  }

  async update(document: Document): Promise<void> {
    const props = document.toProps();
    await this.prisma.document.update({
      where: { id: props.id },
      data: {
        title: props.title,
        indexingStatus: props.indexingStatus,
        metadata: (props.metadata as Prisma.InputJsonValue) ?? undefined,
        updatedAt: props.updatedAt,
        deletedAt: props.deletedAt,
      },
    });
  }

  async findAllByWorkspace(workspaceId: string, tenantId: string): Promise<DocumentStorageInfo[]> {
    const rows = await this.prisma.document.findMany({
      where: { workspaceId, tenantId, deletedAt: null },
      select: { id: true, s3Bucket: true, s3Key: true },
    });
    return rows;
  }

  async delete(id: string, tenantId: string): Promise<void> {
    await this.prisma.document.deleteMany({ where: { id, tenantId } });
  }

  private toDomain(row: {
    id: string;
    tenantId: string;
    workspaceId: string;
    uploadId: string | null;
    title: string;
    fileName: string;
    mimeType: string;
    fileSize: bigint;
    s3Bucket: string;
    s3Key: string;
    s3Etag: string | null;
    indexingStatus: string;
    metadata: unknown;
    createdAt: Date;
    updatedAt: Date;
    deletedAt: Date | null;
  }): Document {
    return Document.reconstitute({
      id: row.id,
      tenantId: row.tenantId,
      workspaceId: row.workspaceId,
      uploadId: row.uploadId,
      title: row.title,
      fileName: row.fileName,
      mimeType: row.mimeType,
      fileSize: Number(row.fileSize),
      s3Bucket: row.s3Bucket,
      s3Key: row.s3Key,
      s3Etag: row.s3Etag,
      indexingStatus: row.indexingStatus as DocumentIndexingStatus,
      metadata: (row.metadata as Record<string, unknown>) ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      deletedAt: row.deletedAt,
    });
  }
}
