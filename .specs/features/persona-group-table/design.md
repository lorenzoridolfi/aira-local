# Design: Tabela GrupoPersona

## Visão Geral da Arquitetura

```
┌─────────────────────────────────────────────────────────────────────────┐
│ Frontend (apps/web)                                                      │
│                                                                          │
│  BriefingStep → POST /personas/grupos → grupo_id                         │
│       ↓                                                                  │
│  SSE gerar-direto(grupo_id) → personas criadas com FK                    │
│       ↓                                                                  │
│  HomePersonasView → GET /personas/grupos → lista de GrupoPersona         │
└──────────────────────────────────────┬──────────────────────────────────┘
                                       │ via api-gateway (proxy transparente)
┌──────────────────────────────────────▼──────────────────────────────────┐
│ Backend (apps/api-personas-sinteticas-quali)                              │
│                                                                          │
│  routes/personas.py  →  db.py  →  models.py  →  PostgreSQL               │
│                                                                          │
│  Schema: personas                                                        │
│  ┌─────────────────┐     ┌─────────────────────┐                         │
│  │ grupos_persona   │ 1─N │ personas             │                         │
│  │─────────────────│     │─────────────────────│                         │
│  │ id (PK)         │◄────│ grupo_id (FK, null)  │                         │
│  │ label           │     │ grupo (legado, null) │                         │
│  │ description     │     └─────────────────────┘                         │
│  │ tipo            │                                                      │
│  │ tags TEXT[]     │                                                      │
│  │ attributes JSON │                                                      │
│  │ participantes   │                                                      │
│  │ briefing JSON   │                                                      │
│  │ user_id         │                                                      │
│  │ criado_em       │                                                      │
│  │ atualizado_em   │                                                      │
│  └─────────────────┘                                                      │
└──────────────────────────────────────────────────────────────────────────┘
```

---

## 1. Model SQLAlchemy — `GrupoPersona`

```python
# models.py (novo model)
from sqlalchemy import ARRAY

class GrupoPersona(Base):
    __tablename__ = "grupos_persona"
    __table_args__ = {"schema": "personas"}
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    label: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    tipo: Mapped[str] = mapped_column(String(10), nullable=False)
    tags: Mapped[Optional[list]] = mapped_column(ARRAY(sa.Text), nullable=True)
    attributes: Mapped[Optional[str]] = mapped_column(MediumText, nullable=True)  # JSON stringificado
    participantes: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    briefing: Mapped[Optional[str]] = mapped_column(MediumText, nullable=True)    # JSON stringificado
    user_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    criado_em: Mapped[str] = mapped_column(String(50), nullable=False)
    atualizado_em: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
```

**Convenções seguidas:**
- Mesmo padrão de `id` String(36) UUID (como Persona, Entrevista)
- Timestamps como String(50) ISO-8601 (convenção existente, não `DateTime`)
- JSON armazenado como Text (padrão de `Persona.dados`, `Entrevista.roteiro`)
- `tags` usa `ARRAY(sa.Text)` — tipo nativo PG (decisão D3)

---

## 2. Alteração em `Persona` — nova coluna `grupo_id`

```python
# models.py — adicionar ao Persona
grupo_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True, index=True)
```

**Sem FK constraint no ORM** — para simplificar a migration e evitar problemas de ordem de insert no fluxo SSE. A integridade referencial é garantida pelo código (grupo é criado antes das personas). Índice criado para performance do JOIN na listagem.

Motivo: o pattern existente no repo não usa `ForeignKey()` em nenhum model (ex: `RespostaEntrevista.entrevista_id` não tem FK declarado, apenas index). Mantemos a convenção.

---

## 3. Migration Strategy

### Migration única com 3 fases:

