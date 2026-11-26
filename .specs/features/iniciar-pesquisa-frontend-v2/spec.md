# Iniciar Pesquisa (frontend) — wiring do botão ao endpoint v2 (SSE)

**Status:** ✅ Implementada (2026-06-19) — P1+P2 entregues na branch `feature/iniciar-pesquisa-frontend-v2`. P3 **deferida**.

> ⚠️ **Atualização (2026-06-19):** o transporte do front migrou de **FormData/multipart** para **corpo JSON**
> (`{ nome, questionario, persona_ids }`) — `roteiroToFile`/FormData removidos. Ver feature
> [`entrevista-v2-json-body`](../entrevista-v2-json-body/spec.md). O fluxo SSE e a captura do `entrevista_id` permanecem.
**Tamanho:** Large (front multi-componente: service SSE-multipart + mapper + hook + ReviewContext + wiring)
**Origem:** Pedido do usuário — "Na página `/quali/forms` o botão *Iniciar pesquisa* deve requisitar o endpoint `/personas/entrevistas/v2/iniciar` (api-personas)."

> **Backend já pronto** (feature [`iniciar-entrevista-v2-blocos`](../iniciar-entrevista-v2-blocos/spec.md), status ✅ Done):
> `POST /personas/entrevistas/v2/iniciar` é **multipart** (`arquivo` UploadFile + `nome` + `persona_ids` CSV)
> e responde via **SSE** (`text/event-stream`) com eventos `iniciada` → `progress`×N → `done` (ou `error`),
> retornando **HTTP 422** real antes de abrir o stream quando o roteiro é inválido/vazio.
> Esta feature é **somente frontend**.

## Problem Statement

Hoje, em `apps/web/src/features/forms/QualiFormsView.tsx:98-103`, o clique em **Iniciar pesquisa**
(`handleStartResearch`) **não chama nenhuma API**: ele apenas muda a `phase` da review para
`"interviews"` e dispara `startProcessing(...)` — um **timer simulado de 3s** — antes de navegar para
`/quali/research`. Nenhuma entrevista é de fato criada; o progresso exibido é falso; e os resultados
mostrados em `ResearchView` são mock.

O backend v2 já existe e processa as personas de verdade, streamando progresso real. Falta conectar o
botão a ele: montar o roteiro estruturado a partir do questionário, enviar as personas selecionadas,
consumir o stream SSE para refletir progresso real e capturar o `entrevista_id` da entrevista criada.

## Goals

- [ ] Ao clicar em **Iniciar pesquisa**, chamar `POST /personas/entrevistas/v2/iniciar` com o roteiro
      estruturado do grupo, o `nome` da pesquisa e os `persona_ids` selecionados (multipart).
- [ ] Substituir o timer simulado (`startProcessing`) pelo progresso **dirigido por evento** já existente
      (`beginProcessing`/`updateProcessing`/`endProcessing`), refletindo o progresso real do SSE.
- [ ] Capturar o `entrevista_id` do evento `iniciada` e armazená-lo no `ReviewContext` para que a tela
      de resultados possa referenciar a entrevista correta.
- [ ] Tratar erros (HTTP 422, falha de rede, desconexão) sem travar a UI: encerrar o loading e
      sinalizar o erro ao usuário (toast), permanecendo em `/quali/forms`.
- [ ] Reusar os padrões existentes: gerador SSE de `personas-sse.ts`, tipo `RoteiroEstruturado`,
      e os controles de processing por evento do `ReviewContext`.

## Out of Scope

| Item | Motivo |
|---|---|
| Qualquer alteração no backend api-personas | Endpoint v2 já está pronto e testado (feature `iniciar-entrevista-v2-blocos`) |
| Persistir rascunho/roteiro no servidor antes de iniciar | Roteiro já vem do fluxo quali em memória; envio acontece no clique |
| Modo edição de entrevista existente (`editingEntrevistaId`) | v2 sempre **cria** nova entrevista; comportamento de re-rodar/editar fica fora desta entrega |
| Upload de arquivo PDF/TXT pelo usuário neste botão | O roteiro é o questionário estruturado já montado; o caminho legado do endpoint não é exercido aqui |
| Seleção de `provider`/LLM | Resolvido no backend (`Depends(get_llm_provider)`) |

---

## User Stories

### P1: Iniciar a pesquisa de verdade com progresso real ⭐ MVP

**User Story**: Como pesquisador no `/quali/forms`, quero que ao clicar em **Iniciar pesquisa** a
entrevista seja realmente criada e processada no backend, vendo o progresso real avançar persona a
persona, para confiar que a pesquisa está rodando.

**Why P1**: É o núcleo do pedido — sem isso o botão continua falso. Entrega a vertical completa
(montar payload → chamar endpoint → consumir SSE → navegar).

