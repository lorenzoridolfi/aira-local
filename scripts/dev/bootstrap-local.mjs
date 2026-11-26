#!/usr/bin/env node
/**
 * Bootstrap da instalação isolada: executar uma fase por vez.
 * env: gera os .env; provision: cria os recursos AWS locais;
 * migrate-sql: aplica as migrações SQL adicionais do api-app após Prisma.
 * Os destinos esperados vêm do perfil de teste e do ambiente privado.
 */

import { readFileSync, writeFileSync, copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { provisionAws, validateLocalTargets } from './provision-aws.mjs';
import { readVaultKey, decryptEnvs } from './env-vault.mjs';
import { applyApiAppSqlMigrations } from './apply-api-app-sql-migrations.mjs';

const log = (...args) => console.log('[bootstrap-local]', ...args);

// ─── .env helpers ───────────────────────────────────────────────────────────

/** Parseia uma string no formato .env e retorna um objeto {KEY: value}. */
function parseEnvString(content) {
  const result = {};
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    result[trimmed.slice(0, eqIdx).trim()] = trimmed.slice(eqIdx + 1).trim();
  }
  return result;
}

/** Lê um arquivo .env e retorna um objeto {KEY: value}. */
function parseEnvFile(filePath) {
  if (!existsSync(filePath)) return {};
  return parseEnvString(readFileSync(filePath, 'utf8'));
}

/** Cria backup do .env existente com timestamp (ex: .env.bak.20260513-143022). */
function backupEnvFile(filePath) {
  if (!existsSync(filePath)) return;
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const backupPath = `${filePath}.bak.${stamp}`;
  copyFileSync(filePath, backupPath);
  log(`  backup: ${backupPath}`);
}

/** Escreve um objeto {KEY: value} como arquivo .env. */
function writeEnvFile(filePath, entries) {
  mkdirSync(dirname(filePath), { recursive: true });
  const content = Object.entries(entries)
    .map(([k, v]) => `${k}=${v}`)
    .join('\n') + '\n';
  writeFileSync(filePath, content, 'utf8');
}

// Apps cujo .env deve conter exclusivamente as vars de conexão ao Secrets Manager.
// Todo o restante da configuração vive no secret local/aira/app.
const RESTRICTED_API_APPS = new Set([
  'apps/api-app/.env',
  'apps/api-auth/.env',
  'apps/api-gateway/.env',
  'apps/api-personas-sinteticas-quali/.env',
  // `apps/api-ai-squad/.env` NÃO entra aqui: desde a spec
  // `ai-squad-database-url-secret-only` esse serviço lê banco e credenciais SÓ do
  // Secret Manager, e o template genérico só o encheria de vars que ele ignora —
  // apagando, de quebra, o cabeçalho que documenta de onde vem sua config.
]);

// ─── Vault-based sync ───────────────────────────────────────────────────────

/**
 * Descriptografa scripts/dev/envs.enc e grava cada .env no lugar correto.
 * Para as APIs restritas (RESTRICTED_API_APPS), grava apenas as 6 vars de
 * conexão ao Secrets Manager — o vault não sobrescreve esse contrato, e apps
 * ausentes do vault também são cobertas.
 * Para os demais apps, preserva vars existentes e mescla com o vault.
 *
 * Os SEGREDOS das apps restritas vêm do `.env` da raiz, não do vault: foi para lá que
 * saíram as credenciais que antes eram literais no `buildApiEnv` (DSEC-01). O vault
 * continua mandando no conteúdo das apps não-restritas.
 */
function syncFromVault(repoRoot, vaultFile, vaultKey) {
  log('descriptografando vault (AES-256-GCM + scrypt)...');
  const vault = JSON.parse(readFileSync(vaultFile, 'utf8'));
  const snapshot = JSON.parse(decryptEnvs(vault, vaultKey));
  const rootEnv = parseEnvFile(join(repoRoot, '.env'));

  // Inclui apps restritas mesmo que ausentes do vault
  const rels = new Set([...Object.keys(snapshot), ...RESTRICTED_API_APPS]);

  for (const rel of rels) {
    const filePath = join(repoRoot, rel);

    let envEntries;
    if (RESTRICTED_API_APPS.has(rel)) {
      const existingEnv = parseEnvFile(filePath);
      envEntries = buildApiEnv(rootEnv, existingEnv);
    } else {
      const existingEnv = parseEnvFile(filePath);
      const vaultEnv = parseEnvString(snapshot[rel] ?? '');
      envEntries = { ...existingEnv, ...vaultEnv };
    }

    const mergedContent = Object.entries(envEntries).map(([k, v]) => `${k}=${v}`).join('\n') + '\n';
    backupEnvFile(filePath);
    mkdirSync(dirname(filePath), { recursive: true });
    writeFileSync(filePath, mergedContent, 'utf8');
    log(`sincronizado: ${rel}`);
  }
}

