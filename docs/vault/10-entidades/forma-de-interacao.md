---
tipo: entidade
tags: [execucao, forma-de-interacao, fase, v4]
aliases: [Forma de interação, Formas de interação, Primitiva, Primitivas, Família, primitive]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/orchestration/domain/session_plan.py
  - apps/api-ai-squad/app/modules/orchestration/application/ports/inbound/phase_execution.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/engine/graph/topology.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/service.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/prompts.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/prompts/session/generic_tasks.v1.json
  - apps/api-ai-squad/app/modules/orchestration/domain/session_text.py
  - apps/web/src/features/aira-squad/studio/compose/primitives.ts
  - apps/web/src/features/aira-squad/studio/lib/studio-types.ts
  - apps/api-ai-squad/docs/decisions.md (AD-24, AD-26, AD-30)
  - docs/handoff-backend/44-compositor-ficha-e-cliente-no-v4.md (compositor, AD-42 a criar)
  - D:/Git/aira-v1/skills/aira-ux-writing/knowledge/compor.md
  - D:/Git/aira-v1/skills/aira-ux-writing/knowledge/termos.md
---

# Forma de interação

> [!abstract] Em uma frase
> A forma de interação é o jeito como os especialistas trabalham juntos numa fase: em paralelo sem se ver, convergindo o que já existe, ou em turnos. Na tela ela tem nome em português; no banco, um código (a "primitiva"); e é ela que decide que caminho a fase faz na execução.

## Para que serve

As formas de um grupo trabalhar junto são poucas e estáveis: cada um pensa sozinho e depois se compara; alguém junta o que existe numa leitura só; ou se fala em roda, cada um respondendo ao anterior. A forma garante uma propriedade do trabalho. Em "Em paralelo, sem se ver", por exemplo, quem responde tem a garantia de que ninguém viu a resposta dos outros antes, o que evita que todos ecoem o primeiro.

Quem monta um [[squad]] escolhe a forma de cada [[fase]]. O [[motor]] usa essa escolha para decidir quem roda, em que ordem e com que tarefa padrão.

## Como funciona

### A tela fala a família; o banco guarda o código

| Na tela | Família | Códigos (primitivas) | Ícone |
|---|---|---|---|
| **Em paralelo, sem se ver** | `fanout` | `parallel-inquiry`, `parallel-diverge`, `anonymous-peer-review` | raias |
| **Convergir** | `converge` | `synthesis`, `converge-cluster`, `converge-decision-matrix` | muitos virando um |
| **Em turnos** | `rounds` | `round-robin` | a vez que volta |
| **Triagem** | (não é forma) | `frame-challenge` | moldura |
| Em cadeia | `pipeline` | nenhum | não oferecida |
| Consultar um só | `consult` | nenhum | não oferecida |
| Escutar você | `elicit` | nenhum | não oferecida: escutar a pessoa é a [[validacao-humana]] da fase |

No Squad Studio a pessoa escolhe entre **Em paralelo, sem se ver** e **Convergir**. Uma fase que já é de outra forma (um debate em turnos do acervo) continua mostrando a dela. Trocar de família grava o código mais comum dela: "Em paralelo" grava `parallel-inquiry`; "Convergir" grava `synthesis`. A triagem não mostra forma de interação: é o orquestrador com você, e não há ninguém em paralelo.

### A lista que a v4 conhece

🎯 O domínio do admin vai ter uma lista fixa de sete primitivas, com os modos de trabalho a que cada uma serve. Ela vai ser usada pelo compositor do Studio ("Sugerir squad") para propor processos e corrigir propostas: primitiva desconhecida vira `parallel-inquiry`, e a última fase é sempre `synthesis`.

| Primitiva | Modos | O que pede |
|---|---|---|
| `frame-challenge` | investigar, abrir | enquadrar o desafio |
| `parallel-inquiry` | investigar | analisar pela própria lente |
| `parallel-diverge` | divergir | gerar ideias com mecanismo |
| `anonymous-peer-review` | criticar | dizer como cada ideia falha e como mitigar |
| `converge-cluster` | convergir, sintetizar | agrupar sem julgar |
| `converge-decision-matrix` | convergir | pontuar critérios e recomendar |
| `synthesis` | sintetizar | a conclusão |

`round-robin` não está na lista do admin 🎯, mas o motor o executa. O motor não tem lista fechada: qualquer outro código numa fase com especialistas é tratado como lentes em paralelo.

> [!info] Legenda de branch
> 🎯 = alvo: o motor ainda não faz; o motor desta branch é o da `develop` (até a AD-35). A lista fixa do admin chega com o compositor (AD-42, a criar; spec `docs/handoff-backend/44-compositor-ficha-e-cliente-no-v4.md`); a execução descrita abaixo já está na `develop`.

### O que cada forma faz na execução (motor `graph`)

| Primitiva | Caminho no motor | Tarefa padrão da lente (sem tarefa autorada) |
|---|---|---|
| `frame-challenge` | só o [[orquestrador]], mesmo com especialistas sentados: escreve o enquadramento a partir do desafio | não há lente |
| `synthesis` | só o orquestrador: lê as três últimas fases inteiras e escreve a síntese | não há lente |
| `parallel-inquiry` | convoca, roda as lentes em paralelo, consolida | "Analise o desafio pela sua lente…" |
| `parallel-diverge` | idem | "Gere ideias ousadas e específicas…" |
| `anonymous-peer-review` | idem | "Critique as ideias dos registros…" |
| `converge-cluster` | idem com especialistas; sem ninguém, o orquestrador agrupa sozinho | "Organize as ideias… em clusters…" |
| `converge-decision-matrix` | idem: cada especialista monta a matriz e o orquestrador consolida | "Monte a matriz de decisão grade-completa…" |
| `round-robin` | debate: rodadas, e em cada rodada os especialistas falam na ordem, lendo o que veio antes; depois o orquestrador consolida o debate. Sem especialistas, a fase é pulada | "Apresente sua posição pela sua lente…" |
| outro código | lentes em paralelo (com especialistas) ou o orquestrador sozinho (sem) | tarefa padrão genérica |

