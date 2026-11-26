---
tipo: exploracao
tags: [exploracao, medicao, modulo, entregavel]
aliases: [Tipos de bloco, Medição dos tipos de bloco]
data: 2026-09-09
estado: "medido em 09/09; `tipo:` gravado nos 40 modulo.yaml como chave dormente (Onda 6 de docs-edu/v2/plano-absorcao-v2.md). Bloco genérico e editor são decisão de produto"
---
# Tipos de bloco: a medição que decide a lista

> [!warning] Histórico do motor antigo
> Esta exploração foi feita sobre o motor antigo (`apps/api-ai-squad-old`, corpus em `crew_data/`), antes da v4. Vale pelo raciocínio e pelas medições daquela época, não como descrição do sistema de hoje. Para o estado atual, veja [[arquitetura]], [[alvo-x-hoje]] e [[linha-do-tempo]].

> [!abstract] Em uma frase
> O PRD v2 do Edu (§4.1) propõe **sete tipos fechados** de template (texto, lista, tabela, matriz, canvas, jornada, imagem) com esqueleto editável. Medidos os 40 [[modulo|módulos]] contra o que o front desenha, a lista que cabe no que já renderizamos tem **doze**, e cinco deles (ranking, dispersão, treemap, veredito, percurso) não existem na do PRD. A lista fechada é a nossa; a ideia (a metade de render como gramática, não como catálogo) é dele.

## Como foi medido

`apps/api-ai-squad/scripts/medir-tipos-de-bloco.py` cruza cada módulo do corpus com o bloco React que o desenha (`componente:` do `readout-modules/*.tsx`; quando é inline, o primeiro elemento JSX, que é o bloco de fato) e classifica a forma do contrato pelo primeiro nível abaixo da seção. Só medição; `--resumo` conta por bloco.

O que a contagem diz: **40 módulos sobre 34 blocos distintos**. Quase todo módulo tem um componente com o próprio nome (`RankingDeIdeias`, `MatrizDeDecisao`, `VereditoDoComite`), e o bloco de visualização de verdade (`RankingBars`, `PriorityMatrix`, `ScatterMatrix`) fica um nível abaixo, dentro do wrapper. É o catálogo que o Edu chama de "tipo novo é código novo" levado ao extremo: cada forma ganhou um componente, e o que se repete está escondido.

## A tabela

| módulo | origem | bloco (front) | forma do contrato | tipo |
|---|---|---|---|---|
| `cabecalho-da-crise` | orquestrador | `ReadoutHeader` | escalar | cabecalho |
| `cabecalho-da-ideacao` | orquestrador | `ReadoutHeader` | escalar | cabecalho |
| `cabecalho-do-comite` | orquestrador | `ReadoutHeader` | escalar | cabecalho |
| `cabecalho-do-sprint` | orquestrador | `ReadoutHeader` | escalar | cabecalho |
| `cartoes-de-conceito` | metodo | `CartoesDeConceito` | lista de objetos | cartoes |
| `cartoes-de-oportunidade` | metodo | `(ConceptCard)` | lista de objetos aninhados | cartoes |
| `criterios-360` | metodo | `(CriteriaChips)` | lista de objetos | lista |
| `criterios-de-avaliacao` | metodo | `CriteriosDeAvaliacao` | lista de objetos | lista |
| `criterios-de-priorizacao` | metodo | `(CriteriaChips)` | lista de objetos | lista |
| `critica-por-pares` | sistema | `CriticaPorPares` | objeto aninhado | cartoes |
| `decisao-da-ideacao` | orquestrador | `DecisaoDaIdeacao` | escalar | texto |
| `deliberacao-por-especialista` | sistema | `(VizHeading)` | lista de objetos aninhados | cartoes |
| `dispersao-de-conceitos` | sistema | `(ScatterMatrix)` | vazio | dispersao |
| `dispersao-impacto-esforco` | metodo | `(ScatterMatrix)` | lista de objetos | dispersao |
| `eliminados` | metodo | `(Section)` | lista de objetos | lista |
| `enquadramento` | metodo | `ContextCards` | escalares | texto |
| `enquadramento-da-crise` | orquestrador | `FramingBlock` | escalares | texto |
| `enquadramento-da-ideacao` | metodo | `EnquadramentoDaIdeacao` | escalar | texto |
| `experts-da-sessao` | sistema | `AgentsChips` | vazio | sistema |
| `ideias-descartadas` | orquestrador | `DiscardedIdeas` | lista de objetos | lista |
| `ideias-por-lente` | metodo | `IdeiasPorLente` | lista de objetos aninhados | cartoes |
| `leitura-transversal` | orquestrador | `(Section)` | lista | lista |
| `mapa-de-impactos` | orquestrador | `(ReadoutSectionGroup)` | lista de objetos | cartoes |
| `matriz-360` | metodo | `Matriz360` | lista de objetos aninhados | matriz |
| `matriz-de-decisao` | metodo | `MatrizDeDecisao` | lista de objetos aninhados | matriz |
| `matriz-de-priorizacao` | metodo | `(PriorityMatrix)` | lista de objetos aninhados | matriz |
| `percurso-da-crise` | sistema | `(AccordionList)` | escalares | percurso |
| `percurso-do-comite` | sistema | `PercursoDoComite` | escalares | percurso |
| `percurso-do-sprint` | sistema | `PercursoDoSprint` | objeto aninhado | percurso |
| `plano-de-acao` | orquestrador | `ActionPlan` | lista de objetos | tabela |
| `plano-de-teste` | metodo | `PlanoDeTeste` | objeto aninhado | tabela |
| `ranking-de-conceitos` | metodo | `(RankingBars)` | lista de objetos | ranking |
| `ranking-de-ideias` | metodo | `RankingDeIdeias` | lista de objetos | ranking |
| `recomendacao-da-ideacao` | orquestrador | `RecomendacaoDaIdeacao` | escalares | texto |
| `recomendacao-estrategica` | orquestrador | `RecomendacaoEstrategica` | objeto aninhado | veredito |
| `riscos-por-oportunidade` | metodo | `RisksByOpportunity` | objeto aninhado | cartoes |
| `territorios` | metodo | `Territorios` | lista de objetos aninhados | treemap |
| `veredito-do-comite` | orquestrador | `VereditoDoComite` | objeto aninhado | veredito |
| `veredito-do-sprint` | orquestrador | `VereditoDoSprint` | objeto aninhado | veredito |
| `verificacao` | sistema | `VerificationSection` | vazio | sistema |

