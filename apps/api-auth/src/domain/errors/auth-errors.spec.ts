import { describe, expect, it } from 'vitest';
import {
  GoogleProvisioningError,
  InvalidAccessTokenError,
  InvalidCredentialsError,
  InvalidGoogleTokenError,
  LogoutError,
  MjvEmailNotAllowedError,
  PasswordResetTokenExpiredError,
  PasswordResetTokenInvalidError,
  PasswordResetTokenUsedError,
  PasswordTooWeakError,
  SsoExchangeError,
  TokenRefreshError,
  UserProvisioningError,
  ValidationError,
} from './index';
import { DomainError } from './domain-error';

/**
 * O que estes casos protegem NÃO é a existência das classes — é o contrato que
 * atravessa a fronteira: `code` e `httpStatus` são exatamente o que o
 * DomainExceptionFilter escreve na resposta, e o que o gateway e o front leem.
 * Trocar um `code` aqui é mudança de API, e é isto que faz a mudança aparecer.
 */
const CONTRATO: Array<[new (m: string) => DomainError, string, number]> = [
  [InvalidCredentialsError, 'INVALID_CREDENTIALS', 401],
  [ValidationError, 'VALIDATION_ERROR', 422],
  [SsoExchangeError, 'SSO_EXCHANGE_ERROR', 502],
  [UserProvisioningError, 'USER_PROVISIONING_ERROR', 502],
  [TokenRefreshError, 'TOKEN_REFRESH_ERROR', 401],
  [InvalidAccessTokenError, 'INVALID_ACCESS_TOKEN', 401],
  [InvalidGoogleTokenError, 'INVALID_GOOGLE_TOKEN', 401],
  [GoogleProvisioningError, 'GOOGLE_PROVISIONING_ERROR', 502],
  [LogoutError, 'LOGOUT_ERROR', 502],
  [MjvEmailNotAllowedError, 'MJV_EMAIL_NOT_ALLOWED', 422],
  [PasswordResetTokenExpiredError, 'TOKEN_EXPIRED', 422],
  [PasswordResetTokenUsedError, 'TOKEN_USED', 422],
  [PasswordResetTokenInvalidError, 'TOKEN_INVALID', 422],
  [PasswordTooWeakError, 'PASSWORD_TOO_WEAK', 422],
];

describe('erros de domínio de autenticação', () => {
  it.each(CONTRATO)('%s expõe code=%s e httpStatus=%i', (Erro, code, httpStatus) => {
    const erro = new Erro('mensagem de teste');

    expect(erro.code).toBe(code);
    expect(erro.httpStatus).toBe(httpStatus);
    expect(erro.message).toBe('mensagem de teste');
  });

  it.each(CONTRATO)('%s é um DomainError e um Error, com name igual ao da classe', (Erro) => {
    const erro = new Erro('x');

    // `instanceof DomainError` é o que o `@Catch(DomainError)` do filtro usa para
    // decidir se trata a exceção — se quebrar, o erro vaza como 500.
    expect(erro).toBeInstanceOf(DomainError);
    expect(erro).toBeInstanceOf(Error);
    expect(erro.name).toBe(Erro.name);
  });

  it('nenhum code se repete entre as classes', () => {
    const codes = CONTRATO.map(([, code]) => code);

    expect(new Set(codes).size).toBe(codes.length);
  });
});
