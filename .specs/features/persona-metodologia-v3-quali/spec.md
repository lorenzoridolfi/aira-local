# Spec: Alinhar metodologia de geração de personas (tmp → quali)

**Feature ID:** PMV
**Data:** 2026-06-10
**App alvo:** `apps/api-personas-sinteticas-quali`
**Scope:** Medium — religação na camada de serviço (a infra já suporta)
**Status:** P1 implementado e verificado (P2 pendente)

---

## Problema

O `services/persona.py` do **quali** regrediu a metodologia de geração de personas (provavelmente na
migração "layout flat" `8cde04a`): constrói a identidade de forma manual e gera o `prompt_simulacao`
**sem** a Etapa 11 (`resumo_persona`) nem a identidade enriquecida. Isso degrada a qualidade das
personas e do prompt usado nas entrevistas — a mesma divergência apareceu no `entrevista.py` (item 5
do handoff). O `api-personas-tmp` tem a metodologia correta (pipeline v3 + Etapa 11).

## Achado-chave (auditoria)

A stack subjacente **já existe no quali, com assinaturas idênticas às do tmp** — não é preciso portar
camada nem gerador:

| Método | quali | Aceita os params da v3? |
|---|---|---|
| `camada.construir_identidade_completa(perfil, completar_campos)` | ✅ L1569 | — |
| `camada.gerar_resumo_persona(perfil, identity_core, enriquecimento)` | ✅ L909 | — |
| `camada.gerar_prompt_simulacao(..., identidade=, resumo_persona=)` | ✅ L478 | ✅ idêntica ao tmp |
| `gerador._gerar_perfis_basicos(..., contexto_produto=, resumo_grupo=, nome_grupo=)` | ✅ L539 | ✅ idêntica |
| `gerador._gerar_atributos(..., nome_grupo=, perfil_personas=, contexto_produto=)` | ✅ L181 | ✅ idêntica |
| `gerador._inferir_tipo_publico` | ✅ L363 | — |

→ A divergência está **somente** em `services/persona.py`, que chama as formas antigas/simplificadas.

## Goals

- [ ] Personas geradas no quali passam a usar o pipeline v3 de identidade e a Etapa 11 (`resumo_persona`).
- [ ] `prompt_simulacao` é gerado com `identidade` + `resumo_persona` (mais rico/longo).
- [ ] Infra do quali preservada: `user_id` (multiusuário), `provider: LLMProvider`, modelo de processamento atual.
- [ ] `pytest` permanece verde (baseline: 154 passed / 22 skipped).

## Out of Scope

| Item | Motivo |
|---|---|
| Portar `camada_psicografica.py` / `gerador_personas.py` | Já presentes no quali com assinaturas idênticas |
| Rollback paralelo→sequencial do `persona.py` | Concern separado; pré-condição = tree limpo antes do Execute |
| Mudança de contrato de API / frontend (briefing) | Fica em P2; exige coordenação com frontend |
| `api-personas-tmp` | Apenas referência; não será alterado |

---

## User Stories

### P1: Núcleo da metodologia v3 ⭐ MVP

**User Story:** Como pesquisador de UX, quero que as personas do quali sejam construídas com o pipeline
v3 e o resumo da persona (Etapa 11), para que o `prompt_simulacao` (e as entrevistas) reflitam a
identidade completa e calibrada.

**Why P1:** Corrige a regressão de qualidade sinalizada; mudança contida em 2 helpers de `persona.py`,
sem alterar assinaturas públicas nem contrato de API.

**Acceptance Criteria:**
1. WHEN `_construir_dados_persona(camada, perfil)` é chamado THEN o sistema SHALL usar
   `camada.construir_identidade_completa(perfil, completar_campos=True)` e devolver os campos de
   briefing (`nome_grupo`, `resumo_grupo`, `contexto_produto_servico`, `ganhos`, `dores`,
   `necessidades`, `tipo_publico`, `atributos_comportamentais`, `atributos_definidos`).
2. WHEN `_aplicar_calibracao(...)` é chamado THEN o sistema SHALL gerar a Etapa 11 via
   `camada.gerar_resumo_persona(perfil, identity_core, enriquecimento)` e persistir `resumo_persona` em `dados_completos`.
