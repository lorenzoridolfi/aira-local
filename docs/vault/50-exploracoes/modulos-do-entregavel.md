---
tipo: exploracao
tags: [exploracao, proposta, entregavel, metodo]
aliases: [Módulos do entregável, Biblioteca de componentes do entregável]
data: 2026-09-06
estado: "executada em 2026-09-07 (5 passos, 5 commits em feat/modulos-do-entregavel) — o front compõe por registro e layout, o contrato vive por módulo, o método declara gera:, o squad escolhe entregavel.modulos, a integridade é _regras do módulo, e o mapa seção→fase derivado existe só medido; ver execucao-2026-09-07/RELATORIO.md. Ainda proposta: o motor compor pela escolha do squad, o default do mapa, e as três decisões pendentes do relatório"
---
# Módulos do entregável — o método declara o que sabe gerar

> [!warning] Histórico do motor antigo
> Esta exploração foi feita sobre o motor antigo (`apps/api-ai-squad-old`, corpus em `crew_data/`), antes da v4. Vale pelo raciocínio e pelas medições daquela época, não como descrição do sistema de hoje. Para o estado atual, veja [[arquitetura]], [[alvo-x-hoje]] e [[linha-do-tempo]].

> [!abstract] A ideia, em uma frase
> **O método declara os módulos de entregável que sabe preencher; o agente herda a capacidade ao adotar o método; o squad herda ao sentar o agente; o entregável é a composição dos módulos que o squad escolheu entre os que herdou.** A regra de preenchimento mora no método porque é o procedimento do método que garante que o dado sai na forma que o módulo exige — módulo livre, agente livre, dado errado.

## 1 · Por que faz sentido

Três coisas que já estão escritas dizem a mesma coisa por caminhos diferentes:

- **PRD §4.5, formato canônico:** *"como um passo de método precisa estar escrito para que a aplicação dele seja conferível"* — o método já é, no alvo, a peça cujo procedimento tem forma conferível.
- **N2.10, elenco tipado:** *"a fase passa a referenciar o tipo em vez de reensiná-lo em prosa no `contrato.notas`"* — a dor é a mesma: hoje cada fase reensina o formato da nota, do score, da cifra.
- **A decisão de 04/09** ("a fase condiciona o método", memória do projeto): *"o método carrega a estrutura de saída"*.

E a medição que justifica: cinco lentes entregaram a mesma nota em quatro escalas (`5`, `70/100`, `100/100`, `4/5`) até o `contrato.exemplo` entrar (`models.py`, revisão de 2026-08-06, item 20). O exemplo resolveu por prompt o que um módulo com contrato resolve por construção.

## 2 · O que já existe, e o que falta ligar

```mermaid
flowchart LR
  subgraph HOJE["HOJE — três peças, nenhuma aresta"]
    M["método<br/>visual-artifact: none (43/43)"]
    C["readout-x.context.json<br/>1 por squad, monolítico"]
    B["readout-viz.tsx / readout-blocks.tsx<br/>PriorityMatrix · RankingBars · CriteriaChips · TerritoryTreemap · RecommendationCard · MetricChip …"]
    R["OpportunityCommitteeReadout.tsx<br/>liga bloco ↔ pedaço do JSON, à mão"]
    C -.-> R
    B -.-> R
  end
```

| Peça | Hoje | Na proposta |
|---|---|---|
| `visual-artifact:` do método | `none` em 43 de 43 | vira `gera: [<módulo>, …]` — a lista do que o método sabe preencher |
| `.context.json` por squad | a forma inteira do entregável, monolítica | vira **um contrato por módulo**; o do squad vira só o *layout* (ordem e agrupamento dos módulos) |
| blocos React | soltos; cada `*Readout.tsx` escolhe e alimenta | um **registro** módulo → componente; o `DeliverableReadout` compõe a partir de `data.modulos` |
| `blocos_do_entregavel` da fase | nome de seção do template (`bastidores.voz_cliente`) | slug de módulo |
| `contrato.por_unidade` da fase | lista de campos escrita à mão por fase | **derivada** do contrato do módulo que a fase alimenta (é a N2.10 sem o campo `emits`) |
| `KIND_BY_RECIPE` do front | 4 formas fechadas, uma por receita | some: a forma é a lista de módulos |

## 3 · O desenho

### 3.1 A entidade nova: módulo

Uma pasta em `library/visual-artifacts/modulos/<slug>/` — mesmo padrão do dossiê (pasta = entidade, arquivos = partes):