## A lista, e por que não é a do PRD

| tipo | módulos |
|---|---|
| `cartoes` | 7 |
| `lista` | 6 |
| `texto` | 5 |
| `cabecalho` | 4 |
| `matriz` | 3 |
| `veredito` | 3 |
| `percurso` | 3 |
| `dispersao` | 2 |
| `ranking` | 2 |
| `tabela` | 2 |
| `sistema` | 2 |
| `treemap` | 1 |

- **`cabecalho`, `percurso` e `sistema`** não são conteúdo que alguém edita: são o que o motor e a forma trazem. O PRD não os tem porque não os vê como template; nós os temos como módulo porque o layout precisa nomeá-los.
- **`ranking`, `dispersao` e `treemap`** são as visualizações que o produto já entrega e que "matriz" ou "canvas" não descrevem sem perder o desenho. Fundi-las num tipo genérico seria regredir a tela.
- **`cartoes`** é o tipo mais cheio (7) e o mais heterogêneo: cartão de conceito, riscos por conceito, deliberação por especialista, crítica por pares, mapa de impactos. É onde um bloco genérico parametrizado pelo contrato renderia mais.
- **`veredito`** é o objeto de decisão do orquestrador (principal, alternativas, próximos passos): três módulos, três componentes, um tipo.
- **`tabela`** ficou pequeno (2) porque o que o PRD chamaria de tabela nós desenhamos como `lista` de chips ou como `cartoes`.
- **canvas, jornada e imagem** do PRD não têm módulo nenhum hoje. Entram quando existir método que os gere.

## Por onde começaria um bloco genérico

Pelo `cartoes`: sete módulos, contrato sempre "lista de objetos" (às vezes aninhados), e sete componentes que fazem a mesma coisa com campos diferentes. Um `Cartoes` parametrizado pelo contrato (título, campos em destaque, campos secundários) substituiria os sete com paridade fotografável em `readout-modules/__fixtures__`. `matriz` (3) e `ranking` (2) vêm depois, porque os blocos de baixo já são compartilhados e só o wrapper varia.

## O que isto NÃO decide

O editor de módulos (PRD E14: escolher tipo, nomear campos, escrever a instrução) exige módulo vivendo no banco, e isso é a decisão "crew_data = origem, banco = estado" aplicada a uma peça que hoje é só git. A chave `tipo:` existe para que, quando o bloco genérico nascer, o módulo já diga a qual gramática pertence; até lá ninguém a lê (💤 em [[chaves-do-modulo]]).

Ver também: [[modulo]] · [[modulos-do-entregavel]] · [[entregavel]] · [[alvo-x-hoje]]
