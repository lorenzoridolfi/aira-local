---
tipo: chaves
tags: [composicao, squad, chaves, v4]
aliases: [Chaves do squad, Campos do squad, squad_version, squad.yaml]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/admin/domain/entities.py (SquadBody, InheritedValues)
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/tables.py (squad, squad_version)
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/writer.py (_columns)
  - apps/api-ai-squad/app/modules/admin/interfaces/http/compat/schemas.py (PanelSquadIn)
  - apps/api-ai-squad/app/modules/admin/interfaces/http/schemas.py (SquadIn)
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/session_catalog.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/prompts.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/convene_prompts.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/deliverable_catalog.py
  - apps/api-ai-squad/docs/schema-mapping.md (3.1)
  - apps/api-ai-squad/docs/decisions.md (A-4, AD-21)
  - docs/handoff-backend/40-estrutura-do-entregavel.md (AD-36, AD-37, a criar; AD-36 vem da nota 39)
  - docs/handoff-backend/41-chat-da-sala-no-v4.md (AD-39, v4_0020, a criar)
  - apps/web/src/features/aira-squad/studio/plan/PlanContent.tsx
  - apps/web/src/features/aira-squad/studio/compose/sections/objective-chain.ts
  - apps/web/src/features/aira-squad/studio/compose/sections/QualityGateSection.tsx
  - apps/web/src/features/aira-squad/studio/lib/squad-ficha-v3.ts
---

# Chaves do squad

O [[squad]] guarda o que vale para a sessão inteira: o que ele decide, o contexto, as regras, quem conduz, a forma do entregável e as réguas de conferência. Quase tudo mora na **versão** do squad (`squad_version`); endereço, ponteiro da versão ativa, arquivamento e audiência moram na **identidade** (`squad`). Edita-se no plano do [[squad-studio|Squad Studio]], nos blocos 1, 2, 4 e 5. O elenco está em [[chaves-do-assento]] e as fases em [[chaves-da-fase]].

Legenda: ✅ funciona · 🟡 parcial · 💤 existe e ninguém usa · 🎯 alvo, ainda não existe · 🪦 saiu (só no motor antigo). As specs do que é 🎯 estão em `docs/handoff-backend/`.

## Identidade e ciclo de vida

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| (o endereço na URL) | `squad.slug` | Studio, sessão, ficha | ✅ | Sai do nome na primeira gravação (`Comitê 2027` → `comite-2027`). Ocupado ou arquivado, a tela tenta o próximo |
| Nome do squad | `squad_version.name` | card, sala, compositor 🎯, sugestão de elenco | ✅ | Obrigatório. A tela pede o nome antes de gravar ("Dê um nome ao squad antes de seguir") |
| Descrição (só na vista Code e no **Editar conteúdo** da ficha) | `squad_version.description` | card, compositor 🎯, motor `loop` | ✅ | Subtítulo do card |
| (sem tela) | `squad_version.language` | motor `graph` | ✅ | `pt-BR` |
| Chip **Rascunho** / **Ativa** | `squad_version.status`, `squad.published_version_id` | Studio, início de sessão | ✅ | Só a versão apontada roda. Criar pelo Studio nasce rascunho (AD-21) |
| Aba **Arquivados** | `squad.archived_at`, `archived_by` | listas | ✅ | Arquivado sai das listas e guarda o endereço |
| (sem tela) | `squad_version.copied_from` | ninguém | 💤 | Linhagem da cópia; a tela duplica sem gravar |
| (sem tela) | `squad_version.origin` | ninguém | 💤 | Herdado da versão anterior; `panel` na criação |
| Seletor **Processo do squad** (indireto) | `squad_version.recipe_origin` | entregável (`meta.recipe`) | 🟡 | O processo de onde o squad veio; o front grava o slug do processo |
| (sem tela) | `squad_version.backbone` | não verificado | 💤 | Texto livre do motor antigo |
| Estado de confiança (ensaiado, em uso, curado) | não existe | ninguém | 🪦 | Chave do motor antigo |

## Objetivo e contexto (bloco 1 · Objetivo central)

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| **Decisão que esta sessão apoia** (na chegada, a pergunta **Que decisão este squad ajuda a tomar?**) | `squad_version.objective_decision` | orquestrador, compositor 🎯, sugestão de elenco | ✅ | O norte do squad; libera o **Sugerir squad** (o compositor no servidor é 🎯, AD-42, nota 44) |
| **Objetivo final** | `squad_version.objective_goal` | orquestrador, compositor 🎯 | ✅ | O objetivo maior por trás da decisão |
| **Resultado esperado** | `squad_version.objective_truth` | orquestrador, compositor 🎯 | ✅ | O que precisa ser verdade ao final |
| (derivado dos três acima) | `squad_version.context_strategic` | **só o orquestrador** | ✅ | A tela escreve "Objetivo maior: …" a partir dos três campos e só sobrescreve o texto que ela mesma gerou |
| **Contexto** | `squad_version.context` | orquestrador e todos os agentes, em toda fase | ✅ | Domínio, situação, vocabulário |

