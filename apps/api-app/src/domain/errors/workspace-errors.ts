import { DomainError } from './domain-error';

export class WorkspaceNotFoundError extends DomainError {
  readonly code = 'WORKSPACE_NOT_FOUND';
  readonly httpStatus = 404;
}

export class WorkspaceValidationError extends DomainError {
  readonly code = 'WORKSPACE_VALIDATION_ERROR';
  readonly httpStatus = 422;
}
