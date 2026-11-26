---
tipo: "metodo"
tags: ["acervo/metodo", "kind/technique", "modo/opening", "modo/inquiry"]
slug: "issue-tree"
kind: "technique"
modos: ["opening", "inquiry"]
usado_por: 2
fonte: "library/knowledge/methods/issue-tree.md"
---
# issue-tree

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/knowledge/methods/issue-tree.md`.
> Não edite esta nota — edite a fonte e regenere.

**Método** `issue-tree` · kind **technique** · modos: abertura, análise · [[metodo|o que é um método]]

> Decompõe um problema complexo em ramos hierárquicos menores e priorizáveis — duas variantes: árvore de problema (Por quê?) ou árvore de solução (Como?).

Fontes:

- Design Method Kit — HOVLAND, Ingie. Successful Communication. ODI, 2005
- Untools — 'The Definitive Guide to Issue Trees', Crafting Cases

## Usado por (2)

| Agente | Para quê | Modos |
|---|---|---|
| [[avaliador-critico|Avaliador Crítico]] | Decompor hierarquicamente um problema em ramos MECE (mutuamente exclusivos, coletivamente exaustivos) para expor suposições ocultas e priorizar onde a crítica deve focar; variante "Por quê?" revela causas raiz, variante "Como?" estrutura categorias de mitigação | abertura, análise |
| [[gestora-de-risco-e-compliance|Gestora de Risco e Compliance]] | Decompor uma frente de risco em ramos MECE para não perder categorias de falha | análise |

## Card

# Issue Tree (Árvore de Problemas / Soluções)

## O que é

Mapa hierárquico que decompõe um problema grande em partes menores, separadas e exaustivas. Permite enxergar a estrutura do problema com clareza, priorizar onde agir e comunicar o raciocínio para outros atores.

Há duas variantes com lógica oposta:
- **Árvore de problema** — parte do problema central e pergunta "Por quê?" a cada nível, revelando causas e sub-causas.
- **Árvore de solução** — parte de um problema delimitado e pergunta "Como?" a cada nível, mapeando categorias de solução e gerando ideias dentro de cada uma.

## Quando usar

Em modo de **opening** para mapear o terreno antes de qualquer geração de soluções, ou em **inquiry** para estruturar um problema específico que surgiu durante a sessão. Especialmente útil quando o desafio inicial é vago, quando há múltiplas causas potenciais disputando atenção, ou quando o time está pulando para soluções sem entender a hierarquia do problema.

## Como aplicar

### Árvore de problema (Por quê?)

1. Escreva o problema central em um nó raiz.
2. Pergunte "Por que isso acontece?" e liste as causas diretas como ramos do primeiro nível.
3. Para cada causa, pergunte "Por que isso acontece?" e adicione sub-causas como ramos do segundo nível.
4. Aplique o **princípio MECE**: cada conjunto de ramos deve ser mutuamente exclusivo (sem sobreposição) e coletivamente exaustivo (cobre o todo). Se dois ramos se sobrepõem, funda-os; se algo importante ficou de fora, adicione.
5. Aplique a **regra 80/20**: marque os ramos que explicam a maior parte do problema — foque a análise e as próximas etapas neles.

### Árvore de solução (Como?)

1. Escolha um ramo da árvore de problema em que quer focar.
2. Formule como "Como podemos resolver X?" no nó raiz.
3. Liste categorias de solução como ramos (ainda não ideias específicas).
4. Dentro de cada categoria, gere ideias concretas como folhas.
5. Use as restrições de categoria para gerar mais ideias — trabalhar dentro de limites aumenta a qualidade da geração.

## Armadilhas

- ❌ Misturar causas e soluções na mesma árvore — escolha uma variante e mantenha a lógica coerente.
- ❌ Violar o MECE sem perceber: ramos que se sobrepõem criam dupla contagem; ramos que deixam lacunas ocultam causas reais.
- ❌ Ir fundo demais rápido — o valor está nos dois primeiros níveis; detalhes excessivos obscurecem a estrutura.
- ❌ Basear os ramos em hipóteses pessoais em vez de dados observados — a árvore deve refletir o que se sabe, não o que se suspeita.
