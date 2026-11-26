import { z } from 'zod';
import { DocumentIndexingStatus } from '../../../domain/document';

export const UpdateDocumentStatusSchema = z.object({
  status: z.enum([
    DocumentIndexingStatus.PROCESSING,
    DocumentIndexingStatus.INDEXED,
    DocumentIndexingStatus.FAILED,
  ]),
});

export type UpdateDocumentStatusDto = z.infer<typeof UpdateDocumentStatusSchema>;
