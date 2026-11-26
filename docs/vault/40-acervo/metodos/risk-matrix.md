---
tipo: "metodo"
tags: ["acervo/metodo", "kind/technique", "modo/inquiry", "modo/critique", "modo/convergence"]
slug: "risk-matrix"
kind: "technique"
modos: ["inquiry", "critique", "convergence"]
usado_por: 2
fonte: "library/knowledge/methods/risk-matrix.md"
---
# risk-matrix

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/knowledge/methods/risk-matrix.md`.
> Não edite esta nota — edite a fonte e regenere.

**Método** `risk-matrix` · kind **technique** · modos: análise, crítica, convergência · [[metodo|o que é um método]]

> Pontua e prioriza riscos cruzando probabilidade × impacto, para separar o que exige ação imediata do que entra em monitoramento.

Fontes:

- ISO 31000 — Risk Management Guidelines
- PMI — Project Management Body of Knowledge (PMBOK), Risk Management
- COSO — Enterprise Risk Management Framework

## Gera (componentes do entregável)

- [[modulo--riscos-por-oportunidade|Riscos por oportunidade]]

## Usado por (2)

| Agente | Para quê | Modos |
|---|---|---|
| [[avaliador-critico|Avaliador Crítico]] | Pontuar os modos de falha levantados por probabilidade × impacto quando a crítica precisa priorizar qual falha é mais urgente, não só listá-las | análise, crítica, convergência |
| [[gestora-de-risco-e-compliance|Gestora de Risco e Compliance]] | Pontuar cada modo de falha por probabilidade × impacto e priorizar onde a resposta é imediata — seu instrumento central de priorização | análise, crítica, convergência |

## Card

# Risk Matrix (Matriz de Risco)

## O que é
Ferramenta de priorização que cruza a **probabilidade** de um risco se materializar com a **magnitude do impacto** caso ele ocorra, posicionando cada risco em uma matriz para separar o que exige ação imediata do que pode ser apenas monitorado.

## Quando usar
Quando o time levantou múltiplos riscos ou modos de falha de uma ideia, decisão ou cenário e precisa priorizar onde agir primeiro — em vez de tratar todos os riscos com a mesma urgência. Frequentemente segue um levantamento de modos de falha (crítica) e alimenta a definição de estratégia de mitigação.

## Como aplicar
1. **Liste os riscos candidatos**, um por linha — modos de falha concretos, não vagos ("pode dar errado" não é um risco, é ausência de análise).
2. **Defina os critérios de escala antes de pontuar:** o que conta como probabilidade baixa/média/alta e impacto baixo/médio/alto/crítico — a régua vem antes da pontuação, não durante.
3. **Pontue cada risco** em probabilidade e impacto, e calcule o **score** (probabilidade × impacto).
4. **Posicione e priorize:** riscos de alto impacto e alta probabilidade exigem ação imediata; os demais entram em monitoramento, ordenados por score.
5. **Para cada risco priorizado, defina a estratégia de resposta:** evitar, transferir, mitigar ou aceitar — com responsável nomeado.

## Armadilhas
- Pontuar sem critério explícito de escala — "alto" para uma pessoa é "médio" para outra sem uma régua compartilhada e declarada antes da pontuação.
- Tratar a matriz como um retrato definitivo — riscos mudam de probabilidade e impacto conforme o projeto avança; revisitar é parte do método, não exceção.
- Listar riscos genéricos em vez de modos de falha específicos e verificáveis — sem especificidade, a pontuação é teatro, não análise.
