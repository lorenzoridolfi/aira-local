/**
 * Aplica no aira-postgres local as migrations SQL manuais do api-app
 * (`apps/api-app/sql/migrations/*.sql`, em ordem de nome) — hoje a `001-create-vector-store.sql`
 * (extensão `vector` + tabela `vector_store`).
 *
 * Elas ficam FORA do Prisma e nada mais as aplica: sem elas a indexação de documentos falha
 * ("Falha ao indexar …") e a busca semântica quebra. A réplica do RDS recria o banco do zero
 * (e o RDS dev também não tem a tabela), então o bootstrap e a réplica chamam esta função.
 *
 * Idempotente: pula o arquivo já registrado em `_vector_migrations` (cada migration se registra
 * ali no final). Lança erro na primeira migration que falhar — quem chama decide se é fatal.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = resolve(here, '../../apps/api-app/sql/migrations');

/** @returns {string[]} nomes dos arquivos aplicados nesta chamada */
export function applyApiAppSqlMigrations({ container, db, user }) {
  if (!container || !db || !user) throw new Error('container, db e user são obrigatórios');
  // SQL sempre por stdin (`-f -`): evita escapar aspas através de docker exec.
  const psql = (sql) => {
    const r = spawnSync('docker', ['exec', '-i', container, 'psql', '-U', user, '-d', db,
      '-v', 'ON_ERROR_STOP=1', '-At', '-f', '-'], { input: sql, encoding: 'utf8' });
    if (r.status !== 0) throw new Error((r.stderr || r.error?.message || 'psql falhou').trim());
    return r.stdout.trim();
  };

  // Duas consultas: a tabela é resolvida no parse, então um `case` não a protege num banco novo.
  const hasControl = psql("select to_regclass('public._vector_migrations') is not null;") === 't';
  const applied = new Set(
    hasControl ? psql('select filename from _vector_migrations;').split('\n').filter(Boolean) : [],
  );
  const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
  const done = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    try {
      psql(readFileSync(resolve(MIGRATIONS_DIR, file), 'utf8'));
    } catch (err) {
      throw new Error(`${file}: ${err.message}`);
    }
    done.push(file);
  }
  return done;
}
