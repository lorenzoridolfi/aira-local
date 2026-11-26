#!/usr/bin/env node
/**
 * SonarQube local — sobe, analisa e descarta a instância do profile `sonar`.
 *
 * Por que existe: a única análise Sonar do projeto roda no buildspec INLINE do
 * CodeBuild FRONTEND contra o sonarlab.mjv.com.br, e esse caminho está bloqueado
 * por permissão IAM (B-SONAR-01 no STATE.md). Sem isto não há onde medir o efeito
 * de uma correção antes de abrir MR.
 *
 * Comandos:
 *   up               sobe o servidor (profile `sonar`), espera ficar UP e garante o token
 *   scan             analisa apps/web com o sonar-scanner containerizado
 *   scan --coverage  gera a cobertura do apps/web antes de analisar
 *   reset            derruba o Sonar e apaga SÓ os volumes dele (pede confirmação)
 *   gate             espelha no local o quality gate de 16 condições do sonarlab remoto
 *   gate --check     só confere se o gate local confere com a definição (não altera nada)
 *   status           placar das 16 condições da última análise (não reanalisa)
 *
 * As 16 condições do gate `Sonar way (legacy)` do sonarlab SÃO espelhadas aqui
 * (comando `gate`), mas o veredito ✅/❌ que vale continua sendo o do remoto: o
 * espelho é placar de ensaio, e pode envelhecer se o gate remoto mudar — use
 * `gate --check` com SONAR_REMOTE_TOKEN para provar que ainda confere.
 *
 * Cross-platform e idempotente: usa Node.js para invocar `docker compose`.
 */

import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const log = (...args) => console.log('[sonar-local]', ...args);
const fail = (...args) => {
  console.error('[sonar-local] ERRO:', ...args);
  process.exit(1);
};

const SONAR_URL = 'http://localhost:9000';
const BOOT_TIMEOUT_MS = Number(process.env.SONAR_BOOT_TIMEOUT_MS ?? 300_000);

// Serviços e profiles do Sonar. Todo comando que derruba algo NOMEIA estes
// serviços: `docker compose down` sem nomes opera no PROJETO inteiro e levaria
// postgres, redis, ministack e mailhog com ele.
const SONAR_SERVICES = [
  'sonarqube',
  'sonar-db',
  'sonar-sysctl',
  'sonar-scanner',
  'sonar-scanner-squad',
  'sonar-scanner-personas',
];
const PROFILE_FLAGS = ['--profile', 'sonar', '--profile', 'sonar-scan'];

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
// Fora do git (.gitignore) — token nunca entra no repositório.
const TOKEN_FILE = join(REPO_ROOT, '.sonar-local', 'token');
const TOKEN_NAME = 'aira-local-scan';

/** Roda um comando herdando stdio. Devolve o status. */
function run(cmd, args) {
  return spawnSync(cmd, args, { stdio: 'inherit', shell: false }).status ?? 1;
}

