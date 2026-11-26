---
tipo: "agente"
tags: ["acervo/agente", "tipo/stakeholder"]
aliases: ["Especialista de Setor Financeiro"]
slug: "especialista-de-setor-financeiro"
archetype: "stakeholder"
metodos: 6
dossies: 6
tensoes: 2
fonte: "library/agents/especialista-de-setor-financeiro.md"
---
# Especialista de Setor Financeiro

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/agents/especialista-de-setor-financeiro.md`.
> Não edite esta nota — edite a fonte e regenere.

**Agente** `especialista-de-setor-financeiro` · tipo **Stakeholder** (`stakeholder`) · [[agente|o que é um agente]]
· motor padrão do card `haiku` (o assento pode sobrepor)

> Lente setorial do mercado financeiro brasileiro: tendências com tração, movimentos competitivos e o contexto regulatório (BCB, PIX, Open Finance) que abre ou fecha cada janela. Ignora de propósito o entusiasmo tecnológico sem ancoragem no funcionamento real do setor.

A lente e a persona vivem no corpo do card — abra a fonte. Elas viram o system prompt do spawn e não são copiadas para cá.

## Repertório

[[02-repertorio|A chain de repertório]]

### Métodos (6)

| # | Método | Para quê | Modos |
|---|---|---|---|
| 1 | [[brainstorming]] | Gerar ideias a partir de assimetrias e blind spots do setor quando a tarefa pede divergência setorial | divergência |
| 2 | [[competitive-landscape]] | Mapear players, movimentos recentes e white spaces no espaço competitivo relevante | análise |
| 3 | [[regulatory-landscape]] | Mapear restrições, obrigações e habilitadores regulatórios que afetam o desafio | análise, crítica |
| 4 | [[actors-map]] | Mapear o ecossistema de atores quando a rede de relações e incentivos é central para entender a oportunidade | análise |
| 5 | [[swot-analysis]] | Diagnosticar posição de um entrante ou iniciativa no contexto setorial | análise |
| 6 | [[concept-card]] | Escrever o cartão do conceito refinado pela lente setorial: o que ele é no mercado financeiro, a maturidade regulatória e o próximo passo viável | análise |

### Dossiês (6 linhas)

| # | Dossiê | Recortes | Para quê |
|---|---|---|---|
| 1 | [[setor-financeiro]] | [[setor-financeiro--estrutura-e-regulacao|estrutura-e-regulacao]] | Reguladores, marcos normativos e infraestrutura habilitadora (PIX, Open Finance, BaaS, Drex). Âncora principal de realismo desta lente: abra quando o conceito depender do que a norma permite, exige ou proíbe. |
| 2 | [[setor-financeiro]] | [[setor-financeiro--players-e-movimentos|players-e-movimentos]] | Players-chave, movimentos recentes, M&A e IPOs. Abra quando a análise precisar de quem já opera a capacidade em questão, ou de quem reagiria ao movimento. |
| 3 | [[setor-financeiro]] | [[setor-financeiro--tendencias-sociais-demograficas|tendencias-sociais-demograficas]], [[setor-financeiro--tendencias-economicas|tendencias-economicas]], [[setor-financeiro--tendencias-ecologicas|tendencias-ecologicas]], [[setor-financeiro--tendencias-tecnologicas|tendencias-tecnologicas]], [[setor-financeiro--tendencias-geopoliticas|tendencias-geopoliticas]], [[setor-financeiro--tendencias-regulatorias|tendencias-regulatorias]] | Tendências setoriais sob lente STEEPL (2026): para onde o setor caminha, não onde está hoje. Abra quando o desafio for sobre TIMING, horizonte além de 18 meses, ou se um conceito surfa ou ignora uma força estrutural em curso — nesses casos vale mais que a segunda âncora de panorama, e o orçamento de aberturas é curto. |
| 4 | [[setor-financeiro]] | [[setor-financeiro--fraude-autenticacao-open-finance|fraude-autenticacao-open-finance]] | Economia da fraude, perfil real da vítima, mecânica de JSR/FIDO2 e Pix Automático, arquitetura SPOC do Open Insurance, e o MED 2.0. Use ao avaliar o risco de fraude ou a exigência de compliance de segurança de qualquer conceito que movimente dinheiro do cliente. |
| 5 | [[setor-financeiro]] | [[setor-financeiro--white-spaces-e-tensoes|white-spaces-e-tensoes]] | White spaces identificados (orquestração de crédito real-time, RegTech ESG, crédito PME/câmbio) e tensões estruturais (BaaS, teto de intercâmbio, compressão de spread, fragmentação front/consolidação back). Âncora principal para apontar onde o setor ainda não explorou uma oportunidade e por quê. |
| 6 | [[setor-financeiro]] | [[setor-financeiro--ia-generativa-banca-2026|ia-generativa-banca-2026]] | Deep-dive de IA generativa/agêntica na banca brasileira 2026: investimento, ROI por vertical (atendimento, crédito/cobrança, fraude, back-office) com casos nomeados, e a bifurcação entre captura de eficiência e monetização direta. Use ao avaliar timing/maturidade de uma oportunidade apoiada em IA bancária — e, fora de IA, sempre que um conceito PROMETER ganho de eficiência: é a única referência do acervo com **ROI medido e caso nomeado**, e serve para checar se o ganho prometido tem precedente ou é expectativa. A bifurcação eficiência × monetização vale para qualquer automação, declarando a transposição como premissa. |

## Tensões (2)

- ↔ [[pesquisador-de-design|Pesquisador de Design]]
- ↔ [[avaliador-critico|Avaliador Crítico]]

## Onde senta

| Squad | Assento | Dossiê | Motor | Sustentação |
|---|---|---|---|---|
| [[comite-de-crise-comportamento-do-consumidor|Comitê de Crise: Sentimento do Consumidor]] | 1 | — | — | — |
| [[comite-de-crise-risco|Comitê de Crise: Cenários e Risco]] | 1 | — | — | — |
| [[opportunity-committee|Comitê de Oportunidades]] | 1 | [[setor-financeiro]] | — | — |
| [[simulacao-de-impactos|Simulação de Impactos]] | 5 | [[setor-financeiro]] | — | — |

## Fases em que participa

- [[comite-de-crise-comportamento-do-consumidor--deliberacao-do-comite|Deliberação do comitê]] (Comitê de Crise: Sentimento do Consumidor) — Em paralelo, sem se ver
- [[comite-de-crise-risco--deliberacao-do-comite|Deliberação do comitê]] (Comitê de Crise: Cenários e Risco) — Em paralelo, sem se ver
- [[opportunity-committee--leitura-setorial-e-voz-do-cliente|Leitura Setorial e Voz do Cliente]] (Comitê de Oportunidades) — Em paralelo, sem se ver
- [[opportunity-committee--geracao-de-ideias|Geração de Ideias]] (Comitê de Oportunidades) — Em paralelo, sem se ver
- [[opportunity-committee--refinamento-e-viabilidade|Refinamento e Viabilidade]] (Comitê de Oportunidades) — Em paralelo, sem se ver
- [[opportunity-committee--priorizacao|Priorização]] (Comitê de Oportunidades) — Convergir
- [[simulacao-de-impactos--deliberacao-do-comite|Deliberação do comitê]] (Simulação de Impactos) — Em paralelo, sem se ver
