# Modelo de dados do acervo (squad · agente · método · dossiê) conforme o vault obsidium — Specification

> **Fonte:** o vault `~/Projetos/obsidium/V3`, lido em 2026-10-22 —
> `00-arquitetura/{arquitetura,glossario,alvo-x-hoje}.md`,
> `10-entidades/{squad,assento,fase,orquestrador,agente,metodo,dossie,recorte,acervo,verificacao,entregavel,modulo,contrato-de-fase,forma-de-interacao}.md`,
> `20-chaves/chaves-{do-squad,da-fase,do-assento,do-agente,do-metodo,do-dossie,da-verificacao,do-modulo}.md`,
> `30-chains/02-repertorio.md`.
> **Comparado com:** o schema `ai_crew` do banco local (22/10), que nasceu da spec
> `crew-data-modelo-relacional` (31/08, geração Receita) e que a v4 adotou em 14/10.
>
> O vault descreve o **cenário-alvo** na nomenclatura convergida. Onde ele marca 💤
> (dormente) ou 🎯 (alvo sem campo), a spec diz explicitamente se o campo entra agora.

## Problem Statement

O `ai_crew` guarda o acervo na forma da geração **Receita**, que o vault declara morta
(`squad_role`, `squad_expert.role_id`, `participants text[]`/`tasks jsonb` por papel,
`backbone`, `recipe_origin`). Ao mesmo tempo perde estrutura que o vault exige:
o assento não pode repetir o agente (PK `(squad_version_id, expert_id)`), as tensões
viajam como array solto, a fonte (`sources`) é `text[]` e perde `localizador`/`tipo`/`data`,
a fase não tem `leitura` completa nem `contrato`, e o método não guarda `gera` nem
`validacao-humana`. Precisamos de um modelo de dados único, derivado do vault, para as
peças de **composição (camada 4)** e **repertório/identidade (camadas 1–2)**.

## Goals

- [ ] Modelar as 4 peças pedidas — **squad, agente, método, dossiê** — com as sub-peças que elas contêm (assento, fase, recorte, fonte, vínculos de repertório)
- [ ] Cada chave autorada do vault tem destino: coluna, tabela, ou "fora" com motivo
- [ ] As **guardas do grafo** (`graph.py::validate`) viram restrições do modelo (FK, CHECK ou regra de aplicação nomeada)
- [ ] Os **tri-estados** do vault (ausente ≠ `false` ≠ `N`) sobrevivem ao banco
- [ ] Um quadro **ai_crew hoje → alvo** por tabela, para orientar a migration

## Out of Scope

| Item | Motivo |
|---|---|
| Sessão, run, passo, artefato de fase, veredito, executor (camada 5) | Pedido restrito a composição + repertório; já modelados em `orch_*` |
| Autoria de **módulo** e **template de entregável** | Moram em `library/visual-artifacts/` (git); aqui entram só como **alvo de referência** (por slug) de `metodo.gera` e `squad.entregavel` |
| Forma de interação (primitiva) como tabela | Camada 3, lista fechada de 8 slugs no código (P2): vira enum/CHECK, não entidade |
| Personalização do cliente (`crew_client_docs`) e RAG do cliente (v4_0010) | Peças de outra feature; só a audiência do squad entra |
| Carga de dados | Regra v4: dados **só do que o admin grava** — nada de portar `crew_data` por migration ([[feedback_v4_dados_so_do_admin]]) |
| Cinco freios, desvios do orquestrador, `emits` do assento, recusa graciosa, assistentes | 🎯 sem forma definida no vault |

---

## Princípios do vault que o modelo obedece

