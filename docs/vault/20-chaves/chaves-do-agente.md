---
tipo: chaves
tags: [repertorio, v4]
aliases: [Chaves do agente, Campos do agente, expert_version, AgentIn]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/admin/domain/entities.py
  - apps/api-ai-squad/app/modules/admin/domain/rules.py
  - apps/api-ai-squad/app/modules/admin/interfaces/http/schemas.py
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/tables.py
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/usage.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/session_catalog.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/mappers_catalog.py
  - apps/api-ai-squad/migrations/versions/20261022_v4_0012_acervo_aditivo.py
  - apps/api-ai-squad/docs/decisions.md (C-3, C-4, MAP-3, MAP-5, AD-3, AD-4)
  - apps/api-ai-squad/docs/schema-mapping.md
  - apps/web/src/features/aira-squad/studio/agent/AgentEditorView.tsx
  - apps/web/src/features/aira-squad/components/AgentCard.tsx
  - apps/web/src/features/aira-squad/studio/lib/agent-ficha-v3.ts
---

# Chaves do agente

O [[agente]] é uma peça do [[acervo]]: um especialista com identidade, lente, repertório e tensões. Ele se edita no Squad Studio, na aba **Agentes** (a ficha, com **Editar conteúdo**) e no editor completo (**Abrir editor completo**, rota `/canvas/library/agents/:slug/edit`). Tudo o que se grava vira uma versão nova do agente; a sessão que já começou continua com a versão em que começou.

Legenda: ✅ funciona · 🟡 parcial · 💤 existe e ninguém usa · 🎯 alvo · 🪦 saiu. Todos os campos desta nota já estão na develop da origem (migrations até `v4_0017`). Só o leitor [[compositor]] é 🎯 (`docs/handoff-backend/44`).

## Identidade

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| Slug (só na criação) | `expert.slug` | todos; é por ele que squads e gravações referenciam o agente | ✅ | Obrigatório. Letras minúsculas, dígitos, `-` ou `_`. Único por dono: o cliente pode repetir o slug da MJV, e a cópia dele vence nas leituras do cliente |
| Nome / Nome do agente | `expert_version.name` | motor (nome do contribuinte na sessão e na convocação), sala, Studio | ✅ | Obrigatório, não pode ser vazio |
| Arquétipo | `expert_version.archetype` | Studio, convocação (só informativo), "Sugerir participantes" | ✅ | Obrigatório: `expert` (Especialista), `thinking-lens` (Pensador), `evaluator` (Avaliador), `synthesizer` (Sintetizador), `stakeholder`. Na grade a tela mostra só a classe (Especialista ou Stakeholder) |
| Uma linha sobre o que ele vê / Descrição do agente | `expert_version.description` | convocação, Studio, galeria, "Sugerir participantes", compositor 🎯 | ✅ | Opcional. É o resumo que o orquestrador lê para decidir quem convocar |
| Modelo ("Definido pelo operador") | `expert_version.model` | ninguém | 💤 | Não está no corpo da gravação: é herdado da versão anterior. O motor roda todo agente no modelo dos participantes do ambiente (MAP-3) |
| Dono | `expert.tenant_id` | todas as leituras | ✅ | `NULL` = acervo compartilhado da MJV; preenchido = do cliente. Quem grava escolhe pelo cliente selecionado |
| Arquivado | `expert.archived_at`, `archived_by` | listas, motor | ✅ | Sai das listas e das sessões novas; o slug fica reservado. Não arquiva se algum squad vigente senta o agente |

## Lente

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| A lente (editor completo); Ponto de vista + Raciocínio (ficha) | `expert_version.persona` | motor: é a instrução de sistema do agente em toda fase | ✅ | Markdown. A ficha separa duas seções da prosa ("Sua lente" vira Ponto de vista; "Seu processo padrão" vira Raciocínio). Nunca aparece em lista, galeria nem resposta ao cliente |
| (sem campo) | `orch_expert_settings.system_prompt` | motor, antes da persona | 💤 | Não é mais escrito (AD-4). Se sobrou um valor antigo, ele vence a persona |

## Repertório: métodos

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| (sem campo; a tela liga sozinha) | `expert_version.uses_methods` | motor `graph` | ✅ | `false`. Desligado, o agente não recebe método nenhum, mesmo com vínculos. O Studio liga quando há método vinculado |
| Métodos (chips; `/` na lente) | `expert_method` (uma linha por método) | motor, convocação, Studio, compositor 🎯 | ✅ | A lista do que ele sabe aplicar. Aponta a identidade do método; o conteúdo lido é sempre o da versão publicada |
| "Para quê" do método | `expert_method.purpose` | motor: é o texto ao lado do slug no cardápio da lente; convocação | ✅ | Opcional. Método citado pela lente entra sem ele |
| Modos do vínculo | `expert_method.modes` | convocação (informativo) | 🟡 | Em que modos de trabalho o agente usa o método. O filtro por modo não foi portado: hoje não corta nada |
| Ordem | `expert_method.ordinal` | motor, no corte por fase sem ferramentas | ✅ | Com a pré-injeção, "Até N" entra pelos N primeiros nesta ordem |

