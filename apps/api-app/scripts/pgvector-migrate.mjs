import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import pg from 'pg';

const { Pool } = pg;

const MIGRATIONS_DIR = join(import.meta.dirname, '..', 'sql', 'migrations');

async function main() {
  const databaseUrl = process.env.DATABASE_URL ?? 'postgresql://aira:aira@localhost:5432/aira_app';
  const pool = new Pool({ connectionString: databaseUrl });

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS _vector_migrations (
        id          SERIAL PRIMARY KEY,
        filename    TEXT NOT NULL UNIQUE,
        applied_at  TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);

    const { rows: applied } = await pool.query('SELECT filename FROM _vector_migrations ORDER BY id');
    const appliedSet = new Set(applied.map((r) => r.filename));

    const files = (await readdir(MIGRATIONS_DIR))
      .filter((f) => f.endsWith('.sql'))
      .sort();

    const pending = files.filter((f) => !appliedSet.has(f));

    if (pending.length === 0) {
      console.log('pgvector: all migrations already applied.');
      return;
    }

    for (const file of pending) {
      const sql = await readFile(join(MIGRATIONS_DIR, file), 'utf8');
      console.log(`pgvector: applying ${file}...`);
      await pool.query(sql);
      console.log(`pgvector: ✓ ${file}`);
    }

    console.log(`pgvector: ${pending.length} migration(s) applied.`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('pgvector migration failed:', err);
  process.exit(1);
});