// ─── Template-based sync (fallback) ─────────────────────────────────────────

/**
 * Segredos que saem do `.env` da raiz — nunca literais aqui (DSEC-01).
 *
 * `DATABASE_URL` é a fonte ÚNICA do banco das APIs: o bootstrap a copia para os `.env`
 * delas e o provision-aws, para o secret `local/aira/app`. Nenhum valor fixo no código.
 */
const REQUIRED_SECRETS = ['AZURE_OPENAI_API_KEY', 'DATABASE_URL'];

/**
 * Lê os segredos obrigatórios do `.env` da raiz e ABORTA listando tudo que falta.
 *
 * Até 2026-07-20 estes valores eram credenciais reais escritas neste arquivo, que é
 * versionado — um `git clone` entregava a chave do Azure e a senha do RDS. O fallback
 * silencioso é exatamente o que escondia o problema, então a ausência agora é erro.
 */
function requireSecrets(rootEnv) {
  const missing = REQUIRED_SECRETS.filter((key) => !rootEnv[key]);
  if (missing.length) {
    throw new Error(
      `[bootstrap-local] credenciais ausentes: ${missing.join(', ')}.\n` +
      `  Preencha-as no .env da raiz do repositório (ver .env.example).\n` +
      `  Elas não têm mais valor padrão no código, por serem segredo.`
    );
  }
  return Object.fromEntries(REQUIRED_SECRETS.map((key) => [key, rootEnv[key]]));
}

function buildApiEnv(rootEnv, existingEnv) {
  const secrets = requireSecrets(rootEnv);
  return {
    AWS_REGION: rootEnv.AWS_REGION,
    AWS_ENDPOINT_URL: rootEnv.AWS_ENDPOINT_URL,
    AWS_ACCESS_KEY_ID: rootEnv.AWS_ACCESS_KEY_ID,
    AWS_SECRET_ACCESS_KEY: rootEnv.AWS_SECRET_ACCESS_KEY,
    AWS_SECRET_ARN: '',
    DATABASE_URL: secrets.DATABASE_URL,
    // USE_SERVERLESS_RAG_PIPELINE: 'false',
    // MAX_CONCURRENT_INDEXING: '3',
    // TEXTRACT_FALLBACK_LOCAL: 'true',
    // EMBEDDING_PROVIDER: 'bedrock',
    // BEDROCK_EMBEDDING_MODEL_ID: 'cohere.embed-v4:0',
    // BEDROCK_LLM_MODEL_ID: 'arn:aws:bedrock:us-east-1:546494700342:application-inference-profile/sqzfdwp64zwq',
    // BEDROCK_AWS_PROFILE: '546494700342_AIRA-DEV',
    // EMBEDDING_DIMENSIONS: '1536',
    // LLM_PROVIDER: 'azure',
    // AZURE_OPENAI_ENDPOINT: 'https://aira.openai.azure.com/',
    // AZURE_OPENAI_API_KEY: secrets.AZURE_OPENAI_API_KEY,
    // AZURE_OPENAI_CHAT_DEPLOYMENT: 'gpt-5.4',
    // AZURE_OPENAI_EMBEDDING_DEPLOYMENT: '',
    // LLM_PROVIDER: 'litellm',
    // EMBEDDING_PROVIDER: 'litellm',
    // LITELLM_BASE_URL: 'https://ai-gateway.mjvmobile.com.br/v1',
    // LITELLM_API_KEY: rootEnv.LITELLM_API_KEY,
    // LITELLM_CHAT_MODEL: 'aira-gpt-5.4',
    // LITELLM_EMBEDDING_MODEL: 'aira-cohere-embed-v4',
  };
}

function buildWebEnv(rootEnv) {
  return {
    VITE_API_URL: 'http://localhost:3000',
    VITE_GOOGLE_CLIENT_ID: rootEnv.GOOGLE_CLIENT_ID ?? '',
  };
}


