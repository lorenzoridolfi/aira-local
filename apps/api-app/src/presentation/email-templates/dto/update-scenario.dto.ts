import { z } from 'zod';

export const UpdateScenarioSchema = z.object({
  paused: z.boolean(),
});

export type UpdateScenarioDto = z.infer<typeof UpdateScenarioSchema>;