## Repertório: dossiês

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| (sem campo) | `expert_version.uses_dossiers` | motor `graph` e `loop` | ✅ | `false`. Desligado, o agente não abre documento nenhum |
| Dossiês (no Repertório) | `expert_dossier_line` (dossiê, propósito, ordem) + `expert_dossier_line_slice` (os arquivos da linha) | motor `graph` | ✅ | Uma linha por dossiê e propósito. Linha sem arquivo = o dossiê inteiro. O [[assento]] pode restringir o agente a um dossiê só |
| (o mesmo, formato antigo) | `expert_dossier`, `expert_dossier_slice` | contagem de "em uso" | 🟡 | Ainda gravado ao lado das linhas (dual-write). O motor lê as linhas |

## Tensões e crachá

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| Tensões | `expert_version.tensions` (texto) e `expert_tension` (aresta para agente visível) | "Sugerir participantes"; trava o excluir de vez do outro agente | 🟡 | Sem repetição e sem tensão consigo mesmo. O motor não as lê |
| Avatar | `expert_version.avatar_url` | Studio, galeria, sala | 🟡 | A coluna pode não existir no banco (MAP-5); sem ela o crachá vem vazio e o front usa o desenho padrão |
| Grupo | `expert_version.group_label` (na API, `group`) | Studio, busca da galeria | 🟡 | Mesma ressalva (MAP-5) |
| Traços | `expert_version.traits` | Studio | 🟡 | Mesma ressalva (MAP-5) |

## Execução e reservados

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| (sem campo) | `orch_expert_settings.max_tool_calls` | motor `loop` | 🟡 | Buscas no dossiê por tarefa; vazio = 3 (`DEFAULT_MAX_TOOL_CALLS`). O motor padrão (`graph`) ignora |
| (sem campo) | `expert_version.uses_datasets` | ninguém | 💤 | Reservado |
| (sem campo) | `expert_version.default_knowledge` | ninguém | 💤 | Reservado. O front devolve o valor intacto no `PUT` |
| (sem campo) | `expert_version.status`, `version`, `content_hash` | admin | ✅ | Versão: agente grava direto como publicada; conteúdo igual não cria versão |
| (sem campo) | `orch_run_pin` (`kind='expert'`) | motor | ✅ | A versão do agente que cada sessão usou |

## O que o agente não tem, de propósito

| Não tem | Mora em |
|---|---|
| tarefa, foco, dossiê do squad | [[assento]] e [[fase]] |
| modelo efetivo | configuração do ambiente (MAP-3) |
| saber que é contrapeso de alguém | as tensões ficam fora do prompt |

> [!example]- Para devs e agentes de IA
> **Corpo de gravação** (`AgentIn` em `admin/interfaces/http/schemas.py`, `AgentBody` em `admin/domain/entities.py`): `slug`, `name`, `archetype`, `description`, `persona`, `tensions[]`, `uses_methods`, `uses_dossiers`, `uses_datasets`, `default_knowledge[]`, `avatar_url`, `group` (alias de `group_label`), `traits[]`, `methods[{method_slug, ordinal, purpose, modes[]}]`, `dossiers[{dossier_slug, slices[{filename, purpose}]}]`, `max_tool_calls` (`ge=0`). `model` não existe no corpo (herdado por `InheritedValues`). `extra` proibido.
>
> **Rotas.** `/api/v1/admin/agents` (lista por cursor, AD-5) e `/squad/v1/agents` (compat do Studio, acervo compartilhado, AD-8 e AD-11). `DELETE` arquiva; 409 com `referenciado_por` quando em uso (`usage.py`: `squad_seat.expert_id` e `squad_version.synthesizer_fallback_expert_id` de versões vigentes, de qualquer dono). `/{slug}/purge` exclui de vez o arquivado (só squad e agente, PFS-04).
>
> **Leitura no motor.** `session_catalog.py` (`_seat`, `_seated`, `load_expert_versions`); `mappers_catalog.py` para o `loop` (`max_tool_calls` das settings ou do default). Migration das linhas e tensões: `v4_0012_acervo_aditivo`.
>
> **Divergência de doc.** `docs/schema-mapping.md` §1 diz que a v4 não lê nem escreve `avatar_url`/`group_label`/`traits`; o código lê e escreve quando as colunas existem (`AiCrewFeatures`, nota da execução A1 a A13 em `decisions.md`, e a `v4_0007` regrava `avatar_url`). O mesmo doc (§1, tabela de grupos) diz que `expert_dossier` e `expert_dossier_slice` são ignorados; o writer os grava e o `usage.py` os conta.
