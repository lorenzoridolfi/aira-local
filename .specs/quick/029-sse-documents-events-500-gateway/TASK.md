# 029 — SSE `/app/documents/events` devolve 500 em dev

**Sintoma:** `GET https://aira-plataform-gateway.mjvmobile.com.br/api/app/documents/events?workspaceId=…` → 500, com o front reconectando a cada 2s.

**Causa (logs do gateway, 29/09):** `source must be a relative path string` em `@fastify/reply-from` `buildURL`.
Em dev o `API_APP_URL` do secret é `https://aira-plataform-gateway.mjvmobile.com.br/app` (com path; o ALB encaminha `/app/*` ao api-app).
O proxy dedicado do SSE reescrevia para `/documents/events` → `https://…/documents/events`, fora do upstream `…/app/` → a lib recusa.
O proxy `/app` genérico escapa porque `rewritePrefix: ''` é falsy e o http-proxy usa o pathname do upstream.

**Correção:** `rewritePrefix` do SSE = `<pathname do API_APP_URL>/documents/events` (`/app/documents/events` em dev, `/documents/events` local).

**Done when:** `proxy-app-upstream-com-path.spec.ts` verde (vermelho antes: 500).