```yaml
# modulos/matriz-de-priorizacao/modulo.yaml
nome: Matriz de priorização
componente: PriorityMatrix          # o bloco React que sabe desenhar isto
descricao: conceitos pontuados contra critérios declarados, com justificativa por nota
contrato:                           # o que o dado PRECISA ter para o módulo existir
  criterios:  { tipo: lista, de: { nome: texto, peso: inteiro 1-5 }, min: 2 }
  itens:      { tipo: lista, de: { conceito: ref(conceito), notas: mapa(criterio -> inteiro 1-5), justificativa: texto }, min: 3 }
regras:                             # o que entra no prompt de quem preenche
  - toda nota é inteira de 1 a 5; nunca percentual, nunca fração
  - a justificativa cita o trecho da fase anterior que sustenta a nota
  - critério sem peso declarado vale 1
exemplo: |                          # UM bloco preenchido de verdade (a lição do contrato.exemplo)
  criterios: [{nome: aderência ao JTBD, peso: 3}, {nome: viabilidade, peso: 2}]
  itens: [{conceito: G1, notas: {aderência ao JTBD: 4, viabilidade: 2}, justificativa: "…"}]
requer: [criterios-guia]            # outro módulo cujo dado este consome (os critérios nascem antes)
```

O contrato é o `.context.json` de hoje, só que **por módulo** e **tipado**. O `exemplo` é obrigatório pela mesma razão que o `contrato.exemplo` da fase virou obrigatório na prática.

### 3.2 A chain de herança — o que cada camada declara e o que deriva

```mermaid
flowchart TB
  MOD[["módulo<br/>contrato · regras · componente"]]
  MET["método<br/><b>gera:</b> [módulo…]"]
  AG["agente<br/>repertório ∋ método"]
  AS["assento<br/>especialista: agente"]
  SQ["squad<br/><b>entregavel.modulos:</b> [módulo…]  ← ESCOLHE entre os alcançáveis"]
  FA["fase<br/>blocos_do_entregavel: [módulo…]<br/>contrato.por_unidade ← derivado"]
  EN["entregável<br/>data.modulos[slug] · layout do squad"]
  FR["front<br/>registro módulo → componente"]

  MET -->|declara| MOD
  AG -.->|herda: PODE gerar| MET
  AS -.->|herda| AG
  SQ -.->|herda: PODE renderizar| AS
  SQ ==>|escolhe| EN
  FA -->|alimenta| EN
  FA -.->|só onde o mode do método casa| MET
  EN --> FR
  MOD -.->|contrato| FA
  MOD -.->|componente| FR
```

| Camada | Declara | Deriva | Guarda (`graph.py`) |
|---|---|---|---|
| **módulo** | contrato, regras, exemplo, componente, `requer` | — | `componente` existe no registro do front; `requer` aponta para módulo existente |
| **método** | `gera: [módulos]` | — | cada módulo existe; o `mode` do método é compatível com o módulo (uma matriz não nasce em divergência) |
| **agente** | nada novo | *pode gerar* = ∪ `gera` dos métodos do repertório | — |
| **assento / squad** | `entregavel.modulos: [módulos]` — a escolha | *pode renderizar* = ∪ dos agentes do elenco | **erro** se um módulo escolhido não é alcançável por elenco → agente → método (é erro, não recomendação: o entregável não existiria) |
| **fase** | `blocos_do_entregavel: [módulos]` | `contrato.por_unidade`, `notas`, `exemplo` — do contrato do módulo | o módulo está em `entregavel.modulos` do squad; algum participante da fase tem método que o gera **no `mode` desta fase** |
| **sessão** | — | `data.modulos[slug]` preenchido na fase que o alimenta; ausente = lacuna nomeada | contrato conferido mecanicamente **por módulo** (N2.6 de graça) |

**A distinção que sustenta tudo: herdar é *poder*, não *fazer*.** Um squad com `decision-matrix` no repertório de alguém *pode* renderizar a matriz; só renderiza se `entregavel.modulos` a escolher e alguma fase a alimentar. Sem isso, todo squad que tivesse o método ganharia uma matriz vazia.

### 3.3 Onde o preenchimento acontece

O módulo não é preenchido "no fim": é preenchido **na fase em que o método roda**, por quem tem o método, no `mode` que o método declara. A síntese final não inventa a matriz — recebe a que a fase 6 produziu. É a [[04-injecao|chain de injeção]] com uma torneira a mais: o contrato do módulo entra no `USER` do spawn no lugar do `contrato.por_unidade` escrito à mão.

