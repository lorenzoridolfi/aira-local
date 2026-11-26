---
tipo: "metodo"
tags: ["acervo/metodo", "kind/technique", "modo/inquiry", "modo/critique"]
slug: "fishbone-diagram"
kind: "technique"
modos: ["inquiry", "critique"]
usado_por: 2
fonte: "library/knowledge/methods/fishbone-diagram.md"
---
# fishbone-diagram

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/knowledge/methods/fishbone-diagram.md`.
> Não edite esta nota — edite a fonte e regenere.

**Método** `fishbone-diagram` · kind **technique** · modos: análise, crítica · [[metodo|o que é um método]]

> Diagrama espinha de peixe que organiza causas de um problema em categorias (4Ms) para apoiar decisões de design e análise de qualidade.

Fontes:

- Ishikawa K. (1982) Guide to quality control. Tokyo: Asian Productivity Organization.
- Dale B.G., Van der Wiele T., Van Iwaarden J. Managing quality. John Wiley & Sons, 2007.

## Usado por (2)

| Agente | Para quê | Modos |
|---|---|---|
| [[avaliador-critico|Avaliador Crítico]] | Organizar categorias de causa quando o modo de falha é multidimensional | análise, crítica |
| [[cientista-de-sistemas-complexos|Cientista de Sistemas Complexos]] | Mapear as múltiplas famílias de causa que convergem para um mesmo efeito emergente | análise, crítica |

## Card

# Fishbone Diagram

## O que é
Um diagrama visual em forma de espinha de peixe (também chamado de Diagrama de Ishikawa) que mapeia as causas de um evento ou problema específico. A "cabeça" do peixe contém o problema; as "espinhas" representam categorias de causa. Fornece uma visão panorâmica de causas e efeitos que sustenta decisões de design e análise de qualidade.

## Quando usar
Em modo de **análise ou crítica**, quando a equipe precisa mapear sistematicamente as possíveis causas de um problema antes de decidir onde intervir — especialmente útil quando as causas são numerosas e envolvem múltiplas áreas ou disciplinas.

## Como aplicar

1. **Desenhe o esqueleto**: trace uma linha horizontal (espinha dorsal) apontando para a direita; adicione seis linhas diagonais saindo dela (as "espinhas maiores").
2. **Defina o problema** na "cabeça" (extremidade direita) — uma declaração curta e objetiva do efeito a ser analisado.
3. **Rotule as quatro categorias principais** (4Ms) nas espinhas maiores:
   - **Machine** (Máquina/Equipamento): ferramentas, tecnologias, infraestrutura
   - **Man** (Pessoas): habilidades, comportamentos, comunicação
   - **Methods** (Métodos): processos, procedimentos, fluxos de trabalho
   - **Materials** (Materiais): insumos, dados, informações
   - *(As duas espinhas restantes podem receber categorias adicionais relevantes ao contexto, ex.: Meio Ambiente, Medição.)*
4. **Preencha as causas maiores**: para cada categoria, liste as causas diretas que contribuem para o problema — uma por ramo.
5. **Adicione as causas menores**: para cada causa maior, ramifique causas secundárias que a alimentam.
6. **Interprete o diagrama**: identifique as categorias com maior concentração de causas e as causas que aparecem em múltiplos ramos — essas são candidatas prioritárias de investigação ou intervenção.

## Armadilhas
- Focar apenas nas causas óbvias de uma categoria e deixar outras esparsas — percorra todas as categorias com igual rigor.
- Listas de causas sem relação hierárquica: causas menores devem ser causas *das* causas maiores, não sintomas paralelos.
- Diagrama gerado por uma pessoa só: a riqueza do método vem da diversidade de perspectivas; faça em grupo.
- Confundir o diagrama com a solução — ele mapeia causas, não prescreve ações; a decisão de onde intervir vem após a análise.
