import { execSync } from 'node:child_process';
import * as path from 'node:path';

// Reaproveita o loader único de .env.test: carrega o arquivo e garante DATABASE_URL.
// (Antes havia um parser hand-rolled duplicado aqui e em load-env.ts.)
import './load-env';

// Roda `prisma migrate deploy` (idempotente). Seed não é necessário aqui — a lista
// de planos retorna 200 mesmo com a tabela vazia.
export default async function globalSetup() {
  const testDbUrl =
    process.env.DATABASE_URL ??
    'postgresql://aira:aira@localhost:5432/aira_app_test';

  process.env.DATABASE_URL = testDbUrl;

  const appRoot = path.resolve(__dirname, '../../');

  execSync('pnpm prisma migrate deploy', {
    cwd: appRoot,
    env: { ...process.env, DATABASE_URL: testDbUrl },
    stdio: 'inherit',
  });
}