```
fase 6 · Priorização · converge-decision-matrix (mode: convergence)
  participantes: [especialista-de-setor-financeiro, pesquisador-de-design, analista-de-mercado, …]
  blocos_do_entregavel: [matriz-de-priorizacao]
        │
        ▼ para cada participante que tem `decision-matrix` no repertório (todos os quatro)
  USER  = tarefa + insumo + CONTRATO DO MÓDULO (itens · notas 1-5 · justificativa · exemplo)
        │
        ▼ consolidação (transpose: reagrupa por conceito, em código)
  data.modulos["matriz-de-priorizacao"] = { criterios, itens }   ← conferido contra o contrato
        │
        ▼ front
  <PriorityMatrix data={…}/>
```

### 3.4 A biblioteca, para quem compõe

| Superfície | O que mostra |
|---|---|
| **Métodos → aba "Componentes"** (a sub-aba que você imaginou) | os módulos que este método gera, cada um com preview do componente, o contrato legível e o exemplo. "Este método sabe preencher: matriz de priorização, ranking" |
| **Agente → repertório** | ao lado de cada método, os módulos que ele traz. O agente "sabe gerar" a soma |
| **Squad → Entregável** (`DeliverableSection`) | duas listas: **disponíveis** (herdados do elenco, agrupados por quem os traz) e **escolhidos**. Arrastar um para escolhido exige que alguma fase o alimente; a revisão de composição marca **erro** se nenhuma fase aponta para ele e **recomendação** se a fase que aponta não tem participante com o método |
| **Fase → Saída** | `blocos_do_entregavel` vira um seletor entre os módulos escolhidos do squad; o contrato aparece derivado, não editável (edita-se no módulo) |
| **Sala de sessão** | o entregável é composto: módulos preenchidos, e **lacuna nomeada** onde o módulo escolhido ficou sem dado — nunca um bloco vazio fingindo |

## 4 · Os módulos que já existem, disfarçados

Os blocos de `readout-viz.tsx` e as seções dos quatro `.context.json` em uso já são módulos — só não têm nome nem contrato. Uma primeira lista, cruzando bloco ↔ seção ↔ método que hoje o alimenta na prosa:

| Módulo (nome proposto) | Bloco do front | Seção do `.context.json` de hoje | Método que o gera |
|---|---|---|---|
| `enquadramento` | `LabeledBlock` + `TermPair` | `brief` (desafio_qualificado, como_podemos) | `how-might-we`, `problem-definition` |
| `criterios-guia` | `CriteriaChips` | `decisao.criterios` | `guiding-criteria` |
| `cartoes-de-conceito` | `InsightGrid` + `Panel` | `conceitos[]` | `concept-card` |
| `matriz-de-priorizacao` | `PriorityMatrix` / `ScatterMatrix` | `decisao.matriz` | `decision-matrix` |
| `ranking` | `RankingBars` | `decisao.ranking` | `decision-matrix` (segundo módulo do mesmo método) |
| `territorios` | `TerritoryTreemap` | `bastidores.inventario_conceitos` (clusters) | `affinity-diagram` |
| `matriz-de-risco` | tabela `Field` por conceito | `riscos.por_conceito` | `risk-matrix` |
| `dimensionamento` | `MetricChip` | `sizing` dentro de `conceitos[]` | `market-sizing` — toda cifra com `[fonte:]` |
| `recomendacao` | `RecommendationCard` | `recomendacao` | síntese do orquestrador (não é de método — é do squad) |
| `verificacao` | `VerificationSection` | `verificacao` | o juiz — módulo do sistema, sempre presente quando `verificacao.ativa` |
| `bastidores-por-lente` | `ReadoutTabPanel` por agente | `bastidores.*` | a contribuição crua — módulo do sistema |

Três observações que a tabela força:

1. **Um método gera vários módulos** (`decision-matrix` → matriz e ranking). `gera:` é lista.
2. **Nem todo módulo vem de método.** Recomendação, verificação e bastidores são do **sistema/orquestrador**. O módulo tem um campo `origem: metodo | orquestrador | sistema`, e só os de método entram na chain de herança.
3. **Módulo depende de módulo.** A matriz precisa dos critérios. `requer:` é a aresta, e a guarda confere que o módulo requerido está escolhido e é alimentado por fase **anterior**.

## 5 · As tensões — o que precisa ser decidido, não desenhado

