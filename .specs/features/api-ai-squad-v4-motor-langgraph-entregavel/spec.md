# api-ai-squad-v4: entregável, quality-gate, chat e rotas do canvas (onda 2 do motor graph)

**Escopo:** Complex. Decisões em `context.md`, pesquisa em `pesquisa.md`. Depende da onda 1 (AD-24).

## Problema

A sessão do motor `graph` termina com o readout da síntese em markdown, e o canvas descarta esse
formato: o entregável nativo (abas, matriz, verificação, chips de fonte) nunca aparece. Além disso,
várias rotas do canvas respondem 404 no v4: chat de follow-up, chips de fonte, rename/delete e rerun.

## Objetivo

Portar o entregável da v2 para o v4, junto com o quality-gate, o grounding, o reparo e o chat, e
servir as rotas do canvas que faltam. A fonte de dados é só o que o admin do v4 grava (E-4), e o
front é ajustado para os caminhos novos (E-2, E-3).

## Fora do escopo

- **Gate HITL** (`approve`, `hitl` e frame `gate`): o motor `graph` não pausa.
- **`logs.md`** de auditoria: não existe nem no legado.
- **Evento de custo para o api-app.**
- **Entregável no motor `loop`** (E-5).
- **Exibir `degraded` no front:** o front nunca exibiu esse campo, e isso segue igual.

## Requisitos

### Entregável (DLV)

| ID | Requisito |
|---|---|
| DLV-01 | Depois da última fase, um run `graph` cujo squad tem `readout_template` monta o entregável. O fluxo é o da v2 `build_deliverable`: fragmentos tirados do `context_schema`, onda 1 (`decisao` e `conceitos`), vencedora, onda 2, `_finaliza`, `_repara_headline`, fallbacks `_ensure_*`, gate, render e degradação. |
| DLV-02 | O template, o `context_schema` e os partials (`category='partial'`) vêm das versões publicadas do `ai_crew`. O render usa Jinja com `DictLoader` (path e basename, recusando basename ambíguo), `ChainableUndefined`, `autoescape` e os filtros `clean_refs` e `committee_order`. |
| DLV-03 | A estruturação de cada fragmento usa os prompts verbatim da v2: `_SYNTH_SYSTEM`, `_section_prompt`, hints e extras. Faz 2 tentativas, sem `response_format`, com o parser tolerante. Cada onda roda até 4 fragmentos em paralelo. |
| DLV-04 | O prior do entregável é `compose_prior` sobre todas as fases, com `direct=3`, `_cap_prior` pelos nomes reais e foco por `_SECTION_SOURCES`. |
| DLV-05 | O pós-processamento determinístico é portado **literalmente**, inclusive os quirks de `pesquisa.md` §3. Os goldens do legado (com stub do provider) batem o JSON final e o HTML. |
| DLV-06 | O contexto do template traz `meta` (com `recipe` = `recipe_origin`, para o `KIND_BY_RECIPE` do front), `**analysis`, `fontes`, `avisos_deterministicos`, `degradacao` e `verificacao`. |
| DLV-07 | É fail-soft (E-9). Falha de estruturação ou de render degrada o entregável (`degraded`, `motivo`). Erro terminal falha o run. O entregável é gravado num step `DELIVERABLE` com artefato `{html, data, degraded, degraded_reason, panel_ok, panel_total, missing_slots}`. Na retomada, um entregável `SUCCEEDED` não é refeito. |
| DLV-08 | Um squad sem `readout_template` termina como na onda 1, com o readout em markdown da síntese. |

### Quality-gate e grounding (QG)

| ID | Requisito |
|---|---|
| QG-01 | Com `quality_gate_enabled`, rodam os dentes (`_matrix_integrity_defect`, `_mapa_integrity_defect`, `_fonte_defect`) e o juiz `verify_deliverable` sobre a projeção. A rubrica é o corpo do método `quality_gate_rubric`. O juiz usa a mesma severidade, a mesma maioria e o mesmo rebaixamento de acusação sem lastro, e devolve o veredito por `derive_verdict`. |
| QG-02 | O grounding (`ground_claims`) roda sobre os artefatos das fases, cada um com o cabeçalho `"{artifact or phase_id}.md — {nome}"`. |
| QG-03 | Uma reprovação dispara **um** reparo de todos os fragmentos, com as instruções de reparo, seguido de reconferência. Se a reprovação persistir, o motivo vai para `degraded_reason`. |
| QG-04 | O modelo do juiz é `quality_gate_judge_model` resolvido por `MODEL_ALIASES`. Sem ele, usa o deployment de síntese. Há 1 amostra (sem setting no banco), schema strict quando o provedor suporta e fallback para texto. |
| QG-05 | `_fonte_defect` usa as fontes citáveis por lente, persistidas no step LENS (`citations`), e o acervo `slug/arquivo.md` do `ai_crew`. |