**Acceptance Criteria**:

1. WHEN o usuário clica em **Iniciar pesquisa** com a validação `ok` (≥1 participante e questionário não vazio) THEN o sistema SHALL enviar `POST /personas/entrevistas/v2/iniciar` como **multipart/form-data** contendo: `arquivo` = o roteiro estruturado serializado como JSON (`{blocos:[{titulo_bloco, perguntas:[...]}]}`) num arquivo `.json`; `nome` = nome da pesquisa; `persona_ids` = CSV dos participantes selecionados.
2. WHEN o roteiro multipart é montado THEN o sistema SHALL incluir **apenas** os blocos do grupo ativo (`scope === group.id`), mapeando cada `QuestionnaireBlock.label`→`titulo_bloco` e `QuestionnaireBlock.questions`→`perguntas`, preservando a ordem.
3. WHEN a requisição é disparada THEN o sistema SHALL ligar o loading via `beginProcessing("interviews")` (sem o timer simulado de `startProcessing`).
4. WHEN o evento SSE `iniciada` chega THEN o sistema SHALL armazenar o `entrevista_id` recebido no `ReviewContext` (campo dedicado de entrevista criada).
5. WHEN cada evento SSE `progress` chega THEN o sistema SHALL chamar `updateProcessing(pct, meta)` refletindo `current/total/pct` (e nome da persona quando presente).
6. WHEN o evento SSE `done` chega THEN o sistema SHALL chamar `endProcessing()` e navegar para `/quali/research`.
7. WHEN a chamada é autenticada THEN o sistema SHALL enviar o `Authorization: Bearer <token>` (igual ao padrão de `personas-sse.ts`), **sem** forçar `Content-Type` (o browser define o boundary multipart).

**Independent Test**: com participantes e questionário válidos, clicar em **Iniciar pesquisa**; observar (a) uma requisição multipart real para `/personas/entrevistas/v2/iniciar`; (b) o `entrevista_id` capturado; (c) a barra de progresso avançando conforme os eventos `progress`; (d) navegação a `/quali/research` ao receber `done`.

---

### P2: Tratamento de erros e estados de borda

**User Story**: Como usuário, quando algo falha ao iniciar a pesquisa, quero ser avisado e permanecer
na tela para tentar de novo, em vez de ver um progresso travado ou uma navegação para resultados vazios.

**Why P2**: Robustez. O endpoint pode responder 422 (roteiro inválido) ou a conexão pode cair.

**Acceptance Criteria**:

1. WHEN o endpoint responde **HTTP 422** (antes do stream) OU a requisição falha (rede/5xx) THEN o sistema SHALL chamar `endProcessing()`, exibir um toast de erro e **não** navegar (permanece em `/quali/forms`).
2. WHEN um evento SSE `error` é emitido (ex.: nenhuma persona) THEN o sistema SHALL encerrar o loading e exibir o toast de erro com a mensagem retornada.
3. WHEN o usuário clica **Iniciar pesquisa** enquanto uma execução já está em curso THEN o sistema SHALL evitar disparo duplicado (botão desabilitado/guard de `isProcessing`).
4. WHEN o componente é desmontado/navegado no meio do stream THEN o sistema SHALL abortar o fetch (`AbortController`) sem vazar o reader.

**Independent Test**: (a) forçar 422 enviando questionário vazio (já barrado pela validação — simular via mock de roteiro inválido) → toast + sem navegação; (b) derrubar a rede no meio → loading encerra com toast; (c) clicar duas vezes rápido → uma só requisição.

---

### P3: Resultados reais por `entrevista_id` — ⛔ DEFERIDA (feature futura)

> **Decisão (2026-06-19):** deferida. Esta entrega faz P1+P2 e apenas **captura/armazena** o
> `entrevista_id` (P1.4). O rewire da `ResearchView` para consumir resultados reais vira feature dedicada.
>
> ✅ **Implementada (2026-06-19)** pela feature [`research-resultados-reais`](../research-resultados-reais/spec.md):
> no `done`, dispara `/sintetizar`, e a `ResearchView` carrega `GET /resultados` (reformatado) por `entrevistaId`.

**User Story**: Como usuário, ao terminar de iniciar a pesquisa, quero que `/quali/research` mostre os
resultados **desta** entrevista (não dados mock), usando o `entrevista_id` capturado.

**Why P3**: Honra a intenção "amarrar ao `entrevista_id`", mas a `ResearchView` é hoje **inteiramente
mockada** (`RESULTADOS_POR_CLUSTER`) e não busca `/personas/entrevistas/{id}/resultados`. Rewire da view
para consumir resultados reais é uma peça substancial — provavelmente uma feature própria.

**Acceptance Criteria**:

