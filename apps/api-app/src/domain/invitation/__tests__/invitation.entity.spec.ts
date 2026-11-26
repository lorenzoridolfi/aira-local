import { describe, it, expect } from 'vitest';
import {
  Invitation,
  INVITATION_TTL_DAYS,
  type InvitationProps,
} from '../invitation.entity';
import { hashToken } from '../invitation.token';
import { MemberEmailInvalidError } from '../../customer-member/customer-member.errors';

const AGORA = new Date('2026-09-10T12:00:00.000Z');
const DIA = 24 * 60 * 60 * 1000;

function criar(over: Partial<Parameters<typeof Invitation.create>[0]> = {}) {
  return Invitation.create({
    tenantId: 'tenant-001',
    email: 'convidado@cliente.com',
    now: AGORA,
    ...over,
  });
}

function props(over: Partial<InvitationProps> = {}): InvitationProps {
  return {
    id: 'inv-1',
    tenantId: 'tenant-001',
    email: 'convidado@cliente.com',
    role: 'customer-member',
    tokenHash: 'hash',
    status: 'pending',
    expiresAt: new Date(AGORA.getTime() + 7 * DIA),
    invitedBy: null,
    createdAt: AGORA,
    updatedAt: AGORA,
    acceptedAt: null,
    revokedAt: null,
    ...over,
  };
}

