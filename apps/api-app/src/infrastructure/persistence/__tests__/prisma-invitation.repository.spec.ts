import { describe, it, expect, beforeEach, vi } from 'vitest';
import { PrismaInvitationRepository } from '../prisma-invitation.repository';
import type { PrismaService } from '../../prisma/prisma.service';
import { Invitation } from '../../../domain/invitation/invitation.entity';

/**
 * Leituras e `save` com Prisma dublado — o que se prova aqui é o FILTRO e o
 * ESCOPO de cada consulta.
 *
 * `acceptAtomically` NÃO é testado aqui: CAS, rollback e disputa de assento são
 * comportamento do Postgres, e um dublê provaria apenas que o dublê obedece.
 * Fica em `test/integration/invitations/accept-atomically.spec.ts`, contra banco.
 */

const AGORA = new Date('2026-09-11T12:00:00.000Z');
const TENANT = '11111111-1111-4111-8111-111111111111';

/**
 * Primeiro argumento da n-ésima chamada, tipado. Mesmo padrão de
 * `prisma-customer-member.repository.spec.ts:114` — sem ele, `mock.calls[0][0]`
 * é `possibly undefined` sob `noUncheckedIndexedAccess` e o typecheck reclama.
 */
function arg0(fn: ReturnType<typeof vi.fn>, chamada = 0): Record<string, any> {
  const [primeiro] = fn.mock.calls[chamada] as [Record<string, any>];
  return primeiro;
}

function linha(over: Record<string, unknown> = {}) {
  return {
    id: 'inv-1',
    tenantId: TENANT,
    email: 'convidado@cliente.com',
    role: 'customer-member',
    tokenHash: 'hash-abc',
    status: 'pending',
    expiresAt: new Date(AGORA.getTime() + 86_400_000),
    invitedBy: 'Ana',
    createdAt: AGORA,
    updatedAt: AGORA,
    acceptedAt: null,
    revokedAt: null,
    ...over,
  };
}

