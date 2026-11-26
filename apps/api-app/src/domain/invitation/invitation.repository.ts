import type { Invitation } from './invitation.entity';

export const INVITATION_REPOSITORY = Symbol('InvitationRepository');

/** Resultado do aceite. Discriminado: o fluxo esperado não usa exceção. */
export type AcceptAtomicallyResult =
  | { ok: true; userId: string }
  | { ok: false; reason: 'invalid' | 'no-seat' | 'user-exists' };

export interface AcceptAtomicallyInput {
  invitationId: string;
  tenantId: string;
  name: string;
  passwordHash: string;
  seatsLimit: number | null;
  now: Date;
}

export interface InvitationRepository {
  /**
   * A ÚNICA leitura sem `tenantId`: na rota pública de aceite o tenant é
   * desconhecido até o convite ser encontrado — o token é a chave global.
   * Precedente com o mesmo motivo: `UserRepository.findByEmailGlobally`.
   */
  findByTokenHash(tokenHash: string): Promise<Invitation | null>;

  findById(id: string, tenantId: string): Promise<Invitation | null>;

  /**
   * Convite com `status='pending'` para este e-mail, EXPIRADO OU NÃO — cabe a
   * quem chama decidir via `isUsable(now)`. Tem que ser assim: é o `pending`
   * expirado que o índice único parcial bloqueia, e é ele que precisa ser
   * encontrado para ser rotacionado em vez de duplicado.
   */
  findPendingByEmail(email: string, tenantId: string): Promise<Invitation | null>;

  /** Só os usáveis: pendentes dentro da validade (RN-CLA-006). */
  listUsableByTenant(tenantId: string, now: Date): Promise<Invitation[]>;

  /** Parcela do consumo de assentos que vem de convites (RN-CLA-005). */
  countUsableByTenant(tenantId: string, now: Date): Promise<number>;

  save(invitation: Invitation): Promise<void>;

  /**
   * Unidade de trabalho do aceite, em UMA transação: CAS no convite,
   * recontagem de assento e INSERT do usuário.
   *
   * É um método só porque os três passos precisam do mesmo `withTenant` — dois
   * repositórios abririam duas transações, e entre elas cabe: um segundo aceite
   * do mesmo token, ou dois aceites disputando o último assento.
   */
  acceptAtomically(input: AcceptAtomicallyInput): Promise<AcceptAtomicallyResult>;
}
