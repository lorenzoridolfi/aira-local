# api-ai-squad-v4-admin — Design

**Spec**: [`spec.md`](spec.md) · **Decisões**: [`context.md`](context.md) · **Comportamento**: [`v3-reference.md`](v3-reference.md)
**Status**: Approved

## Arquitetura

Novo módulo `app/modules/admin` no monólito modular do v4, com as quatro camadas. Ele não importa `orchestration` nem `dossiers`. O que precisa deles passa por portas próprias, ligadas no `bootstrap`.

```mermaid
graph LR
  subgraph admin
    R[interfaces/http<br/>/api/v1/admin/*] --> UC[application<br/>use cases]
    UC --> D[domain<br/>bodies, canonical, rules]
    UC --> P[(ports)]
    I[infrastructure<br/>SQL ai_crew] -.implements.-> P
  end
  P -.ExecutableWorkflowView.-> B{{bootstrap}}
  P -.CatalogChangeListener.-> B
  P -.DossierSliceSync.-> B
  B --> O[orchestration<br/>WorkflowRepository + RedisCatalogCache]
  B --> DS[dossiers<br/>AddDocument / ingestão]
```

## Componentes

### domain (`admin/domain`)

- `scope.py`: `LibraryScope(tenant_id: str | None)`. `None` significa o acervo compartilhado.
- `entities.py`: `EntityKind` (`AGENT`→`expert`, `METHOD`, `DOSSIER`, `SQUAD`) e os corpos como dataclasses imutáveis:
  - `AgentBody` (+`AgentMethodLink`, `AgentDossierLink`, `AgentSliceLink`);
  - `MethodBody` (+`output_schema`);
  - `DossierBody` (+`DossierSlice`);
  - `SquadBody` (+`SquadRole`, `SquadPhase` com `completion_criteria`, `SquadMember`).
  - Campos e enums seguem a v3 (`v3-reference.md` §1), mais os de execução (EXEC-01..03).
- `rules.py`: validações de domínio independentes de HTTP:
  - slug, nome não vazio, itens repetidos, membro em papel inexistente, `budget ≥ 0`;
  - fatias omitidas no PUT do dossiê;
  - `output_schema` precisa ser `type: object`. A checagem de JSON Schema válido usa a porta `SchemaChecker`.
- `canonical.py`: `canonical(body) -> JsonObject`, com as ordenações da v3 §2.5, e `content_hash(body)` (SHA-256, mesmo formato da v3).
- `sheet.py`: `Sheet(body, version, status, updated_at, published_at, extra)` e `Summary`.
- `results.py`: `SaveAction` (`created`, `new_version`, `draft_saved`, `unchanged`), `SaveResult`, `Reference(entity, slug, name)`.
- `errors.py`: `SlugTakenError` e `SlugArchivedError` (subclasses de `ConflictError`), `InvalidReferenceError` (`ValidationError` com a lista de faltas), `InUseError` (`ConflictError` com `references`).

### application (`admin/application`)

**Portas de saída**
- `LibraryUnitOfWork`, com:
  - `identities.lock(kind, slug, scope) -> IdentityRow | None`;
  - `reader` (`list_page`, `sheet`, `slices_of`);
  - `writer` (`create_identity`, `rewrite_draft`, `insert_published_version`, `replace_edges`, `save_slices`, `save_settings`);
  - `references.resolve(kind, body, scope) -> ResolvedRefs | list[str]`;
  - `usage.who_uses(kind, identity_id) -> list[Reference]`;
  - `archive`/`restore`;
  - `workflow_versions` (`list`, `get`, `publish`, `activate`, `publish_gate`).
- `ExecutableWorkflowView`: `get(squad_version_id, scope) -> ExecutableWorkflow | None`. Implementado no bootstrap a partir do `WorkflowRepository` do orchestration.
- `CatalogChangeListener`: `changed(kind, slug, scope)`. No bootstrap invalida o `RedisCatalogCache`; sem Redis é no-op.
- `DossierSliceSync`: `slices_changed(dossier_id, slices)`. No bootstrap chama o `AddDocument` do dossiers (checksum deduplica, a ingestão roda em segundo plano).
- `SchemaChecker`: valida que um JSON Schema é bem formado.

**Casos de uso** (todos exigem `Principal` com a role `mjv-admin`)
- `ListEntities(kind)`, `GetEntity(kind)`, `ArchiveEntity(kind)`, `RestoreEntity(kind)`.
- `SaveEntity(kind)`: o algoritmo da v3 §2 numa transação:
  1. trava a identidade;
  2. checa existência (409 ou 404);
  3. resolve as referências (422);
  4. confere a completude das fatias;
  5. compara pelo canônico (`unchanged`);
  6. aplica herdados;
  7. reescreve o rascunho ou insere vN+1;
  8. grava arestas, fatias e settings.

  Depois do commit, `CatalogChangeListener` e (dossiê) `DossierSliceSync`. A falha desses dois só gera log.
