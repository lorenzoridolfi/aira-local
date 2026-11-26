# Onda 2: pesquisa (09/10/2026)

As referências usam `arquivo:linha`. Siglas:

- **D** = `apps/api-ai-squad/src/v2/engine/deliverable.py`
- **V** = `apps/api-ai-squad/src/v2/engine/verification.py`
- **R** = `apps/api-ai-squad/src/v2/engine/runner.py`

Os prompts verbatim estão em `../api-ai-squad-v4-motor-langgraph/legado-execucao-e-prompts.md`: entregável no §3.6, juiz e grounding no §3.7, chat no §3.5.

## 1. Dados no v4

Tudo o que a onda 2 precisa já está gravado pelo admin no `ai_crew`:

- **Template do readout.** `squad_visual_artifact(link_kind='readout_template')` aponta para `visual_artifact` (`category='readout'`). A versão publicada fica em `visual_artifact_version.html` e `context_schema`, que é o `context.json` da v2 (exemplo e schema, com `_opcionais`).
- **Partials.** São os `visual_artifact` com `category='partial'`: `_readout.html` e `_readout-base.css`. Todos os readouts fazem `{% import "_readout.html" as r %}` e `{% include "_readout-base.css" %}`, sem `extends`.
- **Rubrica do juiz.** `squad_method(link_kind='quality_gate_rubric')` aponta para o `method_version.body` publicado: `readout-workshop` no `opportunity-committee` e `readout-crisis` no crise.
- **Configuração do gate.** `squad_version.quality_gate_enabled` e `quality_gate_judge_model` (hoje nulo nos publicados). `samples` e `grounding` não existem no banco e ficam com os defaults da v2: 1 e ligado.
- **Fontes.** O acervo de dossiês e os títulos das fontes vêm de `ai_crew.dossier` / `dossier_slice` / `dossier_slice_version`. Na v2 vinham do disco.
- **Squads publicados.** `opportunity-committee` (template de 35 KB) e `simulacao-de-impactos` (`readout-crisis-committee`). O `squad-de-credito-ao-produtor` não tem template nem gate.
- **Modelo de render.** A v1 já renderizava a partir do banco: `apps/api-ai-squad/src/engine/deliverable.py:141-150` usa `DictLoader` com os partials indexados por path e por basename, e `store_corpus.fetch_visual_bundle` (`:424-452`) recusa basename ambíguo.

## 2. Contrato do front (`apps/web/src/features/aira-squad`)

- **Frame `ended`.** O canvas só usa o readout quando `readout_format==="html"` (`CanvasView.tsx:558-566`). Com `markdown` ou `artefatos`, a string é **descartada**.
- **`ended.data` (`DeliverableData`).** Vira o **entregável nativo em React**, lazy por receita: o tipo sai de `KIND_BY_RECIPE` sobre `data.meta.recipe` (`lib/readout.ts:283-308`). É o caminho principal.
- **Fallback.** Sem `data`, o canvas mostra o `html` num `<iframe sandbox="" srcDoc>`. Sem `html`, mostra a fase `synthesis` em markdown.
- **Campos guardados, nunca exibidos.** `degraded`, `panel_ok` e `panel_total`. Os campos `avisos_deterministicos` e `degradacao` não aparecem em lugar nenhum do front.
- **`data.verificacao`.** Vira a seção de verificação, exibida só quando `ok && veredito`.
- **`data.fontes`.** Vira os chips de fonte, que abrem a slice por `GET /squad/v2/knowledge/{dossie}/{arquivo}` e esperam `{ref, titulo, markdown}`. Bug do front: a chamada sai sem token (`SourceChips.tsx:96`).
- **Título.** `data.titulo` vira o nome da sessão (`adoptReadoutTitle`), por `PATCH /squad/sessions/{id}`. Esse PATCH hoje falha em silêncio.
- **Chat.** `POST /squad/sessions/{id}/chat` com `{question}` responde `{answer}` (`squad-engine.ts:916-929`). O `GET` do histórico existe no legado, mas o front não chama.
- **Rerun.** `POST /squad/v2/sessions/{id}/rerun` responde `{session_id, status, resumed_from_phases}`, para status error ou interrupted.
- **Delete.** `DELETE /squad/sessions/{id}`.
- **Detalhe `GET /squad/v1/session/{id}`.** Campos: `deliverable?: {html, degraded, panel_ok, panel_total, data}`, `readout`, `readout_format`. Hoje o v4 devolve `deliverable: null`.

## 3. Inventário do porte (v2)