describe('PrismaInvitationRepository — leituras e save', () => {
  let findUnique: ReturnType<typeof vi.fn>;
  let findFirst: ReturnType<typeof vi.fn>;
  let findMany: ReturnType<typeof vi.fn>;
  let count: ReturnType<typeof vi.fn>;
  let upsert: ReturnType<typeof vi.fn>;
  let withTenant: ReturnType<typeof vi.fn>;
  let prisma: PrismaService;
  let repo: PrismaInvitationRepository;

  beforeEach(() => {
    findUnique = vi.fn().mockResolvedValue(null);
    findFirst = vi.fn().mockResolvedValue(null);
    findMany = vi.fn().mockResolvedValue([]);
    count = vi.fn().mockResolvedValue(0);
    upsert = vi.fn().mockResolvedValue({});
    const tx = { invitation: { findUnique, findFirst, findMany, count, upsert } };
    withTenant = vi
      .fn()
      .mockImplementation((_tenantId: string, fn: (t: unknown) => unknown) => fn(tx));
    prisma = {
      invitation: { findUnique, findFirst, findMany, count, upsert },
      withTenant,
    } as unknown as PrismaService;
    repo = new PrismaInvitationRepository(prisma);
  });

  describe('findByTokenHash', () => {
    it('roda FORA de withTenant — na rota pública o tenant ainda é desconhecido', async () => {
      findUnique.mockResolvedValue(linha());

      const achado = await repo.findByTokenHash('hash-abc');

      expect(withTenant).not.toHaveBeenCalled();
      expect(findUnique).toHaveBeenCalledWith({ where: { tokenHash: 'hash-abc' } });
      expect(achado?.id).toBe('inv-1');
      expect(achado?.tenantId).toBe(TENANT);
    });

    it('devolve null quando o token não casa com nada', async () => {
      expect(await repo.findByTokenHash('inexistente')).toBeNull();
    });

    it('não filtra por status nem por validade — quem decide é o caso de uso', async () => {
      // Deliberado: as quatro causas de recusa precisam resolver na MESMA
      // resposta, e para isso o caso de uso precisa distinguir "não achei" de
      // "achei e não serve". Filtrar aqui apagaria a diferença cedo demais.
      findUnique.mockResolvedValue(linha({ status: 'revoked', revokedAt: AGORA }));

      const achado = await repo.findByTokenHash('hash-abc');

      expect(achado).not.toBeNull();
      expect(achado!.status).toBe('revoked');
      expect(achado!.isUsable(AGORA)).toBe(false);
    });
  });

  describe('findById', () => {
    it('roda dentro de withTenant e filtra pelos dois campos', async () => {
      findFirst.mockResolvedValue(linha());

      await repo.findById('inv-1', TENANT);

      expect(withTenant).toHaveBeenCalledWith(TENANT, expect.any(Function));
      expect(findFirst).toHaveBeenCalledWith({ where: { id: 'inv-1', tenantId: TENANT } });
    });

    it('convite de outra organização não é alcançado', async () => {
      findFirst.mockResolvedValue(null);

      expect(await repo.findById('inv-de-outro-tenant', TENANT)).toBeNull();
    });
  });

  describe('findPendingByEmail', () => {
    it('busca pending SEM filtrar validade — o expirado precisa ser encontrado para ser rotacionado', async () => {
      findFirst.mockResolvedValue(linha({ expiresAt: new Date(AGORA.getTime() - 1) }));

      const achado = await repo.findPendingByEmail('convidado@cliente.com', TENANT);

      expect(findFirst).toHaveBeenCalledWith({
        where: { tenantId: TENANT, email: 'convidado@cliente.com', status: 'pending' },
      });
      // Sem `expiresAt` no where: é o índice único parcial que bloqueia inserir
      // outro pending, então o expirado TEM que aparecer aqui.
      expect(arg0(findFirst).where.expiresAt).toBeUndefined();
      expect(achado!.isUsable(AGORA)).toBe(false);
    });

    it('normaliza o e-mail antes de consultar', async () => {
      await repo.findPendingByEmail('  Convidado@Cliente.COM  ', TENANT);

      expect(arg0(findFirst).where.email).toBe('convidado@cliente.com');
    });
  });

  describe('listUsableByTenant', () => {
    it('filtra pending E dentro da validade, mais recente primeiro', async () => {
      await repo.listUsableByTenant(TENANT, AGORA);

      expect(findMany).toHaveBeenCalledWith({
        where: { tenantId: TENANT, status: 'pending', expiresAt: { gt: AGORA } },
        orderBy: { createdAt: 'desc' },
      });
    });

    it('mapeia as linhas para entidades', async () => {
      findMany.mockResolvedValue([linha(), linha({ id: 'inv-2', tokenHash: 'h2' })]);

      const lista = await repo.listUsableByTenant(TENANT, AGORA);

      expect(lista).toHaveLength(2);
      expect(lista.every((i) => i.isUsable(AGORA))).toBe(true);
    });
  });

  describe('countUsableByTenant', () => {
    it('usa o mesmo filtro da listagem — contagem e lista não podem divergir', async () => {
      count.mockResolvedValue(3);

      const total = await repo.countUsableByTenant(TENANT, AGORA);

      expect(total).toBe(3);
      expect(count).toHaveBeenCalledWith({
        where: { tenantId: TENANT, status: 'pending', expiresAt: { gt: AGORA } },
      });
      expect(arg0(count).where).toEqual(findManyWhereEsperado());
    });

    function findManyWhereEsperado() {
      return { tenantId: TENANT, status: 'pending', expiresAt: { gt: AGORA } };
    }
  });

  describe('save', () => {
    it('faz upsert por id, dentro do tenant da própria entidade', async () => {
      const { invitation } = Invitation.create({
        tenantId: TENANT,
        email: 'novo@cliente.com',
        now: AGORA,
      });

      await repo.save(invitation);

      expect(withTenant).toHaveBeenCalledWith(TENANT, expect.any(Function));
      expect(arg0(upsert).where).toEqual({ id: invitation.id });
      expect(arg0(upsert).create.tokenHash).toBe(invitation.tokenHash);
      expect(arg0(upsert).create.status).toBe('pending');
    });

    it('o UPDATE não toca em email nem em tenantId', async () => {
      const { invitation } = Invitation.create({
        tenantId: TENANT,
        email: 'novo@cliente.com',
        now: AGORA,
      });

      await repo.save(invitation);

      const update = arg0(upsert).update;
      // Mudar qualquer um dos dois faria a linha trocar de identidade por baixo
      // do índice único parcial (tenant_id, email) WHERE status='pending'.
      expect(update).not.toHaveProperty('email');
      expect(update).not.toHaveProperty('tenantId');
    });

    it('persiste a rotação: token novo, validade nova, status de volta a pending', async () => {
      const { invitation } = Invitation.create({
        tenantId: TENANT,
        email: 'novo@cliente.com',
        now: AGORA,
      });
      invitation.revoke(AGORA);
      const novoToken = invitation.rotate(AGORA);

      await repo.save(invitation);

      const update = arg0(upsert).update;
      expect(update.status).toBe('pending');
      expect(update.revokedAt).toBeNull();
      expect(update.tokenHash).toBe(invitation.tokenHash);
      expect(update.tokenHash).not.toBe(novoToken);
    });
  });

  it('nenhuma leitura devolve o tokenHash para fora do domínio — ele só existe na entidade', async () => {
    findMany.mockResolvedValue([linha()]);

    const [convite] = await repo.listUsableByTenant(TENANT, AGORA);

    // O getter existe (o repositório precisa dele no save), mas o que sai daqui
    // é a ENTIDADE. Quem serializa para HTTP é o DTO da T18, e lá o campo não entra.
    expect(convite!.tokenHash).toBe('hash-abc');
    expect(Object.keys(convite!)).not.toContain('tokenHash');
  });
});
