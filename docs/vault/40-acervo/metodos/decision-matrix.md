---
tipo: "metodo"
tags: ["acervo/metodo", "kind/technique", "modo/convergence"]
slug: "decision-matrix"
kind: "technique"
modos: ["convergence"]
usado_por: 3
fonte: "library/knowledge/methods/decision-matrix.md"
---
# decision-matrix

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/knowledge/methods/decision-matrix.md`.
> Não edite esta nota — edite a fonte e regenere.

**Método** `decision-matrix` · kind **technique** · modos: convergência · [[metodo|o que é um método]]

> Avalia opções contra critérios de mesmo peso (score normalizado /100) para apoiar — não automatizar — a decisão de convergência.

Fontes:

- Design Thinking Business Innovation, MJV Press
- Untools / Toggl Blog, Decision matrix

## Gera (componentes do entregável)

- [[modulo--matriz-de-priorizacao|Matriz de priorização]]
- [[modulo--matriz-de-decisao|Matriz de decisão]]
- [[modulo--matriz-360|Matriz de priorização 360º]]
- [[modulo--ranking-de-ideias|Ranking das ideias]]
- [[modulo--ranking-de-conceitos|Ranking dos conceitos]]
- [[modulo--dispersao-impacto-esforco|Mapa impacto × esforço]]
- [[modulo--eliminados|Descartados fora do mapa]]

## Usado por (3)

| Agente | Para quê | Modos |
|---|---|---|
| [[analista-de-mercado|Analista de Mercado]] | Montar e pontuar a priorização de oportunidades com critérios de mesmo peso | convergência |
| [[especialista-em-parcerias-e-ecossistema|Especialista em Parcerias & Ecossistema]] | Pontuar a dimensão de parceria na priorização de oportunidades com critérios de mesmo peso | convergência |
| [[estrategista-de-negocio|Estrategista de Negócio]] | Montar e pontuar a decisão estruturada com critérios de mesmo peso | convergência |

## Card

# Decision Matrix

## O que é
Uma ferramenta de análise estratégica que valida as ideias geradas frente aos **critérios-guia** e às necessidades das **personas/grupos-alvo**, comunicando benefícios e desafios de cada solução para selecionar as mais estratégicas. Consolida a matriz "critérios × personas" (MJV) e a matriz de "scores" (Untools).

## Quando usar
Em modo de **convergência**, quando há várias opções e a decisão depende de múltiplos fatores — a matriz remove parte da subjetividade e traz clareza.

## Como aplicar
1. Liste as opções (linhas); agrupe por similaridade se o volume for grande.
2. Combine os **critérios-guia** e/ou personas para formar as colunas. Todos os critérios têm o mesmo peso.
3. **Pontue** cada opção em cada fator (ex.: 1–5), preenchendo colaborativamente, **com justificativa de 1 linha por nota**.
4. **Calcule:** score normalizado da opção = round(100 × Σ nota / (5 × n_criterios)).
5. Vence o maior score — mas trate o número como **apoio à conversa, não veredito automático**.

Exemplo:

| Ideia | Critério A | Critério B | Persona X | Score |
| --- | --- | --- | --- | --- |
| Ideia 1 | 4 | 3 | 5 | 80 |
| Ideia 2 | 5 | 2 | 2 | 60 |

## Armadilhas
- Tratar o score como veredito: discrepâncias entre número e intuição do grupo merecem discussão, não obediência.
- Ignorar um ponto cego fatal levantado na crítica só porque a opção "pontuou bem" nos critérios.
