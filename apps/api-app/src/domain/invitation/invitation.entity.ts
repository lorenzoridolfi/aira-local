import crypto from 'node:crypto';
import { isValidEmail, normalizeEmail } from '../shared/email';
import { MemberEmailInvalidError } from '../customer-member/customer-member.errors';
import { gerarToken, hashToken } from './invitation.token';

export type InvitationStatus = 'pending' | 'accepted' | 'revoked';

export interface InvitationProps {
  id: string;
  tenantId: string;
  email: string;
  role: string;
  tokenHash: string;
  status: InvitationStatus;
  expiresAt: Date;
  /** Nome de quem convidou, não FK — um mjv-admin não é usuário do tenant convidado. */
  invitedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
}

export const INVITATION_TTL_DAYS = 7;

const DIA_EM_MS = 24 * 60 * 60 * 1000;

function validadeAPartirDe(now: Date): Date {
  return new Date(now.getTime() + INVITATION_TTL_DAYS * DIA_EM_MS);
}

/**
 * Convite com token de aceite. O `User` só passa a existir quando o convidado
 * define a senha (D1) — até lá, isto é o único registro da pessoa convidada.
 *
 * **Tempo injetado por parâmetro default** (`now: Date = new Date()`), não por
 * uma porta `Clock`. Atende NFR-CLA-006 sem introduzir um padrão de DI que o
 * repositório não usa em nenhum outro lugar.
 */
export class Invitation {
  private constructor(private readonly props: InvitationProps) {}

  /**
   * Devolve a entidade E o token em claro — o ÚNICO momento em que ele existe.
   * Depois daqui só há o hash: nem a entidade nem o banco conseguem reproduzi-lo.
   * Quem chama tem uma responsabilidade: entregar o token ao e-mail e descartá-lo.
   */
  static create(input: {
    tenantId: string;
    email: string;
    role?: string;
    invitedBy?: string | null;
    now?: Date;
  }): { invitation: Invitation; plainToken: string } {
    // Valida ANTES de normalizar, igual a `CustomerMember.create`: `isValidEmail`
    // rejeita qualquer espaço, então " a@b.com " é reprovado e não aparado.
    // Aparar aqui faria o convite aceitar um e-mail que a entidade de membro
    // recusa — mesma plataforma, duas regras. Aparar é papel do DTO.
    if (!isValidEmail(input.email)) {
      throw new MemberEmailInvalidError();
    }
    const now = input.now ?? new Date();
    const plainToken = gerarToken();

    const invitation = new Invitation({
      id: crypto.randomUUID(),
      tenantId: input.tenantId,
      email: normalizeEmail(input.email),
      role: input.role ?? 'customer-member',
      tokenHash: hashToken(plainToken),
      status: 'pending',
      expiresAt: validadeAPartirDe(now),
      invitedBy: input.invitedBy ?? null,
      createdAt: now,
      updatedAt: now,
      acceptedAt: null,
      revokedAt: null,
    });

    return { invitation, plainToken };
  }

  static reconstitute(props: InvitationProps): Invitation {
    return new Invitation(props);
  }

  /**
   * Rotaciona o token e reinicia a validade cheia. Devolve o novo token em claro.
   *
   * Serve a DUAS operações que são a mesma coisa por dentro: reenviar um convite
   * pendente e reconvidar um e-mail cujo convite venceu. O segundo caso não é
   * otimização — o índice único parcial `invitations_pending_unique` impede
   * inserir um segundo `pending` para o mesmo (tenant, e-mail), e um convite
   * expirado continua `pending` (D3). Reusar a linha é o único caminho.
   *
   * O token anterior deixa de valer IMEDIATAMENTE (RN-CLA-011): o hash antigo
   * some, e a validação é por igualdade de hash.
   */
  rotate(now: Date = new Date()): string {
    const plainToken = gerarToken();
    this.props.tokenHash = hashToken(plainToken);
    this.props.expiresAt = validadeAPartirDe(now);
    this.props.status = 'pending';
    this.props.acceptedAt = null;
    this.props.revokedAt = null;
    this.props.updatedAt = now;
    return plainToken;
  }

  /**
   * Troca o perfil do convite.
   *
   * Existe para o reconvite de um e-mail com convite vencido: como a linha é
   * REUSADA (o índice único parcial impede inserir outra), sem isto o perfil
   * escolhido agora seria silenciosamente descartado em favor do que foi
   * escolhido semanas atrás. Convidar alguém como Admin e a pessoa entrar como
   * User é o tipo de divergência que ninguém percebe até dar falta de permissão.
   */
  updateRole(role: string, now: Date = new Date()): void {
    this.props.role = role;
    this.props.updatedAt = now;
  }

  accept(now: Date = new Date()): void {
    this.props.status = 'accepted';
    this.props.acceptedAt = now;
    this.props.updatedAt = now;
  }

  revoke(now: Date = new Date()): void {
    this.props.status = 'revoked';
    this.props.revokedAt = now;
    this.props.updatedAt = now;
  }

  /** Vencido pelo relógio, independentemente do status. */
  isExpired(now: Date = new Date()): boolean {
    return this.props.expiresAt.getTime() <= now.getTime();
  }

  /**
   * Pendente E dentro da validade — o único estado que ocupa assento
   * (RN-CLA-005), aparece na listagem (RN-CLA-006) e aceita token.
   */
  isUsable(now: Date = new Date()): boolean {
    return this.props.status === 'pending' && !this.isExpired(now);
  }

  get id() {
    return this.props.id;
  }
  get tenantId() {
    return this.props.tenantId;
  }
  get email() {
    return this.props.email;
  }
  get role() {
    return this.props.role;
  }
  get tokenHash() {
    return this.props.tokenHash;
  }
  get status() {
    return this.props.status;
  }
  get expiresAt() {
    return this.props.expiresAt;
  }
  get invitedBy() {
    return this.props.invitedBy;
  }
  get createdAt() {
    return this.props.createdAt;
  }
  get updatedAt() {
    return this.props.updatedAt;
  }
  get acceptedAt() {
    return this.props.acceptedAt;
  }
  get revokedAt() {
    return this.props.revokedAt;
  }

  toProps(): InvitationProps {
    return { ...this.props };
  }
}
