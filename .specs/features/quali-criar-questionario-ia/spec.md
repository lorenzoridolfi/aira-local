# Spec — Criar questionário via agente de IA a partir do objetivo da pesquisa

**Feature slug:** `quali-criar-questionario-ia`
**Escopo:** Large (frontend wizard + novo endpoint FastAPI + integração com agente de IA)
**Status:** Implementado (T1–T8) — pendente UAT manual (T9)

## Problem Statement

Hoje, na página `/quali/setup`, o último step (`ObjectivesStep`) coleta o **objetivo da
pesquisa** por grupo, mas o botão **"Criar questionário"** (`handleRun` em
`QualiResearchView.tsx`) **não chama nenhuma API**: ele apenas simula ~3s de processamento e
navega para `/quali/forms`, onde o questionário é **semeado a partir de mocks**
(`seedGroupQuestionnaire` / `MOCK_BLOCKS_BY_GROUP` via `useEnsureGroupQuestionnaire`).

Queremos que esse clique de fato **solicite a um agente de IA** (serviço quali FastAPI
`api-personas-sinteticas-quali`) a **geração de um questionário** a partir do objetivo
informado, retornando blocos/perguntas reais em vez do mock.

## Goals

- [ ] Ao clicar em "Criar questionário", o frontend chama um endpoint que gera o questionário
      via agente de IA usando o objetivo da pesquisa.
- [ ] O questionário gerado segue a estrutura da entidade `respostas_entrevista`
      (organização por `bloco` → `pergunta`), reutilizando o schema `RoteiroEstruturadoInput`
      já existente no serviço.
- [ ] O frontend passa a popular `review.questionnaireBlocks` com o resultado da API (não com
      o mock), mantendo o fluxo de navegação para `/quali/forms`.

## Decisões (gray areas resolvidas com o usuário)

- **Estrutura do questionário** → seguir a entidade `respostas_entrevista` da api-personas:
  organização por `bloco` + `pergunta`. Na prática, o output é um **roteiro estruturado**
  `{ blocos: [{ titulo_bloco, perguntas[] }] }` (schema `RoteiroEstruturadoInput`), que é
  exatamente o formato que alimenta o fluxo de entrevista v2 e mapeia 1:1 para as colunas
  `bloco`/`pergunta` de `respostas_entrevista`.
- **Onde fica o endpoint/agente** → **FastAPI `api-personas-sinteticas-quali`**, exposto via
  gateway sob `/personas/...`. Reusa `get_llm_provider` (OpenAI/Azure) + `CamadaPsicografica`.
- **Persistência** → **efêmero**. O endpoint apenas gera e retorna os blocos; o frontend
  guarda em `review.questionnaireBlocks` (sessionStorage), como hoje. **Sem nova tabela.**
- **Entrega** → **síncrona** (uma resposta JSON). O botão mostra loading via `useMutation` e
  navega ao concluir.

### Interpretação a confirmar na aprovação

- **Granularidade por grupo:** o wizard suporta múltiplos grupos, cada um com seu próprio
  objetivo (`review.groupObjectives[]`). A interpretação adotada é gerar **um questionário
  por grupo** — uma chamada por `groupObjective`, com os blocos resultantes marcados com
  `scope = groupId`. Isso preserva o modelo atual de `QuestionnaireBlock` por grupo e o
  comportamento de `/quali/forms`. (Se o desejado for um único questionário global a partir
  do primeiro objetivo, ajustamos no Execute.)

## Out of Scope

| Item | Razão |
| ---- | ----- |
| Persistir o questionário em banco (tabela `personas.questionarios`) | Decisão: efêmero |
| SSE streaming na geração | Decisão: síncrono |
| Alterar o fluxo de `/quali/forms` além de consumir os blocos da API | Mantém UX atual |
| Geração de respostas das personas (entrevista) | Já existe (`/entrevistas/...`) |
| Deletar mocks (`seed-group-questionnaire`, `MOCK_BLOCKS_BY_GROUP`) | Mantidos como fallback |

---

## User Stories

### P1: Gerar questionário por IA ao definir o objetivo ⭐ MVP

**User Story:** Como pesquisador, ao definir o objetivo da pesquisa e clicar em "Criar
questionário", quero que o sistema gere um questionário (blocos e perguntas) com um agente de
IA a partir desse objetivo, para não montar as perguntas manualmente nem depender de mock.

**Why P1:** É o core da feature — conecta o objetivo ao agente de IA e produz o questionário.

**Acceptance Criteria:**

1. WHEN o usuário preenche o(s) objetivo(s) e clica em "Criar questionário" THEN o sistema
   SHALL chamar `POST /personas/questionarios/gerar` (via gateway) para cada grupo, enviando
   o objetivo correspondente.
2. WHEN o endpoint recebe o objetivo THEN o serviço SHALL solicitar ao agente de IA
   (`CamadaPsicografica` + `get_llm_provider`) a geração de um roteiro estruturado validado
   contra `RoteiroEstruturadoInput` (`blocos[{ titulo_bloco, perguntas[] }]`).
3. WHEN o agente retorna o roteiro THEN o endpoint SHALL responder `200` com o roteiro no
   formato `{ blocos: [{ titulo_bloco, perguntas[] }] }`.