```
Fase 1 — DDL (sem lock pesado)
├── CREATE TABLE personas.grupos_persona (...)
├── ADD COLUMN personas.grupo_id VARCHAR(36) NULL (instant, sem rewrite)
├── CREATE INDEX ix_personas_grupo_id ON personas.personas(grupo_id)
├── ADD CHECK constraint tipo IN ('b2b', 'b2c')

Fase 2 — Data migration (idempotente)
├── SELECT DISTINCT grupo FROM personas.personas WHERE grupo IS NOT NULL AND grupo != ''
├── Para cada grupo distinto:
│   ├── INSERT INTO grupos_persona (id, label, tipo, user_id, criado_em)
│   │   — tipo='b2c' (default, decisão R9)
│   │   — user_id = primeiro user_id encontrado com esse grupo
│   └── UPDATE personas SET grupo_id = <novo_id> WHERE grupo = <label> AND user_id = <user_id>
└── (Não remove coluna `grupo` — fica para migration futura)

Fase 3 — Downgrade
├── UPDATE personas SET grupo = (SELECT label FROM grupos_persona WHERE id = personas.grupo_id)
├── DROP INDEX ix_personas_grupo_id
├── ALTER TABLE personas DROP COLUMN grupo_id
└── DROP TABLE personas.grupos_persona
```

**Decisões de migration:**
- `grupo_id` é nullable (não força NOT NULL) — personas legadas sem grupo continuam válidas
- Coluna `grupo` (texto) **não é removida** nesta migration — período de transição
- Data migration é segura: opera sobre linhas que já têm `grupo` preenchido
- Se a tabela `personas` tiver poucos milhares de linhas (esperado), UPDATE direto sem batching

---

## 4. Pydantic Schemas

```python
# schemas.py (novos schemas)
class GrupoPersonaPayload(BaseModel):
    label: str = Field(..., min_length=1)
    tipo: Literal['b2b', 'b2c']
    description: Optional[str] = None
    tags: Optional[List[str]] = None
    attributes: Optional[Dict[str, Any]] = None
    participantes: Optional[int] = None
    briefing: Optional[Dict[str, Any]] = None

class GrupoPersonaUpdatePayload(BaseModel):
    label: Optional[str] = Field(None, min_length=1)
    description: Optional[str] = None
    tags: Optional[List[str]] = None
    attributes: Optional[Dict[str, Any]] = None
```

---

## 5. Endpoints — Contrato de API

| Método | Path | Body | Response | Nota |
|--------|------|------|----------|------|
| POST | `/personas/grupos` | `GrupoPersonaPayload` | `{ id, label, tipo, ... }` | Cria grupo; chamado pelo BriefingStep |
| GET | `/personas/grupos` | — | `GrupoPersona[]` com `persona_ids`, `sample_count`, `generated_at` | **Retrocompat**: mantém shape atual + campos novos |
| PATCH | `/personas/grupos/{id}` | `GrupoPersonaUpdatePayload` | `{ id, label, ... }` | Atualiza metadados |
| DELETE | `/personas/grupos/{id}` | — | `204` | Soft-unlink: `personas.grupo_id = NULL` |

### Retrocompatibilidade do GET /grupos

O frontend já consome:
```typescript
{ id, label, description, persona_ids, sample_count, generated_at }
```

O novo endpoint retorna exatamente isso + campos adicionais (`tipo`, `tags`, `attributes`, `briefing`). O frontend ignora campos desconhecidos — sem quebra.

---

## 6. Alteração no fluxo de geração (SSE)

### `GeradorPayload` — novo campo `grupo_id`:

```python
class GeradorPayload(BaseModel):
    quantidade: int
    instrucoes: str
    grupo: Optional[str] = None       # legado — manter para compat
    grupo_id: Optional[str] = None    # NOVO — preferência sobre `grupo`
    atributos: Optional[Dict[str, Any]] = None
    # ... demais campos
```

### Lógica no `persona_service`:
1. Se `grupo_id` presente → usa direto na criação de personas
2. Se ausente, fallback para `grupo` (texto) — retrocompatibilidade com clients antigos
3. `inserir_persona` e `criar_persona` ganham parâmetro `grupo_id` (além do `grupo` texto existente)

---

## 7. Frontend — Orquestração no fluxo de criação

```
ReviewContext/caller:
  1. Coletar dados do BriefingStep (label, tipo, tags, description, briefing)
  2. POST /personas/grupos → recebe { id: grupo_id }
  3. Chamar gerar-direto com grupo_id no payload
  4. Personas criadas no backend já vinculadas ao grupo via grupo_id
```

