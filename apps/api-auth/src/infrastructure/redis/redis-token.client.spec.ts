import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Redis } from 'ioredis';
import { RedisTokenClient } from './redis-token.client';

const TOKEN = 'tok-123';
const KEY = `pwdreset:${TOKEN}`;
const TTL_SECONDS = 7200;

function makeClient() {
  const hset = vi.fn().mockResolvedValue(1);
  const expire = vi.fn().mockResolvedValue(1);
  const hgetall = vi.fn();
  const redis = { hset, expire, hgetall } as unknown as Redis;
  return { hset, expire, hgetall, client: new RedisTokenClient(redis) };
}

describe('RedisTokenClient', () => {
  beforeEach(() => {
    vi.useRealTimers();
  });

  describe('save', () => {
    it('grava e-mail, used=0 e createdAt sob o prefixo pwdreset:', async () => {
      const { hset, client } = makeClient();
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-08-04T12:00:00.000Z'));

      await client.save(TOKEN, 'alice@customer.com');

      expect(hset).toHaveBeenCalledWith(KEY, {
        email: 'alice@customer.com',
        used: '0',
        createdAt: String(Date.parse('2026-08-04T12:00:00.000Z')),
      });
    });

    it('aplica o TTL de 2h na mesma chave', async () => {
      const { expire, client } = makeClient();

      await client.save(TOKEN, 'alice@customer.com');

      expect(expire).toHaveBeenCalledWith(KEY, TTL_SECONDS);
    });
  });

  describe('findByToken', () => {
    it('devolve a entrada com used booleano e createdAt numérico', async () => {
      const { hgetall, client } = makeClient();
      hgetall.mockResolvedValue({
        email: 'alice@customer.com',
        used: '0',
        createdAt: '1754308800000',
      });

      await expect(client.findByToken(TOKEN)).resolves.toEqual({
        email: 'alice@customer.com',
        used: false,
        createdAt: 1754308800000,
      });
      expect(hgetall).toHaveBeenCalledWith(KEY);
    });

    it("traduz used='1' para true", async () => {
      const { hgetall, client } = makeClient();
      hgetall.mockResolvedValue({ email: 'a@b.com', used: '1', createdAt: '1' });

      await expect(client.findByToken(TOKEN)).resolves.toMatchObject({ used: true });
    });

    // Os dois ramos do guard `!data?.['email']`, que a onda do Sonar reescreveu de
    // `!data || !data['email']` (typescript:S6582). Ambos precisam continuar
    // devolvendo `null` — é o que separa "token inexistente" de "token válido".
    it('devolve null quando a chave não existe (hgetall entrega objeto vazio)', async () => {
      const { hgetall, client } = makeClient();
      hgetall.mockResolvedValue({});

      await expect(client.findByToken(TOKEN)).resolves.toBeNull();
    });

    it('devolve null quando o hash existe mas não tem email', async () => {
      const { hgetall, client } = makeClient();
      hgetall.mockResolvedValue({ used: '0', createdAt: '1' });

      await expect(client.findByToken(TOKEN)).resolves.toBeNull();
    });

    it('devolve null quando o cliente entrega nulo', async () => {
      const { hgetall, client } = makeClient();
      hgetall.mockResolvedValue(null);

      await expect(client.findByToken(TOKEN)).resolves.toBeNull();
    });
  });

  describe('markAsUsed', () => {
    it("marca used='1' sem tocar nos demais campos", async () => {
      const { hset, client } = makeClient();

      await client.markAsUsed(TOKEN);

      expect(hset).toHaveBeenCalledWith(KEY, 'used', '1');
    });
  });
});
