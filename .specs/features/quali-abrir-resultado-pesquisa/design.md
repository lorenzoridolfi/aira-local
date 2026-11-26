# Design — Abrir o resultado real ao clicar numa pesquisa existente em `/quali`

**Spec:** `.specs/features/quali-abrir-resultado-pesquisa/spec.md`
**Status:** Draft
**Escopo:** Frontend `apps/web` apenas (React 19 + Vite). Backend inalterado.

---

## Architecture Overview

O fluxo de leitura de resultado real **já existe** ponta-a-ponta dentro da `ResearchView`
(`useEntrevistaResultados(review.entrevistaId)` → `GET /resultados` → render). O elo quebrado é o
**clique na listagem**, que hidrata o `ReviewContext` por **mock** e **nunca seta `entrevistaId`**.

A correção: o clique passa a (1) buscar o **detalhe real** da entrevista, (2) hidratar o review com
`entrevistaId` + `phase:"interviews"` + nome/grupo/roteiro reais, (3) navegar. A `ResearchView` então
já carrega o resultado real (reusando o que existe) e ganha um **empty state** para entrevistas sem
resultados.

```mermaid
graph TD
    Click["Clique no QualiCard / QualiListItem"] --> Open["onOpen(id) — isOpening local"]
    Open --> HV["HomeQualiView.handleOpenResearch(id)"]
    HV --> Detail["fetchEntrevista(id) — GET /entrevistas/{id}"]
    Detail -->|ok| Hyd["setReview(hydrateReviewForResultados(dto))<br/>entrevistaId + phase:interviews + grupo/roteiro"]
    Hyd --> Nav["navigate('/quali/research')"]
    Detail -->|erro/404| Toast["toast erro — permanece em /quali"]
    Nav --> RV["ResearchView monta com review.entrevistaId"]
    RV --> Hook["useEntrevistaResultados(entrevistaId)"]
    Hook --> Res["GET /entrevistas/{id}/resultados"]
    Res -->|loading| Skel["Skeleton (já existe)"]
    Res -->|erro| Retry["Erro + retry (já existe)"]
    Res -->|vazio| Empty["Empty state (NOVO — QRES-08)"]
    Res -->|com dados| Render["Render síntese/respostas reais"]
```

---

## Code Reuse Analysis

### Componentes/funções existentes a aproveitar

| Componente / função | Local | Como usar |
| --- | --- | --- |
| `useEntrevistaResultados(entrevistaId)` | `features/research/hooks/use-entrevista-resultados.ts` | Já busca `/resultados` e expõe `data/loading/error/refetch`. **Sem alteração.** |
| Loading (skeleton) + erro+retry | `ResearchView.tsx` (blocos guardados por `review?.entrevistaId`) | **Já implementam QRES-07 e o loading do `/resultados`.** Reuso direto. |
| `fetchEntrevista(id, token, customerId)` | `features/research/services/entrevistas-api.ts:97` | Buscar o detalhe no clique (mesma usada por `handleEditResearch`). |
| `roteiroToBlocks(roteiro, scope)` | `entrevistas-api.ts` | Reusar dentro do novo `hydrateReviewForResultados`. |
| `hydrateReviewFromEntrevista(dto)` | `entrevistas-api.ts` | **Modelo** para o novo helper (variar `phase` e `entrevistaId`). |
| `handleEditResearch(id)` | `HomeQualiView.tsx` | **Modelo** para o novo `handleOpenResearch(id)` (fetch → hydrate → navigate → toast erro). |
| Padrão `isDeleting` (estado local + try/finally) | `QualiCard.tsx` (`handleConfirmDelete`) | **Modelo** para `isOpening` local no card/linha (feedback do clique sem prop drilling). |
| `setReview(state)` | `providers/ReviewContext.tsx` | Substitui o review inteiro → evita stale entre cliques (QRES-03). |

### Integration Points

