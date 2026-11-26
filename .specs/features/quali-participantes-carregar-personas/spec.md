# Aba "Participantes" da pesquisa — carregar personas reais do grupo

> **Origem:** bug report — "Na página que contém o botão para iniciar a pesquisa, existe uma aba de
> participantes do grupo. Ali deveria carregar as personas geradas do grupo e não está ocorrendo."
> **Escopo:** Médio (bug de frontend, 1 componente principal; hook de fetch já existe).
> **App:** `apps/web` (React 19 SPA) · Feature: `features/forms`

## Problem Statement

A página de preparação da pesquisa (`QualiFormsView`, rota `/quali/forms`) tem a aba **Participantes**, que
deve listar as personas geradas para o grupo selecionado. Hoje a aba é alimentada por **dados mock**
(`MOCK_USERS` de `@/mocks`) filtrados por `clusterId === group.id`, e **nunca chama a API real** de personas.
Resultado: em qualquer ambiente sem aquele mock correspondente ao grupo atual, a aba aparece vazia
("Esta pesquisa ainda não tem participantes."), o contador de participantes fica `0` e o botão
**Iniciar pesquisa** fica desabilitado (a validação exige ≥1 participante).

O hook real já existe e está pronto — `usePersonas(grupoId)` em
`features/synthetic-users/hooks/use-personas.ts` — chamando `GET /personas` e filtrando por
`clusterId === grupoId`. A correção é trocar a fonte mock pelo hook real.

## Goals

- [ ] A aba **Participantes** carrega as personas reais do grupo atual via API (`GET /personas`), não mais mock.
- [ ] O contador da aba e a seleção (default: todas selecionadas) refletem as personas reais carregadas.
- [ ] A aba trata os estados de **carregando**, **erro** e **vazio** de forma explícita.
- [ ] Com personas reais carregadas e questionário não-vazio, o botão **Iniciar pesquisa** habilita normalmente.

## Out of Scope

| Item | Motivo |
|---|---|
| Alterar a aba **Questionário** (`QuestionnaireTabContent` / `useEnsureGroupQuestionnaire`) | Já consome dados reais; fora do bug reportado |
| Mudar o endpoint/contrato de `GET /personas` ou `/personas/grupos` no backend | O endpoint existe e funciona; o bug é só o frontend não consumi-lo |
| Persistir a seleção de participantes no `ReviewContext`/backend | Não solicitado; mantém comportamento atual (estado local) |
| Remover `MOCK_USERS` de outros consumidores | Esta spec só remove o uso em `QualiFormsView` |
| Suporte a múltiplos grupos simultâneos na pesquisa | A página opera sobre `review.groups[0]` (1 grupo); não muda aqui |

---

## Regras de Negócio

| Código | Regra |
|---|---|
| RN-QPP-001 | A lista de participantes da pesquisa é o conjunto de personas cujo `clusterId` é igual ao `id` do grupo atual (`review.groups[0].id`, com fallback `FALLBACK_GROUP`). |
| RN-QPP-002 | Por padrão, todas as personas carregadas iniciam **selecionadas** (comportamento atual preservado). |
| RN-QPP-003 | O botão **Iniciar pesquisa** só habilita quando há ≥1 participante selecionado **e** o questionário do grupo tem ≥1 pergunta. |

---

## User Stories

### P1: Carregar personas reais do grupo na aba Participantes ⭐ MVP

**User Story**: Como usuário preparando uma pesquisa qualitativa, quero ver na aba **Participantes** as
personas que foram realmente geradas para o grupo selecionado, para poder escolher quem participa e
iniciar a pesquisa.

**Why P1**: É o núcleo do bug — sem isso a aba fica vazia e o fluxo de iniciar pesquisa trava.

**Acceptance Criteria**:

