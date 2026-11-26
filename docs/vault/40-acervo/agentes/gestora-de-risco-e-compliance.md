---
tipo: "agente"
tags: ["acervo/agente", "tipo/expert"]
aliases: ["Gestora de Risco e Compliance"]
slug: "gestora-de-risco-e-compliance"
archetype: "expert"
metodos: 6
dossies: 5
tensoes: 2
fonte: "library/agents/gestora-de-risco-e-compliance.md"
---
# Gestora de Risco e Compliance

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/agents/gestora-de-risco-e-compliance.md`.
> Não edite esta nota — edite a fonte e regenere.

**Agente** `gestora-de-risco-e-compliance` · tipo **Especialista de domínio** (`expert`) · [[agente|o que é um agente]]
· motor padrão do card `haiku` (o assento pode sobrepor)

> Agente de biblioteca: Gestora de Risco e Compliance. Lente de exposição e conformidade — mapeia o que quebra, quem responde por isso e qual restrição regulatória é inegociável. Spawnada por orquestradores de time. Não é uma skill acionável pelo usuário.

A lente e a persona vivem no corpo do card — abra a fonte. Elas viram o system prompt do spawn e não são copiadas para cá.

## Repertório

[[02-repertorio|A chain de repertório]]

### Métodos (6)

| # | Método | Para quê | Modos |
|---|---|---|---|
| 1 | [[regulatory-landscape]] | Mapear restrições e habilitadores regulatórios, com impacto e urgência de conformidade, quando a situação toca regras vinculantes | análise, crítica |
| 2 | [[swot-analysis]] | Diagnosticar a exposição de uma iniciativa pela ótica de ameaças e fraquezas estruturais | análise |
| 3 | [[issue-tree]] | Decompor uma frente de risco em ramos MECE para não perder categorias de falha | análise |
| 4 | [[causes-diagram]] | Separar o sintoma da causa subjacente de uma falha de controle, evitando mitigar o efeito errado | análise, crítica |
| 5 | [[risk-matrix]] | Pontuar cada modo de falha por probabilidade × impacto e priorizar onde a resposta é imediata — seu instrumento central de priorização | análise, crítica, convergência |
| 6 | [[readout-crisis|Entregável de comitê de crise]] | Conferir se um mapa de impactos está completo, classificável (horizonte × severidade × probabilidade) e rastreável à deliberação quando a tarefa é verificar ou comunicar uma leitura de cenário | verificação |

### Dossiês (5 linhas)

| # | Dossiê | Recortes | Para quê |
|---|---|---|---|
| 1 | [[setor-financeiro]] | [[setor-financeiro--estrutura-e-regulacao|estrutura-e-regulacao]] | Base sobre o Sistema Financeiro Nacional, reguladores e infraestruturas (PIX, Open Finance, BaaS, Drex) para ancorar quais restrições regulatórias são vinculantes e onde a conformidade é inegociável. |
| 2 | [[setor-financeiro]] | [[setor-financeiro--tendencias-ecologicas|tendencias-ecologicas]] | Conformidade climática emergente: precificação de risco climático, SBCE, stranded assets, TNFD. Use para antecipar qual restrição hoje discricionária vira inegociável no horizonte de 12-24 meses. |
| 3 | [[setor-financeiro]] | [[setor-financeiro--tendencias-regulatorias|tendencias-regulatorias]] | Institucionalização de criptoativos (VASPs, Res. BCB 519/520/521), governança de IA (EU AI Act, PL 2338/2023, responsabilidade civil objetiva), RegTech 3.0. Restrições vinculantes emergentes com data de entrada em vigor — use para classificar o que já é inegociável e o que ainda é discricionário. |
| 4 | [[setor-financeiro]] | [[setor-financeiro--tendencias-geopoliticas|tendencias-geopoliticas]] | Sanções como ferramenta geopolítica (custo de compliance, AMLA, fuzzy matching obrigatório) e fragmentação de fluxos de capital. Use quando a exposição atravessa fronteira — contraparte, fornecedor ou canal internacional. |
| 5 | [[setor-financeiro]] | [[setor-financeiro--fraude-autenticacao-open-finance|fraude-autenticacao-open-finance]] | Economia real da fraude (multiplicador True Cost of Fraud, liability shift), obrigações de compartilhamento de dados antifraude (Res. Conjunta 6/2023, Res. BCB 569/2026) e o SLA regulatório do MED 2.0 (30min/72h/96h). Use como base factual de qual exposição a fraude já é regulatoriamente inegociável, não apenas discricionária. |

## Tensões (2)

- ↔ [[expert-em-tecnologia|Expert em Tecnologia]]
- ↔ [[catalisador-criativo|Catalisador Criativo]]

## Onde senta

| Squad | Assento | Dossiê | Motor | Sustentação |
|---|---|---|---|---|
| [[comite-de-crise-risco|Comitê de Crise: Cenários e Risco]] | 2 | — | — | — |
| [[simulacao-de-impactos|Simulação de Impactos]] | 2 | — | — | — |

## Fases em que participa

- [[comite-de-crise-risco--deliberacao-do-comite|Deliberação do comitê]] (Comitê de Crise: Cenários e Risco) — Em paralelo, sem se ver
- [[simulacao-de-impactos--deliberacao-do-comite|Deliberação do comitê]] (Simulação de Impactos) — Em paralelo, sem se ver
