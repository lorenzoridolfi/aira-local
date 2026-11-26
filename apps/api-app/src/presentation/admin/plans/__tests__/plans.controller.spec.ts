import { Reflector } from '@nestjs/core';
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { RolesGuard } from '../../../../common/guards/roles.guard';
import { PlansController } from '../plans.controller';

// Verifica a autorização declarada no controller via o guard real + Reflector,
// sem subir o Nest inteiro. Pós matriz RBAC (ARP-03): /admin/plans é restrito a
// mjv-admin em TODOS os métodos (incl. a busca) — mjv-member não tem mais acesso.
//
// A role vem de req.user.roles (populado pelo GatewayContextGuard a partir de
// x-app-roles). O match é em OR — basta uma role exigida estar presente.
function ctx(roles: string[] | undefined, handler: unknown): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => PlansController,
    switchToHttp: () => ({
      getRequest: () => (roles ? { user: { roles } } : {}),
    }),
  } as unknown as ExecutionContext;
}

describe('PlansController — autorização (RolesGuard)', () => {
  const guard = new RolesGuard(new Reflector());

  it('GET (busca): nega mjv-member — agora restrito a mjv-admin (ARP-03)', () => {
    expect(() => guard.canActivate(ctx(['mjv-member'], PlansController.prototype.list))).toThrow(
      ForbiddenException,
    );
  });

  it('GET (busca): permite mjv-admin', () => {
    expect(guard.canActivate(ctx(['mjv-admin'], PlansController.prototype.list))).toBe(true);
  });

  it('GET (busca): permite quando o token traz outras roles além de uma exigida (OR-match)', () => {
    expect(
      guard.canActivate(ctx(['customer-member', 'mjv-admin'], PlansController.prototype.list)),
    ).toBe(true);
  });

  it('POST (criar): nega mjv-member — segue exigindo mjv-admin', () => {
    expect(() => guard.canActivate(ctx(['mjv-member'], PlansController.prototype.create))).toThrow(
      ForbiddenException,
    );
  });

  it('POST (criar): permite mjv-admin', () => {
    expect(guard.canActivate(ctx(['mjv-admin'], PlansController.prototype.create))).toBe(true);
  });

  it('nega (403) quando o token não traz nenhuma role exigida', () => {
    expect(() =>
      guard.canActivate(ctx(['customer-member'], PlansController.prototype.list)),
    ).toThrow(ForbiddenException);
  });

  it('nega (403) quando não há req.user (token sem roles)', () => {
    expect(() => guard.canActivate(ctx(undefined, PlansController.prototype.list))).toThrow(
      ForbiddenException,
    );
  });

  // FT-03 (spec `ferramentas-so-no-tenant`): a rota de preview de revogação
  // (`POST /admin/plans/:id/impact`) saiu junto com as ferramentas do plano.
  it('POST :id/impact não existe mais', () => {
    expect('impact' in PlansController.prototype).toBe(false);
  });

  it('PATCH (editar): nega mjv-member', () => {
    expect(() => guard.canActivate(ctx(['mjv-member'], PlansController.prototype.update))).toThrow(
      ForbiddenException,
    );
  });

  it('PATCH (editar): permite mjv-admin', () => {
    expect(guard.canActivate(ctx(['mjv-admin'], PlansController.prototype.update))).toBe(true);
  });

  it('ignora roles vazias/espaços e ainda casa a role válida', () => {
    expect(guard.canActivate(ctx([' ', '', 'mjv-admin'], PlansController.prototype.list))).toBe(
      true,
    );
  });
});
