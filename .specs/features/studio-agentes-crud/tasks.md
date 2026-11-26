# CRUD de agentes do Estúdio — Tarefas

**Spec**: `.specs/features/studio-agentes-crud/spec.md`
**Design**: `.specs/features/studio-agentes-crud/design.md`
**Decisões**: `.specs/features/studio-agentes-crud/context.md`
**Status**: **Fase 0 e Fase 1 concluídas** — T0, T1 e T2 ✅. Baseline em `baseline.md`.
**Próxima**: T3 (`writer.gravar_expert`).

---

## Comandos de portão

| Portão | Comando | Onde |
| --- | --- | --- |
| `back-rapido` | `pnpm --filter api-ai-squad test` | roda `ruff check src` e **aborta se reprovar** (`scripts/test.mjs`), depois `pytest tests -q`. Baseline MEDIDA em 24/09: **17 failed / 1640 passed / 348 skipped** (o `TESTING.md` registra 2/1366 — está desatualizado; ver `baseline.md`) |
| `back-pg` | `AWS_SECRET_ARN= AWS_SECRET_NAME= AI_SQUAD_TEST_DB=postgresql://aira:aira@localhost:5432/aira_ai_squad_test .venv/bin/pytest -m pg -q` | fora do gate default; a fixture `prepared_db` recria os schemas por Alembic e **recusa** URL de RDS. Baseline MEDIDA em 24/09: **59 failed / 290 passed** — nenhum `test_pg_ai_crew_*` entre elas |
| `web` | `pnpm --filter web typecheck` + `pnpm --filter web test -- --run src/features/aira-squad` | o CI do front **não** roda suíte — o portão é manual (`aira-front/references/ambiente.md`) |

⚠ **Os dois portões do backend têm baseline VERMELHO e ele é estável.** Comparar por
**conjunto de IDs**, nunca por total. A suíte do `web` oscila entre 3 e 15 falhas no mesmo
commit, por isso roda **isolada** em `src/features/aira-squad`. T0 existe para separar
falha nova de falha herdada; sem ela, qualquer vermelho vira discussão sem prova.

⚠ No Windows o interpretador da venv é `.venv/Scripts/python.exe -m pytest`, não `.venv/bin/pytest`.

⚠ **`AWS_SECRET_ARN=` e `AWS_SECRET_NAME=` zerados não são opcionais no `back-pg`.** A
precedência do `Settings` é `init > AWS Secret > AI_SQUAD_TEST_DB > env > .env`: com o
ponteiro do secret ativo, o secret do LocalStack vence e a `DATABASE_URL` aponta para o
banco de DESENVOLVIMENTO (`aira_app`), não para o descartável. Rodar Alembic assim aplica
a migration no banco errado — aconteceu na T2 (ver `baseline.md`).

⚠ **O `web test` não se compara por conjunto de IDs** — o conjunto oscila entre execuções
do mesmo commit. Critério em `baseline.md`, seção `web test`.

---

## Execution Plan

### Fase 0 — Baseline (obrigatória, antes de tudo)

```
T0
```

### Fase 1 — Schema

```
T0 → T1 → T2
```

### Fase 2 — Escritor e leitor (T3 e T4 sequenciais; T5 e T6 em paralelo depois)

```
                    ┌→ T5 [P] ─┐
T2 → T3 → T4 ───────┤          ├──→ T7
                    └→ T6 [P] ─┘
```

### Fase 3 — Rotas

```
T7 → T8 → T9 → T10
```

### Fase 4 — Front (T11 primeiro; T13 e T14 em paralelo)

```
                        ┌→ T13 [P] ─┐
T10 → T11 → T12 ────────┤           ├──→ T15
                        └→ T14 [P] ─┘
```

### Fase 5 — Fechamento

```
T15 → T16
```

---

## Task Breakdown

### T0: Medir a baseline dos três portões ✅

**What**: registrar, em worktree limpo, a saída de `back-rapido`, `back-pg`, `web
typecheck` e `web test` (isolado), para comparar depois por conjunto de IDs.
**Where**: `.specs/features/studio-agentes-crud/baseline.md` (novo)
**Depends on**: nenhuma
**Reuses**: o formato de `.specs/features/studio-persistir-squad-autorado/baseline.md`
**Requirement**: — (higiene de verificação)

