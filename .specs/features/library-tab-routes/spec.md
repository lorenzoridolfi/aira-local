# Spec — Rotas de path para as abas da biblioteca do Squads

**Escopo:** Médio · **Status:** implementada (não commitada) · **Data:** 2026-07-22

## Problema

As abas da biblioteca do Squads (`/canvas/library`) só carregam via query:
`/canvas/library?tab=squads`, `?tab=profiles`, `?tab=activity`. Queremos rotas
de path, como já foi feito no settings (`/settings/usage`, `/settings/plans`…):

- `/canvas/library?tab=squads` → `/canvas/library/squads`
- `/canvas/library?tab=profiles` → `/canvas/library/profiles`
- `/canvas/library?tab=activity` → `/canvas/library/sessions`

Além disso, a aba **`activity`** passa a se chamar **`sessions`** (o id; o rótulo
já é "Sessões"). O path novo é `/canvas/library/sessions`.

## Decisões (do usuário / convenção das migrações do settings)

- **D1 — Renomear id:** a aba `activity` vira `sessions` no código (type,
  `LIBRARY_TABS`, chamadas). Rótulo "Sessões" e ícone `History` inalterados.
- **D2 — URL antiga redireciona (replace):** `?tab=squads|profiles` → o path
  equivalente; `?tab=activity` → `/canvas/library/sessions` (mapeia o id antigo).
- **D3 — Escopo:** só a biblioteca. Nada do settings é tocado.

## Requisitos

- **R1** — `/canvas/library/squads`, `/canvas/library/profiles` e
  `/canvas/library/sessions` renderizam as respectivas abas (idênticas às atuais).
- **R2** — `/canvas/library` (sem segmento) segue na home/overview (sem aba).
- **R3** — `/canvas/library?tab=squads` redireciona (replace) para
  `/canvas/library/squads`; idem `profiles`; `?tab=activity` →
  `/canvas/library/sessions`.
- **R4** — Sidebar (aside) e overview trocam de aba navegando para o path novo.
  Voltar para a home (`onHome`) navega para `/canvas/library`.
- **R5** — Segmento inválido (`/canvas/library/foo`) cai na home/overview, sem
  quebrar (mesma tolerância do `?tab=` inválido de hoje).
- **R6** — O item "Biblioteca" do AppSidebarMVP continua destacado nas sub-rotas
  (`isActive` já faz prefix-match — sem mudança, apenas verificar).
- **R7** — Nenhuma regressão no CRUD de times/experts nem nas sub-abas de Perfis.

## Arquitetura da mudança

Espelha o settings, porém proporcional (3 abas, todas promovidas a path; sem
hook dedicado — a lógica é curta e fica inline no `LibraryView`, como o `setTab`
já estava).

1. **`apps/web/src/App.tsx`** — três rotas novas irmãs de `canvas/library`, todas
   no mesmo `LibraryView` (a aba sai do pathname, não de `useParams`):
   ```tsx
   <Route path="canvas/library" element={<LibraryView />} />
   <Route path="canvas/library/squads" element={<LibraryView />} />
   <Route path="canvas/library/profiles" element={<LibraryView />} />
   <Route path="canvas/library/sessions" element={<LibraryView />} />
   ```

2. **`library/LibraryAside.tsx`** — `LibraryTab`: `"activity"` → `"sessions"`;
   entrada de `LIBRARY_TABS` idem (id `sessions`, label "Sessões", ícone History).

3. **`LibraryView.tsx`**:
   - `activeTab` derivado do último segmento do `pathname` (base `/canvas/library`)
     via `isLibraryTab`; sem segmento (ou inválido) = `null` (home).
   - `setTab(tab)` → `navigate('/canvas/library/${tab}')`.
   - `goHome()` → `navigate('/canvas/library')` + limpa seleção.
   - efeito de **redirect legacy**: se há `?tab=` e não estamos num path de aba,
     mapeia `activity→sessions` e `navigate(path, { replace: true })`.
   - `LibraryOverview onSessions={() => setTab("sessions")}`.

4. **Testes** (`LibraryView.test.tsx`): `renderLibrary` passa a usar
   `initialEntries={['/canvas/library/${tab}']}`. Um caso novo cobre o redirect
   legacy `?tab=activity` → `/canvas/library/sessions` (R3 + D1).

`isActive("/canvas/library")` no AppSidebarMVP já é prefix-match (linha 91) →
R6 sai de graça. Não há builder literal de `?tab=` no código (só nos testes).

## Verificação

- `tsc --noEmit` limpo em `apps/web`.
- `vitest` de `features/aira-squad` verde (LibraryView + AiSquadSessions.reopen).
- Manual: sidebar/overview abrem os 3 paths; colar `/canvas/library?tab=activity`
  redireciona para `/canvas/library/sessions`; segmento inválido cai na home;
  item "Biblioteca" segue destacado nas sub-rotas.
