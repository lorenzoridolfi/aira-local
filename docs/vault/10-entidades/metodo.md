---
tipo: entidade
tags: [repertorio, v4]
aliases: [Método, Métodos, Técnica, Instrumento, method_version, Rubrica]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/admin/domain/entities.py
  - apps/api-ai-squad/app/modules/admin/domain/rules.py
  - apps/api-ai-squad/app/modules/admin/interfaces/http/schemas.py
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/tables.py
  - apps/api-ai-squad/app/modules/admin/interfaces/http/compat/v3_router.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/session_catalog.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/deliverable_catalog.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/toolbox.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/prompts.py
  - apps/api-ai-squad/app/modules/orchestration/domain/session_material.py
  - apps/api-ai-squad/app/bootstrap/settings.py
  - apps/api-ai-squad/migrations/versions/20261021_v4_0009_phase_inject_methods.py
  - apps/api-ai-squad/migrations/versions/20261022_v4_0012_acervo_aditivo.py
  - apps/api-ai-squad/docs/decisions.md (C-4, AD-3, AD-17, AD-26, AD-30)
  - docs/handoff-backend/40-estrutura-do-entregavel.md (AD-37, a criar: `generates` na lista)
  - apps/api-ai-squad/docs/metodos-e-dossies.md
  - apps/web/src/features/aira-squad/studio/shelf/MethodShelf.tsx
  - apps/web/src/features/aira-squad/studio/shelf/MethodDetailPanel.tsx
  - apps/web/src/features/aira-squad/studio/lib/use-studio-methods.ts
  - apps/web/src/features/aira-squad/studio/compose/sections/MethodsCutChoice.tsx
  - apps/web/src/features/aira-squad/studio/lib/validacao-humana.ts
  - apps/web/src/features/aira-squad/studio/lib/studio-fixture.ts
  - D:/Git/aira-v1/skills/aira-ux-writing/knowledge/library.md
---

# Método

> [!abstract] Em uma frase
> O método é a ficha de uma técnica de trabalho (o que é, quando usar, como aplicar, as armadilhas) que um agente pode abrir e aplicar durante a sessão, quando julga que serve.

## Para que serve

Um método é conhecimento curado, não uma ordem. Exemplos do acervo: dimensionamento de mercado ([[market-sizing]]), matriz de decisão ([[decision-matrix]]), mapa de empatia. Cada [[agente]] tem no repertório os métodos que domina, com uma nota de "para quê" em cada um. Na sessão, **quem escolhe o método é o próprio agente**: ele vê o cardápio e abre o que acha útil para a tarefa.

O autor do squad controla só **quanto** do repertório chega a cada fase: todos os métodos, nenhum, ou até N. A fase não escolhe **qual** método entra.

Um método especial é a **rubrica**: os critérios com que a [[verificacao]] confere o entregável. Ela mora no acervo como método do tipo rubrica.

## Como funciona

Três decisões, em três momentos (detalhe em [[02-repertorio]]):

| Momento | Quem decide | O que decide |
|---|---|---|
| Antes da sessão | o autor, no Studio | quais métodos cada agente tem no repertório e, por fase, quantos chegam às lentes (**Todos**, **Nenhum** ou **Até N**) |
| No início da fase | o [[orquestrador]] | só quem trabalha. Ele vê os métodos de cada candidato como perfil, mas não designa nenhum |
| Durante o trabalho | o agente | quais métodos abrir, dentro do corte da fase |

No modo padrão, o agente recebe um cardápio com o nome de cada método e o "para quê" do vínculo. Para ler a ficha inteira, ele usa a ferramenta **abrir método**. Na primeira rodada ele é obrigado a abrir alguma coisa; tem até quatro rodadas para ler e decidir. A ficha chega cortada se for longa: até 6.500 caracteres por método e 9.000 no total por agente. Com "Até N", o cardápio mostra o repertório inteiro, mas a abertura de número N+1 é recusada com aviso de limite.

Depois da fase, o registro guarda **os métodos que cada agente de fato abriu**. Quem não abriu nenhum fica de fora da lista.

