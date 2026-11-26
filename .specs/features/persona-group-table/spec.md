# Spec: Tabela GrupoPersona — Persistência de Grupos e Tags

## Resumo

Criar a entidade `GrupoPersona` no banco de dados (schema `personas` no PostgreSQL/RDS) para que grupos de personas tenham identidade própria, com campos de metadados (nome, descrição, tipo, tags, briefing) independentes da tabela `personas`. Hoje o "grupo" é derivado apenas de um campo `grupo` (texto livre) na tabela `personas` — a listagem monta grupos via `GROUP BY`, sem entidade dedicada.

---

## Escopo

| In Scope | Out of Scope |
|----------|--------------|
| Model SQLAlchemy `GrupoPersona` | Edição inline de tags na listagem (`/personas`) |
| Migration Alembic (nova tabela `grupos_persona`) | UI de filtragem por tag na listagem |
| FK `grupo_id` em `Persona` (substituindo campo texto `grupo`) | Multi-tenancy refactor (manter `user_id` por ora) |
| Endpoints CRUD: criar grupo, listar, atualizar, deletar | Migração de dados de briefing/attributes já gerados |
| Alteração do endpoint `GET /personas/grupos` | |
| Frontend: enviar tag no payload de criação | |
| Frontend: exibir tag na listagem | |
| Migração de dados: converter `Persona.grupo` texto → FK | |

---

## Requisitos

### REQ-1: Novo model `GrupoPersona`

Campos:
| Campo | Tipo | Obrigatório | Descrição |
|-------|------|-------------|-----------|
| `id` | UUID (string 36) | PK | Identificador único |
| `label` | Text | Sim | Nome do grupo |
| `description` | Text | Não | Descrição/perfil do grupo |
| `tipo` | String(10), CHECK IN ('b2b', 'b2c') | Sim | Tipo de público-alvo. Aceita apenas `'b2b'` ou `'b2c'`. |
| `tags` | TEXT[] (array nativo PG) | Não | Tags associadas (single-select no frontend, mas persistido como array para flexibilidade futura) |
| `participantes` | Integer | Não | Quantidade de participantes solicitada |
| `attributes` | JSON | Não | Atributos demográficos/comportamentais gerados pela IA, persistidos no grupo |
| `briefing` | JSON | Não | Objeto com `{ name, objetivos, template, contextFileNames }` |
| `user_id` | String(36) | Sim (indexed) | Owner do grupo |
| `criado_em` | String(50) | Sim | ISO-8601 timestamp de criação |
| `atualizado_em` | String(50) | Não | ISO-8601 timestamp de última atualização |

Schema PostgreSQL: `personas.grupos_persona`

### REQ-2: FK em `Persona`

- Adicionar coluna `grupo_id` (String 36, FK → `grupos_persona.id`, nullable)
- Manter coluna `grupo` (texto) temporariamente para retrocompatibilidade
- Migração popula `grupo_id` a partir dos valores únicos de `grupo` (cria um `GrupoPersona` para cada valor distinto)

### REQ-3: Endpoint — Criar grupo

```
POST /personas/grupos
Body: { label, tipo, description?, tags?, participantes?, briefing? }
Response: { id, label, tipo, ... }
```

Chamado no final do BriefingStep, antes de disparar a geração de personas.

### REQ-4: Endpoint — Listar grupos (alteração)

```
GET /personas/grupos
Response: [{ id, label, description, tipo, tags, participantes, persona_ids, sample_count, generated_at, created_at }]
```

A query agora lê de `persona_groups` + join em `personas` (para `persona_ids` e contagem), em vez do `GROUP BY` atual.

### REQ-5: Endpoint — Atualizar grupo

```
PATCH /personas/grupos/{grupo_id}
Body: { label?, description?, tags? }
Response: { id, label, ... }
```

### REQ-6: Endpoint — Deletar grupo

```
DELETE /personas/grupos/{grupo_id}
Response: 204
```

Decisão: cascata nas personas associadas? **Não** — seta `grupo_id = NULL` nas personas órfãs (soft-unlink).

### REQ-7: Frontend — Payload de criação envia tag

