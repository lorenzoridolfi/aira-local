# Spec: Carregar apenas personas do grupo ativo em /personas/selection

**Feature:** personas-selection-grupo-ativo
**Rota:** `/personas/selection`
**Componentes:** `UsersView.tsx`, `ReviewAttributesView.tsx`
**Escopo:** Medium — propagação do UUID real do grupo + troca para fetch server-side
**Decisões:** escopo = só o grupo recém-gerado (single); abordagem = UUID real ponta a ponta (server-side)
**Supersedes:** `personas-selection-allocation/spec-filter-by-group.md` (Abordagem A daquele doc, agora viável)

---

## 1. Problema

A tela `/personas/selection` deve exibir **somente** as personas do grupo ativo (o grupo recém-gerado no fluxo de briefing). Hoje ela busca **todas** as personas do usuário (`GET /personas`) e filtra no cliente por um identificador frágil, o que faz personas de outros grupos aparecerem em cenários reais.

## 2. Causa raiz (confirmada no código)

| # | Ponto | Evidência | Efeito |
|---|-------|-----------|--------|
| C-01 | `review.groups[0].id` recebe o **nome** do grupo, não um UUID | `ReviewAttributesView.tsx:142-143` (`id: briefing.name`) | Identificador do grupo no front não é o UUID real |
| C-02 | O UUID real do grupo (`grupoResult.id`) é criado mas **não** é gravado em `review.groups[].id` | `ReviewAttributesView.tsx:231-246`, `280` | Front nunca tem o UUID em mãos para filtrar |
| C-03 | A tela busca **todas** as personas e filtra no cliente por `clusterId` (= **nome** legado) contra `groups[].id` (= nome) | `UsersView.tsx:43,46-52`; `db.py:133` (`"clusterId": grupo`) | Match por nome: colide com nomes repetidos, falha se `grupo` for nulo, e quebra se o id do grupo for um UUID |

O caminho correto **já existe** e está subutilizado: `usePersonas(grupoId)` chama `GET /personas/grupos/{grupoId}/personas`, que filtra server-side por `Persona.grupo_id == grupo_id` (`use-personas.ts:21-44`; `routes/personas.py:85-87`; `db.py:508-520`). As personas já são persistidas com o `grupo_id` UUID correto (`persona.py:324`). Falta apenas levar o UUID real ao front e usá-lo.

## 3. Objetivo

- [ ] Após a geração, `review.groups[0].id` passa a ser o UUID real do grupo (`grupoResult.id`).
- [ ] `/personas/selection` carrega personas via endpoint dedicado por `grupo_id`, exibindo apenas as do grupo ativo.
- [ ] Remover a dependência do filtro client-side por nome (frágil).

## 4. Out of Scope

| Item | Motivo |
|------|--------|
| Múltiplos grupos ativos / drag-and-drop entre grupos | Decisão: escopo é só o grupo recém-gerado (single). Código multi-grupo permanece, mas não é o alvo. |
| Mudanças no backend (endpoints/queries) | Endpoint dedicado e persistência de `grupo_id` já existem e estão corretos. |
| Persistência ao "Concluir" (bulk-grupo/bulk-delete) | Coberto por `personas-selection-allocation`. |
| Empty state / loading visual novos | Reusar o comportamento atual; só garantir que o vazio não vire "mostra todas". |

---

## 5. User Story

### P1: Ver apenas as personas do grupo ativo ⭐ MVP

**User Story:** Como usuário que acabou de gerar um grupo de personas, quero ver na tela de seleção **apenas** as personas daquele grupo, para não confundir com personas de outros grupos.

**Acceptance Criteria:**

1. WHEN a geração conclui e cria o grupo no backend THEN o sistema SHALL gravar o UUID real (`grupoResult.id`) em `review.groups[0].id` antes de navegar para `/personas/selection`.
2. WHEN `/personas/selection` monta com um grupo ativo THEN o sistema SHALL carregar as personas via `GET /personas/grupos/{grupoId}/personas` (filtro server-side por `grupo_id`).
3. WHEN as personas do grupo carregam THEN o sistema SHALL exibir **somente** essas personas, todas iniciando selecionadas (mantendo o comportamento atual de seleção).
4. WHEN não há grupo ativo resolvível (ex: sessão sem `groups`) THEN o sistema SHALL exibir estado vazio — e nunca cair no fallback de exibir todas as personas.

**Independent Test:** Gerar dois grupos com o **mesmo nome** em sequência; abrir a seleção do segundo e confirmar que aparecem apenas as personas do segundo grupo (com o filtro antigo por nome, apareceriam as dos dois).

