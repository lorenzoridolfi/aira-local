# CRUD v3 do corpus `ai_crew`: design

Spec: `spec.md`. Decisões: `context.md`.

## Arquitetura

```mermaid
flowchart LR
  GW[api-gateway /squad/*] --> R["v3/routes/{squads,agents,methods,dossiers}.py"]
  R --> A["v3/auth.py<br/>exigir_mjv_admin"]
  R --> S["v3/schemas.py<br/>corpos + respostas (sem model)"]
  R -->|db.read / db.write + run_sync| L["ai_crew/leitura.py<br/>listar · ficha · resolver ativo"]
  R -->|run_sync| W["ai_crew/escrita.py<br/>gravar_&lt;ent&gt; · arquivar · restaurar"]
  W --> V["versioning.plan()/publish()"]
  W --> U["ai_crew/uso.py<br/>quem referencia (P-5)"]
  L & W & U --> DB[(ai_crew.*)]
```

### Onde mora cada coisa

| Arquivo | Novo? | Papel |
|---|---|---|
| `alembic/versions/<rev>_ai_crew_arquivamento.py` | novo | Adiciona `archived_at` (timestamptz), `archived_by` (text) e o índice parcial `ix_<ent>_ativo (slug) WHERE archived_at IS NULL` a `expert`, `method`, `dossier` e `squad`. `down_revision = c9f2a7d31b04`. Nenhuma linha muda de estado. |
| `src/ai_crew/models.py` | edita | Um `ArquivavelMixin` com as 2 colunas e o índice, aplicado às 4 identidades. |
| `src/ai_crew/leitura.py` | novo | SQL de leitura: `listar(conn, ent)`, `ficha(conn, ent, slug)`, `id_ativo(conn, ent, slug)`. Tudo filtrado por `tenant_id IS NULL AND archived_at IS NULL`, com a versão vigente de `scoping.versao_efetiva`. **Nenhum `SELECT` de `model` nem de `quality_gate_judge_model`**: fica fora do SQL, não é removido depois. |
| `src/ai_crew/uso.py` | novo | `quem_usa(conn, ent, ident_id) -> list[Referencia]`, com as 4 consultas de R15 sobre a versão vigente (`published_version_id`, senão o rascunho) de identidades ativas. |
| `src/ai_crew/escrita.py` | novo | `gravar(conn, ent, doc, *, sub, criar: bool) -> ResultadoGravacao`, `arquivar(conn, ent, slug, sub)` e `restaurar(conn, ent, slug)`. Exceções: `SlugTomado`, `SlugArquivado`, `NaoEncontrado`, `EmUso(refs)`, `ReferenciaInvalida`, `VersaoConcorrente`. |
| `src/ai_crew/scoping.py` | edita | `AND i.archived_at IS NULL` em `experts_visiveis` e `experts_do_acervo` (R18). |
| `src/v3/__init__.py` | novo | Docstring do pacote: o que a v3 é, D-1..D-4 e o R-3 (ALB). |
| `src/v3/auth.py` | novo | `exigir_mjv_admin(request, sub=Depends(get_current_user_id))`, que lê `x-app-roles` (CSV) e compara com `tenant.MJV_ADMIN_ROLE`. |
| `src/v3/schemas.py` | novo | Corpos (`_Corpo`, `extra="forbid"`) e respostas das 4 entidades. |
| `src/v3/routes/_crud.py` | novo | A fábrica `montar_router(entidade, CorpoModel, ResumoModel, FichaModel, para_doc)` que gera as 6 rotas. As 4 entidades diferem no **dado**, não no fluxo, e escrever 24 handlers à mão garantiria divergência entre elas. |
| `src/v3/routes/{squads,agents,methods,dossiers}.py` | novo | Cada um é uma chamada da fábrica, mais o `para_doc` (corpo → documento) da entidade. |
| `src/main.py` | edita | `include_router` das 4 com `prefix=f"{API_PREFIX}/v3"`: +5 linhas. |

Pacote `v3/` separado, e não `routes/v3_*.py`, pelo mesmo motivo do `v2/`: isola nomes e deixa
explícito o que é da versão.

## Escrita: um fluxo para as 4 entidades

```
gravar(conn, ent, doc, sub, criar):
  1. linha = SELECT id, archived_at FROM <ent> WHERE slug=:s AND tenant_id IS NULL FOR UPDATE
       criar  & linha ativa     → SlugTomado (409)
       criar  & linha arquivada → SlugArquivado (409, "use restore")
       !criar & (sem linha | arquivada) → NaoEncontrado (404)
  2. refs = resolver_referencias(doc)   # slug → id, só ATIVOS e compartilhados; faltou → ReferenciaInvalida(422)
     validações cruzadas antes de qualquer INSERT (INV-05, PK duplicada, fatia inexistente)
  3. herdados = model / quality_gate_judge_model da versão vigente (None na criação)   # P-2
  4. hash = sha256(json canônico do payload + arestas por slug)    # herdados FORA do hash
  5. estado = versão publicada corrente, rascunho, max_version
       hash == hash da publicada e sem rascunho → inalterado (R9)
       há rascunho → UPDATE do rascunho (conteúdo + hash) e depois versioning.publish()   (R8)
       senão       → INSERT vN+1 status='published', published_at=now()                  (R7)
     UPDATE <ent> SET published_version_id = nova
  6. arestas da versão nova (DELETE + INSERT, só nas linhas desta versão)
     IntegrityError em uq_<ent>_version_seq → VersaoConcorrente (409)
```

