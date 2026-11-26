---
tipo: chain
tags: [repertorio, v4]
aliases: [Chain de repertório, Repertório, O que o agente sabe, Cardápio da lente]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/admin/domain/entities.py
  - apps/api-ai-squad/app/modules/admin/domain/acervo.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/session_catalog.py
  - apps/api-ai-squad/app/modules/orchestration/domain/convocation.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/service.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/toolbox.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/prompts.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/convene_prompts.py
  - apps/api-ai-squad/app/bootstrap/settings.py
  - apps/api-ai-squad/migrations/versions/20261021_v4_0009_phase_inject_methods.py
  - apps/api-ai-squad/migrations/versions/20261022_v4_0012_acervo_aditivo.py
  - apps/api-ai-squad/docs/decisions.md (C-4, AD-22, AD-26, AD-30, AD-31)
  - docs/handoff-backend/44-compositor-ficha-e-cliente-no-v4.md (AD-42, a criar)
  - apps/api-ai-squad/docs/metodos-e-dossies.md
  - apps/web/src/features/aira-squad/studio/compose/sections/MethodsCutChoice.tsx
---

# Chain 2 · Repertório: o que o agente leva para a mesa

> [!abstract] Em uma frase
> O repertório é o que um agente carrega para qualquer squad (os métodos que sabe aplicar e os documentos que pode consultar), e esta chain mostra como ele sai do acervo e chega, cortado e escolhido, ao trabalho da fase.

Três camadas decidem, cada uma dentro do que a anterior deixou: o **autor** define o que existe e quanto entra em cada fase, o **orquestrador** define quem trabalha, e o **agente** define o que abre. O código confere cada escolha.

```mermaid
flowchart TD
  subgraph Autor["Antes da sessão: o autor, no Studio"]
    A["Agente"] -->|"métodos, com para quê, modos e ordem"| M["Métodos"]
    A -->|"linhas de dossiê, com para quê"| D["Documentos do dossiê"]
    A -.->|tensões| A2["Outro agente"]
    M -.->|gera| C["Componentes do entregável"]
    S["Assento do squad"] -->|senta| A
    S -.->|"dossiê do assento (restringe)"| D
    F["Fase"] -->|"Métodos que as lentes recebem<br/>Todos · Nenhum · Até N"| CUT["Corte"]
  end
  subgraph Sessao["Na sessão"]
    O["Orquestrador convoca<br/>vê o repertório como perfil"] --> L["Lente do agente<br/>recebe o cardápio"]
    CUT --> L
    L -->|abrir método| M2["Ficha do método"]
    L -->|abrir dossiê| D2["Trecho do documento"]
    M2 --> R["Contribuição"]
    D2 --> R
    R --> U["Registro da fase<br/>métodos usados, fontes citadas"]
  end
  M --> O
  D --> L
```

## Os passos

1. **O autor monta o repertório do agente.** Na ficha do agente, liga os métodos (cada um com "para quê", modos e ordem) e os documentos (por dossiê inteiro ou por trechos, cada linha com "para quê"). Liga também se o agente usa métodos e se usa dossiês: desligado, aquele tipo de material não existe para ele.
2. **O autor senta o agente num assento.** O assento pode restringir o agente a um dossiê só, o daquele squad. Ver [[assento]].
3. **O autor corta por fase.** No cartão da fase, **Métodos que as lentes recebem**: **Todos** (o padrão), **Nenhum**, ou **Até N**. A fase decide quanto, nunca qual.
4. **A sessão começa e fixa as versões** do agente, dos métodos e dos documentos. Mudanças no acervo depois disso não alcançam a sessão.
5. **O orquestrador convoca.** Antes de cada fase com agentes, ele lê o desafio, o que veio antes e o perfil de cada candidato (descrição, arquétipo, métodos com "para quê" e modos) e escolhe quem trabalha. Não escolhe método nem documento. Se a convocação falhar três vezes, todos os candidatos trabalham, com o mesmo material.
6. **A lente recebe o cardápio.** A instrução é a lente do agente; o cardápio lista os métodos e os documentos liberados, cada um com o "para quê".
7. **O agente escolhe o que abrir.** Na primeira rodada ele é obrigado a abrir algo; tem até quatro rodadas. Há tetos de tamanho: métodos até 6.500 caracteres cada e 9.000 no total; documentos até 45 mil cada e 100 mil no total. Com "Até N", a abertura de número N+1 é recusada.
8. **O agente escreve.** As citações só podem vir dos documentos que ele de fato abriu.
9. **A fase registra** os métodos que cada agente usou. Ver [[05-procedencia]].

## As arestas do repertório

| Aresta | Onde se declara | O que carrega | Quem lê hoje | Estado |
|---|---|---|---|---|
| agente → método | ficha do agente, Métodos | "para quê", modos, ordem | motor (cardápio e convocação), Studio | ✅ |
| agente → documentos | ficha do agente, Dossiês | dossiê, trechos, "para quê" | motor (cardápio), se o agente usa dossiês | ✅ |
| assento → dossiê | o squad | um dossiê que restringe o agente | motor | ✅ |
| agente ↔ agente | ficha do agente, Tensões | só a direção | "Sugerir participantes"; motor não | 🟡 |
| método → componente | o método, "gera" | os componentes que ele sabe preencher | Studio; o [[compositor]] é 🎯; motor não | 🟡 |
| método → artefato visual | o método | o desenho da técnica | ninguém | 💤 |

