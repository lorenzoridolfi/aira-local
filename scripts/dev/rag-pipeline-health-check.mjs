#!/usr/bin/env node
/**
 * RAG Pipeline Health Check
 *
 * Verifica cada etapa do pipeline de indexação de documentos:
 *   1. Variáveis de ambiente obrigatórias
 *   2. Ministack / LocalStack (serviço acessível)
 *   3. S3 (buckets existem e estão acessíveis)
 *   4. Conectividade SQS (filas existem e são acessíveis)
 *   5. DynamoDB (tabelas existem)
 *   6. Lambda (funções existem e configuradas)
 *   7. Step Functions (state machine válida e execuções)
 *   8. Endpoint interno de callback (API responde)
 *   9. Banco de dados (tabela documents acessível)
 *  10. Documentos presos em PENDING (>5 min)
 *
 * Uso:
 *   node scripts/dev/rag-pipeline-health-check.mjs
 *   node scripts/dev/rag-pipeline-health-check.mjs --env staging
 */

import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { S3Client, HeadBucketCommand, GetBucketVersioningCommand } from '@aws-sdk/client-s3';
import { SQSClient, GetQueueUrlCommand, GetQueueAttributesCommand } from '@aws-sdk/client-sqs';
import { SFNClient, DescribeStateMachineCommand, ListExecutionsCommand, ListStateMachinesCommand } from '@aws-sdk/client-sfn';
import { LambdaClient, GetFunctionCommand } from '@aws-sdk/client-lambda';
import { DynamoDBClient, DescribeTableCommand } from '@aws-sdk/client-dynamodb';

const __dirname = dirname(fileURLToPath(import.meta.url));
const API_APP_ENV_PATH = resolve(__dirname, '../../apps/api-app/.env');

try {
  const envContent = readFileSync(API_APP_ENV_PATH, 'utf-8');
  for (const line of envContent.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx);
    const value = trimmed.slice(eqIdx + 1);
    if (!process.env[key]) process.env[key] = value;
  }
} catch {
  // .env file not found — rely on environment variables already set
}

const ENV = process.argv.includes('--env')
  ? process.argv[process.argv.indexOf('--env') + 1]
  : 'local';

const ENDPOINT = process.env.AWS_ENDPOINT_URL ?? 'http://localhost:4566';
const REGION = process.env.AWS_REGION ?? 'us-east-1';
const credentials = process.env.AWS_ENDPOINT_URL
  ? { accessKeyId: process.env.AWS_ACCESS_KEY_ID ?? 'test', secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY ?? 'test' }
  : undefined;

const API_BASE = process.env.API_BASE_URL ?? 'http://localhost:3001';
const SQS_URL = process.env.SQS_AI_QUEUE_URL;
const SFN_ARN = process.env.STEP_FUNCTION_VECTORIZE_ARN;
const INTERNAL_TOKEN = process.env.INTERNAL_UPLOAD_TOKEN ?? 'dev-internal-token-change-me-please';
const USE_LEGACY = process.env.USE_SERVERLESS_RAG_PIPELINE === 'true';

const PASS = '\x1b[32m✓\x1b[0m';
const FAIL = '\x1b[31m✗\x1b[0m';
const WARN = '\x1b[33m⚠\x1b[0m';
const INFO = '\x1b[36mℹ\x1b[0m';

let exitCode = 0;

function pass(msg) { console.log(`  ${PASS} ${msg}`); }
function fail(msg) { console.log(`  ${FAIL} ${msg}`); exitCode = 1; }
function warn(msg) { console.log(`  ${WARN} ${msg}`); }
function info(msg) { console.log(`  ${INFO} ${msg}`); }

console.log(`\n🔍 RAG Pipeline Health Check (env: ${ENV}, mode: ${USE_LEGACY ? 'legacy (SQS+StepFn)' : 'local (Node.js in-process)'})\n`);

