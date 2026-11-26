import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Invitation, type InvitationProps, type InvitationStatus } from '../../domain/invitation/invitation.entity';
import type {
  AcceptAtomicallyInput,
  AcceptAtomicallyResult,
  InvitationRepository,
} from '../../domain/invitation/invitation.repository';
import { normalizeEmail } from '../../domain/shared/email';

/**
 * Sentinela interna para desfazer a transação do aceite.
 *
 * Dentro de `$transaction`, RETORNAR faz commit — só uma exceção desfaz. Como
 * "sem assento" e "e-mail já existe" não são erros de programa mas respostas
 * esperadas, elas viajam como exceção até a borda da transação e voltam a ser
 * valor logo depois. Nunca escapa deste arquivo.
 */
class AbortarAceite extends Error {
  constructor(readonly motivo: 'no-seat' | 'user-exists') {
    super(`aceite abortado: ${motivo}`);
  }
}

type LinhaInvitation = {
  id: string;
  tenantId: string;
  email: string;
  role: string;
  tokenHash: string;
  status: string;
  expiresAt: Date;
  invitedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
};

function paraEntidade(row: LinhaInvitation): Invitation {
  return Invitation.reconstitute({
    id: row.id,
    tenantId: row.tenantId,
    email: row.email,
    role: row.role,
    tokenHash: row.tokenHash,
    status: row.status as InvitationStatus,
    expiresAt: row.expiresAt,
    invitedBy: row.invitedBy ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    acceptedAt: row.acceptedAt ?? null,
    revokedAt: row.revokedAt ?? null,
  } satisfies InvitationProps);
}

