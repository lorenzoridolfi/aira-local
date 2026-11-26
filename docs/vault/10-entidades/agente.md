---
tipo: entidade
tags: [repertorio, v4]
aliases: [Agente, Agentes, Especialista, Especialistas, Stakeholder, Expert, expert, expert_version, Lente]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/admin/domain/entities.py
  - apps/api-ai-squad/app/modules/admin/domain/rules.py
  - apps/api-ai-squad/app/modules/admin/domain/acervo.py
  - apps/api-ai-squad/app/modules/admin/domain/cast.py
  - apps/api-ai-squad/app/modules/admin/domain/participants.py
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/tables.py
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/usage.py
  - apps/api-ai-squad/app/modules/admin/interfaces/http/schemas.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/session_catalog.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/prompts.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/participant_turn.py
  - apps/api-ai-squad/app/bootstrap/settings.py
  - apps/api-ai-squad/migrations/versions/20261022_v4_0012_acervo_aditivo.py
  - apps/api-ai-squad/migrations/versions/20261016_v4_0007_agent_art_generic_names.py
  - apps/api-ai-squad/docs/decisions.md (C-3, MAP-3, MAP-5, AD-4, AD-12 a AD-14, AD-22, AD-26, AD-30)
  - apps/api-ai-squad/docs/schema-mapping.md
  - apps/api-ai-squad/docs/metodos-e-dossies.md
  - apps/web/src/features/aira-squad/studio/agent/AgentEditorView.tsx
  - apps/web/src/features/aira-squad/studio/lib/agent-ficha-v3.ts
  - apps/web/src/features/aira-squad/components/AgentCard.tsx
  - apps/web/src/features/aira-squad/studio/client/ClientAgentsView.tsx
  - apps/web/src/features/aira-squad/library/library-nav.ts
  - D:/Git/aira-v1/skills/aira-ux-writing/knowledge/termos.md
  - D:/Git/aira-v1/skills/aira-ux-writing/knowledge/library.md
---

# Agente

> [!abstract] Em uma frase
> O agente é um especialista reutilizável: tem um ponto de vista, um jeito de raciocinar e um repertório de métodos e documentos, e pode sentar em qualquer squad sem saber nada de nenhum deles.

## Para que serve

A MJV monta squads com agentes do [[acervo]]. O mesmo agente serve a squads muito diferentes: um Analista de Mercado pode sentar num comitê de oportunidades e numa sessão de ideação. O que muda de um squad para outro é o [[assento]], ou seja, o que cada fase pede a ele. O agente em si continua igual.

Um agente tem quatro partes:

- **Quem ele é:** nome, uma linha sobre o que ele vê e o arquétipo (especialista, pensador, avaliador, sintetizador ou stakeholder).
- **A lente:** um texto em prosa com o ponto de vista dele (o que prioriza, o que ignora de propósito) e o raciocínio (os passos que costuma seguir). Esse texto vira a instrução que o modelo recebe quando o agente trabalha.
- **O repertório:** os [[metodo|métodos]] que ele sabe aplicar e os [[dossie|dossiês]] que pode consultar, cada um com uma nota de "para quê".
- **As tensões:** com quais outros agentes ele costuma divergir. Serve para montar elencos com contraponto.

A regra que torna o agente reutilizável: **ele nunca fala de squad, fase ou desafio específico.** Tudo o que é do trabalho mora no squad e no assento.

## Como funciona

Exemplo com o Analista de Mercado (no retrato do acervo de 21/09/2026, [[analista-de-mercado]]): o repertório dele tem oito métodos, como [[market-sizing]] e [[decision-matrix]], e nove linhas de documentos do dossiê do setor financeiro. Num squad como o [[opportunity-committee|Comitê de Oportunidades]], numa fase de priorização:

1. O [[orquestrador]] convoca quem trabalha na fase. Ele vê o repertório de cada candidato como perfil, mas não escolhe método nenhum.
2. O agente convocado recebe a lente como instrução, a tarefa do assento e um cardápio: os métodos e os documentos que ele tem liberados, cada um com o "para quê".
3. Ele abre o que julga útil, dentro do corte que o autor definiu para a fase.
4. Escreve a contribuição. O registro da fase guarda quais métodos ele de fato abriu.

```mermaid
flowchart LR
  A["Agente<br/>lente + repertório"] -->|senta em| S["Assento do squad<br/>o que a fase pede"]
  S -->|convocado pelo orquestrador| L["Trabalho na fase"]
  A -.->|cardápio| M["Métodos<br/>com o para quê"]
  A -.->|cardápio| D["Documentos do dossiê<br/>com o para quê"]
  M --> L
  D --> L
  L --> R["Contribuição<br/>+ métodos usados"]
```

### As partes do agente, e quem usa cada uma hoje