| Sistema | Integração |
| --- | --- |
| `GET /personas/entrevistas/{id}` | Já existe; tenant-scoped via `x-customer-id` (`tenantHeaders`). |
| `GET /personas/entrevistas/{id}/resultados` | Já existe (feature `research-resultados-reais`); consumido pelo hook. |
| `ReviewContext` | `entrevistaId` + `phase:"interviews"` setados na hidratação. |

---

## Components

### 1. `entrevistas-api.ts` — novo helper `hydrateReviewForResultados`

- **Purpose:** Montar um `ReviewState` voltado para **leitura de resultado** a partir do detalhe da
  entrevista (difere de `hydrateReviewFromEntrevista`, que abre o **wizard** em modo edição).
- **Location:** `apps/web/src/features/research/services/entrevistas-api.ts`
- **Interface:**
  ```ts
  export function hydrateReviewForResultados(dto: EntrevistaDetalheDTO): ReviewState
  ```
- **Comportamento:**
  ```ts
  const grupo = dto.grupo?.trim();
  const scope = grupo || "global";
  return {
    name: dto.nome,
    descricao: "",
    objetivos: "",
    participantes: dto.total_personas ?? 0,
    groups: grupo ? [{ id: grupo, label: grupo }] : [],
    questionnaireBlocks: roteiroToBlocks(dto.roteiro, scope),
    phase: "interviews",     // ← difere do edit (audience)
    entrevistaId: dto.id,    // ← difere do edit (editingEntrevistaId)
  };
  ```
- **Dependencies:** `EntrevistaDetalheDTO`, `ReviewState`, `roteiroToBlocks`.
- **Reuses:** `roteiroToBlocks` + a mesma estrutura de `hydrateReviewFromEntrevista`.
- **Cobre:** QRES-01.

### 2. `HomeQualiView.tsx` — novo handler `handleOpenResearch`

- **Purpose:** Abrir o resultado real de uma pesquisa: fetch detalhe → hidrata → navega; erro → toast.
- **Location:** `apps/web/src/features/synthetic-users/components/HomeQualiView.tsx`
- **Interface:**
  ```ts
  const handleOpenResearch = useCallback(
    async (id: string): Promise<void> => {
      try {
        const dto = await fetchEntrevista(id, accessToken, currentTenantId);
        setReview(hydrateReviewForResultados(dto));
        navigate("/quali/research");
      } catch {
        toast.error("Não foi possível abrir a pesquisa.");
      }
    },
    [accessToken, currentTenantId, navigate, setReview],
  );
  ```
- **Dependencies:** `fetchEntrevista`, `hydrateReviewForResultados`, `setReview`, `navigate`, `toast`,
  `accessToken`, `currentTenantId`.
- **Reuses:** espelha `handleEditResearch` (mesma assinatura/erro), trocando o destino e a hidratação.
- **Wiring:** passar como nova prop `onOpenResearch={handleOpenResearch}` ao `SyntheticUsersGrid`.
- **Cobre:** QRES-01, QRES-04, QRES-06.

> **Nota (QRES-05):** o handler **não** muda o estado de loading aqui — o feedback do clique fica
> **local** no card/linha (`isOpening`), e o skeleton do `/resultados` fica na `ResearchView`. O
> handler retorna uma `Promise` que o card aguarda. Em erro, a `Promise` **resolve** (não rejeita,
> pois o `catch` trata) e o card reseta `isOpening`; em sucesso, a navegação desmonta o card.

### 3. `SyntheticUsersGrid.tsx` — encaminhar `onOpenResearch`

- **Purpose:** Repassar o callback de abertura real aos cards/linhas, substituindo a hidratação mock.
- **Location:** `apps/web/src/features/synthetic-users/components/SyntheticUsersGrid.tsx`
- **Mudanças:**
  - Nova prop opcional `onOpenResearch?: (id: string) => Promise<void>` na interface de props.
  - `QualiCard` (grid): adicionar `onOpen={onOpenResearch}`.
  - `QualiListItem` (lista): trocar `onView={handleViewQuali}` (mock) por encaminhar `onOpen={onOpenResearch}`.
  - O mock `handleViewQuali` (hidratação por cluster) deixa de ser usado no fluxo real; mantê-lo só se
    ainda servir a alguma jornada sem `onOpenResearch` (senão, remover na Task de limpeza).