4. WHEN a resposta chega ao frontend THEN o sistema SHALL mapear cada bloco para
   `QuestionnaireBlock` (`titulo_bloco → label`, `perguntas → questions`, `scope = groupId`,
   `id` gerado) e popular `review.questionnaireBlocks`.
5. WHEN a geração conclui com sucesso THEN o sistema SHALL navegar para `/quali/forms`
   exibindo os blocos gerados pela IA (não os do mock).

**Independent Test:** Em `/quali/setup`, preencher um objetivo, clicar "Criar questionário",
ver o loading no botão, e em `/quali/forms` os blocos exibidos corresponderem ao retorno da
API (verificável via Network tab / log do FastAPI).

---

### P2: Feedback de carregamento e erro

**User Story:** Como pesquisador, quero ver que o questionário está sendo gerado e ser avisado
se algo falhar, para entender o estado e poder tentar de novo.

**Why P2:** Sem isso a IA "trava" a UI silenciosamente; importante, mas não bloqueia o MVP.

**Acceptance Criteria:**

1. WHILE a requisição está em andamento THEN o botão "Criar questionário" SHALL exibir estado
   de loading e ficar desabilitado (sem disparar chamadas duplicadas).
2. WHEN a geração falha (timeout/refusal/erro do LLM ou rede) THEN o sistema SHALL exibir um
   toast de erro (`useMutation.errorMessage`) e NÃO navegar para `/quali/forms`, mantendo os
   objetivos preenchidos.
3. WHEN o endpoint falha internamente THEN ele SHALL responder com status de erro
   (`4xx/5xx`) e mensagem, em vez de retornar roteiro vazio.

**Independent Test:** Forçar erro (LLM indisponível) e verificar toast + permanência no step
objectives com os dados preservados.

---

## Edge Cases

- WHEN algum `groupObjective.objetivo` está vazio THEN o botão "Criar questionário" SHALL
  permanecer desabilitado (regra `allFilled` já existente).
- WHEN o agente retorna roteiro inválido (sem blocos / bloco sem perguntas) THEN o
  `RoteiroEstruturadoInput`/`_llm_structured` SHALL rejeitar e o endpoint SHALL retornar erro
  (em vez de propagar dados inválidos) — com retry interno já provido por `_llm_structured`.
- WHEN existem múltiplos grupos THEN o sistema SHALL gerar/anexar blocos por grupo sem
  sobrescrever os de outros grupos (`scope = groupId`).
- WHEN o usuário clica novamente após sucesso THEN não deve duplicar blocos do mesmo grupo
  (idempotência por `scope`, alinhado ao comportamento de `useEnsureGroupQuestionnaire`).

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| QUEST-01 | P1: chamada ao endpoint ao clicar | Design | Pending |
| QUEST-02 | P1: endpoint pede ao agente de IA o roteiro | Design | Pending |
| QUEST-03 | P1: output no formato roteiro/`respostas_entrevista` | Design | Pending |
| QUEST-04 | P1: mapeamento para `QuestionnaireBlock` + review | Design | Pending |
| QUEST-05 | P1: navegação para `/quali/forms` com blocos da IA | Design | Pending |
| QUEST-06 | P2: loading + anti-duplo-clique no botão | Design | Pending |
| QUEST-07 | P2: tratamento de erro (toast, sem navegar) | Design | Pending |
| QUEST-08 | P2: validação de roteiro + erro do endpoint | Design | Pending |

**ID format:** `QUEST-NN`
**Status values:** Pending → In Design → In Tasks → Implementing → Verified
**Coverage:** 8 total, 0 mapeados a tasks (preenchido em tasks.md)

---

## Success Criteria

- [ ] Clicar "Criar questionário" gera o questionário via IA e os blocos exibidos em
      `/quali/forms` vêm da API (não do mock).
- [ ] O endpoint responde em formato roteiro estruturado (`blocos[{titulo_bloco, perguntas[]}]`),
      compatível com `respostas_entrevista`.
- [ ] Erro de geração mostra feedback e não avança o fluxo.
- [ ] Type-check/lint do `web` e testes do FastAPI passam.

## Arquivos afetados (preliminar)

**Backend (`apps/api-personas-sinteticas-quali`):**
- `schemas.py` — payload de entrada (`GerarQuestionarioPayload`); reusa `RoteiroEstruturadoInput` como saída.
- `services/questionario.py` (novo) — monta prompt + chama `CamadaPsicografica._llm_structured`.
- `routes/questionarios.py` (novo) — `POST /questionarios/gerar`.
- `main.py` — registra `questionarios.router` (antes de `personas.router`).
- `tests/` — teste do service/rota.

**Frontend (`apps/web`):**
- `src/features/quali-research/services/questionario-api.ts` (novo) — cliente `apiFetch`.
- `src/features/quali-research/hooks/use-criar-questionario.ts` (novo) — `useMutation`.
- `src/features/quali-research/QualiResearchView.tsx` — `handleRun` chama a API e popula `review.questionnaireBlocks`.
- `src/features/quali-research/steps/ObjectivesStep.tsx` — loading/disabled no botão.
</content>
</invoke>
