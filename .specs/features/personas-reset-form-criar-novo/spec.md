# Spec — Resetar estado do formulário ao "Criar novo" grupo de personas

**Status:** Aguardando aprovação (não iniciar Execute)
**Tamanho:** Medium (~2–3 arquivos)
**Origem:** Pedido do usuário — "na página /personas, ao clicar em 'Criar novo' e ser
direcionado para a página de criação de grupo, o objeto de estado deve ser resetado pelo
formulário de criação de grupo de personas".

## Problem Statement

Na página `/personas`, ao clicar em **Criar novo** o usuário é levado a `/personas/briefing`
(formulário de criação). Hoje o formulário aparece **pré-preenchido com os dados do último
grupo criado/editado/aberto na sessão**, em vez de vir em branco. O resultado é confuso e
pode gerar grupos com nome/tags/contexto herdados por engano.

## Causa raiz (confirmada no código)

- O estado global `review` vive no `ReviewProvider` (`providers/ReviewContext.tsx:164`),
  montado no topo do SPA (`App.tsx`), portanto **persiste entre navegações** durante toda a
  sessão.
- **Não existe nenhuma função de reset/clear** do `review`. A API do contexto só expõe
  `setReview(state: ReviewState)` (`ReviewContext.tsx:114`), que apenas sobrescreve por um
  objeto completo e **não aceita `null`**. Após qualquer criação/edição/abertura de cluster,
  `review` fica preenchido para sempre.
- Em `ReviewAttributesView.tsx`, no fluxo create-new (`startAt === "briefing"` ⇒
  `isEditFlow === false`, `ReviewAttributesView.tsx:51`), os inicializadores locais ainda
  leem o `review` residual:
  - `briefing` — condição `if (isEditFlow || review?.name)` (`:54`): como `review?.name`
    continua truthy, o form é semeado com nome/descrição/participantes/contexto/tags/audience
    do grupo anterior.
  - `groups` — `review?.groups?.length ? review.groups : []` (`:80`).
  - `objetivos` — `review?.objetivos || initialObjetivos || ""` (`:74`, const derivada).

Pontos de entrada do "Criar novo" (ambos navegam para `/personas/briefing` com
`state: { startAt: "briefing" }`):
- `HomePersonasView.tsx:130` (botão "Criar novo").
- `SyntheticUsersGrid.tsx:265` (`defaultCreateNew`, usado pelo `CreateNewCard`).

## Goals

- [ ] Ao iniciar uma **nova** criação de grupo, o formulário sempre abre **em branco**
      (nome, descrição, participantes=12, contexto, tags=[], audience=b2c, groups=[],
      objetivos vazio), independentemente do que havia em `review`.
- [ ] O **fluxo de edição** (abrir um grupo existente, `startAt !== "briefing"`) continua
      hidratando o formulário com os dados do grupo — **sem regressão**.
- [ ] Reset cobre **todos os pontos de entrada** do create-new (botão + card), inclusive
      acesso direto/reload em `/personas/briefing` no modo briefing.

## Out of Scope

| Item | Motivo |
| ---- | ------ |
| Persistência de rascunho (backend/sessionStorage) | Reset é justamente descartar rascunho residual; sem persistência nova |
| Fluxo de pesquisa quali (`/quali/*`) e demais callers de `setReview` | Não afetados; reset é disparado só no create-new de personas |
| Refatorar o modelo de estado (mover de Context p/ store) | Fora do escopo deste fix pontual |

---

## User Stories

### P1: Formulário em branco ao criar novo grupo ⭐ MVP

**User Story**: Como usuário de personas, quero que ao clicar em "Criar novo" o formulário
de criação venha vazio, para não criar um grupo com dados herdados do grupo anterior.

**Acceptance Criteria**:

1. WHEN o usuário clica em "Criar novo" em `/personas` (botão ou `CreateNewCard`) e chega em
   `/personas/briefing` THEN o formulário SHALL exibir todos os campos com valores default
   (name="", descricao="", participantes=12, contexto="", tags=[], audience="b2c"),
   `groups=[]` e `objetivos=""`, **mesmo que** já tenha havido uma criação/edição/abertura de
   grupo antes na mesma sessão.