if (!USE_LEGACY) {
  info('Pipeline local ativa — SQS, Lambda e Step Functions NÃO são necessários para indexação.');
  info('O endpoint SSE /documents/events?workspaceId=X fornece notificações em tempo real.');
  info('Checks 4-7 serão informativos (não falham se ausentes).\n');
}

// ─── 1. Variáveis de ambiente ────────────────────────────────────────────────

console.log('1. Variáveis de ambiente');

const envChecks = [
  { name: 'USE_SERVERLESS_RAG_PIPELINE', value: String(USE_LEGACY), required: false },
  { name: 'MAX_CONCURRENT_INDEXING', value: process.env.MAX_CONCURRENT_INDEXING ?? '3', required: false },
  { name: 'SQS_AI_QUEUE_URL', value: SQS_URL, required: USE_LEGACY },
  { name: 'STEP_FUNCTION_VECTORIZE_ARN', value: SFN_ARN, required: false },
  { name: 'INTERNAL_UPLOAD_TOKEN', value: process.env.INTERNAL_UPLOAD_TOKEN, required: USE_LEGACY },
  { name: 'AWS_REGION', value: REGION, required: true },
  { name: 'S3_DOCUMENTS_BUCKET', value: process.env.S3_DOCUMENTS_BUCKET, required: true },
];

for (const { name, value, required } of envChecks) {
  if (!value || value === '') {
    if (required) fail(`${name} não definida`);
    else warn(`${name} não definida (pipeline usa path local/fallback)`);
  } else if (name === 'INTERNAL_UPLOAD_TOKEN' && value.includes('change-me')) {
    warn(`${name} está com valor placeholder — callbacks vão falhar em staging/prod`);
  } else {
    pass(`${name} = ${value.length > 60 ? value.slice(0, 57) + '...' : value}`);
  }
}

// ─── 2. Ministack / LocalStack ──────────────────────────────────────────────

console.log('\n2. Ministack');

try {
  const healthUrl = `${ENDPOINT}/_ministack/health`;
  const healthResp = await fetch(healthUrl, { signal: AbortSignal.timeout(5000) });
  if (healthResp.ok) {
    pass(`Ministack acessível em ${ENDPOINT}`);
  } else {
    warn(`Ministack respondeu com status ${healthResp.status}`);
  }
} catch (err) {
  if (err.cause?.code === 'ECONNREFUSED') {
    fail(`Ministack inacessível em ${ENDPOINT} — docker compose up -d`);
  } else {
    fail(`Erro ao verificar ministack: ${err.message}`);
  }
}

// ─── 3. S3 Buckets ──────────────────────────────────────────────────────────

console.log('\n3. S3 Buckets');

{
  const clientOpts = { region: REGION };
  if (credentials) Object.assign(clientOpts, { endpoint: ENDPOINT, credentials, forcePathStyle: true });
  const s3 = new S3Client(clientOpts);

  const expectedBuckets = [
    { name: 'aira-documents-local', versioning: true },
    { name: 'aira-assets-local', versioning: true },
    { name: 'aira-exports-local', versioning: false },
  ];

  for (const bucket of expectedBuckets) {
    try {
      await s3.send(new HeadBucketCommand({ Bucket: bucket.name }));
      pass(`Bucket acessível: ${bucket.name}`);

      if (bucket.versioning) {
        const ver = await s3.send(new GetBucketVersioningCommand({ Bucket: bucket.name }));
        if (ver.Status === 'Enabled') {
          pass(`  Versionamento ativo`);
        } else {
          warn(`  Versionamento desativado em ${bucket.name}`);
        }
      }
    } catch (err) {
      if (err.name === 'NotFound' || err.$metadata?.httpStatusCode === 404) {
        fail(`Bucket não encontrado: ${bucket.name} — rode provision-aws.mjs`);
      } else {
        fail(`Erro ao verificar bucket ${bucket.name}: ${err.message}`);
      }
    }
  }
}

