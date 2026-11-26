import type { FastifyInstance } from 'fastify';
import { env } from '../../config/env.js';
import { ALLOWED_UPLOAD_MIME_TYPES, type AllowedUploadMimeType } from '../../config/constants.js';
import {
  UploadMimeNotAllowedError,
  UploadTooLargeError,
  UploadValidationError,
} from '../../errors/app-error.js';
import { proxyUpload } from '../../services/upstream-uploader.js';

const UPSTREAM_PATH = '/internal/documents/upload';

function isAllowedMime(value: string): value is AllowedUploadMimeType {
  return (ALLOWED_UPLOAD_MIME_TYPES as readonly string[]).includes(value);
}

export async function registerDocumentsUploadRoute(app: FastifyInstance): Promise<void> {
  app.post('/documents/upload', async (request, reply) => {
    const file = await request.file();
    if (!file) {
      throw new UploadValidationError('campo de arquivo ausente no multipart');
    }

    if (!isAllowedMime(file.mimetype)) {
      throw new UploadMimeNotAllowedError('tipo de arquivo não permitido', {
        mimetype: file.mimetype,
        allowed: ALLOWED_UPLOAD_MIME_TYPES,
      });
    }

    const declaredSizeHeader = request.headers['x-file-size'];
    const declaredSize = typeof declaredSizeHeader === 'string' ? Number(declaredSizeHeader) : Number.NaN;
    if (!Number.isFinite(declaredSize) || declaredSize <= 0) {
      throw new UploadValidationError('header x-file-size ausente ou inválido', {
        received: declaredSizeHeader ?? null,
      });
    }
    if (declaredSize > env.UPLOAD_MAX_FILE_SIZE_BYTES) {
      throw new UploadTooLargeError('arquivo declarado excede limite', {
        declaredSize,
        max: env.UPLOAD_MAX_FILE_SIZE_BYTES,
      });
    }

    request.log.info(
      {
        file_name: file.filename,
        mime_type: file.mimetype,
        declared_size: declaredSize,
        tenant_id: request.headers['x-tenant-id'] ?? null,
      },
      'upload.start'
    );

    const upstreamResponse = await proxyUpload({
      upstreamUrl: `${env.API_APP_URL}${UPSTREAM_PATH}`,
      body: file.file,
      fileSize: declaredSize,
      internalToken: env.INTERNAL_UPLOAD_TOKEN,
      headers: {
        'x-correlation-id': request.correlationId,
        'x-file-name': encodeURIComponent(file.filename),
        'x-file-mime': file.mimetype,
        'x-file-size': String(declaredSize),
        'x-tenant-id': (request.headers['x-tenant-id'] as string | undefined) ?? '',
      },
    });

    if (file.file.truncated) {
      throw new UploadTooLargeError('stream truncado pelo limite do gateway', {
        max: env.UPLOAD_MAX_FILE_SIZE_BYTES,
      });
    }

    request.log.info({ status: upstreamResponse.statusCode }, 'upload.complete');
    return reply.status(upstreamResponse.statusCode).send(upstreamResponse.body);
  });
}
