import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { env } from './config/env';
import { AuthModule } from './presentation/auth/auth.module';
import { InternalModule } from './presentation/internal/internal.module';
import { HealthController } from './presentation/health/health.controller';
import { RedisModule } from './infrastructure/redis/redis.module';
import { CorrelationIdMiddleware } from './presentation/middleware/correlation-id.middleware';

@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        level: env.LOG_LEVEL,
        formatters: {
          level: (label) => ({ level: label }),
        },
        timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
        base: { service: 'api-auth' },
        customProps: (req) => ({
          correlation_id: req.headers['x-correlation-id'] ?? null,
        }),
      },
    }),
    // Rate limit das rotas sensíveis (login/refresh). ttl em ms na v6.
    // Não registramos ThrottlerGuard global — só nas rotas de auth via
    // @UseGuards(ThrottlerGuard), preservando health e demais rotas.
    ThrottlerModule.forRoot([
      { ttl: env.AUTH_RATE_LIMIT_TTL * 1000, limit: env.AUTH_RATE_LIMIT_MAX },
    ]),
    AuthModule,
    InternalModule,
    // Provê REDIS_CLIENT para o readiness do HealthController.
    RedisModule,
  ],
  controllers: [HealthController],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationIdMiddleware).forRoutes('*');
  }
}