/** Gera .env a partir do root .env como fonte de verdade (sem vault). */
function syncFromTemplates(repoRoot) {
  const rootEnv = parseEnvFile(join(repoRoot, '.env'));

  const apps = [
    { rel: 'apps/api-app/.env',                       build: buildApiEnv },
    { rel: 'apps/api-auth/.env',                      build: buildApiEnv },
    { rel: 'apps/api-gateway/.env',                   build: buildApiEnv },
    { rel: 'apps/web/.env',                           build: (r) => buildWebEnv(r) },
    { rel: 'apps/api-personas-sinteticas-quali/.env', build: buildApiEnv },
  ];

  for (const { rel, build } of apps) {
    const filePath = join(repoRoot, rel);
    const existingEnv = parseEnvFile(filePath);
    backupEnvFile(filePath);
    writeEnvFile(filePath, build(rootEnv, existingEnv));
    log(`sincronizado: ${rel}`);
  }
}

// ─── Orchestrator ────────────────────────────────────────────────────────────

function syncEnvFiles(repoRoot) {
  const vaultFile = join(repoRoot, 'scripts', 'dev', 'envs.enc');
  const vaultKey = readVaultKey();

  if (!vaultKey) throw new Error('.vault-key da instalação de teste ausente');
  if (existsSync(vaultFile)) syncFromVault(repoRoot, vaultFile, vaultKey);
  else syncFromTemplates(repoRoot);
}

function configureHostApps(repoRoot, rootEnv) {
  const services = [
    ['api-app', rootEnv.API_APP_URL],
    ['api-auth', rootEnv.API_AUTH_URL],
    ['api-gateway', rootEnv.API_GATEWAY_URL],
  ];
  for (const [app, url] of services) {
    const target = new URL(url);
    const file = join(repoRoot, 'apps', app, '.env');
    const env = parseEnvFile(file);
    writeEnvFile(file, { ...env, HOST: target.hostname, PORT: target.port,
      API_APP_URL: rootEnv.API_APP_URL, API_AUTH_URL: rootEnv.API_AUTH_URL,
      API_AI_SQUAD_URL: rootEnv.API_AI_SQUAD_URL });
  }
  const file = join(repoRoot, 'apps', 'api-ai-squad', '.env');
  const template = parseEnvFile(join(repoRoot, 'apps', 'api-ai-squad', '.env.example'));
  const target = new URL(rootEnv.API_AI_SQUAD_URL);
  writeEnvFile(file, {
    ...template, ...parseEnvFile(file),
    DATABASE_URL: rootEnv.DATABASE_URL,
    REDIS_URL: rootEnv.REDIS_URL,
    APP_MODE: 'api', AUTH_ENABLED: 'true', LLM_PROVIDER: 'azure_openai',
    API_HOST: target.hostname, API_PORT: target.port,
    AWS_ENDPOINT_URL: rootEnv.AWS_ENDPOINT_URL, AWS_REGION: rootEnv.AWS_REGION,
    AWS_ACCESS_KEY_ID: rootEnv.AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY: rootEnv.AWS_SECRET_ACCESS_KEY,
    API_APP_URL: rootEnv.API_APP_URL,
  });
}

async function main() {
  const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const rootEnv = parseEnvFile(join(repoRoot, '.env'));
  validateLocalTargets(rootEnv);
  validateLocalTargets({ ...rootEnv, ...process.env });
  const phase = process.argv[2];
  if (phase === 'env') {
    requireSecrets(rootEnv);
    syncEnvFiles(repoRoot);
    configureHostApps(repoRoot, rootEnv);
  } else if (phase === 'provision') {
    await provisionAws();
  } else if (phase === 'migrate-sql') {
    const db = new URL(rootEnv.DATABASE_URL);
    const done = applyApiAppSqlMigrations({ container: process.env.POSTGRES_CONTAINER,
      db: db.pathname.slice(1), user: decodeURIComponent(db.username) });
    log('migrações SQL aplicadas:', done);
  } else {
    throw new Error('fase obrigatória: env, provision ou migrate-sql');
  }
}

main()
  .then(() => {
    log('bootstrap concluído.');
  })
  .catch((err) => {
    const isConnRefused = err?.code === 'ECONNREFUSED' ||
      (err instanceof AggregateError && err.errors?.some(e => e?.code === 'ECONNREFUSED'));
    if (isConnRefused) {
      console.error('[bootstrap-local] erro: não foi possível conectar ao LocalStack (localhost:4566).');
      console.error('[bootstrap-local] certifique-se de que o Docker está rodando e execute: docker compose up -d');
    } else {
      console.error('[bootstrap-local] erro:', err.message || err.errors?.map(e => e.message).join(', ') || String(err));
    }
    process.exit(1);
  });
