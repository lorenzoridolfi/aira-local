import { z } from 'zod';

// Teto inteiro ≥ 1, ou null = ilimitado. Zero não entra: quem quer bloquear o
// recurso desliga a ferramenta no painel de tools.
const limite = z
  .number({ invalid_type_error: 'Limite deve ser um número' })
  .int('Limite deve ser um número inteiro')
  .min(1, 'Limite deve ser maior que zero')
  .max(100_000, 'Limite máximo é 100000')
  .nullable();

export const UpdateTenantCapacitySchema = z.object({
  capacityLimits: z.object({
    personas_grupos_max: limite,
    personas_por_grupo_max: limite,
    pesquisas_quali_max: limite,
  }),
});

export type UpdateTenantCapacityDto = z.infer<typeof UpdateTenantCapacitySchema>;