1. WHEN `/quali/research` abre com um `entrevista_id` no `ReviewContext` THEN o sistema SHALL buscar os resultados reais dessa entrevista (`GET /personas/entrevistas/{id}/resultados`) e renderizá-los no lugar do mock.
2. WHEN não há `entrevista_id` (ex.: acesso direto à rota) THEN o sistema SHALL manter o comportamento atual (mock/estado existente) sem quebrar.

**Nota de escopo**: recomenda-se **deferir P3** para uma feature dedicada de carregamento de resultados,
mantendo nesta entrega apenas a **captura/armazenamento** do `entrevista_id` (P1.4). Confirmar na aprovação.

---

## Edge Cases

- WHEN `persona_ids` selecionados = todos do grupo THEN enviar todos os ids no CSV (o backend também aceita CSV vazio = todas, mas aqui enviamos a seleção explícita).
- WHEN o `nome` da pesquisa não está definido no review THEN usar um fallback (ex.: `group.label` ou `"Pesquisa sem nome"`, default do backend).
- WHEN o roteiro do grupo tem blocos mas alguma pergunta é string vazia THEN o backend já descarta em branco; o front pode enviar como está (sem pré-filtragem obrigatória).
- WHEN o stream encerra sem evento `done` (conexão cortada após alguns `progress`) THEN encerrar o loading; o `entrevista_id` já capturado permanece (entrevista é persistida no backend e consultável depois).
- WHEN há mais de um grupo em `review.groups` THEN esta entrega usa apenas o grupo ativo (`review.groups[0]`), consistente com a validação/contagem atual da tela.

---

## Requirement Traceability

| Requirement ID | Story | Fase | Status |
| -------------- | ----- | ---- | ------ |
| IPF-01 | P1: monta multipart (roteiro/nome/persona_ids) | Design | Pending |
| IPF-02 | P1: mapeia blocks do grupo → `{blocos}` | Design | Pending |
| IPF-03 | P1: service SSE-multipart (`streamSSE` + FormData) | Design | Pending |
| IPF-04 | P1: `beginProcessing` substitui timer | Design | Pending |
| IPF-05 | P1: captura+armazena `entrevista_id` no ReviewContext | Design | Pending |
| IPF-06 | P1: `updateProcessing` por evento `progress` | Design | Pending |
| IPF-07 | P1: `endProcessing`+navegar no `done` | Design | Pending |
| IPF-08 | P1: auth Bearer, sem Content-Type forçado | Design | Pending |
| IPF-09 | P2: erro 422/rede → toast + sem navegação | Design | Pending |
| IPF-10 | P2: evento `error` → encerra + toast | Design | Pending |
| IPF-11 | P2: guard contra disparo duplicado | Design | Pending |
| IPF-12 | P2: `AbortController` ao desmontar | Design | Pending |
| IPF-13 | P3: ResearchView busca resultados reais por id | - | ⛔ Deferida |

**ID format:** `IPF-NN`. **Status values:** Pending → In Design → In Tasks → Implementing → Verified.
**Coverage:** 13 total, 0 mapped to tasks (Design/Tasks pendentes).

---

## Success Criteria

- [ ] O clique gera uma requisição multipart real para `/personas/entrevistas/v2/iniciar` (verificável na aba Network).
- [ ] A barra de progresso reflete os eventos `progress` reais e só conclui no `done`.
- [ ] O `entrevista_id` da entrevista criada fica disponível no estado do app.
- [ ] Erros (422/rede/`error`) encerram o loading e avisam o usuário sem navegar.
- [ ] Typecheck, lint e suíte de testes (Vitest + Testing Library) verdes; sem regressão em `QualiFormsView`.

---

## Referências `arquivo:linha`

- Botão + handler atual: `apps/web/src/features/forms/QualiFormsView.tsx:98-103,116-124,229-237`
- Padrão SSE (a estender p/ multipart): `apps/web/src/features/synthetic-users/services/personas-sse.ts:37-100`
- Processing por evento: `apps/web/src/providers/ReviewContext.tsx:113-121,207-...`
- Tipo `RoteiroEstruturado`/`RoteiroBloco`: `apps/web/src/features/quali-research/services/questionario-api.ts:10-17`
- Converter DTO→blocks (inverso do que precisamos): `apps/web/src/features/research/services/entrevistas-api.ts:176-195`
- Tipo `QuestionnaireBlock` (`id,label,questions,scope`): `apps/web/src/mocks/ouvintes-questionnaire-mock-data.ts:7`
- Endpoint backend v2: `apps/api-personas-sinteticas-quali/routes/entrevistas.py:30-55`
- Resultados hoje mockados: `apps/web/src/features/research/ResearchView.tsx:28-40,103-105`
</content>
</invoke>
