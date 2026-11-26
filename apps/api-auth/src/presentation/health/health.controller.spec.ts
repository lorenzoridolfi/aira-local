import { ServiceUnavailableException } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { describe, expect, it, vi } from 'vitest';
import type { ReadinessStatus } from '@aira/shared-types';
import { HealthController } from './health.controller';

function makeController() {
  const redis = { ping: vi.fn() } as unknown as Redis & {
    ping: ReturnType<typeof vi.fn>;
  };
  const controller = new HealthController(redis);
  return { controller, redis };
}

describe('HealthController', () => {
  describe('GET /health', () => {
    it('com redis.ping resolvendo PONG retorna status ok e checks.redis ok', async () => {
      const { controller, redis } = makeController();
      redis.ping.mockResolvedValue('PONG');

      const body = await controller.health();

      expect(redis.ping).toHaveBeenCalledOnce();
      expect(body.service).toBe('api-auth');
      expect(body.status).toBe('ok');
      expect(body.checks).toEqual({ redis: 'ok' });
      expect(typeof body.timestamp).toBe('string');
      // ISO 8601 válido.
      expect(() => new Date(body.timestamp).toISOString()).not.toThrow();
    });

    it('com redis.ping rejeitando lança ServiceUnavailableException com checks.redis down', async () => {
      const { controller, redis } = makeController();
      redis.ping.mockRejectedValue(new Error('connection refused'));

      await expect(controller.health()).rejects.toBeInstanceOf(ServiceUnavailableException);

      try {
        await controller.health();
        expect.unreachable('deveria ter lançado ServiceUnavailableException');
      } catch (err) {
        const exception = err as ServiceUnavailableException;
        expect(exception.getStatus()).toBe(503);
        const body = exception.getResponse() as ReadinessStatus;
        expect(body.service).toBe('api-auth');
        expect(body.status).toBe('down');
        expect(body.checks).toEqual({ redis: 'down' });
      }
    });
  });

  describe('readiness GET /health/ready', () => {
    it('com redis.ping resolvendo PONG retorna status ok e checks.redis ok', async () => {
      const { controller, redis } = makeController();
      redis.ping.mockResolvedValue('PONG');

      const body = await controller.ready();

      expect(redis.ping).toHaveBeenCalledOnce();
      expect(body.service).toBe('api-auth');
      expect(body.status).toBe('ok');
      expect(body.checks).toEqual({ redis: 'ok' });
      expect(typeof body.timestamp).toBe('string');
    });

    it('com redis.ping rejeitando lança ServiceUnavailableException com checks.redis down', async () => {
      const { controller, redis } = makeController();
      redis.ping.mockRejectedValue(new Error('connection refused'));

      await expect(controller.ready()).rejects.toBeInstanceOf(ServiceUnavailableException);

      try {
        await controller.ready();
        expect.unreachable('deveria ter lançado ServiceUnavailableException');
      } catch (err) {
        const exception = err as ServiceUnavailableException;
        expect(exception.getStatus()).toBe(503);
        const body = exception.getResponse() as ReadinessStatus;
        expect(body.service).toBe('api-auth');
        expect(body.status).toBe('down');
        expect(body.checks).toEqual({ redis: 'down' });
        expect(typeof body.timestamp).toBe('string');
      }
    });
  });
});
