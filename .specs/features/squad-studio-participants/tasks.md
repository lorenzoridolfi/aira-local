# Participantes do Squad Studio: tarefas

**Design:** `design.md` · **Spec:** `spec.md` · **Decisões:** `context.md`
**Status:** Draft
**Data:** 2026-09-30

---

## Antes de começar

- **A árvore de trabalho de `feat/squad_studio_crud` tem mudanças não commitadas**, inclusive
  migrations do `ai_crew` apagadas (`d1a4b7e92c05`, `f2b8c5a91d47`). A cabeça do Alembic que a T2
  usa como `down_revision` depende disso: é lida com `alembic heads` **no momento da T2**, não
  copiada deste documento.
- **Baseline vermelho do squad** (`TESTING.md:21`): o gate default tem 2 falhas conhecidas
  (`tests/v2/test_config_ancoras.py`) e o `-m pg` tem 59. Toda comparação é por **conjunto de IDs**
  de teste, nunca por total. Cada tarefa de backend registra o conjunto antes e depois.
- **Gate do web** (`TESTING.md`, `L-WEBGATE`): `npx vitest run --testTimeout=30000` e
  `pnpm typecheck`. `pnpm lint` não roda no web.

### Comandos de gate

| Nome | Comando |
|---|---|
| squad-quick | `cd apps/api-ai-squad && .venv/bin/pytest -q` |
| squad-pg | `cd apps/api-ai-squad && AWS_SECRET_ARN= AWS_SECRET_NAME= AI_SQUAD_TEST_DB=postgresql://aira:aira@localhost:5432/aira_ai_squad_test .venv/bin/pytest -m pg -q` |
| web-quick | `cd apps/web && npx vitest run --testTimeout=30000 <arquivos da tarefa>` |
| web-build | `cd apps/web && npx vitest run --testTimeout=30000 && pnpm typecheck && pnpm build` |

---

## Plano de execução

### Fase 0: verificação (bloqueia a T2)

```
T0
```

### Fase 1: base do backend

```
T1 ──→ T2            (-m pg: sequencial)
T3 [P]               (unitário)
T4 [P]               (unitário)
```

### Fase 2: leitura e rota (sequencial, `-m pg`)

```
T2, T3 ──→ T5 ──→ T6
            T4 ──┘
T2 ──→ T7 [P]        (docs)
```

### Fase 3: front (pode começar junto com a Fase 1; o contrato vem do design)

```
T8 ──┬→ T9  [P]
     └→ T10 [P]
T11 [P]
T12 [P]
T9, T10, T11, T12 ──→ T13
```

### Fase 4: integração

```
T6, T13 ──→ T14
```

---

## Tarefas

### T0: Verificações no banco de dev e homolog

**What:** rodar as 5 consultas de T0 do design (`design.md`, seção T0) e registrar o resultado neste
arquivo, abaixo desta tarefa.
**Where:** nenhum arquivo de código. Resultado anotado aqui em `tasks.md`.
**Depends on:** nada
**Requirement:** SSP-11, SSP-13 (R-1, R-3, R-5)

**Tools:** MCP: NONE · Skill: NONE. **Precisa de acesso ao RDS de dev e homolog**: é o usuário
quem roda, ou autoriza explicitamente o uso da URL do secret. Só leitura.

**Done when:**
- [ ] T0-1: `SHOW server_version` ≥ 16 em dev e homolog. Se < 16, o design de B1 muda antes da T2.
- [ ] T0-2: `has_table_privilege('personas.personas','SELECT')` e o mesmo para
      `personas.grupos_persona` dão `true` com a credencial do squad.
- [ ] T0-3: o schema `personas` existe nos dois ambientes.
- [ ] T0-4: contagem de personas com grupo registrada. Se > ~2 mil, parar e rediscutir paginação (R-5).
- [ ] T0-5: fica para depois da T2 em dev (o `EXPLAIN` precisa da view). Anotar como pendente.

**Tests:** none · **Gate:** none

#### Resultado da T0 (2026-09-30)

**Status: parcial.** O banco local foi verificado. Dev e homolog estão **pendentes**, à espera de
autorização explícita e de credencial.

**Decisão do usuário (2026-09-30):** a execução segue no banco local. As colunas de dev e homolog
viram **checklist de pré-deploy**: elas bloqueiam o merge e o deploy da migration (T2), não o
código. O script está no scratchpad da sessão (`t0.py`); ele só lê e mostra a URL sem senha.

| Verificação | Local (`localhost:5432/aira_app`, usuário `aira`) | Dev (RDS) | Homolog |
|---|---|---|---|
| T0-1 versão ≥ 16 | ✅ `16.15`; `pg_input_is_valid` funciona | ⏳ | ⏳ |
| T0-2 leitura em `personas.*` | ✅ `SELECT` em `personas` e `grupos_persona`; `CREATE` em `ai_crew` | ⏳ | ⏳ |
| T0-3 schema `personas` existe | ✅ `ai_crew`, `crew`, `personas`, `public` | ⏳ | ⏳ |
| T0-4 volume | 6 personas, todas com grupo, 1 tenant; nenhum `dados` inválido; nenhuma persona sem grupo | ⏳ | ⏳ |
| T0-5 `EXPLAIN` | depois da T2 | depois da T2 | — |

