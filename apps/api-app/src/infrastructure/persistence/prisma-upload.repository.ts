import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Upload, type UploadPartProps, type UploadRepository } from '../../domain/upload';
import { UploadStatus } from '../../domain/upload/upload-status.enum';

@Injectable()
export class PrismaUploadRepository implements UploadRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(upload: Upload): Promise<void> {
    const props = upload.toProps();
    await this.prisma.upload.create({
      data: {
        id: props.id,
        tenantId: props.tenantId,
        workspaceId: props.workspaceId,
        status: props.status,
        fileName: props.fileName,
        mimeType: props.mimeType,
        fileSize: BigInt(props.fileSize),
        s3UploadId: props.s3UploadId,
        s3Bucket: props.s3Bucket,
        s3Key: props.s3Key,
        totalParts: props.totalParts,
        completedAt: props.completedAt,
      },
    });
  }

  async findByIdAndTenant(id: string, tenantId: string): Promise<Upload | null> {
    const row = await this.prisma.upload.findFirst({
      where: { id, tenantId },
      include: { parts: true },
    });
    if (!row) return null;

    return Upload.reconstitute({
      id: row.id,
      tenantId: row.tenantId,
      workspaceId: row.workspaceId,
      status: row.status as UploadStatus,
      fileName: row.fileName,
      mimeType: row.mimeType,
      fileSize: Number(row.fileSize),
      s3UploadId: row.s3UploadId,
      s3Bucket: row.s3Bucket,
      s3Key: row.s3Key,
      totalParts: row.totalParts,
      parts: row.parts.map((p) => ({
        partNumber: p.partNumber,
        etag: p.etag,
        size: Number(p.size),
        uploadedAt: p.uploadedAt,
      })),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      completedAt: row.completedAt,
    });
  }

  async update(upload: Upload): Promise<void> {
    const props = upload.toProps();
    await this.prisma.upload.update({
      where: { id: props.id },
      data: {
        status: props.status,
        updatedAt: props.updatedAt,
        completedAt: props.completedAt,
      },
    });
  }

  async addPart(uploadId: string, part: UploadPartProps): Promise<void> {
    await this.prisma.uploadPart.upsert({
      where: {
        uploadId_partNumber: { uploadId, partNumber: part.partNumber },
      },
      create: {
        uploadId,
        partNumber: part.partNumber,
        etag: part.etag,
        size: BigInt(part.size),
        uploadedAt: part.uploadedAt,
      },
      update: {
        etag: part.etag,
        size: BigInt(part.size),
        uploadedAt: part.uploadedAt,
      },
    });
  }
}
