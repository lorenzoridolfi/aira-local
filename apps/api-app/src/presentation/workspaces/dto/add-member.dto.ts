import { z } from 'zod';

export const AddMemberSchema = z.object({
  userId: z.string().uuid('userId deve ser um UUID válido'),
  role: z.enum(['owner', 'admin', 'member'], { message: 'role deve ser owner, admin ou member' }),
});

export type AddMemberDto = z.infer<typeof AddMemberSchema>;
