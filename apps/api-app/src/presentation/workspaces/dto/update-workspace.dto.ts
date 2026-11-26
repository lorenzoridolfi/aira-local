import { z } from 'zod';

export const UpdateWorkspaceSchema = z.object({
  name: z.string().min(1, 'nome é obrigatório').max(120, 'nome excede 120 caracteres'),
  icon: z.string().max(50, 'ícone excede 50 caracteres'),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'cor deve ser hexadecimal válido (ex: #6366f1)'),
  context: z.string().max(2000, 'contexto excede 2000 caracteres').nullable(),
});

export type UpdateWorkspaceDto = z.infer<typeof UpdateWorkspaceSchema>;
