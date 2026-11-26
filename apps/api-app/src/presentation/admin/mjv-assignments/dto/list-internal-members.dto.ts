import { z } from 'zod';

export const ListInternalMembersSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  search: z.string().trim().min(1).optional(),
  role: z.enum(['admin', 'member']).optional(),
});

export type ListInternalMembersDto = z.infer<typeof ListInternalMembersSchema>;
