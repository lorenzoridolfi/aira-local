---
tipo: indice
tags: [indice, v4]
aliases: [Arquitetura ai-squad, Início, Vault dos AI Squads]
data: 2026-11-03
versao: v4
---
# AI Squads: o vault

> [!abstract] O que é isto
> O mapa dos **AI Squads** da Flint: o que é cada peça, como elas se encadeiam, o que já funciona e o que ainda é promessa. É a base comum de entendimento para **quem desenvolve**, para **agentes de IA** que trabalham no código e para a **área de negócio**.
>
> Desde 02/11/2026 o vault descreve a **v4** (`apps/api-ai-squad/`). Até 28/10/2026 ele descrevia o motor antigo, hoje em `apps/api-ai-squad-old/`; a diferença está em [[linha-do-tempo]].
>
> **Abra esta pasta como vault** (`docs/vault/`), não o repositório inteiro.

> [!todo] Nesta branch o backend da Flint é alvo (🎯)
> Na `flint-squad-docs-bkend` o backend (`apps/api-ai-squad`, `apps/api-app`) é o da `develop`: decisões até a AD-35, migrations até a `v4_0017`. O front (`apps/web`) é o da Flint. O que a Flint fez no backend virou spec em `docs/handoff-backend/` (39 a 46; comece pela 42, que junta as frentes, a cadeia de migrations e a numeração das ADs). As notas marcam esse backend com 🎯 e dizem a nota de handoff de cada coisa.

## Por onde começar

| Sou | Comece por |
|---|---|
| da área de negócio, produto ou consultoria | [[visao-geral]] e as jornadas: [[criar-um-squad]] · [[preparar-um-cliente]] · [[rodar-uma-sessao]] · [[validar-e-conversar]] |
| dev chegando no projeto | [[arquitetura]] → [[mapa-do-codigo]] → a chain da parte que vai mexer |
| agente de IA com uma tarefa no código | [[mapa-do-codigo]] (tabela "Se você vai mexer em X, leia Y") e a nota da peça; depois [[alvo-x-hoje]] para não prometer o que não existe |
| qualquer um, com dúvida de nome | [[glossario]] |

| Quero | Vá para |
|---|---|
| entender o sistema em uma leitura | [[arquitetura]] |
| o nome certo de cada coisa | [[glossario]] |
| saber o que já é verdade e o que ainda é alvo | [[alvo-x-hoje]] |
| ver **como as peças se encadeiam** | [[01-autoria]] · [[02-repertorio]] · [[03-execucao]] · [[04-injecao]] · [[05-procedencia]] · [[06-conversa]] |
| listar **todos os campos** de uma peça | [[chaves-do-squad]] · [[chaves-da-fase]] · [[chaves-do-assento]] · [[chaves-do-agente]] · [[chaves-do-metodo]] · [[chaves-do-modulo]] · [[chaves-do-dossie]] · [[chaves-da-verificacao]] · [[chaves-da-sessao]] · [[chaves-do-cliente]] |
| entender a pessoa dentro da sessão | [[validacao-humana]] · [[chat-da-sessao]] · [[linhagem]] · [[roteiro-de-chat]] |
| entender o cliente | [[camada-do-cliente]] · [[audiencia]] · [[anexo]] · [[corpus-do-cliente]] |
| navegar espacialmente | `canvas/00-mapa.canvas` e os canvas das chains (`01` a `06`), gerados por `_scripts/gerar-canvas-chains.py` |
| me localizar numa peça real do acervo | [[_indice\|Acervo]] (retrato de 21/09/2026, ver abaixo) |

## A estrutura

```
README.md                      você está aqui
00-arquitetura/
  visao-geral.md               o produto em uma página, para todo mundo
  arquitetura.md               a arquitetura da v4 em uma leitura
  glossario.md                 cada termo na tela, no banco e no código; colisões e proibidos
  alvo-x-hoje.md               o que o cenário-alvo promete e o quanto a v4 entrega
  mapa-do-codigo.md            onde cada coisa mora: módulos, rotas, tabelas, migrations, front
  linha-do-tempo.md            do motor antigo à v4: o que mudou e o que saiu
10-entidades/                  uma nota por peça (o que é, como funciona, o que a tela mostra, para devs)
  composição     squad · fase · assento · forma-de-interacao · contrato-de-fase · squad-studio · compositor
  repertório     agente · metodo · dossie · recorte · acervo · participantes
  entregável     entregavel · modulo · verificacao · veredito
  execução       sessao · motor · executor · passo · orquestrador · artefato-de-fase
  a pessoa       validacao-humana · chat-da-sessao · linhagem · roteiro-de-chat
  o cliente      camada-do-cliente · audiencia · anexo · corpus-do-cliente · triagem
  plataforma     consumo-de-llm · avaliacao-de-qualidade
20-chaves/                     os campos de cada peça: na tela, no banco, quem lê, estado
30-chains/                     seis encadeamentos de ponta a ponta, com diagrama
60-jornadas/                   as jornadas na tela, para negócio
40-acervo/                     GERADO: as peças reais (retrato de 21/09/2026)
50-exploracoes/                HISTÓRICO: explorações sobre o motor antigo
canvas/                        00-mapa (as peças por área) e 01 a 06 (as chains); gerados/ é o acervo
_scripts/                      gerador do acervo, dos canvas e o validador
```

## As seis chains

