import { z } from 'zod';

export const CreatePlanSchema = z.object({
  name: z.string().min(1, 'Nome é obrigatório').max(100),
  seats: z.number().int().positive('seats deve ser maior que zero'),
  tokens: z.number().int().positive('tokens deve ser maior que zero'),
  storageGb: z.number().int().positive('storageGb deve ser maior que zero'),
  trialDays: z.number().int().positive('trialDays deve ser maior que zero').optional(),
  monthlyPrice: z.number().min(0).optional(),
  yearlyPrice: z.number().min(0).optional(),
});

export type CreatePlanDto = z.infer<typeof CreatePlanSchema>;
