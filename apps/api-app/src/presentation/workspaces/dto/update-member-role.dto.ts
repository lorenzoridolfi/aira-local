import { z } from 'zod';

export const UpdateMemberRoleSchema = z.object({
  role: z.enum(['owner', 'admin', 'member'], { message: 'role deve ser owner, admin ou member' }),
});

export type UpdateMemberRoleDto = z.infer<typeof UpdateMemberRoleSchema>;