| Tensão | Opções | Recomendação |
|---|---|---|
| **Onde mora o tipo: método ou assento?** N2.10 propôs `emits:` no assento ("as saídas que ESTA lente entrega NESTE time") | (a) só no método; (b) só no assento; (c) método declara *capacidade*, assento declara *quais* | **(a)** com a escolha no `entregavel.modulos` do squad. O `emits` por assento vira derivável (participantes da fase × métodos × mode). Menos um campo, e o PRD §6.3 sobrevive: o assento segue carregando só o que é do squad (motor, sustentação) |
| **O que acontece com o template HTML?** | (a) some; (b) vira layout dos módulos; (c) fica como fallback | **(b)**: `readout-x.html` vira `layout.yaml` — ordem, abas, agrupamento — sem contrato próprio. O HTML de fallback deixa de existir quando o front compõe por registro |
| **Migração dos 4 readouts em uso** | big-bang ou módulo a módulo | módulo a módulo, começando pelos que já têm bloco e método claros: `matriz-de-priorizacao`, `criterios-guia`, `ranking`. O `KIND_BY_RECIPE` convive até o último |
| **Quem valida a compatibilidade método ↔ módulo?** | prosa ou `mode` | `mode`: módulo declara `modes: [convergence]`; método só pode gerar módulos cujo mode ele serve. É a mesma chave que já liga método ↔ primitiva |
| **UI primeiro, backend depois** (acordo 02/09) | — | a aba "Componentes" do método e a lista disponíveis/escolhidos do Entregável podem nascer sobre um `modulos.yaml` estático no front, antes de qualquer chave no corpus — como o assento nasceu |

## 6 · O que isto NÃO é

- Não é o assistente de composição (§4.5): nada aqui propõe squad. É estrutura.
- Não substitui a verificação final: o contrato por módulo é a **camada 1** (mecânica, por fase); o juiz continua sendo a camada 2.
- Não muda o agente: ele continua sem saber de squad, fase ou entregável. Ele ganha capacidade por ter método — e método é repertório, que ele já declara.

## 7 · Veredito da análise de código — o que o projeto pede

> [!important] Lido em `deliverable.py` (4.048 linhas) e nos quatro `*Readout.tsx` (2.913 linhas) em 2026-09-06.

### 7.1 O motor já é modular por dentro — mas o módulo dele é a *seção*, não o método

| O que `deliverable.py` faz hoje | Onde | O que significa para a proposta |
|---|---|---|
| **Um fragmento por chave de topo** do `.context.json`, cada um com chamada própria, em ondas paralelas (`_fragmentos_do_exemplo`, `_run_wave`, `_map_ordered`) | 3624, 3379, 3909 | A unidade de estruturação **já é o módulo**. Falha isolada por seção: "não disponível" só nela; o entregável só colapsa se todas falharem |
| **Fontes por seção medidas**, não declaradas (`_SECTION_SOURCES`: `decisao` lê 3 primitivas, `conceitos` lê 5, `titulo` lê `synthesis`…) | 2678 | O mapa declarado (`secoes_declaradas`, do `blocos_do_entregavel`) existe e **não é usado na execução, de propósito**: trocar mudaria o prompt de 27 das 40 seções, e 3 decisões do mapa medido não estão em receita nenhuma |
| **Reparo por fragmento** (`repair_wave`, `_run_wave(extra=)`) | 3735 | O ciclo juiz → correção já opera por módulo |
| **~2.000 linhas de integridade por forma**: `_reconcile_decisao`, `_ensure_parity`, `_matrix_integrity_defect`, `_ranking_derivado`, `_matriz_parity_defect`, `_sizing_premissa_avisos`, `_fonte_defect`, `_claims_*` | 623–1830, 2974–3379 | **As "regras que fazem o dado existir" já existem — em Python, por forma, não declaradas.** E boa parte é **entre seções**: a vencedora tem de ser a mesma em `decisao`, `conceitos` e `recomendacao`; o ranking deriva da matriz; a matriz tem paridade com os membros |

### 7.2 O front é o oposto: biblioteca modular, composição artesanal

| | Linhas | Blocos compartilhados usados |
|---|---|---|
| `readout-blocks.tsx` + `readout-viz.tsx` (biblioteca) | 1.657 | — |
| `OpportunityCommitteeReadout.tsx` | 1.215 | 13 |
| `CrisisCommitteeReadout.tsx` | 769 | 8 |
| `ConceptIdeationReadout.tsx` | 485 | 12 |
| `IdeationReadout.tsx` | 444 | 15 |

