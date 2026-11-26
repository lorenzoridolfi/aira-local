export abstract class AppError extends Error {
  abstract readonly code: string;
  abstract readonly httpStatus: number;

  constructor(
    message: string,
    readonly details?: Record<string, unknown>
  ) {
    super(message);
    this.name = this.constructor.name;
  }
}

export class UploadValidationError extends AppError {
  readonly code = 'UPLOAD_VALIDATION_ERROR';
  readonly httpStatus = 422;
}

export class UploadTooLargeError extends AppError {
  readonly code = 'UPLOAD_TOO_LARGE';
  readonly httpStatus = 413;
}

export class UploadMimeNotAllowedError extends AppError {
  readonly code = 'UPLOAD_MIME_NOT_ALLOWED';
  readonly httpStatus = 415;
}

export class UpstreamError extends AppError {
  readonly code = 'UPSTREAM_ERROR';
  readonly httpStatus = 502;
}