**Done when**:
- [x] Contagem e **lista de IDs** falhando registrada para os quatro comandos
- [x] Anotado se `-m pg` está disponível nesta máquina (Postgres local descartável)
- [x] Se `-m pg` **não** estiver disponível: registrado aqui, porque T2, T3, T4, T5, T6 e T8
      só fecham contra banco — sem ele a entrega não pode ser declarada verde

**Tests**: none
**Gate**: —

---

### T1: `archived_at`/`archived_by` na metadata do ORM ✅

**What**: refletir no ORM a coluna de arquivamento e o índice parcial de ativos — é a
metadata que `alembic/env.py` compara.
**Where**: `apps/api-ai-squad/src/ai_crew/models.py` (classe `Expert`)
**Depends on**: T0
**Reuses**: `_um_rascunho` como molde de índice parcial; `PosseMixin` como vizinho de
colunas de metadado
**Requirement**: R1

**Done when**:
- [x] `Expert` tem `archived_at: Mapped[datetime | None]` (`DateTime(timezone=True)`) e
      `archived_by: Mapped[str | None]` (`Text`)
- [x] Índice parcial `ix_expert_ativo` em `slug`, `WHERE archived_at IS NULL`
- [x] Os índices de unicidade de slug **não** mudam — slug de arquivado segue reservado
      (design §3, migration)
- [x] Comentário na classe explicando que arquivar é `UPDATE` na **identidade**, fora do
      alcance do trigger INV-10 (que é em `*_version`)
- [x] `ruff check src` limpo

**Tests**: unit (`tests/test_ai_crew_models.py`)
**Gate**: back-rapido

---

### T2: Migration Alembic do arquivamento ✅

**What**: uma revisão aplicando exatamente o que T1 declarou.
**Where**: `apps/api-ai-squad/alembic/versions/<rev>_ai_crew_expert_arquivado.py`
**Depends on**: T1
**Reuses**: estilo de `c9f2a7d31b04_ai_crew_tenant_e_autoria.py`; a guarda de
`AI_CREW_DB_SCHEMA` de `8b1e4c9a2d70`
**Requirement**: R1

**Done when**:
- [x] `down_revision` aponta para a head atual (conferir `grep down_revision alembic/versions/`)
- [x] A migration **falha alto** sem `AI_CREW_DB_SCHEMA` — o banco é compartilhado com
      `crew`, `ai_squad` e `personas`
- [x] `alembic upgrade head` roda limpo em banco vazio **e** em banco já populado
- [x] Nenhuma linha existente é arquivada: `SELECT count(*) FROM ai_crew.expert WHERE archived_at IS NOT NULL` = 0
- [x] `downgrade` desfaz só DDL
- [x] Head única depois da revisão

**Tests**: integration (`-m pg`, `tests/test_pg_ai_crew_schema.py`)
**Gate**: back-pg

---

### T3: `writer.gravar_expert`

**What**: a escrita transacional do agente — identidade + versão **publicada** + arestas,
numa transação só.
**Where**: `apps/api-ai-squad/src/ai_crew/writer.py`, `src/ai_crew/entities.py`
(`ExpertDoc` do painel)
**Depends on**: T2
**Reuses**: `versioning.plan()`, `hash_do_payload()`, `_gravar_versao()`, `_ref()`,
`ReferenciaDesconhecida` — todos já existem para `gravar_squad`
**Requirement**: R2, R3, R4, R5, R6

**Done when**:
- [ ] `gravar_expert(conn, schema, doc, vinculos, *, tenant_id, created_by)` grava em UMA
      transação: `expert` → `expert_version` → `expert_method` / `expert_dossier` /
      `expert_dossier_slice`
- [ ] `tenant_id` é carimbado **`NULL`** (D-2) e `created_by` vem do argumento, nunca do
      documento
- [ ] Conteúdo igual ao publicado → `acao: "inalterado"`, **zero** escrita, as filhas NÃO
      são reescritas (mesma saída antecipada de `gravar_squad`)
- [ ] Conteúdo diferente → `INSERT` de versão com `status='published'` e `published_at`, e
      `UPDATE expert.published_version_id` apontando para ela
- [ ] A versão publicada anterior fica **intacta** — provado por teste que a relê depois
- [ ] `created_by` divergente **não** levanta `SlugEmUso` (≠ de `gravar_squad`), com
      comentário citando `context.md` consequência 3
- [ ] Vínculo para método/dossiê inexistente ou invisível → `ReferenciaDesconhecida`, e a
      transação inteira volta atrás (provado: nem identidade órfã sobra)
