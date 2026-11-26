# Spec: Filtrar Personas por Grupo na Tela de Seleção

**Feature:** personas-selection-filter  
**Rota:** `/personas/selection`  
**Componente:** `UsersView.tsx`  
**Escopo:** Medium — lógica de filtragem + propagação de ID do grupo  
**Branch:** `feat/personas_selection`

---

## 1. Problema

A tela `/personas/selection` atualmente exibe **TODAS** as personas de todos os grupos, quando deveria mostrar **apenas** as personas do grupo recém-criado na tela `/personas/briefing`.

---

## 2. Análise da Causa Raiz

### 2.1 Fluxo de IDs (atual — quebrado)

```
handleBriefingContinue()
  └─ cria grupo local: { id: "group-{Date.now()}", label: "Nome do Grupo" }
     └─ salva em ReviewContext.groups[]

handleGenerate()
  └─ gerarDireto({ grupo: groups[0].id })  ← envia "group-1718753..."
     └─ backend CRIA grupo real com UUID (ex: "abc-123-def")
     └─ backend salva personas com clusterId = "abc-123-def"
     └─ chunk "concluido" NÃO retorna o ID real do grupo

navigate("/personas/selection")
  └─ UsersView monta
     └─ usePersonas() → GET /personas → retorna TODAS (sem filtro por grupo)
     └─ relevantUsers filtra: persona.clusterId ∈ review.groups[].id
        └─ "abc-123-def" ∉ {"group-1718753..."} → MISMATCH → 0 resultados
        └─ fallback por label: busca apiGrupos por nome → pode acertar ou não
        └─ fallback final: retorna TODAS → BUG ATUAL
```

### 2.2 Pontos de falha identificados

| # | Ponto | Causa | Impacto |
|---|-------|-------|---------|
| F-01 | ID local ≠ ID backend | `group-${Date.now()}` nunca matchará o UUID do backend | Filtro primário falha |
| F-02 | `usePersonas()` não filtra por grupo | `GET /personas` traz todas, sem query param | Depende de filtro client-side |
| F-03 | Chunk `concluido` não retorna ID real | Sem feedback do backend sobre qual grupo criou | Impossível atualizar ReviewContext |
| F-04 | Fallback retorna TODAS | Linha 62: `if (filtered.length === 0 && base.length > 0) return base` | Mostra personas de outros grupos |

---

## 3. Abordagens de Solução

### Abordagem A: Resolver ID real via chunk `concluido` (ideal, requer backend)

**Como funciona:**
1. Backend retorna `grupo_id` no chunk `concluido`: `{ tipo: "concluido", grupo_id: "abc-123-def" }`
2. `handleGenerate` atualiza `ReviewContext.groups[0].id` com o ID real
3. Na seleção, filtro primário funciona diretamente

**Prós:** Resolução definitiva; sem heurísticas  
**Contras:** Requer mudança no backend (API team)  
**Complexidade:** Backend (small) + Frontend (small)

---

### Abordagem B: Usar `usePersonas(grupoId)` com ID resolvido via API (frontend-only)

**Como funciona:**
1. Após navegar para `/personas/selection`, consultar `GET /personas/grupos` para encontrar o grupo real
2. Fazer match por `label` (nome do grupo salvo no ReviewContext) com os grupos da API
3. Usar o ID real encontrado para filtrar: `usePersonas(realGroupId)` ou filtro client-side com o ID correto
4. Atualizar `ReviewContext.groups[0].id` com o ID real para operações futuras (bulk-grupo, bulk-delete)

**Prós:** Não depende de mudança no backend; funciona com a API existente  
**Contras:** Match por label pode falhar se houver grupos com nomes duplicados  
**Complexidade:** Frontend (medium)

---

### Abordagem C: Passar `grupoId` via navigation state (frontend-only, simples)

**Como funciona:**
1. Na geração, o backend é chamado com `grupo: groups[0].id`
2. O backend pode criar um grupo novo OU usar o ID passado (precisa confirmar comportamento)
3. Após `concluido`, buscar `GET /personas/grupos` para encontrar o grupo mais recente (sort by `generated_at` desc)
4. Usar esse ID para filtrar personas

**Prós:** Aproveita a API existente; não depende de match por label  
**Contras:** Depende de ordering; frágil se múltiplas gerações simultâneas  
**Complexidade:** Frontend (small)

---

### Abordagem D: `usePersonas()` com filtro pelo grupo mais recente da API (pragmática)

