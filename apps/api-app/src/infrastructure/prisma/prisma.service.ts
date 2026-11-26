import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { pgPoolOptions } from './pg-pool-options';

/**
 * PrismaService com injeção obrigatória de tenant_id por request.
 *
 * Uso: controller/use case chama `prisma.withTenant(tenantId, async (tx) => {...})`.
 * Dentro da callback, toda query roda com `SET LOCAL app.tenant_id` aplicado,
 * o que ativa a policy RLS das tabelas tenant-scoped.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    const pool = new Pool(pgPoolOptions(process.env.DATABASE_URL!));
    super({ adapter: new PrismaPg(pool) });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  async withTenant<T>(tenantId: string, fn: (tx: PrismaClient) => Promise<T>): Promise<T> {
    if (!/^[0-9a-f-]{36}$/i.test(tenantId)) {
      throw new Error('invalid tenantId format');
    }
    return this.$transaction(async (tx: Prisma.TransactionClient) => {
      await tx.$executeRawUnsafe(`SET LOCAL app.tenant_id = '${tenantId}'`);
      return fn(tx as unknown as PrismaClient);
    });
  }
}
