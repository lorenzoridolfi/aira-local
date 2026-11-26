import { Module } from '@nestjs/common';
import Redis from 'ioredis';
import { env } from '../../config/env';
import { PASSWORD_RESET_TOKEN_PORT, REFRESH_TOKEN_STORE_PORT } from '../../config/constants';
import { RedisTokenClient } from './redis-token.client';
import { RedisRefreshTokenStore } from './redis-refresh-token.store';
import { createBootstrapLogger, type BootstrapLogger } from '../../config/bootstrap-logger';

type RedisEventEmitter = {
  on(event: string, listener: (...args: never[]) => void): unknown;
};

/**
 * Registra logs estruturados do ciclo de vida da conexão Redis. Vão para stdout
 * em JSON (Fluent Bit → CloudWatch). NUNCA loga `REDIS_URL` (pode conter
 * credenciais). O evento `error` apenas registra — ioredis reconecta sozinho e
 * não derrubamos o boot por causa disso.
 */
export function attachRedisLogging<T extends RedisEventEmitter>(
  client: T,
  logger: BootstrapLogger,
): T {
  client.on('ready', () => {
    logger.info({ event: 'redis_connected' }, 'Redis connection ready');
  });
  client.on('error', (err: Error) => {
    logger.error({ event: 'redis_error', err: err.message }, 'Redis connection error');
  });
  return client;
}

@Module({
  providers: [
    {
      provide: 'REDIS_CLIENT',
      useFactory: () => attachRedisLogging(new Redis(env.REDIS_URL), createBootstrapLogger()),
    },
    {
      provide: PASSWORD_RESET_TOKEN_PORT,
      useClass: RedisTokenClient,
    },
    {
      provide: REFRESH_TOKEN_STORE_PORT,
      useClass: RedisRefreshTokenStore,
    },
  ],
  exports: ['REDIS_CLIENT', PASSWORD_RESET_TOKEN_PORT, REFRESH_TOKEN_STORE_PORT],
})
export class RedisModule {}