- **Reuses:** mesmo padrão de `onEditResearch`/`onDeleteResearch` já encaminhados.
- **Cobre:** QRES-01.

### 4. `QualiCard.tsx` — `QualiCard` e `QualiListItem` com `onOpen` + `isOpening`

- **Purpose:** Disparar a abertura real e dar feedback local no clique; sem `onOpen`, manter o
  fallback mock atual (jornadas dev/storybook).
- **Location:** `apps/web/src/features/research/components/QualiCard.tsx`
- **Mudanças (ambos os componentes):**
  - Nova prop `onOpen?: (id: string) => void | Promise<void>`.
  - Estado local `const [isOpening, setIsOpening] = useState(false)` (espelha `isDeleting`).
  - `openResult` passa a:
    ```ts
    const openResult = async () => {
      if (onOpen) {
        if (isOpening) return;          // guarda contra cliques concorrentes (QRES-05)
        setIsOpening(true);
        try { await onOpen(research.id); }
        finally { setIsOpening(false); } // sucesso navega/desmonta; erro reseta
        return;
      }
      // fallback legado (sem onOpen): hidratação mock por cluster
      const next = buildReviewFromResearch(research.clusterId, review);
      if (next) setReview(next);
      navigate("/quali/research");
    };
    ```
  - Feedback visual: enquanto `isOpening`, aplicar estado de carregando no item (ex.: `cursor-wait` /
    opacidade / spinner discreto) e bloquear novos cliques. **Não** abrir o resultado quando o clique
    veio do menu ⋮ ou de Editar/Apagar (o `stopPropagation` já existe — manter).
- **Reuses:** padrão `isDeleting`; `stopPropagation` dos botões de ação.
- **Cobre:** QRES-03 (sempre usa `research.id`), QRES-05.

### 5. `ResearchView.tsx` — empty state para entrevista sem resultados

- **Purpose:** Quando há `entrevistaId` mas o resultado real está **vazio**, mostrar empty state em vez
  de `mockFallback`.
- **Location:** `apps/web/src/features/research/ResearchView.tsx`
- **Mudança:** após os guards de loading/erro já existentes (ambos `if (review?.entrevistaId && …)`),
  adicionar:
  ```ts
  if (review?.entrevistaId && realData && isResultadoVazio(realData)) {
    return <EmptyResultadosState />; // "Esta pesquisa ainda não tem resultados disponíveis."
  }
  ```
  onde:
  ```ts
  function isResultadoVazio(r: EntrevistaResultado): boolean {
    return (r.stats?.respostas ?? 0) === 0 || (r.personas?.length ?? 0) === 0;
  }
  ```
  O empty state pode reusar o mesmo layout centralizado do bloco de erro existente (ícone + texto +,
  opcionalmente, botão "Voltar para /quali"). O `mockFallback` (`data = realData ?? mockFallback`)
  **permanece** apenas quando **não há** `entrevistaId` (QRES-09).
- **Reuses:** layout do bloco de erro já presente no arquivo.
- **Cobre:** QRES-08, QRES-09.

> **Critério de "vazio" (decisão de design):** `stats.respostas === 0` **ou** `personas.length === 0`
> (entrevista nunca disparada). Caso haja **respostas mas sem síntese**, **não** é vazio global: a aba
> de respostas renderiza normalmente e a aba de síntese exibe seu próprio vazio (comportamento herdado
> de `research-resultados-reais`).

---

## Data Models

Sem novos modelos. Tipos reaproveitados:

```ts
// já existentes — referência
interface EntrevistaDetalheDTO { id: string; nome: string; grupo?: string | null; roteiro: string | null; total_personas?: number; /* … */ }
interface ReviewState { name: string; groups: ReviewGroup[]; questionnaireBlocks?: QuestionnaireBlock[]; phase: ...; entrevistaId?: string; editingEntrevistaId?: string; /* … */ }
interface EntrevistaResultado { nome; stats:{personas,blocos,perguntas,respostas}; blocos; sintese; sintese_perguntas; personas; }
```

