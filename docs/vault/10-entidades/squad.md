---
tipo: entidade
tags: [composicao, squad, v4]
aliases: [Squad, Squads, Time, Workflow, squad_version, Squad sem nome]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/admin/domain/entities.py
  - apps/api-ai-squad/app/modules/admin/domain/rules.py
  - apps/api-ai-squad/app/modules/admin/domain/drafts.py
  - apps/api-ai-squad/app/modules/admin/domain/acervo.py
  - apps/api-ai-squad/app/modules/admin/application/use_cases/entities.py
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/tables.py
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/writer.py
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/usage.py
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/workflow_versions.py
  - apps/api-ai-squad/app/modules/admin/interfaces/http/workflows_router.py
  - apps/api-ai-squad/app/modules/admin/interfaces/http/compat/studio_squads_router.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/session_catalog.py
  - apps/api-ai-squad/docs/schema-mapping.md
  - apps/api-ai-squad/docs/decisions.md (A-1 a A-6, AD-15, AD-16, AD-19, AD-20, AD-21)
  - docs/handoff-backend/40-estrutura-do-entregavel.md (AD-37, a criar)
  - docs/handoff-backend/41-chat-da-sala-no-v4.md (AD-39, v4_0020, a criar)
  - .specs/features/acervo-modelo-de-dados-vault/context.md (D-1, D-2, D-9)
  - apps/web/src/features/aira-squad/studio/compose/ComposeView.tsx
  - apps/web/src/features/aira-squad/studio/lib/salvar-fases-v3.ts
  - apps/web/src/features/aira-squad/library/library-nav.ts
---

# Squad

> [!abstract] Em uma frase
> O squad é a peça que se cria, se publica e se roda: junta a decisão que ele apoia, o elenco de agentes, o processo em fases e a forma do entregável, e cada sessão roda uma versão dele.

## Para que serve

O squad é a unidade de composição do produto. É o que a MJV monta no [[squad-studio|Squad Studio]], copia, adapta, publica e associa a clientes.

Quatro ideias seguram tudo:

- **O squad contém o próprio processo.** As fases moram dentro do squad. Não existe processo avulso que vários squads compartilham: quando a tela oferece "Usar um processo que já existe", ela copia as fases para dentro deste squad.
- **O squad só referencia agentes.** O agente mora no [[acervo]]. O squad diz quem senta em cada [[assento]]; trocar um especialista é trocar um ponteiro, e a troca alcança todas as fases em que aquele assento participa.
- **Elenco e fase, sem nada no meio.** A [[fase]] chama assentos do elenco diretamente. O antigo "papel" que ficava entre a fase e o agente foi absorvido pelo assento.
- **A forma do entregável é do squad.** Dois squads com fases parecidas podem entregar documentos diferentes. Ver [[entregavel]].

## Como funciona

### Identidade e versões

O squad tem uma identidade (o endereço, o `slug`) e uma fila de versões. O conteúdo mora sempre na versão.

```mermaid
flowchart LR
  S["Squad<br/>endereço e ponteiro"] -- "versão ativa" --> V2["v2 · Ativa"]
  S -.-> V1["v1 · Ativa antiga"]
  S -.-> V3["v3 · Rascunho"]
  V2 --> R["sessões novas rodam a v2"]
```

| Regra | O que significa na prática |
|---|---|
| Duas situações por versão | **Rascunho** ou **Ativa**. É o que a tela mostra no chip do Workflows e nas abas da lista. |
| Ativa é imutável | Uma versão publicada nunca muda. Mudar um squad ativo cria uma versão nova. |
| Um rascunho por vez | Se já existe rascunho, salvar reescreve esse mesmo rascunho. |
| Nada mudou, nada grava | Salvar o squad igual ao que está no banco não cria versão. |
| Um ponteiro escolhe a ativa | O squad aponta para a versão que roda. Sem ponteiro, o squad não inicia sessão. |
| Sessão começada não muda | A sessão guarda a versão do squad em que começou, e as versões dos agentes e métodos daquele momento. Publicar de novo não altera sessão em andamento. |

**Publicar** exige três coisas: pelo menos uma fase, um agente em todo assento e todo agente, método ou dossiê citado publicado e não arquivado. Faltou alguma, o servidor devolve a lista do que falta.

**Despublicar** deixa o squad sem versão ativa: ele sai das sessões novas e fica com um rascunho para republicar.

**Arquivar** tira o squad das listas e guarda o endereço. **Restaurar** devolve. **Excluir** apaga de vez e libera o endereço, mas só se o squad nunca rodou sessão.

### O que uma versão guarda

Cada bloco do plano do Squad Studio escreve uma parte da versão:

