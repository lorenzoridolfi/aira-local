import { z } from 'zod';

/**
 * `tenantId` e `createdBySub` NÃO entram aqui de propósito: vêm dos headers
 * `x-tenant-id` / `x-user-sub` que o gateway injeta. Aceitá-los no corpo
 * deixaria o cliente escolher a que tenant o lead pertence.
 */
export const CreateLeadSchema = z.object({
  name: z.string().min(1, 'nome é obrigatório').max(255, 'nome excede 255 caracteres'),
  email: z.string().min(1, 'email é obrigatório').max(320, 'email excede 320 caracteres'),
  sessionId: z.string().min(1, 'sessionId é obrigatório').max(255, 'sessionId excede 255 caracteres'),
  sourceType: z.enum(['quali-research', 'ai-squad-session']).optional(),
});

export type CreateLeadDto = z.infer<typeof CreateLeadSchema>;
