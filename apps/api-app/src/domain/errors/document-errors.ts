import { DomainError } from './domain-error';

export class DocumentNotFoundError extends DomainError {
  readonly code = 'DOCUMENT_NOT_FOUND';
  readonly httpStatus = 404;
}

export class DocumentValidationError extends DomainError {
  readonly code = 'DOCUMENT_VALIDATION_ERROR';
  readonly httpStatus = 422;
}
