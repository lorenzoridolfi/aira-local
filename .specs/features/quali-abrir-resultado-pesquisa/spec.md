# Spec — Abrir o resultado real ao clicar numa pesquisa existente em `/quali`

**Feature slug:** `quali-abrir-resultado-pesquisa`
**Escopo:** Medium → Large (frontend `apps/web` apenas; backend `/resultados` já existe via
[`research-resultados-reais`](../research-resultados-reais/spec.md))
**App(s):** `apps/web` (React 19 + Vite, porta 5173)
**Status:** ✅ Implementada (2026-06-23) — 4/4 tasks concluídas, gate Build verde

> No domínio do produto, **"pesquisa quali" (frontend) ≡ "entrevista" (backend)**. Esta spec usa
> "pesquisa" na UX e "entrevista" no backend/API.

---

## Problem Statement

Na página **Pesquisas Quali** (`/quali` → `HomeQualiView`), ao clicar num card/linha de uma pesquisa
existente, o app navega para `/quali/research` (`ResearchView`), mas **exibe dados mock — nunca o
resultado real daquela pesquisa**.

Causa-raiz (auditada no código):

1. `ResearchView` já sabe carregar o resultado real: `useEntrevistaResultados(review?.entrevistaId)`
   (`ResearchView.tsx:115`) busca `GET /personas/entrevistas/{id}/resultados` **quando há
   `review.entrevistaId`**; sem ele, cai no **mock por grupo** (`data = realData ?? mockFallback`,
   `ResearchView.tsx:116`).
2. Os handlers de clique `openResult()` em `QualiCard` (`QualiCard.tsx:148-152`) e `QualiListItem`
   (`QualiCard.tsx:298-302`) chamam `buildReviewFromResearch(research.clusterId, review)` —
   função **mock-only** (`MOCK_PERSONA_GROUPS` / `RESEARCH_BY_CLUSTER`, `QualiCard.tsx:68-94`) que
   **nunca seta `entrevistaId`** e **retorna `null` quando não há `clusterId`**.
3. `entrevistaToQualiCard()` (`entrevistas-api.ts:46-53`) — que mapeia a entrevista real da API para
   o card — **não preenche `clusterId`**. Logo, para qualquer pesquisa real `research.clusterId ===
   undefined` → `buildReviewFromResearch(undefined)` → `null` → `setReview` **nem é chamado** → a
   navegação acontece com o `review` **stale/mock anterior**.

**Efeito:** o usuário abre a tela de resultado mas vê síntese/respostas mock (ou de outra pesquisa),
e não há sinal quando a pesquisa não tem resultado nenhum.

Queremos que **clicar numa pesquisa existente abra o resultado real daquela entrevista**, hidratando
o contexto a partir do detalhe real e, quando não houver resultados, mostrando um **estado vazio
explícito** em vez de mock.

---

## Goals

- [ ] Clicar num card/linha de pesquisa em `/quali` abre `/quali/research` carregando o resultado
      **real** da entrevista clicada (`GET /entrevistas/{id}/resultados`), nunca mock.
- [ ] Antes de navegar, hidratar o `ReviewContext` com o **detalhe real** da entrevista
      (`GET /entrevistas/{id}`): `name`, `groups` (grupo real), `questionnaireBlocks` (roteiro),
      `entrevistaId = id`, `phase: "interviews"`.
- [ ] Tratar **loading** (feedback no clique até a navegação/carregamento) e **erro** (toast, sem
      navegar para uma tela quebrada).
- [ ] Quando a entrevista existe mas **não tem resultados prontos**, exibir **estado vazio explícito**
      ("Esta pesquisa ainda não tem resultados disponíveis"), **sem** cair no mock.
- [ ] Preservar o isolamento multi-tenant existente (header `x-customer-id` para usuários MJV, via
      `currentTenantId`).
- [ ] Zero regressão: jornadas dev/mock **sem `entrevistaId`** continuam renderizando o mock por grupo;
      fluxos de Editar e Apagar do card permanecem intactos.

---

## Decisões (gray areas resolvidas com o usuário)

- **D1 — Hidratação no clique = detalhe completo (fetch).** Ao abrir o resultado, buscar
  `GET /entrevistas/{id}` e hidratar `name`/`groups`/`questionnaireBlocks` reais + `entrevistaId` +
  `phase:"interviews"`, com loading/erro. Consistente com o fluxo de **Editar**
  (`handleEditResearch`, `HomeQualiView.tsx`). Custo aceito: 1 request extra no clique.
  *(Alternativa rejeitada: hidratação mínima sem fetch — deixaria header/grupo/modal de perguntas
  genéricos.)*
- **D2 — Sem resultados = estado vazio explícito.** Quando a entrevista (com `entrevistaId`) não tem
  resultados prontos, a `ResearchView` mostra um empty state em vez do `mockFallback`. O fallback mock
  **permanece** apenas para o caso **sem `entrevistaId`** (jornadas dev/mock).

