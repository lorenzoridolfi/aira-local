import { DomainError } from '../errors/domain-error';

export class MjvMemberNotFoundError extends DomainError {
  readonly code = 'MJV_MEMBER_NOT_FOUND';
  readonly httpStatus = 404;
  constructor() { super('Membro MJV não encontrado'); }
}

export class CustomerForAssignmentNotFoundError extends DomainError {
  readonly code = 'CUSTOMER_NOT_FOUND';
  readonly httpStatus = 404;
  constructor() { super('Cliente não encontrado'); }
}

export class MjvAssignmentNotFoundError extends DomainError {
  readonly code = 'MJV_ASSIGNMENT_NOT_FOUND';
  readonly httpStatus = 404;
  constructor() { super('Consultor MJV não está alocado neste cliente'); }
}

export class LastMjvAdminError extends DomainError {
  readonly code = 'LAST_MJV_ADMIN';
  readonly httpStatus = 422;
  constructor() { super('Não é possível rebaixar o único mjv-admin ativo'); }
}
