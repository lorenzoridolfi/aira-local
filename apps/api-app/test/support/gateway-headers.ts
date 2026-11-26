import { env } from '../../src/config/env';

/**
 * Headers de contexto que o `api-gateway` propaga para o `api-app`.
 *
 * POR QUE ESTE MÓDULO EXISTE: o `GatewayContextGuard` (registrado como `APP_GUARD`
 * global) exige `x-gateway-token` em toda rota não-`@Public` — é a prova de origem
 * que impede um cliente de forjar `x-tenant-id` / `x-app-roles` batendo direto no
 * serviço. A suíte foi escrita antes dessa proteção e mandava só tenant + roles,
 * o que fazia 44 testes e2e e 16 de integração receberem 401 onde esperavam
 * 200/403. Concentrar o header aqui evita que o próximo spec nasça quebrado.
 *
 * ⚠️ O valor NUNCA é literal: vem de `env.GATEWAY_APP_TOKEN`, a mesma fonte que o
 * guard compara. Um literal aqui passaria a divergir em silêncio no dia em que o
 * `.env.test` definisse o token.
 */
export const GATEWAY_TOKEN_HEADER = 'x-gateway-token';
export const TENANT_HEADER = 'x-tenant-id';
export const ROLES_HEADER = 'x-app-roles';

/** Interface mínima de uma request do supertest — evita acoplar o helper ao tipo do pacote. */
interface Settable<T> {
  set(field: string, value: string): T;
}

/**
 * Anexa a prova de origem do gateway a uma request do supertest.
 *
 * ```ts
 * const res = await withGateway(request(app.getHttpServer()).get('/workspaces'))
 *   .set(TENANT_HEADER, TENANT_ID)
 *   .set(ROLES_HEADER, 'customer-member');
 * ```
 *
 * Testes que verificam a **ausência** da prova de origem não devem usar este
 * helper — é justamente o caso que deve continuar respondendo 401.
 */
export function withGateway<T extends Settable<T>>(req: T): T {
  return req.set(GATEWAY_TOKEN_HEADER, env.GATEWAY_APP_TOKEN);
}

/** Mesma prova de origem em forma de objeto, para quem monta headers em lote. */
export function gatewayHeaders(): Record<string, string> {
  return { [GATEWAY_TOKEN_HEADER]: env.GATEWAY_APP_TOKEN };
}
