---
tipo: "metodo"
tags: ["acervo/metodo", "kind/rubric", "modo/verification"]
aliases: ["Entregável de comitê de crise"]
slug: "readout-crisis"
kind: "rubric"
modos: ["verification"]
usado_por: 1
fonte: "library/knowledge/methods/readout-crisis.md"
---
# Entregável de comitê de crise

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/knowledge/methods/readout-crisis.md`.
> Não edite esta nota — edite a fonte e regenere.

**Método** `readout-crisis` · kind **rubric** · modos: verificação · [[metodo|o que é um método]]

> Rubrica de qualidade do readout de comitê de crise / simulação de impactos: matriz com autoria preservada, mapa de impactos 5–8 itens classificáveis na grade horizonte × severidade, recomendação estratégica ancorada nos impactos de maior severidade.

Fontes:

- engine/session-recipes/crisis-committee.md
- engine/session-primitives/synthesis.md

## Usado por (1)

| Agente | Para quê | Modos |
|---|---|---|
| [[gestora-de-risco-e-compliance|Gestora de Risco e Compliance]] | Conferir se um mapa de impactos está completo, classificável (horizonte × severidade × probabilidade) e rastreável à deliberação quando a tarefa é verificar ou comunicar uma leitura de cenário | verificação |

Rubrica de verificação de: [[comite-de-crise-comportamento-do-consumidor|Comitê de Crise: Sentimento do Consumidor]], [[comite-de-crise-pensadores|Comitê de Crise: Visão Estratégica]], [[comite-de-crise-risco|Comitê de Crise: Cenários e Risco]], [[simulacao-de-impactos|Simulação de Impactos]]

## Card

# Rubrica — Readout de Comitê de Crise / Simulação de Impactos

<!-- Lida pelo verificador na primitiva independent-check. SOMA dimensões à rubrica canônica
     (piso: completude · consistência · diversidade de lentes · grounding · pontos cegos · acionabilidade);
     não a substitui. Critérios determinísticos: dois verificadores devem chegar ao mesmo veredito. -->

> **Divisão de trabalho com o motor:** as checagens CONTÁVEIS desta rubrica (nº de itens
> do mapa, nº de ações, enums da grade, rótulo de postura, campos de ação preenchidos)
> são verificadas deterministicamente pelo motor (`_mapa_integrity_defect`), que degrada
> a entrega sozinho quando violadas. Ao aplicá-las como verificador, não refaça
> contagens: reporte item de contagem SOMENTE se o número exato estiver explícito e fora
> da faixa. Seu foco é o que código não confere: especificidade ao cenário, ancoragem da
> postura nos impactos, rastreabilidade à deliberação, grounding e proporcionalidade.

## Dimensões adicionais deste domínio

| Dimensão | O que verificar | Severidade se violada |
| --- | --- | --- |
| Mapa de impactos completo | O mapa traz de 5 a 8 impactos priorizados, cada um com os seis campos preenchidos: área/dimensão afetada, descrição, horizonte temporal, severidade, probabilidade e ação/dependência requerida | alta |
| Enums classificáveis na grade | Todo impacto do mapa é classificável na grade: horizonte é exatamente um de imediato / curto prazo / medio-longo prazo; severidade e probabilidade são exatamente alta / media / baixa — nunca valor fora do enum, vazio ou "não disponível" | alta |
| Descrição específica ao cenário | Cada descrição de impacto tem 1–2 frases e nomeia um produto, processo ou segmento real afetado — não "a organização será impactada" nem generalidade que valeria para qualquer cenário | alta |
| Autoria das lentes preservada | A matriz de impacto tem uma linha por especialista do painel (todas as lentes do manifesto, sem fusão, omissão ou lente inventada), cada uma no formato Impacto / Efeito / Recomendação com listas de até 4 itens | alta |
| Mapa rastreável à deliberação | Cada impacto do mapa deriva do material de alguma lente da matriz de impacto — a priorização da síntese seleciona e consolida, nunca inventa impacto novo sem origem na deliberação | alta |
| Postura ancorada | A postura recomendada é exatamente uma de Proativa / Defensiva-Preventiva / Monitoramento, e a síntese executiva a justifica citando os impactos de MAIOR severidade do mapa — não um impacto menor nem argumento externo ao mapa | alta |
| Ações prioritárias completas | Há de 3 a 5 ações prioritárias, cada uma com ação concreta, responsável sugerido (área ou papel, nunca pessoa inventada), prazo e esforço exatamente um de Baixo / Médio / Alto | alta |
| Custo de inação específico | O custo de inação descreve o que acontece se nada for feito, específico ao cenário — não uma frase genérica de urgência. A quantificação é **CONDICIONAL** e a condição é a receita: número só quando a deliberação der base numérica (valor de multa, faixa de perda, % de churn, prazo regulatório), com a tag `[fonte:]`/`[premissa:]` de origem; **sem base nos registros, o contrato é descrever o MECANISMO concreto da perda, e isso está completo**. Cobrar quantificação de uma sessão que não a sustenta é erro do verificador, não defeito do entregável — o que reprova aqui é a frase genérica, nunca a ausência de número | média |
| Confiança declarada | O nível de confiança da recomendação é exatamente um de Alta / Média / Baixa | média |
| Reenquadramento presente e contido | O cenário reenquadrado aparece no readout em um parágrafo de no máximo 100 palavras, com a preocupação central declarada | média |
| Grounding rastreável por tag | Todo dado específico do readout (número, valor monetário, data, norma, prazo regulatório, métrica) carrega `[fonte: …]` ou `[premissa: …]` herdada dos registros — ver `grounding-protocol.md` | alta |
| Recomendação rastreável | As ações prioritárias e o custo de inação conectam-se a impactos ou recomendações que aparecem na matriz ou no mapa — nunca direção nova que a deliberação não sustenta | alta |
| Leitura transversal proporcional | A leitura transversal reporta só sinal real da deliberação (convergência entre lentes, divergência dura, ponto cego); não lista categorias vazias nem omite uma divergência genuína entre lentes | média |
| Vocabulário do dicionário ativo | A síntese executiva usa o dicionário de domínio da lente dominante do cenário (Regulatório & Risco, Voz do Cliente ou Financeiro & Capital), sem misturar dicionários na mesma frase | baixa |

## Sinais de reprovação automática (fail)
- O mapa de impactos tem menos de 5 ou mais de 8 itens, ou algum item sem horizonte/severidade/probabilidade classificáveis nos enums da grade.
- A matriz de impacto tem menos linhas que especialistas no painel (lente fundida ou omitida), ou uma lente que não existe no manifesto.
- A postura recomendada está fora do enum (Proativa / Defensiva-Preventiva / Monitoramento) ou não é sustentada por nenhum impacto de severidade alta do mapa quando o mapa os tem.
- Menos de 3 ou mais de 5 ações prioritárias, ou ação sem responsável, prazo ou esforço.
- Um impacto do mapa, uma ação prioritária ou o custo de inação traz informação que não existe em nenhuma lente da deliberação (invenção na síntese).
- Um dado específico (número, valor, data, norma, prazo regulatório) aparece sem `[fonte:]` nem `[premissa:]` rastreável aos registros.
- Falta o custo de inação, ou ele é evasivo ("pode haver perdas") sem ligação com o cenário.

## Sinais de aprovação
- Um decisor que só lê a postura, a síntese executiva e o mapa sabe em segundos onde o cenário aperta e o que fazer a seguir.
- A grade horizonte × severidade se preenche sem sobras: todo impacto cai numa célula, e os de severidade alta são exatamente os que a recomendação cita.
- As divergências entre lentes aparecem lado a lado na matriz sem suavização — a divergência é informação, não ruído.