| Parte | O que é | Quem usa hoje | Estado |
|---|---|---|---|
| Nome, descrição, arquétipo | identidade do agente | Studio, sala, orquestrador (o arquétipo vai só como informação) | ✅ |
| Lente | o texto em prosa que vira a instrução do modelo | o motor, a cada trabalho do agente | ✅ |
| Métodos do repertório | o que ele sabe aplicar, com "para quê" e ordem | o motor (cardápio), o orquestrador (perfil), o Studio | ✅ |
| Documentos do repertório | os dossiês ou trechos que pode consultar, com "para quê" | o motor (cardápio), só se o agente "usa dossiês" | ✅ |
| Tensões | com quem ele diverge | o "Sugerir participantes" do Studio; o motor não lê | 🟡 |
| Modelo | qual modelo de IA roda o agente | ninguém: todo agente roda no mesmo modelo configurado no ambiente | 💤 |
| Teto de buscas | quantas buscas no dossiê por tarefa | só o motor `loop`, que não é o padrão | 🟡 |
| Crachá (avatar, grupo, traços) | a apresentação no card | Studio e galeria, quando o banco tem as colunas | 🟡 |

### Arquétipo

| Valor no banco | Na tela | Observação |
|---|---|---|
| `expert` | Especialista | o padrão |
| `thinking-lens` | Pensador | um modo de raciocinar, não um domínio; nunca "lente" no rótulo |
| `evaluator` | Avaliador | |
| `synthesizer` | Sintetizador | |
| `stakeholder` | Stakeholder | representa quem não está na sala |

Na grade de agentes a tela mostra só a **classe**: Especialista, Stakeholder ou Persona. Pensador, Avaliador e Sintetizador caem em Especialistas. O arquétipo não muda o comportamento do motor: vai ao orquestrador só como informação na convocação. Quem sintetiza no meio do processo é o assento sintetizador do squad, não o arquétipo.

### Agentes e personas sintéticas

A galeria de [[participantes]] do Studio mistura duas coisas numa lista só, em ordem alfabética: os agentes do acervo e as personas sintéticas, que vêm do serviço de pesquisa qualitativa. **Persona é um indivíduo** (nome no título, o grupo de origem no descritivo); agente é um especialista com lente e repertório. A barra é **Todos · Especialistas · Stakeholders · Personas**. A lista nunca carrega o texto da lente nem o modelo.

### A cópia do cliente

Um cliente pode ter a própria versão de um agente. No banco é o mesmo slug, com o dono igual ao cliente, e nas leituras escopadas por cliente a cópia vence a peça compartilhada (ver [[acervo]]). Na tela, a aba do cliente tem a seção **Agentes**, com o selo **Personalizado para {cliente}** e o botão **Voltar ao original**. Ver [[camada-do-cliente]].

## O que a pessoa vê na tela

- **Squad Studio, aba Agentes** (`/canvas/studio/agents`): a barra **Todos · Especialistas · Stakeholders · Personas**, mais **Arquivados**. O card mostra até três métodos e "+N". A ficha tem o botão de squads que usam o agente ("Squads que usam este agente") e **Editar conteúdo**, que abre os campos **Nome do agente**, **Descrição do agente**, **Ponto de vista** (a seção "Sua lente" da prosa), **Raciocínio** (a seção "Seu processo padrão") e **Métodos**. Daí sai **Abrir editor completo**.
- **Editor completo** (`/canvas/library/agents/:slug/edit`; na criação, **Criar agente**): seção **Identidade** (Nome, Arquétipo, Slug só na criação, **Uma linha sobre o que ele vê**, Modelo com "Definido pelo operador"), **A lente** (prosa em que `/` insere um método ou um dossiê no meio do texto), **Repertório** (os métodos em chips, com X para tirar, e os **Dossiês**) e **Tensões**. A coluna de chat ao lado está desligada ("Peça uma mudança na lente · em breve").
- **Aba do cliente, seção Agentes**: a mesma ficha, gravando na cópia do cliente.

## Limites de hoje

| O quê | Estado | Detalhe |
|---|---|---|
| Modelo por agente | 💤 | O campo existe e é herdado de versão em versão, mas o motor ignora: todo agente roda no modelo dos participantes do ambiente. A tela diz "Definido pelo operador". |
| Comportamento por modo de trabalho | 🪦 | O motor antigo cortava o repertório pelo modo da forma de interação. A v4 guarda os modos de cada método no repertório e não filtra por eles. |
| Tensões no motor | 💤 | Gravadas e editáveis; só o "Sugerir participantes" as lê. O motor não as põe no prompt (de propósito: o agente não deve saber que é contrapeso). |
| Método citado na lente | 🟡 | Vira vínculo ao salvar, mas sem "para quê" e sem modos. |
| Vários "para quê" por dossiê | 🟡 | O editor completo mostra um propósito por dossiê; o banco guarda um por linha. |
| Cópia do cliente | 🟡 | O Salvar da seção Agentes da aba do cliente grava na loja do Studio; não achei chamada ao servidor nessa tela. Não verificado de ponta a ponta. |
| Chat do editor | 🎯 | Desligado. |

## Relações