Os blocos são reais e reusados (`PriorityMatrix`, `RankingBars`, `CriteriaChips`…; `ReadoutTabs` já some com aba vazia). O que é artesanal, em 2.913 linhas, é a **composição**: qual bloco, alimentado por qual chave do JSON, em qual aba. `DeliverableReadout` despacha por `KIND_BY_RECIPE` (4 formas fechadas). Forma nova = componente novo de 500–1.200 linhas.

### 7.3 A conclusão

**Nenhum dos dois cenários puros serve.** O "template por squad" (A) já não descreve o motor — ele é B por dentro. E o "método declara e dirige" (B) contradiz duas coisas que o código mediu: as fontes de cada seção não são as do método (são as primitivas das fases, calibradas sessão a sessão), e a validade do dado não é só do procedimento de um método — é da **composição** (vencedora coerente entre três seções, ranking derivado da matriz, paridade com o elenco).

O que o projeto pede é **modularizar o contrato e o registro de render — não a posse da extração**:

| Camada | Quem é dono | O que muda |
|---|---|---|
| **módulo** (entidade nova) | o acervo | o `.context.json` se parte em um contrato por módulo, com `exemplo`, `regras`, `requer` e **as invariantes de composição nomeadas** (`decisao.vencedora == recomendacao.principal`) — hoje são funções Python anônimas por forma |
| **método** | `gera: [módulos]` | **capacidade**, para autoria e validação: a aba "Componentes", o disponíveis/escolhidos no squad, o erro de composição. **Não dirige o prompt** — as fontes continuam em `_SECTION_SOURCES` até a medição por seção que o próprio comentário do motor exige |
| **squad** | `entregavel.modulos` + `layout` | escolhe e ordena; o `readout-x.html` vira layout sem contrato |
| **front** | registro `módulo → { componente, adapter, aba }` | os 4 readouts viram 4 layouts curtos sobre o registro; `KIND_BY_RECIPE` some |
| **motor** | `_fragmentos_do_exemplo` **intocado** | ele só lê o exemplo — que passa a ser **montado** a partir dos módulos escolhidos. Zero mudança de prompt no passo 1 |

O argumento "no método o dado sai certo" é meio-verdadeiro, e o código diz qual metade: o método garante a **forma de uma contribuição** (nota inteira 1–5, cifra com `[fonte:]`); o módulo garante o **que o entregável precisa sustentar** (coerência entre seções); o squad garante **quais** módulos. Três donos — que é exatamente a separação contenção/referência do PRD §4.3, aplicada ao entregável.

### 7.4 A ordem que não quebra nada (UI primeiro, acordo de 02/09)

1. **Front — registro de módulos.** `MODULOS: { [chave]: { componente, adapter, aba } }` e os 4 readouts reescritos como layouts. Ganho medível e imediato: 2.913 → ~4 arquivos curtos; forma nova deixa de ser componente novo. Motor intocado.
2. **Corpus — o contrato se parte.** `modulos/<slug>/contrato.json` + `layout.json` por squad; o motor recebe o exemplo **montado** dos módulos — `_fragmentos_do_exemplo` não percebe. Campo `origem: metodo | orquestrador | sistema` (recomendação, verificação e bastidores não são de método).
3. **Autoria — a herança.** `gera:` no método, três guardas no `graph.py` (módulo existe · escolhido é alcançável · fase aponta para módulo escolhido), a aba "Componentes" e o disponíveis/escolhidos. Só afeta o compor.
4. **Integridade — de Python para contrato, módulo a módulo.** O que é expressável (`inteiro 1-5`, `toda cifra com fonte`, `vencedora única`) vira regra declarada; o que é reconciliação entre seções fica em código, mas **com nome de módulo** (`decisao.reconcile`), não solto. Cada migração com a medição que o motor já cobra.
5. **Por último, e só com medição:** `_SECTION_SOURCES` → derivado de fases × métodos. É a troca que o comentário de `secoes_declaradas` diz como destravar; até lá, o declarado é conferível, não executável.

## 8 · Próximo passo, se a ideia ficar

1. Fechar as três tensões de cima com uma decisão cada.
2. Escrever os 3 primeiros módulos como `modulo.yaml` (matriz, critérios, ranking) — em `.specs/features/`, não no corpus.
3. UI: a aba "Componentes" em Métodos e a dupla lista no Entregável, sobre dado estático.
4. Só então: `gera:` no método, `entregavel.modulos` no squad, as três guardas no `graph.py`, e o `contrato.por_unidade` derivado.

Ver também: [[entregavel]] · [[metodo]] · [[contrato-de-fase]] · [[04-injecao]] · [[alvo-x-hoje]] (N2.6, N2.10)
