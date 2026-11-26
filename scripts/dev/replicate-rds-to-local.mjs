#!/usr/bin/env node
/**
 * Replica o RDS de dev (`airadb`) para o Postgres local (`aira_app` do container aira-postgres).
 * Spec: .specs/features/replicar-rds-dev-para-local/spec.md
 *
 * Uso (VPN ligada, container aira-postgres de pé):
 *   pnpm db:replicate-rds            → só mostra o plano (não toca em nada)
 *   pnpm db:replicate-rds -- --yes   → backup do aira_app, dump do RDS, drop/recreate, restore,
 *                                      migrations SQL do api-app (`vector_store` — o RDS não tem)
 *
 * Origem da URL do RDS (nunca impressa):
 *   RDS_DATABASE_URL=postgresql://...          (env), ou
 *   chave DATABASE_URL do secret dev/aira/app  (aws CLI; AWS_PROFILE opcional)
 *
 * Por que um relay TCP: o RDS resolve para 172.18.32.42 e a rede do compose `plataform_aira`
 * é 172.18.0.0/16 — dentro da VM do Docker esse IP cai na bridge, então NENHUM container
 * alcança o RDS. O host alcança; o script escuta em 127.0.0.1:<efêmera> e repassa ao RDS, e o
 * pg_dump 18 do próprio aira-postgres conecta via host.docker.internal:<porta>.
 *
 * Tudo que passa pelo relay usa spawn ASSÍNCRONO: spawnSync travaria o event loop e o relay
 * pararia de repassar bytes.
 */
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { createReadStream, createWriteStream, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyApiAppSqlMigrations } from './apply-api-app-sql-migrations.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const DUMPS = resolve(here, '../../.db-dumps');
const CONTAINER = 'aira-postgres';
// Hosts que significam "o aira-postgres do compose". Qualquer outro é recusado: este script
// faz DROP DATABASE no destino.
const LOCAL_DB_HOSTS = new Set(['localhost', '127.0.0.1', 'aira-postgres', 'postgres', 'host.docker.internal']);
const LOCAL_MAJOR = 18;
// ARN completa: o nome curto não resolve para a role SSO.
const SECRET_ID = 'arn:aws:secretsmanager:us-east-1:546494700342:secret:dev/aira/app-CyRVet';
const YES = process.argv.includes('--yes');

let relay;
// Preenchidos por targetDb() no início do main.
let LOCAL_DB;
let LOCAL_USER;

function fail(msg) {
  console.error(`✗ ${msg}`);
  relay?.close();
  process.exit(1);
}

/** Destino = `DATABASE_URL` do `.env` da raiz, a mesma fonte que o bootstrap usa nas APIs. */
function targetDb() {
  let raw;
  try {
    raw = readFileSync(resolve(here, '../../.env'), 'utf8').match(/^\s*DATABASE_URL\s*=\s*(\S+)\s*$/m)?.[1];
  } catch {
    fail('.env da raiz não encontrado (ver .env.example)');
  }
  if (!raw) fail('DATABASE_URL ausente no .env da raiz (ver .env.example)');
  let u;
  try {
    u = new URL(raw);
  } catch {
    fail('DATABASE_URL do .env da raiz não é uma URL válida');
  }
  if (!LOCAL_DB_HOSTS.has(u.hostname)) {
    fail(`DATABASE_URL aponta para ${u.hostname}, não para o ${CONTAINER} local — recusado (o script apaga o banco destino)`);
  }
  const db = u.pathname.slice(1);
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(db)) fail(`nome de banco inesperado no DATABASE_URL: ${db}`);
  return { db, user: decodeURIComponent(u.username) || 'aira' };
}

function sourceUrl() {
  if (process.env.RDS_DATABASE_URL) {
    return { raw: process.env.RDS_DATABASE_URL, from: 'env RDS_DATABASE_URL' };
  }
  const args = [
    'secretsmanager', 'get-secret-value', '--secret-id', SECRET_ID,
    '--region', 'us-east-1', '--query', 'SecretString', '--output', 'text',
  ];
  if (process.env.AWS_PROFILE) args.push('--profile', process.env.AWS_PROFILE);
  const r = spawnSync('aws', args, { encoding: 'utf8' });
  if (r.status !== 0) {
    fail(`não li o secret dev/aira/app (defina RDS_DATABASE_URL ou AWS_PROFILE): ${r.stderr.trim()}`);
  }
  let raw;
  try {
    raw = JSON.parse(r.stdout).DATABASE_URL;
  } catch {
    fail('SecretString de dev/aira/app não é JSON');
  }
  if (!raw) fail('secret dev/aira/app sem a chave DATABASE_URL');
  return { raw, from: 'secret dev/aira/app' };
}

function startRelay(host, port) {
  return new Promise((ok, ko) => {
    const server = net.createServer((client) => {
      const upstream = net.connect(port, host);
      client.setNoDelay(true);
      upstream.setNoDelay(true);
      client.pipe(upstream).pipe(client);
      upstream.on('error', () => client.destroy());
      client.on('error', () => upstream.destroy());
    });
    server.on('error', ko);
    server.listen(0, '127.0.0.1', () => ok(server));
  });
}