**A forma é a intenção, não a execução.** O que roda em paralelo sai da primitiva e de quem senta. "Convergir" com cinco especialistas roda cinco lentes ao mesmo tempo. E "Convergir" grava `synthesis`, que roda só com o orquestrador: numa fase com especialistas sentados, eles saem da execução.

Exemplo, no Comitê de Oportunidades ([[opportunity-committee]]): o Setup & Enquadramento é triagem (o orquestrador sozinho); a Geração de Ideias é "Em paralelo" com quatro especialistas; o Clustering é "Convergir" com um analisador; a Priorização é "Convergir" (`converge-decision-matrix`) com cinco especialistas, que rodam em paralelo; a Síntese Executiva é `synthesis`.

## O que a pessoa vê na tela

- No painel da fase (Studio, bloco do Processo): o seletor de forma com **Em paralelo, sem se ver** e **Convergir**, cada um com uma frase de intenção no tooltip, e embaixo uma frase que diz como a fase roda com quem está sentado.
- Na fila de fases do plano e nas notas do acervo, o nome da família; a triagem aparece como **Triagem**.
- Na sala, a forma não aparece como rótulo; aparece o efeito: várias contribuições numa fase, uma só, ou um debate.

## Limites de hoje

| O quê | Estado |
|---|---|
| Fanout, convergir, turnos e triagem executados pelo motor `graph` | ✅ |
| Lista fixa de primitivas no admin | 🎯 (AD-42, compositor; spec 44) |
| Modo da primitiva usado na execução (filtrar repertório por modo, permitir veredito só em convergência) | 🟡 o banco não guarda o modo da primitiva; os modos só informam a convocação e o compositor |
| `variant` da fase (ex.: anônima, nominal) | 🟡 entra no prompt do orquestrador como "Modo desta fase"; não muda a execução |
| Em cadeia (`pipeline`) e Consultar um só (`consult`) | 🎯 sem código em nenhum motor |
| Escutar você (`elicit`) como forma | 🪦 por decisão: é a validação humana da fase |
| Em turnos oferecida na tela | 🪦 por decisão (cara, sem ganho de resultado); continua executando onde já existe |

## Relações

- [[fase]] e [[chaves-da-fase]]: onde a primitiva é declarada.
- [[orquestrador]]: o papel dele muda com a forma.
- [[metodo]]: o modo da forma seria o filtro do repertório.
- [[contrato-de-fase]]: a tarefa padrão da forma faz as vezes de contrato no prompt.
- [[motor]] e [[03-execucao]]: o caminho de cada forma.

> [!example]- Para devs e agentes de IA
> - **Roteamento** (`application/ports/inbound/phase_execution.py`, `phase_route`): `frame-challenge` ou `synthesis` → `ORCHESTRATOR`; `round-robin` → `ROUND_ROBIN` com membros, `SKIP` sem; outro código → `LENSES` com membros, `ORCHESTRATOR` sem. Constantes em `domain/session_plan.py` (`PRIMITIVE_FRAME_CHALLENGE`, `PRIMITIVE_SYNTHESIS`, `PRIMITIVE_ROUND_ROBIN`).
> - **Tarefas padrão**: `engine/prompts/session/generic_tasks.v1.json` (`lens_tasks` por slug, `lens_default`, `orchestrator_phase_tasks`, `orchestrator_phase_default`). Tarefa autorada vence (`PhaseSpec.task_for`: `tasks[expert_key]` antes de `tasks[role_id]`).
> - **Debate**: `squad_phase.rounds` (vazio → uma "rodada única"); turnos em `TURN`, sequência `1_000 + rodada × membros + índice`; operação de ledger `squad_round_robin`.
> - **Prior por forma**: `direct_for(primitive)` = 3 fases inteiras na `synthesis`, 1 nas demais (`domain/session_text.py`).
> - **Modo**: `SessionPromptBuilder.consolidate(..., mode="")` e `lens_system(..., mode="")` são chamados sem modo pelo serviço, então a regra `no_verdict_rule` sempre entra na consolidação e a regra de ancoragem é sempre a `grounding_tag` (nunca `grounding_divergence`). AD-26 registrou: "o `ai_crew` não guarda o `mode` da primitiva".
> - **Lista do admin** 🎯: `PRIMITIVES` (7 slugs com modos), `PRIMITIVE_READING="parallel-inquiry"`, `PRIMITIVE_SYNTHESIS` (AD-42, a criar; spec `docs/handoff-backend/44` §5, Compositor). Não existe nesta branch nem na `develop`.
> - **Front**: `studio/compose/primitives.ts` (`FAMILY_LABEL`, `FAMILY_HINT`, `FAMILY_ICON`, `FAMILIAS_V1 = [fanout, converge]`, `SLUG_PADRAO`, `formaLabel`, `TRIAGEM_LABEL`); mapa slug → família em `studio/lib/studio-types.ts` (`PRIMITIVE_FAMILY`, `soDoOrquestrador`, `registraPorParticipante`).
> - **Armadilha**: gravar a família (`fanout`) no lugar do slug passaria na tela e perderia a tarefa padrão, o prior e o roteamento, todos chaveados pelo slug.
