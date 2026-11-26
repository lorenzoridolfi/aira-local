# api-ai-squad-v4-admin — CRUD administrativo do acervo (squad, agent, method, dossier, workflow)

> Decisões: [`context.md`](context.md) (A-1..A-6). Comportamento de referência: v3 do `apps/api-ai-squad` (resumo factual em [`v3-reference.md`](v3-reference.md)). Padrão de código: `apps/api-ai-squad-v4` (feature [`api-ai-squad-v4`](../api-ai-squad-v4/spec.md)).

## Problem Statement

O v4 executa squads do `ai_crew`, mas não tem como mantê-los: o único caminho de escrita é o `/catalog/*` do módulo de orquestração, com semântica própria (publica direto) e misturado às rotas de execução. A v3 do app atual tem o CRUD que o time já usa (squads, agents, methods, dossiers), mas em código flat, fora do padrão hexagonal. Precisamos do mesmo comportamento observável no v4, num módulo `admin` próprio, restrito a `mjv-admin`.

## Goals

- [x] As 4 entidades da v3 têm no v4 as mesmas 6 operações (listar, ficha, criar, atualizar, arquivar, restaurar) com o mesmo comportamento de versões, "nada mudou", referências por slug e "em uso".
- [x] O módulo `orchestration` expõe só rotas de execução; todo CRUD vive em `app/modules/admin`.
- [x] Um squad criado/editado pelo admin e publicado pelo recurso `workflows` é executável por `POST /api/v1/runs` sem passo manual.

## Out of Scope

| Item | Motivo |
| --- | --- |
| `GET /squad/v3/participants` (agentes + personas) | Personas são de outro serviço; não é CRUD |
| Rotas de Estúdio da v3 (`/squad/studio/*`, método do tenant) | Fora do pedido |
| Expor `model` do agente ou `quality_gate_judge_model` do squad | Regra "nunca expor a LLM ao cliente"; herdados como na v3 |
| Remover fatia de dossiê | A v3 não permite (P-4); mantido |
| Apagar fisicamente | Schema com `ON DELETE RESTRICT`; DELETE = arquivar, como na v3 |
| Gateway/front apontarem para o v4 | Outra feature |

---

## User Stories

### P1: Módulo admin e autorização ⭐ MVP

1. WHEN qualquer rota `/api/v1/admin/*` é chamada sem token THEN SHALL responder 401; com token sem a role `mjv-admin` THEN 403 — **inclusive leituras** (A-2). A checagem é pela role, não por escopo configurável. (**ADM-01**)
2. WHEN o chamador envia `x-customer-id` THEN o acervo da operação SHALL ser o daquele cliente (`tenant_id = x-customer-id`); sem o header, o acervo compartilhado (`tenant_id IS NULL`) (A-6). (**ADM-02**)
3. WHEN o código é inspecionado THEN o CRUD SHALL estar em `app/modules/admin/{domain,application,infrastructure,interfaces}` com contratos do import-linter (camadas + independência dos outros módulos); integração com `orchestration`/`dossiers` só por portas e pelo `bootstrap`. (**ADM-03**)
4. WHEN o módulo `orchestration` é inspecionado THEN SHALL conter apenas runs, steps, artifacts, cancel, human-requests e events; `/api/v1/catalog/*`, `ManageCatalog` e `CatalogWriter` SHALL ter sido removidos (A-1), sem quebrar a leitura do catálogo pelo motor. (**ADM-04**)

### P1: CRUD das 4 entidades ⭐ MVP

Rotas, para `{entity}` ∈ `squads`, `agents`, `methods`, `dossiers` (sob `/api/v1/admin`):

| Método | Rota | Sucesso |
| --- | --- | --- |
| GET | `/{entity}` | 200, página por cursor (`limit` ≤ 100), ordenada por `slug` |
| GET | `/{entity}/{slug}` | 200, ficha |
| POST | `/{entity}` | 201, `{slug, version, status, action}` + `Location` |
| PUT | `/{entity}/{slug}` | 200, `{slug, version, status, action}` |
| DELETE | `/{entity}/{slug}` | 204 (arquiva) |
| POST | `/{entity}/{slug}/restore` | 200, ficha |

