import { z } from 'zod';

export const ListCustomerAuditSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
});

export type ListCustomerAuditDto = z.infer<typeof ListCustomerAuditSchema>;