## Mesa e condução (bloco 2 · Agentes)

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| A mesa (assentos) | `squad_seat`, `squad_phase_seat` | motor, publicação | ✅ | Ver [[chaves-do-assento]] |
| **Título do orquestrador** | `squad_version.orchestrator_title` | sala, prompts do motor | ✅ | Vazio: a tela mostra "Orquestrador", mas o motor usa "Facilitador" |
| Nível de raciocínio do orquestrador | não existe | ninguém | 🎯 | A tela mostra; a v4 não grava modelo do orquestrador |
| **Regras do squad** | `squad_version.posture` | orquestrador e todos os agentes | ✅ | Regras que valem em toda fase |
| **Sites de pesquisa**, **Citar a URL de cada fonte no entregável** | não existe | ninguém | 🎯 | A tela mostra; a v4 não tem coluna |
| (sem campo próprio) | `squad_version.synthesizer_fallback_expert_id` | motor (assento do sintetizador) | ✅ | Quem consolida quando a fase pede o sintetizador |

## Entregável e réguas (blocos 4 e 5)

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| A **Estrutura** (nome, cabeçalho, abas, componentes) | `squad_version.deliverable_layout` | motor (contrato da síntese 🎯), sala | ✅ | Ver [[entregavel]] e [[modulo]]. `null` = sem estrutura. O **Nome da estrutura**, a conferência dos componentes no salvar e o contrato montado pelos componentes são 🎯 (AD-36 e AD-37, notas 39 e 40) |
| O template de partida | `squad_visual_artifact` (`readout_template`) | motor, sala, PDF | ✅ | Ver [[entregavel]] |
| (sem tela) | `squad_version.deliverable_modules`, `deliverable_format` | ninguém | 💤 | Colunas da `v4_0012`; a gravação não as escreve |
| **Verificação final** (interruptor) | `squad_version.quality_gate_enabled` | juiz do entregável | ✅ | Ver [[verificacao]] |
| **Critério** | `squad_method` (rubrica) | juiz | ✅ | **Dimensões padrão** quando vazio |
| **Nível do juiz**, **Julgamentos** | não estão no corpo do squad | ninguém pela tela | 🎯 | `quality_gate_judge_model` só é herdado de versão em versão |
| (espelho do bloco) | `squad_version.quality_gate` | não verificado | 💤 | Bloco do vault, escrito a cada gravação |
| **Roteiro de chat** | `squad_version.chat_script` 🎯 | ensaio do roteiro 🎯 | 🎯 | Ver [[roteiro-de-chat]]. `[]` = sem roteiro. A tela existe; a coluna e o motor são 🎯 (AD-39 e `v4_0020`, a criar, nota 41) |

## Quem vê e o que o cliente acrescenta (identidade)

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| **Clientes associados**, **Todos os clientes** | `squad.all_clients`, `squad_tenant` | triagem, início de sessão | ✅ | Ver [[audiencia]]. Sem nada, só a MJV vê |
| Personalizar por cliente | `squad.personalizar` | camada do cliente | ✅ | Ver [[camada-do-cliente]] |

> [!example]- Para devs e agentes de IA
> **Corpo** (`SquadBody`, `admin/domain/entities.py`): `slug`, `name`, `description`, `language`, `orchestrator_title`, `context`, `posture`, `backbone`, `recipe_origin`, `quality_gate_enabled`, `objective_goal/decision/truth`, `context_strategic`, `seats`, `phases`, `quality_gate_rubric`, `readout_template`, `synthesizer_fallback_agent_slug`, `deliverable_layout` e, 🎯, `chat_script` (nota 41). Nunca no corpo (`InheritedValues`): `quality_gate_judge_model` e `origin`. O servidor carimba `tenant_id`, `created_by`, `source_path`, `content_hash`.
>
> **Corpo do Studio** (`PanelSquadIn`, compat): `recipe_slug` vira `recipe_origin` quando este falta; `orchestrator_title` tem default `"Facilitador"`; texto vazio vira `null`; 🎯 `deliverable_layout` e `roteiro_de_chat` vão substituir só quando a chave vem (ausente mantém; nota 40 R4 e nota 41, AD-37/AD-39). Hoje o `PanelSquadIn` não aceita nenhum dos dois.
>
> **Leitores no motor `graph`** (`session_catalog`, `prompts.py`): `context` e `posture` entram no system do orquestrador e de cada lente; `context_strategic` + `objective_*` só no orquestrador (`StrategicContext`, convocação inclusive); `orchestrator_title` vazio → `DEFAULT_ORCHESTRATOR_TITLE = "Facilitador"`; `language` vazio → `DEFAULT_LANGUAGE`. `recipe_origin` vai ao entregável como `meta.recipe` (`deliverable_catalog.py`).
>
> **Motor `loop`** (schema-mapping 3.1): `description`, `objective_goal`, `objective_decision`, `context`, `context_strategic` entram no prompt do orquestrador quando presentes.
>
> **Front**: `context_strategic` é derivado por `objective-chain.ts` (`textoDaCadeia`, `ehDerivado`); a ficha chega por `fichaParaStudio` e sai por `sobreParaFicha`/`mesaParaFicha`/`fichaDaTela` (`lib/squad-ficha-v3.ts`, `lib/salvar-fases-v3.ts`).
>
> **🎯 Alvo × hoje**: `deliverable_layout.nome` e as guardas do PUT (AD-37, nota 40), `chat_script` (AD-39, `v4_0020`, nota 41) e o compositor que lê o bloco 1 (AD-42, nota 44) são a criar. O código desta branch é o da develop (`de2b3f1cc`, até AD-35 e `v4_0017`).
>
> **Divergência**: a regra de UX diz que o título padrão é "Orquestrador" em toda camada; o motor ainda usa "Facilitador" quando o campo está vazio.
