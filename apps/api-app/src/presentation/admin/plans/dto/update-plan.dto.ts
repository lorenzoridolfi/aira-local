import { z } from 'zod';

export const UpdatePlanSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  seats: z.number().int().positive().optional(),
  tokens: z.number().int().positive().optional(),
  storageGb: z.number().int().positive().optional(),
  trialDays: z.number().int().positive().nullable().optional(),
  monthlyPrice: z.number().min(0).optional(),
  yearlyPrice: z.number().min(0).optional(),
});

export type UpdatePlanDto = z.infer<typeof UpdatePlanSchema>;
