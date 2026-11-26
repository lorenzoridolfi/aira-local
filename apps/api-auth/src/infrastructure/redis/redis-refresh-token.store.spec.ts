import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Redis } from 'ioredis';

// O `env` real (config/env.ts) valida vars obrigatórias via Zod e chama
// process.exit(1) se faltarem. No unit não exercitamos o schema; mockamos só o que
// a store consome (REFRESH_TOKEN_TTL). vi.mock é içado acima dos imports.
vi.mock('../../config/env', () => ({
  env: { REFRESH_TOKEN_TTL: 604800 },
}));

import { RedisRefreshTokenStore } from './redis-refresh-token.store';
import type { RefreshFamilyRecord } from '../../domain/ports/refresh-token-store.port';

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

/**
 * Fake in-memory do ioredis cobrindo o subset usado pela store: set/get/del/eval.
 * O `eval` reimplementa a lógica do script Lua de rotação em JS — assim cobrimos o
 * FLUXO (compare-and-swap, reuse, TTL preservado) no unit. A atomicidade REAL contra
 * refresh concorrente depende do Redis (execução single-threaded do Lua) e não é
 * exercida aqui — é uma garantia do servidor, não da lógica de aplicação.
 */
class FakeRedis {
  private readonly store = new Map<string, string>();
  /** TTL absoluto (epoch ms) por chave; ausência = sem expiração. */
  private readonly ttl = new Map<string, number>();

  set = vi.fn(async (key: string, value: string, mode?: string, seconds?: number) => {
    this.store.set(key, value);
    if (mode === 'EX' && typeof seconds === 'number') {
      this.ttl.set(key, Date.now() + seconds * 1000);
    } else if (mode === 'KEEPTTL') {
      // preserva o TTL existente: nada a fazer
    } else {
      this.ttl.delete(key);
    }
    return 'OK';
  });

  get = vi.fn(async (key: string) => this.store.get(key) ?? null);

  del = vi.fn(async (key: string) => {
    const had = this.store.delete(key);
    this.ttl.delete(key);
    return had ? 1 : 0;
  });

  eval = vi.fn(async (_script: string, _numKeys: number, key: string, ...args: string[]) => {
    const [presentedHash, newHash, rotatedAt] = args as [string, string, string];
    const raw = this.store.get(key);
    if (raw === undefined) return 'NOT_FOUND';
    const rec = JSON.parse(raw) as RefreshFamilyRecord;
    if (rec.currentHash !== presentedHash) {
      this.store.delete(key);
      this.ttl.delete(key);
      return 'REUSE';
    }
    rec.rotatedFrom = rec.currentHash;
    rec.currentHash = newHash;
    rec.rotatedAt = Number(rotatedAt);
    // SET ... KEEPTTL: sobrescreve valor preservando o TTL existente
    this.store.set(key, JSON.stringify(rec));
    // Lua devolve {'OK', userId, email} → ioredis entrega como array.
    return ['OK', rec.userId, rec.email];
  });

  // helpers de teste
  _raw(key: string): string | undefined {
    return this.store.get(key);
  }
  _record(key: string): RefreshFamilyRecord | undefined {
    const raw = this.store.get(key);
    return raw ? (JSON.parse(raw) as RefreshFamilyRecord) : undefined;
  }
  /**
   * Igual ao `_record`, mas para os pontos em que a ausência do registro É a falha do
   * teste. Existe para evitar o `!` no ponto de uso: `typescript:S4325` acusa a asserção
   * de desnecessária (o scanner analisa sem `strictNullChecks`) e o `tsc` do serviço, que
   * roda COM ele, acusaria o acesso a possivelmente-undefined sem ela. Uma função que
   * estreita o tipo de verdade satisfaz os dois, e falha dizendo qual chave faltou.
   */
  _recordRequerido(key: string): RefreshFamilyRecord {
    const rec = this._record(key);
    if (!rec) {
      throw new Error(`registro ausente para a chave ${key}`);
    }
    return rec;
  }
  _ttl(key: string): number | undefined {
    return this.ttl.get(key);
  }
}

