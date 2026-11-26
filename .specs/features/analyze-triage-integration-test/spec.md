# Spec — Teste de integração do endpoint de triagem (`POST /squad/sessions/analyze`)

## Contexto
`api-ai-squad` hospeda o motor LangGraph. O front chama `POST /squad/sessions/analyze`
(EP-1, FR-HTTP-3) com o **desafio** do usuário; o endpoint cunha o `session_id`, roda a
**triagem** (`run_triage` = catálogo de times → `build_triage_prompt` → `LLMPort.invoke_triage`
→ guardrail `resolve_choice`) e devolve um stream SSE cujo evento `result` carrega a decisão
em `analysis` (`selected` para 1 time, `options` para 0 ou 2+).

Hoje só há testes de **boot/wiring** (`tests/unit`). Falta um teste que exercite a fatia de
triagem ponta-a-ponta pela borda HTTP.

## Objetivo
Um teste de integração que dispara o endpoint com o desafio real abaixo e valida a decisão de
triagem projetada no SSE — atravessando de verdade rota → caso de uso → domínio → projeção,
fakando apenas os dois limites externos: a rede do LLM (`LLMPort`) e o corpus externo
`CREW_CONTENT` (`ContentSource`, marcado D4/fora de escopo).

**Desafio de entrada (fixture):**
> Somos uma rede varejista com 80 lojas físicas e percebemos queda de 15% no fluxo de clientes
> nos últimos dois anos. Queremos que o time de inovação nos ajude a repensar a experiência de
> compra na loja, explorando tecnologias como autoatendimento e personalização via dados, para
> atrair de volta o público mais jovem sem perder nossos clientes tradicionais. Precisamos de um
> piloto validado em até 6 meses.

## Requisitos
- **FR-1** — `POST /squad/sessions/analyze` com `{challenge}` responde `200` e `content-type`
  `text/event-stream`.
- **FR-2** — O stream emite `meta` com `session_id` derivado do desafio (`dispatch-…`), e o
  `result` traz o roteiro `analyze` (4 etapas) todas em `done`.
- **FR-3** — Caminho **auto-seleção** (LLM retorna 1 candidato): `result.analysis.selected`
  aponta o time e o nome amigável (via `team_names`).
- **FR-4** — Caminho **ambíguo** (LLM retorna 2+ candidatos): `result.analysis.options` lista os
  times com suas razões e um `prompt` de escolha — o guardrail nunca auto-escolhe.
- **FR-5** — O prompt que chega ao `LLMPort.invoke_triage` (montado pelo domínio real) contém o
  texto do desafio e as entradas do catálogo — prova de que a triagem não foi curto-circuitada.

## Fora de escopo
LLM real / credenciais, corpus `CREW_CONTENT` real, execução de sessão de squad (pós-triagem),
os demais endpoints (`select`/`plan`/`resume`/`deliverable`).

## Verificação
`pytest tests/integration/test_analyze_triage.py` verde.
