import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AcceptInvitationUseCase, GetInvitationUseCase } from '../accept-invitation.usecase';
import { Invitation } from '../../../domain/invitation/invitation.entity';
import { hashToken } from '../../../domain/invitation/invitation.token';
import {
  InvitationInvalidError,
  InvitationSeatUnavailableError,
  WeakPasswordError,
} from '../../../domain/invitation/invitation.errors';
import type { InvitationRepository } from '../../../domain/invitation/invitation.repository';
import type { CustomerAccountRepository } from '../../../domain/customer/customer-account.repository';
import type { InternalAuditRepository } from '../../../domain/internal-audit/internal-audit.repository';
import type { PasswordService } from '../../../infrastructure/users/password.service';

const TENANT = '11111111-1111-4111-8111-111111111111';
const AGORA = new Date('2026-09-11T12:00:00.000Z');
const DIA = 24 * 60 * 60 * 1000;
const SENHA_BOA = 'SenhaForte1';

describe('aceite de convite', () => {
  let findByTokenHash: ReturnType<typeof vi.fn>;
  let acceptAtomically: ReturnType<typeof vi.fn>;
  let customerFindById: ReturnType<typeof vi.fn>;
  let auditSave: ReturnType<typeof vi.fn>;
  let hash: ReturnType<typeof vi.fn>;
  let repo: InvitationRepository;
  let customerRepo: CustomerAccountRepository;
  let auditRepo: InternalAuditRepository;
  let passwordService: PasswordService;
  let token: string;

  function organizacao(seatsLimit: number | null = 10) {
    return { name: 'Acme', toProps: () => ({ seatsLimit }) };
  }

  beforeEach(() => {
    const criado = Invitation.create({
      tenantId: TENANT,
      email: 'convidado@cliente.com',
      role: 'customer-admin',
      now: AGORA,
    });
    token = criado.plainToken;

    findByTokenHash = vi.fn().mockResolvedValue(criado.invitation);
    acceptAtomically = vi.fn().mockResolvedValue({ ok: true, userId: 'user-novo' });
    customerFindById = vi.fn().mockResolvedValue(organizacao());
    auditSave = vi.fn().mockResolvedValue(undefined);
    hash = vi.fn().mockResolvedValue('$argon2id$hash');

    repo = { findByTokenHash, acceptAtomically } as unknown as InvitationRepository;
    customerRepo = { findById: customerFindById } as unknown as CustomerAccountRepository;
    auditRepo = { save: auditSave } as unknown as InternalAuditRepository;
    passwordService = { hash } as unknown as PasswordService;
  });

  const expirado = () =>
    Invitation.create({
      tenantId: TENANT,
      email: 'convidado@cliente.com',
      now: new Date(AGORA.getTime() - 8 * DIA),
    }).invitation;

  const revogado = () => {
    const c = Invitation.create({ tenantId: TENANT, email: 'c@cliente.com', now: AGORA }).invitation;
    c.revoke(AGORA);
    return c;
  };

  const consumido = () => {
    const c = Invitation.create({ tenantId: TENANT, email: 'c@cliente.com', now: AGORA }).invitation;
    c.accept(AGORA);
    return c;
  };

  describe('GetInvitationUseCase', () => {
    const buscar = () =>
      new GetInvitationUseCase(repo, customerRepo).execute({ token, now: AGORA });

    it('devolve e-mail, organização e perfil — e NADA além disso', async () => {
      await expect(buscar()).resolves.toEqual({
        email: 'convidado@cliente.com',
        organizationName: 'Acme',
        role: 'customer-admin',
      });
    });

    it('consulta pelo HASH do token, nunca pelo token em claro', async () => {
      await buscar();

      expect(findByTokenHash).toHaveBeenCalledWith(hashToken(token));
      expect(findByTokenHash).not.toHaveBeenCalledWith(token);
    });

    it.each([
      ['inexistente', null],
      ['expirado', 'expirado'],
      ['revogado', 'revogado'],
      ['consumido', 'consumido'],
    ])('token %s lança InvitationInvalidError', async (_rotulo, tipo) => {
      const mapa: Record<string, unknown> = {
        expirado: expirado(),
        revogado: revogado(),
        consumido: consumido(),
      };
      findByTokenHash.mockResolvedValue(tipo === null ? null : mapa[tipo as string]);

      await expect(buscar()).rejects.toThrow(InvitationInvalidError);
    });

    it('⚠️ as QUATRO causas produzem mensagem IDÊNTICA (RN-CLA-019)', async () => {
      const mensagens: string[] = [];
      for (const alvo of [null, expirado(), revogado(), consumido()]) {
        findByTokenHash.mockResolvedValue(alvo);
        await buscar().catch((e: Error) => mensagens.push(e.message));
      }

      expect(mensagens).toHaveLength(4);
      // Igualdade entre elas, não só com um texto esperado: se alguém criar uma
      // variante "só para o log ficar melhor", a distinção vaza na resposta.
      expect(new Set(mensagens).size).toBe(1);
    });

    it('organização sumida também dá o mesmo erro, sem detalhe', async () => {
      customerFindById.mockResolvedValue(null);

      await expect(buscar()).rejects.toThrow(InvitationInvalidError);
    });
  });

  describe('AcceptInvitationUseCase', () => {
    const aceitar = (over: { password?: string; name?: string } = {}) =>
      new AcceptInvitationUseCase(repo, customerRepo, auditRepo, passwordService).execute({
        token,
        name: over.name ?? 'Pessoa Convidada',
        password: over.password ?? SENHA_BOA,
        now: AGORA,
      });

    it('cria o usuário e devolve o id', async () => {
      await expect(aceitar()).resolves.toEqual({ userId: 'user-novo' });
    });

    it('passa o hash argon2 e o limite do plano para a transação', async () => {
      await aceitar();

      expect(acceptAtomically).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: TENANT,
          name: 'Pessoa Convidada',
          passwordHash: '$argon2id$hash',
          seatsLimit: 10,
          now: AGORA,
        }),
      );
    });

    it('apara espaços do nome informado', async () => {
      await aceitar({ name: '  Maria  Souza  ' });

      expect(acceptAtomically.mock.calls[0]![0].name).toBe('Maria  Souza');
    });

    it('⚠️ a resposta NÃO carrega token nem sessão (D10)', async () => {
      const resultado = await aceitar();

      expect(Object.keys(resultado)).toEqual(['userId']);
      expect(JSON.stringify(resultado)).not.toContain(token);
    });

    describe('ordem: senha antes do token', () => {
      it('senha fraca lança WeakPasswordError', async () => {
        await expect(aceitar({ password: 'fraca' })).rejects.toThrow(WeakPasswordError);
      });

      it('⚠️ senha fraca NÃO consulta o token — não gasta tentativa no rate limit', async () => {
        await aceitar({ password: 'fraca' }).catch(() => undefined);

        expect(findByTokenHash).not.toHaveBeenCalled();
      });

      it('senha fraca NÃO paga o custo do argon2', async () => {
        await aceitar({ password: 'semnumero' }).catch(() => undefined);

        // O argon2 é caro por construção; só faz sentido pagar depois de o
        // convite ter passado.
        expect(hash).not.toHaveBeenCalled();
      });

      it('a política é a mesma do front: 8 chars, 1 maiúscula, 1 número', async () => {
        await expect(aceitar({ password: 'Abcdefg1' })).resolves.toBeDefined();
        await expect(aceitar({ password: 'abcdefg1' })).rejects.toThrow(WeakPasswordError);
        await expect(aceitar({ password: 'Abcdefgh' })).rejects.toThrow(WeakPasswordError);
        await expect(aceitar({ password: 'Abcdef1' })).rejects.toThrow(WeakPasswordError);
      });
    });

    describe('recusas da transação', () => {
      it('sem assento vira InvitationSeatUnavailableError, distinguível do token ruim', async () => {
        acceptAtomically.mockResolvedValue({ ok: false, reason: 'no-seat' });

        await expect(aceitar()).rejects.toThrow(InvitationSeatUnavailableError);
      });

      it('sem assento é auditado como warning, para o admin conseguir diagnosticar (D11)', async () => {
        acceptAtomically.mockResolvedValue({ ok: false, reason: 'no-seat' });

        await aceitar().catch(() => undefined);

        expect(auditSave.mock.calls[0]![0].toProps()).toMatchObject({
          event: 'Falha no aceite de convite',
          severity: 'warning',
          tenantId: TENANT,
        });
      });

      it('⚠️ e-mail já existente NÃO se distingue do token ruim', async () => {
        acceptAtomically.mockResolvedValue({ ok: false, reason: 'user-exists' });

        // Distinguir revelaria, para quem ainda não faz parte da organização, que
        // aquele e-mail já tem conta nela.
        await expect(aceitar()).rejects.toThrow(InvitationInvalidError);
      });

      it('e-mail já existente também é auditado', async () => {
        acceptAtomically.mockResolvedValue({ ok: false, reason: 'user-exists' });

        await aceitar().catch(() => undefined);

        expect(auditSave.mock.calls[0]![0].toProps().severity).toBe('warning');
      });

      it('perder a corrida do CAS vira token inválido', async () => {
        acceptAtomically.mockResolvedValue({ ok: false, reason: 'invalid' });

        await expect(aceitar()).rejects.toThrow(InvitationInvalidError);
      });

      it('as duas recusas indistinguíveis têm mesmo texto', async () => {
        const mensagens: string[] = [];
        for (const reason of ['invalid', 'user-exists']) {
          acceptAtomically.mockResolvedValue({ ok: false, reason });
          await aceitar().catch((e: Error) => mensagens.push(e.message));
        }

        expect(new Set(mensagens).size).toBe(1);
      });
    });

    describe('token ruim', () => {
      it.each([
        ['inexistente', () => null],
        ['expirado', expirado],
        ['revogado', revogado],
        ['consumido', consumido],
      ])('token %s é recusado sem tocar na transação', async (_rotulo, montar) => {
        findByTokenHash.mockResolvedValue(montar());

        await expect(aceitar()).rejects.toThrow(InvitationInvalidError);
        expect(acceptAtomically).not.toHaveBeenCalled();
      });
    });

    it('plano sem teto passa seatsLimit null adiante', async () => {
      customerFindById.mockResolvedValue(organizacao(null));

      await aceitar();

      expect(acceptAtomically.mock.calls[0]![0].seatsLimit).toBeNull();
    });

    it('audita o aceite bem-sucedido', async () => {
      await aceitar();

      expect(auditSave.mock.calls[0]![0].toProps()).toMatchObject({
        event: 'Convite aceito',
        severity: 'info',
        tenantId: TENANT,
      });
    });

    it('nenhuma auditoria carrega o token', async () => {
      await aceitar();

      expect(JSON.stringify(auditSave.mock.calls[0]![0].toProps())).not.toContain(token);
    });
  });
});