- [ ] `ruff check src` limpo

**Tests**: integration (`tests/test_pg_ai_crew_gravar_expert.py`, novo) — molde:
`test_pg_ai_crew_gravar_squad.py`
**Gate**: back-pg

---

### T4: `writer.arquivar_expert` e a recusa por uso

**What**: arquivar a identidade, ou recusar nomeando os squads que escalam o agente.
**Where**: `apps/api-ai-squad/src/ai_crew/writer.py`
**Depends on**: T3
**Reuses**: a consulta de `squad_expert` do design §3
**Requirement**: R11, R12

**Done when**:
- [ ] `arquivar_expert(conn, schema, slug, *, arquivado_por)` devolve **lista vazia** quando
      arquivou e a **lista de squads** (slug + nome) quando recusou
- [ ] Recusa → **nenhuma** escrita (provado relendo `archived_at` depois)
- [ ] Arquivar → versões e arestas continuam no banco, íntegras (R11/AC4)
- [ ] `desarquivar_expert(conn, schema, slug)` zera `archived_at`/`archived_by`; sobre um
      não-arquivado devolve `False`
- [ ] Arquivar duas vezes é idempotente
- [ ] `ruff check src` limpo

**Tests**: integration (`tests/test_pg_ai_crew_gravar_expert.py`)
**Gate**: back-pg

---

### T5 [P]: `scoping.experts_visiveis` ignora arquivados

**What**: tirar o agente arquivado do universo de escolha da sugestão de elenco.
**Where**: `apps/api-ai-squad/src/ai_crew/scoping.py`
**Depends on**: T4
**Reuses**: o `WHERE` que já faz o recorte por tenant
**Requirement**: R14

**Done when**:
- [ ] `AND i.archived_at IS NULL` no `WHERE` de `experts_visiveis`
- [ ] Docstring diz por que o corte é aqui e não depois — mesma razão já escrita para o
      recorte por tenant
- [ ] `scoping.resolver` também ignora arquivado (senão um squad novo ainda conseguiria
      escalá-lo pelo `PUT` do squad)
- [ ] Teste prova que a sugestão de elenco não cita agente arquivado

**Tests**: integration (`tests/test_pg_ai_crew_scoping.py`)
**Gate**: back-pg

---

### T6 [P]: O ingestor larga a família `expert`

**What**: `ingest_ai_crew.py` para de coletar e escrever `expert` e suas arestas — o banco
vira a fonte de verdade (D-5, D-10).
**Where**: `apps/api-ai-squad/src/ai_crew/writer.py` (`coletar`, `_arestas`),
`scripts/ingest_ai_crew.py`
**Depends on**: T4
**Reuses**: —
**Requirement**: R15

**Done when**:
- [ ] `coletar()` não devolve mais a chave `expert`
- [ ] `_arestas()` não escreve `expert_method`, `expert_dossier` nem `expert_dossier_slice`
- [ ] `squad_expert` **continua** sendo escrito e resolve contra os experts já no banco
      (via `_ref()`) — provado por teste de ingestão de squad
- [ ] O resumo do ingestor imprime `expert: fora (D-10 — o painel é a fonte)`; silêncio aqui
      vira "sumiu e ninguém notou"
- [ ] Comentário no módulo apontando esta spec
- [ ] `scripts/ingest_crew_data.py` **não** é tocado (D-9)

**Tests**: integration (`tests/test_pg_ai_crew_ingest.py`)
**Gate**: back-pg

---

### T7: `require_mjv_admin` e a base de contrato compartilhada

**What**: o gate de papel de servidor, e tirar `_Corpo` de dentro de `studio.py` para que
os dois módulos de rota compartilhem uma base só.
**Where**: `apps/api-ai-squad/src/tenant.py`, `src/routes/_contratos.py` (novo),
`src/routes/studio.py` (passa a importar)
**Depends on**: T5, T6
**Reuses**: `MJV_ADMIN_ROLE` e a leitura de `x-app-roles` que `tenant.py` já faz
**Requirement**: R13

**Done when**:
- [ ] `require_mjv_admin` responde **403** sem `mjv-admin` em `x-app-roles`
- [ ] O **401** por `x-user-sub` ausente vem ANTES do 403 — portão antes da forma, como no
      `PUT` do squad
- [ ] `_Corpo` (com `extra="forbid"`) mora em `routes/_contratos.py`; `studio.py` importa e
      **não** tem mais a própria cópia
