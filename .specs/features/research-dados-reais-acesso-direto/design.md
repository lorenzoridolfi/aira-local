# Design: `/quali/:id/research` com dados reais no acesso direto/reload

> Spec: `spec.md` (RAD-01..08). Tamanho: **Medium**, frontend-only (`apps/web`).
> Backend inalterado. Branch: `develop`.

## 1. Visão geral

A causa raiz é uniforme: o `ResearchView` deriva as entradas de UI de **mock +
contexto SSE** em vez do objeto `data` já resolvido (`entrevistaResultado ??
fetchedData ?? mockFallback`, `:152`). A correção é **mover todos os consumidores
para `data`**, preservando o fallback mock quando não há resultado real.

O padrão correto **já existe** no próprio arquivo: `dashboardUsers` (`:172-177`)
faz `data?.personas?.length ? data.personas.map(entrevistaPersonaToProfile) :
activeUsers`. O design **generaliza esse memo** e o aplica a todos os pontos que
hoje usam `activeUsers` (mock) ou `entrevistaResultado` (SSE-only).

```
data (entrevistaResultado ?? fetchedData ?? mockFallback)
 ├─ amostra.attributes ──▶ attributeChips ──▶ chipsByBlock ──▶ 3 blocos + gate hasChip
 └─ personas[] ──map──▶ researchUsers (PersonaProfile[]) ──▶ sidebar respostas
                                                          ├─▶ selectedUser/Index
                                                          ├─▶ RespostasView (header + match)
                                                          └─▶ export dropdowns
 (sem resultado real → fallbacks: MOCK_PERSONA_GROUPS / INITIAL_USERS)
```

## 2. Decisões de design

### D1 — `attributeChips` lê de `data` (RAD-01/02)
Trocar a fonte de `entrevistaResultado?.amostra` para `data?.amostra`. Como `data`
encadeia `fetchedData`, o caminho URL/reload passa a popular os chips. O fallback
`MOCK_PERSONA_GROUPS.find(activeClusterId)` permanece para quando não há `amostra`.

```ts
const attributeChips = useMemo<AttributeChip[]>(() => {
  if (data?.amostra?.attributes?.length) return data.amostra.attributes;
  if (!activeClusterId) return [];
  return MOCK_PERSONA_GROUPS.find((g) => g.id === activeClusterId)?.attributes ?? [];
}, [data, activeClusterId]);
```
Dependência muda de `[entrevistaResultado, activeClusterId]` → `[data, activeClusterId]`.

### D2 — Um único `researchUsers` para toda lista de personas (R1, RAD-05/07)
Generalizar `dashboardUsers` → `researchUsers` (mesmo cálculo) e **reusá-lo** em
todos os consumidores de persona-list. `activeUsers` (mock filtrado por grupo do
review) permanece **apenas como fallback interno** de `researchUsers`.

```ts
const researchUsers = useMemo<PersonaProfile[]>(() => {
  if (data?.personas?.length) return data.personas.map(entrevistaPersonaToProfile);
  return activeUsers;
}, [data, activeUsers]);
```

Consumidores a re-apontar de `activeUsers` → `researchUsers`:
- Auto-seleção + `selectedUser`/`selectedUserIndex` (`:240-246`)
- `ResearchSidebar activeUsers={...}` (`:315`) e o segundo sidebar/desktop (`:437`)
- `RespostasView user/userIndex` (`:445-446`) — passa a receber persona **real**
- `MobilePersonaSelector`/selector mobile (`:466`)
- `DemograficosBlock users={...}` (`:430`) — já era `dashboardUsers`; vira `researchUsers`

### D3 — Header do `RespostasView` fica coerente automaticamente (R3/R4, RAD-06)
Com D2, `selectedUser` passa a ser a persona **real** (mapeada por
`entrevistaPersonaToProfile`). Dentro do `RespostasView`, o match
`data.personas.find(p => p.nome.split(" ")[0] === user.nome.split(" ")[0])`
(`RespostasView.tsx:30`) casa exatamente (mesma origem) → header (nome, profissão,
idade, badges `:76-97`) e `generateAvatar` (`:76`, usa `user.sexo`/`user.idade`)
refletem a persona real. **Nenhuma mudança estrutural** no `RespostasView`; só muda
a origem da prop `user`. Verificar visualmente que campos sem origem no backend
(`estadoCivil`, `filhos`) degradam para vazio sem badge quebrado (já tratado:
`filhos > 0` gate `:93`; `estadoCivil` vazio renderiza badge vazio → **avaliar**
ocultar badge quando string vazia).

### D4 — Export/Send dropdowns usam `researchUsers` (R2, RAD-05)
`ResearchDownloadDropdown`/`ResearchSendToWorkspaceDropdown` (`:258/337/349`)
recebem `users={researchUsers}` para exportar a amostra/respostas reais.
**Risco controlado:** o export pode esperar campos ricos de `PersonaProfile`
(`narrativa`, `personalidade`) que `entrevistaPersonaToProfile` deixa vazios — a
verificação (T6) confirma que o export não quebra; se quebrar, restringe-se o
export a campos presentes (degrade), sem reintroduzir mock.

### D5 — Estados de carregamento/vazio inalterados (RAD-08)
Os guards `:275-300` (loading/erro/`isResultadoVazio`) já cobrem o caminho fetched
e impedem render com resultado vazio. Não mudam; apenas confirmar que, com
`researchUsers` vazio (sem personas reais e sem mock aplicável), a sidebar de
respostas não lista persona fantasma.

## 3. Contrato / tipos
Sem mudança de contrato. `EntrevistaResultado.amostra?: Amostra` e
`personas[].info` já tipados (`users/types.ts`; `entrevistas-api.ts:229-302`
mapeia `amostra`). `entrevistaPersonaToProfile` já existe (`:72-94`).

## 4. Arquivos impactados
- `apps/web/src/features/research/ResearchView.tsx` — D1, D2, D4, D5 (núcleo)
- `apps/web/src/features/research/components/RespostasView.tsx` — só se T3 decidir
  ocultar badges vazios (`estadoCivil`); senão inalterado
- Testes `vitest` em `apps/web/src/features/research/**` (novos casos fetched-path)

## 5. Estratégia de teste
- **Unit/component (vitest):** montar `ResearchView`/`ResearchDashboard` com
  `useEntrevistaResultados` stubado retornando `amostra`+`personas`, **sem**
  `entrevistaResultado` no contexto → asserts: chips nos 3 blocos, gráficos
  demográficos visíveis, sidebar lista personas reais, `RespostasView` header =
  persona real. Sem resultado real → mock. `isResultadoVazio` → estado vazio.
- **Gate:** `pnpm --filter web test` (vitest) + `typecheck` verdes.

## 6. Riscos residuais
- Export rico (D4) — mitigado por T6.
- `groupUsers` (`:181`) e outros usos de `INITIAL_USERS` que **não** alimentam
  respostas/dashboard permanecem mock (fora de escopo); confirmar que nenhum deles
  vaza para a UI real.