| # | Chain | A pergunta |
|---|---|---|
| 1 | [[01-autoria\|Autoria]] | de que peças um squad é feito, onde cada uma se edita e o que publicar significa |
| 2 | [[02-repertorio\|Repertório]] | o que um agente carrega para qualquer mesa, e como escolhe o método |
| 3 | [[03-execucao\|Execução]] | o que acontece, em que ordem, quando um squad encontra um desafio |
| 4 | [[04-injecao\|Injeção]] | o que chega ao prompt de cada especialista, e quem decidiu |
| 5 | [[05-procedencia\|Procedência]] | de uma afirmação do entregável até de onde ela veio |
| 6 | [[06-conversa\|Conversa]] | de uma mensagem digitada na sala até o efeito dela na sessão |

## Convenções

- **Camadas em cada nota.** O topo ("Em uma frase", "Para que serve") é para todo mundo. O meio conta como funciona. O detalhe de código fica no callout recolhível **Para devs e agentes de IA**, no fim.
- **Estado** nas tabelas: ✅ funciona · 🟡 parcial · 💤 existe e ninguém usa · 🎯 alvo, ainda não existe · 🪦 saiu (só no motor antigo).
- **Classe** no [[alvo-x-hoje]]: ① nome · ② dormente · ③ parcial · ④ divergente.
- **Vocabulário** é o do [[glossario]] e o da tela. Nome de banco e de código aparecem em `código`.
- **Data** no frontmatter: `data:` é a última reescrita; `versao: v4` marca as notas reescritas para a v4. Nota sem `versao: v4` é do acervo gerado ou histórica.
- **A verdade é o código.** Quando uma nota e o código discordam, vale o código, e a nota está errada: corrija a nota.

## O acervo gerado (40-acervo)

`40-acervo/` e `canvas/gerados/` mostram as peças reais (squads, fases, agentes, métodos, módulos, dossiês, recortes) como estavam no **corpus de arquivos do motor antigo em 21/09/2026**, de onde o schema `ai_crew` foi carregado. Servem para se localizar numa peça real e ver como um squad foi montado.

> [!warning] O acervo gerado é um retrato, não a verdade de hoje
> Na v4 o acervo mora no banco (`ai_crew`) e é editado pelo Squad Studio; peças criadas, mudadas ou arquivadas depois de 21/09/2026 não aparecem aqui. O gerador (`_scripts/gerar-acervo.py`) lê o corpus de arquivos pelo parser do motor antigo, e o corpus que está em `apps/api-ai-squad-old/` neste repositório é mais antigo que o retrato (não tem o squad como peça de topo), então **regenerar daqui falha**. Um gerador que leia o `ai_crew` do banco é 🎯 ([[alvo-x-hoje]]). Até lá, para saber o que existe hoje, consulte o Squad Studio.

## Como manter

- **Mudou o comportamento de uma peça?** Atualize a nota da peça, a linha dela no [[alvo-x-hoje]] e, se o nome mudou na tela, o [[glossario]].
- **Nasceu uma decisão nova** (`apps/api-ai-squad/docs/decisions.md`)? Veja se ela muda alguma linha do [[alvo-x-hoje]] e alguma chain.
- **Nasceu uma migration?** Acrescente a linha em [[mapa-do-codigo]] e o campo na nota `chaves-*` da peça.
- **Validar os links**: `python docs/vault/_scripts/validar-vault.py` confere wikilinks e canvas. A checagem de envelhecimento do acervo compara com o corpus de arquivos e acusa a diferença de origem descrita acima.

> [!note] Os hooks do vault antigo
> A versão anterior deste README descrevia hooks (`scripts/dev/aira-arquitetura-guard.mjs`) que lembravam de atualizar o vault ao editar o motor. Eles viviam na worktree do motor antigo e **não existem neste repositório**. Manter o vault em dia é tarefa de quem muda o código, e é por isso que a seção acima existe.

## Fontes

| Fonte | O quê |
|---|---|
| `apps/api-ai-squad/docs/decisions.md` | todas as decisões da v4, com data e motivo (D, C, TD, MAP, A, AD-1 a AD-35). As AD-36 a AD-50 são a criar, numeradas na nota 42 §6 de `docs/handoff-backend/` |
| `docs/handoff-backend/` (39 a 46; a 42 junta) | a spec do backend da Flint, que nesta branch é 🎯 |
| `apps/api-ai-squad/docs/especificacao.md` | a especificação original da v4 (03/10/2026); parte foi superada pelas decisões |
| `apps/api-ai-squad/docs/schema-mapping.md` | como o motor lê o `ai_crew` e as tabelas que a v4 criou |
| `apps/api-ai-squad/docs/deploy.md` | a ordem de deploy e as migrations |
| `apps/api-ai-squad/docs/rag-do-cliente.md`, `metodos-e-dossies.md` | o RAG por cliente; métodos e dossiês |
| `.specs/features/api-ai-squad-v4-*` | spec, design e tarefas de cada feature da v4 (o `.tasks/` citado em algumas notas não está nesta árvore) |
| `apps/web/src/features/aira-squad/` | o front: home, sala, biblioteca, Squad Studio |
| skill `aira-ux-writing` (`KNOWLEDGE.md` e `knowledge/`) | cada decisão de termo da tela, com data |
| PRD da plataforma de squads e Fundamentos (01/09/2026) | o cenário-alvo e o vocabulário de origem |
