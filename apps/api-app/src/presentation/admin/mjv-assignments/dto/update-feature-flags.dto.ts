import { z } from 'zod';

export const UpdateFeatureFlagsSchema = z.object({
  flags: z.array(
    z.object({
      name: z.string(),
      enable: z.boolean(),
    }),
  ),
});

export type UpdateFeatureFlagsDto = z.infer<typeof UpdateFeatureFlagsSchema>;
