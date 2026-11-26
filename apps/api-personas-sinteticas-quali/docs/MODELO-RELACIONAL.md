# Modelo relacional — schema `personas`

Mapa das entidades do `api-personas-sinteticas-quali` (schema PostgreSQL `personas`), suas chaves e
relacionamentos. `public.users` (uuid, Prisma/api-app) é **externo**: referenciado, nunca
modificado.

> **Notas**
> - **PKs já existem** em todas as tabelas (`id`/`key` com `primary_key`); nada a criar.
> - **`tenant_id` não tem FK** — o tenant all-zeros (`0000…`) não existe em `public.tenants`.
> - **`user_id` é cross-schema** → `public.users.id` (tipo `uuid`).
> - `preview_personas.grupo` é texto livre (sem `grupo_id`) → sem FK.
> - Relações mapeadas no ORM via `relationship()`/`viewonly`; FKs físicas via Alembic
>   (`NOT VALID`, `ON DELETE RESTRICT`).

## ERD

```mermaid
erDiagram
    users ||--o{ grupos_persona : "user_id"
    users ||--o{ personas : "user_id"
    users ||--o{ entrevistas : "user_id"
    users ||--o{ preview_personas : "user_id"

    grupos_persona ||--o{ personas : "grupo_id"

    entrevistas ||--o{ respostas_entrevista : "entrevista_id"
    entrevistas ||--o{ sinteses_entrevista : "entrevista_id"
    entrevistas ||--o{ sinteses_perguntas : "entrevista_id"
    entrevistas ||--o{ sinteses_gerais_entrevista : "entrevista_id"
    entrevistas ||--o{ entrevista_persona_status : "entrevista_id"

    personas ||--o{ respostas_entrevista : "persona_id"
    personas ||--o{ entrevista_persona_status : "persona_id"

    users {
        uuid id PK "public schema (Prisma) — externo"
        text email
    }
    settings {
        string key PK
        string value
    }
    grupos_persona {
        string id PK
        uuid user_id FK
    }
    personas {
        string id PK
        string grupo_id FK
        uuid user_id FK
    }
    entrevistas {
        string id PK
        uuid user_id FK
        string deletado_em "soft-delete"
    }
    preview_personas {
        string id PK
        uuid user_id FK
    }
    respostas_entrevista {
        string id PK
        string entrevista_id FK
        string persona_id FK
    }
    sinteses_entrevista {
        string id PK
        string entrevista_id FK
    }
    sinteses_perguntas {
        string id PK
        string entrevista_id FK
    }
    sinteses_gerais_entrevista {
        string id PK
        string entrevista_id FK
    }
    entrevista_persona_status {
        string id PK
        string entrevista_id FK
        string persona_id FK
    }
```

## Chaves primárias

| Tabela | PK |
|--------|----|
| settings | `key` |
| grupos_persona | `id` |
| personas | `id` |
| entrevistas | `id` |
| preview_personas | `id` |
| respostas_entrevista | `id` |
| sinteses_entrevista | `id` |
| sinteses_perguntas | `id` |
| sinteses_gerais_entrevista | `id` |
| entrevista_persona_status | `id` |

## Chaves estrangeiras

| # | Tabela filha | Coluna | → Pai | Coluna | Card. | ON DELETE | Escopo | Constraint |
|---|--------------|--------|-------|--------|-------|-----------|--------|-----------|
| 1 | personas | grupo_id | grupos_persona | id | N:1 | RESTRICT | intra | `fk_personas_grupo_id` |
| 2 | respostas_entrevista | entrevista_id | entrevistas | id | N:1 | RESTRICT | intra | `fk_respostas_entrevista_entrevista_id` |
| 3 | respostas_entrevista | persona_id | personas | id | N:1 | RESTRICT | intra | `fk_respostas_entrevista_persona_id` |
| 4 | sinteses_entrevista | entrevista_id | entrevistas | id | N:1 | RESTRICT | intra | `fk_sinteses_entrevista_entrevista_id` |
| 5 | sinteses_perguntas | entrevista_id | entrevistas | id | N:1 | RESTRICT | intra | `fk_sinteses_perguntas_entrevista_id` |
| 6 | sinteses_gerais_entrevista | entrevista_id | entrevistas | id | N:1 | RESTRICT | intra | `fk_sinteses_gerais_entrevista_entrevista_id` |
| 7 | entrevista_persona_status | entrevista_id | entrevistas | id | N:1 | RESTRICT | intra | `fk_entrevista_persona_status_entrevista_id` |
| 8 | entrevista_persona_status | persona_id | personas | id | N:1 | RESTRICT | intra | `fk_entrevista_persona_status_persona_id` |
| 9 | personas | user_id | public.users | id | N:1 | RESTRICT | cross | `fk_personas_user_id` |
| 10 | grupos_persona | user_id | public.users | id | N:1 | RESTRICT | cross | `fk_grupos_persona_user_id` |
| 11 | entrevistas | user_id | public.users | id | N:1 | RESTRICT | cross | `fk_entrevistas_user_id` |
| 12 | preview_personas | user_id | public.users | id | N:1 | RESTRICT | cross | `fk_preview_personas_user_id` |

Todas as colunas-filhas são `nullable`, **exceto** `grupos_persona.user_id` (`NOT NULL`).

## Comportamento de exclusão (RESTRICT)

- **Entrevista**: soft-delete (`deletado_em`) — nunca dispara RESTRICT nos filhos.
- **Grupo**: o repositório zera `personas.grupo_id` antes de apagar o grupo → compatível.
- **Persona**: apagar uma persona com `respostas_entrevista`/`entrevista_persona_status`
  associados é **bloqueado** por RESTRICT (comportamento intencional).