describe('Invitation', () => {
  describe('create', () => {
    it('nasce pendente, com validade de 7 dias contada do momento informado', () => {
      const { invitation } = criar();

      expect(invitation.status).toBe('pending');
      expect(invitation.expiresAt.toISOString()).toBe('2026-09-17T12:00:00.000Z');
      expect(INVITATION_TTL_DAYS).toBe(7);
      expect(invitation.acceptedAt).toBeNull();
      expect(invitation.revokedAt).toBeNull();
    });

    it('devolve o token em claro e guarda apenas o hash dele', () => {
      const { invitation, plainToken } = criar();

      expect(plainToken).toHaveLength(43);
      expect(invitation.tokenHash).toBe(hashToken(plainToken));
      // O token em claro não fica alcançável pela entidade de forma alguma.
      expect(JSON.stringify(invitation.toProps())).not.toContain(plainToken);
    });

    it('dois convites nunca compartilham token', () => {
      expect(criar().plainToken).not.toBe(criar().plainToken);
    });

    it('baixa a caixa do e-mail e assume customer-member como perfil padrão', () => {
      const { invitation } = criar({ email: 'Convidado@Cliente.COM' });

      expect(invitation.email).toBe('convidado@cliente.com');
      expect(invitation.role).toBe('customer-member');
    });

    it('recusa e-mail com espaço nas bordas — MESMA regra de CustomerMember', () => {
      // A validação roda antes da normalização, então " a@b.com " não é aparado
      // e sim REPROVADO. É deliberado: `isValidEmail` rejeita qualquer espaço, e
      // a tabela de contrato de CustomerMember fixa exatamente estes dois casos.
      // Divergir aqui faria o mesmo e-mail passar por um caminho e falhar no
      // outro. Aparar é responsabilidade do DTO, não da entidade.
      expect(() => criar({ email: ' convidado@cliente.com' })).toThrow(
        MemberEmailInvalidError,
      );
      expect(() => criar({ email: 'convidado@cliente.com ' })).toThrow(
        MemberEmailInvalidError,
      );
    });

    it('aceita perfil e autor explícitos', () => {
      const { invitation } = criar({ role: 'customer-admin', invitedBy: 'Ana Souza' });

      expect(invitation.role).toBe('customer-admin');
      expect(invitation.invitedBy).toBe('Ana Souza');
    });

    it('invitedBy ausente vira null, não undefined — a coluna é nulável', () => {
      expect(criar().invitation.invitedBy).toBeNull();
    });

    it('recusa e-mail inválido com o mesmo erro da entidade de membro', () => {
      expect(() => criar({ email: 'sem-arroba' })).toThrow(MemberEmailInvalidError);
      expect(() => criar({ email: 'sem@dominio' })).toThrow(MemberEmailInvalidError);
      expect(() => criar({ email: '' })).toThrow(MemberEmailInvalidError);
    });
  });

  describe('rotate', () => {
    it('troca o token e reinicia a validade cheia a partir do novo momento', () => {
      const { invitation, plainToken } = criar();
      const hashAntigo = invitation.tokenHash;
      const depois = new Date(AGORA.getTime() + 3 * DIA);

      const novoToken = invitation.rotate(depois);

      expect(novoToken).not.toBe(plainToken);
      expect(invitation.tokenHash).toBe(hashToken(novoToken));
      expect(invitation.tokenHash).not.toBe(hashAntigo);
      expect(invitation.expiresAt.toISOString()).toBe('2026-09-20T12:00:00.000Z');
    });

    it('invalida o token anterior IMEDIATAMENTE (RN-CLA-011)', () => {
      const { invitation, plainToken } = criar();

      invitation.rotate(AGORA);

      // O hash do token antigo não bate mais — nenhuma consulta o encontra.
      expect(invitation.tokenHash).not.toBe(hashToken(plainToken));
    });

    it('ressuscita um convite expirado sem criar linha nova', () => {
      // É o caminho de "reconvidar um e-mail cujo convite venceu": o índice único
      // parcial impede inserir outro pending, então a linha é reaproveitada.
      const { invitation } = criar();
      const idOriginal = invitation.id;
      const criadoEm = invitation.createdAt;
      const venceu = new Date(AGORA.getTime() + 8 * DIA);
      expect(invitation.isUsable(venceu)).toBe(false);

      invitation.rotate(venceu);

      expect(invitation.isUsable(venceu)).toBe(true);
      // Mesma identidade: é UPDATE, não INSERT. Se o id mudasse, o repositório
      // tentaria inserir e esbarraria no índice único parcial.
      expect(invitation.id).toBe(idOriginal);
      expect(invitation.createdAt).toEqual(criadoEm);
    });

    it('limpa acceptedAt/revokedAt ao voltar para pendente', () => {
      const invitation = Invitation.reconstitute(
        props({ status: 'revoked', revokedAt: AGORA }),
      );

      invitation.rotate(AGORA);

      expect(invitation.status).toBe('pending');
      expect(invitation.revokedAt).toBeNull();
      expect(invitation.acceptedAt).toBeNull();
    });
  });

  describe('accept / revoke', () => {
    it('accept marca status e carimba o momento', () => {
      const { invitation } = criar();
      const quando = new Date(AGORA.getTime() + DIA);

      invitation.accept(quando);

      expect(invitation.status).toBe('accepted');
      expect(invitation.acceptedAt).toEqual(quando);
      expect(invitation.updatedAt).toEqual(quando);
    });

    it('revoke marca status e carimba o momento', () => {
      const { invitation } = criar();
      const quando = new Date(AGORA.getTime() + DIA);

      invitation.revoke(quando);

      expect(invitation.status).toBe('revoked');
      expect(invitation.revokedAt).toEqual(quando);
      expect(invitation.updatedAt).toEqual(quando);
    });

    it('aceito e revogado deixam de ser usáveis mesmo dentro da validade', () => {
      const aceito = criar().invitation;
      aceito.accept(AGORA);
      const revogado = criar().invitation;
      revogado.revoke(AGORA);

      expect(aceito.isUsable(AGORA)).toBe(false);
      expect(revogado.isUsable(AGORA)).toBe(false);
      // Mas não estão expirados — são coisas diferentes, e o repositório filtra
      // pelas duas condições, não por uma só.
      expect(aceito.isExpired(AGORA)).toBe(false);
      expect(revogado.isExpired(AGORA)).toBe(false);
    });
  });

  describe('isExpired / isUsable — as duas bordas', () => {
    it('um instante ANTES do vencimento ainda vale', () => {
      const { invitation } = criar();
      const quase = new Date(invitation.expiresAt.getTime() - 1);

      expect(invitation.isExpired(quase)).toBe(false);
      expect(invitation.isUsable(quase)).toBe(true);
    });

    it('EXATAMENTE no vencimento já não vale — o limite é inclusivo', () => {
      const { invitation } = criar();

      expect(invitation.isExpired(invitation.expiresAt)).toBe(true);
      expect(invitation.isUsable(invitation.expiresAt)).toBe(false);
    });

    it('um instante DEPOIS não vale', () => {
      const { invitation } = criar();
      const passou = new Date(invitation.expiresAt.getTime() + 1);

      expect(invitation.isExpired(passou)).toBe(true);
      expect(invitation.isUsable(passou)).toBe(false);
    });

    it('sem data explícita usa o relógio — um convite recém-criado é usável agora', () => {
      const { invitation } = Invitation.create({
        tenantId: 'tenant-001',
        email: 'convidado@cliente.com',
      });

      expect(invitation.isUsable()).toBe(true);
      expect(invitation.isExpired()).toBe(false);
    });
  });

  describe('reconstitute / toProps', () => {
    it('faz a volta completa sem perder campo', () => {
      const originais = props({ invitedBy: 'Ana', acceptedAt: AGORA, status: 'accepted' });

      expect(Invitation.reconstitute(originais).toProps()).toEqual(originais);
    });

    it('toProps devolve cópia — mutar o retorno não altera a entidade', () => {
      const { invitation } = criar();

      const copia = invitation.toProps();
      copia.status = 'revoked';

      expect(invitation.status).toBe('pending');
    });
  });
});
