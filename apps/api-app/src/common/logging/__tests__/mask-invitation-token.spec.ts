import { describe, it, expect } from 'vitest';
import { maskInvitationToken, TOKEN_MASCARADO } from '../mask-invitation-token';

const TOKEN = 'Xk3u1n0pQrStUvWxYz-_abcdefghijklmnopqrstuvwxyz012345';

describe('maskInvitationToken', () => {
  it('apaga o token da rota de validação', () => {
    expect(maskInvitationToken(`/invitations/${TOKEN}`)).toBe(`/invitations/${TOKEN_MASCARADO}`);
  });

  it('apaga o token da rota de aceite, preservando o sufixo', () => {
    expect(maskInvitationToken(`/invitations/${TOKEN}/accept`)).toBe(
      `/invitations/${TOKEN_MASCARADO}/accept`,
    );
  });

  it('apaga o token quando há querystring', () => {
    expect(maskInvitationToken(`/invitations/${TOKEN}?locale=pt-BR`)).toBe(
      `/invitations/${TOKEN_MASCARADO}?locale=pt-BR`,
    );
  });

  // Máscara demais cega a observabilidade. As rotas administrativas de convite
  // não têm token no path e precisam continuar legíveis no log.
  it('não toca nas rotas administrativas de convite', () => {
    const adminPaths = [
      '/admin/customers/cus-1/invitations',
      '/admin/customers/cus-1/invitations/inv-1/resend',
      '/admin/organization/invitations',
    ];

    for (const path of adminPaths) {
      expect(maskInvitationToken(path)).toBe(path);
    }
  });

  it('não toca em rota alheia que apenas comece parecido', () => {
    expect(maskInvitationToken('/invitationsX/abc')).toBe('/invitationsX/abc');
    expect(maskInvitationToken('/health')).toBe('/health');
    expect(maskInvitationToken('/')).toBe('/');
  });

  // O `api-app` recebe a URL já sem o prefixo `/app` (o proxy usa
  // `rewritePrefix: ''`). Este caso documenta que a máscara é do lado de cá —
  // o log do gateway é outro problema, registrado para a T21.
  it('espera a URL sem o prefixo /app — a do gateway não casa', () => {
    expect(maskInvitationToken(`/app/invitations/${TOKEN}`)).toContain(TOKEN);
  });

  it('é idempotente', () => {
    const uma = maskInvitationToken(`/invitations/${TOKEN}/accept`);

    expect(maskInvitationToken(uma)).toBe(uma);
  });
});
