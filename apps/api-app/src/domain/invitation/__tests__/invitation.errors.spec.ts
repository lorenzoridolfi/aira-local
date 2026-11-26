import { describe, it, expect } from 'vitest';
import { DomainError } from '../../errors/domain-error';
import {
  InvitationInvalidError,
  InvitationNotFoundError,
  InvitationSeatUnavailableError,
  WeakPasswordError,
} from '../invitation.errors';

describe('erros de convite', () => {
  it('todos são DomainError e carregam código e status', () => {
    const casos = [
      [new InvitationInvalidError(), 'INVITATION_INVALID', 410],
      [new InvitationSeatUnavailableError(), 'INVITATION_NO_SEAT', 409],
      [new WeakPasswordError(), 'WEAK_PASSWORD', 422],
      [new InvitationNotFoundError(), 'INVITATION_NOT_FOUND', 404],
    ] as const;

    for (const [erro, code, status] of casos) {
      expect(erro).toBeInstanceOf(DomainError);
      expect(erro.code).toBe(code);
      expect(erro.httpStatus).toBe(status);
      expect(erro.message.length).toBeGreaterThan(0);
    }
  });

  /**
   * As quatro causas de token ruim — inexistente, expirado, revogado, consumido —
   * resolvem no MESMO erro, então nem mensagem nem status as separam (RN-CLA-019).
   * Este teste guarda a propriedade no lugar onde ela é decidida: se alguém criar
   * um `InvitationExpiredError` "só para o log ficar melhor", a distinção vaza
   * para a resposta e isto quebra.
   */
  it('InvitationInvalidError não tem variante por causa — duas instâncias são indistinguíveis', () => {
    const a = new InvitationInvalidError();
    const b = new InvitationInvalidError();

    expect(a.message).toBe(b.message);
    expect(a.code).toBe(b.code);
    expect(a.httpStatus).toBe(b.httpStatus);
  });

  it('a mensagem do convite inválido é acionável e não revela o motivo', () => {
    const { message } = new InvitationInvalidError();

    expect(message).toContain('Solicite um novo convite');
    for (const vazamento of ['expirad', 'revogad', 'usado', 'consumid', 'não existe']) {
      expect(message.toLowerCase()).not.toContain(vazamento);
    }
  });

  it('o erro de assento é distinguível do convite inválido — o convidado não errou', () => {
    expect(new InvitationSeatUnavailableError().httpStatus).not.toBe(
      new InvitationInvalidError().httpStatus,
    );
    expect(new InvitationSeatUnavailableError().message).toContain('administrador');
  });

  it('nenhuma mensagem vaza detalhe interno', () => {
    const mensagens = [
      new InvitationInvalidError().message,
      new InvitationSeatUnavailableError().message,
      new WeakPasswordError().message,
      new InvitationNotFoundError().message,
    ];

    for (const m of mensagens) {
      for (const interno of ['token', 'hash', 'tenant', 'sql', 'prisma']) {
        expect(m.toLowerCase()).not.toContain(interno);
      }
    }
  });
});
