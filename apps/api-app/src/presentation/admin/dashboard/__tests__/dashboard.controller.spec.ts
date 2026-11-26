import { Reflector } from '@nestjs/core';
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { describe, it, expect, vi } from 'vitest';
import { RolesGuard } from '../../../../common/guards/roles.guard';
import { DashboardController } from '../dashboard.controller';
import type { GetDashboardOverviewUseCase } from '../../../../application/dashboard/get-dashboard-overview.usecase';
import type { DashboardOverview } from '../../../../domain/dashboard/dashboard-overview';

// Autorização declarada no controller via o guard real + Reflector, sem subir o
// Nest inteiro. A role vem de req.user.roles (populado pelo GatewayContextGuard a
// partir de x-app-roles). Match em OR. /admin/dashboard é mjv-admin-only.
function ctx(roles: string[] | undefined, handler: unknown): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => DashboardController,
    switchToHttp: () => ({
      getRequest: () => (roles ? { user: { roles } } : {}),
    }),
  } as unknown as ExecutionContext;
}

describe('DashboardController — autorização (RolesGuard)', () => {
  const guard = new RolesGuard(new Reflector());

  it('permite mjv-admin', () => {
    expect(guard.canActivate(ctx(['mjv-admin'], DashboardController.prototype.overview))).toBe(true);
  });

  it('nega mjv-member (403)', () => {
    expect(() =>
      guard.canActivate(ctx(['mjv-member'], DashboardController.prototype.overview)),
    ).toThrow(ForbiddenException);
  });

  it('nega customer-member (403)', () => {
    expect(() =>
      guard.canActivate(ctx(['customer-member'], DashboardController.prototype.overview)),
    ).toThrow(ForbiddenException);
  });

  it('nega quando não há req.user (sem roles) (403)', () => {
    expect(() =>
      guard.canActivate(ctx(undefined, DashboardController.prototype.overview)),
    ).toThrow(ForbiddenException);
  });
});

describe('DashboardController — agregado', () => {
  const overview: DashboardOverview = {
    kpis: {
      activeClients: 2,
      trialClients: 1,
      pausedClients: 1,
      mrrBrl: 64_200,
      mrrChangePct: 12,
      aiCostBrl: 21_680,
      aiCostPctOfMrr: 33.8,
      marginBrl: 42_520,
      marginPct: 66.2,
    },
    mrrSeries: [{ month: 'mai/2025', value: 24_000 }],
    aiCostSeries: [{ date: '2026-04-01', value: 612 }],
    infraCostSeries: [{ month: 'nov/2025', actual: 7_800 }],
  };

  function make() {
    const execute = vi.fn().mockResolvedValue(overview);
    const useCase = { execute } as unknown as GetDashboardOverviewUseCase;
    return { controller: new DashboardController(useCase), execute };
  }

  it('retorna o agregado do use case (kpis + 3 séries)', async () => {
    const { controller, execute } = make();
    const result = await controller.overview();
    expect(execute).toHaveBeenCalledOnce();
    expect(result).toBe(overview);
    expect(Object.keys(result)).toEqual(['kpis', 'mrrSeries', 'aiCostSeries', 'infraCostSeries']);
  });
});