| Bloco | Origem | Tipo | Escopo |
|---|---|---|---|
| Template e render | D:128-161, filtros `clean_refs` (D:80-91) e `committee_order` (D:100-125) | IO e puro | genérico (o `committee_order` é só do `opportunity-committee`) |
| JSON tolerante, `_cap_prior`, `_skeleton`, `_merge`, coerção, normalização, `_opcionais`, `_lint` | D:189-540, D:1565-1649 | puro | genérico |
| Vencedora, reconciliação da matriz, conceitos, recomendação, legenda de clusters e `_finaliza` | D:570-1091, D:2811-2884 | puro | específico de `decisao` / `conceitos` / `recomendacao` (opportunity, ideation, concept-sprint) |
| Dentes: matriz, mapa da crise, paridade, `_fonte_defect`; aviso de sizing | D:1094-1555 | puro | específico do template; `_fonte_defect` é genérico |
| Claims, projeção, legenda da matriz, inventário de fontes, `_build_meta`, `_degradacao`, `_contexto_do_template` | D:1657-2086, D:3559-3622 | puro (os títulos vêm do banco) | genérico |
| Prompts e hints | D:2091-2484 | texto | genérico + hints por chave |
| `_structure_fragment` (2 tentativas), foco (`_SECTION_SOURCES`), ondas (pool de 4), `_ensure_decisao`, `_ensure_parity`, `_ensure_matriz_parity`, `_repara_headline` | D:2568-3350, D:3625 | chama o LLM | misto |
| Gate: dentes, juiz, UM reparo, reconfere | D:3353-3534, D:3666-3725 | chama o LLM | genérico |
| `build_deliverable` | D:3728-3953 | chama o LLM | genérico |
| Juiz: `derive_verdict`, maioria, `_response_format` strict, amostras e releitura, rebaixamento de acusação sem lastro, grounding | V (1065 linhas, lógica real ~500) | puro e LLM | genérico |
| Chat | A rota viva é a v1 (`routes/sessions.py:632-681`, `engine/runner.py:851`). O contexto é `## {fase}\n{texto}` sem teto, o histórico é `role: text`, e a resposta só é gravada depois que volta. Erro vira `_(resposta indisponível: …)_`. Tabela `chat(session_id, ordinal, role, text)`. | LLM e IO | genérico |

**Quirks que mudam a saída e precisam ser mantidos:**

1. `_PREMISSA_TAG_RE` é redefinido em D:1175 e é essa versão que o `_clean_refs` usa.
2. `_opcionais: []` sobrevive na análise e aparece na projeção.
3. Os dentes só rodam com o gate ligado. Os `_ensure_*` rodam sempre.
4. O título não tem chamada própria: sai do fragmento de escalares.
5. A síntese **não** usa `response_format`, de propósito, para preservar o cache de prefixo (D:2451).

**Settings da v2:**

| Setting | Valor |
|---|---|
| `SYNTH_MAX_TOKENS` | 4000 |
| `SYNTH_PRIOR_SECTION_MAX_CHARS` | 5000 |
| `SYNTH_PRIOR_MAX_CHARS` | 24000 (120000 no perfil de nuvem) |
| `SYNTH_PRIOR_FOCUS` | 1 |
| `GATE_SAMPLES` | 0, que significa usar o valor do manifesto (1) |
| `GATE_JSON_SCHEMA` | auto |
| `PRIOR_DIRECT_SYNTHESIS` | 3 |

`JUDGE_TEMPERATURE` é 0.0 (0.3 com amostras), mas a temperatura não é enviada a modelos gpt-5.

## 4. Entradas do run que faltam no v4

1. **Contribuições cruas por fase.** Ficam nos steps LENS (`{text, ok, agent_name, role, seat_key}`) e precisam ser remontadas por fase. A fonte primária do fallback da matriz são as linhas `NOTA <Lente> — <conceito>: n` das contribuições da fase `converge-decision-matrix`.
2. **`PhaseSpec.artifact`.** O nome do trilho, por exemplo `04-refinamento`, não existe no `PhaseSpec`, embora a coluna `squad_phase.artifact` exista. É usado no corpus de grounding e na âncora das fontes.
3. **Fontes citáveis por lente.** O `MaterialInventory.citable_refs` existe, mas não é persistido. A coluna `orch_run_step.citations` existe e está livre para isso. Sem esse dado, o `_fonte_defect` fica desligado.
4. **Chat.** Não há tabela, e é preciso uma migration `orch_*`.
5. **Porta LLM.** Faltam o papel `SYNTHESIS`/`JUDGE` (ou reaproveitar `ORCHESTRATOR`), o `temperature` e o `model_id` do juiz (`judge_model` passa por `MODEL_ALIASES`).

## 5. Testes do legado reaproveitáveis como paridade

**Puros:**

| Arquivo | Testes |
|---|---|
| `test_v2_deliverable_reconcile.py` | 55 |
| `test_v2_deliverable_coercao.py` | 15 |
| `test_v2_deliverable_regex.py` | 14 |
| `test_v2_regex_restantes.py` | 14 |
| `test_clean_refs_regex.py` | 13 |
| `test_v2_verification.py` | 30 |
| `test_gate_rubrica_frontmatter.py` | 4 |

**Com stub de provider:**

| Arquivo | Testes |
|---|---|
| `test_v2_deliverable_build.py` | 21 (o parametrizado `test_toda_receita_renderiza_com_o_proprio_exemplo` é golden do render) |
| `test_v2_repara_headline.py` | 3 |

**Chat:** `test_routes_sessions_tenant.py:72-73, 290-315`.