- [ ] Nenhum teste existente de `studio.py` muda de resultado
- [ ] `ruff check src` limpo

**Tests**: unit (`tests/test_studio_agents_rotas.py`, sem banco — o gate é de header)
**Gate**: back-rapido

---

### T8: As duas rotas de leitura

**What**: `GET /squad/studio/agents` e `GET /squad/studio/agents/{slug}`.
**Where**: `apps/api-ai-squad/src/routes/studio_agents.py` (novo), `src/main.py` (registro)
**Depends on**: T7
**Reuses**: `catalog_profiles._to_expert_dict` (o shape `Expert` do front);
`routes._guard.guard` (banco fora → 503); `_ROTULO_ARQUETIPO`, `method_icon`, `TONES`
**Requirement**: R7, R8, R20

**Done when**:
- [ ] A lista devolve só não arquivados, no shape `Expert`, **sem** `persona` e **sem**
      `model`
- [ ] A ficha devolve `persona`, `tensions`, `methodBindings`, `dossierBindings`,
      `version` — e **nunca** `model`, `source_path` ou `content_hash`
- [ ] Slug inexistente ou arquivado → **404**
- [ ] Sem `x-user-sub` → **401** nas duas; sem `mjv-admin` → **200** nas duas (R13/AC3)
- [ ] Banco fora → **503** pelo `_guard`
- [ ] Docstring do módulo registra o Risco R-1 (a `persona` passa a sair do serviço) e cita
      a pendência do ALB de `tenant.py`
- [ ] `ruff check src` limpo

**Tests**: integration (`-m pg`) + unit para os gates de header
**Gate**: back-pg

---

### T9: As quatro rotas de escrita

**What**: `POST`, `PUT`, `DELETE` e `POST /{slug}/restore`.
**Where**: `apps/api-ai-squad/src/routes/studio_agents.py`
**Depends on**: T8
**Reuses**: `writer.gravar_expert` / `arquivar_expert` / `desarquivar_expert` (T3, T4);
`db.write(lambda s: s.run_sync(...))` — a ponte greenlet que `gravar_squad` já usa para
manter UM código de escritor, compartilhado com o CLI
**Requirement**: R9, R10, R11, R12, R13, R20

**Done when**:
- [ ] `POST` → **201**; slug tomado ou arquivado → **409**
- [ ] `PUT` → **200**; inexistente ou arquivado → **404**
- [ ] `DELETE` → **204**; agente escalado → **409** com slugs e nomes dos squads
- [ ] `POST /{slug}/restore` → **200**; não arquivado → **404**
- [ ] Corpo com `tenant_id`, `created_by`, `model`, `source_path` ou `content_hash` → **422**
      (`extra="forbid"`)
- [ ] Nome vazio → **422**, com o mesmo molde do `_nome_nao_vazio` do squad
- [ ] Vínculo desconhecido → **422**, transação inteira desfeita
- [ ] Sem `x-user-sub` → **401**; sem `mjv-admin` → **403**, nas quatro
- [ ] Log de cada escrita no formato do `log.info` de `gravar_squad`
- [ ] `ruff check src` limpo

**Tests**: integration (`-m pg`, `tests/test_studio_agents_rotas.py`)
**Gate**: back-pg

---

### T10: Provar que nada de LLM vaza pelas cinco rotas

**What**: estender a guarda que já existe, em vez de confiar em revisão.
**Where**: `apps/api-ai-squad/tests/test_nao_vaza_llm.py`
**Depends on**: T9
**Reuses**: os casos que o arquivo já tem para `/squad/catalog/profiles` e para a sugestão
de elenco
**Requirement**: R20

**Done when**:
- [ ] Caso para cada uma das cinco rotas provando que nenhuma resposta contém `model`,
      provider ou endpoint
