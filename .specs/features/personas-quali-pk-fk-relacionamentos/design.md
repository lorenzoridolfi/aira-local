# Design — PK/FK e mapeamento relacional (api-personas-quali)

## 1. Modelo relacional (ERD)

`public.users` (uuid, Prisma/api-app) é externo — referenciado, nunca modificado.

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

    settings {
        string key PK
        string value
    }
    users {
        uuid id PK "public schema (Prisma)"
        text email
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

## 2. Mapa de FKs

| # | Tabela filha | Coluna | → Tabela pai | Coluna | Card. | ON DELETE | Escopo |
|---|--------------|--------|--------------|--------|-------|-----------|--------|
| 1 | personas | grupo_id | grupos_persona | id | N:1 | RESTRICT | intra |
| 2 | respostas_entrevista | entrevista_id | entrevistas | id | N:1 | RESTRICT | intra |
| 3 | respostas_entrevista | persona_id | personas | id | N:1 | RESTRICT | intra |
| 4 | sinteses_entrevista | entrevista_id | entrevistas | id | N:1 | RESTRICT | intra |
| 5 | sinteses_perguntas | entrevista_id | entrevistas | id | N:1 | RESTRICT | intra |
| 6 | sinteses_gerais_entrevista | entrevista_id | entrevistas | id | N:1 | RESTRICT | intra |
| 7 | entrevista_persona_status | entrevista_id | entrevistas | id | N:1 | RESTRICT | intra |
| 8 | entrevista_persona_status | persona_id | personas | id | N:1 | RESTRICT | intra |
| 9 | personas | user_id | public.users | id | N:1 | RESTRICT | cross |
| 10 | grupos_persona | user_id | public.users | id | N:1 | RESTRICT | cross |
| 11 | entrevistas | user_id | public.users | id | N:1 | RESTRICT | cross |
| 12 | preview_personas | user_id | public.users | id | N:1 | RESTRICT | cross |

Todas as colunas-filhas são `nullable` (o dado pode não ter pai), **exceto**
`grupos_persona.user_id` (`NOT NULL`). PK das 10 tabelas já existe — nenhuma criação.

## 3. Camada ORM (`adapters/persistence/models.py`)

**Decisão-chave:** relações intra-schema são expressas por `relationship()` **sem** `ForeignKey`
na coluna. Justificativa:
- O `conftest` de integração monta o schema via `ORMBase.metadata.create_all`. Se a coluna
  carregasse `ForeignKey`, o `create_all` criaria FKs **validadas**, e os testes que inserem filhos
  órfãos (`StatusORM(entrevista_id="e1", persona_id="p1")` sem pais — em `test_services.py`,
  `test_routes.py`, `test_sintese_service.py`, `test_repositories.py`) passariam a **falhar** no
  INSERT.
- Manter a FK só no Alembic (`NOT VALID`) mantém a filosofia D2 e desacopla ORM×migration.

Padrão por relação (exemplo `entrevistas` → `respostas_entrevista`):

```python
from sqlalchemy.orm import relationship
from sqlalchemy import Uuid

class Entrevista(ORMBase):
    ...
    respostas = relationship(
        "RespostaEntrevista",
        primaryjoin="foreign(RespostaEntrevista.entrevista_id) == Entrevista.id",
        viewonly=True,
    )

class RespostaEntrevista(ORMBase):
    ...
    entrevista = relationship(
        "Entrevista",
        primaryjoin="foreign(RespostaEntrevista.entrevista_id) == Entrevista.id",
        viewonly=True,
    )
```

`viewonly=True` porque as escritas passam pelos mappers/repositórios (o domínio seta os `*_id`
explicitamente) — nada de cascata implícita.

Relações a mapear (back-refs entre parênteses):
- `Entrevista.respostas` / `RespostaEntrevista.entrevista`
- `Entrevista.sinteses` / `SinteseEntrevista.entrevista`
- `Entrevista.sinteses_perguntas` / `SintesePergunta.entrevista`
- `Entrevista.sintese_geral` (uselist opcional) / `SinteseGeralEntrevista.entrevista`
- `Entrevista.status_personas` / `EntrevistaPersonaStatus.entrevista`
- `Persona.respostas` / `RespostaEntrevista.persona`
- `Persona.status` / `EntrevistaPersonaStatus.persona`
- `GrupoPersona.personas` / `Persona.grupo_rel`  *(nome `grupo_rel` p/ não colidir com a coluna texto `grupo`)*

`user_id` (cross-schema): **não** vira `relationship()` (não há model `User` neste contexto —
bounded context sem agregado de usuário). Fica só como coluna, com o **tipo** alterado para
`Uuid(as_uuid=False)` (Python continua `str`; domínio/mappers inalterados). A FK real é criada
só no Alembic. Documentado no ERD/`MODELO-RELACIONAL.md`.

## 4. Migration Alembic

Nova revisão `k1f2a3b4c5d6` (slug `add_pks_fks_and_uuid_user_id`), `down_revision = 'j0e1f2a3b4c5'`
(head atual). Atualizar `_HEAD` no teste de migrations.

**upgrade():**
1. **PKs** — comentário confirmando que já existem (sem DDL). Sondagem opcional via `inspector`.
2. **user_id → uuid** — para cada `(personas, grupos_persona, entrevistas, preview_personas)`:
   `ALTER TABLE personas.<t> ALTER COLUMN user_id TYPE uuid USING user_id::uuid`.
   (Sondagem de segurança antes: `SELECT count(*) ... WHERE user_id IS NOT NULL AND user_id !~ '^[0-9a-f-]{36}$'` → se >0, abortar com mensagem clara — evita falha crua do ALTER.)
3. **FKs `NOT VALID`** — `op.create_foreign_key(name, filha, pai, [col], [ref], ondelete='RESTRICT',
   source_schema='personas', referent_schema='personas' | 'public', ...)`. `create_foreign_key`
   não expõe `NOT VALID` → usar `op.execute("ALTER TABLE ... ADD CONSTRAINT ... FOREIGN KEY ...
   REFERENCES ... ON DELETE RESTRICT NOT VALID")` para as 12.
4. **VALIDATE best-effort** — para cada constraint, dentro de SAVEPOINT:
   ```python
   conn = op.get_bind()
   for name, table in CONSTRAINTS:
       try:
           with conn.begin_nested():
               conn.execute(text(f'ALTER TABLE personas.{table} VALIDATE CONSTRAINT "{name}"'))
       except Exception as e:
           log.warning("VALIDATE %s falhou (órfãos?), mantida NOT VALID: %s", name, e)
   ```

**downgrade():** dropar as 12 FKs (`op.drop_constraint`) e reverter `user_id` para
`varchar(36)` (`ALTER COLUMN ... TYPE varchar(36) USING user_id::text`). PKs intactas.

Nomes de constraint: `fk_<tabela>_<coluna>` (ex.: `fk_respostas_entrevista_entrevista_id`,
`fk_personas_user_id`).

## 5. Impacto em delete (RESTRICT)

| Fluxo | Efeito | Ação |
|-------|--------|------|
| Apagar entrevista | Soft-delete (`deletado_em`) — sem hard delete | Nenhum |
| Apagar grupo | `repositories.py:320` zera `personas.grupo_id` antes | Nenhum (compatível) |
| `delete respostas by entrevista_id` (`:596`) | Respostas são folha | Nenhum |
| **Apagar persona** (`:172` bulk / `deletar`) com respostas/status | **Bloqueado** por RESTRICT | Documentar + teste (T05); comportamento aceito (D3) |

## 6. Testes

- pg (`-m pg`, banco descartável `PERSONAS_QUALI_TEST_DB`):
  - `test_migrations.py`: `_HEAD` novo; `upgrade head` + assert FKs (`information_schema.
    table_constraints`/`key_column_usage`) + `user_id` uuid; `downgrade` volta a varchar.
  - navegação ORM (`entrevista.respostas`, `persona.grupo_rel`, back-refs).
  - RESTRICT: apagar persona com resposta levanta `IntegrityError`.
- Regressão: suíte atual permanece verde (garantido por não haver `ForeignKey` no ORM).

## 7. Gate

```bash
cd apps/api-personas-quali
PERSONAS_QUALI_TEST_DB=postgresql://...:55432/... .venv/bin/pytest -m pg -q   # relacional/migration
.venv/bin/pytest -q                                                          # suíte completa
```
