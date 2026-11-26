import { Injectable, UnauthorizedException } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../public.decorator';
import { assertGatewayOrigin } from './gateway-origin.guard';

/**
 * Faz parse do header `x-app-roles` (CSV propagado pelo api-gateway): split por
 * vírgula, trim, remove vazios e deduplica. Header ausente → `[]`.
 */
export function parseRolesHeader(csv: string | undefined): string[] {
  if (!csv) return [];
  return [
    ...new Set(
      csv
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0)
    ),
  ];
}

/**
 * Guard global de contexto: o `api-app` NÃO valida JWT — confia no contexto que
 * o `api-gateway` propaga após autenticar (o gateway deleta headers forjados pelo
 * cliente e re-deriva do token, ver `tenant-context.ts` no gateway).
 *
 * Em rota não-`@Public`: exige `x-tenant-id` (senão 401) e popula `req.user` com
 * as roles de `x-app-roles`. A autorização por role acontece no `RolesGuard`.
 */
@Injectable()
export class GatewayContextGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const req = context
      .switchToHttp()
      .getRequest<{ headers: Record<string, string | undefined>; user?: unknown }>();

    // Prova de origem: sem ela os headers de contexto abaixo seriam forjáveis
    // pelo cliente. A comparação vive no `gateway-origin.guard` — as rotas
    // `@Public()`, que dão early-return acima, usam o mesmo código pelo
    // `GatewayOriginGuard`.
    assertGatewayOrigin(req.headers);

    const tenantId = req.headers['x-tenant-id'];
    if (!tenantId) {
      throw new UnauthorizedException('Contexto de tenant ausente');
    }

    const userName = req.headers['x-user-name'];
    req.user = {
      roles: parseRolesHeader(req.headers['x-app-roles']),
      tenantId,
      ...(userName ? { name: userName } : {}),
    };

    return true;
  }
}