---

## Out of Scope

| Item | Motivo |
| --- | --- |
| Ligar a **lista de personas** da sidebar e o **dashboard "Dados da amostra"** a dados reais | Continuam mock por decisão herdada de [`research-resultados-reais`](../research-resultados-reais/spec.md); refactor próprio |
| `sintese_geral` (highlights/números/citações) e `citacoes`/`subtitulo` de bloco | Não existem no backend (mock-only); fora do escopo |
| Mudanças no backend `api-personas-sinteticas-quali` | `/resultados` e `/entrevistas/{id}` já existem e atendem; esta entrega é frontend-only |
| Disparar `/sintetizar` ao abrir um resultado existente | Síntese é gerada no fluxo de criação (v2); abrir resultado existente apenas lê o que houver |
| Paginação/scroll infinito de respostas | A página não pagina (decisão herdada) |

---

## User Stories

### P1: Abrir o resultado real da pesquisa clicada ⭐ MVP

**User Story:** Como usuário da `/quali`, quero que ao clicar numa pesquisa existente a tela
`/quali/research` abra o **resultado real** daquela pesquisa, para analisar a síntese e as respostas
verdadeiras em vez de dados de exemplo.

**Why P1:** É o core do pedido — hoje a tela abre com mock, tornando a feature enganosa.

**Acceptance Criteria:**

1. WHEN o usuário clica no card (`QualiCard`) ou na linha (`QualiListItem`) de uma pesquisa existente
   THEN o sistema SHALL buscar `GET /personas/entrevistas/{id}` e hidratar o `ReviewContext` com
   `name`, `groups` (grupo real), `questionnaireBlocks` (roteiro), `entrevistaId = id` e
   `phase: "interviews"`, e então navegar para `/quali/research`.
2. WHEN a `ResearchView` monta com `review.entrevistaId` definido THEN o sistema SHALL buscar
   `GET /personas/entrevistas/{id}/resultados` e renderizar **os dados reais** (síntese, blocos,
   respostas por persona), **sem** usar `mockFallback`.
3. WHEN há mais de uma pesquisa na lista THEN clicar em pesquisas diferentes SHALL abrir os resultados
   **correspondentes a cada `id`** (sem reaproveitar `review` stale de um clique anterior).
4. WHEN a requisição inclui um usuário MJV com `currentTenantId` THEN as chamadas SHALL enviar o header
   `x-customer-id` (tenant scoping preservado).

**Independent Test:** com 2 entrevistas reais no tenant, clicar na entrevista A → `/quali/research`
mostra nome/síntese/respostas de A; voltar e clicar em B → mostra os de B. Network mostra
`GET /entrevistas/{idA}` + `GET /entrevistas/{idA}/resultados` (e idem para B).

---

### P2: Feedback de loading e erro no clique

**User Story:** Como usuário, quero feedback enquanto a pesquisa abre e um aviso claro se falhar, para
não ficar perdido nem cair numa tela quebrada.

**Why P2:** O fetch extra (D1) introduz latência; sem feedback o clique parece "morto".

**Acceptance Criteria:**

1. WHEN o detalhe da pesquisa está sendo carregado após o clique THEN o sistema SHALL indicar progresso
   (ex.: estado de loading no item clicado e/ou skeleton ao entrar na `ResearchView`) e SHALL evitar
   disparar múltiplas aberturas concorrentes para o mesmo item.
2. WHEN `GET /entrevistas/{id}` falha (rede/404/permissão) THEN o sistema SHALL exibir um toast de erro
   ("Não foi possível abrir a pesquisa") e **permanecer na `/quali`** (não navegar).
3. WHEN `GET /resultados` falha já dentro da `ResearchView` THEN o sistema SHALL exibir estado de erro
   com ação de **retry** (reusar `refetch` de `useEntrevistaResultados`), **sem** silenciosamente
   mostrar mock.

**Independent Test:** simular 500 em `/entrevistas/{id}` → toast de erro, continua na lista. Simular
500 em `/resultados` → tela de erro com botão de retry; retry refaz a chamada.

---

### P3: Estado vazio quando a pesquisa não tem resultados

**User Story:** Como usuário, quero ver claramente que uma pesquisa ainda não tem resultados (ex.:
nunca disparada / sem síntese), para não confundir ausência de dado com dado de exemplo.

**Why P3:** Honestidade de UX; evita o mock mascarar pesquisas vazias. Depende de D2.

**Acceptance Criteria:**