| # | Princípio | Consequência no modelo |
|---|---|---|
| P-1 | **Camadas só conhecem a de baixo** (repertório → identidade → composição) | Método e dossiê não têm FK para agente; agente não tem FK para squad/fase (**invariante P1**) |
| P-2 | **O squad contém seu processo, mas só referencia seus agentes** | Fase é filha do squad (CASCADE); assento aponta para agente (RESTRICT) |
| P-3 | **Nada entre elenco e fase** | Sem `squad_role`. A fase referencia assentos |
| P-4 | **O motor não mora na identidade do agente** (P20) | `motor` efetivo é do assento e do orquestrador; `agente.model` é só default do card, SENSÍVEL |
| P-5 | **Identidade ≠ posição** | Fase: slug estável + `ordinal`. Assento: `(squad, ordinal)`. Linhas de repertório: `(agente, ordinal)` |
| P-6 | **Cópia, não vínculo**, para modelo de fase e squad duplicado | Linhagem `copiado_de`/`copiada_de` = procedência, nunca FK |
| P-7 | **Tri-estado** em `leitura.*` e `verificacao` | Coluna nullable com semântica de "ausente" documentada; nunca achatar em boolean |

---

## Modelo-alvo

### Visão geral

```mermaid
erDiagram
  SQUAD ||--o{ SQUAD_VERSION : versiona
  SQUAD ||--o{ SQUAD_TENANT : audiencia
  SQUAD_VERSION ||--o{ SEAT : elenco
  SQUAD_VERSION ||--o{ PHASE : processo
  PHASE ||--o{ PHASE_PARTICIPANT : participantes
  PHASE_PARTICIPANT }o--|| SEAT : "senta"
  SEAT }o--|| AGENT : especialista
  SEAT }o--o| DOSSIER : "ancora (dossie do assento)"
  SQUAD_VERSION }o--o| AGENT : sintetizador
  SQUAD_VERSION }o--o| METHOD : "rubrica (kind=rubric)"
  AGENT ||--o{ AGENT_VERSION : versiona
  AGENT_VERSION ||--o{ AGENT_METHOD_LINE : "## Seus instrumentos"
  AGENT_VERSION ||--o{ AGENT_DOSSIER_LINE : "## Seus dossiês"
  AGENT_DOSSIER_LINE ||--o{ AGENT_DOSSIER_LINE_SLICE : "Arquivo(s)"
  AGENT_DOSSIER_LINE_SLICE }o--|| DOSSIER_SLICE : recorte
  AGENT_VERSION ||--o{ AGENT_TENSION : tensions
  AGENT_TENSION }o--|| AGENT : "em tensao com"
  AGENT_METHOD_LINE }o--|| METHOD : metodo
  AGENT_DOSSIER_LINE }o--|| DOSSIER : dossie
  METHOD ||--o{ METHOD_VERSION : versiona
  DOSSIER ||--o{ DOSSIER_VERSION : versiona
  DOSSIER ||--o{ DOSSIER_SLICE : recortes
  DOSSIER_SLICE ||--o{ DOSSIER_SLICE_VERSION : versiona
```

Todas as peças-raiz seguem o padrão já existente no `ai_crew`: **identidade** (`id`, `slug`,
`published_version_id`, `tenant_id`, `created_*`, `archived_*`) + **versão**
(`version`, `status draft|published`, `content_hash`, `created_at`, `published_at`).
Os vínculos de composição/repertório pertencem à **versão** de quem declara.

### Metadados de acervo, comuns às 4 peças (PRD §4.5/§6.6)

| Campo | Valores | Vault | Entra agora? |
|---|---|---|---|
| `lifecycle` | `draft` \| `published` | ✅ só squad — **o único gate de START** | já existe como `status` da versão |
| `validation_state` | `rascunho`·`ensaiado`·`em_uso`·`curado` | 💤 squad · 🎯 demais | **coluna nullable, sem leitor** (decisão D-4) |
| `scope` (âmbito) | `pessoal`·`time`·`organizacao`·`aposentado` | 💤 squad · 🎯 demais | idem |
| `owner` (dono) | texto | 💤 | idem |
| `copied_from` (linhagem) | `<slug>@<versão>` | 💤 | idem — texto, **nunca FK** (P-6) |
| diário de composição | quem/quando/por quê | 🎯 | fora — o versionamento (`created_by`, `published_at`) cobre o mínimo |

> ⚠ `status` da vitrine **não** é ciclo de vida; audiência (`squad_tenant`/`all_clients`) **não** é âmbito. Três eixos, três perguntas (vault `squad.md`).

---

### 1. Dossiê e recorte (camada 1)

**`dossier`** (identidade) + **`dossier_version`**

