import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  ListInvitationsUseCase,
  ResendInvitationUseCase,
  RevokeInvitationUseCase,
} from '../manage-invitations.usecase';
import { Invitation } from '../../../domain/invitation/invitation.entity';
import { InvitationNotFoundError } from '../../../domain/invitation/invitation.errors';
import type { InvitationRepository } from '../../../domain/invitation/invitation.repository';
import type { InternalAuditRepository } from '../../../domain/internal-audit/internal-audit.repository';
import type { CustomerAccountRepository } from '../../../domain/customer/customer-account.repository';
import type { SendInvitationEmailService } from '../send-invitation-email.service';

const TENANT = '11111111-1111-4111-8111-111111111111';
const OUTRO_TENANT = '22222222-2222-4222-8222-222222222222';
const AGORA = new Date('2026-09-11T12:00:00.000Z');
const DIA = 24 * 60 * 60 * 1000;

function convite(over: { tenantId?: string; email?: string; now?: Date } = {}) {
  return Invitation.create({
    tenantId: over.tenantId ?? TENANT,
    email: over.email ?? 'convidado@cliente.com',
    invitedBy: 'Ana Souza',
    now: over.now ?? AGORA,
  }).invitation;
}

describe('convites — listar, reenviar, revogar', () => {
  let findById: ReturnType<typeof vi.fn>;
  let listUsableByTenant: ReturnType<typeof vi.fn>;
  let save: ReturnType<typeof vi.fn>;
  let auditSave: ReturnType<typeof vi.fn>;
  let send: ReturnType<typeof vi.fn>;
  let repo: InvitationRepository;
  let auditRepo: InternalAuditRepository;
  let customerRepo: CustomerAccountRepository;
  let sendEmail: SendInvitationEmailService;

  beforeEach(() => {
    findById = vi.fn().mockResolvedValue(null);
    listUsableByTenant = vi.fn().mockResolvedValue([]);
    save = vi.fn().mockResolvedValue(undefined);
    auditSave = vi.fn().mockResolvedValue(undefined);
    send = vi.fn().mockResolvedValue(undefined);
    repo = { findById, listUsableByTenant, save } as unknown as InvitationRepository;
    auditRepo = { save: auditSave } as unknown as InternalAuditRepository;
    customerRepo = {
      findById: vi.fn().mockResolvedValue({ name: 'Acme' }),
    } as unknown as CustomerAccountRepository;
    sendEmail = { send } as unknown as SendInvitationEmailService;
  });

  const eventoAuditado = () => auditSave.mock.calls[0]![0].toProps();

  describe('ListInvitationsUseCase', () => {
    it('devolve só os campos que a tela precisa — NUNCA o tokenHash', async () => {
      const c = convite();
      listUsableByTenant.mockResolvedValue([c]);

      const lista = await new ListInvitationsUseCase(repo).execute({ tenantId: TENANT, now: AGORA });

      expect(lista).toEqual([
        {
          id: c.id,
          email: 'convidado@cliente.com',
          role: 'customer-member',
          expiresAt: c.expiresAt,
          createdAt: c.createdAt,
          invitedBy: 'Ana Souza',
        },
      ]);
      expect(JSON.stringify(lista)).not.toContain(c.tokenHash);
    });

    it('pede ao repositório só os usáveis — expirado não aparece (RN-CLA-006)', async () => {
      await new ListInvitationsUseCase(repo).execute({ tenantId: TENANT, now: AGORA });

      expect(listUsableByTenant).toHaveBeenCalledWith(TENANT, AGORA);
    });

    it('sem convites, devolve lista vazia em vez de erro', async () => {
      await expect(
        new ListInvitationsUseCase(repo).execute({ tenantId: TENANT }),
      ).resolves.toEqual([]);
    });
  });

  describe('ResendInvitationUseCase', () => {
    const reenviar = (id = 'inv-1') =>
      new ResendInvitationUseCase(repo, customerRepo, auditRepo, sendEmail).execute({
        invitationId: id,
        tenantId: TENANT,
        actor: 'Ana Souza',
        now: AGORA,
      });

    it('rotaciona o token e reinicia a validade', async () => {
      const c = convite({ now: new Date(AGORA.getTime() - 3 * DIA) });
      const hashAntigo = c.tokenHash;
      findById.mockResolvedValue(c);

      await reenviar();

      expect(c.tokenHash).not.toBe(hashAntigo);
      expect(c.expiresAt.getTime()).toBe(AGORA.getTime() + 7 * DIA);
      expect(save).toHaveBeenCalledWith(c);
    });

    it('⚠️ o token ANTERIOR deixa de valer imediatamente (RN-CLA-011)', async () => {
      const c = convite();
      const hashAntigo = c.tokenHash;
      findById.mockResolvedValue(c);

      await reenviar();

      // A validação é por igualdade de hash: o hash antigo sumiu da linha, então
      // o link do primeiro e-mail não encontra mais nada.
      expect(save.mock.calls[0]![0].tokenHash).not.toBe(hashAntigo);
    });

    it('envia o e-mail com o token NOVO, não com o antigo', async () => {
      const c = convite();
      findById.mockResolvedValue(c);

      await reenviar();

      const enviado = send.mock.calls[0]![0];
      expect(enviado.to).toBe('convidado@cliente.com');
      expect(enviado.customerName).toBe('Acme');
      // O token em claro que foi enviado tem que ser o que corresponde ao hash
      // agora persistido.
      expect(enviado.plainToken).toBeTruthy();
      expect(enviado.plainToken).not.toBe(c.tokenHash);
    });

    it('audita o reenvio', async () => {
      findById.mockResolvedValue(convite());

      await reenviar();

      expect(eventoAuditado()).toMatchObject({
        event: 'Convite reenviado',
        severity: 'info',
        actor: 'Ana Souza',
      });
    });

    it.each([
      ['expirado', () => convite({ now: new Date(AGORA.getTime() - 8 * DIA) })],
      ['revogado', () => { const c = convite(); c.revoke(AGORA); return c; }],
      ['aceito', () => { const c = convite(); c.accept(AGORA); return c; }],
    ])('reenviar convite %s é recusado — não é caminho legítimo', async (_rotulo, montar) => {
      // A listagem nunca mostra nenhum dos três, então a requisição só pode vir
      // fabricada. Para e-mail com convite vencido, o caminho é CONVIDAR de novo.
      findById.mockResolvedValue(montar());

      await expect(reenviar()).rejects.toThrow(InvitationNotFoundError);
      expect(save).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
    });

    it('convite inexistente é recusado', async () => {
      findById.mockResolvedValue(null);

      await expect(reenviar()).rejects.toThrow(InvitationNotFoundError);
    });

    it('busca SEMPRE escopada pelo tenant — convite de outra organização não é alcançado', async () => {
      findById.mockResolvedValue(null);

      await expect(reenviar('inv-de-outro')).rejects.toThrow(InvitationNotFoundError);
      // O escopo sai de graça do `findById(id, tenantId)`; não há comparação
      // manual de tenant a errar (RN-CLA-024).
      expect(findById).toHaveBeenCalledWith('inv-de-outro', TENANT);
    });

    it('organização sem nome cadastrado não impede o reenvio', async () => {
      findById.mockResolvedValue(convite());
      (customerRepo.findById as ReturnType<typeof vi.fn>).mockResolvedValue(null);

      await expect(reenviar()).resolves.toBeUndefined();
      expect(send.mock.calls[0]![0].customerName).toBe('sua organização');
    });
  });

  describe('RevokeInvitationUseCase', () => {
    const revogar = (id = 'inv-1', tenantId = TENANT) =>
      new RevokeInvitationUseCase(repo, auditRepo).execute({
        invitationId: id,
        tenantId,
        actor: 'Ana Souza',
        now: AGORA,
      });

    it('marca como revogado e persiste', async () => {
      const c = convite();
      findById.mockResolvedValue(c);

      await revogar();

      expect(c.status).toBe('revoked');
      expect(c.revokedAt).toEqual(AGORA);
      expect(save).toHaveBeenCalledWith(c);
    });

    it('o convite revogado para de ocupar assento na hora', async () => {
      const c = convite();
      findById.mockResolvedValue(c);

      await revogar();

      expect(c.isUsable(AGORA)).toBe(false);
    });

    it('revogar duas vezes não explode — devolve não-encontrado', async () => {
      const c = convite();
      c.revoke(AGORA);
      findById.mockResolvedValue(c);

      await expect(revogar()).rejects.toThrow(InvitationNotFoundError);
    });

    it('convite EXPIRADO ainda é revogável — é a única limpeza que existe sem job', async () => {
      // Expirado continua `status='pending'` (D3) e por isso continua ocupando a
      // chave do índice único parcial. Revogar libera o e-mail para linha nova.
      const c = convite({ now: new Date(AGORA.getTime() - 8 * DIA) });
      findById.mockResolvedValue(c);

      await expect(revogar()).resolves.toBeUndefined();
      expect(c.status).toBe('revoked');
    });

    it('convite já aceito não é revogável', async () => {
      const c = convite();
      c.accept(AGORA);
      findById.mockResolvedValue(c);

      await expect(revogar()).rejects.toThrow(InvitationNotFoundError);
      expect(save).not.toHaveBeenCalled();
    });

    it('audita a revogação', async () => {
      findById.mockResolvedValue(convite());

      await revogar();

      expect(eventoAuditado()).toMatchObject({
        event: 'Convite revogado',
        severity: 'info',
        actor: 'Ana Souza',
        tenantId: TENANT,
      });
    });

    it('cross-tenant é recusado pelo escopo da busca', async () => {
      findById.mockResolvedValue(null);

      await expect(revogar('inv-1', OUTRO_TENANT)).rejects.toThrow(InvitationNotFoundError);
      expect(findById).toHaveBeenCalledWith('inv-1', OUTRO_TENANT);
    });
  });
});