**Como funciona:**
1. Remover o fallback que retorna TODAS as personas
2. Quando filtro por `review.groups[].id` falha (0 resultados), buscar nos `apiGrupos` o grupo cujo `id` existe em `persona.clusterId` de pelo menos uma persona E cujo `label` matcha com `review.groups[0].label`
3. Atualizar o `review.groups[0].id` com o ID real encontrado (fix permanente para a sessão)
4. Se não encontrar match por label, usar o **último grupo criado** (mais recente por `generated_at`)

**Prós:** Resiliente; auto-corrige o ReviewContext; funciona sem backend changes  
**Contras:** Lógica de resolução mais complexa  
**Complexidade:** Frontend (medium)

---

## 4. Estrutura de Código Relevante

### 4.1 Geração (fonte do problema)

```typescript
// ReviewAttributesView.tsx:156 — ID local gerado
const firstGroup: ReviewGroup = {
  id: existing?.id ?? `group-${Date.now()}`,  // ← NUNCA matchará o backend
  label: briefing.name,
  ...
};

// ReviewAttributesView.tsx:223 — ID enviado ao backend
gerarDireto({
  grupo: groups[0]?.id ?? undefined,  // ← "group-1718753..."
  ...
});

// ReviewAttributesView.tsx:252-256 — ao concluir
if (chunk.tipo === 'concluido') break;
setReview({ ...basePayload, phase: "personas" });  // ← groups[0].id CONTINUA local
navigate("/personas/selection");
```

### 4.2 Seleção (onde o filtro falha)

```typescript
// UsersView.tsx:46-65 — filtro atual com fallbacks
const relevantUsers = useMemo(() => {
  const filtered = base.filter((u) => u.clusterId && groupIds.has(u.clusterId));
  // Fallback por label...
  // Fallback final: retorna TODAS ← BUG
  if (filtered.length === 0 && base.length > 0) return base;
  return filtered;
}, [...]);
```

### 4.3 APIs disponíveis

| Endpoint | Retorno relevante |
|----------|-------------------|
| `GET /personas` | `PersonaProfile[]` com `clusterId` (UUID real) |
| `GET /personas/grupos` | `PersonaGroup[]` com `id` (UUID real), `label`, `generated_at` |
| `SSE /personas/gerar-direto` | Chunk `concluido` com `personas?: [{id, nome}]` (SEM grupo_id) |

### 4.4 ReviewContext (sessionStorage)

```typescript
// O que temos:
review.groups[0] = {
  id: "group-1718753000000",  // ID local — INÚTIL para filtro
  label: "Corretores de seguros",  // ÚTIL para match
  ...
}
```

---

## 5. Recomendação

**Abordagem D** (resolução pragmática frontend-only) — combina o melhor das abordagens B e C:

1. Remove o fallback perigoso que retorna todas as personas
2. Resolve o ID real via `apiGrupos` (match por label + validação de que personas existem com esse clusterId)
3. Auto-corrige o ReviewContext para que operações futuras (handleConcluir) usem o ID correto
4. Fallback por `generated_at` se label não matchear

**Futuro (Abordagem A):** Quando o backend puder retornar `grupo_id` no chunk `concluido`, substituir toda essa lógica por simplesmente salvar o ID real no ReviewContext antes de navegar.

---

## 6. Requisitos Funcionais

| ID | Requisito | Prioridade |
|----|-----------|------------|
| RF-01 | Mostrar APENAS personas do grupo recém-gerado na tela de seleção | Must |
| RF-02 | Resolver o ID real do grupo (backend UUID) a partir do ReviewContext | Must |
| RF-03 | Atualizar ReviewContext.groups[0].id com o ID real ao resolver | Must |
| RF-04 | Se resolução por label falhar, usar grupo mais recente por `generated_at` | Should |
| RF-05 | Nunca exibir personas de outros grupos como fallback | Must |
| RF-06 | Exibir empty state informativo se nenhuma persona for encontrada para o grupo | Should |

---

## 7. Gray Areas (para discussão)

| # | Pergunta | Opções |
|---|----------|--------|
| GA-01 | O backend usa o `grupo` enviado no payload como ID ou cria um novo? | Se usa o mesmo: problema pode ser outro. Se cria novo: precisamos resolver |
| GA-02 | O endpoint `GET /personas` aceita query param `?grupo=ID` para filtro server-side? | Se sim: usar e evitar filtro client-side de todas |
| GA-03 | Podemos adicionar `grupo_id` ao chunk `concluido` no curto prazo? | Se sim: melhor solução permanente |

---

## 8. Arquivos Impactados

| Arquivo | Mudança |
|---------|---------|
| `apps/web/src/features/users/UsersView.tsx` | Reescrever `relevantUsers` — remover fallback total, adicionar resolução de ID |
| `apps/web/src/features/review/ReviewAttributesView.tsx` | (Opcional) Se backend aceitar: atualizar groups[0].id no `concluido` |

