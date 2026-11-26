import { DomainError } from './domain-error';

export class WorkspaceMemberNotFoundError extends DomainError {
  readonly code = 'WORKSPACE_MEMBER_NOT_FOUND';
  readonly httpStatus = 404;
}

export class WorkspaceMemberAlreadyExistsError extends DomainError {
  readonly code = 'WORKSPACE_MEMBER_ALREADY_EXISTS';
  readonly httpStatus = 409;
}

export class WorkspaceMemberInvalidRoleError extends DomainError {
  readonly code = 'WORKSPACE_MEMBER_INVALID_ROLE';
  readonly httpStatus = 422;
}