| Campo | Tipo | Vault | Nota |
|---|---|---|---|
| `slug` | text, único por tenant | nome da pasta | referenciado por assento e linha do agente |
| `name` | text | `name` | default = slug |
| `description` | text | `description` | |
| `sources` | **jsonb `Fonte[]`** | `sources` | hoje `text[]` — perde estrutura (débito registrado no vault) |
| `index_body` | text | corpo do `INDEX.md` | sumário dos recortes |

**`dossier_slice`** (identidade, filha do dossiê) + **`dossier_slice_version`**

| Campo | Tipo | Vault | Nota |
|---|---|---|---|
| `filename` | text, único por dossiê | nome do arquivo | o que a coluna Arquivo(s) do agente cita |
| `slice` | text | slug do arquivo | "slice" é endereço; na tela, **documento** |
| `sources` | jsonb `Fonte[]` | `sources` | |
| `body` | text | corpo | o que entra no prompt (capado por `_cap_dossier`) |
| `ordinal` | int | posição no diretório | |

**`Fonte`** (objeto jsonb, compartilhado por dossiê, recorte e método)

| Campo | Obrigatório | Valores |
|---|---|---|
| `ref` | **sim** | texto citável |
| `localizador` | não | URL ou id estável |
| `tipo` | não | `regulador`·`pesquisa`·`imprensa`·`review`·`norma`·`documento-cliente` |
| `data` | não | ISO 8601 (da fonte) |
| `capturado_em` | não | ISO 8601 (da coleta) |
| `evidencia_id` | não | id no aira-brain |

### 2. Método (camada 1)

**`method`** + **`method_version`**

| Campo | Tipo | Vault | Estado hoje no `ai_crew` |
|---|---|---|---|
| `slug` | text | nome do arquivo | ✅ |
| `name`, `description` | text | | ✅ |
| `kind` | enum `technique`\|`framework`\|`rubric` | **obrigatório** | ✅ (sem CHECK?) |
| `modes` | `text[]` ⊆ {`opening`,`inquiry`,`divergence`,`convergence`,`critique`,`synthesis`,`sequence`,`verification`} | `modes` | ✅ — falta CHECK do vocabulário |
| `sources` | jsonb `Fonte[]` | `sources` | ⚠ `text[]` |
| `body` | text | corpo (`O que é`·`Quando usar`·`Como aplicar`·`Armadilhas`) | ✅ |
| `gera` | `text[]` de slugs de módulo | `gera` (07/09) | ❌ falta |
| `human_validation` | jsonb `{grau: sugerida\|obrigatoria, motivo}` nullable | `validacao-humana` (23/09) | ❌ falta |
| `visual_artifact` | ref nullable (`none` → NULL) | `visual-artifact` | ✅ via `method_visual_artifact` |

### 3. Agente (camada 2)

**`agent`** (hoje `expert`) + **`agent_version`** (hoje `expert_version`)

| Campo | Tipo | Vault | Nota |
|---|---|---|---|
| `slug` | text | nome do arquivo | referenciado pelo assento |
| `name` | text | H1 vence frontmatter | |
| `archetype` | enum `expert`·`thinking-lens`·`stakeholder`·`evaluator`·`synthesizer` | **obrigatório** | valor novo = erro |
| `description` | text | | |
| `model` | text nullable, **SENSÍVEL** | default do card | nunca sai em resposta a cliente; o assento sobrepõe (P-4) |
| `uses_methods`, `uses_dossiers` | bool | `methods`, `dossiers` | `false` = ausência legítima (stakeholder) |
| `uses_datasets`, `default_knowledge` | bool / `text[]` | 💤 reservados | manter, sem leitor |
| `persona` | text, **SENSÍVEL** | o corpo sem as duas tabelas | vira system prompt |

**`agent_method_line`** — `## Seus instrumentos` (identidade `(agent_version, ordinal)`)

| Campo | Tipo | Regra |
|---|---|---|
| `ordinal` | int | **a ordem importa**: `leitura.metodos: N` corta pelas N primeiras |
| `method_id` | FK `method` | existe |
| `purpose` | text | "para que serve" |
| `modes` | `text[]` | **⊆ `method.modes`** da versão publicada (guarda `_violacoes_do_repertorio`) |

