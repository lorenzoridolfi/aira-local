import { vi } from 'vitest';
import type { ArgumentsHost } from '@nestjs/common';
import { DomainExceptionFilter } from './domain-exception.filter';
import { NotFoundError } from '../../domain/errors';

describe('DomainExceptionFilter', () => {
  it('converte DomainError em resposta HTTP com status + code + message', () => {
    const filter = new DomainExceptionFilter();
    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });
    const host = {
      switchToHttp: () => ({ getResponse: () => ({ status }) }),
    } as unknown as ArgumentsHost;

    filter.catch(new NotFoundError('tenant inexistente'), host);

    expect(status).toHaveBeenCalledWith(404);
    expect(json).toHaveBeenCalledWith({ code: 'NOT_FOUND', message: 'tenant inexistente' });
  });
});
