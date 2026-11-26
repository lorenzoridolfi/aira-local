import { DomainError } from './domain-error';

export class ScenarioNotFoundError extends DomainError {
  readonly code = 'SCENARIO_NOT_FOUND';
  readonly httpStatus = 404;
  constructor() { super('Cenário não encontrado'); }
}

export class ScenarioIdInvalidError extends DomainError {
  readonly code = 'SCENARIO_ID_INVALID';
  readonly httpStatus = 422;
  constructor(message = 'ID de cenário inválido') { super(message); }
}

export class ScenarioIdTakenError extends DomainError {
  readonly code = 'SCENARIO_ID_TAKEN';
  readonly httpStatus = 422;
  constructor() { super('ID de cenário já existe'); }
}

export class LocaleInvalidError extends DomainError {
  readonly code = 'LOCALE_INVALID';
  readonly httpStatus = 422;
  constructor() { super('Locale inválido. Use: pt-BR, en ou es'); }
}
