import { DomainError } from '../errors/domain-error';

export class LeadNameRequiredError extends DomainError {
  readonly code = 'LEAD_NAME_REQUIRED';
  readonly httpStatus = 422;
  constructor() { super('Nome é obrigatório'); }
}

export class LeadInvalidEmailError extends DomainError {
  readonly code = 'LEAD_INVALID_EMAIL';
  readonly httpStatus = 422;
  constructor() { super('Email inválido'); }
}

export class LeadSessionRequiredError extends DomainError {
  readonly code = 'LEAD_SESSION_REQUIRED';
  readonly httpStatus = 422;
  constructor() { super('Sessão de origem é obrigatória'); }
}