1. WHEN a `QualiFormsView` monta com um grupo atual (`group.id`) THEN o sistema SHALL buscar as personas reais via `usePersonas(group.id)` (`GET /personas` filtrado por `clusterId === group.id`), **sem** usar `MOCK_USERS`.
2. WHEN a busca retorna personas THEN o sistema SHALL renderizar um card por persona (avatar, nome, profissão, `idade · classe`) e o contador da aba **Participantes** SHALL refletir a quantidade selecionada.
3. WHEN as personas reais carregam THEN o sistema SHALL inicializar a seleção com **todas** as personas selecionadas (RN-QPP-002), e o usuário SHALL poder alternar a seleção individual de cada card.
4. WHEN há ≥1 participante selecionado E o questionário do grupo tem ≥1 pergunta THEN o botão **Iniciar pesquisa** SHALL ficar habilitado.

**Independent Test**: abrir `/quali/forms` autenticado com um grupo que possua personas geradas → a aba
Participantes lista as personas reais desse grupo, todas pré-selecionadas, contador correto, e "Iniciar
pesquisa" habilitado (com questionário preenchido).

---

### P2: Estados de carregando, erro e vazio

**User Story**: Como usuário, quero feedback claro enquanto as personas carregam, se a busca falhar, ou se
o grupo não tiver personas, para não interpretar a tela como quebrada.

**Why P2**: O hook `useFetch` expõe `loading`/`error`; sem tratar, um fetch lento/falho reaparece como
"sem participantes" (o mesmo sintoma do bug original) e confunde o diagnóstico.

**Acceptance Criteria**:

1. WHEN a busca de personas está em andamento (`loading`) THEN a aba Participantes SHALL exibir um estado de carregamento (ex.: skeleton/spinner), **não** o empty state.
2. WHEN a busca falha (`error`) THEN a aba SHALL exibir uma mensagem de erro com ação de **tentar novamente** (usar `refetch` do hook).
3. WHEN a busca conclui com **zero** personas para o grupo THEN a aba SHALL exibir o empty state atual ("Esta pesquisa ainda não tem participantes." + botão "Adicionar em Personas" → `/personas/selection`).
4. WHEN `error` ou `loading` estiver ativo THEN o botão **Iniciar pesquisa** SHALL permanecer desabilitado (seleção = 0).

**Independent Test**: (a) simular latência → ver loading; (b) simular `GET /personas` 500 → ver erro + retry; (c) grupo sem personas → ver empty state.

---

## Edge Cases

- WHEN `review.groups` é indefinido/vazio THEN o sistema SHALL usar `FALLBACK_GROUP` (comportamento atual) e buscar personas por esse `id`.
- WHEN nenhuma persona tem `clusterId === group.id` (mapeamento grupo↔persona divergente) THEN a aba cai no empty state — **ver Risco RISK-1** sobre validar esse mapeamento.
- WHEN a seleção do usuário fica vazia após desmarcar todos THEN o botão **Iniciar pesquisa** SHALL desabilitar com tooltip "Selecione ao menos um participante." (comportamento atual preservado).
- WHEN as personas re-carregam (novo `group.id`) THEN a seleção SHALL ser reinicializada para "todas selecionadas" do novo conjunto (preserva o `useEffect` atual sobre `participants`).
- WHEN o token de auth ainda não está disponível THEN `useFetch` não dispara (guarda `!accessToken`) e a aba mostra loading até o token chegar.

---

## Riscos / Pontos a Validar no Execute

- **RISK-1 (mapeamento grupo↔persona) — ⚠️ CONFIRMADO QUEBRADO e RESOLVIDO (2026-06-25):** a premissa de que
  `review.groups[0].id` == `PersonaProfile.clusterId` estava **errada**. No backend, `GET /personas`
  (`_resumo_fields`, `db.py:130`) expõe `clusterId = Persona.grupo` (o **NOME** do grupo) e **não** expõe
  `grupo_id` (o **UUID**). Já `group.id` no front é o UUID (`GrupoPersona.id` via `buildReviewStateFromCluster`,
  `SyntheticUsersGrid.tsx:56`). Logo `p.clusterId === group.id` comparava NOME × UUID → nunca casava → aba vazia
  enquanto `GET /personas` trazia **todas** as personas. **Fix:** filtrar no servidor pelo endpoint existente
  `GET /personas/grupos/{grupo_id}/personas` (`routes/personas.py:85` → `db.py:482`, filtra por `Persona.grupo_id`),
  trocando a URL no `usePersonas(grupoId)`. Sem filtro client-side por id. Suposição validada: personas têm
  `grupo_id` populado (mesma coluna do JOIN de `listar_grupos` que monta `persona_ids`/contagem dos cards).

