import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { env } from '../../config/env';
import type {
  IRefreshTokenStorePort,
  RefreshFamilyRecord,
  RotateResult,
} from '../../domain/ports/refresh-token-store.port';

const KEY_PREFIX = 'refresh:';

function keyFor(familyId: string): string {
  return KEY_PREFIX + familyId;
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function randomToken(): string {
  return randomBytes(32).toString('hex');
}

/**
 * Script Lua para a rotação atômica (compare-and-swap) do refresh token.
 *
 * Escolha de atomicidade: **script Lua via `redis.eval`** em vez de WATCH/MULTI/EXEC.
 * O Lua executa de forma single-threaded e indivisível no servidor Redis, então a
 * leitura do registro, a comparação do hash e a gravação do novo estado (ou o DEL de
 * reuso) acontecem como uma única operação — sem janela para a race de dois refresh
 * concorrentes na mesma família, e sem o overhead de retry do WATCH otimista.
 *
 * Contrato:
 *   KEYS[1]  = refresh:{familyId}
 *   ARGV[1]  = sha256(presentedSecret)
 *   ARGV[2]  = sha256(newSecret)
 *   ARGV[3]  = rotatedAt (epoch ms)
 * Retornos:
 *   'NOT_FOUND'                  → chave ausente
 *   'REUSE'                      → hash divergente (chave já apagada pelo script)
 *   {'OK', userId, email}        → rotação aplicada (TTL preservado via SET KEEPTTL);
 *                                  devolve a identidade da família p/ re-emitir o access
 */
const ROTATE_LUA = `
local raw = redis.call('GET', KEYS[1])
if not raw then
  return 'NOT_FOUND'
end
local rec = cjson.decode(raw)
if rec.currentHash ~= ARGV[1] then
  redis.call('DEL', KEYS[1])
  return 'REUSE'
end
rec.rotatedFrom = rec.currentHash
rec.currentHash = ARGV[2]
rec.rotatedAt = tonumber(ARGV[3])
redis.call('SET', KEYS[1], cjson.encode(rec), 'KEEPTTL')
return {'OK', rec.userId, rec.email}
`;

/**
 * Implementação Redis (ioredis) do {@link IRefreshTokenStorePort}.
 * Persiste só o `sha256(secret)`; o secret em claro nunca é gravado nem logado.
 * Reusa a mesma conexão `REDIS_CLIENT` do `RedisModule` (ver design.md).
 */
@Injectable()
export class RedisRefreshTokenStore implements IRefreshTokenStorePort {
  constructor(@Inject('REDIS_CLIENT') private readonly redis: Redis) {}

  async issue(userId: string, email: string): Promise<{ familyId: string; secret: string }> {
    const familyId = randomToken();
    const secret = randomToken();
    const now = Date.now();
    const record: RefreshFamilyRecord = {
      userId,
      email,
      currentHash: sha256(secret),
      rotatedFrom: null,
      createdAt: now,
      rotatedAt: now,
    };
    await this.redis.set(keyFor(familyId), JSON.stringify(record), 'EX', env.REFRESH_TOKEN_TTL);
    return { familyId, secret };
  }

  async rotate(familyId: string, presentedSecret: string): Promise<RotateResult> {
    const newSecret = randomToken();
    const result = (await this.redis.eval(
      ROTATE_LUA,
      1,
      keyFor(familyId),
      sha256(presentedSecret),
      sha256(newSecret),
      String(Date.now()),
    )) as string | [string, string, string];

    if (result === 'NOT_FOUND') return 'NOT_FOUND';
    if (result === 'REUSE') return 'REUSE';
    // Sucesso: o Lua devolve ['OK', userId, email].
    const [, userId, email] = result as [string, string, string];
    return { secret: newSecret, userId, email };
  }

  async revokeFamily(familyId: string): Promise<void> {
    await this.redis.del(keyFor(familyId));
  }
}
