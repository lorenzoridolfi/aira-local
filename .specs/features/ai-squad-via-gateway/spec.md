# Spec — Front consome api-ai-squad SOMENTE via api-gateway

**Slug:** `ai-squad-via-gateway`
**Scope:** Medium (mudança arquitetural clara, ~6 arquivos, baixa ambiguidade)
**Branch:** `feat/api-ai-squad`
**Data:** 2026-07-17

## Contexto / Problema

Regra arquitetural do projeto: **o front-end só pode falar com a `api-gateway`; o gateway
faz o proxy para as APIs internas**. Vale para todas — incluindo a `api-ai-squad`.

Estado atual (violação):

- **Gateway já cumpre a parte dele.** `apps/api-gateway/src/app.ts:217-226` registra o proxy
  `/squad` → `env.API_AI_SQUAD_URL` (simétrico ao `/personas`), com env
  `API_AI_SQUAD_URL`, `TIMEOUTS.SQUAD` e teste verde `squad-prefix.spec.ts`.
- **O front NÃO usa o gateway.** `apps/web/src/features/aira-squad/lib/ai-squad-engine.ts`
  chama `AI_SQUAD_URL` (`http://localhost:5803`, serviço direto) com `fetch` cru e **sem
  Authorization** — o próprio comentário do arquivo assume "dev-only, fala direto ao
  serviço, sem gateway/auth".

Sintoma correlato reportado antes: com `VITE_AI_SQUAD` desligado o dispatcher cai no
`MockTriageView` (nunca chama backend). Esta spec resolve a rota correta; o toggle
mock↔real (`VITE_AI_SQUAD`) permanece, mas o caminho real passa a ser o gateway.

## Objetivo

Fazer o front consumir a triagem/execução do squad **exclusivamente pela api-gateway**,
autenticado, sem nenhuma referência ao serviço `:5803` direto.

## Requisitos

- **R1** — `ai-squad-engine.ts` deve montar todas as URLs a partir da base do gateway
  (`VITE_API_URL` / `API_BASE`), no caminho `/squad/...`, e **nunca** a partir de
  `AI_SQUAD_URL`/`VITE_AI_SQUAD_URL`.
- **R2** — Toda requisição ao gateway (`/squad/*`) deve enviar `Authorization: Bearer
  <access_token>`. O `/squad` no gateway não é rota pública (só `/auth` e `/health` são),
  logo exige JWT válido. O token vem de `useAuth().accessToken` nos componentes chamadores
  e é repassado às funções do engine.
- **R3** — Remover a config de serviço direto do front: `AI_SQUAD_URL` e
  `VITE_AI_SQUAD_URL` (e menções em `.env.example`). O toggle `VITE_AI_SQUAD`
  (`AI_SQUAD_ENABLED`) permanece como liga/desliga do caminho real.
- **R4** — Corrigir o timeout do proxy de squad no gateway: `TIMEOUTS.SQUAD` foi
  dimensionado como "serviço transacional, sem LLM/streaming" (30s). O api-ai-squad hoje é
  o motor LangGraph com SSE de LLM (analyze/plan/resume). O `bodyTimeout`/`headersTimeout`
  de 30s aborta streams longos. Ajustar para perfil de streaming (alinhar a
  `PERSONAS: 120_000` ou `APP_SSE: 0`) e atualizar o comentário.
- **R5** — Comportamento em 401: a chamada SSE deve, em `401`, tentar um refresh
  single-flight (`requestSingleFlightRefresh`) e reexecutar a request uma vez — paridade
  com `apiFetch`. Se ainda falhar, superfície de erro atual (card "Tentar novamente").
- **R6** — Nenhuma regressão nos gates de código: `pnpm test` do gateway (incluindo
  `squad-prefix.spec.ts`) e do web (incluindo `ai-squad-engine.test.ts`) verdes; `tsc`
  limpo no web.

## Fora de escopo

- Subir o api-ai-squad ponta-a-ponta local (corpus `CREW_CONTENT` externo + LLM Azure/VPN)
  — bloqueio de ambiente, não de código.
- Acoplar o api-ai-squad ao `/health/ready` do gateway (decisão explícita já registrada no
  código: squad fora de `READINESS_UPSTREAMS`).
- Mudanças no protocolo SSE ou nos contratos do backend (analyze/plan/resume/deliverable).

## Critérios de aceite

- **A1** (R1/R3) — `grep AI_SQUAD_URL apps/web/src` não retorna uso em runtime; o engine só
  referencia `API_BASE`/`VITE_API_URL`.
- **A2** (R2) — Requests a `/squad/*` carregam header `Authorization: Bearer …`; sem token,
  a UI trata como não-autenticado (não dispara chamada anônima).
- **A3** (R4) — `TIMEOUTS.SQUAD` ≥ perfil de streaming; comentário coerente com "motor
  LangGraph SSE".
- **A4** (R6) — Suites do gateway e do web verdes; `tsc` do web limpo.
