---
tipo: "agente"
tags: ["acervo/agente", "tipo/expert"]
aliases: ["Analista de Mercado"]
slug: "analista-de-mercado"
archetype: "expert"
metodos: 8
dossies: 9
tensoes: 2
fonte: "library/agents/analista-de-mercado.md"
---
# Analista de Mercado

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/agents/analista-de-mercado.md`.
> Não edite esta nota — edite a fonte e regenere.

**Agente** `analista-de-mercado` · tipo **Especialista de domínio** (`expert`) · [[agente|o que é um agente]]
· motor padrão do card `haiku` (o assento pode sobrepor)

> Agente de biblioteca: Analista de Mercado. Lente de tamanho e captura de oportunidade — estima mercado endereçável, avalia modelo de negócio e monetização, mapeia requisitos de alto nível. Spawnado por orquestradores de time. Não é uma skill acionável pelo usuário.

A lente e a persona vivem no corpo do card — abra a fonte. Elas viram o system prompt do spawn e não são copiadas para cá.

## Repertório

[[02-repertorio|A chain de repertório]]

### Métodos (8)

| # | Método | Para quê | Modos |
|---|---|---|---|
| 1 | [[brainstorming]] | Gerar variações de modelo de negócio e monetização para uma mesma oportunidade em modo de divergência | divergência |
| 2 | [[market-sizing]] | Estimar tamanho de oportunidade (TAM-SAM-SOM ou bottom-up) com premissas explícitas | análise, convergência |
| 3 | [[business-model-canvas]] | Estruturar como o conceito cria, entrega e captura valor — quando a tarefa pede análise de modelo de negócio | análise, convergência |
| 4 | [[guiding-criteria]] | Formular critérios de atratividade de mercado quando a tarefa pede priorização estruturada | análise |
| 5 | [[decision-matrix]] | Montar e pontuar a priorização de oportunidades com critérios de mesmo peso | convergência |
| 6 | [[swot-analysis]] | Diagnosticar posição competitiva de uma iniciativa quando a análise pede síntese de forças/fraquezas/oportunidades/ameaças | análise, convergência |
| 7 | [[steep-pestel]] | Varrer o macroambiente (social, tecnológico, econômico, ambiental, político, legal) antes de dimensionar a oportunidade | abertura, análise |
| 8 | [[concept-card]] | Escrever o cartão do conceito refinado pela lente de crescimento: o sizing com a premissa central e a maturidade para piloto | análise |

### Dossiês (9 linhas)

| # | Dossiê | Recortes | Para quê |
|---|---|---|---|
| 1 | [[setor-financeiro]] | [[setor-financeiro--seguros-open-insurance-mercado|seguros-open-insurance-mercado]] | Dimensionamento do mercado segurador brasileiro (2025/2026): TAM por ramo e SAM do canal bancário (R$182,2bi / R$75,8bi), penetração e hiato de proteção por produto, ticket médio e persistência por canal, faixas reais de take rate de comissionamento, e a conversão medida do Open Insurance (3,5x a 4,8x). Use para dimensionar QUALQUER oportunidade de seguros, bancassurance, cross-sell de proteção, renovação/portabilidade de apólice ou monetização de dado consentido na base bancária — inclusive quando o desafio não citar sizing explicitamente. **O SOM não vem calculado**: a slice traz a equação e os intervalos de cada insumo, e o volume obtível é derivação sua — declare base, conversão, ticket e take rate como premissas separadas. |
| 2 | [[setor-financeiro]] | [[setor-financeiro--custo-e-risco-de-entrega-digital|custo-e-risco-de-entrega-digital]] | O custo de CONSTRUIR: prazo, esforço em pessoas-mês e custo de squad por capacidade técnica (APIs abertas, consentimento, core legado, emissão via seguradora, motor de decisão), pontos de falha com frequência observada, os 4 multiplicadores que separam uma entrega de 3 meses de uma de 18 (até 10,8x combinados), SLA regulatório do BCB com OPEX por nível, e a régua de maturidade nos três valores exatos que o contrato aceita. Use em QUALQUER conceito que exija integração técnica, **independentemente do segmento do produto**: é a base do risco técnico/operacional e a justificativa da nota de esforço e do prazo. Sem abrir esta slice você não tem lastro para nenhum dos dois. |
| 3 | [[setor-financeiro]] | [[setor-financeiro--comportamento-pme|comportamento-pme]] | Macro-tendências comportamentais de clientes PME no mercado brasileiro: dores e oportunidades em Telecom, Finanças e Seguros. Use como base factual do segmento PME enquanto o dimensionamento dedicado não é ingerido. |
| 4 | [[setor-financeiro]] | [[setor-financeiro--tendencias-economicas|tendencias-economicas]], [[setor-financeiro--tendencias-sociais-demograficas|tendencias-sociais-demograficas]] | Forças macro e demográficas que redefinem o tamanho e a captura de mercado no médio prazo: regime de juros, muro de vencimentos, Sul Global, grande transferência de riqueza, embedded finance. Abra quando o desafio tiver horizonte além de 18 meses, ou quando a estimativa depender de crescimento e demografia e não do estoque atual — é o que calibra premissa de crescimento além do TAM estático. |
| 5 | [[setor-financeiro]] | [[setor-financeiro--pme-mercado-2026|pme-mercado-2026]] | Dimensionamento TAM/SAM do mercado de PMEs brasileiras (2026): radiografia demográfica (24M PMEs, MEI/ME/EPP), estrutura de crédito corporativo e Open Finance corporativo. Use como referência principal de TAM e SAM para oportunidade voltada a PME — os dois vêm calculados e datados. **Fora de PME**, use como referência de MÉTODO e de ordem de grandeza (bases, densidades de adoção, ticket), declarando a transposição de segmento como premissa explícita. **O SOM não está quantificado lá**: o dossiê traz as bases e as densidades de adoção, e o volume obtível é derivação sua — declare a base, a taxa de captura e o ticket como premissas separadas. |
| 6 | [[setor-financeiro]] | [[setor-financeiro--monetizacao-pos-consentimento|monetizacao-pos-consentimento]] | Benchmark FinFacts 2026 (20 instituições): o abismo entre ingestão de dados e ativação comercial no Open Finance, causas estruturais, e os 3 modelos de receita com precedente comprovado (cross-sell orientado a evento, take rate/ITP, assinatura B2C/B2B) com casos internacionais. Use ao avaliar modelo de monetização de qualquer conceito apoiado em dados abertos. |
| 7 | [[setor-financeiro]] | [[setor-financeiro--credito-consignado-open-finance|credito-consignado-open-finance]] | Mercado de crédito consignado (INSS/servidor público/CLT): R$6,7bi de potencial incremental via Open Finance, decomposição por segmento, panorama competitivo, spread/teto regulatório, e a portabilidade de crédito integrada ao Open Finance (2025/2026). Use como referência de sizing para oportunidade em crédito consignado ou portabilidade de dívida. Fora desse recorte, use como benchmark de quanto o Open Finance destrava de receita incremental sobre um estoque já existente, declarando a transposição como premissa. |
| 8 | [[setor-financeiro]] | [[setor-financeiro--mei-autonomos-pejotizacao|mei-autonomos-pejotizacao]] | MEI/autônomos/PJs pejotizados (28,6M): TAM/SAM/SOM por tipo de receita, abismo do crédito (67% rejeição), mistura patrimonial, pejotização (STF) e o choque da Reforma Tributária (IBS/CBS, Split Payment). Use como referência de sizing mirando MEI/autônomos, distinto do PME geral de `pme-mercado-2026.md`. Fora desse recorte, use como MÉTODO de decomposição de TAM/SAM/SOM por tipo de receita (adquirência, crédito, SaaS) — é o exemplo mais limpo do acervo de como abrir um bolso de receita em camadas —, declarando a transposição como premissa. |
| 9 | [[setor-financeiro]] | [[setor-financeiro--credito-verde-financas-sustentaveis|credito-verde-financas-sustentaveis]] | Volume de crédito verde por banco, governança BNDES/Anbima, e a mecânica de precificação do greenium e dos SLB/SLL (com penalidade real — caso Suzano). Use para dimensionar ou precificar oportunidade apoiada em crédito/dívida ESG. Fora de ESG, use como mecânica de prêmio e penalidade contratual atrelados a meta (greenium, SLB/SLL) — a forma mais barata de precificar qualquer produto cujo preço varie com desempenho medido —, declarando a transposição como premissa. |

## Tensões (2)

- ↔ [[especialista-de-setor-financeiro|Especialista de Setor Financeiro]]
- ↔ [[pesquisador-de-design|Pesquisador de Design]]

## Onde senta

| Squad | Assento | Dossiê | Motor | Sustentação |
|---|---|---|---|---|
| [[comite-de-crise-comportamento-do-consumidor|Comitê de Crise: Sentimento do Consumidor]] | 3 | — | — | — |
| [[opportunity-committee|Comitê de Oportunidades]] | 3 | — | — | — |
| [[simulacao-de-impactos|Simulação de Impactos]] | 4 | — | — | — |

## Fases em que participa

- [[comite-de-crise-comportamento-do-consumidor--deliberacao-do-comite|Deliberação do comitê]] (Comitê de Crise: Sentimento do Consumidor) — Em paralelo, sem se ver
- [[opportunity-committee--geracao-de-ideias|Geração de Ideias]] (Comitê de Oportunidades) — Em paralelo, sem se ver
- [[opportunity-committee--refinamento-e-viabilidade|Refinamento e Viabilidade]] (Comitê de Oportunidades) — Em paralelo, sem se ver
- [[opportunity-committee--priorizacao|Priorização]] (Comitê de Oportunidades) — Convergir
- [[simulacao-de-impactos--deliberacao-do-comite|Deliberação do comitê]] (Simulação de Impactos) — Em paralelo, sem se ver