// ─── 4. Conectividade SQS ────────────────────────────────────────────────────

console.log('\n4. Filas SQS');

{
  const clientOpts = { region: REGION };
  if (credentials) Object.assign(clientOpts, { endpoint: ENDPOINT, credentials });
  const sqs = new SQSClient(clientOpts);

  const expectedQueues = [
    { name: 'sqs-events-local', envVar: null },
    { name: 'sqs-events-local-dlq', envVar: null },
    { name: 'sqs-ai-local', envVar: 'SQS_AI_QUEUE_URL' },
    { name: 'sqs-ai-local-dlq', envVar: null },
    { name: 'sqs-websocket-dispatch-local', envVar: null },
    { name: 'sqs-websocket-dispatch-local-dlq', envVar: null },
  ];

  for (const queue of expectedQueues) {
    try {
      const urlResp = await sqs.send(new GetQueueUrlCommand({ QueueName: queue.name }));
      const queueUrl = urlResp.QueueUrl;

      const attrs = await sqs.send(new GetQueueAttributesCommand({
        QueueUrl: queueUrl,
        AttributeNames: [
          'ApproximateNumberOfMessages',
          'ApproximateNumberOfMessagesNotVisible',
          'RedrivePolicy',
        ],
      }));

      const a = attrs.Attributes ?? {};
      const pending = parseInt(a.ApproximateNumberOfMessages ?? '0', 10);
      const inFlight = parseInt(a.ApproximateNumberOfMessagesNotVisible ?? '0', 10);

      if (queue.name.endsWith('-dlq')) {
        if (pending > 0) {
          warn(`DLQ ${queue.name}: ${pending} mensagens (falhas não tratadas)`);
        } else {
          pass(`DLQ ${queue.name}: vazia`);
        }
      } else {
        pass(`Fila ${queue.name}: ${pending} pendentes, ${inFlight} em processamento`);
        if (pending > 10) warn(`  ${pending} mensagens acumuladas — worker pode estar parado`);
        if (!a.RedrivePolicy && !queue.name.endsWith('-dlq')) {
          warn(`  Sem DLQ configurada em ${queue.name}`);
        }
      }
    } catch (err) {
      if (err.name === 'QueueDoesNotExist' || err.name === 'AWS.SimpleQueueService.NonExistentQueue') {
        if (USE_LEGACY) fail(`Fila não encontrada: ${queue.name} — rode provision-aws.mjs`);
        else info(`Fila ${queue.name} não existe (ok — pipeline local não usa SQS)`);
      } else {
        if (USE_LEGACY) fail(`Erro ao verificar fila ${queue.name}: ${err.message}`);
        else warn(`Erro ao verificar fila ${queue.name}: ${err.message}`);
      }
    }
  }
}

// ─── 5. DynamoDB ────────────────────────────────────────────────────────────

console.log('\n5. DynamoDB');

{
  const clientOpts = { region: REGION };
  if (credentials) Object.assign(clientOpts, { endpoint: ENDPOINT, credentials });
  const ddb = new DynamoDBClient(clientOpts);

  const expectedTables = ['websocket_connections'];

  for (const tableName of expectedTables) {
    try {
      const desc = await ddb.send(new DescribeTableCommand({ TableName: tableName }));
      const status = desc.Table?.TableStatus;
      const itemCount = desc.Table?.ItemCount ?? 0;
      pass(`Tabela ${tableName}: status=${status}, ~${itemCount} itens`);
    } catch (err) {
      if (err.name === 'ResourceNotFoundException') {
        fail(`Tabela não encontrada: ${tableName} — rode provision-aws.mjs`);
      } else {
        fail(`Erro ao verificar tabela ${tableName}: ${err.message}`);
      }
    }
  }
}

// ─── 6. Lambda Functions ────────────────────────────────────────────────────

console.log('\n6. Lambda Functions');

