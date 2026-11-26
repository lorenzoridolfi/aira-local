import { z } from 'zod';
import { UPLOAD_ALLOWED_MIME_TYPES, UPLOAD_MAX_FILE_SIZE_BYTES } from '../../../config/constants';

export const InitiateUploadSchema = z.object({
  workspaceId: z.string().uuid(),
  fileName: z.string().min(1),
  mimeType: z.string().refine((v) => UPLOAD_ALLOWED_MIME_TYPES.has(v), { message: 'mimeType não permitido' }),
  fileSize: z.number().int().positive().max(UPLOAD_MAX_FILE_SIZE_BYTES),
});

export type InitiateUploadDto = z.infer<typeof InitiateUploadSchema>;