1. WHEN a `ResearchView` carrega com `entrevistaId` e o resultado real não tem conteúdo
   (sem respostas) THEN o sistema SHALL exibir um **empty state** ("Esta pesquisa ainda não tem
   resultados disponíveis") em vez de `mockFallback`.
2. WHEN **não há** `entrevistaId` (jornada dev/mock) THEN o sistema SHALL manter o comportamento atual
   (renderizar mock por grupo) — sem regressão.

**Independent Test:** abrir uma entrevista recém-criada e nunca disparada → empty state, sem síntese
mock. Abrir a `/quali/research` numa jornada mock (sem `entrevistaId`) → mock continua aparecendo.

---

## Edge Cases

- WHEN o usuário clica rapidamente em dois cards diferentes THEN apenas a última abertura SHALL
  prevalecer (cancelar/ignorar a anterior; sem race de `review`).
- WHEN a entrevista foi apagada (soft-delete) entre o load da lista e o clique THEN `GET /entrevistas/{id}`
  retorna 404 e o sistema SHALL tratar como erro (toast) — ver P2.
- WHEN o `roteiro` é nulo/malformado THEN `questionnaireBlocks` SHALL degradar para `[]` (reusar
  `roteiroToBlocks`) sem quebrar a abertura.
- WHEN o resultado tem respostas mas **ainda sem síntese** THEN a aba de respostas SHALL renderizar
  normalmente e a aba de síntese SHALL mostrar seu próprio vazio (não é o empty state global de P3).
  *(Critério exato de "sem resultados" a fixar no Design — proposta: `stats.respostas === 0` /
  `personas.length === 0`.)*
- WHEN o clique acontece no menu de ações (⋮) ou em Editar/Apagar THEN o `stopPropagation` existente
  SHALL impedir a abertura do resultado (sem regressão nas ações do dropdown).

---

## Requirement Traceability

| Requirement ID | Story | Fase | Status |
| --- | --- | --- | --- |
| QRES-01 | P1: hidratar via detalhe real + `entrevistaId` no clique | Design | Pending |
| QRES-02 | P1: `ResearchView` renderiza resultado real (sem mock) com `entrevistaId` | Design | Pending |
| QRES-03 | P1: clicar em pesquisas diferentes abre o resultado de cada `id` (sem stale) | Design | Pending |
| QRES-04 | P1: tenant scoping (`x-customer-id`) preservado nas chamadas | Design | Pending |
| QRES-05 | P2: loading no clique + guarda contra aberturas concorrentes | Design | Pending |
| QRES-06 | P2: erro em `/entrevistas/{id}` → toast, permanece na `/quali` | Design | Pending |
| QRES-07 | P2: erro em `/resultados` → estado de erro com retry (sem mock) | Design | Pending |
| QRES-08 | P3: empty state quando entrevista sem resultados (com `entrevistaId`) | Design | Pending |
| QRES-09 | P3: sem `entrevistaId` → mantém mock (sem regressão) | Design | Pending |

**ID format:** `QRES-NN` · **Status:** Pending → In Design → In Tasks → Implementing → Verified
**Coverage:** 9 total, 0 mapeados a tasks ⚠️ (Tasks ainda não gerado)

---

## Componentes/arquivos prováveis (referência para o Design)

- `apps/web/src/features/research/components/QualiCard.tsx` — `openResult()` em `QualiCard` e
  `QualiListItem`; remover dependência de `buildReviewFromResearch` (mock) para abertura real; expor
  callback de abertura vindo do parent.
- `apps/web/src/features/synthetic-users/components/HomeQualiView.tsx` — novo handler
  `handleOpenResearch(id)` (espelha `handleEditResearch`: fetch detalhe → hidrata → navega), passado
  como prop.
- `apps/web/src/features/synthetic-users/components/SyntheticUsersGrid.tsx` — encaminhar a prop de
  abertura para `QualiCard`/`QualiListItem`.
- `apps/web/src/features/research/services/entrevistas-api.ts` — possível novo helper
  `hydrateReviewForResultados(dto)` (`phase:"interviews"` + `entrevistaId`), ou reuso de
  `hydrateReviewFromEntrevista` com override.
- `apps/web/src/features/research/ResearchView.tsx` — empty state (QRES-08) e estado de erro com retry
  (QRES-07); manter `mockFallback` só quando **sem** `entrevistaId`.

---

## Success Criteria

- [ ] Clicar em qualquer pesquisa real da `/quali` abre a `/quali/research` com a síntese/respostas
      **daquela** pesquisa (verificado via network: `GET /entrevistas/{id}` + `/resultados`).
- [ ] Pesquisa sem resultados mostra empty state explícito; nenhuma tela mostra mock quando há
      `entrevistaId`.
- [ ] Falhas de rede dão feedback (toast/erro+retry) e nunca deixam o usuário numa tela mock silenciosa.
- [ ] Jornadas dev/mock (sem `entrevistaId`) seguem funcionando; ações Editar/Apagar do card intactas.
