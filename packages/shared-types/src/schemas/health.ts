import { z } from 'zod';

export const healthStatusSchema = z.object({
  service: z.string(),
  status: z.enum(['ok', 'degraded', 'down']),
  timestamp: z.string().datetime(),
});

export type HealthStatus = z.infer<typeof healthStatusSchema>;

/** Resultado individual de um check de dependência no readiness. */
export const checkStatusSchema = z.enum(['ok', 'down']);

export type CheckStatus = z.infer<typeof checkStatusSchema>;

/**
 * Readiness: liveness + mapa de checks por dependência
 * (ex.: `{ db: 'ok' }`, `{ redis: 'down' }`, `{ 'api-auth': 'ok', 'api-app': 'down' }`).
 */
export const readinessStatusSchema = healthStatusSchema.extend({
  checks: z.record(checkStatusSchema),
});

export type ReadinessStatus = z.infer<typeof readinessStatusSchema>;
