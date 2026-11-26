import { z } from 'zod';

export const AssignPlanSchema = z.object({
  planId: z.string().uuid('planId deve ser um UUID válido'),
});

export type AssignPlanDto = z.infer<typeof AssignPlanSchema>;
