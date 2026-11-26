import { Injectable, UnauthorizedException } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { env } from '../../config/env';

/**
 * Prova de origem: o gateway anexa `x-gateway-token` (segredo compartilhado) em
 * toda requisição proxy para `/app`, **sem condição** — inclusive nas rotas
 * `@Public()` (`api-gateway/src/app.ts:178-181`). Sem o header — ou com valor
 * divergente — a requisição não passou pelo gateway.
 *
 * Lança com mensagem genérica: não revela se o header faltou ou se divergiu, e
 * nunca ecoa o valor recebido.
 *
 * ⚠️ Esta é a ÚNICA comparação do segredo no `api-app`. O `GatewayContextGuard`
 * chama esta função em vez de repetir a checagem: dois lugares comparando o
 * mesmo segredo podem divergir numa refatoração, e o lado que ficasse para trás
 * seria justamente o que deixa passar.
 */
export function assertGatewayOrigin(headers: Record<string, string | undefined>): void {
  const gatewayToken = headers['x-gateway-token'];
  if (!gatewayToken || gatewayToken !== env.GATEWAY_APP_TOKEN) {
    throw new UnauthorizedException('Origem não confiável');
  }
}

/**
 * Guard de origem para rotas `@Public()`.
 *
 * ⚠️ **O problema que este guard resolve:** o `GatewayContextGuard` (global)
 * checa a origem DEPOIS do early-return de `isPublic`. Uma rota `@Public()` fica
 * portanto sem nenhuma prova de que a requisição veio do gateway — hoje isso não
 * incomoda porque as `@Public` existentes são de health, mas a rota de aceite de
 * convite **escreve usuário e senha** a partir de uma requisição sem sessão.
 *
 * Não valida tenant nem roles, de propósito: numa rota pública não existe
 * nenhum dos dois. A única pergunta que ele responde é "isto chegou pelo
 * gateway?".
 */
@Injectable()
export class GatewayOriginGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context
      .switchToHttp()
      .getRequest<{ headers: Record<string, string | undefined> }>();

    assertGatewayOrigin(req.headers);
    return true;
  }
}
