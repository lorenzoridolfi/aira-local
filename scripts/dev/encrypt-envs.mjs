#!/usr/bin/env node
/**
 * Captura os arquivos .env de cada app e os criptografa em scripts/dev/envs.enc
 * para ser commitado no repositório.
 *
 * Pré-requisito: scripts/dev/.vault-key deve existir.
 *
 * ─── Como gerar o .vault-key (faça apenas uma vez) ───────────────────────────
 *
 *   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))" \
 *     > scripts/dev/.vault-key
 *
 * Guarde o conteúdo do .vault-key em lugar seguro (1Password, etc.) e
 * compartilhe com os devs. NUNCA commite .vault-key no repositório.
 *
 * ─── Fluxo do admin ──────────────────────────────────────────────────────────
 *
 *   1. Gere .vault-key (uma vez)
 *   2. Configure seus .env locais normalmente
 *   3. pnpm infra:encrypt   ← este script
 *   4. git commit scripts/dev/envs.enc
 *   5. Compartilhe .vault-key com os devs via canal seguro
 *
 * ─── Fluxo do dev ────────────────────────────────────────────────────────────
 *
 *   1. Receba o .vault-key do admin → coloque em scripts/dev/.vault-key
 *   2. pnpm infra:bootstrap          ← descriptografa e grava os .env
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readVaultKey, encryptEnvs, vaultKeyPath } from './env-vault.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(here, '..', '..');
const VAULT_FILE = join(here, 'envs.enc');
const log = (...a) => console.log('[encrypt-envs]', ...a);

const APP_ENVS = [
  'apps/api-app/.env',
  'apps/api-auth/.env',
  'apps/api-gateway/.env',
  'apps/web/.env',
  'apps/api-personas-sinteticas-quali/.env',
];

const key = readVaultKey();
if (!key) {
  console.error('[encrypt-envs] .vault-key não encontrado ou inválido em:');
  console.error(`  ${vaultKeyPath()}`);
  console.error('');
  console.error('  Gere com:');
  console.error('    node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))" > scripts/dev/.vault-key');
  process.exit(1);
}

const snapshot = {};
for (const rel of APP_ENVS) {
  const filePath = join(REPO_ROOT, rel);
  if (existsSync(filePath)) {
    snapshot[rel] = readFileSync(filePath, 'utf8');
    log(`capturado: ${rel}`);
  } else {
    log(`⚠ não encontrado (pulando): ${rel}`);
  }
}

if (Object.keys(snapshot).length === 0) {
  console.error('[encrypt-envs] nenhum .env encontrado.');
  console.error('  Configure os .env localmente antes de criptografar.');
  process.exit(1);
}

log('criptografando com AES-256-GCM + scrypt...');
const vault = encryptEnvs(JSON.stringify(snapshot), key);
writeFileSync(VAULT_FILE, JSON.stringify(vault, null, 2) + '\n', 'utf8');

log(`vault gravado: ${VAULT_FILE}`);
log('');
log('Próximos passos:');
log('  git add scripts/dev/envs.enc && git commit -m "chore: atualiza vault de envs"');
log('  Compartilhe scripts/dev/.vault-key via canal seguro (NUNCA no git)');
