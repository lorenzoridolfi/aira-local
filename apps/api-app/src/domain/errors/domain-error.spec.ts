import {
  ConflictError,
  DomainError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from './domain-error';

describe('DomainError hierarchy', () => {
  it('NotFoundError tem code e httpStatus corretos', () => {
    const err = new NotFoundError('tenant não existe');
    expect(err).toBeInstanceOf(DomainError);
    expect(err).toBeInstanceOf(Error);
    expect(err.code).toBe('NOT_FOUND');
    expect(err.httpStatus).toBe(404);
    expect(err.message).toBe('tenant não existe');
    expect(err.name).toBe('NotFoundError');
  });

  it('ValidationError tem code e httpStatus corretos', () => {
    const err = new ValidationError('input inválido');
    expect(err.code).toBe('VALIDATION_ERROR');
    expect(err.httpStatus).toBe(422);
  });

  it('ConflictError tem code e httpStatus corretos', () => {
    const err = new ConflictError('e-mail já cadastrado');
    expect(err.code).toBe('CONFLICT');
    expect(err.httpStatus).toBe(409);
  });

  it('ForbiddenError tem code e httpStatus corretos', () => {
    const err = new ForbiddenError('acesso negado');
    expect(err.code).toBe('FORBIDDEN');
    expect(err.httpStatus).toBe(403);
  });
});