1. WHEN a lista é pedida THEN SHALL conter as identidades **não arquivadas** do acervo do escopo, com o resumo da v3 por entidade (agent: `archetype, avatar_url, group, traits`; method: `kind`; dossier: `slices_count`; squad: `origin, members_count`), sem `persona`. (**CRUD-01**)
2. WHEN a ficha é pedida THEN SHALL devolver o corpo de escrita + `version, status, updated_at, published_at` da **versão vigente** (publicada corrente; sem ponteiro, a de maior `version`), montada como na v3 (arestas por slug, fatias do dossiê, `quality_gate_rubric`, `readout_template`, `synthesizer_fallback_agent_slug`, `visual_artifact_path`). `model`/`quality_gate_judge_model` nunca aparecem. Inexistente ou arquivado → 404. (**CRUD-02**)
3. WHEN POST cria THEN SHALL: slug ativo no escopo → 409; slug arquivado → 409 ("restaure"); senão identidade + v1 `published` + ponteiro, `created_by` = `sub`, `tenant_id` do escopo, `action=created`. (**CRUD-03**)
4. WHEN PUT atualiza THEN SHALL: slug do corpo ≠ caminho → 422; inexistente/arquivado → 404; referências inválidas → 422 (uma mensagem com todas); igual ao vigente pelo canônico da v3 → `action=unchanged`, nada gravado; vigente `draft` → reescreve o rascunho, continua `draft`, `action=draft_saved`; senão vN+1 `published` + ponteiro, `action=new_version`. Herda `model` (agent) e `quality_gate_judge_model`/`origin` (squad) da vigente. PUT é substituição total. (**CRUD-04**)
5. WHEN referências por slug são resolvidas THEN SHALL valer só identidades **ativas** visíveis no escopo (compartilhado + do cliente, cliente vence; no escopo compartilhado, só compartilhado), com as regras da v3 por entidade (agent → methods/dossiers/fatias; method → `visual_artifact_path` categoria `method`; squad → membros, dossiês dos membros, fallback, `quality_gate_rubric`, `readout_template` categoria `readout`). (**CRUD-05**)
6. WHEN DELETE é chamado THEN SHALL arquivar (`archived_at/by`) se ninguém usa; se em uso pela versão vigente de identidade não arquivada de **qualquer** dono → 409 problem+json com extensão `referenced_by: [{entity, slug, name}]`; inexistente/já arquivado → 404. (**CRUD-06**)
7. WHEN restore é chamado THEN SHALL desarquivar e devolver a ficha; não arquivado/inexistente → 404. (**CRUD-07**)
8. WHEN o corpo viola o contrato THEN SHALL 422 sem ecoar valores: chave extra, slug fora de `^[a-z0-9][a-z0-9_-]*$`, `name` vazio, enums fora (`archetype`, `kind`, `hitl`), `budget < 0`, itens repetidos, membro em papel inexistente; PUT de dossiê omitindo fatia existente → 422. (**CRUD-08**)
9. WHEN dois POST concorrem pelo mesmo slug ou duas gravações pela mesma sequência de versão THEN SHALL responder 409 (sem 500). (**CRUD-09**)

### P1: Configuração de execução nos corpos ⭐ MVP

1. WHEN o corpo de **method** é gravado THEN SHALL aceitar `output_schema` (JSON Schema objeto, opcional; ausente = schema padrão do motor) e persistir em `orch_method_settings` da versão gravada. (**EXEC-01**)
2. WHEN o corpo de **agent** é gravado THEN SHALL aceitar `max_tool_calls` (opcional, ≥ 0) → `orch_expert_settings`. (**EXEC-02**)
3. WHEN o corpo de **squad** é gravado THEN cada fase SHALL aceitar `completion_criteria` (opcional) → `orch_phase_settings`; `max_delegations` continua sendo `budget`. (**EXEC-03**)
4. WHEN uma versão nova é criada ou o rascunho reescrito THEN as settings SHALL ser gravadas para a versão alvo; a comparação "nada mudou" inclui esses campos. (**EXEC-04**)

### P1: Workflows — ciclo de versão do squad (A-5) ⭐ MVP