/** Roda capturando saída — para poder traduzir erros do Docker. */
function capture(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', shell: false });
  return { status: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

/**
 * Flags `-p <projeto>` do compose, ou [] se não houver nada de pé.
 *
 * POR QUE ISTO EXISTE: o compose deriva o nome do projeto do NOME DA PASTA. Numa git
 * worktree (`Plataform-sonar-personas/`) o nome muda, o compose entende que é outro
 * projeto e tenta subir uma segunda pilha — que colide de imediato, porque os
 * `container_name` deste arquivo são fixos (`aira-sonarqube`). O erro que aparece é
 * "container name is already in use", que NÃO diz nada sobre worktree nem sobre nome de
 * projeto, e ainda deixa para trás um jogo inteiro de volumes vazios com o prefixo errado.
 *
 * A correção é reaproveitar o projeto do SonarQube que já está no ar, DETECTANDO o nome
 * pelo label do container em vez de fixá-lo numa constante: fixar mudaria, na máquina de
 * quem clonou o repo noutra pasta, qual conjunto de volumes é usado — e o histórico de
 * análises mora em volume. Sem container de pé, devolve [] e o compose decide sozinho,
 * que é o comportamento de sempre.
 */
let projectFlagsCache = null;
function projectFlags() {
  if (projectFlagsCache) return projectFlagsCache;
  const { status, out } = capture('docker', [
    'inspect',
    'aira-sonarqube',
    '--format',
    '{{index .Config.Labels "com.docker.compose.project"}}',
  ]);
  const nome = status === 0 ? out.trim() : '';
  projectFlagsCache = nome ? ['-p', nome] : [];
  return projectFlagsCache;
}

/**
 * Status do servidor. Devolve o campo `status` da API ou null se não respondeu.
 * O /api/system/status é público e distingue STARTING de UP — só TCP na 9000
 * diria "no ar" com o Sonar ainda indexando.
 */
async function systemStatus() {
  try {
    const res = await fetch(`${SONAR_URL}/api/system/status`, {
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    return (await res.json()).status ?? null;
  } catch {
    return null;
  }
}

// ─── Token de análise ───────────────────────────────────────────────────────
//
// NÃO trocamos a senha do admin. Um script de dev que muda a credencial da
// instância do usuário é invasivo e surpreende quem já entrou pela UI (o
// SonarQube força a troca no primeiro login). Se a credencial não servir, o
// script DIZ o que fazer em vez de mexer na conta.

const basic = (user, pass) => `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`;

/** Um token de análise é válido? (usa o token como usuário, senha vazia) */
async function tokenIsValid(token) {
  try {
    const res = await fetch(`${SONAR_URL}/api/authentication/validate`, {
      headers: { Authorization: basic(token, '') },
      signal: AbortSignal.timeout(5000),
    });
    return res.ok && (await res.json()).valid === true;
  } catch {
    return false;
  }
}

function readStoredToken() {
  if (!existsSync(TOKEN_FILE)) return null;
  const t = readFileSync(TOKEN_FILE, 'utf8').trim();
  return t || null;
}

function storeToken(token) {
  mkdirSync(dirname(TOKEN_FILE), { recursive: true });
  writeFileSync(TOKEN_FILE, token, 'utf8');
  chmodSync(TOKEN_FILE, 0o600);
}

const ADMIN_HELP =
  'não consegui autenticar como admin para gerar o token de análise.\n' +
  '  O SonarQube força a troca da senha no primeiro login pela UI, então a\n' +
  '  senha inicial `admin` provavelmente já não vale. Duas saídas:\n' +
  '    a) rode com a senha atual:\n' +
  '         SONAR_ADMIN_PASSWORD=<sua-senha> pnpm sonar:up\n' +
  '    b) gere um token na UI (Minha conta → Segurança → Gerar token) e grave:\n' +
  '         mkdir -p .sonar-local && printf %s <token> > .sonar-local/token\n' +
  '  O token sobrevive a trocas de senha, então isto é feito uma única vez.';

/** POST na Web API com credencial de admin. */
async function adminPost(path, params, password) {
  const url = new URL(`${SONAR_URL}${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return fetch(url, {
    method: 'POST',
    headers: { Authorization: basic('admin', password) },
    signal: AbortSignal.timeout(10_000),
  });
}

/**
 * Garante um token de análise utilizável, devolvendo-o.
 * Reusa o gravado se ainda for válido — não gera um novo a cada `up`.
 */
// Memoizado: o `gate` faz ~10 chamadas de API e sem isto o log repetiria a
// mesma linha dez vezes, escondendo o que importa.
let tokenCache = null;

async function ensureToken() {
  if (tokenCache) return tokenCache;

  const stored = readStoredToken();
  if (stored && (await tokenIsValid(stored))) {
    log('token de análise reaproveitado de .sonar-local/token');
    tokenCache = stored;
    return stored;
  }
  if (stored) log('o token gravado não é mais válido — gerando outro');

  const password = process.env.SONAR_ADMIN_PASSWORD ?? 'admin';
  let res = await adminPost('/api/user_tokens/generate', { name: TOKEN_NAME }, password);

  // Nome já usado: o valor de um token não é recuperável depois de criado,
  // então o único caminho é revogar e gerar de novo.
  if (res.status === 400) {
    await adminPost('/api/user_tokens/revoke', { name: TOKEN_NAME }, password);
    res = await adminPost('/api/user_tokens/generate', { name: TOKEN_NAME }, password);
  }

  if (res.status === 401 || res.status === 403) fail(ADMIN_HELP);
  if (!res.ok) fail(`a API recusou gerar o token (HTTP ${res.status}): ${await res.text()}`);

  const token = (await res.json()).token;
  if (!token) fail('a API respondeu sem o campo `token`.');

  storeToken(token);
  tokenCache = token;
  log('token de análise gerado e gravado em .sonar-local/token (fora do git)');
  return token;
}

function logsTail(lines = 30) {
  const { out } = capture('docker', [
    'compose',
    ...projectFlags(),
    'logs',
    '--tail',
    String(lines),
    'sonarqube',
  ]);
  return out;
}

async function up() {
  // Se já está UP, não há nada a subir (idempotência) — mas o token ainda é garantido.
  if ((await systemStatus()) === 'UP') {
    log(`já estava no ar: ${SONAR_URL}`);
    await ensureToken();
    await gate();
    return;
  }

  log('subindo o profile `sonar` (servidor + banco + ajuste de vm.max_map_count)…');
  // `sonarqube` NOMEADO de propósito: sem isso o compose subiria também os 4
  // serviços da aplicação (postgres, redis, ministack, mailhog), que não têm
  // nada a ver com analisar código. As dependências (sonar-db, sonar-sysctl)
  // vêm pelo depends_on.
  const { status, out } = capture('docker', [
    'compose',
    ...projectFlags(),
    '--profile',
    'sonar',
    'up',
    '-d',
    'sonarqube',
  ]);
  process.stdout.write(out);

  if (status !== 0) {
    // Traduz o erro mais comum em vez de repassar o texto cru do Docker.
    if (/address already in use|port is already allocated/i.test(out)) {
      fail(
        'a porta 9000 já está ocupada por outro processo.\n' +
          '  Descubra quem está usando:  lsof -i :9000\n' +
          '  Depois libere a porta e rode de novo.'
      );
    }
    fail('`docker compose up` falhou — veja a saída acima.');
  }

  const deadline = Date.now() + BOOT_TIMEOUT_MS;
  let last = null;
  while (Date.now() < deadline) {
    const s = await systemStatus();
    if (s === 'UP') {
      log(`SonarQube UP em ${SONAR_URL}`);
      await ensureToken();
      await gate();
      return;
    }
    // DB_MIGRATION_* aparece quando a versão da imagem muda: é espera legítima,
    // e sem dizer isso o usuário acha que travou.
    if (s && s !== last) {
      log(`status = ${s}…`);
      last = s;
    }
    await new Promise((r) => setTimeout(r, 5000));
  }

  console.error(logsTail());
  fail(
    `o SonarQube não ficou UP em ${Math.round(BOOT_TIMEOUT_MS / 1000)}s ` +
      `(último status: ${last ?? 'sem resposta'}).\n` +
      '  As últimas linhas do log estão acima. Causa comum: RAM insuficiente no\n' +
      '  Docker — o SonarQube pede ~4 GB. Confira com `docker info`.'
  );
}

// ─── Quality gate espelhado do sonarlab.mjv.com.br ─────────────────────────
//
// As 16 condições do gate `Sonar way (legacy)`, medidas em
// /api/qualitygates/show do sonarlab em 2026-07-29 (mesma build de servidor:
// 26.2.0.119303) e registradas em
// .specs/features/sonar-quality-gate-conditions/context.md.
//
// ⚠️ Esta lista é uma CÓPIA. O risco é ela envelhecer sem ninguém notar quando
// o gate remoto mudar — foi o motivo pelo qual o gate espelhado esteve fora de
// escopo. Por isso existe `gate --check`, e por isso ele compara contra o
// remoto quando SONAR_REMOTE_TOKEN está no ambiente.
//
// A assimetria é real, não erro de transcrição: os ratings de New Code usam
// `new_*_rating` e os de Overall usam `software_quality_*_rating`.
const GATE_NAME = 'Sonar way (legacy)';
const GATE_CONDITIONS = [
  // New Code
  { metric: 'new_security_hotspots_reviewed', op: 'LT', error: '100' },
  { metric: 'new_coverage', op: 'LT', error: '80' },
  { metric: 'new_duplicated_lines_density', op: 'GT', error: '3' },
  { metric: 'new_maintainability_rating', op: 'GT', error: '1' },
  { metric: 'new_software_quality_high_issues', op: 'GT', error: '0' },
  { metric: 'new_software_quality_medium_issues', op: 'GT', error: '0' },
  { metric: 'new_reliability_rating', op: 'GT', error: '1' },
  { metric: 'new_security_rating', op: 'GT', error: '1' },
  // Overall
  { metric: 'security_hotspots_reviewed', op: 'LT', error: '100' },
  { metric: 'coverage', op: 'LT', error: '80' },
  { metric: 'duplicated_lines_density', op: 'GT', error: '3' },
  { metric: 'software_quality_maintainability_rating', op: 'GT', error: '1' },
  { metric: 'software_quality_high_issues', op: 'GT', error: '0' },
  { metric: 'software_quality_medium_issues', op: 'GT', error: '0' },
  { metric: 'software_quality_reliability_rating', op: 'GT', error: '1' },
  { metric: 'software_quality_security_rating', op: 'GT', error: '1' },
];
const REMOTE_URL = 'https://sonarlab.mjv.com.br';

// ─── Alvos de análise ───────────────────────────────────────────────────────
//
// Registro em vez de código duplicado: cada alvo diz qual serviço de scanner usar, qual
// projeto publica, de onde vem a cobertura e como gerá-la. Acrescentar uma das outras APIs
// Python é acrescentar uma entrada aqui + um serviço no compose.
//
// `gate`: nome do quality gate ESPELHADO no local, ou null. Só o front tem — as 16
// condições do `Sonar way (legacy)` foram medidas no projeto FRONTEND do sonarlab e não há
// evidência de que o remoto as cobra das APIs Python. Ver D1 em
// .specs/features/sonar-local-api-ai-squad/context.md.
const TARGETS = {
  web: {
    service: 'sonar-scanner',
    projectKey: 'Aira-Platform-Dev-Frontend',
    coverageFile: join(REPO_ROOT, 'apps', 'web', 'coverage', 'lcov.info'),
    coverageLabel: 'apps/web/coverage/lcov.info',
    coverageCmd: ['pnpm', ['--filter', 'web', 'run', 'test:coverage']],
    // Falhas PRÉ-EXISTENTES da suíte, medidas. Ver o comentário do `scan` sobre por que a
    // análise segue mesmo com suíte vermelha.
    knownFailures: '4 falhas / 784 passando',
    gate: GATE_NAME,
  },
  'api-ai-squad': {
    service: 'sonar-scanner-squad',
    projectKey: 'Aira-Platform-Dev-Api-Ai-Squad',
    coverageFile: join(REPO_ROOT, 'apps', 'api-ai-squad', 'coverage.xml'),
    coverageLabel: 'apps/api-ai-squad/coverage.xml',
    coverageCmd: ['pnpm', ['--filter', 'api-ai-squad', 'run', 'test:coverage']],
    // Só tests/unit (scripts/test-coverage.mjs). Falha pré-existente medida em 14/10/2026:
    // test_run_engine_default_is_loop_and_accepts_graph (o default do settings virou graph).
    knownFailures: '1 falha / 2021 passando (tests/unit)',
    gate: null,
  },
  'api-personas': {
    service: 'sonar-scanner-personas',
    projectKey: 'Aira-Plataform-Dev-Api-Personas-Sinteticas-Quali',
    coverageFile: join(
      REPO_ROOT,
      'apps',
      'api-personas-sinteticas-quali',
      'coverage.xml'
    ),
    coverageLabel: 'apps/api-personas-sinteticas-quali/coverage.xml',
    coverageCmd: [
      'pnpm',
      ['--filter', 'api-personas-sinteticas-quali', 'run', 'test:coverage'],
    ],
    // Baseline VERDE desde `22990881` (as 2 falhas de test_config.py eram asserts
    // defasados dos defaults, não falha ambiental). Se a suíte ficar vermelha aqui, é
    // regressão de verdade — não normalize atualizando este texto.
    knownFailures: 'nenhuma — 204 passando, 78 deselecionados (-m "not pg")',
    // Sem gate: as 16 condições do `Sonar way (legacy)` foram medidas no projeto do
    // FRONT. Não há evidência de que o remoto as cobre desta API Python, e inventar um
    // gate local produziria um veredito que o remoto não confirma.
    gate: null,
  },
  'api-gateway': {
    service: 'sonar-scanner-gateway',
    projectKey: 'Aira-Plataform-Dev-Api-Gateway',
    coverageFile: join(REPO_ROOT, 'apps', 'api-gateway', 'coverage', 'lcov.info'),
    coverageLabel: 'apps/api-gateway/coverage/lcov.info',
    coverageCmd: ['pnpm', ['--filter', 'api-gateway', 'run', 'test:coverage']],
    // Baseline VERDE medida em `d624a7eb`. Não é "razoável" nem "quase tudo passando":
    // é zero falha. Suíte vermelha aqui é regressão sua — não normalize atualizando
    // este texto.
    knownFailures: 'nenhuma — 127 passando / 13 arquivos',
    // Sem gate, pelo mesmo motivo dos dois alvos acima: as 16 condições do
    // `Sonar way (legacy)` foram medidas no projeto do FRONT. Aqui o veredito
    // autoritativo é o do sonarlab; o local serve para medir DELTAS (ncloc, coverage,
    // duplicação, contagem de issue e hotspot) entre uma mudança e outra.
    gate: null,
  },
};
const DEFAULT_TARGET = 'web';

// Mantido para os comandos que só operam no front (`gate`).
const PROJECT_KEY = TARGETS[DEFAULT_TARGET].projectKey;

/** Alvo pedido em `--target=<nome>`; default `web` para não mudar o comando de hoje. */
function resolveTarget() {
  const arg = process.argv.find((a) => a.startsWith('--target='));
  const name = arg ? arg.slice('--target='.length) : DEFAULT_TARGET;
  const target = TARGETS[name];
  if (!target) {
    fail(
      `alvo desconhecido: "${name}".\n` +
        `  Alvos válidos: ${Object.keys(TARGETS).join(', ')}\n` +
        `  Sem \`--target\` o alvo é \`${DEFAULT_TARGET}\`.`
    );
  }
  return { name, ...target };
}

async function scan() {
  const target = resolveTarget();
  const withCoverage = process.argv.includes('--coverage');

  if (withCoverage) {
    log(`gerando a cobertura do ${target.name} antes de analisar…`);
    const mtime = (f) => (existsSync(f) ? statSync(f).mtimeMs : 0);
    const before = mtime(target.coverageFile);
    const [cmd, args] = target.coverageCmd;
    const suiteStatus = run(cmd, args);

    const fresh = mtime(target.coverageFile) > before;

    // As suítes dos dois alvos têm falhas PRÉ-EXISTENTES (ver `knownFailures`). Abortar a
    // análise por causa delas tornaria esta ferramenta inutilizável no repositório — e o
    // relatório de cobertura é gravado mesmo com teste falhando. O que NÃO se aceita é
    // analisar com relatório velho: aí o número publicado descreveria outro código.
    if (suiteStatus !== 0 && fresh) {
      log(`⚠️  a suíte do ${target.name} falhou, mas a cobertura FOI gerada — seguindo.`);
      log('    o Sonar mede cobertura, não o resultado da suíte. Veja as falhas acima.');
      log(`    baseline conhecida deste alvo: ${target.knownFailures}.`);
    } else if (suiteStatus !== 0) {
      fail(`a suíte do ${target.name} falhou e nenhum relatório novo de cobertura foi gerado.`);
    }
  }

  // Guarda que existe por causa de um falso negativo REAL: sem relatório de cobertura o
  // Sonar publica 0,0% em silêncio. É exatamente o que engana hoje no painel remoto do
  // front, onde a cobertura aparece como 0,0% sendo a real ~41%.
  // Um Sonar local que reproduz esse engano não serve para nada.
  if (!existsSync(target.coverageFile)) {
    // O alvo default não aparece na dica: o comando de quem analisa o front continua
    // sendo exatamente o de antes desta feature.
    const flag = target.name === DEFAULT_TARGET ? '' : ` --target=${target.name}`;
    fail(
      `${target.coverageLabel} não existe — a análise publicaria 0,0% de\n` +
        '  cobertura, que é falso e engana a leitura do painel. Gere primeiro:\n' +
        `    pnpm sonar:scan${flag} --coverage        (faz as duas coisas)\n` +
        '  ou:\n' +
        `    ${target.coverageCmd[0]} ${target.coverageCmd[1].join(' ')}`
    );
  }

  if ((await systemStatus()) !== 'UP') {
    fail('o SonarQube local não está no ar. Suba com `pnpm sonar:up`.');
  }

  const token = await ensureToken();

  log(`rodando o sonar-scanner containerizado (alvo ${target.name})…`);
  // O token vai por -e (nunca pelo .env da raiz, que é env da APLICAÇÃO).
  const status = run('docker', [
    'compose',
    ...projectFlags(),
    '--profile',
    'sonar-scan',
    'run',
    '--rm',
    '-e',
    `SONAR_TOKEN=${token}`,
    target.service,
  ]);
  if (status !== 0) fail('o sonar-scanner falhou — veja a saída acima.');

  log(`análise publicada: ${SONAR_URL}/dashboard?id=${target.projectKey}`);

  // O servidor processa o relatório de forma assíncrona: sem esperar, o placar
  // sairia da análise ANTERIOR.
  log('aguardando o servidor processar o relatório…');
  await new Promise((r) => setTimeout(r, 15_000));
  await gateStatus(target);
}

// Volumes do Sonar, um a um e por nome EXPLÍCITO. Nunca derivar por prefixo:
// `docker volume rm $(docker volume ls -q | grep sonar)` pegaria volume de
// qualquer outro projeto na máquina que tenha "sonar" no nome.
const SONAR_VOLUMES = [
  'sonar-db-data',
  'sonarqube-data',
  'sonarqube-extensions',
  'sonarqube-logs',
  'sonarqube-temp',
  'sonar-scanner-cache',
];

/** Pergunta no terminal. Qualquer coisa diferente de "s"/"sim" cancela. */
async function confirm(question) {
  process.stdout.write(question);
  const answer = await new Promise((resolve) => {
    process.stdin.setEncoding('utf8');
    process.stdin.once('data', (d) => resolve(String(d).trim().toLowerCase()));
    process.stdin.resume();
  });
  process.stdin.pause();
  return answer === 's' || answer === 'sim';
}

/** Nome real dos volumes (o compose prefixa com o nome do projeto). */
function existingSonarVolumes() {
  const { out } = capture('docker', ['volume', 'ls', '--format', '{{.Name}}']);
  const all = out.split('\n').map((l) => l.trim());
  return SONAR_VOLUMES.flatMap((v) => all.filter((name) => name.endsWith(v)));
}

async function reset() {
  const volumes = existingSonarVolumes();
  if (!volumes.length) {
    log('nenhum volume do Sonar encontrado — nada a apagar.');
    return;
  }

  log('serão APAGADOS os volumes:');
  for (const v of volumes) console.log(`    ${v}`);
  log('os volumes da aplicação (postgres18-data, redis-data) NÃO são tocados.');

  if (!(await confirm('[sonar-local] confirma? (s/N) '))) {
    log('cancelado — nada foi apagado.');
    return;
  }

  // Serviços NOMEADOS: `down` sem nomes opera no projeto inteiro e derrubaria
  // postgres, redis, ministack e mailhog junto.
  run('docker', [
    'compose',
    ...projectFlags(),
    ...PROFILE_FLAGS,
    'down',
    ...SONAR_SERVICES,
  ]);
  if (run('docker', ['volume', 'rm', ...volumes]) !== 0) {
    fail('não foi possível apagar algum volume — veja a saída acima.');
  }
  log('volumes do Sonar apagados. O próximo `pnpm sonar:up` recria a instância do zero.');
}

/**
 * GET/POST autenticado por token na API local.
 * `soft: true` devolve null em vez de abortar — para leitura de placar, que nunca deve
 * derrubar o comando (projeto sem análise ainda responde 404).
 */
async function api(path, { method = 'GET', params = {}, soft = false } = {}) {
  const token = await ensureToken();
  const url = new URL(`${SONAR_URL}${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, {
    method,
    headers: { Authorization: basic(token, '') },
    signal: AbortSignal.timeout(15_000),
  });
  const body = await res.text();
  if (!res.ok) {
    if (soft) return null;
    fail(`${method} ${path} → HTTP ${res.status}: ${body.slice(0, 300)}`);
  }
  return body ? JSON.parse(body) : {};
}

/** Chave estável de comparação de condição. */
const condKey = (c) => `${c.metric}|${c.op}|${String(c.error)}`;

/** Condições do gate remoto, se houver token do sonarlab no ambiente. */
async function remoteConditions() {
  const token = process.env.SONAR_REMOTE_TOKEN;
  if (!token) return null;
  const url = new URL(`${REMOTE_URL}/api/qualitygates/show`);
  url.searchParams.set('name', GATE_NAME);
  const res = await fetch(url, {
    headers: { Authorization: basic(token, '') },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) fail(`o sonarlab respondeu HTTP ${res.status} — token inválido ou sem VPN?`);
  return (await res.json()).conditions.map((c) => ({
    metric: c.metric,
    op: c.op,
    error: String(c.error),
  }));
}

async function gate() {
  const checkOnly = process.argv.includes('--check');

  // O espelho vale SÓ para o front. Recusar explicitamente é melhor que ignorar o
  // `--target`: quem pediu um gate para o alvo Python precisa saber que a decisão foi não
  // ter um, e não achar que o comando funcionou.
  const target = resolveTarget();
  if (!target.gate) {
    fail(
      `o alvo "${target.name}" NÃO tem quality gate espelhado, por decisão (D1).\n` +
        '  As 16 condições do `Sonar way (legacy)` foram medidas no projeto FRONTEND do\n' +
        '  sonarlab; não há evidência de que o remoto as cobra das APIs Python, e não é\n' +
        '  possível conferir (VPN + secret `sonar/auth` negado ao papel SSO). Espelhá-las\n' +
        '  aqui produziria um ❌ inventado por nós.\n' +
        `  Para ver as métricas deste alvo:  pnpm sonar:status --target=${target.name}`
    );
  }

  if ((await systemStatus()) !== 'UP') fail('o SonarQube local não está no ar (`pnpm sonar:up`).');

  // Fonte de verdade preferida: o próprio remoto. Cai para a cópia embutida
  // quando não há token — e DIZ qual das duas usou.
  const remote = await remoteConditions();
  const expected = remote ?? GATE_CONDITIONS;
  if (remote) {
    log(`definição lida AO VIVO do ${REMOTE_URL} (${remote.length} condições)`);
    const copied = new Set(GATE_CONDITIONS.map(condKey));
    const drift = remote.filter((c) => !copied.has(condKey(c)));
    const extra = GATE_CONDITIONS.filter((c) => !new Set(remote.map(condKey)).has(condKey(c)));
    if (drift.length || extra.length) {
      log('⚠️  a CÓPIA embutida neste script divergiu do remoto:');
      for (const c of drift) console.log(`      só no remoto: ${condKey(c)}`);
      for (const c of extra) console.log(`      só na cópia:  ${condKey(c)}`);
      log('    atualize GATE_CONDITIONS em scripts/dev/sonar-local.mjs.');
    } else {
      log('✅ a cópia embutida confere com o remoto, condição por condição');
    }
  } else {
    log(`definição vinda da cópia embutida (${expected.length} condições).`);
    log('    para conferir contra o sonarlab: SONAR_REMOTE_TOKEN=<token> pnpm sonar:gate --check');
  }

  const gates = (await api('/api/qualitygates/list')).qualitygates;
  const existing = gates.find((g) => g.name === GATE_NAME);

  if (checkOnly) {
    if (!existing) fail(`o gate "${GATE_NAME}" não existe no local. Rode \`pnpm sonar:gate\`.`);
    const atual = (await api('/api/qualitygates/show', { params: { name: GATE_NAME } })).conditions;
    const have = new Set(atual.map(condKey));
    const want = new Set(expected.map(condKey));
    const faltando = expected.filter((c) => !have.has(condKey(c)));
    const sobrando = atual.filter((c) => !want.has(condKey(c)));
    if (faltando.length || sobrando.length) {
      for (const c of faltando) console.error(`  faltando: ${condKey(c)}`);
      for (const c of sobrando) console.error(`  sobrando: ${condKey(c)}`);
      fail(
        `o gate local DIVERGE da definição (${atual.length} condições, esperado ${expected.length}).`
      );
    }
    log(`✅ gate local confere: ${atual.length} condições idênticas à definição`);
    return;
  }

  if (existing?.isBuiltIn) fail(`"${GATE_NAME}" é built-in e não pode ser editado.`);
  if (!existing) {
    await api('/api/qualitygates/create', { method: 'POST', params: { name: GATE_NAME } });
    log(`gate "${GATE_NAME}" criado`);
  }

  const atual = (await api('/api/qualitygates/show', { params: { name: GATE_NAME } })).conditions;
  const porMetrica = new Map(atual.map((c) => [c.metric, c]));
  let criadas = 0;
  let corrigidas = 0;

  for (const want of expected) {
    const have = porMetrica.get(want.metric);
    if (!have) {
      await api('/api/qualitygates/create_condition', {
        method: 'POST',
        params: { gateName: GATE_NAME, metric: want.metric, op: want.op, error: want.error },
      });
      criadas++;
    } else if (condKey(have) !== condKey(want)) {
      await api('/api/qualitygates/update_condition', {
        method: 'POST',
        params: { id: have.id, metric: want.metric, op: want.op, error: want.error },
      });
      log(`condição corrigida: ${want.metric} ${have.op} ${have.error} → ${want.op} ${want.error}`);
      corrigidas++;
    }
    porMetrica.delete(want.metric);
  }

  // O que sobrou não está na definição: divergência silenciosa é o risco que
  // motivou o gate espelhado a ficar fora de escopo. Remove e DIZ qual.
  for (const extra of porMetrica.values()) {
    await api('/api/qualitygates/delete_condition', { method: 'POST', params: { id: extra.id } });
    log(`condição REMOVIDA (não está na definição): ${condKey(extra)}`);
  }

  // O `select` exige projeto existente. Numa instância virgem (antes da 1ª
  // análise) o projeto ainda não existe, então provisiona — assim o gate já vale
  // para a PRIMEIRA análise, e não só a partir da segunda.
  const busca = await api('/api/projects/search', { params: { projects: PROJECT_KEY } });
  if (!busca.components?.length) {
    await api('/api/projects/create', {
      method: 'POST',
      params: { project: PROJECT_KEY, name: PROJECT_KEY },
    });
    log(`projeto ${PROJECT_KEY} provisionado (o gate passa a valer já na 1ª análise)`);
  }

  await api('/api/qualitygates/select', {
    method: 'POST',
    params: { gateName: GATE_NAME, projectKey: PROJECT_KEY },
  });

  const final = (await api('/api/qualitygates/show', { params: { name: GATE_NAME } })).conditions;
  if (criadas === 0 && corrigidas === 0 && !existing === false) {
    log(`sem mudanças — ${final.length} condições já espelhadas e atribuídas a ${PROJECT_KEY}`);
  } else {
    log(`${final.length} condições aplicadas (${criadas} criadas, ${corrigidas} corrigidas) e`);
    log(`gate atribuído ao projeto ${PROJECT_KEY}`);
  }
}

// Métricas que descrevem um alvo SEM gate espelhado. Não são as do gate: são as que
// respondem "qual é o retrato deste serviço".
const MEASURE_KEYS = [
  'ncloc',
  'line_coverage',
  'coverage',
  'duplicated_lines_density',
  'software_quality_high_issues',
  'software_quality_medium_issues',
  'security_hotspots',
  'cognitive_complexity',
];

/**
 * Placar de um alvo sem gate espelhado: as métricas, e a razão de não haver veredito.
 * Imprimir as 16 condições como "não avaliada" (o que o placar do gate faria) leria como
 * "o gate existe e está incompleto" — pior que não imprimir.
 */
async function metricsOnly(target) {
  console.log('');
  log(`alvo ${target.name} — projeto ${target.projectKey}`);
  log('este alvo NÃO tem quality gate espelhado no local, por decisão (D1): aqui se MEDE.');
  log('    nenhum veredito ✅/❌ deste projeto vale como decisão de qualidade.');

  const res = await api('/api/measures/component', {
    soft: true,
    params: { component: target.projectKey, metricKeys: MEASURE_KEYS.join(',') },
  });
  const medidas = new Map((res?.component?.measures ?? []).map((m) => [m.metric, m.value]));
  if (!medidas.size) {
    log(
      `sem análise publicada ainda — rode \`pnpm sonar:scan --target=${target.name} --coverage\`.`
    );
    return;
  }

  console.log('');
  for (const key of MEASURE_KEYS) {
    console.log(`    ${key.padEnd(32)} ${String(medidas.get(key) ?? '—').padStart(12)}`);
  }
  // A cobertura é o número que mais engana neste painel: sem relatório o Sonar publica
  // 0,0% em silêncio, e o campo `coverage` mistura linhas e condições (nunca bate com o
  // total do pytest-cov). `line_coverage` é o comparável.
  if (medidas.get('line_coverage') === undefined) {
    log('⚠️  sem cobertura publicada — analisou sem `--coverage`?');
  }
}

/** Placar das 16 condições da última análise. NUNCA falha por resultado do gate. */
async function gateStatus(target = resolveTarget()) {
  if (!target.gate) return metricsOnly(target);

  let st;
  try {
    st = await api('/api/qualitygates/project_status', {
      params: { projectKey: target.projectKey },
    });
  } catch {
    return;
  }
  const ps = st.projectStatus;
  if (!ps || !ps.conditions?.length) {
    log('sem análise para avaliar o gate ainda.');
    return;
  }
  const RATING = { 1: 'A', 2: 'B', 3: 'C', 4: 'D', 5: 'E' };
  const isRating = (m) => m.includes('rating');
  const porMetrica = new Map(ps.conditions.map((c) => [c.metricKey, c]));

  console.log('');
  log(`quality gate "${target.gate}" — ${ps.status} (projeto ${target.projectKey})`);

  // Percorre as 16 da DEFINIÇÃO, não as devolvidas pela API: sem código novo no
  // período, o SonarQube OMITE as condições `new_*` percentuais da resposta
  // (medido: vieram 13 de 16). Listar só o que a API devolve esconderia 3
  // condições e daria a impressão de um gate menor do que o real.
  let bloco = null;
  for (const want of GATE_CONDITIONS) {
    const atual = want.metric.startsWith('new_') ? 'New Code' : 'Overall';
    if (atual !== bloco) {
      console.log(`    ── ${atual} ──`);
      bloco = atual;
    }
    const c = porMetrica.get(want.metric);
    const alvo = isRating(want.metric)
      ? `${want.op} ${RATING[want.error] ?? want.error}`
      : `${want.op} ${want.error}`;
    const valor = !c
      ? 'não avaliada'
      : isRating(want.metric)
        ? (RATING[c.actualValue] ?? c.actualValue)
        : (c.actualValue ?? '—');
    const marca = !c ? '· ' : c.status === 'OK' ? '✅' : c.status === 'ERROR' ? '❌' : '· ';
    console.log(
      `    ${marca} ${want.metric.padEnd(42)} ${String(valor).padStart(12)}  (falha se ${alvo})`
    );
  }

  const avaliadas = GATE_CONDITIONS.filter((w) => porMetrica.has(w.metric)).length;
  console.log('');
  log(`${avaliadas} de ${GATE_CONDITIONS.length} condições avaliadas — as demais não têm código`);
  log('    novo no período para medir (o local não tem baseline de release como o remoto).');
  log('⚠️  este veredito é do gate ESPELHADO no local — o oficial é o do sonarlab remoto.');
}

const COMMANDS = { up, scan, reset, gate, status: gateStatus };

const cmd = process.argv[2];
if (!cmd || !(cmd in COMMANDS)) {
  console.error(`uso: node scripts/dev/sonar-local.mjs <${Object.keys(COMMANDS).join('|')}>`);
  process.exit(1);
}
await COMMANDS[cmd]();