3. WHEN o `prompt_simulacao` é gerado THEN o sistema SHALL chamar
   `gerar_prompt_simulacao(perfil, enriquecimento, tema=instrucoes, identidade=identity_core, resumo_persona=resumo_persona)`.
4. WHEN a geração de persona ocorre (qualquer dos geradores SSE) THEN `user_id` e `provider` SHALL continuar sendo propagados sem alteração de assinatura pública.
5. WHEN `gerar_resumo_persona` ou `construir_identidade_completa` falham THEN o sistema SHALL degradar de forma silenciosa (sem quebrar o pipeline), como no tmp.

**Independent Test:** Gerar 1 persona via `gerar_personas_sse` e confirmar que `dados.resumo_persona`
existe e que o `prompt_simulacao` persistido é maior do que na versão atual.

---

### P2: Fluxo de briefing (Etapas 1–2, B2B/B2C, contexto)

**User Story:** Como pesquisador, quero informar contexto de produto e tipo de público (B2B/B2C) na
geração, para que os perfis e atributos reflitam o briefing.

**Why P2:** Alto valor, porém muda o contrato de API (`routes/personas.py`) e provavelmente exige o
frontend enviar os novos campos — coordenação extra. Não bloqueia o P1.

**Acceptance Criteria:**
1. WHEN `gerar_direto_sse` recebe `contexto_produto`/`tipo_publico` THEN o sistema SHALL inferir tipo
   via `_inferir_tipo_publico` quando ausente e repassar `contexto_produto`/`resumo_grupo`/`nome_grupo` ao `_gerar_perfis_basicos`.
2. WHEN `gerar_atributos` é chamado THEN o sistema SHALL aceitar `nome_grupo`/`perfil_personas`/`contexto_produto` e repassá-los ao gerador.
3. WHEN `gerar_preview` é chamado THEN o sistema SHALL aceitar `contexto_produto` e repassar `resumo_grupo`/contexto.

**Independent Test:** Chamar `gerar_atributos` com `contexto_produto` e verificar que o resumo do
contexto aparece no retorno.

---

## Edge Cases

- WHEN `construir_identidade_completa` retorna estrutura sem `identity_core` esperado THEN o Execute SHALL validar a paridade de retorno (quali L1569 vs tmp L2005) antes de assumir compatibilidade.
- WHEN persona não tem `perfil_basico`/`calibracao` THEN o sistema SHALL seguir o fallback existente sem erro.
- WHEN o working tree tem o rollback sequencial pendente THEN o Execute SHALL exigir tree limpo (commit/descarte) antes de iniciar, para não misturar concerns.

---

## Requirement Traceability

| Requirement ID | Story | Fase | Status |
|---|---|---|---|
| PMV-01 | P1: `_construir_dados_persona` v3 + briefing fields | Tasks | Pending |
| PMV-02 | P1: `_aplicar_calibracao` Etapa 11 (`resumo_persona`) | Tasks | Pending |
| PMV-03 | P1: `gerar_prompt_simulacao` enriquecido (identidade+resumo) | Tasks | Pending |
| PMV-04 | P1: preservar `user_id`/`provider` | Tasks | Pending |
| PMV-05 | P1: degradação silenciosa em falha de LLM | Tasks | Pending |
| PMV-06 | P2: briefing em `gerar_direto_sse` | - | Pending |
| PMV-07 | P2: briefing em `gerar_atributos` | - | Pending |
| PMV-08 | P2: briefing em `gerar_preview` | - | Pending |

**Coverage:** 8 total — P1 (PMV-01..05) é o MVP; P2 (PMV-06..08) é incremento separado.

---

## Success Criteria

- [ ] `dados.resumo_persona` presente e `prompt_simulacao` mais longo após a mudança (smoke test).
- [ ] `user_id`/`provider` intactos no diff.
- [ ] `pytest`: 154 passed / 22 skipped (sem regressão).
- [ ] Diff do P1 restrito a `apps/api-personas-sinteticas-quali/services/persona.py`.

---

## Pré-condição de Execução

Tree limpo: resolver (commit ou descarte) o **rollback sequencial pendente** do `persona.py` antes de iniciar o Execute do P1.