/** Roda um comando; stdin/stdout podem ser arquivos. Resolve sempre — quem chama olha `code`. */
function run(cmd, args, { env, input, stdinFile, stdoutFile } = {}) {
  return new Promise((ok) => {
    const child = spawn(cmd, args, {
      env: { ...process.env, ...env },
      stdio: [input !== undefined || stdinFile ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    // Com arquivo, só resolve depois do flush — senão o statSync logo em seguida lê tamanho parcial.
    let flushed = Promise.resolve();
    if (stdoutFile) {
      const out = createWriteStream(stdoutFile);
      flushed = new Promise((done) => out.on('close', done));
      child.stdout.pipe(out);
    } else child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    if (stdinFile) createReadStream(stdinFile).pipe(child.stdin);
    else if (input !== undefined) child.stdin.end(input);
    child.on('close', (code) => flushed.then(() => ok({ code, stdout, stderr })));
  });
}

// SQL sempre por stdin (`-f -`): evita escapar aspas através de docker exec + sh.
const psqlLocal = (db, sql) =>
  run('docker', ['exec', '-i', CONTAINER, 'psql', '-U', LOCAL_USER, '-d', db,
    '-v', 'ON_ERROR_STOP=1', '-At', '-f', '-'], { input: sql });

let SRC_ENV;
const psqlRds = (sql) =>
  run('docker', ['exec', '-i', '-e', 'SRC_URL', CONTAINER, 'sh', '-c',
    'exec psql "$SRC_URL" -v ON_ERROR_STOP=1 -At -f -'], { env: SRC_ENV, input: sql });

async function must(label, p) {
  const r = await p;
  if (r.code !== 0) fail(`${label}: ${r.stderr.trim()}`);
  return r.stdout.trim();
}

const lines = (s) => (s ? s.split('\n') : []);

const COUNT_SQL = `
select format('%I.%I', n.nspname, c.relname) || '|' ||
  (xpath('/row/c/text()', query_to_xml(
    format('select count(*) as c from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where c.relkind in ('r', 'p')
  and n.nspname not in ('pg_catalog', 'information_schema')
  and n.nspname not like 'pg_toast%'
order by 1;`;

const toMap = (out) => new Map(lines(out).map((l) => l.split('|')));

async function main() {
  const running = spawnSync('docker', ['inspect', '-f', '{{.State.Running}}', CONTAINER], { encoding: 'utf8' });
  if (running.stdout.trim() !== 'true') fail(`container ${CONTAINER} não está de pé (docker compose up -d postgres)`);

  ({ db: LOCAL_DB, user: LOCAL_USER } = targetDb());
  const { raw, from } = sourceUrl();
  const src = new URL(raw);
  const rdsHost = src.hostname;
  const rdsPort = Number(src.port || 5432);
  const rdsDb = src.pathname.slice(1);
  console.log(`→ origem : ${rdsHost}/${rdsDb} (${from})`);
  console.log(`→ destino: ${CONTAINER}/${LOCAL_DB}`);

  relay = await startRelay(rdsHost, rdsPort);
  const viaRelay = new URL(raw);
  viaRelay.hostname = 'host.docker.internal';
  viaRelay.port = String(relay.address().port);
  // Só o que o libpq entende: `?schema=` do Prisma, por exemplo, derruba o psql.
  viaRelay.search = '';
  viaRelay.searchParams.set('sslmode', 'require');
  SRC_ENV = { SRC_URL: viaRelay.toString() };

  const [versionNum, rdsSize] = (await must(
    'conexão com o RDS (VPN ligada?)',
    psqlRds(`select current_setting('server_version_num') || '|' || pg_size_pretty(pg_database_size(current_database()));`),
  )).split('|');
  const rdsMajor = Math.floor(Number(versionNum) / 10000);
  console.log(`→ RDS    : Postgres ${rdsMajor}, ${rdsSize}`);
  if (rdsMajor > LOCAL_MAJOR) fail(`RDS é pg${rdsMajor} e o local é pg${LOCAL_MAJOR}: o dump não restaura`);

  const rdsExt = lines(await must('extensões do RDS', psqlRds('select extname from pg_extension order by 1;')));
  const localExt = new Set(lines(await must('extensões locais', psqlLocal('postgres', 'select name from pg_available_extensions;'))));
  const missingExt = rdsExt.filter((e) => !localExt.has(e));
  console.log(`→ extensões no RDS: ${rdsExt.join(', ')}`);
  if (missingExt.length) console.warn(`⚠ indisponíveis no local (os objetos delas vão falhar no restore): ${missingExt.join(', ')}`);

  const localExists = (await must('bancos locais', psqlLocal('postgres',
    `select count(*) from pg_database where datname = '${LOCAL_DB}';`))) === '1';

  const ts = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');
  const backupFile = resolve(DUMPS, `${LOCAL_DB}-local-${ts}.dump`);
  const dumpFile = resolve(DUMPS, `${rdsDb}-rds-${ts}.dump`);

  console.log('\nPlano:');
  console.log(`  1. backup do ${LOCAL_DB} local → ${localExists ? backupFile : '(não existe, pula)'}`);
  console.log(`  2. dump do RDS               → ${dumpFile}`);
  console.log(`  3. DROP + CREATE ${LOCAL_DB} (owner ${LOCAL_USER})`);
  console.log('  4. pg_restore --no-owner --no-privileges');
  console.log('  5. confere a contagem de linhas por tabela RDS × local');
  console.log('  6. aplica as migrations SQL do api-app (vector_store)');
  if (!YES) {
    console.log('\nNada foi alterado. Rode de novo com --yes para executar.');
    relay.close();
    return;
  }

  mkdirSync(DUMPS, { recursive: true });

  if (localExists) {
    console.log(`\n[1/6] backup do ${LOCAL_DB} local…`);
    await must('backup local', run('docker', ['exec', CONTAINER, 'pg_dump', '-U', LOCAL_USER, '-Fc', '-d', LOCAL_DB],
      { stdoutFile: backupFile }));
    console.log(`      ${(statSync(backupFile).size / 1e6).toFixed(1)} MB`);
  }

  console.log('[2/6] dump do RDS (pode levar alguns minutos)…');
  const t0 = Date.now();
  await must('dump do RDS', run('docker', ['exec', '-e', 'SRC_URL', CONTAINER, 'sh', '-c',
    'exec pg_dump -Fc --no-owner --no-privileges --dbname="$SRC_URL"'], { env: SRC_ENV, stdoutFile: dumpFile }));
  const dumpSize = statSync(dumpFile).size;
  if (dumpSize === 0) fail('dump do RDS saiu vazio — banco local NÃO foi tocado');
  console.log(`      ${(dumpSize / 1e6).toFixed(1)} MB em ${Math.round((Date.now() - t0) / 1000)}s`);

  console.log(`[3/6] recriando ${LOCAL_DB}…`);
  await must('drop/create', psqlLocal('postgres',
    `DROP DATABASE IF EXISTS ${LOCAL_DB} WITH (FORCE);\nCREATE DATABASE ${LOCAL_DB} OWNER ${LOCAL_USER};`));

  console.log('[4/6] restaurando…');
  const restore = await run('docker', ['exec', '-i', CONTAINER, 'pg_restore', '-U', LOCAL_USER, '-d', LOCAL_DB,
    '--no-owner', '--no-privileges'], { stdinFile: dumpFile });
  const restoreErrors = lines(restore.stderr.trim()).filter((l) => /error:/i.test(l));
  if (restoreErrors.length) {
    console.warn(`⚠ pg_restore reportou ${restoreErrors.length} erro(s):`);
    for (const l of restoreErrors.slice(0, 30)) console.warn(`   ${l}`);
    if (restoreErrors.length > 30) console.warn(`   … +${restoreErrors.length - 30}`);
  }

  console.log('[5/6] conferindo contagens…');
  const [rdsCounts, localCounts] = await Promise.all([
    must('contagem no RDS', psqlRds(COUNT_SQL)).then(toMap),
    must('contagem local', psqlLocal(LOCAL_DB, COUNT_SQL)).then(toMap),
  ]);
  relay.close();

  const missing = [...rdsCounts.keys()].filter((t) => !localCounts.has(t));
  const diverge = [...rdsCounts].filter(([t, n]) => localCounts.has(t) && localCounts.get(t) !== n);
  const rowsTotal = [...localCounts.values()].reduce((a, n) => a + Number(n), 0);
  console.log(`      ${localCounts.size} tabelas, ${rowsTotal} linhas no local (RDS: ${rdsCounts.size} tabelas)`);
  for (const t of missing) console.warn(`⚠ ausente no local: ${t}`);
  for (const [t, n] of diverge) console.warn(`⚠ ${t}: RDS ${n} × local ${localCounts.get(t)} (o RDS pode ter mudado durante a cópia)`);

  // Depois da contagem: a `vector_store` não existe no RDS, então entraria na conta como
  // tabela só do local. Sem ela a indexação de documentos falha.
  console.log('[6/6] migrations SQL do api-app…');
  let migrationError;
  try {
    const done = applyApiAppSqlMigrations({ db: LOCAL_DB, user: LOCAL_USER });
    console.log(`      ${done.length ? done.join(', ') : 'nenhuma pendente'}`);
  } catch (err) {
    migrationError = err;
    console.warn(`⚠ ${err.message}`);
  }

  const ok = !restoreErrors.length && !missing.length && !diverge.length && !migrationError;
  console.log(ok ? `\n✓ ${LOCAL_DB} é uma réplica do RDS.` : '\n⚠ réplica concluída com ressalvas (acima).');
  // Voltar = recriar o banco vazio e restaurar o backup (um --clean deixaria as tabelas que só o RDS tem).
  if (localExists) console.log(`  Backup do banco anterior: ${backupFile}`);
  process.exit(ok ? 0 : 1);
}

main().catch((e) => fail(e.stack ?? String(e)));
