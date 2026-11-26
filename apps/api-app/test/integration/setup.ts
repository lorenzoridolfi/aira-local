import { execSync } from 'child_process';
import * as path from 'path';
import * as fs from 'fs';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { SCENARIO_CATALOG } from '../../prisma/seed';

export default async function globalSetup() {
  // Carregar .env.test se existir
  const envTestPath = path.resolve(__dirname, '../../.env.test');
  if (fs.existsSync(envTestPath)) {
    const lines = fs.readFileSync(envTestPath, 'utf8').split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      const value = trimmed.slice(eqIdx + 1).trim();
      process.env[key] = value;
    }
  }

  const testDbUrl =
    process.env.DATABASE_URL ?? 'postgresql://aira:aira@localhost:5432/aira_app_test';

  process.env.DATABASE_URL = testDbUrl;

  const appRoot = path.resolve(__dirname, '../../');

  // Executar migrations no banco de teste
  execSync('pnpm prisma migrate deploy', {
    cwd: appRoot,
    env: { ...process.env, DATABASE_URL: testDbUrl },
    stdio: 'inherit',
  });

  // Seed dos cenários estáticos (idempotente)
  // Prisma v7 usa driver adapter (PrismaPg), igual ao PrismaService de produção.
  const adapter = new PrismaPg({ connectionString: testDbUrl });
  const prisma = new PrismaClient({ adapter });

  try {
    for (const scenario of SCENARIO_CATALOG) {
      await prisma.emailScenario.upsert({
        where: { id: scenario.id },
        create: scenario,
        update: { label: scenario.label },
      });
    }
  } finally {
    await prisma.$disconnect();
  }
}
