# 029 — Summary

- `apps/api-gateway/src/app.ts`: rewritePrefix do SSE derivado do pathname do upstream.
- `apps/api-gateway/src/__tests__/proxy-app-upstream-com-path.spec.ts`: upstream-echo que só atende sob `/app`; reproduzia o 500 antes do fix.
- Gate: vitest 203/204 — a 1 falha (`app-plugins-mode.spec.ts › isenta /auth por path`) é PRÉ-EXISTENTE (falha igual com o `app.ts` de HEAD). `tsc --noEmit` limpo.
- Evidência: 189 `unhandled error` "source must be a relative path string" ≈ 191 GET `/app/documents/events` em 2h; nenhuma outra rota `/app` afetada.
- Fora do escopo, vistos nos logs do api-app no mesmo fluxo: `GET /workspaces/:id/documents` → TypeError `privateKey.key … Received undefined` (chave de assinatura ausente); `POST /uploads` → AccessDenied `s3:PutObject` do `AiraTaskRole`.
