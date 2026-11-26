#!/usr/bin/env node
/**
 * Provisiona a cadeia assíncrona de geração de personas NA MINISTACK, para valer:
 *
 *   POST /personas/orquestracao (api-personas, no host)
 *        -> SQS aira-orchestration-local
 *        -> lambda aira-orchestration-local            (event source mapping)
 *        -> lambda aira-persona-orchestration-local    (invoke assíncrono)
 *        -> lambda aira-persona-generate-local  x N     (fan-out, 1 por persona)
 *        -> callback HTTP de volta na api-personas -> Postgres
 *
 * Spec: `.specs/features/personas-orquestracao-ministack/`.
 *
 * ⚠️ POR QUE ESTE SCRIPT EXISTE, contra o que o repositório afirmava: até 26/08/2026 dois
 * lugares diziam que a ministack "não emula o data-plane de Lambda nem VPC" (relatório T19 de
 * `personas-orquestracao-assincrona` e a docstring de `test-persona-orchestration-e2e.py`), e por
 * isso a única forma de exercitar o fluxo localmente era um simulador que encadeia os 3 handlers
 * EM SEQUÊNCIA num processo só. Medido na ministack 3.0.0.dev (edition `light`), o que de fato
 * acontece é:
 *
 *   - CreateFunction + Invoke (sync e InvocationType=Event) ....... funcionam
 *   - PublishLayerVersion + layer anexado à função ................ funciona
 *   - Event source mapping SQS -> Lambda .......................... funciona (fila drena em ~2s)
 *   - Variáveis de ambiente da função ............................. funcionam
 *
 * O simulador continua útil (roda sem Docker, debug em processo único), mas não é mais a única
 * opção — e o paralelismo real do fan-out só aparece aqui.
 *
 * DUAS ARMADILHAS MEDIDAS, que ditam metade deste arquivo:
 *
 *   1. O runtime que a ministack chama de `python3.13` é Python **3.12.13** em Linux **x86_64**.
 *      As wheels precisam ser baixadas para ESSE alvo, não para a máquina local: `pydantic-core`
 *      é binário, e a wheel de macOS/arm64 não carrega no container.
 *   2. Esse runtime **NÃO traz boto3** (o da AWS de verdade traz). Sem boto3 no layer, os 3
 *      handlers morrem em `Runtime.HandlerError: No module named 'boto3'`.
 *
 * Nenhuma linha de código de produção é alterada: os handlers e o domain layer vão como estão, e
 * toda a adaptação vive em variáveis de ambiente (inclusive `AWS_ENDPOINT_URL`, que faz o
 * `boto3.client()` sem `endpoint_url` dos handlers resolver para a própria ministack).
 *
 * Uso:
 *   docker compose up -d ministack redis
 *   node scripts/dev/provision-orchestration-local.mjs
 *   node scripts/dev/provision-orchestration-local.mjs --skip-deps   # reaproveita o layer de deps
 */

