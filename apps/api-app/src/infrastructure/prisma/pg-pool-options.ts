import type { PoolConfig } from 'pg';

/**
 * Opções de `Pool` do `pg` para a DATABASE_URL — fonte ÚNICA da regra de SSL,
 * compartilhada pelo pool do Prisma e pelo do pgvector.
 *
 * RDS usa certificado auto-assinado e recusa conexão sem TLS (pg_hba "no
 * encryption"); SSL é necessário apenas para hosts remotos. host.docker.internal
 * é o alias do host Docker em dev local (Postgres do compose, sem SSL) — tratar
 * como local, senão o pool força SSL e a conexão falha.
 */
export function pgPoolOptions(connectionString: string): PoolConfig {
  const isRemote = !/localhost|127\.0\.0\.1|host\.docker\.internal/.test(connectionString);
  return { connectionString, ...(isRemote ? { ssl: { rejectUnauthorized: false } } : {}) };
}
