# Persona metodologia v3 (quali) — Tasks

**Spec**: `.specs/features/persona-metodologia-v3-quali/spec.md`
**Status**: P1 Done (158 passed / 22 skipped; +4 testes em `tests/test_persona_service.py`)
**Escopo deste tasks.md**: apenas **P1 (MVP)** — PMV-01..05. P2 (briefing) fica para um tasks.md futuro.

> **Convenção de teste** (de `.specs/codebase/TESTING.md`): app `api-personas` usa **pytest 8.3+**.
> - Gate **quick** = **full** (não há e2e separado): `cd apps/api-personas-sinteticas-quali && ./venv/bin/python -m pytest -q`
> - Baseline atual: **154 passed / 22 skipped**. "Sem deleções silenciosas" = passados ≥ 154 (+ os novos).
> - Testes são **co-localizados** em `tests/` e entram na mesma task que altera o código.

> **Pré-condição (bloqueante):** working tree limpo. Resolver o **rollback sequencial pendente**
> do `services/persona.py` (commit ou descarte) ANTES de iniciar o T2 — para não misturar o concern
> "sequencial vs paralelo" com "metodologia".

---

## Execution Plan

Cadeia linear (todas as tasks tocam o mesmo arquivo `services/persona.py` → **sem `[P]`**):

```
T1 ──→ T2 ──→ T3 ──→ T4
```

- **T1** (spike read-only) de-risca a premissa de paridade da camada.
- **T2** e **T3** são os 2 helpers da metodologia (1 função cada).
- **T4** valida integração + smoke + gate full.

---

## Task Breakdown

### T1: Confirmar paridade de `construir_identidade_completa` (quali × tmp)

**What**: Verificação read-only de que `camada.construir_identidade_completa(perfil, completar_campos=True)`
no quali retorna `{"identity_core": {"demographics","narrative_bio","psychometrics","axioms","knowledge_domain"}, "metadata": {...}}` — estrutura que o T2 vai consumir.
**Where**: `apps/api-personas-sinteticas-quali/camada_psicografica.py` (L1569) — somente leitura.
**Depends on**: None
**Reuses**: comparação com `api-personas-tmp/camada_psicografica.py` (L2005).
**Requirement**: PMV-01 (de-risk) / Edge case da spec

**Tools**: MCP: NONE · Skill: NONE (Read/grep)

**Done when**:
- [ ] Confirmado que `identity_core` tem as 5 sub-chaves esperadas pelo T2.
- [ ] Se houver divergência de retorno, registrar SPEC_DEVIATION e ajustar o T2 antes de codar.

**Tests**: none
**Gate**: none (read-only)

---

### T2: `_construir_dados_persona` → pipeline v3 + campos de briefing

**What**: Substituir a montagem manual de `questionario` + extração camada-a-camada por
`camada.construir_identidade_completa(perfil, completar_campos=True)`, derivando demografia/narrativa/
personalidade/axiomas/conhecimento de `identity_core`, e adicionar ao retorno os campos de briefing
(`nome_grupo`, `resumo_grupo`, `contexto_produto_servico`, `ganhos`, `dores`, `necessidades`,
`tipo_publico`, `atributos_comportamentais`, `atributos_definidos`).
**Where**: `apps/api-personas-sinteticas-quali/services/persona.py` (função `_construir_dados_persona`) + teste em `tests/test_persona_service.py` (novo).
**Depends on**: T1
**Reuses**: implementação de referência em `api-personas-tmp/services/persona.py:51-92`.
**Requirement**: PMV-01, PMV-04

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `_construir_dados_persona(camada, perfil)` mantém a assinatura atual (sem `user_id`/`provider` — esses ficam nos geradores).
- [ ] Usa `construir_identidade_completa`; retorno inclui `identidade_completa` + os campos de briefing.
- [ ] Teste unit (camada mockada) verifica presença de `identidade_completa.identity_core` e dos campos de briefing.
- [ ] Gate passa: `cd apps/api-personas-sinteticas-quali && ./venv/bin/python -m pytest -q`
- [ ] Test count: ≥ 154 passed + novos (sem deleções silenciosas).

**Tests**: unit
**Gate**: quick
**Commit**: `feat(personas-quali): _construir_dados_persona usa pipeline v3 + campos de briefing`

---

### T3: `_aplicar_calibracao` → Etapa 11 (`resumo_persona`) + prompt enriquecido

