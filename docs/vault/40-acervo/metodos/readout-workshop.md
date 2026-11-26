---
tipo: "metodo"
tags: ["acervo/metodo", "kind/rubric", "modo/verification"]
aliases: ["Entregável de workshop de ideação"]
slug: "readout-workshop"
kind: "rubric"
modos: ["verification"]
usado_por: 1
fonte: "library/knowledge/methods/readout-workshop.md"
---
# Entregável de workshop de ideação

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/knowledge/methods/readout-workshop.md`.
> Não edite esta nota — edite a fonte e regenere.

**Método** `readout-workshop` · kind **rubric** · modos: verificação · [[metodo|o que é um método]]

> Rubrica de qualidade do readout de um workshop de ideação: recomendação + próxima ação obrigatórias, resumo do processo proporcional ao que a sessão revelou, decisão rastreável.

Fontes:

- engine/session-primitives/synthesis.md

## Usado por (1)

| Agente | Para quê | Modos |
|---|---|---|
| [[especialista-de-viabilidade|Especialista de Viabilidade]] | Estruturar a apresentação de resultados de um teste quando a tarefa é comunicar achados | verificação |

Rubrica de verificação de: [[innovation-crew-v3|Sprint de conceito]], [[opportunity-committee|Comitê de Oportunidades]]

## Card

# Rubrica — Readout de Workshop de Ideação

<!-- Lida pelo verificador na primitiva independent-check. SOMA dimensões à rubrica canônica
     (piso: completude · consistência · diversidade de lentes · grounding · pontos cegos · acionabilidade);
     não a substitui. Critérios determinísticos: dois verificadores devem chegar ao mesmo veredito. -->

## Dimensões adicionais deste domínio

| Dimensão | O que verificar | Severidade se violada |
| --- | --- | --- |
| Recomendação + próxima ação presentes | O readout contém, explícitas: recomendação clara com racional · uma única próxima ação concreta | alta |
| Recomendação não-evasiva | A recomendação é direta (não "depende"); nomeia um conceito vencedor com racional | alta |
| Decisão rastreável | A escolha conecta-se à matriz de decisão (critérios-guia) e aponta divergências entre score e julgamento, quando houver | alta |
| Resumo do processo proporcional | O resumo do processo cobre o que a sessão realmente revelou (convergência, divergência, ponto cego — o que existir no texto da fase); não lista categorias vazias nem omite um sinal real que apareceu na crítica por pares. **Esta dimensão avalia os bastidores e a matriz, NUNCA a recomendação**: a recomendação descreve o conceito escolhido, não o que cada lente achou dele, e cobrar lá a presença das lentes produz uma chamada nominal ("Pela lente do X…") que troca a explicação por uma lista de opiniões — inclusive lente vazia, que esta mesma dimensão proíbe | média |
| Pontos cegos incorporados | Quando a crítica por pares gerou pontos cegos, eles aparecem e influenciam recomendação ou plano — não ficam decorativos | média |
| Ação acionável | A "primeira ação" é uma só, concreta, com responsável sugerido (papel ou área) e recursos que a organização JÁ tem. **O contrato tem exatamente esses três campos. PRAZO e NÍVEL DE INVESTIMENTO não fazem parte dele e NÃO devem ser cobrados**: a receita proíbe inventá-los em letra ("NÃO invente número, limiar, percentual, prazo nem nível de investimento em lugar nenhum"), porque a sessão não produz base para nenhum deles. Ação sem prazo está completa; cobrar prazo aqui é erro do verificador, não defeito do entregável | alta |
| Plano de teste com critério | O plano de protótipo declara hipótese central + critério de sucesso definido antes do teste. **"Definido" tem passos explícitos, e são estes três**: (1) uma métrica observável, (2) a referência contra a qual comparar, (3) a direção que prova a tese. Os três presentes = ok. **Meta numérica NÃO faz parte da definição e NÃO deve ser cobrada**: a sessão não produz base para limiar, e número inventado é pior que critério sem número — a receita proíbe inventá-lo em letra. Cobrar meta aqui é erro do verificador, não defeito do entregável. **A proibição vale para o limiar sob QUALQUER nome** — "critério ex ante", "regra de go/no-go", "uplift mínimo", "teto de", "meta objetiva", "critério fechado", "em termos quantitativos": todos pedem o mesmo número que a receita proíbe, e trocar o rótulo não os torna cobráveis. Medido em `7ce3ab000new`: o verificador cobrou "uplift" alegando que o brief exigia, e o termo não aparecia em nenhum dos 7 artefatos da sessão | média |
| Vocabulário do domínio | O readout usa os termos do domínio do time (do manifesto), não jargão genérico | baixa |
| Rastreabilidade dos trilhos | O readout aponta de onde vem o que afirma: as fases/trilhos que sustentam a decisão aparecem nomeados no próprio texto. **Julgue SÓ pelo entregável que você recebeu** — você não tem a pasta `artifacts/` e não deve supor o conteúdo dela. A conferência afirmação × artefato é feita por outro passo do motor (grounding), com os registros em mãos; não a duplique aqui nem registre "não avaliado" por não ter os artefatos | média |
| Grounding rastreável por tag | Todo dado específico do readout (número, valor, data, norma, valuation, lucro, base de clientes, métrica de player) carrega `[fonte: …]` ou `[premissa: …]`, herdada do transcript — ver `grounding-protocol.md` | alta |
| Completude e canonicidade das lentes | A matriz de priorização usa o conjunto completo de lentes canônicas da receita (nem a mais, nem a menos, sem renomear), todas com o mesmo peso | alta |
| Justificativa por célula presente | A matriz do readout traz o racional por lente (célula), não só as notas — herdado do contrato de `converge-decision-matrix.md` | alta |
| Coerência entre ranking e mapa de impacto/esforço | Se o conceito recomendado não está no quadrante que a recomendação afirma (ex.: alto impacto/baixo esforço), o racional da divergência aparece explicitamente — nunca uma contradição silenciosa entre texto e gráfico | média |
| Score normalizado e recomputável | O `score`/`total` de cada conceito está numa escala fixa (ex.: `/100`) e é recomputável a partir das células exibidas pela fórmula declarada da matriz — nunca a soma bruta apresentada como se já fosse normalizada | alta |
| Brief presente | O readout tem uma seção de Brief/contrato da sessão com o desafio, o que está em jogo e as restrições críticas da fase 0 — não pode começar direto na recomendação | alta |
| Premissas e riscos técnicos herdados | As premissas críticas declaradas por qualquer agente e o risco técnico/operacional por conceito (quando levantados nas fases anteriores) aparecem no readout — não somem entre o refinamento e a síntese | média |

## Sinais de reprovação automática (fail)
- Falta a recomendação ou a próxima ação; ou a recomendação é evasiva ("depende", "ambos têm mérito").
- A crítica por pares gerou uma divergência ou ponto cego genuíno e ele não aparece em nenhum lugar do readout (resumo do processo omitido quando havia sinal real a reportar).
- A "próxima ação" é uma lista de dez itens em vez de uma única ação concreta.
- A recomendação contradiz a matriz de decisão sem o racional explícito do julgamento que a sobrepõe.
- Informação nova no readout que não existe em nenhum artefato `.md` da sessão. **Este sinal NÃO é seu**: quem o avalia é o passo de grounding, que recebe os registros; você julga só o entregável. Não reprove por não ter os artefatos — a cláusula "quando fornecida ao verificador" descrevia um caminho que nunca existiu, e o efeito era o juiz ou registrar "não avaliado" (que reprova) ou inventar o que a pasta diria.
- Um dado específico (número, valor, data, norma, métrica de player) aparece sem `[fonte:]` nem `[premissa:]` rastreável ao transcript.
- A matriz de priorização usa um conjunto de lentes diferente do canônico da receita (a mais, a menos, ou renomeado).
- O score/total apresentado não é recomputável pela fórmula de normalização da matriz (ex.: soma bruta exibida como se já fosse `/100`).
- Falta a seção de Brief/contrato da sessão, ou ela está vazia quando a fase 0 gerou desafio, o que está em jogo e restrições.

## O que NÃO é defeito (falsos positivos medidos, não hipotéticos)

<!-- Semeado com apontamentos REAIS do juiz, colhidos das 74 sessões gravadas
     (.tasks/juiz/02-MEDICAO). 9% das acusações do gate cobravam exatamente o que
     a receita proíbe inventar — não é o modelo falhando, é a rubrica e a receita
     pedindo coisas opostas. Exemplo com falso positivo real é a recomendação
     padrão para rubrica ambígua; hipotético não ensina. -->

Não aponte nenhum destes. Eles são o entregável CUMPRINDO a receita:

- **Critério de sucesso sem meta numérica.** ("Fechar o critério com metas
  numéricas ex ante, uplift mínimo, teto de revogação.") A sessão não produz base
  para limiar. Métrica + referência + direção é critério completo.
- **Ausência de prazo, orçamento ou nível de investimento** em qualquer campo.
  A receita os proíbe pelo mesmo motivo.
- **Score ou sizing sem número quando os registros não trazem um.**
  ("Preencher o campo score com valores numéricos.") Campo sem fonte fica null
  por contrato; inventar é que seria defeito.
- **Custo de inação sem quantificação** quando o cenário não deu base.

E, transversal a tudo: **NUNCA afirme que o briefing, o desafio ou os registros
EXIGEM algo sem citar o trecho onde isso está escrito.** Se você não encontra o
trecho, a exigência não existe — não a invente para sustentar um apontamento.
(Medido em `7ce3ab000new`: o juiz cobrou "uplift mínimo, teto de revogação e
limite de bloqueio" alegando que "o próprio brief exigia"; nenhum dos três
aparece em qualquer um dos 7 artefatos da sessão.)

## Como classificar a severidade de um item

`alta` não é ênfase, é um teste. Responda a pergunta:

> **Um leitor tomaria uma decisão ERRADA por causa disso?**

- **Sim** → `alta`. Um item `alta` sozinho reprova o entregável inteiro; use
  quando o defeito engana quem decide.
- **Não, mas piora a leitura ou a confiança** → `media`.
- **Cosmético, de forma ou de padronização** → `baixa`.

<!-- Medido nas 74 sessões: 30% de TODAS as acusações saíam como `alta`, e em 14%
     das sessões um único item alta decidiu o veredito sozinho. Ou quase tudo era
     grave, ou a palavra não estava definida. -->

## Sinais de aprovação
- Um leitor que só lê o veredito do topo sabe o que decidir e o que fazer segunda de manhã.
- As divergências aparecem com os dois lados, sem suavização, servindo ao cliente da síntese mesmo quando incômodas.
- Os pontos cegos da crítica estão visivelmente refletidos na recomendação ou no plano.
