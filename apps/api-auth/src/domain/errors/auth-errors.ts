import { DomainError } from './domain-error';

export class InvalidCredentialsError extends DomainError {
  readonly code = 'INVALID_CREDENTIALS';
  readonly httpStatus = 401;
}

/** Corpo de requisição inválido (campo ausente/malformado) — falha antes de I/O. */
export class ValidationError extends DomainError {
  readonly code = 'VALIDATION_ERROR';
  readonly httpStatus = 422;
}

export class SsoExchangeError extends DomainError {
  readonly code = 'SSO_EXCHANGE_ERROR';
  readonly httpStatus = 502;
}

export class UserProvisioningError extends DomainError {
  readonly code = 'USER_PROVISIONING_ERROR';
  readonly httpStatus = 502;
}

export class TokenRefreshError extends DomainError {
  readonly code = 'TOKEN_REFRESH_ERROR';
  readonly httpStatus = 401;
}

export class InvalidAccessTokenError extends DomainError {
  readonly code = 'INVALID_ACCESS_TOKEN';
  readonly httpStatus = 401;
}

export class InvalidGoogleTokenError extends DomainError {
  readonly code = 'INVALID_GOOGLE_TOKEN';
  readonly httpStatus = 401;
}

/**
 * O serviço de verificação do Google não pôde ser consultado (JWKS inalcançável:
 * timeout, DNS, VPN, indisponibilidade). HTTP 502 — a falha é do servidor, não do
 * token; o cliente deve retentar. Distinguir de InvalidGoogleTokenError (401) evita
 * dizer "seu token é inválido" quando o token nunca chegou a ser avaliado.
 */
export class GoogleVerificationUnavailableError extends DomainError {
  readonly code = 'GOOGLE_VERIFICATION_UNAVAILABLE';
  readonly httpStatus = 502;
}

export class GoogleProvisioningError extends DomainError {
  readonly code = 'GOOGLE_PROVISIONING_ERROR';
  readonly httpStatus = 502;
}

export class LogoutError extends DomainError {
  readonly code = 'LOGOUT_ERROR';
  readonly httpStatus = 502;
}

export class MjvEmailNotAllowedError extends DomainError {
  readonly code = 'MJV_EMAIL_NOT_ALLOWED';
  readonly httpStatus = 422;
}

export class PasswordResetTokenExpiredError extends DomainError {
  readonly code = 'TOKEN_EXPIRED';
  readonly httpStatus = 422;
}

export class PasswordResetTokenUsedError extends DomainError {
  readonly code = 'TOKEN_USED';
  readonly httpStatus = 422;
}

export class PasswordResetTokenInvalidError extends DomainError {
  readonly code = 'TOKEN_INVALID';
  readonly httpStatus = 422;
}

export class PasswordTooWeakError extends DomainError {
  readonly code = 'PASSWORD_TOO_WEAK';
  readonly httpStatus = 422;
}

/**
 * Token reCAPTCHA ausente, inválido ou com score abaixo do threshold.
 * HTTP 422 — o cliente deve obter um novo token e retentar.
 */
export class CaptchaError extends DomainError {
  readonly code = 'CAPTCHA_FAILED';
  readonly httpStatus = 422;
}