- [ ] Caso provando que a **lista** não contém `persona` (só a ficha contém)
- [ ] O aviso de `corpus_contract.AgentProfile` ("não adicione nenhum desses quatro campos
      sem revisar `test_nao_vaza_llm.py`") ganha a menção da exceção da ficha

**Tests**: unit + integration
**Gate**: back-rapido + back-pg

> **Marco: backend verde.** Nada do front começa antes daqui — ver design §5.

---

### T11: Cliente e hook do agente

**What**: o transporte e a leitura, no molde exato dos vizinhos.
**Where**: `apps/web/src/features/aira-squad/studio/lib/agents-api.ts` (novo),
`studio/lib/use-studio-agents.ts` (novo)
**Depends on**: T10
**Reuses**: `studio-api.ts` como molde (incluindo `erroDoEstudio` → `erroDoAgente`);
`use-library-agents.ts` como molde do hook; `@/hooks/use-fetch` **sem tocá-lo** (é 🟡)
**Requirement**: R17, e a tabela de erros do design §2

**Done when**:
- [ ] `listarAgentes`, `obterAgente`, `criarAgente`, `atualizarAgente`, `arquivarAgente`,
      `restaurarAgente` — todos por `apiFetch`, nunca `fetch` cru (base URL, Bearer, CSRF,
      retry no 401)
- [ ] `erroDoAgente(e)` traduz 401/403/404/409/422/503 nas frases do design §2
- [ ] O 409 de `DELETE` chega ao chamador **com a lista de squads**, não só a frase
- [ ] `useStudioAgents()` expõe `{ agents, loading, error, recarregar }`, com vazio de
      identidade estável (o `NO_AGENTS` de `use-library-agents.ts`)
- [ ] ⚠ Nenhum campo de provider, modelo ou endpoint no tipo do cliente — a advertência que
      abre `studio-api.ts`, repetida aqui
- [ ] Comentário no topo apontando o Risco R-2 (a biblioteca lê outra fonte)

**Tests**: unit (`agents-api.test.ts`, `use-studio-agents.test.ts`) — molde:
`studio-api.test.ts`
**Gate**: web

---

### T12: A loja deixa de nascer da fixture

**What**: `state.agents` passa a vir da rota; as mutações só tocam o store depois do
sucesso da rede.
**Where**: `apps/web/src/features/aira-squad/studio/lib/studio-store.tsx`,
`studio/lib/studio-fixture.ts`
**Depends on**: T11
**Reuses**: o reducer e o tipo `StudioAgent` — nenhum consumidor muda de assinatura
**Requirement**: R16

**Done when**:
- [ ] Ação nova `agents/loaded` substitui a coleção pelo que a rota trouxe
- [ ] `studio-fixture.ts` deixa de semear `agents` (segue semeando `squads`, `recipes`,
      `methods`, `dossiers`)
- [ ] `agent/create`, `agent/update` e `agent/remove` continuam existindo, agora como
      **efeito local pós-sucesso** — a semântica muda, e o comentário do topo do arquivo
      (a "Trava 1") é reescrito para dizer a verdade nova
- [ ] `squadsUsingAgent` e `agentBySlug` seguem funcionando sobre a coleção carregada
- [ ] Teste prova que, sem a rota, `state.agents` nasce **vazio** (não com a fixture)

**Tests**: unit (`studio-store.test.tsx`)
**Gate**: web

---

### T13 [P]: A aba Agentes lê e escreve pela rota

**What**: trocar a fonte e os gestos da aba `agents` do compor.
**Where**: `apps/web/src/features/aira-squad/studio/compose/ComposeView.tsx`
**Depends on**: T12
**Reuses**: `withSeedPresentation` (`lib/corpus-agents.ts`) — a ilustração dos 22 do corpus
continua vindo da vitrine; `useCanCurateLibrary()` (já existe)
**Requirement**: R17, R18, R19, e P2/AC1–AC5

**Done when**:
- [ ] A aba usa `useStudioAgents()`; o merge `doCorpus`/`daApi`/`soDaLoja` **some** — uma
      fonte só
- [ ] Carregando → o `emptyState` "Carregando agentes…" (nunca "Nenhum perfil nesta
      categoria ainda.")
- [ ] Erro de rede → mensagem na tela, não lista vazia
- [ ] `onSaveAgent` chama a API e só despacha no sucesso; no erro devolve `false` e a ficha
      fica aberta com o rascunho — o `return false` que já existe passa a ter dois motivos
- [ ] `criarAgente` chama a API
- [ ] `Criar agente`, `Editar` e `Excluir` atrás de `useCanCurateLibrary()`
- [ ] Salvar reflete na galeria sem F5 (`recarregar()`)
- [ ] `podeAutorarAgente` deixa de perguntar "tem card no corpus?" — agora **todo** agente
      da lista tem linha no banco

**Tests**: unit (`ComposeView.test.tsx`)
**Gate**: web

---

### T14 [P]: A ficha salva de verdade

**What**: `AgentEditorView` passa a gravar pela rota — e a parar de dizer ao usuário que
nada persiste.
**Where**: `apps/web/src/features/aira-squad/studio/agent/AgentEditorView.tsx`
**Depends on**: T12
**Reuses**: `agents-api.ts` (T11); o padrão de estado de envio dos botões vizinhos
**Requirement**: R17

**Done when**:
- [ ] `salvar()` é `async`, com estado de envio no botão e proteção contra duplo clique
- [ ] Sucesso na criação → navega para `/canvas/library/agents/<slug>/edit` com `replace`,
      como hoje
- [ ] Erro → a ficha **fica aberta**, `dirty` continua `true`, e a frase vem de
      `erroDoAgente`
- [ ] 409 de slug tomado vira a mensagem no campo de slug, não um toast genérico
- [ ] ⚠ Os textos que **mentem a partir de agora** são reescritos: o toast *"Válido nesta
      aba até a rota de escrita do painel existir."*, a fala de abertura do chat (*"As
      mudanças ficam nesta aba…"*) e o rodapé do Repertório (*"a tabela do card é gerada
      pelo servidor ao salvar"* — por D-7 quem manda os vínculos é o front)
- [ ] `slugEmUso` local continua como primeira barreira; o 409 é a segunda

**Tests**: unit (`AgentEditorView.test.tsx`)
**Gate**: web

---

### T15: Excluir na ficha do explorer 🟡

**What**: o gesto de excluir, presente só no estúdio.
**Where**: `apps/web/src/features/aira-squad/components/AgentsExplorer.tsx`
**Depends on**: T13, T14
**Reuses**: o `confirm()` que o `ComposeView` já monta para descartar alterações
**Requirement**: R19

**Done when**:
- [ ] Prop `onExcluirAgente?: (expert: Expert) => Promise<boolean>` — **opcional e ausente
      por padrão**, para que o `LibraryView` não ganhe o gesto sem pedir (obrigatória com
      default seria fail-open, o erro que `library-curadoria-somente-mjv-admin` registrou
      em `canUpload`)
- [ ] Sem a prop → nenhum item de excluir aparece; o `LibraryView` **não** muda
- [ ] Com a prop → item no menu da ficha, atrás de confirmação destrutiva
- [ ] 409 → diálogo nomeando os squads que usam o agente, e o agente **permanece** na lista
- [ ] ⚠ **Fronteira 🟡**: o componente é consumido por duas features
      (`grep -rn "AgentsExplorer" apps/web/src`). Diff mostrado e revisão pedida **antes**
      de entregar

**Tests**: unit (`AgentsExplorer.test.tsx`)
**Gate**: web

---

### T16: Fechamento — portões, UAT e registro

**What**: provar a entrega contra a baseline de T0 e fazer o passo a passo na tela.
**Where**: `.specs/features/studio-agentes-crud/validacao.md` (novo)
**Depends on**: T15
**Reuses**: o roteiro de "Na tela" da `spec.md`
**Requirement**: todos

**Done when**:
- [ ] Os quatro portões rodados e **comparados por conjunto de IDs** com T0 — zero falha
      nova
- [ ] UAT no navegador com `mjv-admin`: os 7 passos da seção "Na tela" da spec
- [ ] UAT com `customer-admin`: os três gestos ausentes, lista visível
- [ ] Verificado no banco que salvar duas vezes sem editar **não** criou versão
- [ ] Verificado que `ingest_ai_crew.py` rodado depois de uma edição **não** a desfaz
- [ ] Risco R-1 (a `persona` sai do serviço, e o ALB publica `/squad/*` sem o gateway)
      levado ao time de infra — registrado aqui com a resposta
- [ ] Risco R-2 (biblioteca desatualizada) registrado em `.specs/codebase/CONCERNS.md`

**Tests**: —
**Gate**: back-rapido + back-pg + web

---

## Rastreabilidade

| Requisito | Tarefas |
|---|---|
| R1 | T1, T2 |
| R2, R3, R4, R5, R6 | T3 |
| R7, R8 | T8 |
| R9, R10 | T9 |
| R11, R12 | T4, T9 |
| R13 | T7, T8, T9 |
| R14 | T5 |
| R15 | T6 |
| R16 | T12 |
| R17 | T11, T13, T14 |
| R18 | T13 |
| R19 | T15 |
| R20 | T8, T9, T10 |
