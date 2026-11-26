# Spec — Enriquecer o prompt de geração do questionário com a metodologia v2

**Feature slug:** `quali-questionario-prompt-metodologia`
**Escopo:** Medium (alteração de prompt em 1 service backend + atualização de testes; sem mudança de schema, rota, frontend ou fluxo)
**Status:** Implementado (prompt + testes verdes) — pendente UAT manual em `/quali/setup`
**Relacionada a:** `quali-criar-questionario-ia` (fluxo já implementado), `interview-responses-v2-flow`

## Problem Statement

Na página `/quali/setup`, o último step (`ObjectivesStep`) coleta o **objetivo da pesquisa** por
grupo e, ao clicar em **"Criar questionário"**, o frontend chama
`POST /personas/questionarios/gerar` que gera um roteiro estruturado via agente de IA
(`services/questionario.py`). **Isso já funciona.**

O problema é a **qualidade do roteiro gerado**: o prompt atual de `gerar_questionario` é
**genérico e raso** — apenas pede *"um roteiro com 3 a 6 blocos temáticos, cada bloco com 3 a 6
perguntas abertas"*, sem nenhuma diretriz metodológica de pesquisa qualitativa em profundidade.
A metodologia do projeto evoluiu (refletida no script `generate_interview_responses_v2.py` e nos
roteiros reais de referência como `perguntas_ML.json`): entrevistas qualitativas seguem um
**funil** (aquecimento/empatização → blocos temáticos centrais → bloco projetivo), usam
**linguagem leiga** (anti-jargão) e perguntas **abertas, não-indutoras**. O roteiro gerado hoje
não reflete esse rigor.

Queremos **enriquecer o prompt** de `gerar_questionario` para que o agente de IA produza um
roteiro alinhado à metodologia v2, **mantendo intacto** o schema de saída
(`RoteiroEstruturadoInput`), a rota, o contrato do frontend e o fluxo para `/quali/forms`.

## Goals

- [ ] O prompt (system + user) de `services/questionario.py` é reescrito para incorporar as
      diretrizes metodológicas de pesquisa qualitativa em profundidade (funil, linguagem leiga,
      perguntas não-indutoras, bloco projetivo), elevando a qualidade do roteiro gerado.
- [ ] A saída continua sendo `RoteiroEstruturadoInput { blocos: [{ titulo_bloco, perguntas[] }] }`
      — **zero** mudança de schema, rota ou contrato com o frontend.
- [ ] Os testes existentes (`test_questionario_service.py`) são atualizados para refletir o novo
      prompt e passam; nenhum teste de rota/schema quebra.

## Decisões (gray areas resolvidas com o usuário)

- **O que mudar** → Apenas o **prompt de geração do questionário** (`SYSTEM` + `_montar_user_prompt`
  em `services/questionario.py`). Confirmado pelo usuário: *"Enriquecer o PROMPT de geração"*.
- **De onde vem a metodologia** → Do espírito metodológico refletido em
  `generate_interview_responses_v2.py` **e** dos roteiros reais de referência
  (`metodologia_testes/perguntas_*.json`). ⚠️ **Ponto de atenção crítico:** o bloco
  `_REGRAS_INVARIANTES` do v2 governa a **persona respondendo** (oralidade, fillers, anti-IA) —
  **NÃO** são regras de geração de pergunta. O Execute deve **traduzir o espírito metodológico**
  para diretrizes de *elaboração de perguntas*, não copiar as regras de resposta.

## Out of Scope

| Item | Razão |
| ---- | ----- |
| Alterar o schema de saída (`RoteiroEstruturadoInput`) | Decisão: contrato estável; front não muda |
| Alterar a rota `/questionarios/gerar`, payload ou auth | Já implementados e corretos |
| Mudar o frontend (`ObjectivesStep`, `useCriarQuestionario`, `/quali/forms`) | Consome a mesma resposta |
| Gerar respostas das personas (entrevista v2) | Já existe (`/entrevistas/v2/...`); fora deste escopo |
| Persistir o questionário em banco | Mantém efêmero, como hoje |
| Trocar provider/modelo de LLM | Reusa `get_llm_provider` (OpenAI/Azure) |
| Tornar a geração SSE/streaming | Mantém síncrono |

---

## User Stories

### P1: Roteiro gerado segue metodologia qualitativa em profundidade ⭐ MVP

**User Story:** Como pesquisador, ao definir o objetivo e clicar em "Criar questionário", quero
que o roteiro gerado siga a metodologia de entrevista qualitativa em profundidade (estrutura de
funil, linguagem acessível, perguntas não-indutoras), para obter um roteiro pronto para uso real
em vez de uma lista genérica de perguntas.

**Why P1:** É o core da feature — a entrega é a qualidade do roteiro produzido pelo prompt.

**Acceptance Criteria:**

1. WHEN o service monta o prompt THEN o system prompt SHALL instruir o agente a atuar como
   especialista em pesquisa qualitativa em profundidade e a produzir um roteiro com **estrutura
   de funil**: bloco(s) de aquecimento/empatização → blocos temáticos centrais (derivados do
   objetivo) → bloco projetivo/de fechamento.
2. WHEN o service monta o prompt THEN ele SHALL instruir o agente a usar **linguagem leiga**
   (sem jargão corporativo/UX/acadêmico) e perguntas **abertas e não-indutoras** (sem embutir a
   resposta esperada nem oferecer alternativas como exemplos enviesados).
