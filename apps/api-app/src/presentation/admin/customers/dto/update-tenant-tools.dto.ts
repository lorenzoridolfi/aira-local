import { z } from 'zod';

export const UpdateTenantToolsSchema = z.object({
  toolsEnabled: z.object({
    personas_sinteticas: z.boolean(),
    workspaces: z.boolean(),
    ai_squad: z.boolean(),
    // Recurso de Personas, não tool: opcional para o cliente que nunca o
    // configurou (ausente = ligada). Sem a chave aqui o zod a descartava em
    // silêncio, e o interruptor do drill-in não gravava nada.
    pesquisa_quali: z.boolean().optional(),
  }),
});

export type UpdateTenantToolsDto = z.infer<typeof UpdateTenantToolsSchema>;