**`agent_dossier_line`** — `## Seus dossiês` (identidade `(agent_version, ordinal)`)

| Campo | Tipo | Regra |
|---|---|---|
| `ordinal` | int | `leitura.dossie: N` corta pelas N primeiras **linhas** |
| `dossier_id` | FK `dossier` | o mesmo dossiê pode aparecer em várias linhas |
| `purpose` | text | **por linha** (não por arquivo) |

**`agent_dossier_line_slice`** — a coluna Arquivo(s): `(line, dossier_slice_id)`; **zero linhas = o dossiê inteiro**. Regra: o recorte pertence ao `dossier_id` da linha.

**`agent_tension`** — `(agent_version, other_agent_id)`; CHECK `other ≠ self`. Metadado do card: **nunca** entra no prompt (P4 do PRD).

> O agente **não** tem: motor efetivo, sustentação, tarefa, fase, squad (P1).

### 4. Squad (camada 4)

**`squad`** (identidade + audiência) + **`squad_version`**

| Grupo | Campo | Tipo | Vault | Estado |
|---|---|---|---|---|
| identidade | `slug`, `name`, `description`, `language` (`pt-BR`) | | ✅ | ✅ |
| audiência | `all_clients` + `squad_tenant(squad_id, tenant_id)` | | ✅ (21/09) | ✅ v4_0004 |
| condução | `orchestrator_title` | text default `Orquestrador` | `orquestrador.titulo` | ✅ |
| | `orchestrator_model` | spec `provider:model` nullable | `orquestrador.motor` | ❌ falta |
| | `context` | text | `contexto.comum` | ✅ |
| | `context_strategic` | text | `contexto.estrategico` — **só o orquestrador** | ✅ |
| | `objective_goal` · `objective_decision` · `objective_truth` | text | cadeia de objetivo, 3 elos do squad (o 4º é da fase) | ✅ já existem (🎯 no vault) |
| | `posture` | `text[]` | `postura` — orquestrador **e** todo spawn | ✅ |
| | `synthesizer_agent_id` | FK `agent` nullable | `sintetizador` (pode estar fora do elenco) | ✅ como `synthesizer_fallback_expert_id` (renomear) |
| entregável | `deliverable_template` | ref nullable | `entregavel.template` | ✅ via `squad_visual_artifact` |
| | `deliverable_modules` | `text[]` slugs de módulo | `entregavel.modulos` | ❌ falta |
| | `deliverable_format` | enum `tela`·`documento`·`impressao`·`markdown` default `tela` | `entregavel.formato` | ❌ falta |
| verificação | `quality_gate` | **jsonb nullable** `{ativa, rubrica, amostras, ancoragem, juiz}` | `verificacao` | ⚠ hoje 2 colunas achatadas (`quality_gate_enabled`, `quality_gate_judge_model`) — perde o tri-estado, `amostras`, `ancoragem`, `rubrica` |

Regras da verificação: bloco **NULL = sem gate**; `ativa:false` é gate desligado que ainda carrega `ancoragem:true, amostras:1`. `ancoragem` default **true**. `rubrica` → método com `kind = rubric`.

#### 4.1 Assento — `seat` (hoje `squad_expert`)

| Campo | Tipo | Vault | Regra |
|---|---|---|---|
| **PK** `(squad_version_id, ordinal)` | | identidade `(squad, ordinal)` | ⚠ hoje `(squad_version_id, expert_id)` impede repetir agente |
| `agent_id` | FK `agent`, **RESTRICT** | `especialista` (obrigatório) | |
| `dossier_id` | FK `dossier` nullable | `dossie` — âncora do assento | distinto dos dossiês do repertório |
| `model` | spec nullable | `motor` — vence fase e sessão | ver D-5 |
| `sustain` | enum `low`·`medium`·`high` nullable | `sustentacao` 💤 | coluna sem leitor (Onda D) |

#### 4.2 Fase — `phase` (hoje `squad_phase`)

Identidade `(squad_version_id, slug)`; `ordinal` = posição no `processo`. CASCADE com a versão do squad.