3. WHEN o objetivo é informado THEN os blocos temáticos centrais SHALL ser **derivados desse
   objetivo** (e do `grupo_nome`/`contexto` quando presentes), não genéricos.
4. WHEN o agente responde THEN a saída SHALL continuar validando contra `RoteiroEstruturadoInput`
   (`{ blocos: [{ titulo_bloco, perguntas[] }] }`) via `_llm_structured`, sem alteração de schema.
5. WHEN o LLM recusa/falha após retries THEN o comportamento SHALL permanecer o atual (exceção
   propagada → HTTP 502 na rota).

**Independent Test:** Chamar `gerar_questionario("Entender como ouvintes se relacionam com rádio",
"Ouvintes de rádio", None, provider=...)` (com LLM real ou mock que ecoa o prompt) e verificar que
(a) a saída valida como `RoteiroEstruturadoInput` e (b) o prompt passado a `_llm_structured` contém
as diretrizes metodológicas (funil, linguagem leiga, não-indutora).

---

## Edge Cases

- WHEN `grupo_nome` e `contexto` são ausentes THEN o prompt SHALL gerar o roteiro apenas a partir
  do objetivo, sem placeholders vazios nem seções órfãs (comportamento já coberto por teste).
- WHEN o objetivo é muito curto/vago THEN o agente ainda SHALL produzir um roteiro válido
  (mínimo de 1 bloco com ≥1 pergunta, conforme `min_length=1` do schema).
- WHEN o modelo configurado não suportar structured output THEN aplica-se o mesmo plano B já
  documentado na feature original (fallback `_llm_chat` + `model_validate`), **fora do escopo de
  alteração aqui** — apenas não regredir.

---

## Interpretações a confirmar na aprovação

1. **Bloco projetivo (estilo "Jogo de Palavras" / frases para completar):** os roteiros reais de
   referência terminam com um bloco projetivo de completar frases ("X era… / X é… / X deveria
   ser…"). Interpretação adotada: **instruir** o agente a incluir um bloco de fechamento
   projetivo **quando fizer sentido para o objetivo**, sem torná-lo obrigatório em 100% dos casos
   (evita forçar formato em pesquisas onde não cabe). Se você quiser **sempre** exigir esse bloco,
   ajustamos no Execute.
2. **Faixas de quantidade:** manter orientação de **3–6 blocos** e **3–6 perguntas por bloco**
   (como hoje) ou afrouxar para refletir roteiros reais mais longos (o `perguntas_ML.json` tem
   blocos com 8–10 perguntas)? Interpretação adotada: manter como **faixa-guia flexível** (ex.
   "tipicamente 4–7 blocos; cada bloco com perguntas suficientes para aprofundar o tema"),
   priorizando profundidade sobre um número rígido.
3. **Uso de `contexto`:** hoje os nomes de arquivo de contexto entram apenas como *hint* textual.
   Mantemos esse comportamento (não lemos o conteúdo dos arquivos nesta feature).

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| QPROMPT-01 | P1: Funil metodológico | Execute | Implemented |
| QPROMPT-02 | P1: Linguagem leiga + não-indutora | Execute | Implemented |
| QPROMPT-03 | P1: Blocos derivados do objetivo/grupo/contexto | Execute | Implemented |
| QPROMPT-04 | P1: Schema de saída inalterado | Execute | Verified (testes verdes) |
| QPROMPT-05 | P1: Erro do LLM → 502 (sem regressão) | Execute | Verified (testes verdes) |

**Coverage:** 5 requisitos, todos implementados; QPROMPT-04/05 verificados por teste automatizado.
Pendente: UAT manual com objetivo real em `/quali/setup` (QPROMPT-01/02/03 dependem de inspeção do roteiro gerado pelo LLM).

---

## Success Criteria

- [ ] Para um objetivo de exemplo, o roteiro gerado apresenta estrutura de funil (aquecimento →
      temas centrais → fechamento) e perguntas abertas/não-indutoras — avaliado em UAT manual.
- [ ] `RoteiroEstruturadoInput` continua validando a saída; nenhum teste de rota/schema quebra.
- [ ] `test_questionario_service.py` atualizado para o novo prompt e verde.
- [ ] Nenhuma mudança necessária no frontend nem no fluxo `/quali/forms`.

---

## Notas de implementação (referência rápida para o Execute)

- **Único arquivo de produção a alterar:** `apps/api-personas-sinteticas-quali/services/questionario.py`
  (constante `SYSTEM` e função `_montar_user_prompt`). `routes/questionarios.py`, `schemas.py` e o
  frontend **não mudam**.
- **Testes a atualizar:** `tests/test_questionario_service.py` — os asserts atuais checam a string
  literal `"3 a 6 blocos"`; revisar para as novas diretrizes. `test_questionario_route.py` e
  `test_questionario_schema.py` não devem precisar de mudança (mockam o service / validam schema).
- **Fontes metodológicas:** `metodologia_testes/generate_interview_responses_v2.py` (espírito,
  não as regras de resposta) e `metodologia_testes/perguntas_*.json` (exemplos de roteiros reais).
- **Não copiar `_REGRAS_INVARIANTES`** do v2 para o prompt de geração — são regras de *resposta*
  da persona, não de *elaboração de perguntas*.
</content>
</invoke>
