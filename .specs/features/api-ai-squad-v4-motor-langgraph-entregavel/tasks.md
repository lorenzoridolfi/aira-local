# Tasks: onda 2

**Status (09/10/2026): todas concluídas.** Commits:

| Task | Commit |
|---|---|
| W1 | `7428361f` |
| W3 | `3aabfd71` |
| W2 | `8cd0304b` |
| W7 | `9a677233` |
| W4 | `3967a6ba` |
| W5 | `13a780cb` |
| W8 | `f01e592f` |
| W6 | `abc45ed6` |
| W9 | `d86ff615` |
| W10 | este commit |

Os gates são os da onda 1 (`../api-ai-squad-v4-motor-langgraph/AGENT-BRIEF.md`). `[P]` marca as tasks que podem rodar em paralelo.

## W1: entradas que faltam

**Onde:** mapper, codec, fake e service de fases.
**Depende de:** nada.
**Requisitos:** IN-01, IN-02.

- `PhaseSpec.artifact` passa a ser lido de `squad_phase.artifact` (no mapper, no codec `s3` e no fake).
- O step LENS grava `citations` com as refs citáveis da lente.
- Migration `orch_*`: step kind `DELIVERABLE` e tabela `orch_chat`.

**Pronto quando:** o plano traz `artifact`, o LENS persiste as fontes e a migration faz ida e volta.
**Testes:** unit, integração e migrations.

## W2 [P]: núcleo puro do entregável

**Onde:** `domain/deliverable/`.
**Depende de:** nada.
**Requisitos:** DLV-05, QG-01 (parte pura).

Porte literal, com quirks, de:

- JSON tolerante, `_cap_prior`, `_skeleton`, `_merge`, coerção, `_normalize`, `_opcionais` e `_lint`;
- vencedora, as três reconciliações, legenda de clusters, enums da crise e `_finaliza`;
- os dentes, o aviso de sizing, as claims, a projeção e a legenda da matriz;
- `_build_meta`, `_degradacao` e `_contexto_do_template`, mais o inventário de fontes (títulos recebidos como dado);
- `clean_refs` e `committee_order`;
- `derive_verdict`, maioria, rebaixamento e `_severidade_das_dimensoes`.

**Pronto quando:** os testes puros do legado, portados, passam (cerca de 150 casos) e há testes novos para o que estava sem cobertura.
**Testes:** unit de paridade, mais um script de golden no venv do legado.

## W3 [P]: prompts da onda 2 e porta LLM

**Onde:** `application/engine/deliverable/prompts/`, `ports/outbound/llm.py` e `infrastructure/llm/`.
**Depende de:** nada.
**Requisitos:** DLV-03, QG-04, RT-01.

- Prompts verbatim: `_SYNTH_SYSTEM`, `_section_prompt`, hints, extras, juiz (system, user e `_response_format`), grounding e `_CHAT_SYSTEM`, com goldens gerados do legado.
- `LlmCallRole` ganha `SYNTHESIS`, `JUDGE` e `CHAT`.
- `temperature` opcional, omitida em gpt-5 e na série o, nos dois adaptadores e nos fakes.

**Pronto quando:** os goldens batem e os adaptadores são testados.
**Testes:** unit.

## W4: catálogo do readout e render

**Onde:** porta `DeliverableCatalog`/`SourceCatalog`, adaptador SQL com cache, e `TemplateRenderer` com jinja2 em infra.
**Depende de:** W2.
**Requisitos:** DLV-02, QG-04, QG-05.

- O bundle traz o readout publicado, os partials (por path e basename, recusando ambiguidade), o `context_schema`, a rubrica, a configuração do gate e `recipe_origin`.
- O acervo de fontes e os títulos vêm do `ai_crew`.
- `jinja2` entra no pyproject e no import-linter.

**Pronto quando:** os 7 readouts do banco renderizam com o próprio `context_schema`, igual ao golden do legado.
**Testes:** integração (seed pelo admin) e golden de render.

## W5: estruturação, gate e serviço

**Onde:** `application/engine/deliverable/` (`DeliverableService`, structuring, judge) e `PhaseExecutionApi.build_deliverable`.
**Depende de:** W1, W2, W3, W4.
**Requisitos:** DLV-01, DLV-03, DLV-04, DLV-07, DLV-08, QG-01, QG-02, QG-03.

- As duas ondas (gather limitado a 4), com 2 tentativas por fragmento.
- `_repara_headline`, os três `_ensure_*` e o gate: dentes, juiz, um reparo e reconferência.
- Grounding, fail-soft e erro terminal.
- Step `DELIVERABLE` com cache na retomada.

**Pronto quando:** todos os caminhos são cobertos com o LLM roteirizado.
**Testes:** unit com harness.

## W6: nó do grafo e SSE

**Onde:** grafo (nó `deliverable`), `session_stream` e detalhe.
**Depende de:** W5.
**Requisitos:** ST-01, ST-02, DLV-08.

- `ended` com html, `data`, `degraded` e `panel_*`.
- O detalhe devolve `deliverable`.
- O plano ganha `__deliverable__`.
- Runs sem template e runs `loop` ficam inalterados.

**Pronto quando:** o e2e com o fake chega a `ended.readout_format == "html"`.
**Testes:** unit, integração e e2e.

## W7 [P]: chat, knowledge, rename, delete e rerun

**Onde:** casos de uso, rotas compat `/squad/v1/session/*` e `/squad/v1/knowledge/*`.
**Depende de:** W1, W3.
**Requisitos:** RT-01 a RT-05.

- Chat (`orch_chat`, `_CHAT_SYSTEM`, histórico).
- Knowledge (slice publicada visível ao tenant).
- `PATCH` (challenge), `DELETE` (regra de status do legado) e rerun (`requeue_for_rerun`).

**Pronto quando:** os contratos do legado são atendidos.
**Testes:** unit e e2e.

## W8: front

**Onde:** `apps/web/src/features/aira-squad/lib/squad-engine.ts`, `SourceChips.tsx` e testes.
**Depende de:** W7.
**Requisitos:** RT-06.

- Caminhos novos para chat, knowledge, rename, delete e rerun.
- O token passa a ir no knowledge.
- Os tipos ganham `deliverable`.

**Pronto quando:** o gate do skill `aira-front` passa.
**Testes:** vitest.

## W9: aceite

**Onde:** `tests/e2e`, `tests/external`.
**Depende de:** W6, W7, W8.
**Requisitos:** aceite 1 a 6.

- e2e do `opportunity-committee` (html e `data`), gate com reparo, chat e rerun.
- Smoke com Azure.
- Gate completo.

**Pronto quando:** os critérios de aceite são cumpridos.
**Testes:** todos.

## W10: docs

**Onde:** `docs/decisions.md` (AD-25), README, `.env.example`, STATE e memória.
**Depende de:** W9.

## Ordem

```
W1 ─┐            ┌─► W7 ─► W8 ─┐
W2 ─┼─► W4 ─┐    │             ├─► W9 ─► W10
W3 ─┴───────┴─► W5 ─► W6 ──────┘
```

Primeira onda: W1, W2 e W3 em paralelo.