| Grupo | Campo | Tipo | Vault |
|---|---|---|---|
| forma | `slug`, `name`, `ordinal` | | identidade ≠ posição |
| | `primitive` | enum dos 8 slugs | `primitiva` (família **derivada**, nunca gravada) |
| | `variant` | text nullable | `variante` (o modo da fase) |
| | `rounds` | `text[]` | `rodadas` (só `round-robin`) |
| quem | `phase_participant(phase, seat_ordinal)` + `participants_mode` enum `assentos`·`todos`·`sintetizador`·`orquestrador` | `participantes` | vazio = fase do orquestrador; ver D-2 |
| | `task` | text | `tarefa` — vale para quem está na mesa |
| | `tasks_by_agent` | jsonb `{slug \| orchestrator \| orchestrator_auto: texto}` | `tarefa_por_especialista` |
| | `participation` | enum `none`·`observe`·`gate`·`contribute`·`collaborate` nullable | `participacao` (HITL) |
| | `checkpoint` | text nullable | `marco` |
| | `gate_required` | bool default false | `pausa_obrigatoria` |
| leitura (tri-estado) | `inject_dossier` | int nullable (NULL = tudo, 0 = nada, N) | `leitura.dossie` |
| | `inject_methods` | int nullable (idem) | `leitura.metodos` ✅ v4_0009 |
| | `inject_record` | int nullable (NULL/0 = só cabeçalho, N = íntegra) | `leitura.registro` — default invertido |
| | `inject_direct` | int nullable (NULL = 1) | `leitura.direto` |
| | `inject_prior` | `text[]` nullable (NULL = todas) | `leitura.anterior` — slugs de fases **anteriores** |
| | `inject_lens` | jsonb nullable (`true` \| `[slugs]`) | `leitura.lente` |
| contrato | `units` | jsonb (int \| `{slug:int}`) | `unidades` |
| | `unit_label` | jsonb (texto \| mapa) | `rotulo_da_unidade` |
| | `units_from` | enum `prior` nullable | `unidades_de` |
| | `budget_words` | int nullable | `teto_de_palavras` |
| | `per_unit` | jsonb (lista \| mapa) | `contrato.por_unidade` |
| | `phase_level` | `text[]` | `contrato.nivel_da_fase` (exaustiva) |
| | `field_notes` | jsonb `{campo: frase}` | `contrato.notas` |
| | `example` | jsonb (texto \| mapa) | `contrato.exemplo` |
| saída | `consolidate` | enum `synthesize`·`record`·`transpose`·`none` default `synthesize` | `consolidacao` |
| | `artifact` | text `NN-nome` | `artefato` (o trilho) |
| | `deliverable_blocks` | jsonb | `blocos_do_entregavel` |
| | `rationale` | jsonb `{caminho: prosa}` | `justificativa` (nunca `notas`) |
| | `copied_from` | text nullable | `copiada_de` 💤 |
| | `objective_link` | text nullable | 4º elo da cadeia de objetivo (🎯) — ver D-6 |

Legado a **remover** de `squad_phase`: `slots` (🪦), `gate`/`hitl` (substituídos por `participation`/`checkpoint`/`gate_required`), `budget`, `writer`, `participants text[]`, `tasks` por papel.

---

## Requisitos

### Repertório (camadas 1–2)

| ID | Requisito |
|---|---|
| MD-01 | Dossiê, recorte e método guardam `sources` como lista de `Fonte` estruturada (jsonb), com `ref` obrigatório |
| MD-02 | Recorte tem `filename` único dentro do dossiê e `ordinal` |
| MD-03 | Método guarda `kind` (CHECK), `modes` (CHECK de vocabulário), `gera` e `human_validation` |
| MD-04 | Agente guarda `archetype` (CHECK dos 5), `model` e `persona` marcados SENSÍVEIS (não serializados em rota de cliente) |
| MD-05 | Linha de método do agente: identidade `(agent_version, ordinal)`, `purpose`, `modes ⊆ method.modes` |
| MD-06 | Linha de dossiê do agente: identidade `(agent_version, ordinal)`, `dossier_id`, `purpose` **por linha**, N recortes (0 = dossiê inteiro); cada recorte pertence ao dossiê da linha |
| MD-07 | Tensão é aresta N:N `agent_version → agent`, sem auto-tensão; nunca injetada no prompt |
| MD-08 | Nenhuma tabela de repertório (método, dossiê, recorte) tem FK para agente ou squad; nenhuma do agente tem FK para squad/fase (P1) |