{
  const clientOpts = { region: REGION };
  if (credentials) Object.assign(clientOpts, { endpoint: ENDPOINT, credentials });
  const lambda = new LambdaClient(clientOpts);

  const expectedFunctions = [
    { name: 'aira_ai_document_local', description: 'trigger S3 → Step Functions' },
    { name: 'aira_rag_extract_text_local', description: 'extração de texto' },
    { name: 'aira_rag_chunk_text_local', description: 'chunking de texto' },
    { name: 'aira_rag_embed_and_store_local', description: 'embedding + armazenamento' },
  ];

  for (const fn of expectedFunctions) {
    try {
      const resp = await lambda.send(new GetFunctionCommand({ FunctionName: fn.name }));
      const config = resp.Configuration;
      const runtime = config?.Runtime ?? 'unknown';
      const lastModified = config?.LastModified ? new Date(config.LastModified).toLocaleString() : 'n/a';
      pass(`${fn.name} (${runtime}) — ${fn.description}`);
      info(`  Último deploy: ${lastModified} | Timeout: ${config?.Timeout}s | Memória: ${config?.MemorySize}MB`);
    } catch (err) {
      if (err.name === 'ResourceNotFoundException') {
        if (USE_LEGACY) fail(`Lambda não encontrada: ${fn.name} — rode provision-aws.mjs`);
        else info(`Lambda ${fn.name} não existe (ok — pipeline local não usa Lambdas)`);
      } else {
        if (USE_LEGACY) fail(`Erro ao verificar lambda ${fn.name}: ${err.message}`);
        else warn(`Erro ao verificar lambda ${fn.name}: ${err.message}`);
      }
    }
  }
}

// ─── 7. Step Functions ───────────────────────────────────────────────────────

console.log('\n7. Step Functions');

if (!SFN_ARN) {
  warn('STEP_FUNCTION_VECTORIZE_ARN não definida — usando pipeline local (sem callbacks HTTP)');
  info('No path local, o status é atualizado direto no banco (sem HTTP callbacks)');
} else {
  try {
    const clientOpts = { region: REGION };
    if (credentials) Object.assign(clientOpts, { endpoint: ENDPOINT, credentials });
    const sfn = new SFNClient(clientOpts);

    const desc = await sfn.send(new DescribeStateMachineCommand({
      stateMachineArn: SFN_ARN,
    }));
    pass(`State machine acessível: ${desc.name} (status: ${desc.status})`);

    const executions = await sfn.send(new ListExecutionsCommand({
      stateMachineArn: SFN_ARN,
      maxResults: 10,
    }));

    const execs = executions.executions ?? [];
    if (execs.length === 0) {
      info('Nenhuma execução encontrada — pipeline ainda não foi acionado');
    } else {
      const byStatus = {};
      for (const e of execs) byStatus[e.status] = (byStatus[e.status] ?? 0) + 1;
      const summary = Object.entries(byStatus).map(([s, c]) => `${c} ${s}`).join(', ');
      info(`Últimas 10 execuções: ${summary}`);

      const failed = execs.filter(e => e.status === 'FAILED');
      if (failed.length > 0) {
        warn(`${failed.length}/10 execuções recentes falharam`);
        info(`Última falha: ${failed[0].name} em ${failed[0].stopDate?.toISOString()}`);
      }

      const running = execs.filter(e => e.status === 'RUNNING');
      if (running.length > 0) {
        info(`${running.length} execuções em andamento`);
      }
    }
  } catch (err) {
    if (err.name === 'StateMachineDoesNotExist') {
      fail(`State machine não encontrada: ${SFN_ARN}`);
      try {
        const clientOpts2 = { region: REGION };
        if (credentials) Object.assign(clientOpts2, { endpoint: ENDPOINT, credentials });
        const sfn2 = new SFNClient(clientOpts2);
        const available = await sfn2.send(new ListStateMachinesCommand({}));
        const arns = (available.stateMachines ?? []).map(sm => sm.stateMachineArn);
        if (arns.length > 0) {
          info(`  ARN configurado: ${SFN_ARN}`);
          info(`  ARNs disponíveis:`);
          for (const arn of arns) info(`    - ${arn}`);
        } else {
          info('  Nenhuma state machine provisionada — rode provision-aws.mjs');
        }
      } catch { /* best-effort */ }
    } else {
      fail(`Erro ao acessar Step Functions: ${err.message}`);
    }
  }
}

