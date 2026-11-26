import { describe, it, expect, beforeEach, vi } from 'vitest';
import type Redis from 'ioredis';
import { RedisService } from '../redis.service';

// Fachada fina sobre o ioredis. O que vale travar não é "chamou o cliente", e sim as duas
// decisões que ela toma sozinha:
//
//  1. `set` com TTL usa a forma `EX` do comando — não um `expire` em seguida. A diferença
//     importa: dois comandos abrem uma janela em que a chave existe sem expiração, e se o
//     processo morre no meio ela vira permanente;
//  2. `incr` só aplica o TTL quando o contador acabou de nascer (`val === 1`). Renovar o
//     TTL a cada incremento transformaria uma janela de rate limit em janela deslizante
//     infinita — quem bate na chave sem parar nunca seria liberado.

describe('RedisService', () => {
  let client: {
    get: ReturnType<typeof vi.fn>;
    set: ReturnType<typeof vi.fn>;
    del: ReturnType<typeof vi.fn>;
    incr: ReturnType<typeof vi.fn>;
    expire: ReturnType<typeof vi.fn>;
    sadd: ReturnType<typeof vi.fn>;
    srem: ReturnType<typeof vi.fn>;
    smembers: ReturnType<typeof vi.fn>;
  };
  let service: RedisService;

  beforeEach(() => {
    client = {
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn().mockResolvedValue('OK'),
      del: vi.fn().mockResolvedValue(1),
      incr: vi.fn().mockResolvedValue(1),
      expire: vi.fn().mockResolvedValue(1),
      sadd: vi.fn().mockResolvedValue(1),
      srem: vi.fn().mockResolvedValue(1),
      smembers: vi.fn().mockResolvedValue([]),
    };
    service = new RedisService(client as unknown as Redis);
  });

  describe('get', () => {
    it('devolve o valor do cliente', async () => {
      client.get.mockResolvedValue('valor');

      await expect(service.get('chave')).resolves.toBe('valor');
      expect(client.get).toHaveBeenCalledWith('chave');
    });

    it('devolve null para chave ausente, sem traduzir para undefined', async () => {
      await expect(service.get('chave')).resolves.toBeNull();
    });
  });

  describe('set', () => {
    it('sem TTL, grava com dois argumentos', async () => {
      await service.set('chave', 'valor');

      expect(client.set).toHaveBeenCalledWith('chave', 'valor');
    });

    it('com TTL, usa a forma EX do comando (atômico)', async () => {
      await service.set('chave', 'valor', 60);

      expect(client.set).toHaveBeenCalledWith('chave', 'valor', 'EX', 60);
      expect(client.expire).not.toHaveBeenCalled();
    });

    it('TTL zero cai no caminho SEM expiração', async () => {
      // `if (ttlSeconds)` — zero é falsy. Registrado porque é fácil ler como "expira
      // imediatamente" quando na verdade é "não expira".
      await service.set('chave', 'valor', 0);

      expect(client.set).toHaveBeenCalledWith('chave', 'valor');
    });

    it('não devolve o retorno cru do Redis', async () => {
      await expect(service.set('chave', 'valor')).resolves.toBeUndefined();
    });
  });

  describe('del', () => {
    it('apaga a chave e não devolve a contagem', async () => {
      await expect(service.del('chave')).resolves.toBeUndefined();
      expect(client.del).toHaveBeenCalledWith('chave');
    });
  });

  describe('incr', () => {
    it('aplica o TTL apenas quando o contador nasce (valor 1)', async () => {
      client.incr.mockResolvedValue(1);

      const val = await service.incr('rate:ip', 60);

      expect(val).toBe(1);
      expect(client.expire).toHaveBeenCalledWith('rate:ip', 60);
    });

    it('NÃO renova o TTL nos incrementos seguintes', async () => {
      client.incr.mockResolvedValue(2);

      const val = await service.incr('rate:ip', 60);

      expect(val).toBe(2);
      expect(client.expire).not.toHaveBeenCalled();
    });

    it('sem TTL, nunca chama expire nem no primeiro incremento', async () => {
      client.incr.mockResolvedValue(1);

      await service.incr('contador');

      expect(client.expire).not.toHaveBeenCalled();
    });

    it('devolve o valor do contador', async () => {
      client.incr.mockResolvedValue(7);

      await expect(service.incr('contador')).resolves.toBe(7);
    });
  });

  describe('expire', () => {
    it('encaminha chave e TTL', async () => {
      await expect(service.expire('chave', 120)).resolves.toBeUndefined();
      expect(client.expire).toHaveBeenCalledWith('chave', 120);
    });
  });

  describe('operações de conjunto', () => {
    it('sadd repassa todos os membros e devolve quantos entraram', async () => {
      client.sadd.mockResolvedValue(2);

      await expect(service.sadd('conj', 'a', 'b')).resolves.toBe(2);
      expect(client.sadd).toHaveBeenCalledWith('conj', 'a', 'b');
    });

    it('sadd aceita um único membro', async () => {
      await service.sadd('conj', 'a');

      expect(client.sadd).toHaveBeenCalledWith('conj', 'a');
    });

    it('srem repassa todos os membros e devolve quantos saíram', async () => {
      client.srem.mockResolvedValue(1);

      await expect(service.srem('conj', 'a', 'b')).resolves.toBe(1);
      expect(client.srem).toHaveBeenCalledWith('conj', 'a', 'b');
    });

    it('smembers devolve a lista do cliente', async () => {
      client.smembers.mockResolvedValue(['a', 'b']);

      await expect(service.smembers('conj')).resolves.toEqual(['a', 'b']);
      expect(client.smembers).toHaveBeenCalledWith('conj');
    });

    it('smembers devolve lista vazia para conjunto inexistente', async () => {
      await expect(service.smembers('conj')).resolves.toEqual([]);
    });
  });
});