O `BriefingStep` já mantém `tags` no state via `TagPicker`. Ao criar o grupo (momento em que o fluxo dispara geração), o frontend chama `POST /personas/grupos` incluindo as tags.

### REQ-8: Frontend — Listagem exibe tag

O `PersonaCard` / `PersonaListItem` renderiza as tags vindas do backend (já faz isso com mock data via `PersonaGroup.tags`).

### REQ-9: Frontend — Fluxo de geração vincula personas ao grupo criado

Após `POST /personas/grupos` retornar o `id`, o fluxo de geração (`gerar-direto` ou `confirmar-preview`) recebe o `grupo_id` para associar as personas criadas ao grupo.

---

## Fluxo Ponta a Ponta (Criação)

```
┌─────────────┐     ┌──────────────────────┐     ┌───────────────┐
│ BriefingStep│ ──→ │ POST /personas/grupos │ ──→ │ grupo_id = X  │
│ (nome, tag, │     │ (cria GrupoPersona)   │     └───────┬───────┘
│  desc, etc) │     └──────────────────────┘             │
└─────────────┘                                          ▼
                                               ┌─────────────────────┐
                                               │ POST /gerar-direto   │
                                               │ (grupo_id no payload)│
                                               └─────────┬───────────┘
                                                         ▼
                                               ┌─────────────────────┐
                                               │ Personas criadas com │
                                               │ grupo_id = X (FK)    │
                                               └─────────────────────┘
```

## Fluxo Ponta a Ponta (Listagem)

```
┌───────────────────┐     ┌─────────────────────────┐     ┌──────────────────────┐
│ HomePersonasView  │ ──→ │ GET /personas/grupos     │ ──→ │ SELECT * FROM         │
│ (usePersonaGrupos)│     │ (retorna GrupoPersona[]  │     │ grupos_persona gp     │
└───────────────────┘     │  com persona_ids join)   │     │ LEFT JOIN personas p  │
                          └─────────────────────────┘     │ ON p.grupo_id = gp.id │
                                                          └──────────────────────┘
```

---

## Arquivos Afetados

### Backend (`apps/api-personas-sinteticas-quali`)

| Arquivo | Alteração |
|---------|-----------|
| `models.py` | Novo model `GrupoPersona`; adicionar `grupo_id` em `Persona` |
| `db.py` | Novas funções: `criar_grupo`, `listar_grupos` (reescrita), `atualizar_grupo`, `deletar_grupo`; alterar `criar_persona` / `inserir_persona` para aceitar `grupo_id` |
| `routes/personas.py` | Novos endpoints (`POST/PATCH/DELETE /grupos/{id}`); alterar `GET /grupos` |
| `schemas.py` | Novo `GrupoPayload` (Pydantic model para validação do body) |
| `services/persona.py` | Alterar `gerar_direto_sse`, `gerar_personas_sse`, `confirmar_preview_sse` para receber e propagar `grupo_id` |
| `alembic/versions/` | Nova migration (criar tabela + FK + migração de dados) |

### Frontend (`apps/web`)

| Arquivo | Alteração |
|---------|-----------|
| `features/synthetic-users/services/personas-api.ts` | Novo método `criarGrupo(payload)` |
| `features/synthetic-users/services/personas-sse.ts` | Adicionar `grupo_id` ao `GeradorPayload` |
| `features/synthetic-users/types.ts` | Tipo `PersonaGroup` já está correto (tem `tags`) |
| `features/review/steps/BriefingStep.tsx` | Nenhuma alteração (já envia tags via state) |
| `features/synthetic-users/components/HomePersonasView.tsx` | Nenhuma alteração (já consome `grupos` do hook) |
| `providers/ReviewContext.tsx` ou caller de geração | Orquestrar: criar grupo → usar grupo_id na geração |
| `lib/tags-store.ts` | Manter como catálogo de sugestões local (complementar, não substituto do backend) |

### Gateway (`apps/api-gateway`)

| Arquivo | Alteração |
|---------|-----------|
| Nenhuma | O proxy `/personas` já encaminha todas as sub-rotas. Novos endpoints ficam sob `/personas/grupos/*`, cobertos pelo rewrite existente. |

---

## Riscos e Mitigações

