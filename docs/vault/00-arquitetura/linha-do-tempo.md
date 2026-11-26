---
tipo: arquitetura
tags: [arquitetura, historia, v4]
aliases: [Linha do tempo, Histórico das versões, Como chegamos aqui, v3 x v4]
data: 2026-11-03
versao: v4
fontes: [docs/handoff-backend/42-integrar-a-flint-na-develop.md, apps/api-ai-squad/docs/decisions.md, apps/api-ai-squad/migrations/versions, git log 738f483c6, docs/vault (versão de 28/10/2026), .specs/features/api-ai-squad-v4-hitl-pausa-da-fase/spec.md, .tasks/STATUS.md]
---
# Linha do tempo: do motor antigo à v4

> [!abstract] Em uma frase
> O conceito dos squads nasceu em setembro de 2026 sobre um motor que lia arquivos; em outubro o serviço foi reescrito do zero (a **v4**), lendo tudo do banco; este vault foi reescrito em 02/11/2026 para descrever a v4.

## Para que serve

Quem chega agora encontra nomes de três gerações misturados no código, nas specs e nas conversas: "receita", "manifesto", `crew_data`, `squad.yaml`, "/squad/v3", "motor v2", "v4". Esta nota diz de onde cada um veio, o que sobrou e o que saiu, para que ninguém leia um documento antigo e ache que ele descreve o sistema de hoje.

## As três gerações em uma tabela

| Geração | Onde mora hoje | Como guardava o squad | Como rodava a sessão | Estado |
|---|---|---|---|---|
| **Receita e manifesto** (até 03/09/2026) | `apps/api-ai-squad-old/src/engine` (motor v1) | uma receita compartilhada declarava papéis; o manifesto ligava papel a agente | uma thread por sessão, dentro da API | 🪦 só como legado |
| **Motor antigo** (setembro e outubro de 2026) | `apps/api-ai-squad-old/` (`src/v2/engine`, corpus em `crew_data/`, tabelas `crew_*`, catálogo `/squad/v3`) | o squad como peça de topo, com o processo dentro (`squad.yaml` e uma pasta de fases) | run durável com lease no Postgres, executado localmente a partir de 12/09 | 🪦 substituído pela v4; segue no repositório como referência e fonte dos contratos dos componentes |
| **v4** (desde 05/10/2026) | `apps/api-ai-squad/` | o acervo no schema `ai_crew` do banco, editado pelo Squad Studio | motor `graph` (LangGraph) ou `loop`, worker com lease, fila por cliente | ✅ é o que roda |

Quando alguém diz "v3", quase sempre quer dizer o **motor antigo** e o catálogo `/squad/v3` dele. O vault até 28/10/2026 descrevia essa geração.

## Setembro de 2026: o conceito

O que foi decidido nesse mês continua valendo como **conceito**, mesmo que o mecanismo tenha mudado:

| Data | O que nasceu | Continua valendo? |
|---|---|---|
| 01/09 | o PRD da plataforma de squads e os Fundamentos (as cinco camadas, as cinco chains, os graus de participação) | ✅ como mapa de conceito; ver [[arquitetura]] |
| 02/09 | a convergência de vocabulário em três camadas (falado, autorado, runtime) | ✅ ver [[glossario]] |
| 03/09 | a receita e o papel abstrato saem: o elenco é de agentes, e a fase diz quem do elenco participa | ✅ ver [[assento]] e [[fase]] |
| 07/09 | o entregável como composição de módulos, com a régua de origem (método, orquestrador, sistema) | 🟡 a ideia ficou; o nome virou componente e a estrutura passou a ser do squad, ver [[modulo]] e [[entregavel]] |
| 11/09 | o schema `ai_crew` chega ao banco pela develop, com versão por peça | ✅ virou a fonte da verdade da v4, ver [[acervo]] |
| 12/09 | a sessão como run durável, com diário de passos e pausa real | ✅ como conceito; a v4 reimplementou, ver [[sessao]] e [[passo]] |
| 21/09 a 23/09 | audiência por cliente, contexto do cliente, compositor por LLM, HITL por fase com modo Manual/Auto | 🟡 audiência e contexto do cliente foram portados; o compositor é 🎯 (nota 44 de `docs/handoff-backend/`); o modo Manual/Auto saiu, ver [[validacao-humana]] |

## Outubro e novembro de 2026: a v4

> [!info] Legenda
> 🧪 = feito na branch `flint-squad-studio`, que não entrou na `develop` da origin. A `develop` (`de2b3f1cc`) parou em 29/10/2026, com as decisões até a AD-35 e as migrations até a `v4_0017`.
>
> **Nesta branch** (`flint-squad-docs-bkend`), em 03/11/2026, o backend dessas linhas 🧪 saiu do código e virou spec: o código de `apps/api-ai-squad` e `apps/api-app` voltou ao da `develop`, e o que a Flint fez está descrito em `docs/handoff-backend/` (39 a 46; comece pela 42) para os devs construírem sobre a `develop`. O front (`apps/web`) da Flint ficou. As datas abaixo contam o que foi feito naquele dia na outra branch; aqui esse backend é 🎯.

