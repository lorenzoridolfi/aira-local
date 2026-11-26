# api-ai-squad-v4 — motor de sessão em LangGraph: decisões do usuário (09/10/2026)

Pesquisa de origem: `legado-execucao-e-prompts.md`, que mapeia a execução e os prompts verbatim do
`apps/api-ai-squad`, motores v1 e v2. Os resultados da leitura do v4 estão resumidos em `design.md` §1.

## Gray areas decididas

| ID | Pergunta | Decisão |
|---|---|---|
| D-1 | Como o LangGraph entra no v4. A FONTE §3 e §15 proíbem LangGraph no MVP, mas preveem a troca pelo `RunExecutor` | **Um novo `RunExecutor` em LangGraph.** O motor atual (`RunEngine`, laço orquestrador-decide) fica e é escolhido por run. O que já existe continua igual: rotas, scheduler, lease, `orch_run`, SSE e `LlmGateway`. O checkpoint fica no **nosso** `orch_run_step`, sem `PostgresSaver`. **Supera** a restrição da FONTE §3 e §15 para este motor. |
| D-2 | Até onde vai o LangChain | **Só no adaptador.** `AzureChatOpenAI` (`langchain-openai`) fica atrás da porta `LlmGateway`, em `infrastructure/llm`. O domínio e o application continuam sem LangChain, garantido pelo import-linter. Usage, custo, preço e retentativa seguem como hoje. |
| D-3 | Escopo | **Onda 1 (esta spec):** as fases da receita e a síntese em markdown, com todos os prompts de fase do legado. **Onda 2 (outra spec):** entregável por template e fragmentos, quality-gate, grounding, reparo e chat. |
| D-4 | ~~Migration no `ai_crew` a partir do `crew_data`~~ **(revisada em 09/10/2026)** | **O motor usa só a estrutura de dados do v4, a que o admin do workflow grava** (`/api/v1/admin/squads`, `agents`, `methods` e `dossiers`, mais `orch_*_settings`). Não haverá coluna nova no `ai_crew` nem leitura do `crew_data`. O que a v2 lia da receita e não existe nessa estrutura (`fields`, `inject`, `units`, `unit` e `units_from`) **não é portado**: o motor aplica os defaults da v2 (ver D-10). |

## Decisões derivadas, tomadas pelo agente e revisáveis

| ID | Decisão | Por quê |
|---|---|---|
| D-5 | O grafo LangGraph vive em `infrastructure/engine/graph/` como adaptador do `RunExecutor`. Os nós chamam serviços de fase do `application/engine/phases/`, que não dependem de framework. | LangGraph é framework, como o FastAPI. O comportamento (prompts, consolidação, prior) fica testável em unit com os fakes, sem LangGraph. |
| D-6 | Paridade com o comportamento **efetivo** da v2. Como as primitivas não existem no disco, `mode=""`: a regra de "não decidir" entra sempre, todo método passa pelo filtro de modo e vale a regra de tag padrão. | É o que roda hoje em dev. Ligar o `mode` mudaria a saída sem que ninguém tivesse pedido. |
| D-7 | O motor fica gravado no run (`orch_run.engine`: `loop` ou `graph`). O default vem de `RUN_ENGINE_DEFAULT`. | Um run retomado depois de restart precisa voltar ao mesmo motor. |
| D-8 | ~~Migration do `ai_crew` no alembic do legado~~. Removida pela D-4 revisada. O v4 só **lê mais colunas** no mirror de orquestração, colunas que o admin já grava. | Fonte única: o admin do v4. |
| D-9 | `squad_phase.budget` **não** é teto de palavras no motor `graph`. No admin do v4 ele está documentado como "Máximo de delegações na etapa", que é semântica do motor `loop`. O teto por lente vem de `SPAWN_WORD_CAP`. | Evita que um "2 delegações" digitado no Estúdio vire "2 palavras". Hoje todo `budget` publicado é nulo. |
| D-10 | Defaults da v2 quando a receita não declara: `direct` = 3 na síntese e 1 nas demais; prior com todas as fases; sem `record` nem `lens`; `units` = 1; sem contrato de saída por campos; `consolidate` nulo vale `synthesize`. | É o caminho da v2 para receita sem esses campos. |
| D-11 | `participants` aceita as três formas que o Estúdio grava: `all`, slug de agente e `role_id` (`phase-writer.ts`, `seatInPhase`). O motor usa a mesma regra. | Exemplo: no squad 24, a fase 1 lista slugs de agentes e não papéis. |
| D-12 | `writer` é derivado: o Estúdio grava o resultado de `consolidate` + `participants`. O motor **não** o lê como instrução; segue `consolidate`. | O Estúdio documenta essa regra em `phase-writer.ts`. |