### Entradas que faltam (IN)

| ID | Requisito |
|---|---|
| IN-01 | `PhaseSpec.artifact` passa a ser lido de `squad_phase.artifact`. O mapper, o codec do cache e o fake mudam juntos. |
| IN-02 | O step LENS grava em `citations` as refs citáveis daquela lente: as abertas pela ferramenta ou as injetadas. |
| IN-03 | Um builder de entradas remonta, por fase, as contribuições cruas a partir dos steps LENS (`### Nome (papel)` e o texto), na ordem dos assentos. |

### Chat e rotas do canvas (RT)

| ID | Requisito |
|---|---|
| RT-01 | `POST /squad/v1/session/{id}/chat` recebe `{question}` e responde `{answer}`. Usa `_CHAT_SYSTEM` e o contexto `## {fase}\n{texto}` (ou o readout), mais o histórico `role: text`. Grava a pergunta e a resposta só depois da resposta. Erro não terminal responde com `_(resposta indisponível: …)_`. O `GET` devolve o histórico `[{role, text}]` do tenant, ou 404. Exige escopo de run do tenant. |
| RT-02 | `GET /squad/v1/knowledge/{dossie}/{arquivo}` devolve `{ref, titulo, markdown, dossie, arquivo}` da slice publicada que o tenant vê (`clean_slice_body`). Inexistente responde 404. |
| RT-03 | `PATCH /squad/v1/session/{id}` com `{challenge}` responde `{session_id, challenge}`. `challenge` vazio responde 422 e run inexistente no tenant responde 404. O efeito é o do legado: renomeia o desafio exibido. |
| RT-04 | `DELETE /squad/v1/session/{id}` segue o comportamento do legado: confere o status permitido e apaga o run com steps, artefatos e chat. Responde 404 fora do tenant. |
| RT-05 | `POST /squad/v1/session/{id}/rerun` só vale para runs `error` ou `interrupted` (senão 409). Recoloca o run na fila, retomando pelos passos `SUCCEEDED`. Responde `{session_id, status, resumed_from_phases}`. |
| RT-06 | **Front:** `squad-engine.ts` aponta chat, knowledge, rename/delete e rerun para as rotas novas. O `SourceChips` passa o token. Os tipos e os testes do front são ajustados, seguindo o skill `aira-front`. |

### Stream e detalhe (ST)

| ID | Requisito |
|---|---|
| ST-01 | Um run `graph` com entregável manda no `ended` o `readout = html`, `readout_format: "html"`, `degraded`, `panel_ok`, `panel_total` e `data`. O detalhe devolve `deliverable: {html, degraded, panel_ok, panel_total, data}`. Nenhum frame carrega provider, modelo, tokens ou prompts. |
| ST-02 | O plano do SSE ganha a fase sintética `__deliverable__` ("Entregável") quando há template, como a cauda da v2. |

## Critérios de aceite

1. Um run `graph` do `opportunity-committee` cadastrado pelo admin, com LLM fake, termina com `ended.readout_format=="html"`, um `data` com `meta.recipe=="opportunity-committee"` e `titulo`, e o detalhe consistente.
2. Os goldens de paridade batem: os testes puros do legado portados e o render dos 7 readouts com o próprio `context_schema`.
3. Com o gate ligado e o juiz fake reprovando, ocorre exatamente um reparo; reprovação persistente gera `degraded_reason`.
4. Chat, knowledge, rename, delete e rerun passam nos e2e. O front chama os caminhos novos e passa no gate do `aira-front`.
5. Gate do v4 verde: lint, mypy, import-linter, cobertura ≥ 85% e os testes de integração e e2e afetados.
6. Smoke `external` com Azure: uma sessão curta com template termina com `data` e veredito.
