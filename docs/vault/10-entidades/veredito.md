---
tipo: entidade
tags: [execucao, veredito, verificacao, v4]
aliases: [Veredito, Verdict, Selo da verificação, Verificado, Verificado com ressalvas, Reprovado na verificação]
data: 2026-11-02
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/orchestration/domain/deliverable/veredito.py
  - apps/api-ai-squad/app/modules/orchestration/domain/deliverable/reparo.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/deliverable/judge.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/deliverable/service.py
  - apps/web/src/features/aira-squad/components/readout-viz.tsx
  - apps/web/src/features/aira-squad/readout-modules/compartilhados.tsx
  - apps/api-ai-squad/docs/decisions.md (AD-25)
---

# Veredito

> [!abstract] Em uma frase
> O veredito é o resultado da [[verificacao]] final: aprovado, aprovado com ressalvas ou reprovado, sempre com a dimensão da rubrica e o item que não passou, e calculado por regra a partir do que o juiz apontou, nunca pela opinião dele.

## Para que serve

Um selo "aprovado" só vale se der para dizer por quê. O veredito existe para que a pessoa (e quem audita a sessão depois) saiba contra que critério o [[entregavel|entregável]] foi julgado, o que passou, o que não passou e com que gravidade. Se não dá para apontar qual regra foi violada, não houve verificação.

## Como funciona

### Três resultados, uma regra

| Veredito | Na tela | Quando |
|---|---|---|
| `pass` | **Verificado** | todas as dimensões ok e nenhum item apontado |
| `pass-com-ressalvas` | **Verificado com ressalvas** | alguma dimensão não está ok, ou há itens de severidade média ou baixa |
| `fail` | **Reprovado na verificação** | algum item de severidade alta, ou uma dimensão em falha (ou não avaliada) cuja severidade declarada na rubrica é alta |

A severidade de cada dimensão vem da coluna "Severidade se violada" da rubrica e é aplicada pelo código, não pelo juiz. Dimensão sem severidade declarada conta como alta. O julgamento livre do modelo fica guardado à parte, só como justificativa.

### O que o veredito carrega

| Parte | O que é | Quem escreve |
|---|---|---|
| Dimensões | cada critério da rubrica com status (ok, ressalva, falha, não avaliado), observação e severidade | o juiz (status e observação) e o código (severidade) |
| Itens | o que corrigir, com severidade e a citação do trecho que sustenta a acusação | o juiz |
| Afirmações | as afirmações-chave do entregável com o suporte (suportada, parcial, sem lastro) e a fonte | a ancoragem |
| Contadores | quantos itens altos, quantos vieram da ancoragem, quantos foram rebaixados, quantas amostras se perderam | o código |

### As regras que protegem o selo

- **Acusação sem citação que confira é rebaixada.** O entregável é obrigado a citar a origem; o juiz também. Um item alto cuja citação não aparece no material perde o poder de reprovar sozinho.
- **Corte de material conta.** Se o material que o juiz recebeu foi cortado por tamanho e há prova de que o corte escondeu a evidência, a acusação de "sem lastro" é rebaixada.
- **Amostra perdida aparece.** Com várias amostras, o veredito sai por maioria e o mais severo desempata; as que não chegaram ao voto ficam contadas, para "3 julgamentos" com um voto só não parecer consenso.
- **Juiz indisponível não vira aprovação.** Sem nenhuma amostra válida, o veredito sai "não disponível" e o selo não aparece.

## O que a pessoa vê na tela

No entregável, a seção **Verificação independente** mostra o selo, a rubrica dimensão a dimensão com um ponto de cor (verde ok, âmbar ressalva, vermelho falha) e a lista **O que corrigir** com as severidades **Alta**, **Média** e **Baixa**. Nos layouts que declaram a aba **Bastidores**, a seção mora nela. Reprovado depois do reparo, o entregável também sai com o aviso de degradação.

## Limites de hoje

| O quê | Estado |
|---|---|
| Veredito por regra, dimensões, itens, afirmações e contadores | ✅ |
| Rebaixamento de acusação sem citação e por corte | ✅ |
| Votação por maioria com várias amostras | 🟡 funciona, mas o número de amostras é do ambiente (default 1), não do squad |
| Veredito gravado como passo próprio | 🪦 do motor antigo (passo `verify`); na v4 ele vive dentro do passo do entregável |
| Veredito no motor `loop` | 🪦 não há verificação no `loop` |

## Relações

- [[verificacao]]: o processo que produz o veredito.
- [[chaves-da-verificacao]]: os campos do veredito e da configuração.
- [[entregavel]]: onde o veredito fica guardado e é mostrado.
- [[artefato-de-fase]]: onde a ancoragem procura o lastro.
- [[passo]]: o passo `DELIVERABLE` guarda o entregável com o veredito.

> [!example]- Para devs e agentes de IA
> - **Modelo** (`domain/deliverable/veredito.py`): `Verdict{veredito, dimensoes, itens, ok, veredito_llm, claims, grounding_ok, itens_rebaixados, citacoes_conferiveis, itens_alta, itens_alta_grounding, corpus_grounding_cortado, claims_rebaixadas_por_corte, amostras_perdidas, amostras_perdidas_motivo, amostras_relidas, vereditos_por_amostra, itens_por_amostra}`, com `VerdictDimension`, `VerdictItem`, `VerdictClaim`; `model_dump()` dá o mesmo dicionário do motor antigo.
> - **Regra**: `derive_verdict(dimensoes, itens, VERDICT_RULES, severidades)`; `VERDICT_RULES = {fail_dimension_statuses: {falha, não avaliado}, fail_item_severities: {alta}, ok_dimension_statuses: {ok}}`; `majority` desempata por `VERDICT_ORDER = (fail, pass-com-ressalvas, pass)`; severidade da rubrica por `LINHA_DE_RUBRICA_RE` / `severidade_das_dimensoes`.
> - **Proteções**: `rebaixa_acusacao_sem_lastro` (citação mínima `MIN_CITACAO`=12), `o_corte_escondeu` (`CORRIDA_MINIMA`=5), `consolida_amostras`, `verdict_indisponivel`.
> - **Onde fica**: `deliverable.data["verificacao"]` (contexto do template, `contexto_do_template(verificacao=...)`), dentro do `orch_artifact` do passo `DELIVERABLE`. Sai no frame `ended.data` e no detalhe da sessão.
> - **Front**: `components/readout-viz.tsx` (`VERDICT_BADGE`, `VerificationSection`), módulo `verificacao` em `readout-modules/compartilhados.tsx` (só aparece com `ok` e `veredito`).
