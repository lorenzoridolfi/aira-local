# Design: "Dados da amostra" com dados reais

**Spec**: `.specs/features/research-dados-amostra-reais/spec.md`
**Status**: Approved

---

## Decisões de Design (resolução dos pontos abertos da spec)

| Decisão | Escolha | Rationale |
|---------|---------|-----------|
| D-A — Local da agregação demográfica | **Híbrido:** chips de gate no backend (`amostra.attributes` category=demographic); cálculo de distribuição no frontend a partir de `personas[].info` enriquecido | `DemograficosBlock` já computa on-the-fly de `users[].sexo/idade/escolaridade`; sem refactor; apenas adicionar os chips-gate (mesmos ids do mock) + enriquecer `info.escolaridade` no backend |
| R1 — Contextuais sem valor por persona | Classificar cada item de `atributos_comportamentais` via `atributos_definidos.categorias`: se o id pertence à categoria `"contextuais"` → chip `category:"contextual"`; se não existir valor nenhum para contextuais → bloco mostra estado vazio (comportamento atual de `ContextuaisBlock`) | Evita tocar geração de personas; degrade natural |
| D-B — Denominador dos percentuais | **Total de personas únicas com respostas** (`len(seen_personas)`) | Semanticamente correto: a amostra é quem respondeu |

---

## Architecture Overview