🎯 = alvo nesta branch (spec em `docs/handoff-backend/44-compositor-ficha-e-cliente-no-v4.md`). O resto desta chain (convocação, escolha pela lente, corte por fase, linhas de dossiê, pino) já está na develop.

## O eixo que não foi portado: o modo de trabalho

No motor antigo, cada forma de interação tinha um modo (investigação, divergência, crítica, convergência, síntese), e o repertório do agente era filtrado por ele: numa fase de divergência, só entravam os métodos que o agente declarava usar em divergência. Na v4 os modos continuam gravados no método e em cada vínculo, mas **ninguém filtra por eles** 🪦. O orquestrador os vê como informação na convocação, e o Studio os usa para agrupar a estante de métodos.

## Duas portas para o dossiê

| Porta | Quem decide | Serve para |
|---|---|---|
| Repertório do agente | o autor do agente | o que ele sabe consultar, em qualquer squad |
| Dossiê do assento | o autor do squad | em que este squad ancora o agente; restringe as linhas do repertório a esse dossiê (ou, sem linha, ao dossiê inteiro) |

Além do repertório, a lente pode buscar no corpus do cliente (anexos e entregáveis anteriores) com uma ferramenta de busca própria. Isso não é repertório do agente: ver [[corpus-do-cliente]].

## O que mudou em relação ao motor antigo

> [!note] Antes e agora
> No motor antigo, o repertório morava em tabelas de prosa dentro do arquivo do agente, e a fase cortava métodos e dossiês por chaves de leitura. Na v4 o repertório é dado no banco, a fase corta só métodos (o corte de dossiês não foi portado) e quem escolhe o método é a lente. Durante algumas semanas o orquestrador designava os métodos na convocação; isso saiu.

> [!example]- Para devs e agentes de IA
> **Gravação.** `AgentBody.methods` (`AgentMethodLink`: `method_slug`, `ordinal`, `purpose`, `modes`) → `expert_method`; `AgentBody.dossiers` (`AgentDossierLink` com `slices`) → `expert_dossier_line` + `expert_dossier_line_slice` (`acervo.dossier_lines`: uma linha por dossiê e propósito, sem arquivo = dossiê inteiro) e, em dual-write, `expert_dossier`/`expert_dossier_slice`; tensões → `expert_version.tensions` + `expert_tension`. Corte por fase: `orch_phase_settings.inject_methods` (`v4_0009`, `CHECK >= 0`; `SquadPhaseIn.inject_methods` no admin, `PanelPhaseIn` no painel, omitido mantém).
>
> **Leitura no motor `graph`** (`session_catalog.py`): `Seat.methods` (`SeatMethod`: `slug`, `purpose`, `modes`, `description`) só com `uses_methods`; `Seat.dossier_slices` (`SeatSlice`: `ref`, `purpose`) só com `uses_dossiers`, em ordem de linha; `squad_seat.dossier_id` restringe. `PhaseSpec.inject_methods`. Pino: `orch_run_pin`, gravado no primeiro `load_plan` do run.
>
> **Convocação** (AD-26 revista pela AD-30): `domain/convocation.py`, prompts `engine/prompts/convene/` `.v2`, schema `convocados[].assento`, `dispensados`, `justificativa`; métodos que o modelo mande são ignorados. `SESSION_CONVENE` (padrão `true`), `SESSION_CONVENE_MAX_ATTEMPTS` (3); esgotou → todos os assentos, mesmo material.
>
> **Lente** (`phases/service.py` `run_lens`, `_tool_loop`; `phases/toolbox.py`; `phases/prompts.py` `lens_tools`, `preinjected_material`): ferramentas `abrir_metodo` e `abrir_dossie` com `SESSION_SPAWN_TOOLS=true` (padrão); `SESSION_SPAWN_TOOLS_FORCE`, `SESSION_TOOL_ROUNDS=4`; limites `METHOD_FILE_MAX_CHARS`, `METHOD_AGENT_MAX_CHARS`, `DOSSIER_FILE_MAX_CHARS`, `DOSSIER_AGENT_MAX_CHARS`. `inject_methods`: `null` tudo, `0` sem ferramenta e sem bloco, N = orçamento de aberturas (`method_limit_reached`) ou, na pré-injeção, os N primeiros por `ordinal`. Registro: passo `LENS` com `methods`; artefato da fase e detalhe da sessão com `used_methods`. Busca no corpus do cliente: `buscar_conhecimento` (AD-31), só no caminho de ferramentas.
>
> **Motor `loop`** (fora do padrão): o orquestrador delega o par participante e método por desenho; dossiês vêm da lista do run, com `search_dossier` até `max_tool_calls`.
>
> **Não portado.** Filtro primitiva → modo → método (o `ai_crew` não guarda o modo da primitiva, AD-26 e AD-30); `leitura.dossie` e as outras torneiras de leitura da fase (as colunas `inject_dossier`, `inject_record`, `inject_direct`, `inject_prior`, `inject_lens` da `v4_0012` existem e não são lidas); conferência de que os modos do vínculo cabem nos modos do método.