**Observações:**
- Localmente os serviços usam o **mesmo** usuário (`aira`) nos dois schemas. É isso que faz T0-2
  passar aqui. Nos ambientes AWS isso precisa ser medido, não presumido.
- O container local roda Postgres **16.15**, embora o `docker-compose.yml` da raiz declare
  `postgres:17-alpine`: o container em uso não é o do compose atual. Não afeta a feature, porque as
  duas versões têm `pg_input_is_valid`.
- `ai_crew` local tem 2 agentes ativos e nenhum de tenant. Os testes de escopo precisam semear
  os próprios dados.
- **O banco descartável `aira_ai_squad_test` não existe.** Ele é pré-requisito do gate
  `squad-pg` da Fase 1: `CREATE DATABASE aira_ai_squad_test` no Postgres local.
- **Dev:** a única URL do RDS de dev na máquina está **comentada** em `apps/api-ai-squad/.env`.
  Ela não foi usada sem autorização explícita.
- **Homolog:** não há credencial na máquina.

---

### T1: Dublês de `personas.*` na suíte `-m pg`

**What:** `prepared_db` recria o schema `personas` com dublês de `grupos_persona` e `personas` antes
do `upgrade head`, e uma fixture nova `personas_doubles` limpa as duas tabelas por teste.
**Where:** `apps/api-ai-squad/conftest.py` (modifica `prepared_db`; adiciona `_PERSONAS_DDL` e
`personas_doubles`)
**Depends on:** nada
**Reuses:** `_PUBLIC_DDL` e `public_doubles` (`conftest.py:496-546`), `guard_not_rds`
**Requirement:** SSP-12

**Done when:**
- [ ] Ordem em `prepared_db`: `DROP ai_crew` → `DROP SCHEMA personas CASCADE` → cria schema e
      dublês → `upgrade head`.
- [ ] Os tipos dos dublês casam com a produção: `id`, `grupo_id` e `tenant_id` em `varchar(36)`;
      `nome`, `dados`, `label` e `description` em `text`; e `user_id uuid`. As colunas são só as
      que a view lê, mais as `NOT NULL` da produção.
- [ ] O comentário do bloco explica por que o dublê existe (molde do comentário de `_PUBLIC_DDL`).
- [ ] squad-pg: o conjunto de IDs que falham é **idêntico** ao de antes da mudança.

**Tests:** integration (`-m pg`) · **Gate:** squad-pg
**Commit:** `test(api-ai-squad): dublês do schema personas na suíte -m pg`

**Status (2026-09-30): implementada. Gate parcial.**
- Linha de base antes da mudança: 59 falhas / 494 aprovados em 1h53. As 59 são as conhecidas
  (`corpus_paridade` 25, `api_flow` 13, `loader` 9, `corpus_ingest` 6, `store_corpus` 3,
  `create_idempotency` 3).
- Depois da mudança: `test_pg_user_directory.py` + `test_pg_ai_crew_schema.py` com 30/30. O
  schema `personas` do banco de teste tem os tipos de produção.
- A rodada completa foi **interrompida a pedido do usuário** em ~13%. Até ali, o padrão de
  falhas era igual ao da linha de base. **Falta** comparar as listas completas: fica para a
  rodada única de `-m pg` no fim do backend.

---

### T2: Migration da view `ai_crew.v_participants`

**What:** migration nova que cria a view de B1, com downgrade que a remove.
**Where:** `apps/api-ai-squad/alembic/versions/<rev>_ai_crew_v_participants.py` (novo);
`apps/api-ai-squad/tests/test_pg_ai_crew_v_participants.py` (novo)
**Depends on:** T0 (T0-1 a T0-3), T1
**Reuses:** SQL de `design.md` B1; o `JOIN LATERAL` de `leitura.vigente` escrito literalmente;
`SCHEMA` de `ai_crew.models`
**Requirement:** SSP-11, SSP-13, SSP-05 (colunas), SSP-06 (arquivados e vigente)

**Done when:**
- [ ] `down_revision` = saída de `alembic heads` no dia.
- [ ] O docstring lista as colunas lidas de `personas.*` e o procedimento de R-2 (texto do design).
- [ ] Teste: as colunas da view são exatamente as de B1. Nenhuma se chama `model`, `persona`,
      `dados` ou `prompt_simulacao`.
- [ ] Teste: persona com `dados` inválido (`'{'`) aparece, com a demografia nula, e o `SELECT`
      não falha.
- [ ] Teste: persona sem `grupo_id` não aparece.
- [ ] Teste: agente arquivado não aparece; agente com publicada + rascunho mostra a publicada.
- [ ] Teste: `downgrade -1` remove a view e `upgrade head` a recria.
- [ ] squad-pg: os IDs novos passam, e o conjunto de falhas antigas é o mesmo.

**Tests:** integration (`-m pg`) · **Gate:** squad-pg
**Commit:** `feat(api-ai-squad): view ai_crew.v_participants (agentes + personas)`

**Status (2026-09-30): implementada.**
- Migration `c5e8a1f4d7b2_ai_crew_v_participants.py`, com `down_revision = b4d7f2e6c318`. É a
  cabeça: as migrations apagadas já estão commitadas em `1d16cc33`.
- `tests/test_pg_ai_crew_v_participants.py`: **17/17** em 46 s. Cobre colunas (nenhuma
  sensível), versão vigente, arquivado, tenant do agente, tenant do grupo, as três fontes de
  demografia, `dados` inválido (`'{'`, texto, array, nulo), persona sem grupo, `downgrade` →
  `upgrade`, e o `DROP COLUMN grupo_id` recusado (R-2 medido).
