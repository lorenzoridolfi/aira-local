import { z } from 'zod';

export const CompleteUploadSchema = z.object({
  parts: z.array(
    z.object({
      partNumber: z.number().int().positive(),
      etag: z.string().min(1),
    })
  ).min(1),
});

export type CompleteUploadDto = z.infer<typeof CompleteUploadSchema>;
