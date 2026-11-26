import type { ExecutionContext } from '@nestjs/common';
import { UnauthorizedException } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';

import { GatewayContextGuard, parseRolesHeader } from '../gateway-context.guard';
import { env } from '../../../config/env';

// Token de origem válido (igual ao que o gateway anexa). Lido do env p/ não
// hardcodar o default em dois lugares.
const GW = env.GATEWAY_APP_TOKEN;

interface ReqLike {
  headers: Record<string, string | undefined>;
  user?: unknown;
}

function ctx(headers: Record<string, string | undefined>): { context: ExecutionContext; req: ReqLike } {
  const req: ReqLike = { headers };
  const context = {
    getHandler: () => () => undefined,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
  return { context, req };
}

function guard(isPublic: boolean): GatewayContextGuard {
  const reflector = {
    getAllAndOverride: () => isPublic,
  } as unknown as Reflector;
  return new GatewayContextGuard(reflector);
}

describe('parseRolesHeader', () => {
  it('faz split de CSV em array de roles', () => {
    expect(parseRolesHeader('mjv-admin,mjv-member')).toEqual(['mjv-admin', 'mjv-member']);
  });

  it('retorna [] para header ausente ou vazio', () => {
    expect(parseRolesHeader(undefined)).toEqual([]);
    expect(parseRolesHeader('')).toEqual([]);
    expect(parseRolesHeader('   ')).toEqual([]);
    expect(parseRolesHeader(',, ,')).toEqual([]);
  });

  it('faz trim e remove vazios', () => {
    expect(parseRolesHeader(' mjv-admin , , customer-admin ')).toEqual([
      'mjv-admin',
      'customer-admin',
    ]);
  });

  it('deduplica roles repetidas', () => {
    expect(parseRolesHeader('mjv-admin,mjv-admin,mjv-member')).toEqual([
      'mjv-admin',
      'mjv-member',
    ]);
  });
});

describe('GatewayContextGuard', () => {
  it('rota @Public: libera sem exigir token/tenant/roles', () => {
    const { context } = ctx({});
    expect(guard(true).canActivate(context)).toBe(true);
  });

  it('rota protegida sem x-gateway-token: lança 401 (origem não confiável)', () => {
    const { context } = ctx({ 'x-tenant-id': 't1', 'x-app-roles': 'mjv-admin' });
    expect(() => guard(false).canActivate(context)).toThrow(UnauthorizedException);
  });

  it('rota protegida com x-gateway-token inválido: lança 401', () => {
    const { context } = ctx({ 'x-gateway-token': 'errado', 'x-tenant-id': 't1' });
    expect(() => guard(false).canActivate(context)).toThrow(UnauthorizedException);
  });

  it('rota protegida com token válido mas sem x-tenant-id: lança 401', () => {
    const { context } = ctx({ 'x-gateway-token': GW, 'x-app-roles': 'mjv-admin' });
    expect(() => guard(false).canActivate(context)).toThrow(UnauthorizedException);
  });

  it('rota protegida com token + tenant: popula req.user.roles a partir de x-app-roles', () => {
    const { context, req } = ctx({ 'x-gateway-token': GW, 'x-tenant-id': 't1', 'x-app-roles': 'mjv-admin,customer-admin' });
    expect(guard(false).canActivate(context)).toBe(true);
    expect(req.user).toEqual({ roles: ['mjv-admin', 'customer-admin'], tenantId: 't1' });
  });

  it('rota protegida com token + tenant mas sem x-app-roles: roles = []', () => {
    const { context, req } = ctx({ 'x-gateway-token': GW, 'x-tenant-id': 't1' });
    expect(guard(false).canActivate(context)).toBe(true);
    expect(req.user).toEqual({ roles: [], tenantId: 't1' });
  });

  it('popula req.user.name a partir de x-user-name quando presente', () => {
    const { context, req } = ctx({ 'x-gateway-token': GW, 'x-tenant-id': 't1', 'x-app-roles': 'mjv-admin', 'x-user-name': 'Ana Silva' });
    expect(guard(false).canActivate(context)).toBe(true);
    expect((req.user as { name?: string }).name).toBe('Ana Silva');
  });

  it('omite req.user.name quando x-user-name está ausente', () => {
    const { context, req } = ctx({ 'x-gateway-token': GW, 'x-tenant-id': 't1', 'x-app-roles': 'mjv-admin' });
    expect(guard(false).canActivate(context)).toBe(true);
    expect((req.user as { name?: string }).name).toBeUndefined();
  });
});
