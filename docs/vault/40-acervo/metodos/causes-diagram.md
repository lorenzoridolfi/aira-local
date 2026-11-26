---
tipo: "metodo"
tags: ["acervo/metodo", "kind/technique", "modo/inquiry", "modo/critique"]
slug: "causes-diagram"
kind: "technique"
modos: ["inquiry", "critique"]
usado_por: 5
fonte: "library/knowledge/methods/causes-diagram.md"
---
# causes-diagram

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/knowledge/methods/causes-diagram.md`.
> Não edite esta nota — edite a fonte e regenere.

**Método** `causes-diagram` · kind **technique** · modos: análise, crítica · [[metodo|o que é um método]]

> Decompõe um problema em sintomas e causas subjacentes de forma estruturada para separar causa de efeito e revelar lacunas de análise.

Fontes:

- Namahn e Yellow Window Service Design, Design Flanders (2012) Cause Diagram. In: Service design toolkit.

## Usado por (5)

| Agente | Para quê | Modos |
|---|---|---|
| [[arquiteto-de-dados-ia|Arquiteto de Dados e IA]] | Decompor falhas operacionais em sinais de dados que um modelo preditivo poderia antecipar | análise, crítica |
| [[avaliador-critico|Avaliador Crítico]] | Mapear causas raiz e cadeia causal quando a tarefa pede diagnóstico de por que algo falha | análise, crítica |
| [[cientista-de-sistemas-complexos|Cientista de Sistemas Complexos]] | Separar sintoma de causa subjacente e expor cadeias causais que não são lineares | análise, crítica |
| [[especialista-de-setor-telecom|Especialista de Setor Telecom]] | Decompor gargalos físicos em causas-raiz técnicas (energia, latência, espectro, topologia) antes de propor soluções | análise, crítica |
| [[gestora-de-risco-e-compliance|Gestora de Risco e Compliance]] | Separar o sintoma da causa subjacente de uma falha de controle, evitando mitigar o efeito errado | análise, crítica |

## Card

# Causes Diagram

## O que é
Um mapa estruturado que parte do problema central e desdobra, em camadas, os sintomas visíveis e as causas que os produzem. Diferencia causas (o porquê algo acontece) de sintomas (o que se vê como resultado), evitando soluções que atacam apenas a superfície. Funciona tanto para analisar um problema novo quanto para evidenciar lacunas numa análise existente.

## Quando usar
Em modo de **análise**, quando o problema é complexo ou multifatorial e a equipe corre o risco de focar no sintoma mais óbvio em vez da raiz. Útil também como teste de completude: preencher o diagrama força a explicitar o que ainda não se sabe.

## Como aplicar

1. **Ancore o problema central** no topo ou centro da folha — uma frase curta e específica.
2. **Liste os sintomas diretos**: o que se observa como consequência do problema? Inclua pessoas, sistemas, equipamentos, materiais e forças externas.
3. **Trace as causas** de cada sintoma: para cada sintoma, pergunte "por que isso acontece?" e registre as causas correspondentes.
4. **Expanda em profundidade**: para causas que parecem ainda ser sintomas de algo mais profundo, repita o passo 3 — busque ao menos dois níveis de "por quê".
5. **Revisão coletiva**: percorra cada item com o grupo e verifique:
   - O item é uma causa (razão) ou um sintoma (resultado)?
   - Está no nível correto de profundidade?
   - Há causas ausentes que o grupo ainda não explorou?
6. **Identifique as lacunas**: causas sem dados suficientes para confirmação são pontos de investigação — registre-as explicitamente.

## Armadilhas
- Misturar causas e sintomas: se um item pode ser descrito como "o que vemos acontecer", é sintoma; se responde ao "por quê isso acontece", é causa.
- Parar no primeiro nível de causa (a causa óbvia) sem aprofundar — o valor do diagrama está nas causas subjacentes e contribuintes.
- Trabalhar individualmente: o diagrama é projetado para discussão em grupo; divergências sobre onde posicionar um item costumam revelar premissas implícitas.
- Deixar o diagrama muito denso sem priorizar — ao final, destaque as causas com maior impacto potencial para não tratar tudo como igualmente urgente.
