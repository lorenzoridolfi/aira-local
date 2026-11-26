import { Reflector } from '@nestjs/core';
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { describe, it, expect, vi } from 'vitest';
import { RolesGuard } from '../../../../common/guards/roles.guard';
import { SystemErrorsController } from '../system-errors.controller';
import { ValidationError } from '../../../../domain/errors';
import type { ListSystemErrorsUseCase } from '../../../../application/system-error/list-system-errors.usecase';

// Autorização declarada no controller via o guard real + Reflector, sem subir o
// Nest inteiro. A role vem de req.user.roles (populado pelo GatewayContextGuard a
// partir de x-app-roles). Match em OR. /admin/system-errors é mjv-admin-only.
function ctx(roles: string[] | undefined, handler: unknown): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => SystemErrorsController,
    switchToHttp: () => ({
      getRequest: () => (roles ? { user: { roles } } : {}),
    }),
  } as unknown as ExecutionContext;
}

describe('SystemErrorsController — autorização (RolesGuard)', () => {
  const guard = new RolesGuard(new Reflector());

  it('permite mjv-admin', () => {
    expect(guard.canActivate(ctx(['mjv-admin'], SystemErrorsController.prototype.list))).toBe(true);
  });

  it('nega mjv-member (403)', () => {
    expect(() =>
      guard.canActivate(ctx(['mjv-member'], SystemErrorsController.prototype.list)),
    ).toThrow(ForbiddenException);
  });

  it('nega customer-member (403)', () => {
    expect(() =>
      guard.canActivate(ctx(['customer-member'], SystemErrorsController.prototype.list)),
    ).toThrow(ForbiddenException);
  });

  it('nega quando não há req.user (sem roles) (403)', () => {
    expect(() =>
      guard.canActivate(ctx(undefined, SystemErrorsController.prototype.list)),
    ).toThrow(ForbiddenException);
  });
});

describe('SystemErrorsController — validação de query', () => {
  function make() {
    const execute = vi.fn().mockResolvedValue({ data: [], total: 0, page: 1, limit: 10 });
    const useCase = { execute } as unknown as ListSystemErrorsUseCase;
    return { controller: new SystemErrorsController(useCase), execute };
  }

  it('query válida chama execute com os params parseados', async () => {
    const { controller, execute } = make();
    await controller.list({ page: '2', limit: '5' });
    expect(execute).toHaveBeenCalledWith({ page: 2, limit: 5 });
  });

  it('aplica defaults quando a query é vazia', async () => {
    const { controller, execute } = make();
    await controller.list({});
    expect(execute).toHaveBeenCalledWith({ page: 1, limit: 10 });
  });

  it('page inválida lança ValidationError', async () => {
    const { controller } = make();
    await expect(controller.list({ page: '0' })).rejects.toBeInstanceOf(ValidationError);
  });

  it('limit > 100 lança ValidationError', async () => {
    const { controller } = make();
    await expect(controller.list({ limit: '101' })).rejects.toBeInstanceOf(ValidationError);
  });
});
