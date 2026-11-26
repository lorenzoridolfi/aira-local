import type { ExecutionContext } from '@nestjs/common';
import { ForbiddenException } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { APP_ROLES, type AppRole } from '../../roles';

import { RolesGuard, DEFAULT_REQUIRED_ROLES, ROLES_KEY } from '../roles.guard';

function ctx(roles: string[] | undefined): ExecutionContext {
  const req = { user: roles === undefined ? undefined : { roles } };
  return {
    getHandler: () => () => undefined,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

function guardWithRequired(required: AppRole[] | undefined): RolesGuard {
  const reflector = {
    getAllAndOverride: () => required,
  } as unknown as Reflector;
  return new RolesGuard(reflector);
}

describe('RolesGuard', () => {
  it('mantém a role padrão como "mjv-admin" por nome (independente da ordem de APP_ROLES)', () => {
    expect(DEFAULT_REQUIRED_ROLES).toContain('mjv-admin');
    // Não acoplado ao índice: garante que o padrão é o literal nomeado.
    expect(DEFAULT_REQUIRED_ROLES).toEqual(['mjv-admin']);
    // Sanidade: 'mjv-admin' continua sendo uma AppRole válida.
    expect(APP_ROLES).toContain('mjv-admin');
  });

  it('aplica "mjv-admin" como padrão quando não há @Roles e libera quem o possui', () => {
    const guard = guardWithRequired(undefined);
    expect(guard.canActivate(ctx(['mjv-admin']))).toBe(true);
  });

  it('nega com 403 quando não há @Roles e o usuário não tem "mjv-admin"', () => {
    const guard = guardWithRequired(undefined);
    expect(() => guard.canActivate(ctx(['mjv-member']))).toThrow(ForbiddenException);
  });

  it('OR-match: libera quando ao menos uma das roles exigidas está presente', () => {
    const guard = guardWithRequired(['mjv-admin', 'customer-admin']);
    expect(guard.canActivate(ctx(['mjv-member', 'customer-admin']))).toBe(true);
  });

  it('nega com 403 quando nenhuma das roles exigidas está presente', () => {
    const guard = guardWithRequired(['mjv-admin', 'customer-admin']);
    expect(() => guard.canActivate(ctx(['mjv-member']))).toThrow(ForbiddenException);
  });

  it('nega com 403 quando o usuário não tem roles', () => {
    const guard = guardWithRequired(['mjv-admin']);
    expect(() => guard.canActivate(ctx([]))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(ctx(undefined))).toThrow(ForbiddenException);
  });

  it('expõe ROLES_KEY estável para o decorator/reflector', () => {
    expect(ROLES_KEY).toBe('roles');
  });
});
