#!/usr/bin/env node
/**
 * Provisiona recursos AWS na ministack local (https://ministack.org)
 * via AWS SDK. Espelha o que o CDK cria em staging/prod, com nomes
 * sufixados por "-local".
 *
 * Cobertura:
 *   - S3:             aira-documents-local, aira-assets-local, aira-exports-local
 *   - SQS:           sqs-events-local, sqs-ai-local, sqs-websocket-dispatch-local + DLQs
 *   - DynamoDB:      websocket_connections
 *   - Lambda:        ai-document, rag-extract-text, rag-chunk-text, rag-embed-and-store
 *   - Step Functions: aira-local-vectorize-asset
 *
 * Cross-platform e idempotente. Usa as mesmas SDK clients do api-app.
 */

import {
  S3Client,
  CreateBucketCommand,
  PutBucketVersioningCommand,
  PutBucketLifecycleConfigurationCommand,
  PutPublicAccessBlockCommand,
  HeadBucketCommand,
} from '@aws-sdk/client-s3';
import {
  SecretsManagerClient,
  CreateSecretCommand,
  UpdateSecretCommand,
  GetSecretValueCommand,
} from '@aws-sdk/client-secrets-manager';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { generateKeyPairSync } from 'node:crypto';
import { join, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const __dirname = resolve(fileURLToPath(import.meta.url), '..');
const ROOT = resolve(__dirname, '..', '..');

// A instalação isolada fornece os destinos e credenciais de infraestrutura pelo processo.
const ENDPOINT = process.env.AWS_ENDPOINT_URL;
const REGION = process.env.AWS_REGION;
const credentials = {
  accessKeyId: process.env.AWS_ACCESS_KEY_ID,
  secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
};

const log = (...args) => console.log('[provision-aws]', ...args);

function isAlreadyExists(err) {
  if (!err) return false;
  const code = err.name ?? err.Code ?? '';
  return /BucketAlready|QueueAlreadyExists|ResourceInUse|StateMachineAlreadyExists|ResourceConflict/i.test(code);
}

async function provisionS3() {
  const s3 = new S3Client({ endpoint: ENDPOINT, region: REGION, credentials, forcePathStyle: true });

  const buckets = [
    {
      name: 'aira-documents-local',
      versioning: true,
      lifecycle: {
        Rules: [
          {
            ID: 'abort-incomplete-multipart-uploads',
            Status: 'Enabled',
            Filter: {},
            AbortIncompleteMultipartUpload: { DaysAfterInitiation: 1 },
          },
        ],
      },
    },
    { name: 'aira-assets-local', versioning: true },
    { name: 'aira-exports-local', versioning: false },
  ];

  for (const b of buckets) {
    try {
      await s3.send(new HeadBucketCommand({ Bucket: b.name }));
      log(`bucket ${b.name} já existe`);
    } catch {
      try {
        await s3.send(new CreateBucketCommand({ Bucket: b.name }));
        log(`bucket ${b.name} criado`);
      } catch (err) {
        if (!isAlreadyExists(err)) throw err;
      }
    }

    await s3.send(
      new PutPublicAccessBlockCommand({
        Bucket: b.name,
        PublicAccessBlockConfiguration: {
          BlockPublicAcls: true,
          IgnorePublicAcls: true,
          BlockPublicPolicy: true,
          RestrictPublicBuckets: true,
        },
      })
    );

    if (b.versioning) {
      await s3.send(
        new PutBucketVersioningCommand({
          Bucket: b.name,
          VersioningConfiguration: { Status: 'Enabled' },
        })
      );
    }

    if (b.lifecycle) {
      await s3.send(
        new PutBucketLifecycleConfigurationCommand({
          Bucket: b.name,
          LifecycleConfiguration: b.lifecycle,
        })
      );
    }
  }
}

function parseEnvFile(filePath) {
  try {
    const content = readFileSync(filePath, 'utf-8');
    const result = {};
    for (const line of content.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      result[trimmed.slice(0, eqIdx).trim()] = trimmed.slice(eqIdx + 1).trim();
    }
    return result;
  } catch {
    return {};
  }
}

/**
 * Mescla os `.env` na ordem dada (o último vence), mas um valor VAZIO nunca
 * sobrescreve um valor já preenchido por um arquivo anterior.
 */
export function mergeEnvNonEmpty(filePaths, parse = parseEnvFile) {
  const merged = {};
  for (const filePath of filePaths) {
    for (const [key, value] of Object.entries(parse(filePath))) {
      if (value === '' && merged[key]) continue;
      merged[key] = value;
    }
  }
  return merged;
}

async function upsertSecret(smClient, secretName, secretPayload) {
  try {
    await smClient.send(new GetSecretValueCommand({ SecretId: secretName }));
    const res = await smClient.send(new UpdateSecretCommand({ SecretId: secretName, SecretString: secretPayload }));
    log(`secret ${secretName} atualizado`);
    return res.ARN;
  } catch (err) {
    if (err.name === 'ResourceNotFoundException') {
      const res = await smClient.send(new CreateSecretCommand({ Name: secretName, SecretString: secretPayload }));
      log(`secret ${secretName} criado`);
      return res.ARN;
    } else {
      throw err;
    }
  }
}

// Grava um valor resolvido (fallback aplicado) de volta no .env do api-app —
// evita que uma chave presente porém vazia (ex.: "AZURE_OPENAI_API_KEY=")
// bloqueie tanto o fallback deste script quanto o secret-loader do api-app
// (que só sobrescreve process.env quando a var está `undefined`, não vazia).
function writeApiAppEnvVar(key, value) {
  const envPath = join(ROOT, 'apps', 'api-app', '.env');
  try {
    let content = readFileSync(envPath, 'utf-8');
    const regex = new RegExp(`^${key}=.*$`, 'm');
    if (regex.test(content)) {
      content = content.replace(regex, `${key}=${value}`);
    } else {
      content = content.trimEnd() + `\n${key}=${value}\n`;
    }
    writeFileSync(envPath, content);
  } catch {
    // .env não existe ainda — será criado pelo bootstrap
  }
}

function writeApiEnvArn(arn) {
  const apiEnvPaths = [
    join(ROOT, 'apps', 'api-app', '.env'),
    join(ROOT, 'apps', 'api-auth', '.env'),
    join(ROOT, 'apps', 'api-gateway', '.env'),
    join(ROOT, 'apps', 'api-personas-sinteticas-quali', '.env'),
    // O `api-ai-squad-old` lê o secret desde `ai-squad-aws-secret-manager` (credenciais de
    // LLM) e, desde `ai-squad-sessoes-persistencia`, também o `DATABASE_URL`. Ficar fora
    // desta lista deixava o `.env` dele com um ARN que o re-provision não atualizava —
    // e o sufixo MUDA a cada recriação no LocalStack, então o sintoma era
    // `ResourceNotFoundException` no boot.
    join(ROOT, 'apps', 'api-ai-squad-old', '.env'),
    // O `api-ai-squad` lê o MESMO secret desde a AD-23 (endpoint, chave e deployment do
    // Azure OpenAI): fora desta lista, o boot falhava com o mesmo `ResourceNotFoundException`.
    join(ROOT, 'apps', 'api-ai-squad', '.env'),
  ];
  for (const envPath of apiEnvPaths) {
    try {
      let content = readFileSync(envPath, 'utf-8');
      // Remove TODAS as ocorrências antes de reescrever uma só. O `replace` com regex
      // `/m` sem `g` trocava apenas a PRIMEIRA — e num `.env` que acumulou linhas
      // duplicadas (o do `api-ai-squad-old` tinha duas), quem vence é a ÚLTIMA, que ficava
      // com o ARN velho mesmo depois do provision "ter escrito" o novo.
      const withoutArn = content
        .split('\n')
        .filter((line) => !/^AWS_SECRET_ARN=/.test(line))
        .join('\n');
      content = withoutArn.trimEnd() + `\nAWS_SECRET_ARN=${arn}\n`;
      writeFileSync(envPath, content);
    } catch {
      // .env não existe ainda — será criado pelo bootstrap
    }
  }
  log(`AWS_SECRET_ARN escrito nos .env das APIs: ${arn}`);
}

/**
 * Carrega (ou gera, na primeira execução) o par RS256 usado para assinar e
 * verificar os access tokens no dev local.
 *
 * A api-auth assina com `JWT_PRIVATE_KEY` e a api-gateway verifica offline com
 * `AUTH_JWT_PUBLIC_KEY` — os dois precisam casar. Em staging/prod as chaves vêm
 * do Secrets Manager real; no fluxo 100% local (down→up→bootstrap→dev) ninguém
 * as provisiona, então o secret saía com as chaves vazias e a gateway abortava
 * com `missing public key`.
 *
 * O par é persistido em scripts/dev/.local-jwt-keys.json (gitignored) para ser
 * estável entre re-execuções do bootstrap — assim tokens emitidos continuam
 * verificáveis após um novo provision sem reiniciar a api-auth.
 *
 * PEM em pkcs8/spki (mesmo formato esperado por jsonwebtoken e @fastify/jwt).
 */
function loadOrCreateLocalJwtKeys() {
  const keysPath = join(__dirname, '.local-jwt-keys.json');

  if (existsSync(keysPath)) {
    try {
      const { privateKey, publicKey } = JSON.parse(readFileSync(keysPath, 'utf-8'));
      if (privateKey && publicKey) {
        log('par RS256 local reutilizado de scripts/dev/.local-jwt-keys.json');
        return { privateKey, publicKey };
      }
    } catch {
      // arquivo corrompido — regenera abaixo
    }
  }

  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  writeFileSync(keysPath, JSON.stringify({ privateKey, publicKey }, null, 2));
  log('par RS256 local gerado e salvo em scripts/dev/.local-jwt-keys.json');
  return { privateKey, publicKey };
}

/**
 * Config do Crew Engine (`apps/api-ai-squad-old`) para o secret compartilhado.
 *
 * O motor não tem defaults: `src/config.py` exige cada uma destas chaves e o boot falha
 * alto, listando as faltantes, se alguma sumir. A lista aqui é o espelho de
 * `apps/api-ai-squad-old/.env.example` — as duas precisam andar juntas.
 *
 * ⚠ Toda chave leva o prefixo `CREW_`, inclusive porta, pool e schema. Este secret é
 * compartilhado: uma `API_PORT` sem prefixo seria injetada no ambiente do api-app e do
 * gateway. É a mesma razão do rename `DB_SCHEMA` → `CREW_DB_SCHEMA` (o nome sem prefixo
 * ainda casava por nome com o campo `db_schema` do pydantic e vencia em silêncio).
 *
 * O que NÃO está aqui e o motor usa mesmo assim, por já existir no payload com a mesma
 * semântica entre apps: `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_ENDPOINT`,
 * `AZURE_OPENAI_API_VERSION`, `OPENAI_API_KEY`, `REDIS_URL`, `AWS_REGION`, `DATABASE_URL`.
 */
function crewEngineSecrets(e) {
  return {
    // Servidor. 5802 é o containerPort da task definition e a porta do health check do
    // ALB; o dev local usa 5803 (a 5802 local é do api-personas).
    CREW_API_HOST: e('CREW_API_HOST', '0.0.0.0'),
    CREW_API_PORT: e('CREW_API_PORT', '5803'),

    // Banco — schema dedicado, isolado do `ai_squad` do api-ai-squad-legacy.
    CREW_DB_SCHEMA: e('CREW_DB_SCHEMA', 'crew'),
    // Schema do corpus VERSIONADO (pacote `ai_crew`), separado do `crew`. Sem esta chave
    // o `alembic upgrade head` do serviço não sobe — para migration nenhuma: o `env.py`
    // importa `ai_crew.models` (fail-loud) e o Alembic importa TODOS os arquivos de
    // `versions/` para montar o grafo, então nem um no-op passa.
    //
    // ⚠ Única chave do bloco sem o prefixo `CREW_`, e de propósito: `AI_CREW_` já é
    // prefixo distintivo (é o nome do pacote), e `CREW_AI_CREW_DB_SCHEMA` seria absurdo.
    // O risco que o prefixo evita não se aplica: o perigo era `DB_SCHEMA` casar por nome
    // com o campo `db_schema` do pydantic de outro app — `AI_CREW_DB_SCHEMA` não casa
    // com campo nenhum.
    AI_CREW_DB_SCHEMA: e('AI_CREW_DB_SCHEMA', 'ai_crew'),
    CREW_DB_POOL_SIZE: e('CREW_DB_POOL_SIZE', '5'),
    CREW_DB_MAX_OVERFLOW: e('CREW_DB_MAX_OVERFLOW', '10'),
    CREW_DB_POOL_RECYCLE: e('CREW_DB_POOL_RECYCLE', '1800'),
    CREW_DB_ECHO_SQL: e('CREW_DB_ECHO_SQL', 'false'),

    // SSE por ticket. O EventSource do browser não manda Authorization, então este HS256
    // é o que autentica o stream — e /squad/* também é alcançável direto pelo ALB.
    CREW_SSE_TICKET_SECRET:
      e('CREW_SSE_TICKET_SECRET') || e('SSE_TICKET_SECRET', 'local-dev-sse-ticket-secret-change-me'),
    CREW_SSE_TICKET_TTL: e('CREW_SSE_TICKET_TTL', '60'),

    // LLM das fases — Azure (mesmo deployment do resto da plataforma).
    CREW_LLM_PROVIDER: e('CREW_LLM_PROVIDER') || e('LLM_PROVIDER', 'azure'),
    CREW_AZURE_OPENAI_MODEL:
      e('CREW_AZURE_OPENAI_MODEL') || e('AZURE_OPENAI_CHAT_DEPLOYMENT', 'gpt-5.4'),
    // Alias das fases no gateway LiteLLM (só lido com CREW_LLM_PROVIDER=litellm). Cai no
    // LITELLM_CHAT_MODEL, o alias de chat da plataforma — não no LLM_MODEL, que é o
    // deployment do Azure e não existe no gateway. URL/key são as LITELLM_* abaixo.
    CREW_LITELLM_MODEL: e('CREW_LITELLM_MODEL') || e('LITELLM_CHAT_MODEL', 'aira-gpt-5.4'),
    CREW_LLM_TEMPERATURE: e('CREW_LLM_TEMPERATURE', '0.8'),
    CREW_LLM_MAX_TOKENS: e('CREW_LLM_MAX_TOKENS', '3500'),
    CREW_LLM_MAX_RETRIES: e('CREW_LLM_MAX_RETRIES', '6'),
    CREW_LLM_TIMEOUT: e('CREW_LLM_TIMEOUT', '120'),

    // LLM da síntese (estruturação do entregável). Também Azure: enquanto isto caía em
    // `ollama@localhost`, o entregável saía inteiro como "não disponível" no Fargate.
    CREW_SYNTH_PROVIDER: e('CREW_SYNTH_PROVIDER') || e('LLM_PROVIDER', 'azure'),
    CREW_SYNTH_MODEL:
      e('CREW_SYNTH_MODEL') || e('AZURE_OPENAI_CHAT_DEPLOYMENT', 'gpt-5.4'),
    CREW_SYNTH_MAX_TOKENS: e('CREW_SYNTH_MAX_TOKENS', '4000'),
    // Inerte em reasoning model (gpt-5*/o-series): esses rejeitam `temperature` e o
    // provider não a envia. Existe porque o motor exige a chave declarada.
    CREW_SYNTH_TEMPERATURE: e('CREW_SYNTH_TEMPERATURE', '0.2'),
    CREW_SYNTH_TIMEOUT: e('CREW_SYNTH_TIMEOUT', '300'),
    // ⚠ 5000/24000 foram dimensionados para a janela de 8192 tokens do qwen3:14b LOCAL.
    // Contra o Azure truncam o prior sem necessidade — revisar quando alguém medir.
    CREW_SYNTH_PRIOR_SECTION_MAX_CHARS: e('CREW_SYNTH_PRIOR_SECTION_MAX_CHARS', '5000'),
    CREW_SYNTH_PRIOR_MAX_CHARS: e('CREW_SYNTH_PRIOR_MAX_CHARS', '24000'),

    // Concorrência e caps de contexto das fases.
    CREW_MAX_WORKERS: e('CREW_MAX_WORKERS', '4'),
    CREW_MAX_CONCURRENT_SESSIONS: e('CREW_MAX_CONCURRENT_SESSIONS', '4'),
    CREW_ORCH_SECTION_MAX_CHARS: e('CREW_ORCH_SECTION_MAX_CHARS', '2800'),
    CREW_ORCH_CONTEXT_MAX_CHARS: e('CREW_ORCH_CONTEXT_MAX_CHARS', '12000'),

    // Corpus do crew_v1 (markdown lido como dado). Relativo resolve contra a raiz do app.
    CREW_SKILL_DIR: e('CREW_SKILL_DIR', 'crew_data'),
    // Origem do corpus: 'db' (tabelas crew_*) ou 'files' (CREW_SKILL_DIR + data/squads).
    // O local nasce em 'files': dispensa re-ingerir a cada edição do corpus, ao custo de
    // não exercitar as tabelas. Trocar para 'db' reproduz o caminho de produção.
    CREW_CORPUS_SOURCE: e('CREW_CORPUS_SOURCE', 'files'),
    CREW_DOSSIER_FILE_MAX_CHARS: e('CREW_DOSSIER_FILE_MAX_CHARS', '2500'),
    CREW_DOSSIER_MAX_CHARS: e('CREW_DOSSIER_MAX_CHARS', '6000'),

    // Coleta de consumo de LLM: um evento por resposta do provedor no ledger de custo do
    // api-app (POST /internal/llm-usage). SEMPRE ligada no motor — `CREW_LLM_USAGE_ENABLED`
    // e `CREW_LLM_USAGE_STRICT` deixaram de existir, e semeá-las aqui reintroduziria pelo
    // secret exatamente o desligamento que foi removido do código (era `false` por default
    // nas duas pontas, e o ledger ficava vazio sem ninguém decidir isso).
    //
    // Só o DESTINO segue configurável, e continua semeado porque em AWS o api-app não
    // está em `localhost`: sem esta chave o motor cai no default local e publica para
    // lugar nenhum. É o único jeito de esta feature quebrar em silêncio, e por isso o
    // boot loga a URL efetiva.
    CREW_API_APP_INTERNAL_URL:
      e('CREW_API_APP_INTERNAL_URL') || e('API_APP_URL', 'http://localhost:3001'),
  };
}

export function validateLocalTargets(env) {
  const expectedEndpoint = process.env.WEB_SEARCH_LOCAL_AWS_ENDPOINT;
  const expectedDatabase = process.env.WEB_SEARCH_LOCAL_DATABASE_URL;
  if (!expectedEndpoint || !expectedDatabase || !env.AWS_ENDPOINT_URL || !env.DATABASE_URL) {
    throw new Error('destinos AWS e PostgreSQL da instalação isolada são obrigatórios');
  }
  if (env.AWS_ENDPOINT_URL !== expectedEndpoint || new URL(expectedEndpoint).hostname !== '127.0.0.1') {
    throw new Error('AWS_ENDPOINT_URL fora da instalação isolada');
  }
  if (env.DATABASE_URL !== expectedDatabase || new URL(expectedDatabase).hostname !== '127.0.0.1') {
    throw new Error('DATABASE_URL fora da instalação isolada');
  }
}

function composeSecrets() {
  const appVars = {
    // O `.env` da RAIZ entra como base (DSEC-02): é onde vivem os segredos que antes
    // eram literais neste arquivo. Fica por último na precedência — um `.env` de app
    // que traga a mesma chave continua vencendo, como antes desta mudança.
    ...parseEnvFile(join(ROOT, '.env')),
    ...parseEnvFile(join(ROOT, 'apps', 'api-personas-sinteticas-quali', '.env')),
    ...parseEnvFile(join(ROOT, 'apps', 'api-auth', '.env')),
    ...parseEnvFile(join(ROOT, 'apps', 'api-gateway', '.env')),
    ...parseEnvFile(join(ROOT, 'apps', 'api-app', '.env')),
    ...parseEnvFile(join(ROOT, 'apps', 'api-ai-squad-old', '.env')),
  };
  // `??` não cobre chave presente porém vazia (ex.: "AZURE_OPENAI_API_KEY=" no .env),
  // caso comum quando a var foi criada sem valor — sem isso o fallback nunca é usado.
  const e = (key, fallback = '') => {
    const value = process.env[key] ?? appVars[key];
    return value === undefined || value === '' ? fallback : value;
  };

  // Segredos OBRIGATÓRIOS (DSEC-01/03). Antes cada um tinha uma credencial real como
  // fallback literal aqui — o que punha as chaves de produção num arquivo versionado.
  // Agora vêm do `.env` da raiz (gitignored) e a ausência é ERRO, não um valor padrão:
  // um fallback silencioso é justamente o que fez essas chaves vazarem.
  const missingSecrets = [];
  const requiredSecret = (key) => {
    const value = e(key);
    if (!value) missingSecrets.push(key);
    return value;
  };

  const resolvedAzureOpenAiApiKey = requiredSecret('AZURE_OPENAI_API_KEY');
  const resolvedAzureOpenAiImageKey = e('AZURE_OPENAI_IMAGE_KEY');
  const resolvedOpenAiApiKey = e('OPENAI_API_KEY');
  // `DATABASE_URL` do `.env` da RAIZ — fonte única do banco. NÃO usar `e()`: o merge
  // acima tem precedência `raiz < apps`, e o `.env` de uma app (ex.: o api-ai-squad-old, que
  // o bootstrap não reescreve) com outra URL venceria a raiz em silêncio.
  const resolvedDatabaseUrl = parseEnvFile(join(ROOT, '.env')).DATABASE_URL ?? '';
  if (!resolvedDatabaseUrl) missingSecrets.push('DATABASE_URL');
  const resolvedSesSmtpUser = e('SES_SMTP_USER');
  const resolvedSesSmtpPass = e('SES_SMTP_PASS');
  // Key do gateway LiteLLM: provider padrão de chat e embeddings do api-app (`env.ts`)
  // e default do LLM_PROVIDER compartilhado abaixo. Sem ela o api-app não sobe.
  const squadEnv = parseEnvFile(join(ROOT, 'apps', 'api-ai-squad', '.env'));
  const squadProvider = squadEnv.LLM_PROVIDER;
  const usesLiteLlm = [e('LLM_PROVIDER'), e('EMBEDDING_PROVIDER'), squadProvider].includes('litellm');
  const resolvedLiteLlmApiKey = usesLiteLlm ? requiredSecret('LITELLM_API_KEY') : e('LITELLM_API_KEY');
  for (const key of ['AZURE_OPENAI_ENDPOINT', 'AZURE_OPENAI_CHAT_DEPLOYMENT', 'CREW_AZURE_OPENAI_MODEL', 'INTERNAL_UPLOAD_TOKEN', 'GATEWAY_APP_TOKEN', 'REDIS_URL', 'API_APP_URL', 'API_AUTH_URL']) requiredSecret(key);
  if (e('LLM_PROVIDER') !== 'azure' || e('EMBEDDING_PROVIDER') !== 'disabled' || squadProvider !== 'azure_openai') {
    throw new Error('a instalação utiliza Azure OpenAI para chat, sem embeddings');
  }
  validateLocalTargets({ AWS_ENDPOINT_URL: ENDPOINT, DATABASE_URL: resolvedDatabaseUrl });
  if (!REGION || !credentials.accessKeyId || !credentials.secretAccessKey) throw new Error('credenciais AWS locais ausentes');
  for (const app of ['api-app', 'api-auth', 'api-gateway', 'api-ai-squad']) {
    const env = parseEnvFile(join(ROOT, 'apps', app, '.env'));
    validateLocalTargets({ ...env, AWS_ENDPOINT_URL: process.env.AWS_ENDPOINT_URL ?? env.AWS_ENDPOINT_URL, DATABASE_URL: process.env.DATABASE_URL ?? env.DATABASE_URL });
  }

  // Aborta ANTES de escrever qualquer .env ou tocar o LocalStack, e lista TODAS as
  // faltas de uma vez — falhar na primeira faria o operador descobrir uma por execução.
  if (missingSecrets.length) {
    throw new Error(
      `credenciais ausentes: ${missingSecrets.join(', ')}.\n` +
      `  Preencha-as no .env da raiz do repositório (${join(ROOT, '.env')}).\n` +
      `  Elas NÃO têm mais valor padrão no código: até 2026-07-20 eram credenciais\n` +
      `  reais hardcoded neste script, que é versionado. Ver .env.example.`
    );
  }

  // Par RS256 do dev local — fallback quando os .env não trazem as chaves
  // (caso padrão no fluxo 100% local, já que os .env das APIs só carregam as
  // vars de conexão ao Secrets Manager).
  const jwtKeys = loadOrCreateLocalJwtKeys();

  const resolvedAzureOpenAiEmbeddingDeployment = e('AZURE_OPENAI_EMBEDDING_DEPLOYMENT');
  const payload = {
    NODE_ENV: e('NODE_ENV', 'development'),
    LOG_LEVEL: e('LOG_LEVEL', 'info'),
    CORS_ORIGIN: e('CORS_ORIGIN', 'http://localhost:5173'),
    API_AUTH_URL: e('API_AUTH_URL', 'http://localhost:3002'),
    API_APP_URL: e('API_APP_URL', 'http://localhost:3001'),
    API_PERSONAS_URL: e('API_PERSONAS_URL', 'http://localhost:8000'),
    KEYCLOAK_BASE_URL: e('KEYCLOAK_BASE_URL', 'https://key-cloak-dev.mjvmobile.com.br'),
    KEYCLOAK_REALM: e('KEYCLOAK_REALM', 'MJV-Aira-dev'),
    KEYCLOAK_CLIENT_ID: e('KEYCLOAK_CLIENT_ID', 'mjv-aira-plataform-dev'),
    KEYCLOAK_AZP_ALLOWLIST: e('KEYCLOAK_AZP_ALLOWLIST', 'aira-auth,nest-app'),
    INTERNAL_UPLOAD_TOKEN: e('INTERNAL_UPLOAD_TOKEN'),
    GATEWAY_APP_TOKEN: e('GATEWAY_APP_TOKEN'),
    UPLOAD_MAX_FILE_SIZE_BYTES: e('UPLOAD_MAX_FILE_SIZE_BYTES', '524288000'),
    CHUNK_SIZE_MB: e('CHUNK_SIZE_MB', '5'),
    UPLOAD_PART_CONCURRENCY: e('UPLOAD_PART_CONCURRENCY', '4'),
    UPLOAD_PART_MAX_RETRIES: e('UPLOAD_PART_MAX_RETRIES', '3'),
    S3_DOCUMENTS_BUCKET: e('S3_DOCUMENTS_BUCKET', 'aira-documents-local'),
    // api-ai-squad: originais, texto extraído e resumo dos anexos da home
    // (`tenants/<t>/squad/attachments/<doc>/`). Sem eles o upload responde 503 (RAG-11).
    KNOWLEDGE_BUCKET: e('KNOWLEDGE_BUCKET', 'aira-documents-local'),
    KNOWLEDGE_BUCKET_REGION: e('KNOWLEDGE_BUCKET_REGION', 'us-east-1'),
    // api-app: embeddings via gateway LiteLLM (LITELLM_EMBEDDING_MODEL). As BEDROCK_*
    // abaixo só valem com EMBEDDING_PROVIDER=bedrock.
    EMBEDDING_PROVIDER: e('EMBEDDING_PROVIDER', 'litellm'),
    EMBEDDING_DIMENSIONS: e('EMBEDDING_DIMENSIONS', '1024'),
    // Mesmo modelo/dimensão do dev (secret dev/aira/app); a coluna vector_store.embedding é vector(1024).
    BEDROCK_EMBEDDING_MODEL_ID: e('BEDROCK_EMBEDDING_MODEL_ID', 'cohere.embed-multilingual-v3'),
    BEDROCK_AWS_PROFILE: e('BEDROCK_AWS_PROFILE', '546494700342_AIRA-DEV'),
    ENABLE_INDEXING_WORKER: e('ENABLE_INDEXING_WORKER', 'false'),
    TEXTRACT_FALLBACK_LOCAL: e('TEXTRACT_FALLBACK_LOCAL', 'true'),
    MAX_CONCURRENT_INDEXING: e('MAX_CONCURRENT_INDEXING', '3'),
    SIGNED_URL_EXPIRES_IN: e('SIGNED_URL_EXPIRES_IN', '3600'),
    SES_FROM_EMAIL: e('SES_FROM_EMAIL', 'aira@mjv.com.br'),
    SES_SMTP_HOST: e('SES_SMTP_HOST', 'email-smtp.us-east-1.amazonaws.com'),
    SES_SMTP_PORT: e('SES_SMTP_PORT', '587'),
    SES_SMTP_USER: resolvedSesSmtpUser,
    SES_SMTP_PASS: resolvedSesSmtpPass,
    FRONTEND_URL: e('FRONTEND_URL', 'http://localhost:3000'),
    // ── Convite por link de aceite (api-app) ────────────────────────────────
    // `APP_PUBLIC_URL` é a raiz do LINK que vai no e-mail de convite
    // (`${APP_PUBLIC_URL}/convite/:token`). Precisa ser a URL do FRONT — 5173,
    // a porta do `vite --port 5173` —, e não a do gateway.
    //
    // ⚠ NÃO é o mesmo que `FRONTEND_URL` acima, apesar do nome: aquela é da
    // api-auth e aponta para :3000. Unificar as duas mandaria o convidado para
    // o gateway, que não serve a tela de aceite.
    //
    // ⚠ Por que esta chave PRECISA estar aqui: `config/env.ts` lhe dá o default
    // `http://localhost:5173`, então um ambiente sem ela **sobe normalmente** e
    // só falha no e-mail, com link para `localhost` — sem erro, sem log. Este
    // bloco reescreve o secret INTEIRO, logo pôr o valor à mão no secret não
    // sobrevive à próxima execução: o lugar dele é aqui.
    APP_PUBLIC_URL: e('APP_PUBLIC_URL', 'http://localhost:5173'),
    // Janela/teto das rotas PÚBLICAS de convite (validar token e aceitar), em
    // segundos — espelham AUTH_RATE_LIMIT_TTL/_MAX da api-auth. Os defaults são
    // os mesmos de `config/env.ts`; o `z.coerce.number()` de lá aceita string.
    INVITE_RATE_LIMIT_TTL: e('INVITE_RATE_LIMIT_TTL', '60'),
    INVITE_RATE_LIMIT_MAX: e('INVITE_RATE_LIMIT_MAX', '10'),
    REDIS_URL: e('REDIS_URL'),
    DATABASE_URL: resolvedDatabaseUrl,
    INTERVIEW_MAX_WORKERS: e('INTERVIEW_MAX_WORKERS', '10'),
    AWS_SECRET_ARN: e('AWS_SECRET_ARN'),
    AWS_REGION: e('AWS_REGION', 'us-east-1'),
    // Compartilhado: api-app e quali leem `litellm`. A layer das Lambdas de persona
    // não suporta litellm e cai para openai (ver LAMBDAS_LITELLM.md).
    LLM_PROVIDER: e('LLM_PROVIDER', 'litellm'),
    LLM_MODEL: e('LLM_MODEL', 'gpt-5.4'),
    // Câmbio USD→BRL do KPI "Custo de IA" do api-app (preços em llm_model_prices são USD).
    // Sem fallback de propósito: vazio → custo R$ 0 + aviso no log do api-app.
    USD_BRL_RATE: e('USD_BRL_RATE'),
    // Só lido com LLM_PROVIDER=bedrock no api-app; vazio usa o default do `env.ts`.
    BEDROCK_LLM_MODEL_ID: e('BEDROCK_LLM_MODEL_ID'),
    AZURE_OPENAI_API_VERSION: e('AZURE_OPENAI_API_VERSION', '2025-03-01-preview'),
    // ── Crew Engine (api-ai-squad-old) ──────────────────────────────────────────
    // ⚠ O motor NÃO TEM DEFAULTS: `config.py` exige TODAS as chaves abaixo e o boot
    // falha alto (listando as faltantes) se alguma sumir. Não remova nenhuma sem
    // remover a exigência lá — antes, uma chave ausente virava `ollama@localhost`
    // silenciosamente e o sintoma só aparecia como entregável vazio, 11 min depois.
    //
    // TODAS levam o prefixo CREW_, inclusive as que parecem genéricas (porta, pool,
    // schema). O secret é COMPARTILHADO pela plataforma: um `API_PORT` ou `DB_SCHEMA`
    // sem prefixo aqui seria injetado no ambiente do api-app e do gateway também.
    //
    // Reusam chaves de mesmo nome já no payload (compartilhadas de propósito, mesma
    // semântica entre apps): AZURE_OPENAI_API_KEY/ENDPOINT/API_VERSION, OPENAI_API_KEY,
    // REDIS_URL, AWS_REGION, DATABASE_URL.
    ...crewEngineSecrets(e),
    JWT_EXPIRE_MINUTES: e('JWT_EXPIRE_MINUTES', '480'),
    ALLOWED_DOMAIN: e('ALLOWED_DOMAIN', 'mjv.com.br'),
    VECTOR_BUCKET_NAME: e('VECTOR_BUCKET_NAME', 'rag-vectors'),
    VECTOR_INDEX_NAME: e('VECTOR_INDEX_NAME', 'rag-documents'),
    CHUNK_SIZE: e('CHUNK_SIZE', '1000'),
    CHUNK_OVERLAP: e('CHUNK_OVERLAP', '200'),
    EMBEDDING_DIMENSION: e('EMBEDDING_DIMENSION', '1024'),
    PG_HOST: new URL(resolvedDatabaseUrl).hostname,
    PG_PORT: new URL(resolvedDatabaseUrl).port,
    PG_DATABASE: new URL(resolvedDatabaseUrl).pathname.slice(1),
    PG_USER: decodeURIComponent(new URL(resolvedDatabaseUrl).username),
    PG_PASSWORD: decodeURIComponent(new URL(resolvedDatabaseUrl).password),
    KEYCLOAK_PUBLIC_URL: e('KEYCLOAK_PUBLIC_URL', 'https://key-cloak-dev.mjvmobile.com.br'),
    OPENAI_API_KEY: resolvedOpenAiApiKey,
    OPENAI_EMBEDDING_MODEL: e('OPENAI_EMBEDDING_MODEL'),
    // LiteLLM (gateway do time de infra) — lidas pelo api-app, pelo quali e pelo
    // api-ai-squad quando o provider deles é litellm. LITELLM_CHAT_MODEL é o alias de
    // chat de todos (o api-ai-squad o usa no orquestrador e nos participantes).
    LITELLM_BASE_URL: e('LITELLM_BASE_URL', 'https://ai-gateway.mjvmobile.com.br/v1'),
    LITELLM_API_KEY: resolvedLiteLlmApiKey,
    LITELLM_CHAT_MODEL: e('LITELLM_CHAT_MODEL', 'aira-gpt-5.4'),
    LITELLM_EMBEDDING_MODEL: e('LITELLM_EMBEDDING_MODEL', 'aira-cohere-embed-v4'),
    AZURE_OPENAI_ENDPOINT: e('AZURE_OPENAI_ENDPOINT', 'https://aira.openai.azure.com/'),
    AZURE_OPENAI_API_KEY: resolvedAzureOpenAiApiKey,
    AZURE_OPENAI_EMBEDDING_DEPLOYMENT: resolvedAzureOpenAiEmbeddingDeployment,
    SQS_AI_QUEUE_URL: e('SQS_AI_QUEUE_URL', `${ENDPOINT}/000000000000/sqs-ai-local`),
    SQS_WEBSOCKET_DISPATCH_URL: e('SQS_WEBSOCKET_DISPATCH_URL', `${ENDPOINT}/000000000000/sqs-websocket-dispatch-local`),
    // Orquestração assíncrona de personas (scripts/dev/provision-orchestration-local.mjs).
    // Repetidas AQUI de propósito: este bloco reescreve o secret INTEIRO com UpdateSecret,
    // então rodar `provision-aws` depois do provisionamento da orquestração APAGARIA as duas
    // chaves — e a api-personas voltaria a responder 503 sem nenhuma pista do porquê.
    // Os valores são determinísticos (nome fixo de fila na ministack), então repetir é seguro.
    SQS_ORCHESTRATION_QUEUE_URL: e('SQS_ORCHESTRATION_QUEUE_URL', `${ENDPOINT}/000000000000/aira-orchestration-local`),
    INTERNAL_ORCHESTRATION_TOKEN: e('INTERNAL_ORCHESTRATION_TOKEN', 'dev-local-token'),
    STEP_FUNCTION_VECTORIZE_ARN: e('STEP_FUNCTION_VECTORIZE_ARN'),
    CLOUDFRONT_DOMAIN: e('CLOUDFRONT_DOMAIN'),
    CLOUDFRONT_KEY_PAIR_ID: e('CLOUDFRONT_KEY_PAIR_ID'),
    CLOUDFRONT_PRIVATE_KEY: e('CLOUDFRONT_PRIVATE_KEY'),
    GOOGLE_CLIENT_ID: e('GOOGLE_CLIENT_ID', '485694262172-1rjbg94aa9elamu5ogm10vjklbrf3s7v.apps.googleusercontent.com'),
    // reCAPTCHA v3 — chave secreta do backend (api-auth). A site key (pública)
    // fica no frontend (VITE_RECAPTCHA_SITE_KEY) e NÃO entra neste secret.
    // Em dev local, RECAPTCHA_ENABLED=false dispensa as chaves.
    // Obtenha em: https://www.google.com/recaptcha/admin/create (tipo: Score v3)
    RECAPTCHA_ENABLED: e('RECAPTCHA_ENABLED', 'false'),
    RECAPTCHA_SECRET_KEY: e('RECAPTCHA_SECRET_KEY', ''),
    RECAPTCHA_SCORE_THRESHOLD: e('RECAPTCHA_SCORE_THRESHOLD', '0.5'),
    // Segredos HS256 escopados a personas. Sem default eram semeados vazios, e o
    // ticket SSE de grupos (jwt.encode HS256) estourava InvalidKeyError: "HMAC key
    // must not be empty" no /grupos/stream/ticket. Na AWS o dev/aira/app já traz
    // SSE_TICKET_SECRET; aqui damos defaults dev-only para o secret local nunca
    // nascer com a cadeia de fallback (SSE_TICKET_SECRET → JWT_SECRET_PERSONAS) vazia.
    JWT_SECRET_PERSONAS: e('JWT_SECRET_PERSONAS', 'local-dev-jwt-secret-personas-change-me'),
    SSE_TICKET_SECRET: e('SSE_TICKET_SECRET', 'local-dev-sse-ticket-secret-change-me'),
    INTERMEDIATE_BUCKET: e('INTERMEDIATE_BUCKET', 'aira-documents-local'),
    BEDROCK_MODEL_ID: e('BEDROCK_MODEL_ID'),
    BEDROCK_ENDPOINT_URL: e('BEDROCK_ENDPOINT_URL', 'https://bedrock-runtime.us-east-1.amazonaws.com'),
    BEDROCK_AWS_ACCESS_KEY_ID: e('BEDROCK_AWS_ACCESS_KEY_ID'),
    BEDROCK_AWS_SECRET_ACCESS_KEY: e('BEDROCK_AWS_SECRET_ACCESS_KEY'),
    PG_SECRET_ARN: e('PG_SECRET_ARN'),
    VITE_API_URL: e('VITE_API_URL', 'http://localhost:3001'),
    VITE_GOOGLE_CLIENT_ID: e('VITE_GOOGLE_CLIENT_ID', '485694262172-1rjbg94aa9elamu5ogm10vjklbrf3s7v.apps.googleusercontent.com'),
    // Auth / JWT (api-auth) — chaves RS256 e tokens vêm dos .env, nunca hardcoded
    ACCESS_TOKEN_TTL: e('ACCESS_TOKEN_TTL', '900'),
    REFRESH_TOKEN_TTL: e('REFRESH_TOKEN_TTL', '604800'),
    COOKIE_SECURE: e('COOKIE_SECURE', 'false'),
    JWT_ISSUER: e('API_AUTH_URL'),
    JWT_AUDIENCE: e('JWT_AUDIENCE', 'aira-app'),
    JWT_PRIVATE_KEY: jwtKeys.privateKey,
    JWT_PUBLIC_KEY: jwtKeys.publicKey,
    AUTH_ISSUER: e('API_AUTH_URL'),
    AUTH_AUDIENCE: e('JWT_AUDIENCE', 'aira-app'),
    AUTH_JWT_PUBLIC_KEY: jwtKeys.publicKey,
    // Azure OpenAI — deployment de chat e geração de imagem
    // `AZURE_OPENAI_CHAT_DEPLOYMENT` é a chave que o api-app EXIGE quando
    // LLM_PROVIDER=azure (llm.factory.ts, commit f1c1f7c4). Sem ela o app
    // crasha no boot com ValidationError, mesmo com ENDPOINT/API_KEY presentes.
    // Valor `gpt-5.4` acompanha LLM_MODEL acima e o secret real dev/aira/app;
    // fallback documentado é `Assistants` (AZURE_OPENAI_DEPLOYMENT) se der 404.
    AZURE_OPENAI_CHAT_DEPLOYMENT: e('AZURE_OPENAI_CHAT_DEPLOYMENT', 'gpt-5.4'),
    AZURE_OPENAI_DEPLOYMENT: e('AZURE_OPENAI_DEPLOYMENT', 'Assistants'),
    AZURE_OPENAI_DEPLOYMENT_IMAGE: e('AZURE_OPENAI_DEPLOYMENT_IMAGE', 'gpt-image-1-mini'),
    AZURE_OPENAI_IMAGE_DEPLOYMENT: e('AZURE_OPENAI_IMAGE_DEPLOYMENT', 'gpt-image-1-mini'),
    AZURE_OPENAI_IMAGE_API_VERSION: e('AZURE_OPENAI_IMAGE_API_VERSION', '2024-02-01'),
    AZURE_OPENAI_IMAGE_ENDPOINT: e('AZURE_OPENAI_IMAGE_ENDPOINT', 'https://ironv2.openai.azure.com/openai/deployments/gpt-image-1-mini/images/generations?api-version=2024-02-01'),
    AZURE_OPENAI_IMAGE_KEY: resolvedAzureOpenAiImageKey,
    AZURE_OPENAI_IMAGE_SIZE: e('AZURE_OPENAI_IMAGE_SIZE'),
  };
  validateLocalTargets({ AWS_ENDPOINT_URL: ENDPOINT, DATABASE_URL: payload.DATABASE_URL });
  const db = new URL(payload.DATABASE_URL);
  if (payload.PG_HOST !== db.hostname || payload.PG_PORT !== db.port || payload.PG_DATABASE !== db.pathname.slice(1) || payload.PG_USER !== decodeURIComponent(db.username)) {
    throw new Error('PG_* não corresponde a DATABASE_URL');
  }
  const redis = new URL(payload.REDIS_URL);
  if (redis.hostname !== '127.0.0.1' || payload.REDIS_URL !== process.env.WEB_SEARCH_LOCAL_REDIS_URL) throw new Error('REDIS_URL fora da instalação isolada');
  if (payload.API_APP_URL !== process.env.WEB_SEARCH_API_APP_URL || payload.API_AUTH_URL !== process.env.WEB_SEARCH_LOCAL_AUTH_URL) throw new Error('URLs de serviços fora da instalação isolada');
  for (const key of ['SQS_AI_QUEUE_URL', 'SQS_WEBSOCKET_DISPATCH_URL', 'SQS_ORCHESTRATION_QUEUE_URL']) {
    if (new URL(payload[key]).origin !== new URL(ENDPOINT).origin) throw new Error(`destino não local: ${key}`);
  }
  if (payload.RECAPTCHA_ENABLED !== 'false' || payload.ENABLE_INDEXING_WORKER !== 'false') throw new Error('configuração local de autenticação/indexação inválida');
  return payload;
}

async function provisionSecrets(payload) {
  const smClient = new SecretsManagerClient({ endpoint: ENDPOINT, region: REGION, credentials });
  const arn = await upsertSecret(smClient, 'local/aira/app', JSON.stringify(payload));
  writeApiAppEnvVar('AZURE_OPENAI_API_KEY', payload.AZURE_OPENAI_API_KEY);
  writeApiAppEnvVar('AZURE_OPENAI_EMBEDDING_DEPLOYMENT', payload.AZURE_OPENAI_EMBEDDING_DEPLOYMENT);
  const squadPath = join(ROOT, 'apps', 'api-ai-squad', '.env');
  const squadEnv = parseEnvFile(squadPath);
  squadEnv.JWT_ISSUER = payload.JWT_ISSUER;
  squadEnv.JWT_AUDIENCE = payload.JWT_AUDIENCE;
  squadEnv.JWT_PUBLIC_KEY = "'" + payload.JWT_PUBLIC_KEY.trim().split('\n').join('\\n') + "'";
  squadEnv.JWKS_URL = '';
  writeFileSync(squadPath, Object.entries(squadEnv).map(([key, value]) => `${key}=${value}`).join('\n') + '\n');
  return arn;
}

export async function provisionAws() {
  const payload = composeSecrets();
  log(`alvo: ${ENDPOINT}`);
  log('provisionando S3');
  await provisionS3();
  // log('provisionando SQS');
  // await provisionSqs();
  // log('provisionando DynamoDB');
  // await provisionDynamoDb();
  log('provisionando Secrets Manager');
  const secretArn = await provisionSecrets(payload);
  if (secretArn) writeApiEnvArn(secretArn);
  // // log('provisionando Lambda');
  // // const lambdaArns = await provisionLambdas();
  // // log('provisionando Step Functions');
  // // const sfnArn = await provisionStepFunctions(lambdaArns);
  // await updateSecretKey('local/aira/app', 'STEP_FUNCTION_VECTORIZE_ARN', sfnArn);
  log('concluído');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  provisionAws().catch((err) => {
    const isConnRefused = err?.code === 'ECONNREFUSED' ||
      (err instanceof AggregateError && err.errors?.some(e => e?.code === 'ECONNREFUSED'));
    if (isConnRefused) {
      console.error('[provision-aws] erro: não foi possível conectar ao LocalStack (localhost:4566).');
      console.error('[provision-aws] certifique-se de que o Docker está rodando e execute: docker compose up -d');
    } else {
      console.error('[provision-aws] erro:', err.message || err.errors?.map(e => e.message).join(', ') || String(err));
    }
    process.exit(1);
  });
}