- [[assento]]: onde o agente senta num squad, com o foco e o dossiê daquele squad.
- [[metodo]] e [[dossie]]: o repertório; [[recorte]] é o documento dentro do dossiê.
- [[orquestrador]]: convoca o agente na fase, vendo o repertório como perfil.
- [[participantes]]: a galeria que junta agentes e personas sintéticas.
- [[acervo]]: onde o agente mora, com versão, dono e arquivamento.
- [[chaves-do-agente]]: cada campo, onde fica no banco e quem lê.
- [[02-repertorio]]: o encadeamento agente, métodos e dossiês até a sessão; [[04-injecao]] para o que entra no prompt.
- [[squad-studio]] e [[compositor]]: onde o agente é editado e escalado (o compositor é 🎯, spec em `docs/handoff-backend/44`; tudo o mais desta nota já está na develop).

> [!example]- Para devs e agentes de IA
> **Tabelas (schema `ai_crew`).** Identidade `expert` (`slug`, `tenant_id`, `published_version_id`, `archived_at`); conteúdo em `expert_version` (`name`, `archetype`, `description`, `persona`, `model`, `uses_methods`, `uses_dossiers`, `uses_datasets`, `default_knowledge`, `tensions`, `avatar_url`, `group_label`, `traits`, `status`, `version`, `content_hash`). Repertório: `expert_method` (`method_id`, `purpose`, `modes`, `ordinal`; aponta a identidade do método), `expert_dossier_line` + `expert_dossier_line_slice` (v4_0012: uma linha por dossiê e propósito, sem arquivo = o dossiê inteiro), e o par antigo `expert_dossier`/`expert_dossier_slice`, que o writer ainda grava (dual-write até a onda C). Tensões: `expert_version.tensions` (texto) e `expert_tension` (v4_0012, só as que apontam agente visível). Execução: `orch_expert_settings` (`max_tool_calls`; `system_prompt` não é mais escrito, AD-4). Pino da sessão: `orch_run_pin` (`kind='expert'`).
>
> **Como o motor `graph` lê** (`orchestration/infrastructure/persistence/session_catalog.py`): o assento resolve o agente por `squad_seat.expert_id` (identidade), visível ao tenant e publicado; a persona é `orch_expert_settings.system_prompt` se houver, senão `expert_version.persona`; métodos só com `uses_methods`, dossiês só com `uses_dossiers`, pelas linhas em ordem; o dossiê do assento restringe as linhas. A lente vê o cardápio como `slug: purpose` (`phases/prompts.py`, `_catalog_lines`); a convocação vê também `modes`, `method_version.description` e o arquétipo (`convene_prompts.py`). Uma sessão fixa a versão do agente no início (`orch_run_pin`); arquivar depois tira o agente, publicar versão nova não muda a sessão.
>
> **Motor `loop`** (não é o padrão, `RUN_ENGINE_DEFAULT=graph`): o participante usa `max_tool_calls` (`DEFAULT_MAX_TOOL_CALLS=3`) e `uses_dossiers` vira `uses_dossier` de cada método (C-4). No `graph` as rodadas de ferramenta vêm de `SESSION_TOOL_ROUNDS` (4), não do agente.
>
> **Rotas.** Admin: `/api/v1/admin/agents` (só `mjv-admin`, AD-1). Compat do Studio: `/squad/v1/agents` (`GET`, `POST`, `PUT`, `DELETE` arquiva, `/restore`, `/archived`, `/{slug}/purge`), sempre no acervo compartilhado (AD-8). Galeria: `GET /squad/v1/participants` e `/groups` (AD-12 a AD-14; exige `runs:read`; 503 sem o schema `personas`). Biblioteca: `GET /squad/v1/catalog/agents`. Sugerir participantes: `POST /squad/studio/squads/{slug}/suggest-experts` (AD-22; sem tela que o chame hoje, segundo `.tasks/STATUS.md`).
>
> **Regras de gravação** (`admin/domain/rules.py`): slug `^[a-z0-9][a-z0-9_-]*$`, nome não vazio, sem método, dossiê, fatia ou tensão repetidos, sem tensão consigo mesmo, `max_tool_calls >= 0`. `model` nunca entra no corpo: é herdado (`InheritedValues`). O `PUT` é substituição total: o front monta o corpo a partir da ficha crua (`agent-ficha-v3.ts`, `corpoDoAgente`) para não zerar `uses_*` e `default_knowledge`, e liga `uses_methods` quando há método.
>
> **Armadilhas.**
> - MAP-3: `expert_version.model` guarda aliases de outro provedor; o Azure responde 404 a eles. Não religar sem trocar os valores.
> - MAP-5: `avatar_url`, `group_label` e `traits` podem faltar no banco. `AiCrewFeatures` detecta uma vez por processo; sem as colunas o crachá volta vazio. A v4_0007 regrava `avatar_url` para os nomes genéricos `h-NNN`/`m-NNN`.
> - Um `orch_expert_settings.system_prompt` antigo vence a persona em silêncio.
> - "O do cliente vence no slug" vale onde a peça é resolvida por slug (listas, referências na gravação, `abrir_metodo`). O assento aponta a identidade: uma cópia do agente do cliente só entra na sessão se o squad sentar essa identidade.
> - A persona e o modelo nunca saem em lista, galeria ou prompt do compositor (`participants.py`; no compositor, a regra está na `docs/handoff-backend/44` §5, AD-42, a criar).
