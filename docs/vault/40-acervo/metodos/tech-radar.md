---
tipo: "metodo"
tags: ["acervo/metodo", "kind/technique", "modo/inquiry", "modo/convergence"]
slug: "tech-radar"
kind: "technique"
modos: ["inquiry", "convergence"]
usado_por: 1
fonte: "library/knowledge/methods/tech-radar.md"
---
# tech-radar

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/knowledge/methods/tech-radar.md`.
> Não edite esta nota — edite a fonte e regenere.

**Método** `tech-radar` · kind **technique** · modos: análise, convergência · [[metodo|o que é um método]]

> Mapeia múltiplas tecnologias candidatas em quadrantes temáticos e anéis de maturidade de adoção (adotar/testar/avaliar/evitar), para priorizar onde investir atenção.

Fontes:

- Thoughtworks Technology Radar — metodologia (Neal Ford, Rebecca Parsons)
- Thoughtworks — Build Your Own Technology Radar

## Usado por (1)

| Agente | Para quê | Modos |
|---|---|---|
| [[expert-em-tecnologia|Expert em Tecnologia]] | Comparar e priorizar várias tecnologias candidatas por quadrante temático e anel de maturidade de adoção | análise, convergência |

## Card

# Tech Radar

## O que é
Ferramenta de mapeamento panorâmico que posiciona múltiplas tecnologias candidatas em quadrantes temáticos e em quatro anéis de maturidade de adoção — do centro (seguro, comprovado) para fora (imaturo, evitar) — dando ao time uma visão comparativa de onde vale investir atenção agora.

## Quando usar
Quando o time precisa comparar e priorizar várias tecnologias candidatas de uma vez, não aprofundar em uma única. Para avaliar as consequências de **uma** tecnologia específica em profundidade, use `technology-impact-assessment`.

## Como aplicar
1. **Defina os quadrantes** — categorias temáticas relevantes ao desafio (ex.: Técnicas, Ferramentas, Plataformas, Linguagens & Frameworks, ou categorias próprias do domínio).
2. **Liste as tecnologias candidatas** (os "blips") em cada quadrante — uma por item, nomeada de forma específica (não "IA", mas o modelo ou técnica específico).
3. **Posicione cada blip em um dos quatro anéis, do centro para fora:**
   - **Adotar:** escolha segura e recomendada, com uso comprovado.
   - **Testar (trial):** já mostrou-se segura em contexto real; vale usar em projeto novo.
   - **Avaliar (assess):** promissora, vale explorar para entender o efeito, mas ainda sem uso comprovado.
   - **Evitar (hold):** não iniciar nada novo com essa tecnologia agora — imatura ou superada.
4. **Justifique cada posicionamento em 1 linha** — o porquê do anel, não só o rótulo.
5. **Revisite periodicamente:** o radar é um retrato do momento, não uma decisão permanente — tecnologias migram de anel conforme a maturidade muda.

## Armadilhas
- Posicionar por hype em vez de evidência de uso real — "todo mundo está falando disso" não é critério de anel.
- Radar genérico demais, com categorias e blips que não se conectam ao desafio específico do time.
- Tratar "Evitar" como veto permanente — é "não agora", não "nunca".