### Composição (camada 4)

| ID | Requisito |
|---|---|
| MD-10 | Squad guarda condução completa: título e motor do orquestrador, contexto comum e estratégico, 3 elos do objetivo, postura, sintetizador |
| MD-11 | Assento tem identidade `(squad_version, ordinal)` e permite o mesmo agente mais de uma vez |
| MD-12 | Assento guarda `agent_id` (RESTRICT, nulo só em rascunho), `archetype`, `focus`, `dossier_id`, `sustain`; **sem motor** (D-5 ajustada) |
| MD-13 | **O assento absorve o papel** (D-9): `squad_role` e `squad_expert.role_id` deixam de existir; o elenco é ligado à fase diretamente; publicar exige agente em todo assento |
| MD-14 | Fase tem identidade por slug dentro da versão do squad e `ordinal` = posição no processo; reordenar não muda slug |
| MD-15 | Participantes da fase referenciam **assentos do elenco da mesma versão** (ou os modos `todos`/`sintetizador`/orquestrador) |
| MD-16 | `leitura.*` preserva tri-estado: NULL ≠ 0 ≠ N; `inject_prior` só aceita slugs de fases de `ordinal` menor |
| MD-17 | Fase guarda o contrato inteiro (`units`, `unit_label`, `units_from`, `budget_words`, `per_unit`, `phase_level`, `field_notes`, `example`) |
| MD-18 | Fase guarda participação (`participation`, `checkpoint`, `gate_required`) e saída (`consolidate`, `artifact`, `deliverable_blocks`, `rationale`) |
| MD-19 | Squad guarda entregável (`template`, `modules[]`, `format`) e verificação como bloco nullable (tri-estado), `ancoragem` default true, `rubrica` → método `kind=rubric` |
| MD-20 | Ciclo de vida (`draft`/`published`), vitrine e audiência ficam em campos distintos |

### Transversais

| ID | Requisito |
|---|---|
| MD-30 | As 4 peças-raiz são versionadas (draft/published, uma publicada corrente) — padrão atual do `ai_crew` mantido |
| MD-31 | Metadados `validation_state`, `scope`, `owner`, `copied_from` existem como colunas nullable nas 4 peças (dormentes) — ver D-4 |
| MD-32 | Toda guarda do grafo listada abaixo tem dono: CHECK/FK no banco ou validação nomeada no use case de publicação |
| MD-33 | Run pode ser reproduzido: a versão de cada peça usada é determinável — ver D-1 |

### Guardas do grafo → onde vivem

| Guarda (vault) | Onde |
|---|---|
| slug referenciado existe (agente, método, dossiê, recorte) | FK |
| `binding.modes ⊆ method.modes` | validação na publicação do agente |
| recorte da linha ∈ dossiê da linha | FK composta `(dossier_id, slice_id)` ou validação |
| tensão consigo mesmo | CHECK |
| participante da fase ∈ elenco | FK composta `(squad_version_id, seat_ordinal)` |
| `leitura.anterior` aponta fase anterior existente | validação na publicação do squad |
| `rubrica` é `kind=rubric` | validação |
| `gera` → módulo existe, `origem: metodo`, modo em comum | validação contra o registro de módulos (git) |
| `entregavel.modulos` alcançável por elenco → agente → método `gera` | validação (é **erro**, não recomendação) |
| vocabulários fechados (archetype, kind, modes, primitive, participation, consolidate, format, sustain) | CHECK |

---

## ai_crew hoje → alvo