```mermaid
flowchart LR
  R["Repertório do agente<br/>métodos com o para quê"] --> C{"Corte da fase<br/>Todos · Nenhum · Até N"}
  C -->|Nenhum| X["sem cardápio de métodos"]
  C -->|Todos ou Até N| K["Cardápio na lente"]
  K -->|abrir método| F["Ficha do método<br/>até 6.500 caracteres"]
  F --> T["Contribuição"]
  T --> U["Métodos usados<br/>no registro da fase"]
```

### O que uma ficha de método carrega

| Parte | Para que serve | Quem usa hoje | Estado |
|---|---|---|---|
| Nome, descrição | identificar o método | Studio; a descrição vai ao orquestrador na convocação | ✅ |
| Tipo | técnica, framework ou rubrica | Studio; a rubrica vai ao juiz da verificação | ✅ |
| Instruções (o corpo da ficha) | como aplicar a técnica | o agente, quando abre o método | ✅ |
| Modos | em que modos de trabalho a técnica serve (abertura, investigação, divergência, convergência, crítica, síntese, sequência, verificação) | Studio (a estante agrupa por modo); orquestrador como informação | 🟡 |
| Fontes | a bibliografia | Studio | ✅ |
| Componentes que gera | os pedaços do entregável que a técnica sabe preencher | gravado no banco; o Studio ("Trazidos por") vai lê-lo do banco 🎯 e o [[compositor]] 🎯 também; o motor não lê | 🟡 |
| Validação humana | a técnica não fecha sem o usuário | gravada; a sugestão do Studio depende de dado que hoje não chega | 💤 |
| Artefato visual | o desenho que a técnica produz | ninguém | 💤 |
| Formato da saída | o formato do resultado | só o motor `loop` | 🟡 |

## O que a pessoa vê na tela

- **Squad Studio, aba Métodos** (`/canvas/studio/methods`): a estante agrupa os métodos por modo (**Abertura · Investigação · Divergência · Convergência · Crítica · Síntese · Verificação · Sequência**, e **Sem modo**), com a trilha "N métodos / <modo>".
- **Detalhe do método:** campos **Tipo**, **Modos** e **Descrição**; abas **Card** e **Componentes · N** (os componentes do entregável que o método preenche); vistas **Preview** e **Código**; o botão "Agentes que usam este método". **Editar** abre o detalhe na vista Código. O Salvar grava no acervo compartilhado e responde **Método salvo**; criar responde **Método criado**.
- **No Workflows, no cartão da fase:** **Métodos que as lentes recebem**, com **Todos · Nenhum · Até N**.
- **Na ficha do agente:** a seção **Métodos**; no editor completo, os chips do **Repertório**.

## Limites de hoje

| O quê | Estado | Detalhe |
|---|---|---|
| Filtro do repertório pelo modo da forma de interação | 🪦 | Existia no motor antigo. A v4 não guarda o modo de cada forma de interação no banco e não filtra. Os modos vão ao orquestrador só como informação |
| Sugestão de validação humana pelo método | 💤 | O banco guarda; o Studio sabe sugerir, mas lê a chave de uma fixture que hoje não a traz. O motor nunca leu: a pausa vem da fase ([[validacao-humana]]) |
| Componentes que o método gera, no motor | 💤 | O motor monta o entregável pela estrutura do squad, não pelo que os métodos geram |
| Formato da saída do método | 🟡 | Só o motor `loop` usa. No motor padrão a contribuição é texto |
| Artefato visual do método | 💤 | Gravado, ninguém desenha |

🎯 = alvo nesta branch (spec em `docs/handoff-backend/40` e `44`). O corte por fase (AD-30, `v4_0009`) e a escolha do método pela lente já estão na develop.

Por desenho, método só se arquiva, nunca se exclui de vez: versões de agentes e squads apontam para ele.

## Relações