- **Aplicada no banco local** (`localhost/aira_app`, via `scripts/migrate.mjs` e o secret do
  LocalStack; host conferido antes): `b4d7f2e6c318 → c5e8a1f4d7b2 (head)`. A view devolve 2
  agentes (compartilhados) e 6 personas (1 tenant).
- **T0-5 local:** o `EXPLAIN` com `kind='persona' AND tenant_id = …` usa
  `Index Scan … ix_personas_grupos_persona_tenant_id` e depois `ix_personas_personas_grupo_id`. O
  filtro desce para dentro do `UNION ALL`, como o design queria.
- **Observação de dado:** nas personas locais, `profissao` vem com rótulos de distribuição
  (`"Estudantes universitários e de cursos técnicos (25%)"`). É a mesma prioridade de
  `resumo_fields`, então a API de personas mostra o mesmo texto. Vale conferir na T14 como isso
  fica nas `tags` do card.
- A suíte `-m pg` completa fica para a rodada única do fim do backend.

---

### T3: Escopo de leitura `get_escopo_de_leitura` [P]

**What:** `EscopoDeLeitura` e a dependency `get_escopo_de_leitura` em `tenant.py` (B2).
**Where:** `apps/api-ai-squad/src/tenant.py` (adiciona);
`apps/api-ai-squad/tests/test_tenant_escopo_de_leitura.py` (novo)
**Depends on:** nada
**Reuses:** `_resolve_tenant_id`, `MJV_ADMIN_ROLE`, o `UserDirectory` falso de
`tests/test_tenant_resolucao.py`
**Requirement:** SSP-07, SSP-10

**Done when:**
- [ ] `get_resolved_tenant_id` e `_resolve_tenant_id` sem alteração (diff só com adições).
- [ ] Testes (sem banco):
  - mjv-admin sem `x-customer-id` → `todos` e **nenhuma** consulta ao diretório;
  - mjv-admin com `x-customer-id: ""` → `todos`;
  - mjv-admin com cliente → tenant do cliente;
  - mjv-member atribuído → tenant; não atribuído → 403;
  - mjv-member sem cliente → customer padrão;
  - usuário de cliente com `x-customer-id` de outro tenant → tenant do token;
  - sem `x-user-sub` → 401;
  - `OperationalError` no diretório → 503.
- [ ] `EscopoDeLeitura(None)` só é criado pelo ramo "tudo" (conferido por leitura do diff).
- [ ] squad-quick: o conjunto de falhas é o do baseline.

**Tests:** unit · **Gate:** squad-quick
**Commit:** `feat(api-ai-squad): escopo de leitura com "tudo" para mjv-admin sem cliente`

**Status (2026-09-30): implementada.**
- `src/tenant.py`: **59 linhas adicionadas, 0 removidas**. `EscopoDeLeitura` (com
  `todos_os_tenants()`, `todos` e recusa de `tenant_id` vazio) e `get_escopo_de_leitura`.
  `_resolve_tenant_id` e `get_resolved_tenant_id` sem alteração.
- `tests/test_tenant_escopo_de_leitura.py`: **16/16** (com `test_tenant_resolucao.py`: 45/45).
  Um teste a mais que o `Done when`: o papel `mjv-admin` no meio do CSV.