2. WHEN o usuário recarrega/acessa diretamente `/personas/briefing` no modo briefing THEN o
   formulário SHALL vir igualmente em branco.
3. WHEN o usuário inicia um novo grupo THEN o estado global `review` residual SHALL ser
   descartado (não vazar para consumidores downstream desta tela).

**Independent Test**: criar/abrir um grupo, voltar para `/personas`, clicar "Criar novo" e
verificar que o formulário está vazio.

---

### P1: Edição de grupo preserva hidratação (sem regressão) ⭐ MVP

**User Story**: Como usuário, quero que abrir um grupo existente continue mostrando seus
dados no formulário, para poder editá-lo.

**Acceptance Criteria**:

1. WHEN o usuário abre um grupo existente (fluxo com `startAt !== "briefing"`,
   `isEditFlow === true`) THEN o formulário SHALL ser semeado com os dados do `review`
   (name, descrição, participantes, contexto, tags, audience, groups, objetivos) como hoje.
2. WHEN o usuário está em edição THEN o reset do create-new SHALL **não** ser disparado.

**Independent Test**: abrir um grupo existente e confirmar que os campos vêm preenchidos.

---

## Edge Cases

- WHEN `review` é `null` (sessão limpa) e o usuário clica "Criar novo" THEN o form SHALL abrir
  em branco (comportamento já correto — não pode regredir).
- WHEN há um `review` de pesquisa quali em curso e o usuário cria um grupo de personas THEN o
  reset SHALL limpar o `review` apenas no contexto deste fluxo de criação (aceito: o reset é
  global, mas o usuário está explicitamente iniciando um novo fluxo). *(Confirmar na aprovação
  — ver Pergunta em aberto.)*

---

## Requisitos de implementação (resumo técnico)

- **R1** — Adicionar `resetReview()` ao `ReviewContextValue` e ao provider
  (`ReviewContext.tsx`), que faz `setReviewInternal(null)`. (Alternativa: permitir
  `setReview(null)`; preferir `resetReview()` por clareza e por não alterar a assinatura
  existente.)
- **R2** — Em `ReviewAttributesView.tsx`, no create-new (`!isEditFlow`), os inicializadores
  locais **não** podem ler `review` residual:
  - `briefing` (`:54`): trocar `if (isEditFlow || review?.name)` por `if (isEditFlow)`.
  - `groups` (`:80`): semear `[]` quando `!isEditFlow`.
  - `objetivos` (`:74`): usar `initialObjetivos || ""` (sem `review?.objetivos`) quando
    `!isEditFlow`.
- **R3** — Disparar `resetReview()` no mount da página de criação quando
  `startAt === "briefing"` (cobre botão, card e acesso direto), via `useEffect`. R2 garante o
  form em branco na primeira render; R3 limpa o estado global para consumidores downstream.
- **R4** — App compila (typecheck), lint limpo e a suíte de testes passa. Ajustar/adicionar
  teste cobrindo: create-new abre vazio mesmo com `review` populado; edit-flow continua
  hidratando.

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| PRFC-01 | P1: Form em branco | Execute | Pending |
| PRFC-02 | P1: Form em branco | Execute | Pending |
| PRFC-03 | P1: Form em branco | Execute | Pending |
| PRFC-04 | P1: Edição sem regressão | Execute | Pending |

## Decisões (confirmadas com o usuário)

- **D1 — Escopo do reset:** **GLOBAL** (R1+R2+R3). Adicionar `resetReview()` ao `ReviewContext`
  e dispará-lo no mount do create-new, limpando também o `review` residual compartilhado.
  Aceito que descartar o rascunho anterior é o comportamento desejado ao iniciar um novo grupo.

## Success Criteria

- [ ] "Criar novo" sempre abre o formulário em branco (manual + teste automatizado).
- [ ] Edição de grupo existente segue hidratando (sem regressão).
- [ ] typecheck + lint + testes verdes.
