import { DomainError } from './domain-error';

export class UploadValidationError extends DomainError {
  readonly code = 'UPLOAD_VALIDATION_ERROR';
  readonly httpStatus = 422;
}

export class UploadNotFoundError extends DomainError {
  readonly code = 'UPLOAD_NOT_FOUND';
  readonly httpStatus = 404;
}

export class UploadPartInvalidError extends DomainError {
  readonly code = 'UPLOAD_PART_INVALID';
  readonly httpStatus = 422;
}

export class UploadUnauthorizedError extends DomainError {
  readonly code = 'UPLOAD_UNAUTHORIZED';
  readonly httpStatus = 401;
}

export class S3MultipartError extends DomainError {
  readonly code = 'S3_MULTIPART_ERROR';
  readonly httpStatus = 502;
}