import { execFileSync } from 'node:child_process';
import { createWriteStream, cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

import {
  LambdaClient,
  CreateFunctionCommand,
  UpdateFunctionCodeCommand,
  UpdateFunctionConfigurationCommand,
  GetFunctionCommand,
  PublishLayerVersionCommand,
  CreateEventSourceMappingCommand,
  ListEventSourceMappingsCommand,
} from '@aws-sdk/client-lambda';
import {
  SQSClient,
  CreateQueueCommand,
  GetQueueAttributesCommand,
  SetQueueAttributesCommand,
} from '@aws-sdk/client-sqs';
import {
  SecretsManagerClient,
  CreateSecretCommand,
  GetSecretValueCommand,
  UpdateSecretCommand,
} from '@aws-sdk/client-secrets-manager';

const require = createRequire(import.meta.url);
const { ZipArchive } = require('archiver');

const __dirname = resolve(fileURLToPath(import.meta.url), '..');
const ROOT = resolve(__dirname, '..', '..');
const DIST = join(ROOT, '.lambdas-dist', 'orquestracao-local');

const ENDPOINT = process.env.AWS_ENDPOINT_URL ?? 'http://localhost:4566';
const REGION = process.env.AWS_REGION ?? 'us-east-1';
const credentials = { accessKeyId: 'test', secretAccessKey: 'test' };
const clientCfg = { endpoint: ENDPOINT, region: REGION, credentials };

/**
 * Endpoint visto de DENTRO do container da lambda. `localhost` ali é o próprio container —
 * medido: `localhost:6379` dá ConnectionRefused, `host.docker.internal` e `redis` respondem.
 */
const ENDPOINT_INTERNO = process.env.MINISTACK_INTERNAL_ENDPOINT ?? 'http://host.docker.internal:4566';
const REDIS_HOST_INTERNO = process.env.MINISTACK_INTERNAL_REDIS ?? 'host.docker.internal';
/**
 * A api-personas roda NO HOST, não no compose.
 *
 * ⚠️ PORTA 8000, não 5802. O `config.py` do serviço tem `api_port: int = 5802` (a porta do
 * container em dev/ECS), mas `apps/api-personas-sinteticas-quali/scripts/dev.mjs` sobe o uvicorn
 * na **8000** — é essa que existe quando se roda o serviço localmente. Apontar para 5802 faz o
 * callback de conclusão falhar com Connection refused: as personas ficam prontas no Redis e nunca
 * chegam ao Postgres, e o handler só LOGA a falha (comportamento correto de produção), então o
 * sintoma é "gerou e sumiu".
 */
const API_INTERNAL_BASE_URL = process.env.API_INTERNAL_BASE_URL ?? 'http://host.docker.internal:8000';

const TOKEN_INTERNO_PADRAO = 'dev-local-token';

const SUFIXO = '-local';
const FN_ORCHESTRATION = `aira-orchestration${SUFIXO}`;
const FN_PERSONA_ORCHESTRATION = `aira-persona-orchestration${SUFIXO}`;
const FN_PERSONA_GENERATE = `aira-persona-generate${SUFIXO}`;
const QUEUE = `aira-orchestration${SUFIXO}`;
const DLQ = `aira-orchestration-dlq${SUFIXO}`;
const SECRET_APP = 'local/aira/app';
const SECRET_ORCH = 'local/aira/orchestration-config';

/** Runtime MEDIDO da ministack (o rótulo `python3.13` roda 3.12.13 / x86_64). */
const RUNTIME = 'python3.13';
/**
 * ⚠️ musllinux, NÃO manylinux. O container do runtime é **Alpine Linux 3.23** (musl), não
 * Amazon Linux (glibc) — medido: `EXTENSION_SUFFIXES` = ['.cpython-312-x86_64-linux-musl.so', …]
 * e `/lib/ld-musl-x86_64.so.1`. Com wheel manylinux, `pydantic_core` importa o pacote mas o
 * `.so` não carrega:
 *     OSError: Error loading shared library ld-linux-x86-64.so.2: No such file or directory
 * e o que chega ao usuário é `ModuleNotFoundError: No module named 'pydantic_core._pydantic_core'`
 * — mensagem que não menciona libc nenhuma e manda procurar no lugar errado.
 */
const PIP_PLATFORMS = [
  // Duas tags porque os projetos não convergiram: `pydantic-core` publica musllinux_1_2 e
  // `jiter` (dependência do openai) só publica musllinux_1_1. Com uma tag só, o pip aborta
  // com "No matching distribution found" para o outro pacote. O pip aceita `--platform`
  // repetido e escolhe a melhor entre as listadas.
  'musllinux_1_2_x86_64',
  'musllinux_1_1_x86_64',
];
const PIP_PYTHON_VERSION = '3.12';
/**
 * O `python3` do PATH desta máquina é 3.8 com pip 21.1.1, que não conhece a tag `musllinux_1_2`
 * e resolveria para a wheel errada em silêncio. Escolhe-se o primeiro interpretador moderno
 * disponível — o pip só precisa BAIXAR as wheels do alvo, não executá-las.
 */
const CANDIDATOS_PYTHON = ['python3.13', 'python3.12', 'python3.11', 'python3'];

const HANDLERS = {
  [FN_ORCHESTRATION]: 'apps/microservices/aira-orchestration/src/handler.py',
  [FN_PERSONA_ORCHESTRATION]: 'apps/microservices/persona/aira-persona-orchestration/src/handler.py',
  [FN_PERSONA_GENERATE]: 'apps/microservices/persona/aira-persona-generate/src/handler.py',
};

const DOMAIN_LAYER_SRC = join(ROOT, 'apps/microservices/layers/aira-persona-domain-layer/python');

const log = (...args) => console.log('[orquestracao-local]', ...args);

const lambda = new LambdaClient(clientCfg);
const sqs = new SQSClient(clientCfg);
const sm = new SecretsManagerClient(clientCfg);

// ─────────────────────────────────────────────────────────── zip helpers

function zipDir(sourceDir, outputPath) {
  rmSync(outputPath, { force: true });
  return new Promise((resolveP, reject) => {
    const output = createWriteStream(outputPath);
    const archive = new ZipArchive({ zlib: { level: 6 } });
    output.on('close', resolveP);
    archive.on('error', reject);
    archive.pipe(output);
    archive.directory(sourceDir, false);
    archive.finalize();
  });
}

function zipFileAs(sourceFile, nomeNoZip, outputPath) {
  rmSync(outputPath, { force: true });
  return new Promise((resolveP, reject) => {
    const output = createWriteStream(outputPath);
    const archive = new ZipArchive({ zlib: { level: 6 } });
    output.on('close', resolveP);
    archive.on('error', reject);
    archive.pipe(output);
    archive.file(sourceFile, { name: nomeNoZip });
    archive.finalize();
  });
}

// ─────────────────────────────────────────────────────────── layers

/** Primeiro interpretador cujo pip entende `--platform musllinux_1_2_x86_64`. */
function escolherPython() {
  for (const candidato of CANDIDATOS_PYTHON) {
    try {
      const versao = execFileSync(candidato, ['-c', 'import sys;print("%d.%d" % sys.version_info[:2])'],
        { encoding: 'utf8' }).trim();
      const [maior, menor] = versao.split('.').map(Number);
      if (maior > 3 || (maior === 3 && menor >= 11)) return candidato;
    } catch {
      // candidato ausente no PATH — segue para o próximo
    }
  }
  throw new Error(
    'nenhum Python >= 3.11 no PATH. O pip antigo (3.8) não conhece a tag musllinux_1_2 e baixaria ' +
    'a wheel errada, que só falha DENTRO da lambda.',
  );
}

async function empacotarDeps({ pular }) {
  const zipPath = join(DIST, 'aira-deps-local.zip');
  if (pular && existsSync(zipPath)) {
    log('layer de deps: reaproveitando zip existente (--skip-deps)');
    return zipPath;
  }
  const staging = join(DIST, '_staging_deps');
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(join(staging, 'python'), { recursive: true });

  const python = escolherPython();
  log(`layer de deps: pip install para ${PIP_PLATFORMS.join(' + ')} / py${PIP_PYTHON_VERSION} usando ${python} (alvo do RUNTIME, não desta máquina)`);
  execFileSync(
    python,
    [
      '-m', 'pip', 'install', '--quiet',
      ...PIP_PLATFORMS.flatMap((plataforma) => ['--platform', plataforma]),
      '--python-version', PIP_PYTHON_VERSION,
      '--only-binary=:all:',
      '--target', join(staging, 'python'),
      // boto3: o runtime da ministack NÃO traz (o da AWS traz) — sem isto os 3 handlers
      // morrem em `No module named 'boto3'`.
      'boto3',
      'openai==1.58.1',
      'pydantic==2.10.4',
      'redis>=5.0.0',
    ],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
  await zipDir(staging, zipPath);
  return zipPath;
}

async function empacotarDomainLayer() {
  const staging = join(DIST, '_staging_domain');
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  // Cópia crua do layer do repo: nenhuma transformação (ORQL-02).
  cpSync(DOMAIN_LAYER_SRC, join(staging, 'python'), { recursive: true });
  rmSync(join(staging, 'python', '__pycache__'), { recursive: true, force: true });
  const zipPath = join(DIST, 'aira-persona-domain-local.zip');
  await zipDir(staging, zipPath);
  return zipPath;
}

async function publicarLayer(nome, zipPath) {
  const res = await lambda.send(new PublishLayerVersionCommand({
    LayerName: nome,
    Content: { ZipFile: readFileSync(zipPath) },
    CompatibleRuntimes: [RUNTIME],
  }));
  log(`layer publicado: ${res.LayerVersionArn}`);
  return res.LayerVersionArn;
}

// ─────────────────────────────────────────────────────────── funções

/**
 * Env comum a todas as funções. `AWS_ENDPOINT_URL` é a peça central: os handlers chamam
 * `boto3.client("lambda"|"secretsmanager")` SEM `endpoint_url` (como em produção), e é esta
 * variável que faz o boto3 resolver para a ministack em vez da AWS real — sem tocar no código.
 */
function envBase() {
  return {
    AWS_ENDPOINT_URL: ENDPOINT_INTERNO,
    AWS_ACCESS_KEY_ID: credentials.accessKeyId,
    AWS_SECRET_ACCESS_KEY: credentials.secretAccessKey,
    AWS_DEFAULT_REGION: REGION,
    ENVIRONMENT: 'local',
  };
}

function envLlm() {
  // Repassados do ambiente de quem roda o script: sem chave de LLM o job para na geração dos
  // perfis básicos e é marcado `erro` — mesmo comportamento de produção, de propósito.
  const out = {};
  for (const chave of [
    'LLM_PROVIDER', 'LLM_MODEL', 'OPENAI_API_KEY',
    // OPENAI_BASE_URL é lido pelo próprio SDK da OpenAI. É o que permite apontar as lambdas
    // para `scripts/dev/mock-llm-server.py` e rodar a cadeia inteira offline, sem tocar no
    // código de produção (o `llm_provider` instancia `OpenAI(api_key=...)` sem base_url).
    'OPENAI_BASE_URL',
    'AZURE_OPENAI_API_KEY', 'AZURE_OPENAI_ENDPOINT', 'AZURE_OPENAI_DEPLOYMENT',
    'AZURE_OPENAI_API_VERSION',
  ]) {
    if (process.env[chave]) out[chave] = process.env[chave];
  }
  if (!out.LLM_PROVIDER) out.LLM_PROVIDER = 'openai';
  if (!out.LLM_MODEL) out.LLM_MODEL = 'gpt-4o-mini';
  return out;
}

async function upsertFuncao({ nome, handlerRelPath, variables, layers }) {
  const zipPath = join(DIST, `${nome}.zip`);
  // O arquivo se chama `handler.py` nos 3 projetos; no zip ele vai para a raiz e o Handler
  // aponta para `handler.lambda_handler`.
  await zipFileAs(join(ROOT, handlerRelPath), 'handler.py', zipPath);
  const ZipFile = readFileSync(zipPath);

  let existe = true;
  try {
    await lambda.send(new GetFunctionCommand({ FunctionName: nome }));
  } catch (err) {
    if (err?.name !== 'ResourceNotFoundException') throw err;
    existe = false;
  }

  if (!existe) {
    await lambda.send(new CreateFunctionCommand({
      FunctionName: nome,
      Runtime: RUNTIME,
      Role: 'arn:aws:iam::000000000000:role/lambda-role',
      Handler: 'handler.lambda_handler',
      Code: { ZipFile },
      Layers: layers,
      // 900 s: uma persona são 5 chamadas de LLM em sequência; o default de 3 s mataria tudo.
      Timeout: 900,
      MemorySize: 1024,
      Environment: { Variables: variables },
    }));
    log(`função criada: ${nome}`);
    return;
  }

  // Idempotência com o código ATUAL do repo: sem isto, editar um handler e rodar de novo não
  // mudaria nada e o debug seria contra código velho.
  await lambda.send(new UpdateFunctionCodeCommand({ FunctionName: nome, ZipFile }));
  await lambda.send(new UpdateFunctionConfigurationCommand({
    FunctionName: nome,
    Handler: 'handler.lambda_handler',
    Runtime: RUNTIME,
    Layers: layers,
    Timeout: 900,
    MemorySize: 1024,
    Environment: { Variables: variables },
  }));
  log(`função atualizada: ${nome}`);
}

// ─────────────────────────────────────────────────────────── SQS

async function criarFila(nome, attributes = {}) {
  const { QueueUrl } = await sqs.send(new CreateQueueCommand({ QueueName: nome, Attributes: attributes }));
  const { Attributes } = await sqs.send(new GetQueueAttributesCommand({
    QueueUrl, AttributeNames: ['QueueArn'],
  }));
  return { url: QueueUrl, arn: Attributes.QueueArn };
}

async function provisionarFilas() {
  const dlq = await criarFila(DLQ);
  const fila = await criarFila(QUEUE);
  await sqs.send(new SetQueueAttributesCommand({
    QueueUrl: fila.url,
    Attributes: {
      RedrivePolicy: JSON.stringify({ deadLetterTargetArn: dlq.arn, maxReceiveCount: '5' }),
    },
  }));
  log(`fila: ${fila.url} (DLQ ${DLQ}, maxReceiveCount=5)`);
  return fila;
}

async function garantirEventSourceMapping(filaArn) {
  const { EventSourceMappings = [] } = await lambda.send(new ListEventSourceMappingsCommand({
    FunctionName: FN_ORCHESTRATION,
  }));
  const jaExiste = EventSourceMappings.some((m) => m.EventSourceArn === filaArn);
  if (jaExiste) {
    log('event source mapping: já existe');
    return;
  }
  const res = await lambda.send(new CreateEventSourceMappingCommand({
    EventSourceArn: filaArn,
    FunctionName: FN_ORCHESTRATION,
    BatchSize: 10,
    FunctionResponseTypes: ['ReportBatchItemFailures'],
  }));
  log(`event source mapping criado: ${res.UUID} (${res.State})`);
}

// ─────────────────────────────────────────────────────────── secrets

/** Lê uma chave de um secret; `null` se o secret ou a chave não existirem. */
async function lerChaveDoSecret(nome, chave) {
  try {
    const res = await sm.send(new GetSecretValueCommand({ SecretId: nome }));
    return JSON.parse(res.SecretString ?? '{}')[chave] ?? null;
  } catch (err) {
    if (err?.name !== 'ResourceNotFoundException') throw err;
    return null;
  }
}

async function upsertSecret(nome, patch) {
  let atual = {};
  let existe = true;
  try {
    const res = await sm.send(new GetSecretValueCommand({ SecretId: nome }));
    atual = JSON.parse(res.SecretString ?? '{}');
  } catch (err) {
    if (err?.name !== 'ResourceNotFoundException') throw err;
    existe = false;
  }
  const payload = JSON.stringify({ ...atual, ...patch });
  const res = existe
    ? await sm.send(new UpdateSecretCommand({ SecretId: nome, SecretString: payload }))
    : await sm.send(new CreateSecretCommand({ Name: nome, SecretString: payload }));
  log(`secret ${existe ? 'atualizado' : 'criado'}: ${nome} (${Object.keys(patch).join(', ')})`);
  return res.ARN;
}

// ─────────────────────────────────────────────────────────── main

export async function provisionOrchestrationLocal({ skipDeps = false } = {}) {
  mkdirSync(DIST, { recursive: true });
  log(`alvo: ${ENDPOINT} (endpoint visto de dentro da lambda: ${ENDPOINT_INTERNO})`);

  // O token da lambda tem de ser IGUAL ao que a api-personas espera. Em vez de impor o nosso e
  // torcer para bater, adota-se o que já está no secret (o `bootstrap-local`/`provision-aws`
  // reescreve `local/aira/app` inteiro e pode ter gravado outro). Divergir aqui dá 401 no
  // callback, com as personas paradas no Redis e nenhum erro visível para quem usa.
  const tokenInterno = process.env.INTERNAL_ORCHESTRATION_TOKEN
    ?? (await lerChaveDoSecret(SECRET_APP, 'INTERNAL_ORCHESTRATION_TOKEN'))
    ?? TOKEN_INTERNO_PADRAO;
  log(`token interno: ${process.env.INTERNAL_ORCHESTRATION_TOKEN ? 'do ambiente' : 'do secret local/aira/app (ou default)'}`);

  const [depsZip, domainZip] = [await empacotarDeps({ pular: skipDeps }), await empacotarDomainLayer()];
  const depsArn = await publicarLayer('aira-deps-local', depsZip);
  const domainArn = await publicarLayer('aira-persona-domain-local', domainZip);
  const layers = [depsArn, domainArn];

  // O secret precisa existir ANTES da aira-orchestration-local, que resolve o nome da função
  // alvo por ele em runtime (não por env var — ver commit 4c337394).
  const orchSecretArn = await upsertSecret(SECRET_ORCH, {
    PERSONA_ORCHESTRATION_FUNCTION_NAME: FN_PERSONA_ORCHESTRATION,
  });

  await upsertFuncao({
    nome: FN_PERSONA_GENERATE,
    handlerRelPath: HANDLERS[FN_PERSONA_GENERATE],
    layers,
    variables: {
      ...envBase(),
      ...envLlm(),
      REDIS_HOST: REDIS_HOST_INTERNO,
      REDIS_PORT: '6379',
      API_INTERNAL_BASE_URL,
      // MESMO valor gravado em local/aira/app: divergir aqui faz o callback bater 401 e as
      // personas nunca chegarem ao Postgres, sem erro visível para quem usa.
      INTERNAL_ORCHESTRATION_TOKEN: tokenInterno,
    },
  });

  await upsertFuncao({
    nome: FN_PERSONA_ORCHESTRATION,
    handlerRelPath: HANDLERS[FN_PERSONA_ORCHESTRATION],
    layers,
    variables: {
      ...envBase(),
      ...envLlm(),
      REDIS_HOST: REDIS_HOST_INTERNO,
      REDIS_PORT: '6379',
      PERSONA_GENERATE_FUNCTION_NAME: FN_PERSONA_GENERATE,
    },
  });

  await upsertFuncao({
    nome: FN_ORCHESTRATION,
    handlerRelPath: HANDLERS[FN_ORCHESTRATION],
    layers,
    variables: {
      ...envBase(),
      ORCHESTRATION_CONFIG_SECRET_ARN: orchSecretArn,
    },
  });

  const fila = await provisionarFilas();
  await garantirEventSourceMapping(fila.arn);

  // A URL que a api-personas (no HOST) usa é a de fora: localhost:4566.
  await upsertSecret(SECRET_APP, {
    SQS_ORCHESTRATION_QUEUE_URL: fila.url,
    INTERNAL_ORCHESTRATION_TOKEN: tokenInterno,
  });

  log('concluído — reinicie a api-personas para ela reler o secret local/aira/app');
  return { queueUrl: fila.url };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  provisionOrchestrationLocal({ skipDeps: process.argv.includes('--skip-deps') }).catch((err) => {
    const recusou = err?.code === 'ECONNREFUSED'
      || (err instanceof AggregateError && err.errors?.some((e) => e?.code === 'ECONNREFUSED'));
    if (recusou) {
      console.error('[orquestracao-local] erro: não foi possível conectar à ministack (localhost:4566).');
      console.error('[orquestracao-local] execute: docker compose up -d ministack redis');
    } else {
      console.error('[orquestracao-local] erro:', err?.message || String(err));
    }
    process.exit(1);
  });
}
