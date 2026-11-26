import { z } from 'zod';

export const UpdateInternalMemberRoleSchema = z.object({
  role: z.enum(['mjv-admin', 'mjv-member']),
  actorName: z.string().optional(),
});

export type UpdateInternalMemberRoleDto = z.infer<typeof UpdateInternalMemberRoleSchema>;
