import { z } from 'zod';

export const RecordLlmUsageSchema = z.object({
  event_key: z.string().min(1),
  provider_response_id: z.string().min(1).nullable().optional(),
  tenant_id: z.string().uuid(),
  user_id: z.string().uuid().nullable().optional(),
  correlation_id: z.string().min(1).nullable().optional(),
  operation: z.string().min(1),
  provider: z.string().min(1),
  model: z.string().min(1),
  input_tokens: z.number().int().nonnegative(),
  output_tokens: z.number().int().nonnegative(),
  cached_tokens: z.number().int().nonnegative().nullable().optional(),
  cache_write_tokens: z.number().int().nonnegative().nullable().optional(),
  reasoning_tokens: z.number().int().nonnegative().nullable().optional(),
  total_tokens: z.number().int().nonnegative(),
  occurred_at: z.string().datetime({ offset: true }),
}).refine(
  (value) => value.total_tokens === value.input_tokens + value.output_tokens,
  { message: 'Total de tokens inconsistente', path: ['total_tokens'] },
);

export type RecordLlmUsageDto = z.infer<typeof RecordLlmUsageSchema>;