- **Gate squad-quick (Windows, esta máquina): 17 falhas / 1756 aprovados / 569 pulados. As 17
  existem sem esta mudança** (medido com `git stash` só de `src/tenant.py`):
  - 2 em `tests/v2/test_config_ancoras.py`: o baseline conhecido;
  - 14 em `tests/test_llm_usage_triagem.py`: 401 `Tenant não determinado`, porque os testes não
    mandam `x-tenant-id`. Estão **fora** do baseline de `TESTING.md` (medido em 2026-09-01) e
    ficam de fora desta feature;
  - 1 em `tests/test_corpus_load.py::test_source_path_e_relativo_e_aponta_para_arquivo_existente`:
    compara com `\` do Windows e o caminho vem com `/`. É de plataforma.
  - Linha de base de squad-quick para as próximas tarefas: **estas 17**.

---

### T4: Schemas da resposta [P]

**What:** os modelos Pydantic de B4 (`GrupoDoParticipante`, `ParticipanteAgente`,
`ParticipantePersona`, `Demografia`, `Participante`, `RespostaDosParticipantes`).
**Where:** `apps/api-ai-squad/src/v3/schemas.py` (adiciona);
`apps/api-ai-squad/tests/test_v3_schemas_participants.py` (novo)
**Depends on:** nada
**Reuses:** o estilo de `AgentResumo` em `v3/schemas.py`
**Requirement:** SSP-01, SSP-02, SSP-03, SSP-04

**Done when:**
- [ ] O discriminador `kind` valida cada item no tipo certo; `kind` desconhecido falha.
- [ ] O JSON serializado de cada tipo tem exatamente as chaves da spec (teste com `model_dump`).
- [ ] squad-quick no baseline.

**Tests:** unit · **Gate:** squad-quick
**Commit:** `feat(api-ai-squad): schemas da lista de participantes`

**Status (2026-09-30): implementada.**
- `src/v3/schemas.py`: `GrupoDoParticipante`, `_Participante` (campos de card),
  `ParticipanteAgente`, `Demografia`, `ParticipantePersona`, `Participante` (união
  discriminada por `kind`) e `RespostaDosParticipantes`. O `import` do `typing` ganha
  `Annotated` e `Union`.
- `tests/test_v3_schemas_participants.py`: **12/12**. Cobre o discriminador, `kind`
  desconhecido, as chaves exatas de cada tipo, campo estranho descartado, campos obrigatórios
  por tipo, `idade` não numérica recusada e lista mista ou vazia.
- **squad-quick: 17 falhas / 1768 aprovados**: as mesmas 17 da linha de base da T3, nenhuma
  nova. Aprovados +12, que são os testes desta tarefa.

---

### T5: Leitura `ai_crew/participantes.listar`

**What:** as duas consultas de B3 (escopo "tudo" e escopo T) e o pós-processamento: `ref`, `idade`,
`tags` e ordem.
**Where:** `apps/api-ai-squad/src/ai_crew/participantes.py` (novo);
`apps/api-ai-squad/tests/test_ai_crew_participantes.py` (novo, unitário do pós-processamento);
`apps/api-ai-squad/tests/test_pg_ai_crew_participantes.py` (novo)
**Depends on:** T2, T3
**Reuses:** o estilo de `leitura.listar` (`conn` síncrono, `text()`); a precedência de
`scoping.resolver`
**Requirement:** SSP-04, SSP-06, SSP-08, SSP-09, SSP-19 (filtro)

**Done when:**
- [ ] Unit: `idade` com `"35"` vira `35`; `"35 anos"`, `""` e `None` viram `None`; as `tags` da
      persona omitem os nulos; a ordem é agentes, depois personas, por `name.casefold()` e `ref`.
- [ ] pg: escopo "tudo" traz agentes compartilhados e de tenants, e personas de T1 e T2.
- [ ] pg: escopo T1 traz compartilhados, agentes de T1 e personas de T1, e nada de T2.
- [ ] pg: slug igual em T1 e no compartilhado, no escopo T1, traz só o de T1. No escopo "tudo",
      traz os dois, com `ref` diferentes.
- [ ] pg: `kind="persona"` só traz personas.
- [ ] squad-quick e squad-pg no baseline, mais os testes novos passando.

**Tests:** unit + integration (`-m pg`) · **Gate:** squad-quick + squad-pg
**Commit:** `feat(api-ai-squad): leitura de participantes por escopo`

**Status (2026-09-30): implementada.**
- `src/ai_crew/participantes.py`: `listar(conn, escopo, kind)` e as funções puras
  `item_da_linha`, `idade_de`, `tags_da_persona` e `ordenar`. O escopo "tudo" é um `SELECT` direto
  na view. O escopo T usa `DISTINCT ON (slug)` com precedência do tenant, mais as personas de T
  (`UNION ALL`, montado só com os tipos pedidos). `kind` inválido → `ValueError` antes do banco.
  `personas.nome` nulo → `name: ""`, porque o schema pede `str`.
- `tests/_participantes_apoio.py` (novo): semeadura por SQL (`semear_agente`, `semear_grupo`,
  `semear_persona`) e a fixture `conn`. O teste da T2 passou a usá-lo, e o docstring dele foi
  corrigido: o `ai_crew` do banco de teste nasce **vazio**, não semeado.
- `tests/test_ai_crew_participantes.py`: **16/16** sem banco (idade, tags, item de agente e de
  persona, nome nulo, itens válidos no schema da resposta, ordem, `kind` inválido).
- `tests/test_pg_ai_crew_participantes.py`: **9/9**. Cobre "tudo" com todos os tenants; T1 com
  compartilhado, o de T1 e as personas de T1, e nada de T2; tenant vazio só com o compartilhado;
  precedência de slug (e ausência dela no "tudo"); `kind` nos dois escopos; ordem; nenhum campo
  sensível; arquivado fora. Com o teste da T2 refatorado: **26/26** em 47 s.
- **squad-quick: 17 falhas / 1784 aprovados**, as mesmas 17 da linha de base.

---

### T6: Rota `GET /squad/v3/participants`

**What:** o router de B5, montado no laço da v3 em `main.py`.
**Where:** `apps/api-ai-squad/src/v3/routes/participants.py` (novo);
`apps/api-ai-squad/src/main.py` (laço de `:171-174`);
`apps/api-ai-squad/tests/test_pg_routes_v3_participants.py` (novo)
**Depends on:** T3, T4, T5
**Reuses:** `_crud._ler` (ou o mesmo `db.read` + `_guard`); o TestClient de
`tests/test_pg_routes_v3_agents.py`
**Requirement:** SSP-01, SSP-05, SSP-07, SSP-08, SSP-10, SSP-17, SSP-19

**Done when:**
- [ ] Um teste por linha da tabela D-3 (`context.md`), pelos headers reais (sem
      `dependency_overrides` no escopo).
- [ ] 401 sem `x-user-sub`; 403 para mjv-member não atribuído; 422 para `?kind=outro`.
- [ ] Nenhuma chave `model`, `persona`, `dados` ou `prompt_simulacao` em nenhum item, em nenhum
      escopo.
- [ ] Paridade (R-6): para o acervo compartilhado, `slug`, `name`, `description`, `avatar_url`,
      `traits`/`tags` e `archetype` iguais aos de `GET /squad/v3/agents`.
- [ ] A linha de log não traz nome de persona.
- [ ] squad-quick e squad-pg no baseline, mais os testes novos passando.

**Tests:** integration (`-m pg`) · **Gate:** squad-quick + squad-pg
**Commit:** `feat(api-ai-squad): GET /squad/v3/participants`

**Status (2026-09-30): implementada. O gate `-m pg` fica para depois, por decisão do usuário.**
- `src/v3/routes/participants.py`: `GET ""` com `kind: Literal["agent","persona"] | None` e
  `escopo = Depends(get_escopo_de_leitura)`. Lê por `db.read` + `routes._guard` (banco fora →
  503) e loga o escopo e a contagem por `kind`, sem nomes.
- `src/main.py`: `v3_participants` no laço da v3 (prefixo `/squad/v3`).
- `tests/test_routes_v3_participants.py` (**novo, sem banco**, fora do plano original): **8/8**.
  Cobre a rota montada, a resposta no schema, o escopo "tudo" e o de tenant chegando à leitura,
  o `kind` repassado, 422 e 401 sem tocar o banco, 503 com o banco fora e campo a mais descartado
  pelo `response_model`.
- `tests/test_pg_routes_v3_participants.py`: escrito com a tabela D-3 inteira pelos headers
  reais, 403, 422, nenhum campo sensível, log sem nomes e paridade com `/squad/v3/agents` (R-6).
  Rodou **uma vez, 13/13**, antes de o usuário suspender o `-m pg`. **Não foi reexecutado**
  depois do teste sem banco nem junto com os arquivos vizinhos.
- **squad-quick: 17 falhas / 1792 aprovados**, as mesmas 17 da linha de base.
- **Pendente:** a rodada única de `-m pg` do backend (T1 a T6 e os arquivos vizinhos de `v3`),
  comparando as falhas com `ids_antes.txt` (59).

---

### T7: Documentação do acoplamento [P]

**What:** registrar a view e o procedimento de R-2 onde quem mexe no personas vai procurar.
**Where:** `.specs/codebase/ARCHITECTURE.md` (seção de isolamento dos serviços Python);
`.specs/codebase/TESTING.md` (linha da matriz para `v_participants` e `participants`);
`apps/api-ai-squad/README.md` (ordem de migration: personas antes do squad)
**Depends on:** T2
**Requirement:** R-1, R-2 (spec)

**Done when:**
- [ ] O `ARCHITECTURE.md` diz quais colunas de `personas.*` a view lê e o procedimento de
      `downgrade` no squad → operação no personas → `upgrade` no squad.
- [ ] O `TESTING.md` tem as linhas novas na matriz.
- [ ] O README do squad diz que o schema `personas` precisa existir antes do `upgrade head`.

**Tests:** none · **Gate:** none
**Commit:** `docs(api-ai-squad): acoplamento da view v_participants com o schema personas`

---

### T8: Tipos e caminho da rota no front

**What:** `participants-api.ts` com os tipos de F1 e a constante `PARTICIPANTES`.
**Where:** `apps/web/src/features/aira-squad/studio/lib/participants-api.ts` (novo)
**Depends on:** nada (contrato fixado no design, B4)
**Reuses:** o formato de `agents-api.ts`
**Requirement:** SSP-14

**Tools:** Skill: `aira-front`

**Done when:**
- [ ] Os tipos espelham B4 campo a campo, com `kind` como discriminador.
- [ ] `pnpm typecheck` passa.

**Tests:** none (só tipos) · **Gate:** `cd apps/web && pnpm typecheck`

**Status (2026-09-30): concluída.**
- `participants-api.ts`: `PARTICIPANTES`, `TipoDeParticipante`, `GrupoDoParticipanteV3`,
  `ParticipanteAgenteV3`, `DemografiaV3`, `ParticipantePersonaV3`, a união `ParticipanteV3`
  (discriminada por `kind`) e `RespostaDosParticipantesV3` (envelope `items`), campo a campo com
  B4 / `v3/schemas.py`.
- `pnpm --filter web typecheck`: passa, sem erros.

---

### T9: Conversão para a vitrine [P]

**What:** `agenteParaExpert`, `personaParaMembro` e `gruposDasPersonas` (F3).
**Where:** `apps/web/src/features/aira-squad/studio/lib/participant-to-vitrine.ts` (novo) e
`participant-to-vitrine.test.ts` (novo)
**Depends on:** T8
**Reuses:** `studioAgentToExpert` (`studio-to-vitrine.ts:55`); o `paraOStore` de
`use-studio-agents.ts:49-66` como referência do `StudioAgent` de lista
**Requirement:** SSP-15, SSP-18

**Tools:** Skill: `aira-front`

**Done when:**
- [ ] Paridade: para o mesmo agente, `agenteParaExpert(item)` é igual a
      `studioAgentToExpert(paraOStore(resumo))` (teste com os dois formatos).
- [ ] `sexo ← genero` e `idade`, e `personaAvatarSrc` gera o mesmo avatar de hoje para o mesmo
      nome, sexo e idade.
- [ ] `gruposDasPersonas`: sem repetição, na ordem de aparição, com `description`.
- [ ] web-quick nos arquivos novos.

**Tests:** unit · **Gate:** web-quick
**Commit:** `feat(web): conversão de participantes para a vitrine do Studio`

**Status (2026-09-30): concluída.**
- `participant-to-vitrine.ts`: `agenteParaExpert(p, catalogo?)` e `personaParaMembro(p)`.
- **Desvio DRY:** `gruposDasPersonas` já existia em `lib/persona-profile.ts` (usado pelo
  `AgentsExplorer`) com a mesma assinatura sobre `PersonaMember[]`. Foi **reexportado**, não
  reescrito.
- **Desvio DRY:** o mapeamento resumo → `StudioAgent` saiu do `paraOStore` privado de
  `use-studio-agents.ts` para `agenteDoCracha` (exportado de `agent-ficha-v3.ts`, função pura).
  `paraOStore` e `agenteParaExpert` usam os dois essa mesma função, então a paridade do card
  (R-6) é estrutural. O teste compara com um `AgentResumoV3` literal do mesmo agente e fixa a
  forma de `agenteDoCracha`.
- Perfil da persona **parcial com cast** (`as PersonaProfile`), como o F3 prevê. Idade nula vira
  `NaN`, não `0`. Quem desenhar o perfil inteiro (`PersonaUserPreview`) na T11/T13 precisa usar
  o perfil completo do F4.
- web-quick: `participant-to-vitrine.test.ts` 12/12, mais os vizinhos `use-studio-agents`,
  `studio-to-vitrine` e `agent-ficha-v3` verdes.

---

### T10: Hook `useStudioParticipants` [P]

**What:** o hook de F2.
**Where:** `apps/web/src/features/aira-squad/studio/lib/use-studio-participants.ts` (novo) e
`use-studio-participants.test.ts` (novo)
**Depends on:** T8
**Reuses:** `useFetch`; `useTenantScope`; o molde de teste de `use-studio-personas.test.ts`
(`vi.mock("@/lib/api")`)
**Requirement:** SSP-14

**Tools:** Skill: `aira-front`

**Done when:**
- [ ] Sem cliente, a chamada sai **sem** `x-customer-id` e **não** é pulada (o caso "tudo").
- [ ] Com cliente, sai com `{ "x-customer-id": id }`.
- [ ] Trocar o cliente dispara uma chamada nova; mudar `revisao` também.
- [ ] Os arrays vazios têm identidade estável entre renders.
- [ ] O comentário do topo explica por que `deferred` não trava a busca.
- [ ] web-quick nos arquivos novos.

**Tests:** unit · **Gate:** web-quick
**Commit:** `feat(web): hook da lista de participantes do Studio`

**Status (2026-09-30): concluída.**
- `use-studio-participants.ts`: `useFetch(PARTICIPANTES, separar, revisao, customerHeaders)`.
  O comentário do topo explica por que `deferred` não trava a busca. `SEM_AGENTES` e
  `SEM_PERSONAS` são estáveis.
- `use-studio-participants.test.ts` 7/7: sem cliente sai sem header e não pula; com cliente
  carimba o header; separação na ordem do servidor; erro; identidade estável; sem cliente → A → B;
  `revisao`.

---

### T11: `useStudioAgents` expõe `revisao` [P]

**What:** o hook devolve o contador que já invalida `GET /squad/v3/agents` (F5).
**Where:** `apps/web/src/features/aira-squad/studio/lib/use-studio-agents.ts` e
`use-studio-agents.test.ts`
**Depends on:** nada
**Requirement:** SSP-14 (DV-5)

**Tools:** Skill: `aira-front`

**Done when:**
- [ ] `revisao` sobe depois de cada escrita bem-sucedida e não muda numa escrita recusada (teste).
- [ ] Nenhum outro comportamento do hook muda (os testes existentes passam sem edição).
- [ ] web-quick no arquivo de teste.

**Tests:** unit · **Gate:** web-quick
**Commit:** `feat(web): useStudioAgents expõe a revisão do acervo`

**Status (2026-09-30): concluída.**
- `use-studio-agents.ts`: `revisao: chave` no retorno, documentado em `AcervoDeAgentes`. Também
  sobe no `recarregar` manual, porque é a mesma chave.
- `use-studio-agents.test.ts`: 2 testes novos no fim do arquivo. Um mostra que a revisão sobe após
  criar e após arquivar; o outro, que não muda num 422 nem num 409 de uso. Os 11 testes
  existentes não foram editados: **13/13**. `pnpm typecheck` passa.

---

### T12: Hook `usePersonasDoGrupo` [P]

**What:** o perfil completo da persona no clique (F4).
**Where:** `apps/web/src/features/aira-squad/studio/lib/use-personas-do-grupo.ts` (novo) e
`use-personas-do-grupo.test.ts` (novo)
**Depends on:** nada
**Reuses:** o contrato de `GET /personas/grupos/{id}/personas` já usado por `usePersonas`
(`features/synthetic-users/hooks/use-personas.ts:20-49`), inclusive o `clusterId`; o cache por
grupo de `use-studio-personas.ts:66-101`
**Requirement:** SSP-16

**Tools:** Skill: `aira-front`

**Done when:**
- [ ] Busca só quando `grupoId` não é nulo, uma vez por grupo (cache), com `customerHeaders`.
- [ ] Busca **mesmo** com `deferred` verdadeiro (teste explícito).
- [ ] O cache é zerado quando `scopeKey` muda.
- [ ] `perfil(id)` devolve `undefined` enquanto carrega e o perfil depois.
- [ ] web-quick nos arquivos novos.

**Tests:** unit · **Gate:** web-quick
**Commit:** `feat(web): perfil completo da persona sob demanda no Studio`

**Status (2026-09-30): concluída.**
- `use-personas-do-grupo.ts`: `usePersonasDoGrupo(grupoId)` devolve `{ perfil, loading, error }`
  e usa `useFetch` direto. **Não reusa o `usePersonas`**, porque ele trava em `deferred`, e aqui a
  busca tem de sair mesmo assim.
- **DRY:** o caminho e o mapper do `clusterId` saíram de dentro do `usePersonas` para
  `personasDoGrupoPath` e `comClusterId`, exportados de `synthetic-users/hooks/use-personas.ts`.
  Os dois hooks usam as duas funções; o comportamento do `usePersonas` não muda.
- A resposta é carimbada com grupo e escopo na `mapperFn`, para não ser guardada sob outro grupo
  quando o ativo muda antes de ela chegar (teste próprio).
- `use-personas-do-grupo.test.ts` **10/10**. Os vizinhos `use-personas.test.ts` e
  `use-studio-personas.test.ts` estão verdes (33/33 no total). `pnpm typecheck` passa.

---

### T13: `ComposeView` consome a rota

**What:** a ligação de F6: a lista vem de `useStudioParticipants`, e o perfil da persona vem de
`usePersonasDoGrupo` no clique.
**Where:** `apps/web/src/features/aira-squad/studio/compose/ComposeView.tsx` e
`ComposeView.test.tsx`
**Depends on:** T9, T10, T11, T12
**Reuses:** tudo acima; `AgentsExplorer` sem mudança de props
**Requirement:** SSP-14, SSP-15, SSP-16, SSP-18

**Tools:** Skill: `aira-front`

**Done when:**
- [ ] Antes de editar: `grep` por `useStudioPersonas` no `apps/web/src`. Se o `ComposeView` for o
      único consumidor, o hook fica sem uso, e a remoção dele é uma tarefa separada, **não** esta.
- [ ] `experts` = agentes da rota + `agenteEmBranco`; `personas` e `personaGroups` saem da rota.
- [ ] Os consumidores de `state.agents` (`perspectiveOf`, `onSaveAgent`, plano, prateleiras) sem
      mudança.
- [ ] `ComposeView.test.tsx`: o mock de `use-studio-personas` é trocado pelos mocks de
      `use-studio-participants` e `use-personas-do-grupo`. As suítes ASM-16..19 são reescritas
      para o novo contrato. "sem-cliente" passa a afirmar que a lista aparece. Casos novos: "Todos"
      mostra personas (DV-4) e clicar numa persona pede o grupo dela.
- [ ] A contagem de testes do arquivo não cai sem justificativa escrita no PR.
- [ ] web-build verde.

**Tests:** unit · **Gate:** web-build
**Commit:** `feat(web): lista de participantes do Studio pela rota única`

**Status (2026-09-30): concluída.**
- `useStudioPersonas` só tinha um consumidor, o `ComposeView`, e **ficou sem uso**. A remoção do
  hook e do teste dele é uma tarefa separada.
- `ComposeView.tsx`:
  - `experts` = `participantes.agentes` → `agenteParaExpert` + `agenteEmBranco`;
  - `personas` = `participantes.personas` → `personaParaMembro`;
  - `useStudioParticipants(acervoDeAgentes.revisao)`;
  - `emptyState` e `personasVazio` saem do estado da lista. O "Escolha um cliente" saiu (D-3);
  - no clique numa persona, `usePersonasDoGrupo(personaGroupId)` troca o membro aberto pelo
    perfil completo. Enquanto ele não chega, fica o parcial; se a busca falhar, aparece um toast
    com o erro.
  - `state.agents`, `carregarFicha`, `onSaveAgent` e `perspectiveOf` não mudaram.
- **Desvio de F6 (`personaGroups`):** a prop **não** é passada. Controlada, ela tira o "Todos" da
  barra e abre sempre no primeiro grupo. Isso existia por causa do carregamento por grupo (TD-4),
  que acabou. Sem ela, o explorer deriva a barra das pessoas com o próprio `gruposDasPersonas`
  (a mesma função, e o mesmo resultado de DV-3), com "Todos".
- `ComposeView.test.tsx`:
  - o mock de `use-studio-personas` foi trocado por mocks de `use-studio-participants` (agentes
    derivados do mesmo `acervoFalso`, personas de `personasFalsas`) e de `use-personas-do-grupo`
    (guarda o grupo pedido); o dublê de `useStudioAgents` ganhou `revisao`;
  - a suíte ASM-16..19 foi reescrita: 8 → 10 casos. Entram "Todos" mostra personas (DV-4), o
    clique pede o grupo e abre o perfil completo, e o parcial aparece enquanto o completo carrega;
  - "sem cliente" agora mostra a lista.
- **Um teste existente mudou de asserção:** "a ficha adiciona um método cadastrado ao
  repertório". Ele esperava o método reaparecer na LISTA depois do Salvar, o que só valia no
  dublê (ele devolvia os métodos à loja). Nenhuma das duas rotas de lista traz repertório. Agora
  a asserção olha o corpo gravado.
- **Contagem: 105 → 108**, 108/108. `pnpm typecheck` e `pnpm build` passam. A suíte inteira do
  web **não** foi rodada.
- ⚠ **Suspeita pré-existente (não verificada no app, fica para a T14):** a lista nunca traz
  repertório, então `expert.skills` é `[]` e o rascunho da ficha nasce com `methodSlugs: []`.
  `onSaveAgent` passa esse `methodBindings` para `corpoDoAgente`, que o usa no lugar de
  `cru.methods`. Pela leitura, salvar um agente sem mexer no repertório **zeraria os métodos
  dele**. Isso já valia antes desta tarefa, com `/squad/v3/agents`.

---

### T14: Verificação manual no app

**What:** o portão manual da skill `aira-front`, com o backend da T6 no ar.
**Where:** nenhum arquivo
**Depends on:** T6, T13
**Requirement:** Independent Test da terceira história P1 da spec

**Tools:** Skill: `aira-front`, `run`. MCP: `playwright` (navegar e tirar capturas).

**Done when:**
- [ ] Como mjv-admin, com um cliente escolhido: agentes e personas desse cliente em "Todos",
      filtros das abas corretos, busca funcionando nos dois tipos.
- [ ] Ao trocar de cliente, a lista muda.
- [ ] Sem cliente, aparecem personas de mais de um tenant.
- [ ] Clicar numa persona abre o perfil completo; clicar num agente abre a ficha e salva.
- [ ] Depois de salvar um agente, a lista reflete a mudança sem recarregar a página.
- [ ] Na aba Rede do navegador: **uma** chamada a `/squad/v3/participants` na abertura, e nenhuma
      chamada a `/personas/grupos`.
- [ ] T0-5 (`EXPLAIN` em dev, depois do deploy da T2) registrado.

**Tests:** manual (UAT) · **Gate:** web-build já verde na T13

---

## Checagens antes da aprovação

### 1. Granularidade

| Tarefa | Escopo | Status |
|---|---|---|
| T0 | 5 consultas só de leitura, uma entrega (o registro) | ✅ |
| T1 | 1 arquivo (`conftest.py`), 1 conceito | ✅ |
| T2 | 1 migration + o teste dela | ✅ |
| T3 | 1 dependency + tipo, 1 arquivo + teste | ✅ |
| T4 | Modelos de 1 resposta, 1 arquivo + teste | ✅ |
| T5 | 1 função de leitura (2 consultas + pós-processamento) + testes | ✅ |
| T6 | 1 endpoint + a linha de montagem | ✅ |
| T7 | 3 arquivos de doc sobre o mesmo acoplamento | ⚠️ coeso: um fato registrado em três lugares |
| T8 | 1 arquivo de tipos | ✅ |
| T9 | 3 funções puras no mesmo arquivo | ⚠️ coeso: mesma conversão |
| T10 | 1 hook | ✅ |
| T11 | 1 valor exposto | ✅ |
| T12 | 1 hook | ✅ |
| T13 | 1 componente + o teste dele | ✅ |
| T14 | 1 roteiro manual | ✅ |

### 2. Diagrama × dependências

| Tarefa | `Depends on` | No diagrama | OK |
|---|---|---|---|
| T0 | — | Fase 0, antes da T2 | ✅ |
| T1 | — | Fase 1, início | ✅ |
| T2 | T0, T1 | T1 → T2 (T0 na Fase 0) | ✅ |
| T3 | — | Fase 1 [P] | ✅ |
| T4 | — | Fase 1 [P] | ✅ |
| T5 | T2, T3 | T2, T3 → T5 | ✅ |
| T6 | T3, T4, T5 | T5 → T6, T4 → T6 (T3 chega por T5) | ✅ |
| T7 | T2 | T2 → T7 | ✅ |
| T8 | — | Fase 3, início | ✅ |
| T9 | T8 | T8 → T9 | ✅ |
| T10 | T8 | T8 → T10 | ✅ |
| T11 | — | Fase 3 [P] | ✅ |
| T12 | — | Fase 3 [P] | ✅ |
| T13 | T9, T10, T11, T12 | todas → T13 | ✅ |
| T14 | T6, T13 | T6, T13 → T14 | ✅ |

### 3. Testes junto do código

| Tarefa | Camada | Exigido (`TESTING.md`) | No `Tests` | Paralelo? | OK |
|---|---|---|---|---|---|
| T1 | fixture `-m pg` | integration | integration | não (sem [P]) | ✅ |
| T2 | migration `ai_crew` | integration (`test_pg_ai_crew_*`) | integration | não | ✅ |
| T3 | borda de auth/tenant | unit sem banco (`test_tenant_*`) | unit | sim [P] | ✅ |
| T4 | schemas | unit | unit | sim [P] | ✅ |
| T5 | `src/ai_crew/*` + leitura no banco | unit + integration | unit + integration | não | ✅ |
| T6 | rotas | unit (TestClient) ou `-m pg` quando lê banco (precedente `test_pg_routes_v3_agents.py`) | integration | não | ✅ |
| T7 | docs | none | none | sim [P] | ✅ |
| T8 | só tipos | none (typecheck) | none | — | ✅ |
| T9–T13 | web | unit (jsdom) | unit | sim (T9–T12 [P]) | ✅ |
| T14 | UAT | manual | manual | — | ✅ |

**Rastreabilidade:** os 19 requisitos (SSP-01 a SSP-19) têm tarefa. SSP-11 e SSP-13 → T0 e T2;
SSP-12 → T1; SSP-17 → T6.
