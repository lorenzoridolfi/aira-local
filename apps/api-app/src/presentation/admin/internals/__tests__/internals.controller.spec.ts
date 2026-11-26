import { Reflector } from '@nestjs/core';
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { describe, it, expect, vi } from 'vitest';
import { RolesGuard } from '../../../../common/guards/roles.guard';
import { InternalsController } from '../internals.controller';
import type { GetInternalUsageUseCase } from '../../../../application/internal-usage/get-internal-usage.usecase';
import type { GetInternalAuditUseCase } from '../../../../application/internal-audit/get-internal-audit.usecase';

// Autorização declarada no controller via o guard real + Reflector, sem subir o
// Nest inteiro. A role vem de req.user.roles (populado pelo GatewayContextGuard a
// partir de x-app-roles). Match em OR. /admin/internals é mjv-admin-only.
function ctx(roles: string[] | undefined, handler: unknown): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => InternalsController,
    switchToHttp: () => ({
      getRequest: () => (roles ? { user: { roles } } : {}),
    }),
  } as unknown as ExecutionContext;
}

describe('InternalsController — autorização (RolesGuard)', () => {
  const guard = new RolesGuard(new Reflector());

  it('permite mjv-admin', () => {
    expect(guard.canActivate(ctx(['mjv-admin'], InternalsController.prototype.usage))).toBe(true);
  });

  it('nega mjv-member (403)', () => {
    expect(() =>
      guard.canActivate(ctx(['mjv-member'], InternalsController.prototype.usage))
    ).toThrow(ForbiddenException);
  });

  it('nega quando não há req.user (sem roles) (403)', () => {
    expect(() => guard.canActivate(ctx(undefined, InternalsController.prototype.usage))).toThrow(
      ForbiddenException
    );
  });
});

const noopAudit = { execute: vi.fn() } as unknown as GetInternalAuditUseCase;

describe('InternalsController — usage', () => {
  it('delega ao use case e retorna o envelope { items }', async () => {
    const items = [
      { month: 'abr/2026', tokens: 1_240_000, costBrl: 248, personas: 23, interviews: 12 },
    ];
    const execute = vi.fn().mockResolvedValue({ items });
    const useCase = { execute } as unknown as GetInternalUsageUseCase;

    const result = await new InternalsController(useCase, noopAudit).usage();

    expect(execute).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ items });
  });
});

describe('InternalsController — auditEvents', () => {
  it('delega ao use case com page/limit padrão e retorna o envelope { items, total, page, limit }', async () => {
    const items = [
      { id: 'iau-1', timestamp: '2026-05-30T16:45:00.000Z', event: 'Acesso admin', actor: 'Bruno Lima (MJV)', severity: 'info' },
    ];
    const payload = { items, total: 1, page: 1, limit: 10 };
    const execute = vi.fn().mockResolvedValue(payload);
    const auditUseCase = { execute } as unknown as GetInternalAuditUseCase;
    const noopUsage = { execute: vi.fn() } as unknown as GetInternalUsageUseCase;

    const result = await new InternalsController(noopUsage, auditUseCase).auditEvents({});

    expect(execute).toHaveBeenCalledWith({ page: 1, limit: 10 });
    expect(result).toEqual(payload);
  });

  it('repassa page e limit fornecidos', async () => {
    const execute = vi.fn().mockResolvedValue({ items: [], total: 0, page: 2, limit: 10 });
    const auditUseCase = { execute } as unknown as GetInternalAuditUseCase;
    const noopUsage = { execute: vi.fn() } as unknown as GetInternalUsageUseCase;

    await new InternalsController(noopUsage, auditUseCase).auditEvents({ page: '2', limit: '10' });

    expect(execute).toHaveBeenCalledWith({ page: 2, limit: 10 });
  });
});
