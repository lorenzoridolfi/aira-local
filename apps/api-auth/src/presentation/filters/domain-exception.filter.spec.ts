import { describe, expect, it, vi } from 'vitest';
import type { ArgumentsHost } from '@nestjs/common';
import {
  GoogleVerificationUnavailableError,
  InvalidCredentialsError,
  PasswordResetTokenExpiredError,
  ValidationError,
} from '../../domain/errors';
import { DomainExceptionFilter } from './domain-exception.filter';

function makeHost() {
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  const host = {
    switchToHttp: () => ({ getResponse: () => ({ status }) }),
  } as unknown as ArgumentsHost;
  return { host, status, json };
}

describe('DomainExceptionFilter', () => {
  const filter = new DomainExceptionFilter();

  // O contrato que o gateway e o front consomem: status do erro de domínio e corpo
  // `{ code, message }`. Um erro de domínio novo entra aqui sem tocar no filtro —
  // por isso os casos cobrem status distintos (401, 422) em vez de um só.
  it.each([
    [new InvalidCredentialsError('Credenciais inválidas'), 401, 'INVALID_CREDENTIALS'],
    [new ValidationError('Informe um e-mail válido'), 422, 'VALIDATION_ERROR'],
    [new PasswordResetTokenExpiredError('Token expirado'), 422, 'TOKEN_EXPIRED'],
    // Fecha a cadeia do login Google: falha ao verificar (JWKS inalcançável) precisa
    // sair como 5xx, senão o cliente lê "token inválido" e não retenta.
    [
      new GoogleVerificationUnavailableError('Não foi possível verificar o token do Google no momento'),
      502,
      'GOOGLE_VERIFICATION_UNAVAILABLE',
    ],
  ])('traduz %s em HTTP %i com code %s', (erro, httpStatus, code) => {
    const { host, status, json } = makeHost();

    filter.catch(erro, host);

    expect(status).toHaveBeenCalledWith(httpStatus);
    expect(json).toHaveBeenCalledWith({ code, message: erro.message });
  });

  it('não vaza o stack nem o nome da classe no corpo da resposta', () => {
    const { host, json } = makeHost();

    filter.catch(new InvalidCredentialsError('Credenciais inválidas'), host);

    const corpo = json.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(Object.keys(corpo).sort()).toEqual(['code', 'message']);
  });
});
