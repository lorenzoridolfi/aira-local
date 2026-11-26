# Sessão longa para a conta de demo (access token de 1 dia) — especificação

## Problem Statement

O access token tem TTL **global** de 15 min: `ACCESS_TOKEN_TTL`
(`apps/api-auth/src/config/env.ts:44`, default `900`) é lido pelos três use cases
de emissão e repassado ao `JwtTokenService.signAccessToken`
(`jwt-token.service.ts:70`) — um número para todos. Para o totem da Febraban Tech,
a conta `demo@febraban2026.com.br` precisa de token válido por 1 dia.

Escolha explícita do usuário: **um `if` com o e-mail hardcoded**, sem env, sem
allowlist, sem coluna no banco. É uma conta de demo, um evento, uma data.

## Goals

- [x] `demo@febraban2026.com.br` recebe access token com TTL de 86400s
- [x] O TTL longo vale no login **e** no refresh
- [x] Qualquer outro e-mail continua em 900s, sem alteração de comportamento

## Out of Scope

| Item | Motivo |
| --- | --- |
| Env / allowlist / flag no banco | Decisão do usuário: `if` simples. Trocar o e-mail ou remover a exceção exige deploy — aceito. |
| Aumentar o `ACCESS_TOKEN_TTL` global | O gateway valida o JWT offline (`api-gateway/src/plugins/auth.ts:47`, PEM estática, sem introspection): 24h para todos faria a desativação de qualquer usuário levar até 1 dia para surtir efeito. |
| Revogação do access token | A plataforma nunca teve; o access só expira. Ver Risco. |
| Renovação proativa no front | Ortogonal; segue como Todo no `STATE.md`. |

---

## Solução

```
infrastructure/token/jwt-token.service.ts
+ const DEMO_EMAIL = 'demo@febraban2026.com.br'
+ const DEMO_ACCESS_TOKEN_TTL = 86400
+ export function accessTokenTtlFor(email: string, defaultTtl: number): number
  signAccessToken → expiresIn: accessTokenTtlFor(claims.email, this.config.accessTokenTtl)

application/auth/{login-local,login-google,refresh-token}.usecase.ts
- expiresIn: env.ACCESS_TOKEN_TTL
+ expiresIn: accessTokenTtlFor(user.email, env.ACCESS_TOKEN_TTL)
```

Quatro arquivos, nenhum novo. O helper recebe o TTL default como parâmetro (em
vez de ler `env` por dentro) porque o `JwtTokenService` é construído com
`JwtTokenConfig` injetável justamente para ser testável sem env real
(`jwt-token.service.ts:58`) — ler `env` no helper furaria isso.

**Duas decisões:**

- **`claims.email` / `user.email`, nunca o e-mail do corpo da requisição.** O
  controller só faz `trim()` no login, sem `lowercase`; casar contra a entrada
  crua deixaria `Demo@...` de fora. A comparação é `trim().toLowerCase()`.
- **`expires_in` da resposta acompanha o TTL efetivo.** Se só o JWT mudasse, o
  corpo diria 900 para um token de 86400 — contrato mentindo para qualquer
  consumidor futuro que agende renovação por esse campo.

---

## Acceptance Criteria

1. WHEN `demo@febraban2026.com.br` faz login (local ou Google) THEN o access
   token SHALL ter `exp - iat = 86400` e a resposta SHALL trazer
   `expires_in: 86400`
2. WHEN esse usuário chama `POST /auth/refresh` THEN o TTL longo SHALL ser
   reaplicado — o refresh não rebaixa a sessão para 15 min (todo boot de página
   chama `/auth/refresh`, `apps/web/src/providers/AuthProvider.tsx:320`)
3. WHEN o e-mail é qualquer outro THEN o TTL SHALL ser `ACCESS_TOKEN_TTL` (900),
   e os specs existentes que travam `expiresIn: 900` SHALL passar sem alteração
4. WHEN o e-mail vem com caixa diferente ou espaços em volta THEN a comparação
   SHALL casar (`trim().toLowerCase()`)

**Testes (implementados):** `describe('accessTokenTtlFor')` em
`jwt-token.service.spec.ts` (e-mail do demo, outro e-mail, domínio parecido,
caixa/espaços), um caso de assinatura afirmando `exp - iat = 86400`, e um caso em
`refresh-token.usecase.spec.ts` afirmando `expiresIn: 86400` no refresh — o AC 2
é o mais fácil de regredir. Suíte da api-auth: **180 → 185 testes (5 novos), 22
arquivos, todos verdes**, sem alterar nenhuma expectativa existente de `expiresIn: 900`.
`tsc --noEmit` limpo.

---

## Risco aceito

Com TTL de 1 dia, o access token do demo é **irrevogável na prática**: desativar
o usuário ou fazer logout revoga a família de refresh
(`refresh-token.usecase.ts:67`), mas o token já emitido segue aceito pelo gateway
até o `exp`. Aceitável para uma conta de demo dedicada — e é exatamente o motivo
de não subir o TTL global.

## Nota de contexto

Confirmado com o usuário que **não há sintoma observado** — é preventivo. Hoje a
sessão do demo já deveria durar o dia todo: o cookie `aira_rt` vale 7 dias
(`env.ts:45`) e um 401 por access expirado dispara refresh + replay transparentes
(`apps/web/src/lib/api.ts:118`). A entrega remove a dependência desse caminho
durante a demo (ex.: `EventSource` aberto por horas em
`aira-squad/lib/squad-engine.ts:844`), não conserta uma quebra conhecida.

## Success Criteria

- [x] Login do demo → token com `exp - iat = 86400`; `/auth/refresh` mantém
- [x] Outro usuário → 900s, suíte da api-auth verde
- [x] Remover a exceção = apagar duas constantes e um `if`