@Injectable()
export class PrismaInvitationRepository implements InvitationRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * ÚNICA leitura fora de `withTenant`: na rota pública de aceite o tenant só é
   * conhecido DEPOIS de achar o convite — o token é a chave global. Mesmo motivo
   * e mesmo precedente de `UserRepository.findByEmailGlobally` (`user.repository.ts:179`).
   */
  async findByTokenHash(tokenHash: string): Promise<Invitation | null> {
    const row = await this.prisma.invitation.findUnique({ where: { tokenHash } });
    return row ? paraEntidade(row) : null;
  }

  async findById(id: string, tenantId: string): Promise<Invitation | null> {
    return this.prisma.withTenant(tenantId, async (tx) => {
      const row = await tx.invitation.findFirst({ where: { id, tenantId } });
      return row ? paraEntidade(row) : null;
    });
  }

  /**
   * Devolve o `pending` deste e-mail ESTEJA ELE EXPIRADO OU NÃO. Quem chama
   * decide com `isUsable(now)`. Tem que ser assim: é justamente o `pending`
   * expirado que o índice único parcial impede de duplicar, e é ele que precisa
   * ser encontrado para ser rotacionado em vez de inserido de novo.
   */
  async findPendingByEmail(email: string, tenantId: string): Promise<Invitation | null> {
    const alvo = normalizeEmail(email);
    return this.prisma.withTenant(tenantId, async (tx) => {
      const row = await tx.invitation.findFirst({
        where: { tenantId, email: alvo, status: 'pending' },
      });
      return row ? paraEntidade(row) : null;
    });
  }

  async listUsableByTenant(tenantId: string, now: Date): Promise<Invitation[]> {
    return this.prisma.withTenant(tenantId, async (tx) => {
      const rows = await tx.invitation.findMany({
        where: { tenantId, status: 'pending', expiresAt: { gt: now } },
        orderBy: { createdAt: 'desc' },
      });
      return rows.map(paraEntidade);
    });
  }

  async countUsableByTenant(tenantId: string, now: Date): Promise<number> {
    return this.prisma.withTenant(tenantId, async (tx) =>
      tx.invitation.count({
        where: { tenantId, status: 'pending', expiresAt: { gt: now } },
      }),
    );
  }

  async save(invitation: Invitation): Promise<void> {
    const p = invitation.toProps();
    await this.prisma.withTenant(p.tenantId, async (tx) => {
      await tx.invitation.upsert({
        where: { id: p.id },
        create: {
          id: p.id,
          tenantId: p.tenantId,
          email: p.email,
          role: p.role,
          tokenHash: p.tokenHash,
          status: p.status,
          expiresAt: p.expiresAt,
          invitedBy: p.invitedBy,
          createdAt: p.createdAt,
          updatedAt: p.updatedAt,
          acceptedAt: p.acceptedAt,
          revokedAt: p.revokedAt,
        },
        update: {
          // `email` e `tenantId` NÃO entram: mudar qualquer um dos dois faria a
          // linha trocar de identidade por baixo do índice único parcial.
          role: p.role,
          tokenHash: p.tokenHash,
          status: p.status,
          expiresAt: p.expiresAt,
          invitedBy: p.invitedBy,
          updatedAt: p.updatedAt,
          acceptedAt: p.acceptedAt,
          revokedAt: p.revokedAt,
        },
      });
    });
  }

  /**
   * A unidade de trabalho do aceite. Quatro passos, UMA transação.
   *
   * É um método só — e não uma orquestração de dois repositórios — porque cada
   * `withTenant` abre a própria transação: entre duas delas cabe um segundo
   * aceite do mesmo token, ou dois aceites disputando o último assento.
   */
  async acceptAtomically(input: AcceptAtomicallyInput): Promise<AcceptAtomicallyResult> {
    const { invitationId, tenantId, name, passwordHash, seatsLimit, now } = input;

    try {
      return await this.prisma.withTenant(tenantId, async (tx) => {
        // (1) CAS de uma linha só. É o que garante uso único: dois cliques
        // simultâneos no mesmo link, um vence. O segundo reavalia o WHERE depois
        // do lock de linha, não casa mais, e volta count = 0.
        const cas = await tx.invitation.updateMany({
          where: {
            id: invitationId,
            tenantId,
            status: 'pending',
            expiresAt: { gt: now },
          },
          data: { status: 'accepted', acceptedAt: now, updatedAt: now },
        });
        if (cas.count === 0) {
          // Inexistente, expirado, revogado ou já consumido — indistinguíveis de
          // propósito (RN-CLA-019). Nada foi escrito, então commitar é inócuo.
          return { ok: false, reason: 'invalid' };
        }

        const convite = await tx.invitation.findFirst({ where: { id: invitationId, tenantId } });
        if (!convite) {
          // Inalcançável: o CAS acabou de atualizar esta linha dentro desta
          // transação. Está aqui para o tipo fechar sem asserção não-nula.
          throw new AbortarAceite('user-exists');
        }

        // (2) Assento RECONTADO aqui dentro (D11).
        //
        // Aritmética: o convite já saiu de "pendente usável" no passo 1, e o
        // usuário ainda não entrou em "ativo" — daí o `+ 1`. A soma é idêntica ao
        // consumo de ANTES do CAS, então isto recusa exatamente quando a
        // organização já estava acima do teto (rebaixamento de plano entre o
        // convite e o aceite). No caminho normal o assento reservado no convite é
        // o mesmo que o usuário ocupa, e a conta fecha.
        //
        // ⚠️ **Por que NÃO há lock nem SERIALIZABLE aqui.** A tentação é achar
        // que dois aceites concorrentes furam o teto, porque em READ COMMITTED
        // nenhum enxerga a linha que o outro ainda não commitou. Não furam: o
        // aceite é NEUTRO EM ASSENTO por construção — converte um pendente
        // reservado em um usuário ativo, 1 para 1, e `used` não sobe nunca. Cada
        // transação exclui o próprio convite da contagem (o CAS veio antes) e
        // inclui o do outro, então a soma do par é a mesma que a dos dois
        // pendentes iniciais. Todo caminho de recusa faz rollback e não muda
        // nada. Os dois testes de concorrência em
        // `test/integration/invitations/accept-atomically.spec.ts` fixam isso.
        //
        // Um lock consultivo por tenant foi escrito e REMOVIDO: além de
        // desnecessário, serializaria uma rota PÚBLICA e sem sessão — dava a
        // quem quisesse uma fila para encher de graça.
        //
        // Esta neutralidade é invariante do desenho, não coincidência. Se um dia
        // convite pendente deixar de reservar assento, ela cai e o lock volta a
        // fazer falta.
        if (seatsLimit !== null) {
          const ativos = await tx.user.count({ where: { tenantId, status: 'active' } });
          const pendentes = await tx.invitation.count({
            where: { tenantId, status: 'pending', expiresAt: { gt: now } },
          });
          if (ativos + pendentes + 1 > seatsLimit) {
            throw new AbortarAceite('no-seat');
          }
        }

        // (3) E-mail já cadastrado NESTE tenant é motivo de RECUSA, nunca de
        // atualização — ver o aviso do passo 4.
        //
        // A checagem é escopada ao tenant de propósito: é o que o índice
        // `@@unique([tenantId, email])` cobre, e é onde mora o risco de
        // sobrescrever senha. Homônimo em OUTRA organização é regra de plataforma
        // e já é barrado no momento do convite (`findByEmailGlobally` no use case
        // de convite) — repetir a busca global aqui dentro seria pior, não melhor:
        // no dia em que a RLS entrar em vigor ela filtraria a consulta ao tenant
        // corrente e a checagem "global" passaria a mentir em silêncio.
        const jaExiste = await tx.user.findFirst({
          where: { tenantId, email: convite.email },
        });
        if (jaExiste) {
          throw new AbortarAceite('user-exists');
        }

        // (4) INSERT EXPLÍCITO.
        //
        // ⚠️ NÃO trocar por `UserRepository.createForTenant`. Aquele método é
        // idempotente por e-mail e devolve `{ isNew: false }` COM O USUÁRIO
        // EXISTENTE (`user.repository.ts:236-247`). Gravar a senha no registro
        // que ele devolve faria qualquer token de convite virar chave para
        // redefinir a senha de uma conta ativa — inclusive a de um
        // `customer-admin`. O teste que guarda isso compara o hash da senha do
        // usuário existente antes e depois.
        const criado = await tx.user.create({
          data: {
            tenantId,
            email: convite.email,
            name,
            passwordHash,
            appRole: convite.role,
            status: 'active',
            keycloakId: null,
          },
        });

        return { ok: true, userId: criado.id };
      });
    } catch (e) {
      if (e instanceof AbortarAceite) {
        // A transação já desfez o CAS: o convite continua pendente e utilizável.
        return { ok: false, reason: e.motivo };
      }
      throw e;
    }
  }
}
