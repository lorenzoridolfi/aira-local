import { z } from 'zod';

export const CreateWorkspaceSchema = z.object({
  name: z.string().min(1, 'nome é obrigatório').max(120, 'nome excede 120 caracteres'),
  icon: z.string().max(50).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'cor deve ser hexadecimal válido').optional(),
  context: z.string().max(2000).optional(),
});

export type CreateWorkspaceDto = z.infer<typeof CreateWorkspaceSchema>;