- `GetWorkflow`, `GetWorkflowVersion`, `PublishWorkflowVersion` (INV-11 + ao menos uma fase), `ActivateWorkflowVersion` (só publicada).

### infrastructure (`admin/infrastructure`)

- `persistence/tables.py`: `Table` Core do `ai_crew` que o admin usa, com metadata própria e só leitura do schema existente. As `orch_*_settings` vêm por nome; nenhuma migração nova.
- `persistence/{reader,writer,references,usage,workflow_versions,unit_of_work}.py`: SQL fiel à v3 (`v3-reference.md` §1–3, §5–6):
  - versão vigente por `LATERAL`;
  - escopo `tenant_id IS NULL` ou `= :t`;
  - referências resolvidas no compartilhado mais o do cliente (cliente vence) quando o escopo é de cliente;
  - "em uso" de qualquer dono;
  - `IntegrityError` dos índices de slug e de sequência vira `SlugTakenError` / `ConcurrentModificationError`;
  - trigger INV-10 vira `InvalidTransitionError`.

### interfaces (`admin/interfaces/http`)

- `dependencies.py`: `require_mjv_admin` devolve `(Principal, LibraryScope)`. O escopo vem do `x-customer-id` ou é `None` (compartilhado). É independente do `TenantResolver` das rotas de execução, porque lá a ausência do header significa o tenant do claim.
- `schemas.py`: Pydantic `extra="forbid"`. Os nomes dos campos seguem o contrato da v3 (`slug`, `archetype`, `members`…) e `group` é aceito como alias de `group_label`. A resposta de escrita é `{slug, version, status, action}`. As páginas têm o formato `{items, next_cursor}`, como no v4. Todo modelo tem exemplo.
- Routers: `agents_router`, `methods_router`, `dossiers_router` e `squads_router`, montados por uma função pequena que recebe o kind e os modelos, para não divergir entre entidades (a mesma ideia da fábrica da v3, no padrão do v4). Mais o `workflows_router`.
- Problemas RFC 9457. `InUseError` usa a extensão `referenced_by`.

### Remoções (A-1, DOS-A-02)

- **orchestration:** sai o `catalog_router`, o `catalog_schemas`, o `ManageCatalog` (portas inbound e use case), o `CatalogWriter` (porta, adaptador e fake) e os testes deles. A leitura (`WorkflowRepository`, `CatalogRepository`, projeção e cache) fica.
- **dossiers:** sai `POST /api/v1/dossiers`. O `CreateDossier` passa a ser chamado pelo admin via porta, ou é absorvido pelo `SaveEntity(DOSSIER)` (o dossiê do admin cria a linha `orch_dossier_ingestion` pela `DossierSliceSync`).
- **`scripts/seed_catalog.py`:** passa a usar os casos de uso do admin.

## Decisões técnicas

| ID | Decisão | Motivo |
| --- | --- | --- |
| AD-1 | Autorização pela role `mjv-admin` no token, não por escopo configurável | A-2: "somente mjv-admin", sem brecha via `ROLE_SCOPES` |
| AD-2 | `action` em inglês (`created`, `new_version`, `draft_saved`, `unchanged`) e `referenced_by` | Identificadores do v4 em inglês; os valores mapeiam 1:1 os da v3 |
| AD-3 | Settings de execução (`output_schema`, `max_tool_calls`, `completion_criteria`) nos corpos das entidades, gravadas por versão | Viajam com a versão e entram no "nada mudou"; o workflow só lê (A-5) |
| AD-4 | `orch_expert_settings.system_prompt` deixa de ser escrito | `persona` já é o system prompt (C-3); evita duas fontes |
| AD-5 | Listas paginadas por cursor, ordenadas por slug | Padrão do v4 (a v3 devolvia tudo) |
| AD-6 | `x-customer-id` sem atribuição a validar (mjv-admin) | Paridade com TD-3 do v4 |
| AD-7 | Sem migração nova | Tudo já existe no `ai_crew` + `orch_*` |

## Testes

- **Unit:** domínio (canônico, regras) e casos de uso com um `InMemoryLibrary` em `tests/fakes` que implementa as portas com a mesma semântica.
- **Integration:** adaptadores SQL sobre o dump do `ai_crew` com dados semeados. Cobre versão vigente, rascunho ao lado da publicada, INV-08/10, corrida de slug, "em uso" de qualquer dono, escopo de cliente e fatias.
- **e2e:** paridade com os cenários de `apps/api-ai-squad/tests/test_pg_routes_v3_*.py` e `test_routes_v3_borda.py`. Inclui também o fluxo method → agent → squad → publish → `POST /runs` → `COMPLETED`.
