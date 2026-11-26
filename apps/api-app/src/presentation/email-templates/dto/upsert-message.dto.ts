import { z } from 'zod';

export const UpsertMessageSchema = z.object({
  subject: z.string().min(1),
  bodyHtml: z.string().min(1),
  ctaLabel: z.string(),
});

export type UpsertMessageDto = z.infer<typeof UpsertMessageSchema>;
