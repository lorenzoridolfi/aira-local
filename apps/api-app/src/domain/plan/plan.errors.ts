import { DomainError } from '../errors/domain-error';

export class PlanNotFoundError extends DomainError {
  readonly code = 'PLAN_NOT_FOUND';
  readonly httpStatus = 404;
  constructor() { super('Plano não encontrado'); }
}

export class PlanNameRequiredError extends DomainError {
  readonly code = 'PLAN_NAME_REQUIRED';
  readonly httpStatus = 422;
  constructor() { super('Nome do plano é obrigatório'); }
}

export class PlanInvalidFieldError extends DomainError {
  readonly code = 'PLAN_INVALID_FIELD';
  readonly httpStatus = 422;
  constructor(message: string) { super(message); }
}
