/**
 * Helpers puros e testáveis (sem Fastify) para validação e derivação de claims.
 */

/**
 * Claims relevantes para validação de cliente/roles.
 * Subconjunto de `AuthenticatedClaims` — mantido aqui para o helper ser puro.
 */
export interface ClientClaims {
  sub?: string;
  email?: string;
  aud?: string | string[];
  azp?: string;
  tenant_id?: string;
  name?: string;
  realm_access?: { roles: string[] };
  resource_access?: Record<string, { roles: string[] }>;
}

/**
 * Keycloak frequentemente NÃO coloca o client no `aud` (só em `azp`).
 * Retorna true se `azp === clientId` OU `aud` (string ou array) contém `clientId`.
 */
export function assertAzpOrAud(claims: ClientClaims, clientId: string): boolean {
  if (claims.azp === clientId) return true;
  const { aud } = claims;
  if (typeof aud === 'string') return aud === clientId;
  if (Array.isArray(aud)) return aud.includes(clientId);
  return false;
}

/**
 * União DEDUPLICADA das roles de `realm_access` (roles de realm) e
 * `resource_access[clientId]` (roles do client).
 */
export function extractNativeRoles(claims: ClientClaims, clientId: string): string[] {
  return [
    ...new Set([
      ...(claims.realm_access?.roles ?? []),
      ...(claims.resource_access?.[clientId]?.roles ?? []),
    ]),
  ];
}

/**
 * Valida o emissor do token contra uma allowlist de clients.
 * Retorna true se `azp` está na allowlist OU `aud` (string ou array) intersecta a allowlist.
 */
export function azpAllowed(claims: ClientClaims, allowlist: string[]): boolean {
  if (claims.azp !== undefined && allowlist.includes(claims.azp)) return true;
  const { aud } = claims;
  if (typeof aud === 'string') return allowlist.includes(aud);
  if (Array.isArray(aud)) return aud.some((a) => allowlist.includes(a));
  return false;
}

/**
 * Monta o issuer esperado do Keycloak: `${publicUrl ?? baseUrl}/realms/${realm}`
 * (sem barra final duplicada).
 */
export function resolveIssuer(
  publicUrl: string | undefined,
  baseUrl: string,
  realm: string
): string {
  return `${(publicUrl ?? baseUrl).replace(/\/$/, '')}/realms/${realm}`;
}

/**
 * Faz parse de uma allowlist em CSV: split por ',', trim e remove vazios.
 */
