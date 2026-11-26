import { DomainError } from './domain-error';

export class CsrfError extends DomainError {
  readonly code = 'CSRF_INVALID';
  readonly httpStatus = 403;
}