- [[agente]]: quem tem o método no repertório, com o "para quê".
- [[fase]] e [[chaves-da-fase]]: o corte **Métodos que as lentes recebem**.
- [[orquestrador]]: vê o repertório para convocar, não escolhe método.
- [[modulo]]: os componentes do entregável que o método sabe preencher.
- [[verificacao]]: a rubrica é um método.
- [[acervo]]: versão, dono, arquivamento.
- [[chaves-do-metodo]]: cada campo, onde fica e quem lê.
- [[02-repertorio]] e [[04-injecao]]: o caminho do método até o prompt.

> [!example]- Para devs e agentes de IA
> **Tabelas.** `method` (identidade, `slug`, `tenant_id`, `archived_at`) e `method_version` (`name`, `kind`, `description`, `sources`, `sources_v2`, `modes`, `body`, `gera`, `human_validation`, `status`, `version`). `orch_method_settings` (`output_schema`, `instructions`). `method_visual_artifact` (artefato visual). Repertório em `expert_method`. Rubrica do squad em `squad_method` com `link_kind='quality_gate_rubric'`. Corte por fase em `orch_phase_settings.inject_methods` (v4_0009). Pino da sessão em `orch_run_pin` (`kind='method'`).
>
> **Motor `graph` (padrão).** O cardápio sai de `session_catalog.py` (`SeatMethod`: `slug`, `purpose`, `modes`, `description`); a lente vê `slug: purpose` (`phases/prompts.py`). `abrir_metodo` (`phases/toolbox.py`) lê `method_version.body` publicado, ou o pinado da sessão, sem o frontmatter (`clean_method_body`), resolvendo por slug com o do tenant primeiro. Tri-estado do `inject_methods`: `null` = repertório inteiro; `0` = sem `abrir_metodo` e sem bloco de métodos; N = no caminho de ferramentas, orçamento de N aberturas (`method_limit_reached`) e, na pré-injeção (`SESSION_SPAWN_TOOLS=false`), os N primeiros por `ordinal`. Limites: `METHOD_FILE_MAX_CHARS=6500`, `METHOD_AGENT_MAX_CHARS=9000`, `SESSION_TOOL_ROUNDS=4`, `SESSION_SPAWN_TOOLS_FORCE=true`. Registro: o passo `LENS` grava `methods` e o artefato da fase expõe `used_methods` (AD-30). A convocação vê o repertório e não aceita métodos (`convene_*.v2`, AD-30 revisando a AD-26).
>
> **Motor `loop`.** O orquestrador delega o par participante e método; `instructions` = `orch_method_settings.instructions` ou `method_version.body`; `output_schema` = settings ou `DEFAULT_OUTPUT_SCHEMA` (`{"text": string}` strict); método com schema inválido é ignorado (`catalog_method_skipped`). Descrição = `description` + "Neste participante: {purpose}".
>
> **Gravação.** `MethodIn`: `slug`, `name`, `kind` (`technique`/`framework`/`rubric`), `description`, `sources[]`, `modes[]`, `body`, `visual_artifact_path`, `generates[]` (vira `gera`), `human_validation{degree, reason}`, `output_schema` (objeto). Regras: `generates` sem repetição e só slugs válidos; motivo da validação humana não vazio; `output_schema` com `type: object`. Rotas: `/api/v1/admin/methods` e `/squad/v1/methods` (AD-17: lista com `sources`, `modes`, `visual_artifact_path`, `size`, `shared`; `generates` no item é 🎯, AD-37, `docs/handoff-backend/40` R7; com `x-customer-id` soma os do cliente e a cópia do cliente vence; `PUT`/`DELETE` agem sempre no compartilhado); `GET /squad/v1/methods/{slug}/usage` (AD-9). `DELETE` em uso → 409 (`expert_method`, `squad_method`).
>
> **Armadilhas.** Com `x-customer-id`, a ficha pode ser a cópia do cliente e o `PUT` do mesmo slug grava a compartilhada (AD-17). O motor não confere que `expert_method.modes` está contido nos `modes` do método (o grafo antigo conferia). A estante do front escrevia em memória até 18/09 (entrada de `library.md` da skill de UX writing); hoje grava no banco pelo `use-studio-methods.ts`.
