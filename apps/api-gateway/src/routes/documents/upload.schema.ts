import { z } from 'zod';

export const UploadSuccessSchema = z.object({
  bucket: z.string(),
  key: z.string(),
  etag: z.string(),
  size: z.number().int().nonnegative(),
  correlationId: z.string(),
});

export type UploadSuccess = z.infer<typeof UploadSuccessSchema>;

export const UploadErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
  details: z.record(z.unknown()).optional(),
});

export type UploadError = z.infer<typeof UploadErrorSchema>;