**What**: Após a calibração, gerar a Etapa 11 via `camada.gerar_resumo_persona(perfil, identity_core, enriquecimento)`
(persistindo `resumo_persona` em `dados_completos`) e chamar
`gerar_prompt_simulacao(perfil, enriquecimento, tema=instrucoes, identidade=identity_core, resumo_persona=resumo_persona)`.
Manter degradação silenciosa (try/except por etapa, como no tmp).
**Where**: `apps/api-personas-sinteticas-quali/services/persona.py` (função `_aplicar_calibracao`) + teste em `tests/test_persona_service.py`.
**Depends on**: T2
**Reuses**: implementação de referência em `api-personas-tmp/services/persona.py:95-157`.
**Requirement**: PMV-02, PMV-03, PMV-05

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `dados_completos["resumo_persona"]` é populado quando `gerar_resumo_persona` tem sucesso.
- [ ] `gerar_prompt_simulacao` é chamado com `identidade=identity_core` e `resumo_persona=resumo_persona`.
- [ ] WHEN `gerar_resumo_persona`/`gerar_prompt_simulacao` lançam exceção THEN o fluxo segue sem quebrar (teste cobre o caminho de falha).
- [ ] Gate passa: `cd apps/api-personas-sinteticas-quali && ./venv/bin/python -m pytest -q`
- [ ] Test count: ≥ baseline + novos.

**Tests**: unit
**Gate**: quick
**Commit**: `feat(personas-quali): _aplicar_calibracao gera resumo_persona (Etapa 11) e prompt enriquecido`

---

### T4: Verificação integrada — preservar `user_id`/`provider` + smoke de geração

**What**: Garantir que a infra do quali permanece intacta e que a persona gerada de ponta a ponta
carrega `resumo_persona` e um `prompt_simulacao` mais rico. Smoke test gerando 1 persona via
`gerar_personas_sse` (camada/LLM mockados) verificando que `db.inserir_persona` recebe
`dados.resumo_persona` e `prompt_simulacao` não vazio.
**Where**: `apps/api-personas-sinteticas-quali/services/persona.py` (revisão de diff) + `tests/test_persona_service.py` (smoke).
**Depends on**: T3
**Reuses**: padrões de teste em `tests/`.
**Requirement**: PMV-04, PMV-05

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `grep` confirma que as assinaturas públicas (`gerar_personas_sse`, `gerar_direto_sse`, `confirmar_preview_sse`) ainda recebem `user_id` e `*, provider`.
- [ ] Smoke test passa: persona gerada tem `resumo_persona` e `prompt_simulacao` populados.
- [ ] Gate full passa: `cd apps/api-personas-sinteticas-quali && ./venv/bin/python -m pytest -q`
- [ ] Test count: ≥ 154 + novos; 0 falhas.

**Tests**: integration (smoke)
**Gate**: full
**Commit**: `test(personas-quali): smoke de geração com resumo_persona + prompt enriquecido`

---

## Pré-aprovação — Validações obrigatórias

### Check 1 — Granularidade

| Task | Escopo | Status |
|---|---|---|
| T1 | 1 verificação read-only | ✅ Granular |
| T2 | 1 função (`_construir_dados_persona`) + teste | ✅ Granular |
| T3 | 1 função (`_aplicar_calibracao`) + teste | ✅ Granular |
| T4 | 1 smoke test + revisão de diff | ✅ Granular |

### Check 2 — Cross-check diagrama × definição

| Task | Depends on (corpo) | Diagrama mostra | Status |
|---|---|---|---|
| T1 | None | (raiz) | ✅ Match |
| T2 | T1 | T1→T2 | ✅ Match |
| T3 | T2 | T2→T3 | ✅ Match |
| T4 | T3 | T3→T4 | ✅ Match |

Nenhuma task `[P]` (todas no mesmo arquivo) → sem conflito de paralelismo.

### Check 3 — Co-location de testes

| Task | Camada criada/modificada | Matriz exige | Task diz | Status |
|---|---|---|---|---|
| T1 | nenhuma (read-only) | none | none | ✅ OK |
| T2 | service `persona.py` (pytest) | unit | unit | ✅ OK |
| T3 | service `persona.py` (pytest) | unit | unit | ✅ OK |
| T4 | service `persona.py` (pytest) | unit/integration | integration | ✅ OK |

Sem `Tests: none` indevido; nenhum teste diferido para outra task.

---

## Rastreabilidade (atualiza spec)

| Requirement | Task | Status |
|---|---|---|
| PMV-01 | T2 | ✅ Verified |
| PMV-02 | T3 | ✅ Verified |
| PMV-03 | T3 | ✅ Verified |
| PMV-04 | T2, T4 | ✅ Verified |
| PMV-05 | T3, T4 | ✅ Verified |

Cobertura P1: 5/5 requisitos mapeados ✅.