### `personas-api.ts` — novo método:
```typescript
export async function criarGrupo(payload: {
  label: string;
  tipo: 'b2b' | 'b2c';
  description?: string;
  tags?: string[];
  participantes?: number;
  briefing?: Record<string, unknown>;
}): Promise<{ id: string }> {
  return fetchApi('/personas/grupos', { method: 'POST', body: JSON.stringify(payload) });
}
```

### `personas-sse.ts` — adicionar `grupo_id`:
```typescript
interface GeradorPayload {
  quantidade: number;
  instrucoes: string;
  grupo?: string;
  grupo_id?: string;  // NOVO
  // ...
}
```

---

## 8. Listagem — Reescrita do `listar_grupos`

**Antes (GROUP BY em texto):**
```python
SELECT grupo, array_agg(id), count(*), max(criado_em)
FROM personas WHERE grupo IS NOT NULL GROUP BY grupo
```

**Depois (JOIN real):**
```python
SELECT gp.*, array_agg(p.id), count(p.id), max(p.criado_em)
FROM grupos_persona gp
LEFT JOIN personas p ON p.grupo_id = gp.id AND p.user_id = gp.user_id
WHERE gp.user_id = :user_id
GROUP BY gp.id
ORDER BY gp.criado_em DESC
```

**Shape de resposta idêntico** — campos extras (`tipo`, `tags`, etc.) adicionados ao dict, sem remover os existentes.

---

## 9. Período de transição (dual-write)

Durante a transição:
- **Escrita**: popula AMBOS `grupo_id` (FK) e `grupo` (texto = `GrupoPersona.label`)
- **Leitura**: `listar_grupos` lê da nova tabela `grupos_persona` (fonte de verdade)
- **Remoção futura**: migration subsequente dropa a coluna `grupo` (fora deste escopo)

Isso garante:
- Rollback seguro (coluna `grupo` ainda tem o dado)
- Código legado que lê `grupo` (texto) continua funcionando

---

## 10. Diagrama de Sequência — Criação

```
Frontend                  Gateway            Backend (Python)
   │                         │                      │
   │ POST /personas/grupos   │                      │
   │────────────────────────►│─────────────────────►│
   │                         │                      │ INSERT grupos_persona
   │                         │  { id: "abc-123" }   │
   │◄────────────────────────│◄─────────────────────│
   │                         │                      │
   │ POST /personas/gerar-direto                    │
   │  { grupo_id: "abc-123", ... }                  │
   │────────────────────────►│─────────────────────►│
   │                         │                      │ INSERT persona (grupo_id="abc-123")
   │  SSE: persona_criada    │                      │
   │◄─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ │◄ ─ ─ ─ ─ ─ ─ ─ ─ ─│
   │  SSE: concluido         │                      │
   │◄─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ │◄ ─ ─ ─ ─ ─ ─ ─ ─ ─│
```

---

## Decisões de Design

| # | Decisão | Justificativa |
|---|---------|---------------|
| 1 | Sem FK constraint no PostgreSQL | Pattern do repo — nenhum model usa `ForeignKey()`. Índice garante performance. Integridade via código. |
| 2 | `grupo_id` nullable, sem NOT NULL | Personas legadas sem grupo. Personas órfãs (grupo deletado) ficam com NULL. |
| 3 | Dual-write `grupo` + `grupo_id` | Rollback seguro + retrocompat durante transição. Remoção em migration futura. |
| 4 | `tags` como `ARRAY(Text)` nativo PG | Decisão D3 — filtragem via `@>`, sem parsing JSON. |
| 5 | `attributes` e `briefing` como Text (JSON stringificado) | Segue padrão de `Persona.dados` e `Entrevista.roteiro` — consistência. |
| 6 | Listagem lê de `grupos_persona` (não mais GROUP BY) | Fonte de verdade é a tabela dedicada. Grupos vazios (recém-criados, sem personas ainda) são visíveis. |
| 7 | `grupo_id` tem precedência sobre `grupo` (texto) no payload de geração | Retrocompat: clients antigos continuam mandando `grupo`; novos mandam `grupo_id`. |
