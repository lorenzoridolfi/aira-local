import { Injectable } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { parseRolesHeader } from './gateway-context.guard';
import { resolveTenantScope } from '../tenant-scope';

interface RequisicaoComEscopo {
  headers: Record<string, string | undefined>;
  user?: { roles?: readonly string[] };
  tenantScope?: string;
}

/**
 * Guard de CONTEXTO (não de autorização): resolve qual tenant a requisição deve
 * ler/escrever e grava em `req.tenantScope`. Devolve sempre `true` — quem nega
 * acesso é o `RolesGuard`.
 *
 * Não é global: aplicado só aos controllers que aceitam a troca de cliente do
 * `mjv-admin` (workspaces, workspace-documents, uploads e chat). O `GatewayContextGuard`
 * é que roda em tudo, prova a origem pelo `x-gateway-token` e popula `req.user`.
 *
 * Sem I/O: a regra de quem pode trocar de cliente é a função pura
 * `resolveTenantScope`. Aqui só se lê a requisição.
 *
 * As roles saem de `req.user.roles` (populado pelo `GatewayContextGuard`), com
 * fallback pro `x-app-roles` — em rota `@Public` aquele guard sai antes de
 * popular o `req.user`, e sem o fallback um `mjv-admin` perderia a troca.
 */
@Injectable()
export class CustomerScopeGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<RequisicaoComEscopo>();

    const escopo = resolveTenantScope({
      roles: req.user?.roles ?? parseRolesHeader(req.headers['x-app-roles']),
      tenantId: req.headers['x-tenant-id'] ?? '',
      customerId: req.headers['x-customer-id'],
    });

    // Sem `x-tenant-id` (e sem customer honrado) não há escopo algum: deixa o
    // `req.tenantScope` ausente em vez de gravar string vazia, que passaria por
    // um filtro válido lá na frente.
    if (escopo) {
      req.tenantScope = escopo;
    }

    return true;
  }
}
