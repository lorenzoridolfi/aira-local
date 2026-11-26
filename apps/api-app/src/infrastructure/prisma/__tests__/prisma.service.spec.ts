import { describe, it, expect, vi } from 'vitest';
import { PrismaService } from '../prisma.service';

// ⚠️ ESTE SPEC NÃO INSTANCIA O PrismaService, e a razão é a mesma que torna o teste
// necessário: o construtor abre um `Pool` do `pg` a partir de `process.env.DATABASE_URL`.
// Instanciar num teste unitário amarraria a suíte a um banco — exatamente o que a suíte
// unitária deste serviço não pode ter (o CI roda sem Postgres desde 15/08).
//
// A saída é chamar os métodos do PROTÓTIPO com um `this` controlado. Funciona porque
// nenhum deles usa estado do construtor: todos falam com `this.$transaction`,
// `this.$connect` e `this.$disconnect`, que o PrismaClient expõe.
//
// O que se prova aqui é `withTenant`, e ele é uma fronteira de segurança, não um utilitário:
// o `tenantId` entra por INTERPOLAÇÃO STRING num `$executeRawUnsafe`. O que impede injeção
// de SQL é só o formato de UUID validado antes. Se a guarda cair, cai a RLS junto —
// `SET LOCAL app.tenant_id` é o que ativa a policy de toda tabela tenant-scoped.

/* eslint-disable @typescript-eslint/no-explicit-any */

const TENANT = '3f2a1b4c-5d6e-4f70-8a91-2c3d4e5f6071';

/** `this` mínimo para os métodos do protótipo: só o que eles de fato usam. */
function fakeThis(over: Record<string, unknown> = {}) {
  const executeRawUnsafe = vi.fn().mockResolvedValue(0);
  const tx = { $executeRawUnsafe: executeRawUnsafe };
  return {
    executeRawUnsafe,
    tx,
    self: {
      $connect: vi.fn().mockResolvedValue(undefined),
      $disconnect: vi.fn().mockResolvedValue(undefined),
      $transaction: vi.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(tx)),
      ...over,
    } as any,
  };
}

describe('PrismaService', () => {
  describe('ciclo de vida do módulo', () => {
    it('onModuleInit conecta', async () => {
      const { self } = fakeThis();

      await PrismaService.prototype.onModuleInit.call(self);

      expect(self.$connect).toHaveBeenCalledTimes(1);
    });

    it('onModuleDestroy desconecta', async () => {
      const { self } = fakeThis();

      await PrismaService.prototype.onModuleDestroy.call(self);

      expect(self.$disconnect).toHaveBeenCalledTimes(1);
    });

    it('propaga a falha de conexão em vez de subir o módulo pela metade', async () => {
      const { self } = fakeThis({
        $connect: vi.fn().mockRejectedValue(new Error('P1001 nao alcanca o banco')),
      });

      await expect(PrismaService.prototype.onModuleInit.call(self)).rejects.toThrow('P1001');
    });
  });

  describe('withTenant', () => {
    it('aplica SET LOCAL app.tenant_id antes de rodar a callback', async () => {
      const { self, executeRawUnsafe } = fakeThis();
      const ordem: string[] = [];
      executeRawUnsafe.mockImplementation(async () => {
        ordem.push('set-local');
        return 0;
      });

      await PrismaService.prototype.withTenant.call(self, TENANT, async () => {
        ordem.push('callback');
        return 'ok';
      });

      expect(executeRawUnsafe).toHaveBeenCalledWith(`SET LOCAL app.tenant_id = '${TENANT}'`);
      expect(ordem).toEqual(['set-local', 'callback']);
    });

    it('roda tudo dentro de UMA transação — SET LOCAL fora dela não valeria', async () => {
      const { self } = fakeThis();

      await PrismaService.prototype.withTenant.call(self, TENANT, async () => 'ok');

      expect(self.$transaction).toHaveBeenCalledTimes(1);
    });

    it('entrega à callback o MESMO tx em que o tenant foi fixado', async () => {
      const { self, tx } = fakeThis();
      let recebido: unknown;

      await PrismaService.prototype.withTenant.call(self, TENANT, async (t: unknown) => {
        recebido = t;
        return 'ok';
      });

      expect(recebido).toBe(tx);
    });

    it('devolve o valor da callback', async () => {
      const { self } = fakeThis();

      const resultado = await PrismaService.prototype.withTenant.call(self, TENANT, async () => ({
        linhas: 3,
      }));

      expect(resultado).toEqual({ linhas: 3 });
    });

    it('propaga a falha da callback (a transação tem de reverter)', async () => {
      const { self } = fakeThis();

      await expect(
        PrismaService.prototype.withTenant.call(self, TENANT, async () => {
          throw new Error('falhou no meio');
        })
      ).rejects.toThrow('falhou no meio');
    });

    describe('guarda de formato do tenantId', () => {
      it('aceita UUID em maiúsculas', async () => {
        const { self } = fakeThis();

        await expect(
          PrismaService.prototype.withTenant.call(self, TENANT.toUpperCase(), async () => 'ok')
        ).resolves.toBe('ok');
      });

      it.each([
        ['aspa simples fechando a string', "3f2a1b4c-5d6e-4f70-8a91-2c3d4e5f6071'"],
        ['ponto e vírgula', '3f2a1b4c-5d6e-4f70-8a91-2c3d4e5f6071;'],
        ['DROP TABLE inteiro', "x'; DROP TABLE users; --"],
        ['string vazia', ''],
        ['UUID curto', '3f2a1b4c-5d6e-4f70-8a91-2c3d4e5f607'],
        ['UUID longo', '3f2a1b4c-5d6e-4f70-8a91-2c3d4e5f60711'],
        ['caractere fora do hexa', '3f2a1b4c-5d6e-4f70-8a91-2c3d4e5f607z'],
      ])('recusa %s e NÃO abre transação', async (_caso, valor) => {
        const { self, executeRawUnsafe } = fakeThis();

        await expect(
          PrismaService.prototype.withTenant.call(self, valor, async () => 'ok')
        ).rejects.toThrow('invalid tenantId format');
        expect(self.$transaction).not.toHaveBeenCalled();
        expect(executeRawUnsafe).not.toHaveBeenCalled();
      });

      it('a callback nem chega a rodar quando o formato é recusado', async () => {
        const { self } = fakeThis();
        const callback = vi.fn();

        await expect(
          PrismaService.prototype.withTenant.call(self, 'nao-e-uuid', callback)
        ).rejects.toThrow();
        expect(callback).not.toHaveBeenCalled();
      });
    });
  });
});
