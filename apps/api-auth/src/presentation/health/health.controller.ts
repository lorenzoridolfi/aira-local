import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import type { Redis } from 'ioredis';
import type { CheckStatus, ReadinessStatus } from '@aira/shared-types';

const SERVICE = 'api-auth';

@Controller()
export class HealthController {
  constructor(@Inject('REDIS_CLIENT') private readonly redis: Redis) {}

  /**
   * Health: faz `PING` no Redis (reusa a conexão do RedisModule) e reporta
   * em `checks.redis`. redis ok ⇒ 200 + status 'ok'; redis down ⇒ 503
   * (ServiceUnavailable) com o próprio body `ReadinessStatus`.
   */
  @Get(['health', 'auth/health'])
  async health(): Promise<ReadinessStatus> {
    return this.checkRedis();
  }

  /**
   * Readiness: mesmo check do `/health` (PING no Redis).
   * redis ok ⇒ 200 + status 'ok'; redis down ⇒ 503 (ServiceUnavailable)
   * com o próprio body `ReadinessStatus`.
   */
  @Get(['health/ready', 'auth/health/ready'])
  async ready(): Promise<ReadinessStatus> {
    return this.checkRedis();
  }

  private async checkRedis(): Promise<ReadinessStatus> {
    let redis: CheckStatus;
    try {
      await this.redis.ping();
      redis = 'ok';
    } catch {
      redis = 'down';
    }

    const body: ReadinessStatus = {
      service: SERVICE,
      status: redis === 'ok' ? 'ok' : 'down',
      timestamp: new Date().toISOString(),
      checks: { redis },
    };

    if (redis === 'down') {
      throw new ServiceUnavailableException(body);
    }

    return body;
  }
}
