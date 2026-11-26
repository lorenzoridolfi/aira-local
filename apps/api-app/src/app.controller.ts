import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import type { HealthStatus, ReadinessStatus } from '@aira/shared-types';
import { Public } from './common/public.decorator';
import { PrismaService } from './infrastructure/prisma/prisma.service';

@Controller()
@Public()
export class AppController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('health')
  health(): HealthStatus {
    return {
      service: 'api-app',
      status: 'ok',
      timestamp: new Date().toISOString(),
    };
  }

  @Get('health/ready')
  async ready(): Promise<ReadinessStatus> {
    let db: ReadinessStatus['checks']['db'] = 'ok';
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      db = 'down';
    }

    const body: ReadinessStatus = {
      service: 'api-app',
      status: db === 'down' ? 'down' : 'ok',
      timestamp: new Date().toISOString(),
      checks: { db },
    };

    if (db === 'down') {
      throw new ServiceUnavailableException(body);
    }

    return body;
  }
}
