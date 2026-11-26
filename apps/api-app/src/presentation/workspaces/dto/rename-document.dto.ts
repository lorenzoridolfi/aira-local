import { z } from 'zod';

export const RenameDocumentSchema = z.object({
  title: z.string().min(1).max(255),
});

export type RenameDocumentDto = z.infer<typeof RenameDocumentSchema>;
