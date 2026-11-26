import { DomainError } from '../errors/domain-error';

export class CustomerNotFoundError extends DomainError {
  readonly code = 'CUSTOMER_NOT_FOUND';
  readonly httpStatus = 404;
  constructor() { super('Conta de cliente não encontrada'); }
}

export class CustomerNameRequiredError extends DomainError {
  readonly code = 'CUSTOMER_NAME_REQUIRED';
  readonly httpStatus = 422;
  constructor() { super('Nome do cliente é obrigatório'); }
}

export class CannotDeleteOwnCustomerError extends DomainError {
  readonly code = 'CANNOT_DELETE_OWN_CUSTOMER';
  readonly httpStatus = 409;
  constructor() { super('Não é possível excluir o cliente da sua própria conta'); }
}

export class CustomerAlreadyDisabledError extends DomainError {
  readonly code = 'CUSTOMER_ALREADY_DISABLED';
  readonly httpStatus = 409;
  constructor() { super('Cliente já está desabilitado'); }
}