// ─── 8. Endpoint de callback da API ─────────────────────────────────────────

console.log('\n8. API Callback Endpoint');

try {
  const testUrl = `${API_BASE}/internal/documents/8ef8e92c-024b-44ae-bc06-acd253eba14b/status`;
  const resp = await fetch(testUrl, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'x-internal-token': INTERNAL_TOKEN,
    },
    body: JSON.stringify({ status: 'PROCESSING' }),
    signal: AbortSignal.timeout(5000),
  });

  if (resp.status === 401 || resp.status === 403) {
    fail('Callback retornou 401/403 — INTERNAL_UPLOAD_TOKEN inválido ou não configurado na API');
  } else if (resp.status === 404) {
    pass('API acessível e autenticação OK (404 esperado para documento inexistente)');
  } else if (resp.status >= 200 && resp.status < 500) {
    pass(`API respondeu com status ${resp.status}`);
  } else {
    fail(`API retornou erro ${resp.status} — verifique se api-app está rodando`);
  }
} catch (err) {
  if (err.name === 'TimeoutError' || err.code === 'UND_ERR_CONNECT_TIMEOUT') {
    fail('API não respondeu em 5s — verifique se api-app está rodando');
  } else if (err.cause?.code === 'ECONNREFUSED') {
    fail(`API inacessível em ${API_BASE} — servidor não está rodando`);
  } else {
    fail(`Erro ao testar callback: ${err.message}`);
  }
}

// ─── 8b. SSE Endpoint (pipeline local) ──────────────────────────────────────

if (!USE_LEGACY) {
  console.log('\n8b. SSE Endpoint (pipeline local)');

  try {
    const sseUrl = `${API_BASE}/documents/events?workspaceId=test`;
    const resp = await fetch(sseUrl, {
      headers: { Accept: 'text/event-stream' },
      signal: AbortSignal.timeout(3000),
    });

    if (resp.status === 200) {
      pass('SSE endpoint /documents/events acessível');
    } else if (resp.status === 401 || resp.status === 403) {
      warn(`SSE endpoint retornou ${resp.status} — autenticação necessária (esperado se GatewayGuard ativo)`);
    } else {
      warn(`SSE endpoint retornou status ${resp.status}`);
    }
  } catch (err) {
    if (err.name === 'TimeoutError') {
      pass('SSE endpoint acessível (timeout esperado — stream não fecha sozinho)');
    } else if (err.cause?.code === 'ECONNREFUSED') {
      fail(`SSE endpoint inacessível — api-app não está rodando em ${API_BASE}`);
    } else {
      warn(`Erro ao testar SSE: ${err.message}`);
    }
  }
}

// ─── 9. Banco de dados (via docker exec) ────────────────────────────────────

console.log('\n9. Banco de dados');

const PG_CONTAINER = 'aira-postgres';
const PG_USER = 'aira';
const PG_DB = 'aira';

function psql(query) {
  return execSync(
    `docker exec -i ${PG_CONTAINER} psql -U ${PG_USER} -d ${PG_DB} -t -A`,
    { input: query, timeout: 10000 },
  ).toString().trim();
}