---

## Requirement Traceability

| ID | Requisito | Story | Componente | Status |
|---|---|---|---|---|
| QPP-01 | Buscar personas reais via `usePersonas(group.id)` (remover `MOCK_USERS`) | P1.1 | `features/forms/QualiFormsView.tsx:50` | ✅ Verified (teste) |
| QPP-09 | Filtrar por grupo no SERVIDOR (`GET /personas/grupos/{id}/personas`) em vez de filtro client-side por `clusterId` (que comparava NOME × UUID) | RISK-1 | `features/synthetic-users/hooks/use-personas.ts:21` | ✅ Verified (`use-personas.test.ts`) |
| QPP-02 | Renderizar cards + contador a partir das personas reais | P1.2 | `QualiFormsView.tsx` (grid) | ✅ Verified (teste) |
| QPP-03 | Seleção default "todas" + toggle individual sobre conjunto real | P1.3, RN-QPP-002 | `QualiFormsView.tsx` (`selectedParticipants` + `useEffect`) | ✅ Implementado (preserva `useEffect` sobre `participants`) |
| QPP-04 | Habilitar "Iniciar pesquisa" com seleção real + questionário | P1.4, RN-QPP-003 | `QualiFormsView.tsx` (`validation`) | ✅ Implementado (lógica inalterada, agora sobre dados reais) |
| QPP-05 | Estado de carregamento | P2.1 | `QualiFormsView.tsx` (`participants-loading`) | ✅ Verified (teste) |
| QPP-06 | Estado de erro + retry (`refetch`) | P2.2 | `QualiFormsView.tsx` | ✅ Verified (teste) |
| QPP-07 | Empty state preservado para zero personas | P2.3 | `QualiFormsView.tsx` | ✅ Verified (teste) |
| QPP-08 | Validar mapeamento `group.id` ↔ `clusterId` (RISK-1) | Edge/RISK-1 | `buildReviewStateFromCluster` (`SyntheticUsersGrid.tsx:51-57`) | ❌ Reaberto/corrigido (2026-06-25) — premissa estava ERRADA: `clusterId` = NOME do grupo, `group.id` = UUID. Substituído por QPP-09 (filtro no servidor por `grupo_id`). |

**Coverage:** 8 requisitos, todos implementados; 5 cobertos por teste automatizado (`QualiFormsView.test.tsx`). 0 não mapeados.

---

## Reuso (já existe — não recriar)

- `usePersonas(grupoId)` — `features/synthetic-users/hooks/use-personas.ts:21` (fetch + filtro por `clusterId`, retorna `{ personas, loading, error, refetch }`).
- `useFetch` — `features/admin/hooks/use-fetch.ts` (auth via `accessToken`, guarda de race, `invalidateKey`).
- `PersonaProfile` — `features/users/types.ts:16` (campos usados pelo card: `id, clusterId, nome, idade, sexo, classe, profissao`).
- Grid de cards, empty state, validação e CTA — já presentes em `QualiFormsView.tsx:162-202` (só trocar a fonte de `participants`).

## Success Criteria

- [x] Em ambiente real, a aba Participantes de `/quali/forms` lista as personas geradas do grupo (zero dependência de `MOCK_USERS`).
- [x] Contador e seleção corretos; "Iniciar pesquisa" habilita com questionário preenchido.
- [x] Loading/erro/vazio distinguíveis (o "vazio" só aparece após fetch concluído com 0 resultados).
- [x] `import { MOCK_USERS ... }` removido de `QualiFormsView.tsx` (sem `// @mock` residual nesse arquivo).
