import { z } from 'zod';

export const ListOverdueInvoicesSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10), // default 10 (pedido: 10 em 10)
});

export type ListOverdueInvoicesDto = z.infer<typeof ListOverdueInvoicesSchema>;
