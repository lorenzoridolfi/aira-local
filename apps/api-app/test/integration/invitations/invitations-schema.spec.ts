import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Pool, type PoolClient } from 'pg';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Objetos de banco da tabela `invitations` que NÃO são expressáveis no
 * schema.prisma e por isso só existem na migration:
 *   - o índice único PARCIAL `invitations_pending_unique`;
 *   - o backfill dos `User pending` legados (D6).
 *
 * Nenhum dos dois é alcançável por teste unitário com Prisma mockado — ambos são
 * comportamento do Postgres. Aqui o SQL do backfill é lido do arquivo de
 * migration e executado LITERALMENTE: se alguém editar a migration, este teste
 * exercita a versão editada, não uma cópia que envelheceu.
 *
 * Tudo roda dentro de uma transação com ROLLBACK ao fim. É o que torna seguro
 * executar o backfill, cujo `DELETE FROM users WHERE status='pending'` é GLOBAL
 * (não escopado a tenant) e, persistido, atropelaria as demais suítes.
 */

const DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgresql://aira:aira@localhost:5432/aira_app_test';

const BACKFILL_SQL = fs.readFileSync(
  path.resolve(
    __dirname,
    '../../../prisma/migrations/20260911000001_backfill_pending_users_to_invitations/migration.sql',
  ),
  'utf8',
);

const TENANT_A = '5a5a5a5a-0000-4000-8000-00000000000a';
const TENANT_B = '5b5b5b5b-0000-4000-8000-00000000000b';

const HOUR = 60 * 60 * 1000;

