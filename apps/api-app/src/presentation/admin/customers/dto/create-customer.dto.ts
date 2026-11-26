import { z } from 'zod';

export const CreateCustomerSchema = z.object({
  name: z.string().min(1, 'Nome é obrigatório').max(200),
  firstAdminEmail: z.string().email('E-mail do administrador inválido').optional(),
  firstAdminName: z.string().min(1, 'Nome do administrador é obrigatório').max(200).optional(),
  sendWelcomeEmail: z.boolean().optional().default(true),
});

export type CreateCustomerDto = z.infer<typeof CreateCustomerSchema>;
