import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../../src/infrastructure/prisma/prisma.service';
import { PrismaInvitationRepository } from '../../../src/infrastructure/persistence/prisma-invitation.repository';
import { Invitation } from '../../../src/domain/invitation/invitation.entity';

/**
 * `acceptAtomically` contra banco de verdade.
 *
 * Nada aqui é testável com Prisma dublado: o CAS depende do lock de linha do
 * Postgres reavaliando o WHERE, o rollback depende da transação de verdade, e a
 * disputa por assento só existe quando há duas conexões concorrentes. Um dublê
 * provaria que o dublê obedece.
 */

const HORA = 60 * 60 * 1000;
const SENHA_HASH = '$argon2id$v=19$m=65536,t=3,p=4$FAKEHASHDONOVOUSUARIO';
const SENHA_HASH_PREEXISTENTE = '$argon2id$v=19$m=65536,t=3,p=4$HASHDEQUEMJAEXISTIA';

describe('PrismaInvitationRepository.acceptAtomically (Integration)', () => {
  let prisma: PrismaService;
  let repo: PrismaInvitationRepository;
  let tenantId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repo = new PrismaInvitationRepository(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    // Um tenant por caso: o cascade da FK limpa users e invitations junto.
    tenantId = randomUUID();
    await prisma.tenant.create({
      data: { id: tenantId, name: 'Aceite IT', slug: `aceite-it-${tenantId.slice(0, 8)}` },
    });
  });

  afterEach(async () => {
    await prisma.tenant.deleteMany({ where: { id: tenantId } });
  });

  async function criarConvite(over: { email?: string; role?: string; now?: Date } = {}) {
    const { invitation } = Invitation.create({
      tenantId,
      email: over.email ?? 'convidado@cliente.com',
      role: over.role,
      now: over.now,
    });
    await repo.save(invitation);
    return invitation;
  }

  async function criarUsuario(email: string, status = 'active', passwordHash?: string) {
    return prisma.user.create({
      data: {
        tenantId,
        email,
        name: email.split('@')[0]!,
        appRole: 'customer-member',
        status,
        passwordHash: passwordHash ?? null,
      },
    });
  }

  const aceitar = (invitation: Invitation, over: Partial<{ seatsLimit: number | null; now: Date; name: string }> = {}) =>
    repo.acceptAtomically({
      invitationId: invitation.id,
      tenantId,
      name: over.name ?? 'Pessoa Convidada',
      passwordHash: SENHA_HASH,
      seatsLimit: over.seatsLimit === undefined ? 10 : over.seatsLimit,
      now: over.now ?? new Date(),
    });

  describe('caminho feliz', () => {
    it('marca o convite como aceito e cria o usuário ativo com a role do convite', async () => {
      const convite = await criarConvite({ role: 'customer-admin' });

      const r = await aceitar(convite);

      expect(r.ok).toBe(true);
      const usuario = await prisma.user.findFirst({ where: { tenantId } });
      expect(usuario).toMatchObject({
        email: 'convidado@cliente.com',
        name: 'Pessoa Convidada',
        appRole: 'customer-admin',
        status: 'active',
        passwordHash: SENHA_HASH,
        keycloakId: null,
      });
      expect(r.ok && r.userId).toBe(usuario!.id);

      const depois = await prisma.invitation.findUnique({ where: { id: convite.id } });
      expect(depois!.status).toBe('accepted');
      expect(depois!.acceptedAt).not.toBeNull();
    });

    it('o convite aceito para de ocupar assento e some da listagem', async () => {
      const convite = await criarConvite();
      const agora = new Date();
      expect(await repo.countUsableByTenant(tenantId, agora)).toBe(1);

      await aceitar(convite);

      expect(await repo.countUsableByTenant(tenantId, agora)).toBe(0);
      expect(await repo.listUsableByTenant(tenantId, agora)).toHaveLength(0);
    });
  });

  describe('uso único — o CAS', () => {
    it('o segundo aceite do mesmo convite devolve invalid e não cria segundo usuário', async () => {
      const convite = await criarConvite();

      const primeiro = await aceitar(convite);
      const segundo = await aceitar(convite);

      expect(primeiro.ok).toBe(true);
      expect(segundo).toEqual({ ok: false, reason: 'invalid' });
      expect(await prisma.user.count({ where: { tenantId } })).toBe(1);
    });

    it('DOIS ACEITES SIMULTÂNEOS: exatamente um vence', async () => {
      const convite = await criarConvite();

      const [a, b] = await Promise.all([aceitar(convite), aceitar(convite)]);

      const vencedores = [a, b].filter((r) => r.ok);
      expect(vencedores).toHaveLength(1);
      expect([a, b].filter((r) => !r.ok)[0]).toEqual({ ok: false, reason: 'invalid' });
      expect(await prisma.user.count({ where: { tenantId } })).toBe(1);
    });

    it('convite expirado devolve invalid', async () => {
      const ontem = new Date(Date.now() - 8 * 24 * HORA);
      const convite = await criarConvite({ now: ontem });

      expect(await aceitar(convite)).toEqual({ ok: false, reason: 'invalid' });
      expect(await prisma.user.count({ where: { tenantId } })).toBe(0);
    });

    it('convite revogado devolve invalid', async () => {
      const convite = await criarConvite();
      convite.revoke();
      await repo.save(convite);

      expect(await aceitar(convite)).toEqual({ ok: false, reason: 'invalid' });
      expect(await prisma.user.count({ where: { tenantId } })).toBe(0);
    });

    it('convite inexistente devolve invalid', async () => {
      const r = await repo.acceptAtomically({
        invitationId: randomUUID(),
        tenantId,
        name: 'Ninguém',
        passwordHash: SENHA_HASH,
        seatsLimit: 10,
        now: new Date(),
      });

      expect(r).toEqual({ ok: false, reason: 'invalid' });
    });
  });

  describe('assento revalidado no aceite (D11)', () => {
    it('recusa com no-seat, NÃO cria usuário e DEVOLVE o convite ao estado pendente', async () => {
      await criarUsuario('ativo@cliente.com');
      const convite = await criarConvite();

      const r = await aceitar(convite, { seatsLimit: 1 });

      expect(r).toEqual({ ok: false, reason: 'no-seat' });
      expect(await prisma.user.count({ where: { tenantId } })).toBe(1);
      // O rollback é a parte que importa: sem ele o convite ficaria consumido
      // sem ter provisionado ninguém, e o convidado perderia o link para sempre.
      const depois = await prisma.invitation.findUnique({ where: { id: convite.id } });
      expect(depois!.status).toBe('pending');
      expect(depois!.acceptedAt).toBeNull();
    });

    it('o último assento é aceito — o reservado no convite é o mesmo que o usuário ocupa', async () => {
      await criarUsuario('ativo@cliente.com');
      const convite = await criarConvite();

      // 1 ativo + 1 convite pendente = 2 usados, teto 2. Tem que passar: recusar
      // aqui puniria o convidado por uma conta que já estava fechada.
      expect((await aceitar(convite, { seatsLimit: 2 })).ok).toBe(true);
    });

    it('seatsLimit null nunca aplica limite', async () => {
      for (let i = 0; i < 5; i++) await criarUsuario(`ativo${i}@cliente.com`);
      const convite = await criarConvite();

      expect((await aceitar(convite, { seatsLimit: null })).ok).toBe(true);
    });

    it('usuário disabled não é contado — o assento dele está livre', async () => {
      await criarUsuario('desativado@cliente.com', 'disabled');
      const convite = await criarConvite();

      expect((await aceitar(convite, { seatsLimit: 1 })).ok).toBe(true);
    });

    it('DOIS ACEITES SIMULTÂNEOS com os assentos já reservados: os dois entram', async () => {
      // O aceite é NEUTRO EM ASSENTO: cada um converte um pendente reservado em
      // um ativo, 1 para 1. Dois convites pendentes num teto de 2 significam dois
      // assentos já reservados — recusar qualquer um puniria o convidado por uma
      // conta que já estava fechada. É por esta propriedade que o método não
      // precisa de lock nem de SERIALIZABLE.
      const a = await criarConvite({ email: 'a@cliente.com' });
      const b = await criarConvite({ email: 'b@cliente.com' });

      const [ra, rb] = await Promise.all([
        aceitar(a, { seatsLimit: 2 }),
        aceitar(b, { seatsLimit: 2 }),
      ]);

      expect([ra, rb].filter((r) => r.ok)).toHaveLength(2);
      expect(await prisma.user.count({ where: { tenantId, status: 'active' } })).toBe(2);
      expect(await repo.countUsableByTenant(tenantId, new Date())).toBe(0);
    });

    it('a concorrência NÃO fura o teto: consumo depois é igual ao de antes', async () => {
      await criarUsuario('ativo@cliente.com');
      const a = await criarConvite({ email: 'a@cliente.com' });
      const b = await criarConvite({ email: 'b@cliente.com' });
      const agora = new Date();
      const usadosAntes =
        (await prisma.user.count({ where: { tenantId, status: 'active' } })) +
        (await repo.countUsableByTenant(tenantId, agora));

      await Promise.all([aceitar(a, { seatsLimit: 3 }), aceitar(b, { seatsLimit: 3 })]);

      const usadosDepois =
        (await prisma.user.count({ where: { tenantId, status: 'active' } })) +
        (await repo.countUsableByTenant(tenantId, new Date()));
      expect(usadosDepois).toBe(usadosAntes);
      expect(usadosDepois).toBe(3);
    });

    it('organização JÁ acima do teto recusa TODOS os aceites, não um sim outro não', async () => {
      // Só alcançável depois de um rebaixamento de plano: o cap do convite
      // impediria criar dois pendentes com um assento livre. Recusar os dois é a
      // leitura estrita de D11 — ninguém entra enquanto o teto estiver estourado,
      // e quem administra precisa revogar um convite ou remover alguém.
      await criarUsuario('ativo@cliente.com');
      const a = await criarConvite({ email: 'a@cliente.com' });
      const b = await criarConvite({ email: 'b@cliente.com' });

      const [ra, rb] = await Promise.all([
        aceitar(a, { seatsLimit: 2 }),
        aceitar(b, { seatsLimit: 2 }),
      ]);

      expect(ra).toEqual({ ok: false, reason: 'no-seat' });
      expect(rb).toEqual({ ok: false, reason: 'no-seat' });
      expect(await prisma.user.count({ where: { tenantId, status: 'active' } })).toBe(1);
      // E os dois convites continuam pendentes — nada foi consumido à toa.
      expect(await repo.countUsableByTenant(tenantId, new Date())).toBe(2);
    });
  });

  describe('⚠️ e-mail já cadastrado — a senha alheia é intocável', () => {
    it('devolve user-exists E NÃO ALTERA a senha do usuário existente', async () => {
      const existente = await criarUsuario(
        'convidado@cliente.com',
        'active',
        SENHA_HASH_PREEXISTENTE,
      );
      const convite = await criarConvite({ email: 'convidado@cliente.com' });

      const r = await aceitar(convite);

      expect(r).toEqual({ ok: false, reason: 'user-exists' });
      // ESTA é a asserção que guarda a regressão: se alguém trocar o INSERT
      // explícito por `UserRepository.createForTenant` — que é idempotente por
      // e-mail e devolve o usuário EXISTENTE com `isNew: false` —, gravar a senha
      // no retorno dele faria de qualquer token de convite uma chave para
      // redefinir a senha de uma conta ativa.
      const depois = await prisma.user.findUnique({ where: { id: existente.id } });
      expect(depois!.passwordHash).toBe(SENHA_HASH_PREEXISTENTE);
      expect(depois!.passwordHash).not.toBe(SENHA_HASH);
      expect(depois!.name).toBe(existente.name);
      expect(depois!.appRole).toBe(existente.appRole);
      expect(await prisma.user.count({ where: { tenantId } })).toBe(1);
    });

    it('funciona igual quando o existente é customer-admin', async () => {
      const admin = await prisma.user.create({
        data: {
          tenantId,
          email: 'admin@cliente.com',
          name: 'Admin',
          appRole: 'customer-admin',
          status: 'active',
          passwordHash: SENHA_HASH_PREEXISTENTE,
        },
      });
      const convite = await criarConvite({ email: 'admin@cliente.com' });

      expect(await aceitar(convite)).toEqual({ ok: false, reason: 'user-exists' });
      const depois = await prisma.user.findUnique({ where: { id: admin.id } });
      expect(depois!.passwordHash).toBe(SENHA_HASH_PREEXISTENTE);
      expect(depois!.appRole).toBe('customer-admin');
    });

    it('devolve o convite ao estado pendente — quem administra ainda pode revogá-lo', async () => {
      await criarUsuario('convidado@cliente.com', 'active', SENHA_HASH_PREEXISTENTE);
      const convite = await criarConvite({ email: 'convidado@cliente.com' });

      await aceitar(convite);

      const depois = await prisma.invitation.findUnique({ where: { id: convite.id } });
      expect(depois!.status).toBe('pending');
    });

    it('usuário REMOVIDO com o mesmo e-mail também bloqueia — a linha continua ocupando o unique', async () => {
      // `@@unique([tenantId, email])` não distingue status: o INSERT falharia com
      // P2002. Recusar antes é mais honesto que deixar estourar constraint.
      await criarUsuario('convidado@cliente.com', 'removed');
      const convite = await criarConvite({ email: 'convidado@cliente.com' });

      expect(await aceitar(convite)).toEqual({ ok: false, reason: 'user-exists' });
    });
  });

  describe('isolamento entre organizações', () => {
    it('aceitar com o tenant errado não alcança o convite', async () => {
      const convite = await criarConvite();
      const outroTenant = randomUUID();
      await prisma.tenant.create({
        data: { id: outroTenant, name: 'Outra', slug: `outra-${outroTenant.slice(0, 8)}` },
      });

      try {
        const r = await repo.acceptAtomically({
          invitationId: convite.id,
          tenantId: outroTenant,
          name: 'Invasor',
          passwordHash: SENHA_HASH,
          seatsLimit: 10,
          now: new Date(),
        });

        expect(r).toEqual({ ok: false, reason: 'invalid' });
        expect(await prisma.user.count({ where: { tenantId: outroTenant } })).toBe(0);
        const intacto = await prisma.invitation.findUnique({ where: { id: convite.id } });
        expect(intacto!.status).toBe('pending');
      } finally {
        await prisma.tenant.deleteMany({ where: { id: outroTenant } });
      }
    });
  });
});