function uuid(n: number): string {
  return `7c7c7c7c-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

describe('invitations — migration (Integration)', () => {
  let pool: Pool;
  let db: PoolClient;

  beforeAll(async () => {
    pool = new Pool({ connectionString: DATABASE_URL });
  });

  afterAll(async () => {
    await pool?.end();
  });

  beforeEach(async () => {
    // Cada teste abre a própria transação e a desfaz no fim — nada persiste.
    db = await pool.connect();
    await db.query('BEGIN');
    for (const [id, slug] of [
      [TENANT_A, 'invitations-it-a'],
      [TENANT_B, 'invitations-it-b'],
    ]) {
      await db.query(
        `INSERT INTO tenants (id, name, slug, created_at, updated_at) VALUES ($1, $2, $3, now(), now())`,
        [id, 'Invitations IT', slug],
      );
    }
    return async () => {
      await db.query('ROLLBACK');
      db.release();
    };
  });

  async function seedUser(
    id: string,
    tenantId: string,
    email: string,
    status: string,
    appRole = 'customer-member',
  ) {
    await db.query(
      `INSERT INTO users (id, tenant_id, email, name, app_role, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, now(), now())`,
      [id, tenantId, email, email.split('@')[0], appRole, status],
    );
  }

  async function insertInvitation(over: Partial<Record<string, unknown>> = {}) {
    const row = {
      id: uuid(900 + Math.floor(Math.random() * 99)),
      tenant_id: TENANT_A,
      email: 'quem@cliente.com',
      role: 'customer-member',
      token_hash: `hash-${Math.random()}`,
      status: 'pending',
      expires_at: new Date(Date.now() + 24 * HOUR),
      ...over,
    };
    await db.query(
      `INSERT INTO invitations (id, tenant_id, email, role, token_hash, status, expires_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, now(), now())`,
      [
        row.id,
        row.tenant_id,
        row.email,
        row.role,
        row.token_hash,
        row.status,
        row.expires_at,
      ],
    );
    return row;
  }

  describe('backfill dos User pending legados (D6 / CLA-US-08)', () => {
    it('converte cada pending em convite já expirado e preserva os ativos', async () => {
      await seedUser(uuid(1), TENANT_A, 'pendente1@cliente.com', 'pending');
      await seedUser(uuid(2), TENANT_A, 'pendente2@cliente.com', 'pending', 'customer-admin');
      await seedUser(uuid(3), TENANT_A, 'ativo1@cliente.com', 'active');
      await seedUser(uuid(4), TENANT_A, 'ativo2@cliente.com', 'active');
      await seedUser(uuid(5), TENANT_A, 'ativo3@cliente.com', 'active');

      await db.query(BACKFILL_SQL);

      const invites = await db.query(
        `SELECT email, role, status, token_hash, expires_at < now() AS expirado
           FROM invitations WHERE tenant_id = $1 ORDER BY email`,
        [TENANT_A],
      );
      expect(invites.rows).toHaveLength(2);
      expect(invites.rows.map((r) => r.email)).toEqual([
        'pendente1@cliente.com',
        'pendente2@cliente.com',
      ]);
      // Nasce expirado: não conta assento e não aparece na listagem.
      expect(invites.rows.every((r) => r.expirado)).toBe(true);
      expect(invites.rows.every((r) => r.status === 'pending')).toBe(true);
      // A role do usuário legado é preservada — reconvidar não rebaixa um admin.
      expect(invites.rows[1].role).toBe('customer-admin');

      const users = await db.query(
        `SELECT status, count(*)::int AS n FROM users WHERE tenant_id = $1 GROUP BY status`,
        [TENANT_A],
      );
      expect(users.rows).toEqual([{ status: 'active', n: 3 }]);
    });

    it('o token_hash sintético não pode colidir com um SHA-256 hex', async () => {
      await seedUser(uuid(6), TENANT_A, 'pendente@cliente.com', 'pending');

      await db.query(BACKFILL_SQL);

      const { rows } = await db.query(
        `SELECT token_hash FROM invitations WHERE tenant_id = $1`,
        [TENANT_A],
      );
      const hash: string = rows[0].token_hash;
      expect(hash.startsWith('legacy:')).toBe(true);
      // SHA-256 hex tem exatamente 64 chars [0-9a-f]; este tem 43 e um ':'.
      expect(hash).not.toMatch(/^[0-9a-f]{64}$/);
      expect(hash).toHaveLength(43);
    });

    it('não toca em disabled nem em removed', async () => {
      await seedUser(uuid(7), TENANT_A, 'desativado@cliente.com', 'disabled');
      await seedUser(uuid(8), TENANT_A, 'removido@cliente.com', 'removed');

      await db.query(BACKFILL_SQL);

      const { rows } = await db.query(
        `SELECT count(*)::int AS n FROM users WHERE tenant_id = $1`,
        [TENANT_A],
      );
      expect(rows[0].n).toBe(2);
      const invites = await db.query(
        `SELECT count(*)::int AS n FROM invitations WHERE tenant_id = $1`,
        [TENANT_A],
      );
      expect(invites.rows[0].n).toBe(0);
    });

    it('é idempotente: rodar duas vezes não duplica convite', async () => {
      await seedUser(uuid(9), TENANT_A, 'pendente@cliente.com', 'pending');

      await db.query(BACKFILL_SQL);
      await db.query(BACKFILL_SQL);

      const { rows } = await db.query(
        `SELECT count(*)::int AS n FROM invitations WHERE tenant_id = $1`,
        [TENANT_A],
      );
      expect(rows[0].n).toBe(1);
    });
  });

  describe('índice único parcial invitations_pending_unique', () => {
    it('recusa um segundo convite pendente para o mesmo (tenant, e-mail)', async () => {
      await insertInvitation({ email: 'dup@cliente.com' });

      await db.query('SAVEPOINT sp');
      await expect(
        insertInvitation({ email: 'dup@cliente.com' }),
      ).rejects.toMatchObject({ code: '23505' });
      await db.query('ROLLBACK TO SAVEPOINT sp');
    });

    it('permite um pendente ao lado de um revogado com o mesmo e-mail', async () => {
      await insertInvitation({ email: 'reconvidado@cliente.com', status: 'revoked' });

      await expect(
        insertInvitation({ email: 'reconvidado@cliente.com' }),
      ).resolves.toBeDefined();
    });

    it('permite um pendente ao lado de um aceito com o mesmo e-mail', async () => {
      await insertInvitation({ email: 'aceito@cliente.com', status: 'accepted' });

      await expect(
        insertInvitation({ email: 'aceito@cliente.com' }),
      ).resolves.toBeDefined();
    });

    it('não alcança outra organização — mesmo e-mail em tenants distintos convive', async () => {
      await insertInvitation({ email: 'mesmo@cliente.com', tenant_id: TENANT_A });

      await expect(
        insertInvitation({ email: 'mesmo@cliente.com', tenant_id: TENANT_B }),
      ).resolves.toBeDefined();
    });

    it('um convite EXPIRADO continua pending e por isso bloqueia o insert — o caminho é rotacionar a linha', async () => {
      // Esta é a consequência que decide o desenho do convite (design §2.2(b)):
      // expirado não muda de status, então reconvidar NÃO pode inserir. O use
      // case reusa a linha existente. Se este teste passar a falhar, a premissa
      // do `rotate()` caiu junto.
      await insertInvitation({
        email: 'venceu@cliente.com',
        expires_at: new Date(Date.now() - HOUR),
      });

      await db.query('SAVEPOINT sp');
      await expect(
        insertInvitation({ email: 'venceu@cliente.com' }),
      ).rejects.toMatchObject({ code: '23505' });
      await db.query('ROLLBACK TO SAVEPOINT sp');
    });
  });

  describe('check constraint de status', () => {
    it('recusa um status fora de pending/accepted/revoked — inclusive "expired"', async () => {
      await db.query('SAVEPOINT sp');
      await expect(
        insertInvitation({ email: 'x@cliente.com', status: 'expired' }),
      ).rejects.toMatchObject({ code: '23514' });
      await db.query('ROLLBACK TO SAVEPOINT sp');
    });
  });
});
