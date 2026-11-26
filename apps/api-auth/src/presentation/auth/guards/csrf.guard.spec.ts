import type { ExecutionContext } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { CsrfError } from '../../../domain/errors';
import { CsrfGuard } from './csrf.guard';

function makeContext(
  cookies: Record<string, string | undefined> | undefined,
  headers: Record<string, string | string[] | undefined>,
): ExecutionContext {
  const request = { cookies, headers };
  return {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

describe('CsrfGuard', () => {
  const guard = new CsrfGuard();

  it('retorna true quando cookie e header batem', () => {
    const ctx = makeContext({ aira_csrf: 'token-123' }, { 'x-csrf-token': 'token-123' });
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('lança CsrfError quando o cookie está ausente', () => {
    const ctx = makeContext({}, { 'x-csrf-token': 'token-123' });
    expect(() => guard.canActivate(ctx)).toThrow(CsrfError);
  });

  it('lança CsrfError quando o header está ausente', () => {
    const ctx = makeContext({ aira_csrf: 'token-123' }, {});
    expect(() => guard.canActivate(ctx)).toThrow(CsrfError);
  });

  it('lança CsrfError quando cookie e header divergem', () => {
    const ctx = makeContext({ aira_csrf: 'token-123' }, { 'x-csrf-token': 'token-456' });
    expect(() => guard.canActivate(ctx)).toThrow(CsrfError);
  });

  it('lança CsrfError quando os tamanhos diferem (sem timingSafeEqual)', () => {
    const ctx = makeContext({ aira_csrf: 'short' }, { 'x-csrf-token': 'a-much-longer-token' });
    expect(() => guard.canActivate(ctx)).toThrow(CsrfError);
  });
});