| Método | Rota | Sucesso |
| --- | --- | --- |
| GET | `/api/v1/admin/workflows/{key}` | 200: versão ativa + histórico de versões |
| GET | `/api/v1/admin/workflows/{key}/versions/{version}` | 200: visão executável (etapas com goal, completion_criteria, max_delegations, participantes e métodos permitidos com output_schema) |
| POST | `/api/v1/admin/workflows/{key}/versions/{version}/publish` | 200: rascunho → `published` + ponteiro |
| POST | `/api/v1/admin/workflows/{key}/versions/{version}/activate` | 200: reaponta para versão já publicada (voltar versão) |

1. WHEN publish é chamado num rascunho THEN SHALL exigir que todos os alvos referenciados estejam ativos e publicados (INV-11) e ao menos uma fase; senão 422 com a lista; versão já publicada → 409. (**WF-01**)
2. WHEN activate é chamado numa versão publicada THEN SHALL mover `published_version_id`; versão `draft` → 409; inexistente → 404. (**WF-02**)
3. WHEN publish/activate/qualquer escrita de catálogo termina THEN o cache de catálogo do motor SHALL ser invalidado (porta, falha só loga). (**WF-03**)
4. WHEN a visão executável é pedida THEN SHALL ser a mesma projeção que o motor usa (D-2 do v4), sem `model`. (**WF-04**)

### P1: Dossiê como recurso único (A-3) ⭐ MVP

1. WHEN o CRUD de dossiê grava fatias THEN as fatias com versão nova SHALL ser (re)ingeridas no RAG como documentos do dossiê (dedupe por checksum, ingestão em segundo plano), sem bloquear a resposta. (**DOS-A-01**)
2. WHEN o módulo `dossiers` é inspecionado THEN SHALL manter só ingestão/consulta de RAG: `POST /dossiers/{id}/documents`, `GET /dossiers/{id}` (status de ingestão) e `POST /dossiers/{id}/search`; a criação de dossiê sai de `POST /api/v1/dossiers` e passa a ser `POST /api/v1/admin/dossiers`. (**DOS-A-02**)
3. WHEN a ficha do dossiê no admin é pedida THEN SHALL incluir `id` numérico (para as rotas de RAG) e o `ingestion_status`. (**DOS-A-03**)

---

## Edge Cases

- WHEN `x-customer-id` aponta para um cliente e o slug só existe no compartilhado THEN PUT/DELETE/restore SHALL responder 404 (o admin edita o acervo do escopo; personalizar = POST no escopo do cliente com o mesmo slug, permitido pelos índices parciais).
- WHEN o ingestor da v3 deixou um rascunho ao lado da publicada THEN PUT SHALL criar vN+1 publicada e deixar o rascunho intocado (paridade v3, R-1).
- WHEN o `output_schema` enviado não é JSON Schema válido ou não é `type: object` THEN SHALL 422.
- WHEN o run em execução usa uma versão e outra é ativada THEN o run SHALL continuar na versão que referencia (`workflow_id` = `squad_version.id`).

## Requirement Traceability

| Categoria | IDs | Story | Status |
| --- | --- | --- | --- |
| ADM | 01–04 | Módulo e autorização | Verified |
| CRUD | 01–09 | CRUD das 4 entidades | Verified |
| EXEC | 01–04 | Settings de execução | Verified |
| WF | 01–04 | Workflows | Verified |
| DOS-A | 01–03 | Dossiê único | Verified |

**Coverage:** 24 requisitos, todos mapeados a A1–A14 e verificados (e2e de paridade: `apps/api-ai-squad-v4/tests/e2e/admin/test_parity_v3.py`).

## Success Criteria

- [x] Paridade com a v3 provada por testes e2e espelhando os cenários de `apps/api-ai-squad/tests/test_pg_routes_v3_*.py` (adaptados a RFC 9457, cursor e nomes em inglês).
- [x] Fluxo e2e: criar method → agent → squad (rascunho via PUT sobre rascunho) → publish → `POST /runs` → `COMPLETED` com LLM falso.
- [x] Gates do v4 verdes (ruff, mypy strict, import-linter, unit, integration, e2e; cobertura ≥ 85% em domain+application do admin).