- **O `FOR UPDATE` no passo 1** serializa dois `PUT` do mesmo slug, porque o segundo espera o
  commit do primeiro. `VersaoConcorrente` sobra como rede de proteção, não como caminho normal.
- **Reuso:** o passo 5 reaproveita a lógica de `writer._gravar_versao` e `_apontar_publicada`,
  que já sabem montar o INSERT por família (`FAMILIAS`). As arestas do agente, do método e do
  squad seguem a forma de `writer._arestas`, e as do squad a de `writer._filhas_do_squad`.
  Onde a função existente estiver presa ao `bundle` do ingestor, `escrita.py` escreve a própria
  versão, fina e por identidade, **sem mudar o comportamento do ingestor**. A suíte
  `test_pg_ai_crew_ingest` é a guarda disso.
- **O dossiê** grava a identidade e a versão e depois, para cada fatia, garante a identidade de
  `dossier_slice (dossier_id, filename)` e aplica o mesmo passo 5 **por fatia**, com hash
  próprio. Uma fatia que já existe e não veio no corpo gera 422 (P-4). O hash do dossiê cobre
  os campos dele e a lista de `filename`s.
- **Squad:** papéis, fases e membros vão para `squad_role`, `squad_phase` e `squad_expert`,
  nessa ordem (INV-05: não existe assento sem papel). `quality_gate_rubric` vai para
  `squad_method` e `readout_template` para `squad_visual_artifact`. `origin` vale `panel` na
  criação e é preservado no `PUT`.

## Leitura

A ficha é montada com uma consulta por família de aresta, sobre o `version_id` vigente. As
arestas saem **por slug** (JOIN na identidade alvo). O resumo da lista traz `slug`, `name`,
`version`, `status`, `updated_at` (o `created_at` da versão vigente) e um campo característico
por entidade: `archetype` no agente, `kind` no método, número de fatias no dossiê,
`origin`/número de membros no squad.

## Arquivamento

`arquivar` roda `SELECT … FOR UPDATE`, depois `uso.quem_usa`, e então `UPDATE archived_at`,
tudo na mesma transação. `restaurar` é um `UPDATE … WHERE archived_at IS NOT NULL RETURNING id`,
e zero linhas vira 404.

## Erros → HTTP

| Exceção | Status | Corpo |
|---|---|---|
| sem `x-user-sub` | 401 | texto único do `tenant.py` |
| sem `mjv-admin` | 403 | `"requer mjv-admin"` |
| pydantic / slug ≠ caminho / `ReferenciaInvalida` | 422 | nomeia o campo ou a referência |
| `NaoEncontrado` | 404 | |
| `SlugTomado`, `SlugArquivado`, `VersaoConcorrente` | 409 | mensagem |
| `EmUso` | 409 | `{"detail": "...", "referenciado_por": [{entidade, slug, name}]}` |
| banco fora | 503 | `routes._guard` |

## Testes

| Arquivo | Banco? | Cobre |
|---|---|---|
| `tests/test_routes_v3_borda.py` | não | R4, R11 (forma), R19, R20, R21 nas respostas de erro. Com o `db` dublado, prova a ordem 401 → 403 → 422 nas 24 rotas (parametrizado). |
| `tests/test_pg_ai_crew_arquivamento_schema.py` | pg | a migration: colunas, índice parcial, upgrade/downgrade. |
| `tests/test_pg_routes_v3_agents.py` | pg | R1–R3, R5–R10, R12–R18, R22 |
| `tests/test_pg_routes_v3_methods.py` | pg | idem para método, incluindo `visual_artifact_path` e o uso por agente e por squad |
| `tests/test_pg_routes_v3_dossiers.py` | pg | idem, incluindo fatias, P-4 e o uso via fatia |
| `tests/test_pg_routes_v3_squads.py` | pg | idem, incluindo INV-05, membro duplicado, promoção de rascunho (R8) e herança de `quality_gate_judge_model` (R13) |
| `tests/test_nao_vaza_llm.py` | não | caso novo: a ficha do agente e a do squad, com `model` preenchido no banco dublado, não o devolvem |

Os testes `pg` reusam o molde do `client` de `test_pg_routes_studio.py` (lifespan ativo, com o
`with`) e o `prepared_db`.