try {
  const running = execSync(`docker inspect -f "{{.State.Status}}" ${PG_CONTAINER}`, { timeout: 5000 })
    .toString().trim();

  if (running !== 'running') {
    fail(`Container ${PG_CONTAINER} não está rodando (status: ${running})`);
  } else {
    pass(`Container ${PG_CONTAINER} rodando`);

    const version = psql('SELECT version()');
    info(`  ${version.split(' ').slice(0, 2).join(' ')}`);

    const stuckResult = psql(
      `SELECT id, indexing_status, created_at FROM documents WHERE indexing_status = 'PENDING' AND created_at < NOW() - INTERVAL '5 minutes' ORDER BY created_at DESC LIMIT 10`
    );

    if (!stuckResult) {
      pass('Nenhum documento preso em PENDING (>5 min)');
    } else {
      const rows = stuckResult.split('\n').filter(Boolean);
      warn(`${rows.length} documento(s) preso(s) em PENDING:`);
      for (const row of rows) {
        const [id, , createdAt] = row.split('|');
        const age = Math.round((Date.now() - new Date(createdAt).getTime()) / 60000);
        info(`  ${id} — PENDING há ${age} min`);
      }
    }

    const statsResult = psql(
      'SELECT indexing_status, COUNT(*)::int FROM documents GROUP BY indexing_status'
    );
    if (statsResult) {
      const summary = statsResult.split('\n').filter(Boolean)
        .map(line => { const [status, count] = line.split('|'); return `${count.trim()} ${status.trim()}`; })
        .join(' | ');
      info(`Distribuição: ${summary}`);
    }
  }
} catch (err) {
  const msg = err.stderr?.toString() ?? err.message;
  if (msg.includes('No such object') || msg.includes('not found')) {
    fail(`Container ${PG_CONTAINER} não existe — docker compose up -d`);
  } else if (msg.includes('42P01') || msg.includes('does not exist')) {
    warn('Tabela "documents" não existe — rode as migrations primeiro');
  } else {
    fail(`Erro ao verificar banco: ${msg.slice(0, 200)}`);
  }
}

// ─── 10. Resumo ─────────────────────────────────────────────────────────────

console.log('\n─────────────────────────────────────────────');

if (exitCode === 0) {
  console.log(`${PASS} Pipeline saudável — todos os checks passaram\n`);
} else {
  console.log(`${FAIL} Problemas detectados — corrija os itens marcados com ✗\n`);
}

console.log('Dicas de debug:');
if (!USE_LEGACY) {
  console.log('  • SSE stream:        curl -N "http://localhost:3001/documents/events?workspaceId=<id>"');
  console.log('  • Logs da pipeline:  busque "pipeline failed" ou "document indexed" nos logs do api-app');
  console.log('  • Concorrência:      MAX_CONCURRENT_INDEXING controla quantos documentos indexam em paralelo');
}
console.log('  • Ministack health:  curl http://localhost:4566/_ministack/health');
console.log('  • Reprovisionar:     node scripts/dev/provision-aws.mjs');
console.log('  • Listar buckets:    aws --endpoint-url=http://localhost:4566 s3 ls');
if (USE_LEGACY) {
  console.log('  • Logs do worker:    docker logs <api-app-container> 2>&1 | grep -i "DocumentIndexing"');
  console.log('  • Listar filas:      aws --endpoint-url=http://localhost:4566 sqs list-queues');
  console.log('  • Listar lambdas:    aws --endpoint-url=http://localhost:4566 lambda list-functions');
  console.log('  • Execuções SFN:     aws --endpoint-url=http://localhost:4566 stepfunctions list-executions --state-machine-arn $STEP_FUNCTION_VECTORIZE_ARN');
  console.log('  • Logs das lambdas:  aws --endpoint-url=http://localhost:4566 logs tail /aws/lambda/<function-name> --since 1h');
  console.log('  • Mensagens na DLQ:  aws --endpoint-url=http://localhost:4566 sqs receive-message --queue-url <dlq-url>');
}
console.log('  • Retry manual:      curl -X POST http://localhost:3001/internal/documents/<id>/retry\n');

process.exit(exitCode);