describe('RedisRefreshTokenStore', () => {
  let fake: FakeRedis;
  let store: RedisRefreshTokenStore;

  beforeEach(() => {
    fake = new FakeRedis();
    store = new RedisRefreshTokenStore(fake as unknown as Redis);
  });

  describe('issue', () => {
    it('grava o registro com sha256(secret) e TTL, sem vazar o secret', async () => {
      const { familyId, secret } = await store.issue('user-1', 'user1@mjv.com.br');

      expect(familyId).toMatch(/^[0-9a-f]{64}$/);
      expect(secret).toMatch(/^[0-9a-f]{64}$/);

      const rec = fake._recordRequerido(`refresh:${familyId}`);
      expect(rec.userId).toBe('user-1');
      expect(rec.email).toBe('user1@mjv.com.br');
      expect(rec.currentHash).toBe(sha256(secret));
      expect(rec.rotatedFrom).toBeNull();
      expect(rec.createdAt).toBe(rec.rotatedAt);

      // secret em claro nunca persistido
      expect(fake._raw(`refresh:${familyId}`)).not.toContain(secret);
      // TTL definido via EX
      expect(fake._ttl(`refresh:${familyId}`)).toBeGreaterThan(Date.now());
      expect(fake.set).toHaveBeenCalledWith(
        `refresh:${familyId}`,
        expect.any(String),
        'EX',
        expect.any(Number),
      );
    });

    it('gera familyId e secret distintos a cada chamada', async () => {
      const a = await store.issue('u', 'u@x.com');
      const b = await store.issue('u', 'u@x.com');
      expect(a.familyId).not.toBe(b.familyId);
      expect(a.secret).not.toBe(b.secret);
    });
  });

  describe('rotate', () => {
    it('caminho feliz: troca o secret, atualiza currentHash/rotatedFrom e preserva o TTL', async () => {
      const { familyId, secret } = await store.issue('user-1', 'user1@mjv.com.br');
      const ttlBefore = fake._ttl(`refresh:${familyId}`);
      const prevHash = sha256(secret);

      const result = await store.rotate(familyId, secret);

      expect(result).not.toBe('REUSE');
      expect(result).not.toBe('NOT_FOUND');
      const ok = result as { secret: string; userId: string; email: string };
      expect(ok.userId).toBe('user-1');
      expect(ok.email).toBe('user1@mjv.com.br');
      const newSecret = ok.secret;
      expect(newSecret).toMatch(/^[0-9a-f]{64}$/);
      expect(newSecret).not.toBe(secret);

      const rec = fake._recordRequerido(`refresh:${familyId}`);
      expect(rec.currentHash).toBe(sha256(newSecret));
      expect(rec.rotatedFrom).toBe(prevHash);
      // TTL preservado (KEEPTTL não altera a expiração)
      expect(fake._ttl(`refresh:${familyId}`)).toBe(ttlBefore);
    });

    it('secret antigo após rotação → REUSE e família apagada', async () => {
      const { familyId, secret } = await store.issue('user-1', 'user1@mjv.com.br');
      // rotaciona uma vez; `secret` vira o secret antigo
      await store.rotate(familyId, secret);

      const reuse = await store.rotate(familyId, secret);

      expect(reuse).toBe('REUSE');
      expect(fake._raw(`refresh:${familyId}`)).toBeUndefined();
    });

    it('família inexistente → NOT_FOUND', async () => {
      const result = await store.rotate('inexistente', 'qualquer');
      expect(result).toBe('NOT_FOUND');
    });
  });

  describe('revokeFamily', () => {
    it('apaga a chave da família', async () => {
      const { familyId } = await store.issue('user-1', 'user1@mjv.com.br');
      await store.revokeFamily(familyId);
      expect(fake.del).toHaveBeenCalledWith(`refresh:${familyId}`);
      expect(fake._raw(`refresh:${familyId}`)).toBeUndefined();
    });
  });
});
