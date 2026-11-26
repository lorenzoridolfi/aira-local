# Spec — PK/FK e mapeamento relacional das entidades (api-personas-quali)

## Contexto

As entidades do schema `personas` (app `apps/api-personas-quali`) **têm PK** (`id`/`key`
com `primary_key=True` na DDL Alembic), mas **não têm FK nem `relationship()`**: as colunas
`entrevista_id`, `persona_id`, `grupo_id`, `user_id` são `varchar(36)` soltas, indexadas, e as
relações existem só **implicitamente** nos JOINs das queries.

O schema é um **drop-in compartilhado** com o app legado (`api-personas-sinteticas-quali`) — o
header de `models.py` avisa "NÃO alterar a DDL aqui: governada pelo histórico Alembic". Portanto
qualquer FK passa a valer para **ambos** os apps. `user_id` foi remapeado (migration
`j0e1f2a3b4c5`) para `public.users.id` (Prisma/api-app), que é **`uuid`** — logo cross-schema.

## Objetivo

1. **Documentar** o modelo relacional (ERD + mapa coluna→referência, cardinalidade, on-delete).
2. **Mapear** as relações intra-schema no ORM via `relationship()`.
3. **Criar as FKs** (e alinhar tipos onde necessário) via migration Alembic.
   PKs já existem — apenas confirmar/documentar; nenhuma PK a criar.

## Decisões do usuário (discuss)

| # | Decisão | Escolha |
|---|---------|---------|
| D1 | Escopo das FKs | Intra-schema **+** cross-schema `user_id → public.users.id` |
| D2 | Linhas órfãs | `ADD CONSTRAINT ... NOT VALID` + `VALIDATE` best-effort (deploy nunca quebra) |
| D3 | `ON DELETE` | `RESTRICT` |
| D4 | `user_id` (varchar) vs `public.users.id` (uuid) | **Alinhar tipo**: `ALTER COLUMN user_id TYPE uuid USING user_id::uuid` + criar FK |

## Requisitos

- **FR-01** — Documentar o modelo relacional das 10 tabelas do schema `personas`: ERD (mermaid),
  tabela coluna-filha → tabela/coluna-pai, cardinalidade e `on-delete`. Entregável versionado em
  `apps/api-personas-quali/docs/MODELO-RELACIONAL.md`.
- **FR-02** — Mapear as **8 relações intra-schema** no ORM (`models.py`) com `relationship()`
  usando `primaryjoin` + `foreign()` + `viewonly=True` (navegação bidirecional). **Não** adicionar
  `ForeignKey` na coluna (evita que `metadata.create_all` — usado nos testes — imponha a FK e
  quebre testes que inserem filhos órfãos, além de manter a filosofia `NOT VALID`).
- **FR-03** — Confirmar que todas as PKs existem (`settings.key`; `id` em personas, entrevistas,
  respostas_entrevista, sinteses_entrevista, sinteses_perguntas, sinteses_gerais_entrevista,
  preview_personas, entrevista_persona_status, grupos_persona). Nenhuma criação; documentar no
  cabeçalho da migration.
- **FR-04** — Alinhar `user_id` para `uuid` em `personas`, `grupos_persona`, `entrevistas`,
  `preview_personas` via `ALTER COLUMN ... TYPE uuid USING user_id::uuid`. Refletir no ORM com
  `Uuid(as_uuid=False)` (Python continua vendo `str`; domínio e mappers inalterados).
- **FR-05** — Criar via migration Alembic as **12 FKs** abaixo, todas `ON DELETE RESTRICT`,
  adicionadas como `NOT VALID`:
  - Intra-schema (8): `personas.grupo_id→grupos_persona.id`; `respostas_entrevista.entrevista_id→entrevistas.id`;
    `respostas_entrevista.persona_id→personas.id`; `sinteses_entrevista.entrevista_id→entrevistas.id`;
    `sinteses_perguntas.entrevista_id→entrevistas.id`; `sinteses_gerais_entrevista.entrevista_id→entrevistas.id`;
    `entrevista_persona_status.entrevista_id→entrevistas.id`; `entrevista_persona_status.persona_id→personas.id`.
  - Cross-schema (4): `personas.user_id`, `grupos_persona.user_id`, `entrevistas.user_id`,
    `preview_personas.user_id` → `public.users.id`.
- **FR-06** — `VALIDATE CONSTRAINT` de cada FK em passo separado, **best-effort**: cada VALIDATE
  isolado por SAVEPOINT; se falhar por órfão, logar aviso e seguir (constraint permanece `NOT VALID`,
  válida para escritas novas). O deploy nunca aborta por dado legado.
- **FR-07** — Manter a suíte de teste verde e cobrir o novo comportamento:
  - Atualizar `_HEAD` em `tests/integration/test_migrations.py` para a nova revisão.
  - Teste (pg) que aplica `upgrade head` e confirma: FKs presentes em `personas` (via
    `information_schema`), colunas `user_id` do tipo `uuid`, e `downgrade` reversível.
  - Teste (pg) de navegação ORM (`entrevista.respostas`, `persona.grupo`, etc.).
  - Confirmar que os testes que inserem filhos órfãos continuam passando (garantido por FR-02).

## Não-objetivos / Restrições

- **NR-01** — Não alterar a **estrutura** de `public.users` (Prisma/api-app). A FK referencia; não
  modifica.
- **NR-02** — **Nenhuma FK em `tenant_id`**: o tenant all-zeros (`0000…`) não existe em
  `public.tenants` → uma FK falharia. Fora de escopo.
- **NR-03** — Testes só contra banco **descartável** (`PERSONAS_QUALI_TEST_DB`); o `conftest`/`.env`
  resolve `DATABASE_URL` para o RDS dev via Secret Manager — nunca rodar destrutivo no RDS.
- **NR-04** — `preview_personas.grupo` é texto livre (sem `grupo_id`) → sem FK.

## Riscos

- **RK-01** (alto) — FK cross-schema exige privilégio `REFERENCES` em `public.users` para o role da
  migration; validar no RDS dev antes do deploy.
- **RK-02** (alto) — `ALTER ... TYPE uuid USING user_id::uuid` **falha** se houver `user_id`
  não-nulo que não seja uuid válido. Mitigar: a `j0e1f2a3b4c5` já removeu órfãos e remapeou para
  ids de `public.users`; ainda assim, checar dados antes (query de sondagem no cabeçalho da task).
- **RK-03** (médio) — Schema drop-in: as FKs passam a valer para o app **legado**. Confirmar que o
  legado não insere filhos órfãos nem apaga persona com respostas.
- **RK-04** (médio) — `ON DELETE RESTRICT` bloqueia apagar **persona** que tenha
  `respostas_entrevista`/`entrevista_persona_status` (hoje o delete é direto). Comportamento aceito
  (D3); documentar e cobrir com teste. Entrevista é soft-delete → sem impacto nos filhos dela.

## Traceability

| Req | Task | Status |
|-----|------|--------|
| FR-01 | T01 | ✅ `docs/MODELO-RELACIONAL.md` |
| FR-02, FR-04 (ORM) | T02 | ✅ `models.py` (relationship + Uuid) |
| FR-03, FR-04 (DB), FR-05, FR-06 | T03 | ✅ migration `k1f2a3b4c5d6` |
| FR-07 | T04 | ✅ `test_migrations.py` + `test_relacionamentos.py` |
| RK-04 | T05 | ✅ teste RESTRICT + nota STATE (D-PFK-01) |

**Gate:** `225 passed` (pg via `pq-test-pg` :55432).