| Bloco do plano | O que guarda | Nota vizinha |
|---|---|---|
| 1 · Objetivo central | nome, decisão, objetivo final, resultado esperado, contexto | [[chaves-do-squad]] |
| 2 · Agentes | os assentos, o título do orquestrador, as regras do squad | [[assento]] · [[orquestrador]] |
| 3 · O processo | as fases, em ordem | [[fase]] |
| 4 · O que a sessão entrega | a estrutura do entregável | [[entregavel]] · [[modulo]] |
| 5 · Quem confere o entregável | a verificação final e o roteiro de chat 🎯 | [[verificacao]] · [[roteiro-de-chat]] |

🎯 = alvo nesta branch: a tela existe; o motor ainda não grava o roteiro (spec em `docs/handoff-backend/41-chat-da-sala-no-v4.md`).

Fora da versão, na identidade, ficam a [[audiencia]] (quem pode rodar o squad) e o interruptor da [[camada-do-cliente]].

### Quem lê o quê na sessão

O motor da sessão lê a versão ativa. O contexto e as regras do squad vão para o orquestrador e para todos os agentes. A decisão, o objetivo e o resultado esperado formam o contexto estratégico, que **só o orquestrador** lê. Exemplo: num squad como o [[opportunity-committee|Comitê de Oportunidades]], o contexto (o setor, a situação, o vocabulário) chega a todos os especialistas da mesa, e a decisão que a sessão apoia chega só ao orquestrador, que conduz as fases na direção dela.

## O que a pessoa vê na tela

- **Na lista do Squad Studio**: as abas **Todas · Ativas · Rascunhos · Arquivados**, o botão **Criar squad** e a ficha de cada squad com **Editar Workflow**, **Duplicar**, **Arquivar** e **Excluir**.
- **No Workflows do squad**: o chip **Ativa** ou **Rascunho** no canto, o nome no topo do plano (sem nome, o header diz **Squad sem nome**) e o botão do header: **Salvar squad** quando tudo obrigatório está preenchido, **Salvar rascunho** com **Ver N pendências** quando falta algo.

O passo a passo está em [[squad-studio]] e na jornada [[criar-um-squad]].

## Limites de hoje

| Peça | Estado | Nota |
|---|---|---|
| Rascunho, Ativa, um rascunho por vez, "nada mudou" | ✅ | Regras do banco e do caso de uso de gravação |
| Publicar, despublicar, arquivar, restaurar, excluir | ✅ | Excluir recusa squad com sessão |
| Estrutura do entregável com nome, conferida ao salvar | 🎯 | Spec em `docs/handoff-backend/40` (AD-37, a criar). Hoje a estrutura existe sem nome e sem a conferência dos componentes |
| Roteiro de chat no squad | 🎯 | A tela existe; o motor é 🎯 (`docs/handoff-backend/41`, AD-39, a criar) |
| Sugerir squad pelo compositor | 🎯 | A tela existe; o motor é 🎯 (`docs/handoff-backend/44`, AD-42, a criar). Ver [[compositor]] |
| Voltar a uma versão ativa antiga | 🟡 | Existe a rota do admin; a tela não oferece |
| Squad ativo: salvar já põe no ar | 🟡 | Sobre um squad ativo, todo **Salvar squad** e todo **Continuar** de bloco cria uma versão nova já ativa. Pela tela não há rascunho ao lado do ativo |
| Linhagem da cópia ("copiado de") | 💤 | A coluna `copied_from` existe; a tela duplica sem gravar a origem |
| Estado de confiança (ensaiado, em uso, curado) | 🪦 | Era chave do motor antigo; a v4 não tem |
| Sites de pesquisa e busca na web | 🎯 | A tela mostra; a v4 não tem campo para eles no squad nem na fase |

## Relações

- [[assento]] e [[chaves-do-assento]]: quem senta no elenco.
- [[fase]] e [[chaves-da-fase]]: cada etapa do processo.
- [[chaves-do-squad]]: todos os campos, com tela, banco e leitor.
- [[squad-studio]]: a tela onde o squad se compõe.
- [[compositor]]: o "Sugerir squad", que propõe elenco, processo e entregável.
- [[01-autoria]]: a chain da composição de ponta a ponta.
- [[sessao]] e [[03-execucao]]: o que roda a versão ativa.
- [[audiencia]] e [[camada-do-cliente]]: quem roda e o que cada cliente acrescenta.
- [[acervo]]: de onde vêm agentes, métodos e dossiês.

