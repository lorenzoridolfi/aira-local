import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import type { IPasswordResetTokenPort, TokenEntry } from '../../domain/ports/password-reset-token.port';

const TTL_SECONDS = 7200;
const KEY_PREFIX = 'pwdreset:';

@Injectable()
export class RedisTokenClient implements IPasswordResetTokenPort {
  constructor(@Inject('REDIS_CLIENT') private readonly redis: Redis) {}

  async save(token: string, email: string): Promise<void> {
    const key = KEY_PREFIX + token;
    await this.redis.hset(key, {
      email,
      used: '0',
      createdAt: String(Date.now()),
    });
    await this.redis.expire(key, TTL_SECONDS);
  }

  async findByToken(token: string): Promise<TokenEntry | null> {
    const data = await this.redis.hgetall(KEY_PREFIX + token);
    // `hgetall` devolve `{}` para chave inexistente; o optional chain cobre também
    // o caso de o cliente devolver nulo, que era o `!data` anterior.
    if (!data?.['email']) return null;
    return {
      email: data['email'],
      used: data['used'] === '1',
      createdAt: Number(data['createdAt']),
    };
  }

  async markAsUsed(token: string): Promise<void> {
    await this.redis.hset(KEY_PREFIX + token, 'used', '1');
  }
}
