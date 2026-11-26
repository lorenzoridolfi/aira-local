#!/usr/bin/env node
/**
 * Seed idempotente de um usuário de teste com senha (argon2id) para UAT do login local.
 *
 * O login por e-mail/senha (api-auth → api-app /internal/users/verify-credentials) exige
 * um usuário com `password_hash`. Os usuários reais vêm do Google SSO (sem senha), então
 * para testar o fluxo local criamos um usuário "cliente" dedicado.
 *
 * Uso: fornecer DATABASE_URL, WEB_SEARCH_LOCAL_DATABASE_URL, SEED_USER_EMAIL,
 * SEED_USER_PASSWORD, SEED_USER_ROLE, SEED_USER_NAME, SEED_TENANT_SLUG e
 * SEED_TENANT_NAME no ambiente privado da instalação de teste.
 *
 * Idempotente: upsert por (tenant_id, email). Re-rodar só atualiza o hash/role/status.
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

const here = dirname(fileURLToPath(import.meta.url));
const apiApp = resolve(here, '../../apps/api-app');
// argon2 e pg vivem no node_modules do api-app
const require = createRequire(resolve(apiApp, 'package.json'));
const argon2 = require('argon2');
const { Client } = require('pg');

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`variável ausente: ${name}`);
  return value;
}

const EMAIL = required('SEED_USER_EMAIL');
const PASSWORD = required('SEED_USER_PASSWORD');
const ROLE = required('SEED_USER_ROLE');
const NAME = required('SEED_USER_NAME');
const TENANT_SLUG = required('SEED_TENANT_SLUG');
const TENANT_NAME = required('SEED_TENANT_NAME');

async function main() {
  const url = required('DATABASE_URL');
  if (url !== required('WEB_SEARCH_LOCAL_DATABASE_URL')) {
    throw new Error('DATABASE_URL não corresponde à instalação isolada');
  }
  const target = new URL(url);
  if (target.hostname !== '127.0.0.1') throw new Error('banco não local');
  console.log('→ DB:', target.host + target.pathname);

  const hash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
  const c = new Client({ connectionString: url });
  await c.connect();
  try {
    // 1) tenant de teste (idempotente por slug). id/updated_at são geridos pelo
    // Prisma na aplicação — não há default no banco, então os fornecemos aqui.
    const t = await c.query(
      `INSERT INTO tenants (id, name, slug, status, updated_at)
       VALUES ($1, $2, $3, 'trial', now())
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, updated_at = now()
       RETURNING id`,
      [randomUUID(), TENANT_NAME, TENANT_SLUG],
    );
    const tenantId = t.rows[0].id;
    console.log('✓ tenant', TENANT_SLUG, tenantId);

    // 2) usuário de teste (idempotente por (tenant_id, email))
    const u = await c.query(
      `INSERT INTO users (id, tenant_id, email, name, app_role, status, password_hash, updated_at)
       VALUES ($1, $2, $3, $4, $5, 'active', $6, now())
       ON CONFLICT (tenant_id, email)
       DO UPDATE SET password_hash = EXCLUDED.password_hash,
                     app_role = EXCLUDED.app_role,
                     status = 'active',
                     updated_at = now()
       RETURNING id, email, app_role, status`,
      [randomUUID(), tenantId, EMAIL, NAME, ROLE, hash],
    );
    const row = u.rows[0];
    console.log('✓ user ', row.email, row.app_role, row.status, 'id=' + row.id);

    // 3) sanidade: o hash confere com a senha
    const ok = await argon2.verify(hash, PASSWORD);
    if (!ok) throw new Error('argon2.verify falhou');
    console.log('✓ argon2.verify:', ok);
  } finally {
    await c.end();
  }
}

main().catch((e) => {
  console.error('ERRO:', e.message);
  process.exit(1);
});
