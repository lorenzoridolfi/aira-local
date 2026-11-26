# Gateway — Log de origem das URLs dos upstreams Specification

## Problem Statement

No boot da api-gateway o `loadSecretIntoEnv()` busca o AWS Secrets Manager, mas a injeção é **env-first**: `process.env[key]` só é populado quando ainda está `undefined` (`secret-loader.ts:89`). Como o ambiente de execução (task def/ECS, configMap/env do deployment) já injeta `API_AUTH_URL`, `API_APP_URL` e `API_PERSONAS_URL`, os valores correspondentes do secret são **ignorados** (`skippedCount`) — o gateway roteia usando a env, não o secret. Hoje não existe nenhum log que mostre **qual URL foi efetivamente resolvida para cada upstream nem de onde ela veio**, dificultando o diagnóstico no CloudWatch.

## Goals

- [ ] Tornar visível no CloudWatch, em todo boot, a URL efetiva de cada upstream (`API_AUTH_URL`, `API_APP_URL`, `API_PERSONAS_URL`) e sua origem (`secret` | `environment` | `default`).
- [ ] Confirmar/observar o comportamento env-first sem alterá-lo (zero mudança de roteamento).
- [ ] Manter os logs estruturados em JSON (pino), consumíveis pelo Fluent Bit → CloudWatch.

## Out of Scope

| Feature | Reason |
| ------- | ------ |
| Inverter a precedência (secret sobrescreve env) | Decisão do usuário: só observabilidade; mudaria roteamento e arrisca regressão em ECS |
| Warn de divergência secret≠env | Não solicitado nesta iteração (env-first mantido) |
| Mudanças em `infra/`, CDK ou manifestos k8s | Restrição explícita: NÃO considerar infra/CDK; fix só no código da app |
| Logar demais chaves do secret (JWT keys, client secret, etc.) | Sensível — apenas as 3 URLs de upstream são logadas |
| Refresh/rotação do secret em runtime | Loader roda uma vez no boot; fora de escopo |

---

## User Stories

### P1: Log da origem das URLs dos upstreams no boot ⭐ MVP

**User Story**: Como operador/dev da plataforma, quero ver no CloudWatch, a cada inicialização do gateway, a URL resolvida de cada upstream e de onde ela veio, para diagnosticar rapidamente quando o roteamento usa a env do ambiente em vez do Secrets Manager.

**Why P1**: É a entrega pedida — dar visibilidade da origem efetiva das URLs sem alterar comportamento.

**Acceptance Criteria**:

1. WHEN o gateway inicializa THEN o sistema SHALL emitir, após o carregamento do secret, um log estruturado (info) com as 3 URLs resolvidas: `API_AUTH_URL`, `API_APP_URL`, `API_PERSONAS_URL`.
2. WHEN uma URL é resolvida THEN o sistema SHALL indicar sua origem: `secret` (injetada do Secrets Manager), `environment` (já presente em `process.env`) ou `default` (valor default do schema Zod).
3. WHEN um valor veio do secret porque a env estava ausente THEN o sistema SHALL classificá-lo como `secret`.
4. WHEN um valor do secret foi ignorado por já existir na env (skipped) THEN o sistema SHALL classificar a origem efetiva como `environment` (refletindo o que o gateway de fato usa).
5. WHEN não há identificador de secret (`AWS_SECRET_ARN`/`AWS_SECRET_NAME` ausentes) THEN o sistema SHALL ainda assim logar as 3 URLs resolvidas com origem `environment` ou `default`.
6. WHEN o secret é identificado e carregado THEN o log existente de agregado (`totalVars`/`injectedCount`/`skippedCount`) SHALL ser preservado (não regredir).

**Independent Test**: Subir o gateway com (a) `AWS_SECRET_ARN` apontando p/ secret contendo `API_APP_URL` e a env já com `API_APP_URL` setada → log mostra `API_APP_URL` origem `environment`; (b) sem a env setada e secret com a URL → origem `secret`; (c) sem secret e sem env → origem `default`. Verificável pela linha de log JSON no stdout.

---

## Edge Cases

- WHEN o secret carrega mas não contém nenhuma das 3 chaves de URL THEN as origens SHALL ser `environment`/`default` conforme o `process.env`.
- WHEN o secret-loader degrada por erro não-fatal (AccessDenied/credenciais — SL-05) THEN o log das URLs SHALL ainda ser emitido (origem `environment`/`default`), pois roda após o loader retornar.
- WHEN `LOG_LEVEL` está acima de `info` (ex.: `warn`) THEN o log das URLs (nível info) SHALL respeitar o nível configurado (pode não aparecer) — comportamento consistente com os demais logs de boot.
- WHEN uma URL contém credenciais embutidas (não esperado p/ hostnames internos) THEN o sistema SHALL logar o valor como está (URLs de upstream internas não são tratadas como segredo nesta iteração).

---

## Requirement Traceability

| Requirement ID | Story       | Phase   | Status  |
| -------------- | ----------- | ------- | ------- |
| GWLOG-01       | P1          | Execute | Pending |
| GWLOG-02       | P1          | Execute | Pending |
| GWLOG-03       | P1          | Execute | Pending |
| GWLOG-04       | P1          | Execute | Pending |

- GWLOG-01: Emitir log estruturado das 3 URLs resolvidas no boot (AC1, AC5).
- GWLOG-02: Classificar e logar a origem de cada URL (`secret`/`environment`/`default`) (AC2, AC3, AC4).
- GWLOG-03: Sempre emitir no boot, com ou sem secret identificado (AC5), preservando o log de agregado existente (AC6).
- GWLOG-04: Teste unitário (vitest) cobrindo as 3 origens.

**ID format:** `GWLOG-[NUMBER]`

**Coverage:** 4 requisitos, todos mapeados para Execute.

---

## Success Criteria

- [ ] No CloudWatch, todo boot do gateway mostra uma linha com as 3 URLs de upstream e suas origens.
- [ ] Nenhuma mudança de roteamento: precedência env-first preservada (`secret-loader.ts:89` inalterado em semântica).
- [ ] Nenhum segredo sensível adicionado aos logs (apenas as 3 URLs).
- [ ] Suíte vitest do api-gateway verde, incluindo novo teste das origens.
