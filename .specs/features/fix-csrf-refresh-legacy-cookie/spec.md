# Fix: CSRF_INVALID no /auth/refresh (cookies host-only legados)

## Contexto / Causa raiz

Ambiente afetado: conta AIRA-DEV (546494700342), gateway `aira-plataform-gateway.mjvmobile.com.br` (ALB), SPA em `aira-plataform.mjvmobile.com.br` (CloudFront → S3 `frontend-aira-plataform-dev`). **Subdomínios diferentes** de `mjvmobile.com.br`.

O `/auth/refresh` usa double-submit CSRF (`CsrfGuard`): header `X-CSRF-Token` (lido pelo SPA via `document.cookie`) deve ser igual ao cookie `aira_csrf` que chega ao servidor. `CSRF_INVALID` só ocorre quando **ambos presentes mas com valores diferentes** (cookie ausente daria "CSRF token ausente"). Guard verificado correto ao vivo (probe cookie==header passou).

Em **2026-06-17 23:56** o secret `dev/aira/app` mudou `COOKIE_DOMAIN` de inexistente (cookie **host-only**) para `mjvmobile.com.br` (**domain-scoped**). Usuários que logaram antes mantêm um `aira_csrf` host-only órfão no host do gateway. Ao relogar recebem também o domain-scoped → **dois cookies `aira_csrf`**:

- O SPA (outro subdomínio) só enxerga o domain-scoped → ecoa esse valor no header.
- O navegador envia os dois ao gateway; o `cookie-parser` fica com a 1ª ocorrência = host-only.
- header (domain) ≠ cookie lido (host-only) → **CSRF_INVALID**.

Sem auto-recuperação: relogar gera novo domain-scoped, mas nada remove o host-only legado.

## Requisitos

- **R1** — Em toda resposta de autenticação que seta cookies (login local, Google, refresh) e no logout, quando `COOKIE_DOMAIN` estiver configurado, o servidor deve **expirar as variantes host-only** (sem atributo `domain`) de `aira_csrf` e `aira_rt`, cobrindo o path atual e o path legado `/auth`.
- **R2** — Como `POST /auth/google` e `/auth/login` **não** passam pelo `CsrfGuard`, um usuário travado se auto-recupera ao relogar: a resposta purga o host-only e o próximo `/auth/refresh` passa a bater.
- **R3** — Em modo `COOKIE_DOMAIN` vazio (dev/local, onde os cookies reais SÃO host-only), a expulsão **não** deve rodar (não apagar cookies legítimos).
- **R4** — Não alterar o `CsrfGuard` (está correto). Sem logar valores de token.

## Fora de escopo

- Mudança de config no secret (já está correta).
- Remediação remota de cookies de browser (impossível; recuperação se dá no próximo login).

## Verificação

- Testes vitest em `auth.controller.spec.ts`: com `COOKIE_DOMAIN` setado, login/refresh/logout chamam `clearCookie` para `aira_csrf`/`aira_rt` host-only; com `COOKIE_DOMAIN` vazio, comportamento atual preservado.
- `pnpm --filter api-auth test` e `typecheck` verdes.
