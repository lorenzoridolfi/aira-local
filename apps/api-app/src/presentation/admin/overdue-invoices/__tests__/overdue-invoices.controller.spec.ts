import { Reflector } from '@nestjs/core';
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { describe, it, expect, vi } from 'vitest';
import { RolesGuard } from '../../../../common/guards/roles.guard';
import { OverdueInvoicesController } from '../overdue-invoices.controller';
import { ValidationError } from '../../../../domain/errors';
import type { ListOverdueInvoicesUseCase } from '../../../../application/overdue-invoice/list-overdue-invoices.usecase';

// Autorização declarada no controller via o guard real + Reflector, sem subir o
// Nest inteiro. A role vem de req.user.roles (populado pelo GatewayContextGuard a
// partir de x-app-roles). Match em OR. /admin/overdue-invoices é mjv-admin-only.
function ctx(roles: string[] | undefined, handler: unknown): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => OverdueInvoicesController,
    switchToHttp: () => ({
      getRequest: () => (roles ? { user: { roles } } : {}),
    }),
  } as unknown as ExecutionContext;
}

describe('OverdueInvoicesController — autorização (RolesGuard)', () => {
  const guard = new RolesGuard(new Reflector());

  it('permite mjv-admin', () => {
    expect(guard.canActivate(ctx(['mjv-admin'], OverdueInvoicesController.prototype.list))).toBe(true);
  });

  it('nega mjv-member (403)', () => {
    expect(() =>
      guard.canActivate(ctx(['mjv-member'], OverdueInvoicesController.prototype.list)),
    ).toThrow(ForbiddenException);
  });

  it('nega customer-member (403)', () => {
    expect(() =>
      guard.canActivate(ctx(['customer-member'], OverdueInvoicesController.prototype.list)),
    ).toThrow(ForbiddenException);
  });

  it('nega quando não há req.user (sem roles) (403)', () => {
    expect(() =>
      guard.canActivate(ctx(undefined, OverdueInvoicesController.prototype.list)),
    ).toThrow(ForbiddenException);
  });
});

describe('OverdueInvoicesController — validação de query', () => {
  function make() {
    const execute = vi.fn().mockResolvedValue({ data: [], total: 0, page: 1, limit: 10 });
    const useCase = { execute } as unknown as ListOverdueInvoicesUseCase;
    return { controller: new OverdueInvoicesController(useCase), execute };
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
