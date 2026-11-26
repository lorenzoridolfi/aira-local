// Ambiente local do api-ai-squad, compartilhado por dev.mjs e migrate.mjs (e, por eles,
// pelo `pnpm infra:bootstrap`). A aplicação não lê .env sozinha (ver settings.py), então:
//   .env do app (ou .env.example, se ainda não existir)
//   < DATABASE_URL do .env da RAIZ (fonte única do banco nos scripts de dev)
//   < API_PORT=5803 (a porta do api-ai-squad-old, que saiu do `pnpm dev`)
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

export const PORT = '5803';
export const appRoot = join(import.meta.dirname, '..');
const repoRoot = join(appRoot, '..', '..');

/** Lê um arquivo .env simples (CHAVE=valor, aspas externas removidas). */
export function parseEnvFile(path) {
  const env = {};
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let value = m[2].trim();
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    env[m[1]] = value;
  }
  return env;
}

/** DATABASE_URL do .env da raiz; falha alto se faltar. */
export function rootDatabaseUrl() {
  const rootEnvFile = join(repoRoot, '.env');
  const url = existsSync(rootEnvFile) ? parseEnvFile(rootEnvFile).DATABASE_URL : undefined;
  if (!url) throw new Error(`DATABASE_URL ausente em ${rootEnvFile}`);
  return url;
}

export function buildLocalEnv() {
  const appEnvFile = existsSync(join(appRoot, '.env'))
    ? join(appRoot, '.env')
    : join(appRoot, '.env.example');
  if (appEnvFile.endsWith('.env.example')) {
    console.warn('[api-ai-squad] sem .env local — usando .env.example');
  }
  return {
    ...process.env,
    ...parseEnvFile(appEnvFile),
    DATABASE_URL: rootDatabaseUrl(),
    API_PORT: PORT,
  };
}

/** uv do PATH ou o instalado pelo script oficial em ~/.local/bin. */
export function findUv() {
  for (const cmd of ['uv', join(homedir(), '.local', 'bin', 'uv')]) {
    try {
      execFileSync(cmd, ['--version'], { stdio: 'ignore' });
      return cmd;
    } catch {
      // tenta o próximo
    }
  }
  throw new Error(
    'uv não encontrado (PATH nem ~/.local/bin/uv). Instale: https://docs.astral.sh/uv/'
  );
}

/** `uv sync` no app e devolve o executável do uv. */
export function syncVenv() {
  const uv = findUv();
  execFileSync(uv, ['sync'], { cwd: appRoot, stdio: 'inherit' });
  return uv;
}
