import { z } from 'zod';

export const ListTenantUsageSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10), // default 10 (pedido: 10 em 10)
  status: z.enum(['ativo', 'trial', 'pausado']).optional(),
  search: z.string().trim().max(120).optional(),
  sort: z.enum(['health_score', 'ai_cost_brl', 'margin_brl']).optional(),
  dir: z.enum(['asc', 'desc']).default('desc'),
  onlyIssues: z.coerce.boolean().default(false),
});

export type ListTenantUsageDto = z.infer<typeof ListTenantUsageSchema>;