```mermaid
sequenceDiagram
    participant FE as ResearchView
    participant RC as ReviewContext
    participant SSE as /v2/gerar (stream)
    participant SVC as entrevista.py
    participant DB as persona.dados (RDS)

    SSE ->> SVC: gerar_entrevista_stream(...)
    SVC ->> DB: get_respostas + persona_dados por persona
    SVC ->> SVC: _persona_info_from_dados (+ escolaridade)
    SVC ->> SVC: _agregar_amostra(respostas_rows)
    SVC -->> SSE: evento resultado { ...payload, amostra }
    SSE -->> RC: setEntrevistaResultado(mapResultados(ev))
    RC -->> FE: entrevistaResultado.amostra + .personas
    FE ->> FE: se amostra → chipsByBlock de amostra.attributes
    FE ->> FE: se personas → users = personas.map(toPersonaProfile)
    FE ->> FE: ResearchDashboard(chipsByBlock, users)
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
|---|---|---|
| `_persona_info_from_dados` | `services/entrevista.py:180-198` | Estender para incluir `escolaridade` (padrão já em `db.py:128-129`) |
| `_agregar_resultados` | `services/entrevista.py:356-400` | Já itera `respostas_rows` com `persona_dados`; passar rows para `_agregar_amostra` no mesmo loop |
| `resultados_entrevista` | `services/entrevista.py:403-415` | Adicionar campo `amostra` ao retorno |
| `mapResultados` | `entrevistas-api.ts:262-287` | Adicionar `amostra: api.amostra` no mapper |
| `AttributeChip` | `features/review/types.ts:3-10` | Tipo já existe; backend retorna estrutura compatível |
| `MOCK_PERSONA_GROUPS` lookup | `ResearchView.tsx:168-172` | Substituir por `amostra.attributes` quando disponível; manter como fallback |
| `INITIAL_USERS` lookup | `ResearchView.tsx:140-163` | Substituir por `personas.map(toPersonaProfile)` quando disponível |
| `DemograficosBlock` | `.../blocks/DemograficosBlock.tsx` | Não muda; continua computando de `users[]`; só precisa de `users` reais |
| `ContextuaisBlock` / `ComportamentaisBlock` | `.../blocks/` | Não mudam; consomem `chips[]` via `DimensionChart` |

---

## Components

### T-B1: Backend — `_persona_info_from_dados` + `escolaridade`

- **Purpose**: Enriquecer `personas[].info` com `escolaridade` (campo que `DemograficosBlock` usa)
- **Location**: `apps/api-personas-sinteticas-quali/services/entrevista.py:180-198`
- **Interfaces**: adicionar `"escolaridade": socio.get("escolaridade") or socio.get("nivel_educacional")` ao dict retornado
- **Reuses**: padrão idêntico em `db.py:128-129`

### T-B2: Backend — `_agregar_amostra`

- **Purpose**: Computar `{total, attributes[AttributeChip]}` a partir das rows da entrevista
- **Location**: `apps/api-personas-sinteticas-quali/services/entrevista.py` (nova função após `_persona_info_from_dados`)
- **Interfaces**:
  ```python
  def _agregar_amostra(respostas_rows: list[dict]) -> dict:
      """
      Retorna {"total": N, "attributes": [{"id","label","value","type","category","source"}]}
      a partir das rows já lidas em _agregar_resultados.
      """
  ```
- **Lógica**:
  1. Deduplica personas por `persona_id` (first-seen), parse `persona_dados`
  2. **Chips demográficos** (gates): para cada persona, verifica se `genero`, `idade`, `escolaridade` existem → inclui chip com `value=""` se ao menos 1 persona tem o campo
      - ids: `"sexo"`, `"idade"`, `"escolaridade"` (matching `hasChip()` no front)
      - `type:"freetext"`, `category:"demographic"`, `source:"schema"`
  3. **Chips comportamentais/contextuais**: lê `perfil_basico.atributos_definidos.categorias` (first persona com dados) → mapeia `attr_id → categoria`; agrega distribuição de `perfil_basico.atributos_comportamentais[].valor` por `attr_id`
      - `value`: `"Tag1 (X%), Tag2 (Y%)"` ordenado por frequência decrescente, pct sobre `total`
      - `type:"list"`, `source:"ai"`, `category:"behavioral"` ou `"contextual"` via mapa
  4. Degrade: `persona_dados` inválido/ausente → persona ignorada; `atributos_definidos` ausente → sem chips comportamentais/contextuais; never raises
- **Dependencies**: `_persona_info_from_dados` (para verificar campos demográficos)

### T-B3: Backend — `resultados_entrevista` + `amostra` + tests

- **Purpose**: Incluir `amostra` no retorno de `resultados_entrevista` + cobertura pytest
- **Location**: `services/entrevista.py:403-415` + `tests/test_entrevista_resultados.py`
- **Interfaces**: `resultados_entrevista` retorna `{..., "amostra": {"total": N, "attributes": [...]}}`
- **Reuses**: chama `_agregar_amostra(agg["respostas_rows"])` — `_agregar_resultados` precisa expor `respostas_rows` (hoje não exposto no retorno)

> **Nota de implementação:** `_agregar_resultados` já lê `respostas_rows` mas não o inclui no dict de retorno. Para T-B3, adicionar `"respostas_rows": respostas_rows` ao retorno de `_agregar_resultados` para que `resultados_entrevista` possa passá-lo a `_agregar_amostra`.

### T-F1: Frontend — tipos + mapper

- **Purpose**: Adicionar `Amostra` e `AmostraAttributeChip` a `EntrevistaResultado`/`ResultadosApi`; passar pelo mapper
- **Location**:
  - `apps/web/src/features/users/types.ts` — novo tipo `Amostra`; campo `amostra?: Amostra` em `EntrevistaResultado`
  - `apps/web/src/features/research/services/entrevistas-api.ts` — campo `amostra?: Amostra` em `ResultadosApi`; `amostra: api.amostra` em `mapResultados`
  - `apps/web/src/features/research/services/entrevistas-gerar-sse.ts` — campo `amostra?` no evento `resultado`
- **Interfaces**:
  ```typescript
  // users/types.ts
  export interface AmostraAttributeChip {
    id: string;
    label: string;
    value: string;
    type: "range" | "list" | "boolean" | "freetext";
    category: "demographic" | "contextual" | "behavioral";
    source: "schema" | "ai";
  }
  export interface Amostra {
    total: number;
    attributes: AmostraAttributeChip[];
  }
  // EntrevistaResultado — adicionar:
  amostra?: Amostra;
  ```
- **Nota**: `AmostraAttributeChip` é estruturalmente idêntica a `AttributeChip` (`features/review/types.ts`); reusar esse tipo se possível (confirmar import cross-feature na execução)

### T-F2: Frontend — ResearchView usa dados reais

- **Purpose**: Derivar `chipsByBlock` e `users` do dashboard de dados reais quando disponíveis
- **Location**: `apps/web/src/features/research/ResearchView.tsx`
- **Interfaces** (mudanças internas):
  ```typescript
  // attributeChips: fallback → real
  const attributeChips = useMemo<AttributeChip[]>(() => {
    // REAL: quando amostra disponível
    if (entrevistaResultado?.amostra?.attributes?.length) {
      return entrevistaResultado.amostra.attributes as AttributeChip[];
    }
    // MOCK fallback (jornadas/dev)
    if (!activeClusterId) return [];
    return MOCK_PERSONA_GROUPS.find((g) => g.id === activeClusterId)?.attributes ?? [];
  }, [entrevistaResultado, activeClusterId]);

  // dashboardUsers: fallback → real
  const dashboardUsers = useMemo<PersonaProfile[]>(() => {
    if (entrevistaResultado?.personas?.length) {
      return entrevistaResultado.personas.map(entrevistaPersonaToProfile);
    }
    // mock fallback
    return activeUsers;  // INITIAL_USERS filtered (já existente)
  }, [entrevistaResultado, activeUsers]);
  ```
  Helper (local ao arquivo):
  ```typescript
  function entrevistaPersonaToProfile(p: EntrevistaPersona, _i: number): PersonaProfile {
    return {
      id: p.persona_id,
      nome: p.nome,
      idade: p.info.idade ?? 0,
      sexo: p.info.genero ?? "",
      escolaridade: p.info.escolaridade ?? "",
      classe: p.info.classe ?? "",
      cidade: p.info.cidade ?? "",
      bairro: p.info.bairro ?? "",
      profissao: p.info.ocupacao ?? "",
      estadoCivil: "", filhos: 0, cargo: "", rendaFamiliar: "", idadeFilhos: "", resumo: "",
    };
  }
  ```
  `ResearchDashboard` passa `dashboardUsers` em vez de `activeUsers`.
- **Dependencies**: T-F1 (tipo `Amostra` em `EntrevistaResultado`); `EntrevistaPersona` de `users/types.ts`

---

## Data Models

### `Amostra` (novo tipo compartilhado)
```typescript
interface AmostraAttributeChip {
  id: string;          // "sexo", "idade", "escolaridade", "estilo_decisao", …
  label: string;       // "Gênero", "Faixa etária", "Estilo de decisão", …
  value: string;       // "" (demográficos gate), "Maximizador (62%), Satisfeito (38%)" (comport.)
  type: "range" | "list" | "boolean" | "freetext";
  category: "demographic" | "contextual" | "behavioral";
  source: "schema" | "ai";
}
interface Amostra {
  total: number;       // nº de personas únicas com respostas
  attributes: AmostraAttributeChip[];
}
```

### Extensão de `personas[].info` (T-B1)
```typescript
// ANTES
info: { genero, idade, ocupacao, cidade, bairro, classe }
// DEPOIS (adiciona campo)
info: { genero, idade, ocupacao, cidade, bairro, classe, escolaridade }
```

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
|---|---|---|
| `persona_dados` null/inválido | persona ignorada na agregação; best-effort | chips podem ser parciais, sem 500 |
| `atributos_definidos` ausente (legado) | sem chips comportamentais/contextuais | apenas chips demográficos aparecem |
| `atributos_comportamentais` vazio | sem distribuição comportamental | blocos Comport./Contextual vazios (estado existente) |
| `amostra` ausente no resultado | fallback mock no front | usuário vê mock como hoje (jornadas/dev) |
| `info.escolaridade null` | null no contrato; `PersonaProfile.escolaridade = ""` | gráfico escolaridade oculto (`!hasChip("escolaridade")`) |

---

## Tech Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Reusar `AttributeChip` vs novo tipo `AmostraAttributeChip` | Reusar `AttributeChip` de `features/review/types.ts` no campo `attributes[]` | Mesma estrutura; evita duplicação; só aliases o tipo em `Amostra` |
| `_agregar_resultados` expor `respostas_rows` | Adicionar `"respostas_rows"` ao dict interno | Evita 2ª query; T-B2 processa o mesmo array já carregado |
| Ordem das tasks | T-B1 → T-B2 → T-B3 (backend) // T-F1 → T-F2 (frontend) | Backend sem dependência do front; T-F2 depende de T-F1 |
