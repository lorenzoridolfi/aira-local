import type { PendingInvitationView } from '../../../../application/invitation/manage-invitations.usecase';

/**
 * Convite pendente, como sai na resposta das duas telas que o listam (drill-in
 * MJV e Visão geral do cliente — D12).
 *
 * ⚠️ **Não existe campo de token aqui, e isso é a razão de o DTO existir.**
 * Devolver a entidade direto colocaria `tokenHash` na resposta; o hash é o
 * material que valida o aceite, e quem lista convites tem sessão mas não é a
 * pessoa convidada. O tipo fecha a porta em tempo de compilação — um campo novo
 * na entidade não passa a vazar sozinho.
 *
 * `expiresAt` sai como instante ISO, cru: a validade restante ("expira em 3
 * dias") é derivada no front. Enviar o texto pronto fixaria o fuso e o idioma no
 * servidor e congelaria a contagem no instante da resposta.
 */
export interface PendingInvitationDto {
  id: string;
  email: string;
  role: string;
  expiresAt: string;
  createdAt: string;
  invitedBy: string | null;
}

export function toPendingInvitationDto(view: PendingInvitationView): PendingInvitationDto {
  return {
    id: view.id,
    email: view.email,
    role: view.role,
    expiresAt: view.expiresAt.toISOString(),
    createdAt: view.createdAt.toISOString(),
    invitedBy: view.invitedBy,
  };
}
