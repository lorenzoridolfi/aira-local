# Tasks — PK/FK e mapeamento relacional (api-personas-quali)

Base: `apps/api-personas-quali`. Head Alembic atual: `j0e1f2a3b4c5`.
Gate pg exige `PERSONAS_QUALI_TEST_DB` (banco descartável; nunca RDS).

---

## T01 — Doc do modelo relacional (ERD + mapa) [P]

- **What:** Criar `docs/MODELO-RELACIONAL.md` com o ERD (mermaid) + tabela coluna-filha →
  pai/coluna, cardinalidade, `on-delete`, e a nota "PKs já existem; `tenant_id` sem FK;
  `user_id` cross-schema→`public.users`".
- **Where:** `apps/api-personas-quali/docs/MODELO-RELACIONAL.md`
- **Depends on:** —
- **Reuses:** ERD e mapa da §1/§2 de `design.md`.
- **Done when:** arquivo existe, ERD renderiza (mermaid válido), 12 FKs e 10 PKs listadas.
- **Tests:** N/A (doc).
- **Gate:** revisão visual.
- **Req:** FR-01

## T02 — Relações no ORM + `user_id` uuid [Req FR-02, FR-04-ORM]

- **What:** Em `models.py`: (a) adicionar `relationship()` das 8 relações intra-schema com
  `primaryjoin` + `foreign()` + `viewonly=True` e back-refs (nomes da §3 do design; usar
  `grupo_rel` p/ não colidir com a coluna `grupo`); (b) trocar o tipo das colunas `user_id`
  (personas, grupos_persona, entrevistas, preview_personas) de `String(36)` para
  `Uuid(as_uuid=False)`. **Não** adicionar `ForeignKey` em nenhuma coluna.
- **Where:** `src/personas_quali/adapters/persistence/models.py`
- **Depends on:** —
- **Reuses:** padrão de `relationship` da §3; mappers/domínio permanecem intactos (Python vê `str`).
- **Done when:** import OK; `metadata.create_all` continua **sem** emitir FK; navegação disponível.
- **Tests:** coberto em T04 (navegação + suíte existente verde).
- **Gate:** `.venv/bin/pytest -q` (suíte inteira segue verde; nenhum teste órfão quebra).
- **Req:** FR-02, FR-04 (lado ORM)

## T03 — Migration Alembic: user_id→uuid + 12 FKs (NOT VALID + VALIDATE) [Req FR-03/04/05/06]

- **What:** Nova revisão `down_revision='j0e1f2a3b4c5'`:
  1. Cabeçalho confirmando PKs existentes (sem DDL).
  2. Sondagem de segurança: abortar com mensagem clara se houver `user_id` não-nulo não-uuid.
  3. `ALTER COLUMN user_id TYPE uuid USING user_id::uuid` nas 4 tabelas.
  4. `ADD CONSTRAINT fk_<t>_<col> ... ON DELETE RESTRICT NOT VALID` para as 12 FKs (via
     `op.execute`, pois `create_foreign_key` não expõe NOT VALID).
  5. `VALIDATE CONSTRAINT` best-effort por FK, cada uma em `conn.begin_nested()` (SAVEPOINT),
     logando aviso e seguindo em caso de órfão.
  6. `downgrade()`: drop das 12 FKs + `ALTER user_id TYPE varchar(36) USING user_id::text`.
- **Where:** `alembic/versions/<nova>_add_pks_fks_and_uuid_user_id.py`
- **Depends on:** T02 (tipos do ORM alinhados ao DDL)
- **Reuses:** estilo das migrations existentes; `DEV_TENANT_ID` não se aplica (sem FK em tenant_id).
- **Done when:** `alembic upgrade head` aplica no banco descartável; 12 FKs presentes; `user_id`
  uuid; `downgrade` reverte sem erro.
- **Tests:** T04.
- **Gate:** parte de `pytest -m pg`.
- **Req:** FR-03, FR-04 (DB), FR-05, FR-06

## T04 — Testes de integração (migration + navegação ORM) + head [Req FR-07]

- **What:** (a) Atualizar `_HEAD` em `tests/integration/test_migrations.py` para a nova revisão;
  (b) assert (via `information_schema`) das 12 FKs em `personas` e `user_id` = `uuid` após
  `upgrade head`; assert `downgrade` volta a `varchar`; (c) teste de navegação ORM
  (`entrevista.respostas`, `persona.grupo_rel`, back-refs); (d) confirmar que os testes com filhos
  órfãos (`test_services.py`, `test_routes.py`, `test_sintese_service.py`, `test_repositories.py`)
  seguem verdes.
- **Where:** `tests/integration/test_migrations.py`, novo `tests/integration/test_relacionamentos.py`
- **Depends on:** T02, T03
- **Reuses:** fixtures `engine`/`prepared_db`/`uow` do `conftest.py`; dublê `public.users` já é uuid.
- **Done when:** `pytest -m pg` verde incluindo os novos asserts; suíte completa verde.
- **Tests:** os próprios.
- **Gate:** `PERSONAS_QUALI_TEST_DB=... .venv/bin/pytest -m pg -q` **e** `.venv/bin/pytest -q`.
- **Req:** FR-07

## T05 — RESTRICT no delete de persona: verificar + cobrir [Req RK-04]

- **What:** Confirmar o comportamento: apagar persona com `respostas_entrevista`/
  `entrevista_persona_status` passa a levantar `IntegrityError`. Adicionar teste que documenta
  isso; garantir que grupo-delete (zera `grupo_id` antes) e delete-respostas-by-entrevista seguem
  funcionando. Se algum fluxo de produto exigir apagar persona usada, registrar como decisão/
  follow-up em `STATE.md` (não implementar mudança de produto aqui).
- **Where:** `tests/integration/test_relacionamentos.py` (ou test de repositório) + nota em
  `.specs/project/STATE.md`
- **Depends on:** T03
- **Reuses:** repositórios de persona/grupo existentes.
- **Done when:** teste de RESTRICT verde; delete de grupo e de respostas confirmados; nota em STATE.
- **Tests:** os próprios.
- **Gate:** `pytest -m pg -q`.
- **Req:** RK-04

---

## Ordem / paralelismo

```
T01 [P] ─────────────────────────────┐
T02 ──► T03 ──► T04 ──► T05           │  (T01 independente, pode ir em paralelo)
```

- **T01** paralelo a tudo.
- **T02 → T03 → T04 → T05** sequenciais (tipo ORM antes da migration; testes depois de ambos).

## Gate final (Build)

```bash
cd apps/api-personas-quali
PERSONAS_QUALI_TEST_DB=postgresql://user:pass@localhost:55432/pqtest .venv/bin/pytest -q
```
Antes do deploy no RDS dev: validar privilégio `REFERENCES` em `public.users` (RK-01) e sondar
`user_id` não-uuid (RK-02).
