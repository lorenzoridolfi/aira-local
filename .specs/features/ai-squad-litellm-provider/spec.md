# Provider `litellm` no api-ai-squad Specification

> **Escopo histórico.** Esta spec foi implementada no app que hoje é `apps/api-ai-squad-old`
> (rename `738f483c`). No v4 (`apps/api-ai-squad`) o provider é `LLM_PROVIDER=litellm`, com
> `LITELLM_ORCHESTRATOR_MODEL`/`LITELLM_PARTICIPANT_MODEL` ou o `LITELLM_CHAT_MODEL` do secret.
> Ver `LITELLM.md`.

## Problem Statement

O time de infra opera um LiteLLM Proxy (gateway de IA OpenAI-compatível) e a plataforma
está migrando os serviços para consumi-lo. `api-app` e `api-personas-sinteticas-quali` já
aceitam `litellm` como provider; o `api-ai-squad` não — `CREW_LLM_PROVIDER=litellm` era
recusado no boot pela allowlist `PROVIDERS`.

## Escopo (Medium)

Adicionar `litellm` como **opção** de provider (fases, síntese e specs `litellm:<alias>`),
sem trocar o provider de nenhum ambiente e sem remover os existentes. Design inline: o
gateway é só mais um cliente `openai.OpenAI(base_url=…, api_key=…)` sobre o
`OpenAICompatProvider`, como `groq`/`ollama`.

## Goals

- [x] `litellm` aceito em `CREW_LLM_PROVIDER` e `CREW_SYNTH_PROVIDER`.
- [x] Mesmas credenciais do resto da plataforma no secret compartilhado; uma única env nova.
- [x] Consumo publicado no ledger com `provider="litellm"` e tokens do stream.

## Requirements

| ID | Requisito |
| --- | --- |
| LITELLM-01 | `PROVIDERS` inclui `litellm`; valor fora da allowlist continua erro de boot. |
| LITELLM-02 | Com `litellm` selecionado (fases ∪ síntese), o boot exige `LITELLM_BASE_URL` e `LITELLM_API_KEY`; nas fases exige também `CREW_LITELLM_MODEL` (a síntese usa `CREW_SYNTH_MODEL`). |
| LITELLM-03 | `_make_provider`, `_client_for`/`build_provider`, `_model_for` e `get_synth_provider` resolvem `litellm` para um cliente apontado para `LITELLM_BASE_URL`; credencial ausente levanta `RuntimeError` nomeando a env. |
| LITELLM-04 | `litellm` está em `_STREAM_USAGE_PROVIDERS` (envia `stream_options.include_usage`; a instância se desliga sozinha se o gateway rejeitar). |
| LITELLM-05 | `active_model()` (config e v2/config) reporta `CREW_LITELLM_MODEL`. |
| LITELLM-06 | `provision-aws.mjs` semeia `CREW_LITELLM_MODEL` (fallback `LLM_MODEL`), condicional na paridade; `.env.example` e README documentam o bloco. |

## Variáveis de ambiente

| Variável | Nova? | Observação |
| --- | --- | --- |
| `LITELLM_BASE_URL` · `LITELLM_API_KEY` | não | já semeadas no secret pelo api-app |
| `CREW_LITELLM_MODEL` | **sim** | alias do modelo das fases no gateway |

## Out of Scope

- Trocar o provider de qualquer ambiente (dev/homolog/prod).
- Manifestos com juiz `openai:gpt-5.4` (`crew_data/squads/*.yaml`) — trocar para `litellm:` é decisão de dados.
- Responses API: `openai==1.58.1` está pinado e não tem `client.responses`; o structured vai por `chat.completions` + json_schema strict.

## Verificação

Gate default (sem `-m pg`): `test_config_required`, `test_no_default_provider`,
`test_openai_compat_provider`, `test_provision_parity`, `test_provider_usage` — 129 passed.
Suíte default completa: as 17 falhas em `test_corpus_load`, `test_llm_usage_triagem` e
`v2/test_config_ancoras` são pré-existentes (falham igual sem a mudança).
