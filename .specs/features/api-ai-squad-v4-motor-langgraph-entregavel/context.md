# Onda 2: decisões

Base: onda 1 (`../api-ai-squad-v4-motor-langgraph/`, AD-24). Pesquisa em `pesquisa.md`.

## Do usuário (09/10/2026)

| ID | Decisão |
|---|---|
| E-1 | A onda 2 cobre o entregável por template, o quality-gate (juiz), o grounding, o reparo e o chat. |
| E-2 | O chat fica em `/squad/v1/session/{id}/chat` (`POST {question}→{answer}` e `GET` do histórico), seguindo o padrão das outras rotas de sessão. O **front passa a apontar para lá**. |
| E-3 | Também entram as rotas do canvas que hoje dão 404 no v4: **knowledge** (chips de fonte), **rename e delete** da sessão e **rerun**. O front também é ajustado para elas. |

## Do agente (revisáveis)

| ID | Decisão | Por quê |
|---|---|---|
| E-4 | Os dados vêm só do que o admin grava (regra da onda 1). O template e os partials vêm de `visual_artifact_version`, a rubrica de `method_version` (`quality_gate_rubric`) e as fontes de `dossier_slice*`. | Já está tudo no banco (`pesquisa.md` §1). |
| E-5 | O entregável roda **só no motor `graph`**, como nó do grafo depois da última fase (`deliverable`). O motor `loop` continua como está. | É o motor que produz as fases no formato da v2. |
| E-6 | Paridade com o comportamento efetivo da v2: quirks preservados, síntese em texto com parser JSON tolerante e sem `response_format`, juiz com schema strict quando o provedor suporta. | O cache de prefixo e a saída ficam iguais (`pesquisa.md` §3). |
| E-7 | Rotas novas seguem o prefixo do v4. Ficam `/squad/v1/session/{id}/chat`, `PATCH`/`DELETE /squad/v1/session/{id}`, `POST /squad/v1/session/{id}/rerun` e `GET /squad/v1/knowledge/{dossie}/{arquivo}`, todas com JWT. Os contratos de corpo são os do legado. | Mesmo padrão de E-2. Só o `/stream` fica sem JWT no gateway. |
| E-8 | O `ended`/detalhe sai com `readout_format: "html"`, `readout = html` e `degraded`/`panel_ok`/`panel_total`/`data`, como a v2. Sem template, ou com falha de render, o run segue `markdown` (o comportamento da onda 1). | É o caminho principal do canvas (`data` → entregável nativo). |
| E-9 | O entregável é fail-soft. Uma falha de estruturação ou do juiz degrada o entregável (`degraded=true`, `motivo`) mas não falha o run. Um erro terminal do provedor (401, 403 ou quota) falha o run. | Paridade com a v2. |