---

## 6. Edge Cases

- WHEN `review.groups` está vazio THEN renderizar vazio (o guard `RequirePhase phase="personas"` já redireciona o acesso direto).
- WHEN `review.groups[0].id` ainda é um nome legado (sessionStorage antigo) THEN o endpoint dedicado retorna lista vazia (nenhuma persona tem `grupo_id == nome`) → estado vazio, sem vazar personas de outros grupos.
- WHEN o fetch por grupo falha THEN não exibir todas as personas como fallback.

---

## 7. Arquivos Impactados

| Arquivo | Mudança |
|---------|---------|
| `apps/web/src/features/review/ReviewAttributesView.tsx` | Após `criarGrupo`, substituir o id do primeiro grupo por `grupoResult.id` nos `groups`/`basePayload` usados no `setReview` final (fase `personas`). |
| `apps/web/src/features/users/UsersView.tsx` | Resolver `activeGroupId = review.groups[0]?.id` e chamar `usePersonas(activeGroupId)`; eliminar o filtro client-side por nome (passa a confiar no server) e ajustar inicialização de `users`/`selectedIds`/`groupUserMap`. |

---

## 8. Tarefas (inline — Medium)

### Task 1 — Propagar o UUID real do grupo ao ReviewContext
- **What:** Em `handleGenerate`, após `criarGrupo`, montar `nextGroups` com `groups[0].id = grupoResult.id` e usar esse array no `basePayload`/`setReview` da fase `personas` (linha ~280) e nas chamadas subsequentes.
- **Where:** `ReviewAttributesView.tsx` (`handleGenerate`, ~231-281).
- **Done when:** Ao navegar para `/personas/selection`, `review.groups[0].id` é o UUID retornado por `criarGrupo`.
- **Gate:** `npx tsc --noEmit` passa.
- **Traces:** PSGA-01.

### Task 2 — Carregar personas por grupo (server-side) em UsersView
- **What:** Derivar `activeGroupId = review?.groups?.[0]?.id` e chamar `usePersonas(activeGroupId)`. Remover o `relevantUsers` baseado em `clusterId`/nome; as personas retornadas já são exclusivas do grupo. Ajustar `users`, `selectedIds` e `groupUserMap` para usar essa lista diretamente.
- **Where:** `UsersView.tsx` (~43-91).
- **Depends on:** Task 1.
- **Done when:** A grid mostra apenas personas do grupo ativo; cenário de nomes repetidos não vaza personas do outro grupo.
- **Gate:** `npx tsc --noEmit` passa.
- **Traces:** PSGA-02, PSGA-03.

### Task 3 — Garantir vazio seguro (sem fallback "mostra todas")
- **What:** Confirmar que, sem grupo ativo ou com lista vazia, a tela não exibe todas as personas. Remover qualquer caminho que retorne `base`/todas como fallback.
- **Where:** `UsersView.tsx`.
- **Depends on:** Task 2.
- **Done when:** Sessão sem `groups` ou grupo sem personas → estado vazio.
- **Gate:** `npx tsc --noEmit` passa.
- **Traces:** PSGA-04.

---

## 9. Requirement Traceability

| Requirement ID | Story | Critério | Status |
| -------------- | ----- | -------- | ------ |
| PSGA-01 | P1 | AC-1 (gravar UUID real) | Implementado (código) — pend. UAT |
| PSGA-02 | P1 | AC-2 (fetch server-side por grupo) | Implementado (código) — pend. UAT |
| PSGA-03 | P1 | AC-3 (exibir só do grupo) | Implementado (código) — pend. UAT |
| PSGA-04 | P1 | AC-4 / edge (vazio seguro) | Implementado (código) — pend. UAT |

> Gate `npx tsc --noEmit`: **passou** (exit 0). Ajuste adicional não previsto: `handleConcluir` passou a usar `resolvedGroups[0].label` (nome) no `bulk-grupo` em vez de `.id` (agora UUID), pois o endpoint grava o campo legado `grupo` (nome) — evita corromper o nome. UAT manual pendente (requer backend/VPN).

---

## 10. Success Criteria

- [ ] Gerar grupo → `/personas/selection` mostra exatamente as N personas geradas.
- [ ] Dois grupos com nome igual → cada seleção mostra só o seu grupo.
- [ ] `GET /personas/grupos/{grupoId}/personas` é a fonte da listagem (verificável na aba Network).
- [ ] Nenhum cenário exibe todas as personas como fallback.
- [ ] `npx tsc --noEmit` passa.