---

## Error Handling Strategy

| Cenário | Tratamento | Impacto no usuário | Req |
| --- | --- | --- | --- |
| `GET /entrevistas/{id}` falha (rede/404/soft-delete) | `catch` no `handleOpenResearch` → `toast.error` | Toast "Não foi possível abrir a pesquisa"; **permanece na `/quali`** | QRES-06 |
| Cliques concorrentes no mesmo item | guarda `if (isOpening) return` | Segundo clique ignorado até concluir/erro | QRES-05 |
| `GET /resultados` em carregamento | Skeleton existente (`entrevistaId && resultadosLoading`) | Skeleton na `ResearchView` | QRES-05 |
| `GET /resultados` falha | Bloco de erro+retry existente (`entrevistaId && resultadosError`) | "Não foi possível carregar os resultados." + "Tentar novamente" | QRES-07 |
| Resultado real vazio | `isResultadoVazio` → empty state | "Esta pesquisa ainda não tem resultados disponíveis." (sem mock) | QRES-08 |
| `roteiro` nulo/malformado | `roteiroToBlocks` → `[]` | Abre normalmente, sem perguntas | edge case |
| Sem `entrevistaId` (jornada mock) | `mockFallback` mantido | Mock por grupo como hoje | QRES-09 |

---

## Tech Decisions (não óbvias)

| Decisão | Escolha | Racional |
| --- | --- | --- |
| Onde fica o loading do clique | **Local no card** (`isOpening`), não no parent | Evita prop drilling de `openingId`; espelha o padrão `isDeleting` já no arquivo |
| Novo helper vs. reusar `hydrateReviewFromEntrevista` | **Novo `hydrateReviewForResultados`** | Edit usa `phase:"audience"` + `editingEntrevistaId`; resultado precisa `phase:"interviews"` + `entrevistaId`. Semânticas distintas → helper próprio evita flags |
| `setReview` (replace) vs `setEntrevistaId` (merge) | **`setReview` completo** | Garante grupo/nome/roteiro coerentes com a pesquisa clicada e elimina stale entre cliques (QRES-03) |
| Mock `buildReviewFromResearch` | **Manter como fallback** quando não há `onOpen` | Não quebrar storybook/jornadas dev; produção sempre passa `onOpen` |
| Critério de "vazio" | `stats.respostas === 0 \|\| personas.length === 0` | "Nunca disparada" = sem respostas; síntese ausente isolada não conta como vazio global |

---

## Requirement Coverage

| Req | Onde é resolvido |
| --- | --- |
| QRES-01 | Comp. 1 (helper) + Comp. 2 (handler) + Comp. 3/4 (wiring) |
| QRES-02 | Reuso `useEntrevistaResultados` (sem mudança); `entrevistaId` agora chega |
| QRES-03 | `setReview` completo + `openResult` sempre usa `research.id` |
| QRES-04 | `fetchEntrevista`/`fetchResultados` já enviam `x-customer-id` |
| QRES-05 | `isOpening` local + guarda + skeleton existente |
| QRES-06 | `catch` + toast no `handleOpenResearch` |
| QRES-07 | Bloco de erro+retry **já existente** na `ResearchView` |
| QRES-08 | `isResultadoVazio` + empty state (NOVO) |
| QRES-09 | `mockFallback` mantido só sem `entrevistaId` |

---

## Open Questions

- Empty state (QRES-08): incluir um botão "Voltar para /quali" / "Disparar pesquisa"? Proposta: só
  mensagem + voltar; disparo fica fora do escopo. *(decidir no Execute/UAT)*
- Remover de vez o mock `buildReviewFromResearch` / `handleViewQuali` / `RESEARCH_BY_CLUSTER`? Proposta:
  manter nesta entrega (fallback) e tratar como limpeza separada para não arriscar jornadas dev.