> [!example]- Para devs e agentes de IA
> **Tabelas** (schema `ai_crew`):
> - `squad`: identidade. `slug`, `published_version_id`, `archived_at/by`, `all_clients`, `personalizar`. Desde `v4_0004_squad_audience` o squad **não tem `tenant_id`** (não tem biblioteca por cliente); quem vê é `squad_tenant` + `all_clients`.
> - `squad_version`: o conteúdo. `version`, `status` (`draft`|`published`), `content_hash`, `published_at`, `name`, `description`, `language`, `origin`, `orchestrator_title`, `context`, `posture[]`, `backbone`, `recipe_origin`, `quality_gate_enabled`, `quality_gate_judge_model` (herdado, nunca no corpo), `synthesizer_fallback_expert_id`, `objective_goal/decision/truth`, `context_strategic`, `deliverable_layout` (v4_0013; o `nome` e a conferência no PUT são 🎯, AD-37, nota 40), `chat_script` (🎯: `v4_0020` e AD-39, a criar, nota 41), e da `v4_0012` `deliverable_modules`, `deliverable_format`, `quality_gate`, `copied_from`.
> - Composição: `squad_seat` + `squad_phase_seat` (forma do vault, v4_0012), `squad_phase`, `orch_phase_settings`; `squad_role` + `squad_expert` são **derivados** dos assentos (dual-write até a "onda C"). `squad_method` (rubrica) e `squad_visual_artifact` (template).
>
> **Invariantes**: INV-08 `uq_squad_version_um_rascunho` (um rascunho); INV-09 FK composta do ponteiro; INV-10 trigger `trg_squad_version_imutavel` → `recusa_alterar_publicada()` (vira `InvalidTransitionError`, 409; exceção: `DELETE` da publicada de squad arquivado no purge, `v4_0008`).
>
> **Gravação** (`SaveEntityUseCase`, `application/use_cases/entities.py`): ordem lock → existência → referências (422 `invalid_reference`, também no "nada mudou") → canônico (`canonical.same_content`) → reescreve rascunho ou insere vN+1 publicada (A-4). `save_draft` (AD-15, `domain/drafts.py`) nunca publica: `created` · `unchanged` · `draft_saved` · `draft_created`. `create(..., draft=True)` é o "Criar squad" (AD-21).
>
> **Regras do corpo** (`domain/rules.py`, `validate_body`, um 422 com todos os `problems`): slug `^[a-z0-9][a-z0-9_-]*$`, nome não vazio, assento e fase sem repetição, fase não convoca assento inexistente, `budget` e `inject_methods` ≥ 0, e, 🎯, `deliverable_layout_problems` (AD-37, nota 40 R1) e `chat_script_problems` (AD-39, nota 41).
>
> **🎯 Alvo × hoje**: o código desta branch é o da develop (`de2b3f1cc`), que vai até a AD-35 e a `v4_0017`. Na minha área, a criar (numeração da `docs/handoff-backend/42` §6): AD-37 (nome e validação da estrutura no PUT, nota 40; `v4_0018` dos componentes, nota 39), AD-39 (`chat_script`, `v4_0020`, nota 41) e AD-42 (compositor, nota 44).
>
> **Publicar** (`publish_blockers`, `workflow_versions.py`): sem fases, assento vago (`vacant_seat_problems`), agente/método/dossiê não publicado ou arquivado → 422 com a lista. Publicada de novo → 409.
>
> **Rotas**:
> - Studio (compat, fora do OpenAPI, só `mjv-admin`): `GET /squad/v1/squad/{x}` (ficha, singular, AD-19; sem o prefixo `squad-`, AD-20), `POST /squad/v1/squads` (nasce rascunho, AD-21), `PUT /squad/v1/squads/{slug}` (`SaveEntity.update`), `DELETE …/{slug}` (arquiva), `POST …/{slug}/restore`, `DELETE …/{slug}/purge`, `GET /squad/v1/squads/archived`, `POST /squad/studio/squads/{slug}/publish` e `/unpublish`, `PUT /squad/studio/squads/{slug}` (`save_draft`, AD-15/16; **a tela de hoje não chama**: `salvarSquad` de `studio-api.ts` não tem importador).
> - Admin: `GET /api/v1/admin/workflows/{key}`, `…/versions/{v}`, `…/versions/{v}/publish`, `…/versions/{v}/activate`, `…/unpublish` (A-5).
>
> **Em uso → 409**: vale para agente, método e dossiê citados pela versão corrente de um squad não arquivado (`usage.py`). O squad em si **nunca está em uso**: arquivar não recusa. O purge recusa squad com `orch_run` (`has_runs`) e versões que ainda prendem peças.
>
> **Escopo** (A-6): sem `x-customer-id` o acervo é o compartilhado. A sugestão de elenco senta só agentes do acervo compartilhado, e o compositor 🎯 vai fazer o mesmo (D-9).
>
> **Armadilha**: a ficha e as listas mostram a versão **corrente** (a publicada apontada; sem ponteiro, a maior). Um rascunho ao lado de uma publicada só aparece em `GET /api/v1/admin/workflows/{key}` (AD-15).