| Tabela hoje | Alvo | Mudança |
|---|---|---|
| `dossier` / `dossier_version` | idem | `sources text[]` → jsonb `Fonte[]` |
| `dossier_slice` / `_version` | idem | idem `sources`; UNIQUE `(dossier_id, filename)` |
| `method` / `method_version` | idem | + `gera`, `human_validation`; `sources` → jsonb; CHECKs |
| `expert` / `expert_version` | `agent` / `agent_version` (renomear? D-3) | `tensions` (array, **vazio nas 50 versões**) → tabela `agent_tension` |
| `expert_method` | `agent_method_line` | PK `(version, ordinal)` |
| `expert_dossier` + `expert_dossier_slice` | `agent_dossier_line` + `agent_dossier_line_slice` | o `purpose` sobe para a linha; um propósito para N arquivos (D-7) |
| `squad` | idem | — |
| `squad_version` | idem | + `orchestrator_model`, `deliverable_modules`, `deliverable_format`, `quality_gate jsonb`, metadados D-4; − `backbone`, `recipe_origin`, `quality_gate_enabled`, `quality_gate_judge_model`; renomear `synthesizer_fallback_expert_id` |
| `squad_role` | **removida** | geração Receita |
| `squad_expert` | `seat` | PK `(squad_version_id, ordinal)`; − `role_id`; + `model`, `sustain` |
| `squad_phase` | `phase` + `phase_participant` | colunas da seção 4.2; − legado |
| `squad_method` | **avaliar** | o vault não tem aresta squad→método além da rubrica |
| `squad_visual_artifact`, `method_visual_artifact` | idem | — |
| `orch_phase_settings` etc. | fora | camada 5; atenção ao `ON DELETE RESTRICT` sob versões em CASCADE |

---

## Decisões em aberto (gray areas)

| ID | Pergunta | Opção (a) | Opção (b) | Recomendação |
|---|---|---|---|---|
| D-1 | Vínculos apontam para **identidade** ou **versão**? (assento → agente, linha → método/dossiê) | identidade + o run **pina** o conjunto de versões publicadas no START | FK direta para a versão | (a): o vault diz "trocar um especialista alcança todas as fases" e "a sessão pina a revisão" — a reprodutibilidade é da sessão, não do vínculo |
| D-2 | Participante da fase por **assento (ordinal)** ou por **slug de agente** como no YAML? | ordinal (resolve agente repetido) | slug (fiel ao autorado; ambíguo com repetição) | (a) |
| D-3 | Renomear `expert*` → `agent*` | sim, junto da migration | manter nome físico, mapear no domínio | (b): P13 "protege o usuário, não o código" |
| D-4 | Criar já `validation_state`/`scope`/`owner`/`copied_from` dormentes nas 4 peças? | sim, nullable | só quando houver leitor | (b) para agente/método/dossiê; manter só `copied_from` no squad |
| D-5 | Motor do assento: spec `provider:model` ou referência a `participant_deployment` (v4 já resolve todo agente por deployment)? | spec texto | FK de deployment | (b), alinhado ao motor v4 |
| D-6 | 4º elo da cadeia de objetivo na fase | coluna `objective_link` agora | esperar N2.7 | (b) |
| D-7 | Linha de dossiê agrupando N arquivos sob 1 propósito | adotar (fiel ao vault) | manter um propósito por recorte (hoje) | já recusada em 22/10 na feature `agente-dossie-ordem-das-linhas`; reconfirmar |
| D-8 | Fase como peça reutilizável (modelo de fase) | tabela própria de modelos, copiados para o squad | só `copied_from` | (b) — 🎯 sem forma no vault |

---

## Critérios de aceite

1. Para cada chave das notas `20-chaves/chaves-{do-squad,da-fase,do-assento,do-agente,do-metodo,do-dossie,da-verificacao}.md` existe uma linha nesta spec com destino (coluna/tabela/fora).
2. Um squad com o mesmo agente em 3 assentos é gravável e lido na ordem.
3. `leitura.dossie` ausente, `0` e `2` fazem round-trip distintos; `verificacao` ausente e `ativa:false` também.
4. `Fonte` com só `ref` e com os 6 campos faz round-trip.
5. Publicar um agente com `binding.modes ⊄ method.modes`, um recorte de outro dossiê ou auto-tensão falha com erro nomeado.
6. Nenhuma tabela de método/dossiê/agente referencia squad ou fase.
7. Não existe `squad_role` nem coluna por papel no schema final.
