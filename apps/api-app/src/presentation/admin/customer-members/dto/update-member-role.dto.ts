import { z } from 'zod';

export const UpdateMemberRoleSchema = z.object({
  role: z.enum(['customer-admin', 'customer-member', 'mjv-member']),
});

export type UpdateMemberRoleDto = z.infer<typeof UpdateMemberRoleSchema>;