export function parseAllowlist(csv: string): string[] {
  return csv
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/**
 * Remove um base-path da URL crua (path + querystring), normalizando o que o
 * gateway vê quando está atrás de um stage/prefixo (ex.: ALB roteando `/api/*`
 * sem strip, ou API GW com stage `/prod`). Sem isso, `/api/auth/google` não
 * casaria os proxies (404) nem a isenção de `/auth` (vira 401 mascarado).
 *
 * - `basePath` vazio ⇒ no-op (comportamento padrão, sem deploy atrás de prefixo).
 * - aceita basePath com/sem barras nas pontas; só remove se a URL casar o prefixo
 *   como segmento completo (`/api/x`, `/api?x`, `/api`), nunca `/apixyz`.
 */
export function stripBasePath(url: string, basePath: string): string {
  if (!basePath) return url;
  // Trim manual e linear (O(n)) das barras nas pontas — evita o backtracking
  // super-linear de `/\/+$/` sobre entrada adversarial (Sonar typescript:S5852).
  let start = 0;
  while (start < basePath.length && basePath[start] === '/') start++;
  let end = basePath.length;
  while (end > start && basePath[end - 1] === '/') end--;
  const prefix = '/' + basePath.slice(start, end);
  if (prefix === '/') return url;
  if (url !== prefix && !url.startsWith(prefix + '/') && !url.startsWith(prefix + '?')) {
    return url;
  }
  const rest = url.slice(prefix.length);
  return rest.startsWith('/') ? rest : '/' + rest;
}

/**
 * Decide se uma URL é pública (isenta de JWT). Centraliza a regra antes
 * espalhada no hook e a torna testável.
 *
 * - `/health` e `/health/ready`: liveness/readiness, sempre abertos.
 * - `/auth` e `/auth/*`: o próprio api-auth emite tokens (login Google/local,
 *   refresh, logout) — não há JWT prévio neste momento.
 * - `/personas/grupos/stream`: SSE de grupos de personas (feature
 *   personas-grupos-sse-v2), autenticado por ticket de curta duração (query
 *   param `ticket`, validado no upstream api-personas), não por JWT — o
 *   `EventSource` nativo do browser não envia `Authorization`. Casa só o path
 *   exato (não `/personas/grupos/stream/ticket`, que É autenticado por JWT
 *   normal, pois é chamado via `fetch` comum).
 * - `/app/invitations/:token` e `/app/invitations/:token/accept`: aceite de
 *   convite. Quem abre o link AINDA NÃO TEM conta — exigir JWT aqui seria o
 *   mesmo deadlock de `/auth`. A autorização vem do próprio token, validado por
 *   igualdade de hash na api-app.
 *
 * Casa o segmento exato (`/auth` ou `/auth/...`), nunca `/authxyz` — mais
 * estrito que o antigo `startsWith('/auth')`. A querystring é ignorada.
 *
 * ⚠️ **O path que chega aqui INCLUI o prefixo do upstream** (`/app`, `/squad`,
 * `/personas`). O hook roda em `onRequest`, antes do handler, e o
 * `rewritePrefix` do `@fastify/http-proxy` só age ao encaminhar. A prova está em
 * produção: o `blockInternalPlugin` casa `/app/internal` e funciona. Escrever a
 * isenção sem o prefixo não casaria nada — e o sintoma seria um 401 que parece
 * token de convite inválido.
 */
export function isPublicPath(url: string): boolean {
  const path = url.split('?', 1)[0] ?? url;
  if (path === '/health' || path === '/health/ready') return true;
  if (path === '/personas/grupos/stream') return true;
  // SSE de gerar-direto (EventSource nativo): mesma regra do stream de grupos —
  // autenticado por ticket de uso único na query, validado no upstream. Casa só
  // o path exato (não `/personas/gerar-direto/ticket`, que É JWT via fetch).
  if (path === '/personas/gerar-direto/stream') return true;
  // SSE das sessões do squad (EventSource nativo): mesma regra — ticket de uso
  // único na query, validado no api-ai-squad. Casa SÓ `/squad/sessions/{id}/stream`
  // (o `id` é dinâmico), nunca `/squad/sessions/{id}/stream/ticket`, que É JWT via
  // fetch para emitir o ticket.
  if (/^\/squad\/sessions\/[^/]+\/stream$/.test(path)) return true;
  // Idem para a v2 do motor (`/squad/v2/*`, ver .specs/features/squad-endpoints-v2/):
  // mesmo mecanismo de ticket, prefixo diferente. Sem esta linha a v2 sobe e NÃO streama —
  // o gateway devolve 401 antes de a requisição chegar ao serviço, e o sintoma no front é
  // "não consegui autenticar o stream", que parece erro de ticket e é erro de rota.
  // Continua NÃO casando `/stream/ticket`, que é JWT normal via fetch.
  if (/^\/squad\/v2\/sessions\/[^/]+\/stream$/.test(path)) return true;
  // Idem para a sessão do api-ai-squad-v4 (`/squad/v1/session/{id}/stream`, spec
  // `api-ai-squad-v4-session-stream-cancel`): ticket de uso único validado no v4. Continua
  // NÃO casando `/stream/ticket` nem `/cancel`, que são JWT normal via fetch.
  if (/^\/squad\/v1\/session\/[^/]+\/stream$/.test(path)) return true;
  // Idem para o progresso do anexo da home (`/squad/v1/rag/attachments/{id}/events`, spec
  // `home-anexos-resumo-no-desafio`): ticket de uso único validado no squad. Continua NÃO
  // casando o upload (`/attachments`) nem `/events/ticket`, que são JWT normal.
  if (/^\/squad\/v1\/rag\/attachments\/[^/]+\/events$/.test(path)) return true;
  // Socket.IO (chat WebSocket): o token é passado via query param e validado
  // pelo WsJwtGuard no api-app — o gateway apenas proxeia o upgrade.
  if (path === '/socket.io' || path.startsWith('/socket.io/')) return true;
  // Aceite de convite: a pessoa que abre o link não tem conta, logo não tem JWT.
  // Casa SÓ os dois paths do fluxo público. `/app/admin/customers/:id/invitations`
  // e `/app/admin/organization/invitations` — que listam, reenviam e revogam —
  // continuam autenticados, e é por isso que a regra é ancorada em vez de um
  // `startsWith('/app/invitations')`.
  if (/^\/app\/invitations\/[^/]+$/.test(path)) return true;
  if (/^\/app\/invitations\/[^/]+\/accept$/.test(path)) return true;
  return path === '/auth' || path.startsWith('/auth/');
}

/**
 * Deriva os headers de contexto a partir dos claims do JWT.
 * - `x-app-roles`: CSV das roles em `resource_access[clientId].roles`; omitido se vazio.
 * - `x-tenant-id`: `tenant_id` do claim. **Omitido quando o claim não vem.**
 *
 * ⚠️ Não há fallback. Até 15/09/2026 havia: sem `tenant_id`, o gateway carimbava
 * `00000000-0000-0000-0000-000000000000`, um tenant que NÃO existe em
 * `public.tenants`. O efeito não era um erro — era pior: a requisição seguia
 * inteira (os serviços não validam o tenant contra a api-app) e só a publicação
 * de consumo LLM batia em 404 "Tenant não encontrado", que a publicação fail-open
 * engolia. Usuário via sucesso, ledger via nada. É o mesmo `or DEFAULT_DEV_TENANT_ID`
 * que o commit 7f6c6028 tirou da persistência de personas e que sobreviveu aqui.
 *
 * Tenant não se inventa: sem o claim, quem recusa é o `tenantContextPlugin`.
 */
export function deriveAuthHeaders(
  claims: ClientClaims,
  clientId: string
): { 'x-app-roles'?: string; 'x-tenant-id'?: string; 'x-user-name'?: string; 'x-user-sub'?: string; 'x-user-email'?: string } {
  const roles = extractNativeRoles(claims, clientId);
  const headers: { 'x-app-roles'?: string; 'x-tenant-id'?: string; 'x-user-name'?: string; 'x-user-sub'?: string; 'x-user-email'?: string } = {};
  if (claims.tenant_id) {
    headers['x-tenant-id'] = claims.tenant_id;
  }
  if (claims.sub) {
    headers['x-user-sub'] = claims.sub;
  }
  if (claims.email) {
    headers['x-user-email'] = claims.email;
  }
  if (roles.length > 0) {
    headers['x-app-roles'] = roles.join(',');
  }
  if (claims.name) {
    headers['x-user-name'] = claims.name;
  }
  return headers;
}
