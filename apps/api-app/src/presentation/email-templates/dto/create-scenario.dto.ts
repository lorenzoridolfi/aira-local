import { z } from 'zod';

export const CreateScenarioSchema = z.object({
  id: z
    .string()
    .regex(/^[a-z0-9._-]+$/, 'ID deve conter apenas letras minúsculas, números, pontos, hífens e underscores')
    .max(32, 'ID deve ter no máximo 32 caracteres'),
  label: z.string().min(1).max(100),
  section: z.enum(['notifications', 'security', 'billing', 'template']),
  applicableProfiles: z
    .array(z.enum(['customer-admin', 'customer-member', 'mjv-admin', 'mjv-member']))
    .min(1, 'applicableProfiles não pode ser vazio'),
});

export type CreateScenarioDto = z.infer<typeof CreateScenarioSchema>;
