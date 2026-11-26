---
tipo: "metodo"
tags: ["acervo/metodo", "kind/technique", "modo/inquiry", "modo/convergence"]
slug: "market-sizing"
kind: "technique"
modos: ["inquiry", "convergence"]
usado_por: 1
fonte: "library/knowledge/methods/market-sizing.md"
---
# market-sizing

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/knowledge/methods/market-sizing.md`.
> Não edite esta nota — edite a fonte e regenere.

**Método** `market-sizing` · kind **technique** · modos: análise, convergência · [[metodo|o que é um método]]

> Estimativa do tamanho de uma oportunidade de mercado a partir de abordagem top-down (TAM-SAM-SOM) ou bottom-up (unidade × volume), com foco em decisão de entrada ou priorização.

Fontes:

- Damodaran on Valuation
- Sequoia Capital Market Sizing Framework
- Steve Blank — The Startup Owner's Manual

## Usado por (1)

| Agente | Para quê | Modos |
|---|---|---|
| [[analista-de-mercado|Analista de Mercado]] | Estimar tamanho de oportunidade (TAM-SAM-SOM ou bottom-up) com premissas explícitas | análise, convergência |

## Card

# Market Sizing — Estimativa de Tamanho de Oportunidade

## O que é
Método para estimar o tamanho de uma oportunidade de mercado em três camadas progressivas (TAM → SAM → SOM) ou de forma construtiva a partir de unidades e volume (bottom-up). O resultado é um intervalo de estimativa com premissas explícitas — não um número exato, mas um argumento defensável para priorização.

## Quando usar
Quando a tarefa pede avaliar se uma oportunidade justifica investimento, comparar atratividade entre oportunidades, ou fundamentar um modelo de negócio com dados de mercado. Também aplicável ao estimar potencial de monetização de um produto ou segmento novo.

## Como aplicar

**Abordagem top-down (TAM-SAM-SOM):**

1. **Defina TAM** (Total Addressable Market): o mercado total se a solução atingisse 100% dos clientes potenciais no mundo ou país relevante. Use dados de mercado, relatórios setoriais ou proxies de gasto agregado.
2. **Defina SAM** (Serviceable Addressable Market): a fatia do TAM que o modelo de negócio proposto consegue alcançar, dado canal, geografia e segmento-alvo. Aplique os filtros de escopo da oportunidade.
3. **Defina SOM** (Serviceable Obtainable Market): o que é capturável de forma realista em 3-5 anos, considerando competição, capacidade de execução e barreiras de adoção. Benchmark com penetração de players comparáveis em estágios similares.
4. **Traduza em receita potencial**: SOM × ticket médio por cliente × frequência de compra/recorrência.
5. **Declare as premissas críticas**: liste as 3-4 suposições que mais afetam o número. Uma estimativa sem premissas explícitas não é defensável.

**Abordagem bottom-up (unidade × volume):**

1. Identifique a unidade econômica mínima (transação, contrato, usuário ativo, conta).
2. Estime o volume de unidades no segmento-alvo (base de clientes × taxa de conversão estimada).
3. Multiplique pelo valor por unidade (ticket, take rate, mensalidade).
4. Projete para 3-5 anos com taxa de crescimento justificada por analogia (benchmark setorial, taxa histórica do segmento).

## Armadilhas
- **Número sem premissa é ficção:** todo sizing deve vir com as 3-4 suposições que mais influenciam o resultado.
- **Confundir TAM com SAM:** o mercado total raramente é o mercado acessível — o filtro de canal/segmento/geografia é obrigatório.
- **Precisão falsa:** apresentar R$ 2,34 bilhões sugere exatidão inexistente. Prefira intervalos ("entre R$ 1,5 bi e R$ 3 bi") com justificativa para a faixa.
- **Ignorar o tempo de captura:** SOM é o que se captura em janela real — não o que "poderia" ser capturado em cenário ideal.
- **Benchmark inadequado:** comparar com mercados em contextos regulatórios, de infraestrutura ou de maturidade muito diferentes distorce a estimativa.