| Data | O que mudou | Nota |
|---|---|---|
| 03/10 | a especificação da API do orquestrador: monólito modular hexagonal, o banco `ai_crew` como fonte, Postgres para fila e lease, Redis como atalho | [[mapa-do-codigo]] |
| 05/10 | começa a implementação ao lado do serviço antigo; o squad publicado vira o "workflow" que o motor executa | [[motor]] |
| 07/10 | o Squad Studio passa a falar com a v4 por uma camada de compatibilidade; "Criar squad" nasce rascunho | [[squad-studio]] |
| 09/10 | o motor `graph`, em LangGraph, traz o fluxo e os prompts do motor antigo; entregável, juiz e chat da sala | [[motor]], [[entregavel]] |
| 13/10 | o orquestrador convoca os especialistas de cada fase | [[orquestrador]] |
| 14/10 | **a troca**: o serviço antigo vira `api-ai-squad-old` e a v4 assume o nome `api-ai-squad`; o consumo de IA vai ao ledger da plataforma | [[consumo-de-llm]] |
| 15/10 | audiência do squad na v4; decisão de que a pausa vem só do dado da fase | [[audiencia]], [[validacao-humana]] |
| 16/10 | log de toda chamada de IA e relatório exportável | [[consumo-de-llm]] |
| 21/10 | a lente volta a escolher o método, com corte por fase; corpus de conhecimento por cliente | [[metodo]], [[corpus-do-cliente]] |
| 22/10 | a última fase também pode pausar; camada do cliente e estrutura do entregável no banco | [[validacao-humana]], [[camada-do-cliente]] |
| 26/10 | a fase que pausa leva uma pergunta do orquestrador | [[validacao-humana]] |
| 27/10 | uma sessão em andamento por cliente; as outras esperam na fila | [[executor]] |
| 28/10 | anexos da home com resumo no desafio; o chat do entregável responde pelo próprio entregável | [[anexo]], [[chat-da-sessao]] |
| 29/10 e 30/10 🧪 | a estrutura do entregável é do squad; trava por pessoa na sessão; roteiro de chat e ensaio | [[entregavel]], [[sessao]], [[roteiro-de-chat]] |
| 31/10 🧪 | o compositor ("Sugerir squad") na v4 | [[compositor]] |
| 01/11 🧪 | o chat da sala chega ao run: classificador, contexto novo durante a execução, refazer como nova versão; provedor Claude para a avaliação de qualidade | [[chat-da-sessao]], [[linhagem]], [[avaliacao-de-qualidade]] |
| 02/11 🧪 | a aba do cliente lê resumo, preview e acervo na v4; o vault é reescrito para a v4 | [[camada-do-cliente]] |
| 03/11 | nesta branch, o backend da Flint (as linhas 🧪) sai do código e vira spec em `docs/handoff-backend/`; o backend volta ao da `develop`, e o vault marca esse backend como 🎯 | [[alvo-x-hoje]] |

## O que saiu de vez

Estes nomes aparecem em specs, commits e conversas antigas e **não existem na v4**:

| Nome antigo | O que era | O que ocupa o lugar |
|---|---|---|
| `crew_data/`, `squad.yaml`, `fases/*.yaml` | o acervo em arquivos | o schema `ai_crew`, editado pelo Studio ([[acervo]]) |
| tabelas `crew_*`, `crew_corpus_revisions` | o acervo e a revisão do corpus no banco do motor antigo | `squad_version` publicada e imutável ([[squad]]) |
| `/squad/v2/sessions`, `/squad/v3/*` | as rotas do motor antigo | `/squad/v1/session` e `/squad/v1/*` da camada de compatibilidade ([[mapa-do-codigo]]) |
| `CREW_EXECUTOR`, `src/executor.py`, `session_steps` | onde a sessão rodava e o diário dela | o worker da v4 e `orch_run_step` ([[executor]], [[passo]]) |
| modo **Manual / Auto** da sessão, "validação obrigatória" | o interruptor geral de pausas | só a fase decide se pausa ([[validacao-humana]]) |
| `contribute` e `collaborate` | graus de participação que pausavam como `gate` | `squad_phase.hitl` com três valores ([[validacao-humana]]) |
| `RecipeRole`, receita, manifesto | papel abstrato entre squad e agente | o assento ([[assento]]) |
| pastas de dossiê do cliente, complemento do acervo, sites de pesquisa, comportamento por célula | recursos da aba do cliente no motor antigo | 🎯 ainda não portados; a tela os esconde ([[camada-do-cliente]]) |

> [!warning] Ao ler um documento antigo
> Specs em `docs/superpowers/specs/` e notas em `50-exploracoes/` anteriores a 14/10/2026 descrevem o motor antigo. Use-as pelo raciocínio e pelas decisões de produto, não pelo mecanismo. Na dúvida, o código da v4 e o [[alvo-x-hoje]] valem.

> [!example]- Para devs e agentes de IA
> A troca de nome é o commit `738f483c6` (14/10/2026, "api-ai-squad vira api-ai-squad-old e api-ai-squad-v4 vira api-ai-squad"). As decisões da v4, com data e motivo, estão em `apps/api-ai-squad/docs/decisions.md` (D-1 a D-5, C-1 a C-6, TD-1 a TD-11, MAP-1 a MAP-7, A-1 a A-7, AD-1 a AD-35). As migrations desta árvore vão de `v4_0001_baseline` (05/10) a `v4_0017_attachment_summary` (28/10); não existe `v4_0011`. A promessa da especificação era só criar objetos próprios, mas várias migrations mudam tabelas do `ai_crew` (a `v4_0004` derruba `squad.tenant_id`) e algumas tabelas próprias não têm o prefixo `orch_` (`squad_tenant`, `squad_seat`, `client_layer_doc`). AD-36 a AD-50 e `v4_0018` a `v4_0023` são a criar, com a numeração da nota 42 (§2 e §6) de `docs/handoff-backend/`. A lista comentada está em [[mapa-do-codigo]]. O motor antigo continua em `apps/api-ai-squad-old/` e ainda é a fonte dos contratos dos componentes que o `scripts/seed_readouts.py` lê (`crew_data/library/visual-artifacts/modulos/`); a mesma família já está em `apps/api-ai-squad/corpus/library/`, que a `v4_0023` 🎯 vai carregar no banco (nota 40).
