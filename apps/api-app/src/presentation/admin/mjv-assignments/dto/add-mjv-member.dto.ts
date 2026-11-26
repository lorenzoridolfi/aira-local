import { z } from 'zod';

export const AddMjvMemberSchema = z.object({
  mjvUserId: z.string().uuid('mjvUserId deve ser um UUID válido'),
});

export type AddMjvMemberDto = z.infer<typeof AddMjvMemberSchema>;