| # | Risco | Impacto | Probabilidade | Mitigação |
|---|-------|---------|---------------|-----------|
| R1 | **Migração de dados quebra grupos existentes** — converter `Persona.grupo` (texto) em FK pode gerar IDs duplicados ou perda de associação se o texto contiver variações (case, espaços) | Alto | Média | Migration deve normalizar (trim, case-insensitive dedup) antes de criar GrupoPersonas. Adicionar rollback plan. Testar com dump de produção. |
| R2 | **Downtime durante migration** — tabela `personas` pode ter muitas linhas; ADD COLUMN + UPDATE de FK pode travar | Médio | Baixa (Postgres é bom com ADD COLUMN nullable) | ADD COLUMN nullable (sem lock). UPDATE em batches se necessário. Não adicionar NOT NULL constraint inicialmente. |
| R3 | **Quebra de contrato do endpoint `GET /personas/grupos`** — frontend espera o shape atual; se mudar, a listagem quebra em produção | Alto | Alta | Manter shape de resposta idêntico (mesmos campos); apenas adicionar novos campos (`tags`, `briefing`, etc.). Deploy backend antes do frontend. |
| R4 | **`grupo` texto e `grupo_id` FK coexistindo** — complexidade de manter dois caminhos, risco de inconsistência | Médio | Média | Período de transição curto. `grupo` vira read-only em código. Após validação em prod, migration final remove a coluna. |
| R9 | **Campo `tipo` obrigatório na migração de dados** — grupos existentes (derivados do campo `grupo` texto) não possuem tipo; precisam de um default | Baixo | Alta | Migration atribui `'b2c'` como default para grupos migrados (padrão mais comum). Campo aceita apenas `'b2b'` ou `'b2c'` via CHECK constraint. |
| R5 | **Geração de personas precisa do `grupo_id` antes de criar as personas** — timing issue se o grupo for criado e a geração falhar | Baixo | Baixa | Grupo é criado primeiro (request síncrono). Se geração falhar, grupo existe vazio — aceitável (pode ser deletado ou re-tentado). |
| R6 | **Frontend manda tag via localStorage e backend via `GrupoPersona.tags`** — duplicidade de fonte de verdade | Baixo | Alta (já existe) | `tags-store.ts` vira apenas cache de sugestões para autocomplete. Fonte de verdade passa a ser o backend. Documentar a transição no componente. |
| R7 | **Performance do JOIN na listagem** — se houver muitos grupos/personas, o LEFT JOIN pode ser lento | Baixo | Baixa | Index em `personas.grupo_id`. Paginação futura se necessário. Para MVP, volume é baixo (dezenas de grupos por user). |
| R8 | **Perda de dados no rollback** — se a migration for revertida, GrupoPersonas criados após a migration se perdem | Médio | Baixa | Alembic downgrade deve re-popular `Persona.grupo` a partir de `GrupoPersona.label` antes de dropar a tabela. |

---

## Decisões Resolvidas

| # | Pergunta | Decisão |
|---|----------|---------|
| ~~D1~~ | O `description` do grupo deve ser preenchido pela IA ou pelo usuário? | **Preenchido pelo usuário.** Campo `description` é informado no `POST /personas/grupos` (input no BriefingStep). |
| ~~D2~~ | Persistir `attributes` no grupo ou derivar das personas? | **Persistir.** Adicionar coluna `attributes` (JSON, nullable) em `grupos_persona` com os atributos demográficos/comportamentais gerados. |
| ~~D3~~ | `tags` deve ser `String[]` (array nativo PG) ou JSON? | **Array nativo PG (`TEXT[]`).** Mais performante para filtragem (operador `@>`). SQLAlchemy suporta via `ARRAY(Text)`. |
| ~~D4~~ | Campo `tipo` — enum PG nativo, CHECK constraint, ou validação apenas no app? | **CHECK constraint** (`tipo IN ('b2b', 'b2c')`) + validação no Pydantic schema. Sem enum PG (evita migration para adicionar valores futuros). |

---

## Estimativa de Complexidade

**Scope: Large** — Multi-component (backend model + migration + endpoints + frontend integration + data migration).

Próximo passo recomendado: **Design** (definir a migration strategy em detalhe) → **Tasks** (breakdown atômico).
