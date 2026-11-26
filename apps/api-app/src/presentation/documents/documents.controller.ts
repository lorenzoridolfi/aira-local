import { randomUUID } from 'node:crypto';
import {
  Controller,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import type { Request } from 'express';
import { Public } from '../../common/public.decorator';
import { env } from '../../config/env';
import { DocumentValidationError, UploadValidationError } from '../../domain/errors';
import { S3UploadService } from '../../infrastructure/storage/s3-upload.service';
import { UpdateDocumentStatusUseCase } from '../../application/document/update-document-status.usecase';
import { UpdateDocumentStatusSchema } from './dto/update-document-status.dto';

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

@Controller('internal/documents')
@Public()
export class DocumentsController {
  constructor(
    private readonly uploader: S3UploadService,
    private readonly updateStatus: UpdateDocumentStatusUseCase,
    @InjectPinoLogger(DocumentsController.name) private readonly logger: PinoLogger
  ) {}

  @Post('upload')
  @HttpCode(201)
  async upload(
    @Req() req: Request,
    @Headers('x-correlation-id') correlationId: string,
    @Headers('x-file-name') encodedFileName: string,
    @Headers('x-file-mime') fileMime: string,
    @Headers('x-file-size') fileSizeRaw: string,
    @Headers('x-tenant-id') tenantId: string
  ): Promise<{ bucket: string; key: string; etag: string; size: number; correlationId: string }> {
    if (!encodedFileName) throw new UploadValidationError('header x-file-name ausente');
    if (!fileMime) throw new UploadValidationError('header x-file-mime ausente');
    if (!ALLOWED_MIME_TYPES.has(fileMime)) {
      throw new UploadValidationError(`mime não permitido: ${fileMime}`);
    }
    const declaredSize = Number(fileSizeRaw);
    if (!Number.isFinite(declaredSize) || declaredSize <= 0) {
      throw new UploadValidationError('header x-file-size inválido');
    }
    if (declaredSize > env.UPLOAD_MAX_FILE_SIZE_BYTES) {
      throw new UploadValidationError('arquivo excede limite');
    }

    const fileName = decodeURIComponent(encodedFileName);
    const safeTenant = tenantId && tenantId.length > 0 ? tenantId : 'unknown';
    const documentId = randomUUID();
    const key = `tenants/${safeTenant}/documents/${documentId}/${fileName}`;

    this.logger.info(
      {
        correlation_id: correlationId,
        tenant_id: safeTenant,
        key,
        mime: fileMime,
        declared_size: declaredSize,
      },
      'documents.upload.received'
    );

    const result = await this.uploader.streamUpload({
      stream: req,
      bucket: env.S3_DOCUMENTS_BUCKET,
      key,
      contentType: fileMime,
      metadata: {
        'tenant-id': safeTenant,
        'document-id': documentId,
        'correlation-id': correlationId,
      },
      correlationId,
    });

    return { ...result, correlationId };
  }

  @Patch(':documentId/status')
  @HttpCode(200)
  async patchStatus(
    @Param('documentId') documentId: string,
    @Req() req: Request,
  ): Promise<{ documentId: string; status: string }> {
    const parsed = UpdateDocumentStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new DocumentValidationError(parsed.error.issues[0]?.message ?? 'body inválido');
    }

    await this.updateStatus.execute({ documentId, status: parsed.data.status });

    return { documentId, status: parsed.data.status };
  }
}
