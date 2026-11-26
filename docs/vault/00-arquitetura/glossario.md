---
tipo: glossario
tags: [arquitetura, normativo, vocabulario, v4]
aliases: [Glossário canônico, Vocabulário, Glossário]
data: 2026-11-03
versao: v4
fontes: [skills/aira-ux-writing/KNOWLEDGE.md e knowledge/*.md, apps/web/src/lib/ui/glossary.ts, apps/web/src/features/aira-squad, apps/api-ai-squad/app/modules, apps/api-ai-squad/migrations/versions, apps/api-ai-squad/docs/decisions.md]
---
# Glossário: cada nome na tela, no banco e no código

> [!abstract] A regra
> Cada conceito vive em três lugares, e cada lugar tem o seu nome:
> - **Tela (falado):** o vocabulário do produto. É o que a pessoa vê, o que se fala na reunião e o que este vault escreve.
> - **Banco:** a tabela e a coluna onde a v4 guarda a coisa (o acervo no schema `ai_crew`, a execução nas tabelas `orch_*`).
> - **Código:** a classe ou o campo na v4. Fica em inglês; renomear código só para casar com a tela é custo sem ganho.
>
> Quando a tela e o código discordam, a tela manda no texto que a pessoa lê, e o código fica como está. As decisões de termo de tela, com data, estão na skill `aira-ux-writing`.

> [!info] Legenda
> 🎯 = a tela da Flint já usa o termo, mas o backend é alvo nesta branch (o backend aqui é o da `develop`, até a AD-35 e a migration `v4_0017`). A spec está em `docs/handoff-backend/` (comece pela 42); nessas linhas, banco e código são os nomes da spec, não código que já existe.

## 1. Composição: o squad e o que vive dentro dele

| Tela | Banco | Código | Nota |
|---|---|---|---|
| **squad** | `ai_crew.squad` + `squad_version` | `SquadBody`, `Workflow` | A peça de topo. "Workflow" é o nome técnico do ciclo de versões do squad. Ver [[squad]] |
| **Rascunho** · **Ativa** | `squad_version.status` (`draft`/`published`) + `squad.published_version_id` | `VersionStatus` | Na tela, nunca "publicado". A versão ativa é imutável |
| **processo** | as fases da versão | `steps`, `phases` | Nunca "receita" na tela |
| **fase** | `ai_crew.squad_phase` | `PhaseSpec`, `WorkflowStep` | Ver [[fase]] |
| **elenco** · **mesa** | os assentos da versão | | Quem está na mesa |
| **assento** | `squad_seat` (+ `squad_role` e `squad_expert`, gravados em paralelo) | `SquadSeat` | O lugar no elenco: quem senta, foco, dossiê. Nunca "papel". Ver [[assento]] |
| **foco do assento** | `squad_seat.focus` | `focus` | O que o assento pede, não o que o agente é |
| **especialista** | | | O agente sentado num squad |
| **orquestrador** · título do orquestrador | `squad_version.orchestrator_title` | `DEFAULT_ORCHESTRATOR_TITLE` | Vazio: a tela mostra "Orquestrador" e o motor usa "Facilitador" (ver colisões). Ver [[orquestrador]] |
| **Regras do squad** | `squad_version.posture` | `posture` | Regras sempre ativas da condução |
| **Decisão que esta sessão apoia** · **Objetivo final** · **Resultado esperado** | `objective_decision` · `objective_goal` · `objective_truth` | | Formam o **contexto estratégico** (`context_strategic`), que só o orquestrador recebe |
| **Contexto** | `squad_version.context` | `context` | Vai a todos |
| **tarefa** · tarefa por assento | `squad_phase.task` · `squad_phase.tasks` | `task`, `role_guidance` | A do assento vence quando existe |
| **forma de interação** | `squad_phase.primitive` | `PhaseSpec.primitive` | A tela fala a família: **Em paralelo, sem se ver**, **Convergir**, **Em turnos**; o código (`parallel-inquiry`...) nunca aparece. Ver [[forma-de-interacao]] |
| **A fase tem validação humana (HITL)?** | `squad_phase.hitl` (`nunca`/`manual`/`sempre`) | `HumanReview`, `PhaseSpec.pauses` | Ver [[validacao-humana]] |
| **Métodos que as lentes recebem**: Todos · Nenhum · Até N | `orch_phase_settings.inject_methods` (`null`/`0`/N) | `inject_methods` | O corte de repertório por fase |
| **Teto (palavras)** | `squad_phase.budget` | `budget` | 🟡 o motor `graph` ignora; o `loop` lê como teto de delegações |
| **Verificação final** · **Critério** | `squad_version.quality_gate_enabled` · `squad_method` com `link_kind='quality_gate_rubric'` | `GateConfig`, `Judge` | Ver [[verificacao]] |
| **Roteiro de chat** 🎯 | `squad_version.chat_script` (nota 41) | `ChatScriptLine` | A régua do chat. Nunca "script", "cenários de teste" ou "casos" na tela. Ver [[roteiro-de-chat]] |
| **Ensaio** 🎯 | (não grava) | nota 41 §3.7 | Selos **Atende** / **Não atende** |
| **Sugerir squad** 🎯 | (não grava) | nota 44 §3.1 | O compositor, com três modos: compor, completar e completo (AD-49 a criar). Ver [[compositor]] |
| **Sugerir elenco** 🎯 | (não grava) | `choose_cast` (nota 44) | O modo completar do Sugerir squad: vai escolher só quem senta nos assentos vagos. Hoje existe só a rota antiga (`SuggestCastUseCase`), sem tela |
| **lacuna** (na proposta) | | `CastGap`, `NewLens` | Assento que o acervo não preenche; vira agente novo em rascunho |
| **Ver N pendências** · revisão da composição | (front) | `ValidationDialog`, `studio-validate.ts` | Separa erro de recomendação |
| **Salvar squad** · **Salvar rascunho** | | | Ver [[squad-studio]] |
| **audiência**: **Interno** · **Todos os clientes** · **N clientes** | `squad.all_clients` + `squad_tenant` | `SquadAudience` | Quem vê e roda o squad. Ver [[audiencia]] |

## 2. Repertório: agente, método, dossiê

| Tela | Banco | Código | Nota |
|---|---|---|---|
| **agente** · Especialista · Stakeholder · Pensador | `ai_crew.expert` + `expert_version` (`archetype`) | `AgentBody`; a API diz `agent` | O banco diz `expert`, a API e a tela dizem agente. Ver [[agente]] |
| **lente** · Ponto de vista · Raciocínio | `expert_version.persona` | `persona` | **Só do agente**. É o system prompt dele |
| **repertório** (Métodos, Dossiês) | `expert_method`, `expert_dossier_line*` | `SeatMethod`, `SeatSlice` | Ver [[02-repertorio]] |
| **Tensões** | `expert_tension` | `tensions` | Só a sugestão de elenco lê |
| **método** · Tipo · Modos | `ai_crew.method_version` (`kind`, `modes`) | `MethodBody` | Ver [[metodo]] |
| **Componentes · N** (do método) | `method_version.gera` | `generates` | Os componentes que o método produz |
| **dossiê** | `ai_crew.dossier` + `dossier_version` | `Dossier` | A pasta. Ver [[dossie]] |
| **documento** (do dossiê) | `dossier_slice` + `dossier_slice_version` | `DossierSlice` | O **recorte**. Na tela, nunca "slice". Ver [[recorte]] |
| **acervo** · acervo compartilhado · do cliente | `tenant_id IS NULL` · preenchido | `LibraryScope` | O conjunto das peças. "Biblioteca" é a superfície de navegação. Ver [[acervo]] |
| **Personalizado para {cliente}** | mesmo endereço, `tenant_id` do cliente | `copia-do-cliente.ts` | A cópia do cliente vence a compartilhada |
| **Arquivar** · em uso | `archived_at` | `ArchiveEntity`, `UsageQuery` | Peça em uso não se arquiva |
| **participantes** (Todos, Especialistas, Stakeholders, Personas) | `expert*` + `personas.*` | `ParticipantReader` | A galeria que junta agentes e personas. Ver [[participantes]] |

## 3. Entregável

| Tela | Banco | Código | Nota |
|---|---|---|---|
| **entregável** | `orch_artifact` do passo `DELIVERABLE` | `Deliverable`, `readout` | Nunca "readout" na tela. Ver [[entregavel]] |
| **template** do entregável | `visual_artifact` de categoria `readout`, ligado por `squad_visual_artifact` | `readout_template`, `ReadoutBundle` | O documento pronto desenhado pela MJV |
| **Estrutura** · **Nome da estrutura** | `squad_version.deliverable_layout` (`nome` 🎯 nota 40, `cabecalho`, `abas`) | `deliverable_layout`; na sessão, `meta.forma` 🎯 nota 39 | As abas e os componentes que o squad entrega. Nunca "layout" na tela |
| **componente** | `visual_artifact` de categoria `modulo` 🎯 (nota 39) | `componentes.py` 🎯 (nota 39), `MODULOS` no front | A menor parte do entregável, com contrato. Antes chamado **módulo**. Ver [[modulo]] |
| **Verificado** · **com ressalvas** · **Reprovado na verificação** | `data.verificacao.veredito` | `Verdict` | Ver [[veredito]] |
| **Baixar .md** · **Baixar PDF** | | `handleDownload` | "Compartilhar" saiu em 23/10/2026 |

## 4. Execução

| Tela | Banco | Código | Nota |
|---|---|---|---|
| **sessão** | `orch_run` | `Run` | No código, "run" = sessão. Ver [[sessao]] |
| **Em andamento** · **aguardando sua resposta** · **Na fila · N à frente** · **Erro na execução** · **Interrompido** | `orch_run.status` | `RunStatus`; o status legado da tela é `queued`, `running`, `awaiting`... | Sessão na fila sem ninguém à frente aparece como em andamento |
| (sem tela) **passo executado** | `orch_run_step` | `RunStep`, `StepKind` | Tipos `ORCHESTRATION`, `LENS`, `TURN`, `PHASE`, `DELIVERABLE`, `TASK`. Ver [[passo]] |
| (sem tela) **motor** | `orch_run.engine` (`graph`/`loop`) | `RunEngineKind` | Ver [[motor]] |
| (sem tela) **executor** · worker · posse | `lease_owner`, `lease_expires_at` | `RunScheduler`, `BackgroundWorker` | Ver [[executor]] |
| (sem tela) **enquadramento** | a fase `frame-challenge` | | Na tela essa fase chama **Triagem** (ver colisões) |
| (sem tela) **convocação** | passo `ORCHESTRATION` `:convene` | `Convocation` | O orquestrador escolhe quem trabalha na fase |
| (sem tela) **lente** (o trabalho de um especialista numa fase) | passo `LENS` | `run_lens` | |
| **artefato de fase** | passo `PHASE` + `orch_artifact` | `PhaseArtifactContent` | O registro consolidado da fase. Ver [[artefato-de-fase]] |
| **consolidação** | `squad_phase.consolidate` | | `synthesize` · `record` · `none` (`transpose` roda como `synthesize`) |
| **Rodar de novo** | o mesmo run volta à fila | `requeue_for_rerun` | Retoma uma sessão interrompida. Não cria versão |
| **Em edição por {nome}** 🎯 | `orch_run.lock_*` (nota 41) | `SessionLock` | Uma pessoa por vez na sessão |

## 5. A pessoa na sessão

| Tela | Banco | Código | Nota |
|---|---|---|---|
| **validação humana** · HITL · pausa · gate | `orch_human_request` aberto, run `WAITING_HUMAN` | `SessionGate`, `paused_gate` | O detalhe mostra `status: "awaiting"`. Ver [[validacao-humana]] |
| **pergunta do gate** | passo `ORCHESTRATION` no slot antes da fase | `GateQuestion` | 2 a 4 opções, a primeira recomendada |
| **Aprovar e continuar** · ajuste | `orch_human_request.answer` | `compose_gate_answer` | Entra no material das fases seguintes como "Ajuste do facilitador" |
| marco da fase (`framing`, `winner`) | `squad_phase.gate` | `gate_kind` | Só muda o título do card; quem decide a pausa é o `hitl` |
| **chat** · a voz da **Flint** | `orch_chat` | `chat_system` | A Flint fala pelo squad inteiro. Ver [[chat-da-sessao]] |
| destino da mensagem 🎯 | `orch_chat.intent` (nota 43) | nota 43 §5 | `pergunta`, `contexto_novo`, `ajuste_forma`, `ajuste_conteudo`, `ajuste_premissa`, `acao`, `fora_do_escopo` |
| momento 🎯 | `orch_chat.moment` (nota 43) | `ChatMoment` no front | `rodando`, `gate`, `entregue` |
| contexto novo · contexto acrescentado 🎯 | `orch_run_context` (nota 43) | `RunContext` | Entra na primeira fase que ainda não começou |
| proposta de refazer · **Confirmar e começar a versão nova** 🎯 | `orch_chat.effect` (nota 43) | nota 43 §5 | Ver [[linhagem]] |
| **versão** · **Histórico de versões** 🎯 | (nota 43) `orch_run.version_number`, `root_run_id`, `parent_run_id`, `derivation` | `Derivation`, `Run.derive` | Cada refazer é uma versão nova da sessão |

## 6. Cliente e conhecimento

| Tela | Banco | Código | Nota |
|---|---|---|---|
| **cliente** | `tenant_id` | `tenant`, `x-customer-id` | Na tela, sempre "cliente", nunca "tenant" |
| **Nenhum cliente** (seletor do Studio) | sem `x-customer-id` | `unscoped` | Age no acervo compartilhado |
| **contexto do cliente** · **Diretrizes** · **Tom e regras** | `client_layer_doc` com `kind='diretrizes'` | `ClientLayer` | Nunca "personalização do cliente" na tela. Ver [[camada-do-cliente]] |
| **Documentos de {cliente}** | `client_layer_doc` com `kind='documento'` | `ClientLayerDoc` | |
| **Como o agente vê** 🎯 | (derivado) | `client_reference_block` | O bloco que o motor injeta, como ele chega. A tela existe; a prévia no servidor é 🎯 (nota 44 §3.3) |
| personalizar (sem tela) | `squad.personalizar` | `SetSquadPersonalizar` | Liga a injeção da camada do cliente no squad |
| **anexo** | `orch_document` com `kind='attachment'` | `AttachmentType` | Ver [[anexo]] |
| contexto dos documentos anexados | `orch_run.input.challenge_context` | `prompt_challenge` | O resumo dos anexos, junto do desafio |
| corpus do cliente · base de conhecimento | `orch_document`, `orch_chunk` | `KnowledgeScope` | O RAG. Ver [[corpus-do-cliente]] |
| (ferramentas da lente) | | `abrir_dossie`, `abrir_metodo`, `buscar_conhecimento` | |
| **Triagem** · seleção do squad (home) | (não persiste) | `SuggestSquadsUseCase`, `TriageView` | Ver [[triagem]] |

## 7. Plataforma

| Tela | Banco | Código | Nota |
|---|---|---|---|
| **Exportar relatório** de uso da IA | `orch_llm_call` | `ExportLlmUsageReport` | Só `mjv-admin`, sem o nome do modelo. Ver [[consumo-de-llm]] |
| ledger de custo | `llm_usage_events` (api-app) | `UsageReportingLlmGateway` | |
| log de chamadas | `orch_llm_call` | `CallLoggingLlmGateway` | Toda chamada, com o prompt exato |
| papel da chamada | `orch_llm_call.call_role` | `LlmCallRole` | orquestrador, especialista, autoria, triagem, síntese, juiz, chat |
| limites da sessão | `orch_run.limits`, `orch_run.usage` | `RunLimits` | Ver [[chaves-da-sessao]] |
| avaliação de qualidade · linha de base 🎯 | `.tasks/avaliacao-de-qualidade-v4/` (nota 45) | `scripts/avaliacao_qualidade.py` (nota 45) | Ver [[avaliacao-de-qualidade]] |

## 8. Colisões: a mesma palavra para coisas diferentes

São as minas do mapa. Convergir sinônimo é fácil; desfazer homônimo dói depois.

| Palavra | Sentido 1 | Sentido 2 | Regra |
|---|---|---|---|
| **triagem** | a **home** que sugere squads para um desafio ([[triagem]]) | a **primeira fase** de um squad, em que o orquestrador enquadra o desafio sozinho (`frame-challenge`) | Na tela as duas aparecem como "Triagem". Em texto, qualifique: "a triagem da home" e "a fase de triagem" |
| **orquestrador** · **facilitador** | o nome do papel na tela e no vault: **orquestrador** | o título padrão que o motor usa quando o squad não dá título: "Facilitador"; e o rótulo do ajuste do gate no prompt ("Ajuste do facilitador") | Na tela e no texto, orquestrador. "Facilitador" é título possível de um squad, não o nome do papel |
| **gate** | a **pausa** de validação humana (`hitl`) | o **marco** da fase (`squad_phase.gate`: `framing`, `winner`), que só dá título ao card e serve de critério no motor `loop` | Falado: **validação humana** ou **pausa**; o marco é detalhe de código |
| **verificação** · **validação** | **verificação final**: o juiz lê o entregável ([[verificacao]]) | **validação humana**: a pessoa aprova uma fase ([[validacao-humana]]) | Nunca troque uma pela outra |
| **lente** | o **ponto de vista** do agente (`persona`) | o **trabalho** de um especialista numa fase (passo `LENS`) | Na tela, lente é só do agente. O passo `LENS` é nome de código |
| **módulo** · **componente** | o nome antigo, ainda em código do front (`MODULOS`, `readout-modules/`) | o nome de hoje no servidor e na tela | Escreva **componente** |
| **versão** | a **versão do squad** (rascunho, ativa) | a **versão da sessão** depois de refazer 🎯 | Qualifique sempre: "versão do squad", "versão do entregável" |
| **rodar de novo** · **refazer** | **Rodar de novo**: a mesma sessão interrompida volta à fila | **Refazer** 🎯: uma sessão concluída gera uma versão nova a partir de uma fase | São coisas diferentes; refazer cria linhagem |
| **passo** | os passos do **ciclo** do orquestrador no PRD (situar, decidir, convocar, receber, conferir, registrar) | o **passo executado** gravado (`orch_run_step`) | Qualifique: "passo do ciclo" e "passo executado" |
| **fila** | na tela antiga, a lista de fases do bloco Processo | a **fila do cliente**: sessões esperando a vez | Na sala, "Na fila · N à frente" é a fila do cliente |
| **biblioteca** | a superfície de navegação (`/canvas/library`) | o conjunto curado de peças | O conjunto se chama **acervo** |
| **expert** | o nome do agente no banco (`expert`) | o tipo `archetype='expert'` (Especialista) | Na tela, agente; "Especialista" é um dos tipos |

## 9. O que é proibido em texto de tela

| Nunca | Sempre |
|---|---|
| receita | processo |
| papel | assento |
| lente do assento | foco do assento |
| slice | documento |
| `parallel-inquiry` e os outros códigos de primitiva | Em paralelo, sem se ver · Convergir · Em turnos |
| readout | entregável |
| layout | estrutura |
| módulo | componente |
| tenant | cliente |
| publicado (estado do squad) | Ativa |
| aviso (na revisão de composição) | recomendação |
| personalização do cliente | contexto do cliente |
| script, cenários de teste (do chat) | roteiro de chat |
| o nome do modelo ou do provedor de IA | nada: o cliente nunca vê o modelo |

## 10. Nomes que saíram

Estes nomes aparecem em documentos antigos e **não existem na v4**: `crew_data`, `squad.yaml`, tabelas `crew_*`, `CREW_EXECUTOR`, `session_steps`, `/squad/v2/sessions`, `/squad/v3/*`, modo **Manual / Auto**, "A validação é obrigatória para o usuário" (o checkbox existe e está escondido), graus `contribute` e `collaborate`, `RecipeRole`, manifesto, "apresentação" como aba da sala, "Compartilhar". O que ocupa o lugar de cada um está em [[linha-do-tempo]].

> [!example]- Para devs e agentes de IA
> - **Rótulos de tela** centrais vêm de `apps/web/src/lib/ui/glossary.ts` (`AI_SQUADS`, `SQUAD_STUDIO`); os demais estão nos componentes do front. As decisões de termo, com data e motivo, estão em `D:\Git\aira-v1\skills\aira-ux-writing\KNOWLEDGE.md` e em `knowledge/termos.md`, `sala.md`, `compor.md`, `plano.md` e `library.md`.
> - **Divergências conhecidas entre a skill e o front da branch:** o campo do chat fica aberto com o squad trabalhando (o efeito no motor é 🎯, nota 43) (a regra de 16/10 diz que fecha); `termos.md` ainda pede "módulo" no código; alguns textos de tela têm travessão (`GateChatCard.tsx`, `CanvasView.tsx`, `textoDaFila`) e um diz "readout". São correções de front pendentes, não regra nova.
> - **Banco x API:** o banco guarda `expert`, a API e a tela falam `agent`/agente (AD-2). O `desde_fase` da linhagem vai ser 0-based no banco e 1-based na API 🎯 (nota 43).
