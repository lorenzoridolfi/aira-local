import { DomainError } from '../errors/domain-error';

export class MemberNotFoundError extends DomainError {
  readonly code = 'MEMBER_NOT_FOUND';
  readonly httpStatus = 404;
  constructor() { super('Membro não encontrado'); }
}

export class MemberEmailDuplicateError extends DomainError {
  readonly code = 'MEMBER_EMAIL_DUPLICATE';
  readonly httpStatus = 409;
  constructor() { super('E-mail já cadastrado nesta conta'); }
}

export class MemberEmailInvalidError extends DomainError {
  readonly code = 'MEMBER_EMAIL_INVALID';
  readonly httpStatus = 422;
  constructor() { super('E-mail inválido'); }
}

export class MemberRoleForbiddenError extends DomainError {
  readonly code = 'MEMBER_ROLE_FORBIDDEN';
  readonly httpStatus = 403;
  constructor() { super('Perfil sem permissão para atribuir esta role'); }
}

export class MemberNotInTenantError extends DomainError {
  readonly code = 'MEMBER_NOT_IN_TENANT';
  readonly httpStatus = 403;
  constructor() { super('Membro não pertence a esta conta'); }
}

export class SeatLimitExceededError extends DomainError {
  readonly code = 'SEATS_LIMIT_EXCEEDED';
  readonly httpStatus = 422;
  constructor() { super('Limite de assentos do plano atingido'); }
}

/**
 * 409 e não 403: não é falta de permissão — a mesma ação passa a ser permitida
 * assim que existir outro admin ativo. O cliente distingue "você não pode" de
 * "ainda não, promova alguém antes".
 */
export class LastActiveAdminError extends DomainError {
  readonly code = 'LAST_ACTIVE_ADMIN';
  readonly httpStatus = 409;
  constructor() { super('A organização precisa de pelo menos um admin ativo. Promova outro membro a admin antes de continuar'); }
}
