# CRUD de métodos do Estúdio — Tarefas

**Spec**: `.specs/features/studio-metodos-crud/spec.md`
**Design**: `.specs/features/studio-metodos-crud/design.md`
**Decisões**: `.specs/features/studio-metodos-crud/context.md`
**Status**: T0 ✅ concluída — baseline medida em `baseline.md`
**Próxima**: T1 (migration e modelos — método do painel)
**Fora da ordem (2026-10-01)**: `POST /squad/studio/methods` e as duas leituras (`GET /squad/studio/methods` e `/{slug}`, via `scoping.methods_visiveis`/`method_visivel`, forma snake_case com `shared`) entregues antes, a pedido, com a **D-12** (tenant resolvido, não `NULL`). Reusa `escrita.py` da v3 em vez de `writer.gravar_method`. ⚠ A D-12 invalida o "`tenant_id` NULL" de T4/T6/T8 — revisar essas tarefas antes de executá-las.
**D-13 (2026-10-02)**: a criação volta ao acervo compartilhado (`tenant_id NULL`) — o método criado no tenant nunca chegava ao seletor da ficha do agente (`GET /squad/v3/methods`). Ver `context.md`.
**Fora da ordem (2026-10-02)**: `DELETE /squad/studio/methods/{slug}` (arquiva — soft delete) e `GET /{slug}/usage` (o aviso antes), as duas só `mjv-admin`, pelo tenant resolvido (a cópia do tenant vence a compartilhada). "Em uso" = P-5 da v3 (`uso.quem_usa`): 409 com `referenciado_por`, mesmo corpo do `DELETE` da v3. `escrita.arquivar_metodo_do_tenant`/`uso_do_metodo_do_tenant`; no front, o "Apagar" do ⋮ da estante abre o diálogo que consulta o uso e bloqueia. Restaurar segue pendente.
**Total**: 18 tarefas · 6 fases · **um único par paralelo**

---

## Comandos de portão

✅ **A T0 mediu.** Os números abaixo são os desta entrega, não os herdados. Detalhe,
node-ids e critérios de comparação em **`baseline.md`**, ao lado deste arquivo.

| Portão | Comando | Baseline (medida em 25/09) |
| --- | --- | --- |
| `back-rapido` | `pnpm --filter api-ai-squad test` | 🔴 **17 failed / 1653 passed / 472 skipped** — 3 arquivos, nenhum em `ai_crew` |
| `back-pg` | `AWS_SECRET_ARN= AWS_SECRET_NAME= AI_SQUAD_TEST_DB=postgresql://aira:aira@localhost:5432/aira_ai_squad_test .venv/Scripts/python.exe -m pytest -m pg -q` | 🔴 **59 failed / 414 passed** — 6 arquivos, **nenhum em `ai_crew`** |
| `web typecheck` | `pnpm --filter web typecheck` | 🔴 **3 erros** (era ✅ na medição da irmã) |
| `web test` | `pnpm --filter web test -- --run --maxWorkers=4 src/features/aira-squad` | 🔴 **2 failed / 1681 passed**, **131** arquivos, `Errors 0` |
| `alembic` | `CREW_DB_SCHEMA=crew AI_CREW_DB_SCHEMA=ai_crew AWS_SECRET_ARN= AWS_SECRET_NAME= AI_SQUAD_TEST_DB=… .venv/Scripts/python.exe -m alembic heads` | ✅ **um head: `f2b8c5a91d47`** — o `down_revision` da T1 |

⚠ **O comando do `web test` MUDOU na T0, e `--maxWorkers=4` não é preferência.** Sem o
limite, cinco arquivos de teste **não rodam** (`Failed to start forks worker`) — um deles é
`studio-fixture.test.ts`, da **T10** — e a execução leva **67 min** em vez de 5. O vitest
reporta isso como `Errors 5`, separado da linha `Tests`, então passa despercebido.
**Conferir `Test Files … (131)` e `Errors 0` em toda execução.**

⚠ **`web typecheck` já está vermelho, nos mesmos arquivos que a T10 toca.** Os 3 erros são
contrato que a entrega de dossiês mudou sem atualizar os testes. Comparar por par
`arquivo:linha` + código TS, **não por contagem** — e não corrigir os de `AgentEditorView`
e `KnowledgeExplorer`, que são de outra entrega (ver `baseline.md`).

### Sete avisos que custam caro quando esquecidos

⚠ **`pnpm --filter api-ai-squad test` roda `ruff check src` ANTES da suíte e aborta se
reprovar** (`scripts/test.mjs`). Lint sujo = suíte não roda.

⚠ **`AWS_SECRET_ARN=` e `AWS_SECRET_NAME=` zerados não são opcionais.** A precedência do
`Settings` é `init > AWS Secret > AI_SQUAD_TEST_DB > env > .env`: com o ponteiro do secret
ativo, o secret do LocalStack vence e a `DATABASE_URL` aponta para o banco de
**desenvolvimento** (`aira_app`). Rodar Alembic assim aplica a migration no banco errado —
**já aconteceu** na T2 de `studio-agentes-crud`.

⚠ **`CREW_DB_SCHEMA=crew` e `AI_CREW_DB_SCHEMA=ai_crew` são obrigatórias em QUALQUER comando
do alembic.** Sem elas, `a1b2c3d4e5f6` e `707c3224e148` falham alto **no import**, antes de
qualquer conexão: `RuntimeError: AI_CREW_DB_SCHEMA não definida`.

⚠ **No Windows o interpretador é `.venv/Scripts/python.exe -m pytest`**, não `.venv/bin/pytest`.

⚠ **Nunca medir dois portões pesados ao mesmo tempo.** A primeira medição do `web test` da
entrega irmã rodou junto com o `-m pg` e fechou com 6 falhas, **todas**
`Test timed out in 15000ms`.

⚠ **O `testTimeout` do web é 15.000 ms, não os 5.000 do default** — `vitest.config.ts`
o eleva de propósito, porque vários testes de readout declaram `findBy(…, { timeout: 5000 })`
e, com os dois orçamentos iguais, a espera interna nunca podia ser gasta. `test:coverage` usa
30.000 por causa do custo do v8. (Corrigido na T0: a redação anterior dizia 5 s.)

⚠ **Sob swap, o `testTimeout` deixa de valer.** Na T0 um teste marcou **3.390.608 ms** sem
ser morto. Duração absurda numa linha `×` é sintoma de máquina — repetir com
`--maxWorkers=4`, não investigar o teste.

---

## Paralelismo: por que quase não existe aqui

Do `TESTING.md` § Parallelism Assessment:

| Tipo | Parallel-Safe? | Por quê |
|---|---|---|
| `api-ai-squad -m pg` | **Não** | o fixture `conftest.py::prepared_db` faz `DROP SCHEMA crew CASCADE` |
| `api-ai-squad` unit | Sim | sem I/O de banco |
| `web` | Sim | jsdom isolado por arquivo |

**Nove das dez tarefas de backend são verificadas por `-m pg`.** A regra do skill é
explícita: se o tipo de teste não é paralelizável, a tarefa roda sequencial **mesmo que o
código não tenha dependência** — a execução do teste é o gargalo. Logo, **o backend inteiro
é sequencial**, e o único par `[P]` está no front (T10 ‖ T11).

⚠ **T14 e T15 NÃO são paralelas**, embora toquem arquivos diferentes e o `web` seja
parallel-safe. `MethodShelf` passa `onSave` para `MethodDetailPanel`, e as duas tarefas
mudam lados opostos dessa assinatura (o painel passa a devolver `body`, `generates`,
`sources` e `visualArtifact`). Dois agentes editando os dois lados de um contrato ao mesmo
tempo é colisão garantida. Isto **refina** o §7 do `design.md`, que as desenhou adjacentes.

---

## Execution Plan

### Fase 0 — Baseline (obrigatória, antes de tudo)

```
T0
```

### Fase 1 — Schema

```
T0 → T1
```

### Fase 2 — Escritor e leitor (sequencial — `-m pg`)

```
T1 → T2 → T3 → T4 → T5 → T6
```

### Fase 3 — Rotas (sequencial — mesmo arquivo)

```
T6 → T7 → T8 → T9
```

### Fase 4 — Front (o único paralelo da entrega)

```
        ┌→ T10 [P] ─┐
T9 ─────┤           ├──→ T12 → T13 → T14 → T15 → T16
        └→ T11 [P] ─┘
```

### Fase 5 — Fechamento

```
T16 → T17
```

---

## Task Breakdown

### T0: Medir a baseline dos quatro portões

**What**: o retrato do vermelho existente, por **conjunto de IDs**, antes de qualquer edição.
**Where**: `.specs/features/studio-metodos-crud/baseline.md` (novo)
**Depends on**: —
**Reuses**: `.specs/features/studio-dossies-crud/baseline.md` como molde de formato
**Requirement**: R-5, R-7 (riscos da spec)

**Done when**:
- [x] Os quatro portões rodados **um de cada vez**, com os IDs das falhas salvos em arquivo
- [x] `back-rapido` e `back-pg` registrados como `N failed / N passed / N skipped` **mais** a
      lista de node-ids — `baseline-back-rapido-ids.txt` (17) e `baseline-back-pg-ids.txt` (59)
- [x] `web` rodado **isolado** em `src/features/aira-squad`, **duas vezes** — e a medição
      obrigou a **mudar o comando do portão** (`--maxWorkers=4`); ver `baseline.md`
- [x] `alembic heads` confirma **um** head: **`f2b8c5a91d47`**
- [x] Confirmado que `require_mjv_admin` (`tenant.py:202`), `routes/_contratos.py` e
      `routes/studio_dossiers.py` **estão presentes na árvore** — R-6 da spec.
      ⚠ Presentes porém **não rastreados**: não rodar `git clean` nesta árvore
- [x] Nenhum dos três faltou — **a T1 está liberada**

**Resultado**: `baseline.md` + os dois `.txt` de node-ids, ao lado deste arquivo.

**Tests**: — **Gate**: os quatro (só medição) — ✅ rodados
**Commit**: `docs(studio-metodos): baseline dos portões antes da entrega`

---

### T1: Migration e modelos — método do painel

**What**: `archived_at`/`archived_by` em `method`, `source_path` anulável e `generates` com
backfill dos nove — escritos, aplicados e provados.
**Where**: `apps/api-ai-squad/alembic/versions/<rev>_ai_crew_metodo_do_painel.py` (novo),
`src/ai_crew/models.py`, `tests/test_pg_ai_crew_schema.py`
**Depends on**: T0
**Reuses**: `e3c6d9a15b28_ai_crew_dossie_arquivado.py` (arquivamento) e
`f2b8c5a91d47_ai_crew_dossie_do_painel_sem_arquivo.py` (`source_path` anulável) — os dois
moldes exatos, com a mesma justificativa
**Requirement**: R1, R2, R3
**Design**: §3.8

⚠ **É a tarefa mais arriscada da entrega, e o risco tem nome.** O backfill é `UPDATE` em
linha `published`, e o trigger `trg_method_version_imutavel` (`8b1e4c9a2d70`) é
`BEFORE UPDATE OR DELETE … FOR EACH ROW` com `IF OLD.status = 'published' THEN RAISE`.
**Sem desligar o trigger, a migration morre no primeiro dos nove.**

**Done when**:
- [ ] `down_revision` = o head medido na T0 (hoje `f2b8c5a91d47`); `alembic heads` mostra **um**
- [ ] `method` ganha `archived_at TIMESTAMPTZ NULL` e `archived_by TEXT NULL`
- [ ] Índice parcial `ix_method_ativo` em `slug` com `WHERE archived_at IS NULL`
- [ ] `method_version.source_path` vira anulável
- [ ] `method_version.generates TEXT[] NOT NULL DEFAULT '{}'`
- [ ] Backfill dos **nove** (tabela do design §3.8), entre
      `ALTER TABLE … DISABLE TRIGGER trg_method_version_imutavel` e o `ENABLE`
      correspondente, **na mesma transação**
- [ ] Docstring explica: (a) por que arquivar e não apagar — `expert_method.method_id`
      (`models.py:715`) e `squad_method.method_id` (`models.py:793`) são `RESTRICT`;
      (b) por que `source_path` fica anulável; (c) por que `generates` é `TEXT[]` **sem FK**
      (não há entidade de módulo à qual apontar); (d) por que o trigger é desligado
- [ ] Docstring registra que `uq_method_*` **não** enxerga `archived_at` — slug de arquivado
      segue reservado, e é por isso que `POST` sobre ele é 409
- [ ] `downgrade()` remove as três mudanças; par upgrade→downgrade→upgrade limpo, provado
      por **teste in-process**, não por script (ver ⚠ abaixo)
- [ ] Schema vem de `AI_CREW_DB_SCHEMA` e a migration **falha alto** sem ela
- [ ] `Method` e `MethodVersion` em `models.py` refletem as três mudanças
- [ ] Teste: os 9 têm `generates` preenchido, os 34 têm `{}`
- [ ] Teste: `DELETE` de método referenciado levanta `IntegrityError` (um por FK)
- [ ] `ruff check src` limpo

⚠ **A prova do `downgrade` é TESTE, não script.** `alembic/env.py` importa `config`, e
`config._inject_secret_env()` só é no-op com `pytest` em `sys.modules` — o que não vale num
processo filho. A entrega irmã contornou definindo `AWS_SECRET_ARN`, e foi assim que uma
migration foi aplicada no banco de **desenvolvimento**. Rodar o alembic **in-process**, como
`conftest.prepared_db` já faz.

**Verify**: `alembic upgrade head` limpo num banco com os 43 publicados; depois
`SELECT slug, generates FROM ai_crew.method_version WHERE cardinality(generates) > 0` → 9 linhas.

**Tests**: integration (`tests/test_pg_ai_crew_schema.py`)
**Gate**: back-pg
**Commit**: `feat(api-ai-squad): o banco aceita método escrito pelo Estúdio`

---

### T2: `MethodAutorado` e `generates` no payload

**What**: a entidade do método autorado, e a chave `generates` **sempre presente** no
payload canônico.
**Where**: `src/ai_crew/entities.py`, `src/ai_crew/writer.py` (`_payload_de`),
`tests/test_ai_crew_entidades.py`
**Depends on**: T1
**Reuses**: `DossierAutorado` (`entities.py:83`) como molde exato dos dois campos relaxados
**Requirement**: R4 (parcial)
**Design**: §3.3

**Done when**:
- [ ] `MethodAutorado(MethodDoc)` com `source_path: Optional[str] = None`,
      `content_hash: str = ""` e `generates: list[str] = Field(default_factory=list)`
- [ ] Docstring explica **por que `generates` não entra em `MethodDoc`**: `corpus/entities.py`
      espelha o que um card `.md` pode declarar, e nenhum dos 43 declara `gera:`
- [ ] `_payload_de("method")` emite `"generates": getattr(doc, "generates", [])` — a chave
      **sempre presente**, inclusive para um `MethodDoc` puro
- [ ] Teste unit: `hash_do_payload` de um `MethodDoc` e de um `MethodAutorado` com o mesmo
      conteúdo e `generates` vazio dão o **mesmo** hash
- [ ] `ruff check src` limpo

⚠ Se `generates` aparecer só às vezes no payload, dois documentos com o mesmo conteúdo dão
hashes diferentes conforme o tipo, e o `inalterado` da T3 deixa de funcionar.

**Tests**: unit (`tests/test_ai_crew_entidades.py`)
**Gate**: back-rapido
**Commit**: `feat(api-ai-squad): entidade do método autorado no Estúdio`

---

### T3: `_estado_do_metodo` — comparar payload com payload

**What**: o estado da identidade com os hashes **recalculados** do payload, não os
armazenados.
**Where**: `src/ai_crew/writer.py`, `tests/test_pg_ai_crew_gravar_method.py` (novo)
**Depends on**: T2
**Reuses**: `_estado_da_identidade` (já parametrizado por entidade pela T2 de
`studio-dossies-crud`) e `hash_do_payload` (`writer.py:555`)
**Requirement**: R5
**Design**: §3.5 — **RF-2**

⚠ **É o núcleo da entrega, e vem ANTES de `gravar_method` de propósito.** A tentação é
copiar `gravar_dossier` primeiro e "ajustar o hash depois". Feito nessa ordem, os testes de
`inalterado` falham de um jeito que parece bug do `plan()` — que é código compartilhado com
o ingestor e está correto.

**O problema, em uma linha**: o `content_hash` das 43 linhas ingeridas é o digest do
**arquivo** (`corpus.parser.content_hash`); o que o painel produz é o digest do **payload**
(`hash_do_payload`). São digests de coisas diferentes.

**Done when**:
- [ ] `_hash_da_versao(conn, schema, method_id, *, publicada)` lê as colunas da versão
      (`name`, `kind`, `description`, `sources`, `modes`, `body`, `generates`), monta um
      `MethodAutorado` e devolve `hash_do_payload` dele
- [ ] `_estado_do_metodo` devolve `EstadoIdentidade` com `published_hash` e `draft_hash`
      substituídos pelos recalculados (`dataclasses.replace`)
- [ ] Docstring explica o porquê, citando as duas origens de hash
- [ ] Teste: uma linha **ingerida** (hash de arquivo) e um `MethodAutorado` com o conteúdo
      idêntico produzem o **mesmo** hash por esta função
- [ ] `ruff check src` limpo

**Tests**: integration (`tests/test_pg_ai_crew_gravar_method.py`)
**Gate**: back-pg
**Commit**: `feat(api-ai-squad): estado do método compara payload com payload`

---

### T4: `writer.gravar_method`

**What**: a gravação do método autorado — identidade, versão publicada e a aresta do
artefato visual, numa transação só.
**Where**: `src/ai_crew/writer.py`, `tests/test_pg_ai_crew_gravar_method.py`
**Depends on**: T3
**Reuses**: `gravar_dossier` (`writer.py:870`) como molde de estrutura; `_sempre_publicada`
(806), `_publicada_corrente` (824), `_gravar_versao` (213), `_apontar_publicada` (239)
**Requirement**: R4, R5, R6, R7, R8
**Design**: §3.4

**Done when**:
- [ ] `gravar_method(conn, schema, doc, *, created_by) -> ResultadoGravacao`
- [ ] `doc.source_path = None`; `content_hash` vazio → `hash_do_payload`
- [ ] Identidade nova → `INSERT method (slug, NULL, created_by)` + `v1` `published`
- [ ] Identidade existente → `_estado_do_metodo` (T3) + `_sempre_publicada`
- [ ] `inalterado` sai **cedo**, com zero escrita
- [ ] `_ligar_visual(conn, schema, version_id, path)` — resolve `visual_artifact` por `path`
      (`uq_visual_artifact_path`) e insere `method_visual_artifact`. `None` → nenhuma linha
- [ ] Caminho de visual que não resolve → `ReferenciaDesconhecida`, transação inteira desfeita
- [ ] `MetodoArquivado` (irmã de `DossierArquivado`) quando o slug existe e está arquivado
- [ ] **NÃO existe `MetodoDeOutraOrigem`** — e o docstring diz por quê (D-6 tira o ingestor
      de cena; copiar a recusa travaria o que a entrega existe para destravar)
- [ ] `created_by` gravado só na **criação** e nunca reescrito (R8)
- [ ] Teste **RF-2**: gravar um método **ingerido** com conteúdo idêntico → `acao ==
      "inalterado"` e `COUNT(*) FROM method_version` não muda. **É o teste que prova o
      refinamento**
- [ ] Teste: conteúdo diferente → `vN+1` `published`, ponteiro repontado, versão anterior intacta
- [ ] Teste: `_ligar_visual` sobrevive à troca de versão — o método não perde o visual
- [ ] Teste: dois `sub` distintos gravam o mesmo slug, os dois passam
- [ ] `ruff check src` limpo

**Tests**: integration (`tests/test_pg_ai_crew_gravar_method.py`)
**Gate**: back-pg
**Commit**: `feat(api-ai-squad): grava método autorado no ai_crew`

---

### T5: Arquivar, restaurar e os bloqueadores

**What**: as três funções de ciclo de vida do método no acervo.
**Where**: `src/ai_crew/writer.py`, `tests/test_pg_ai_crew_gravar_method.py`
**Depends on**: T4
**Reuses**: `arquivar_dossier` (1149), `restaurar_dossier` (1238),
`_bloqueadores_do_dossie` (1070) e a dataclass `Bloqueador` (1061) — **que já existe**
**Requirement**: R9, R10
**Design**: §3.6

**Done when**:
- [ ] `_bloqueadores_do_metodo` consulta **duas** arestas: `expert_method` (via
      `expert_version` → `expert`) e `squad_method` (via `squad_version` → `squad`)
- [ ] **Sem filtro por versão publicada**, e o docstring diz por quê: uma versão antiga que
      cite o método mantém a aresta `RESTRICT` viva — "quem usa" inclui quem usou
- [ ] `method_visual_artifact` **não** é consultada (aponta a versão, com `CASCADE`, e aponta
      do método para fora) — registrado em comentário
- [ ] `arquivar_method(conn, schema, slug, *, arquivado_por) -> list[Bloqueador]`; lista
      cheia = **nada** alterado
- [ ] `restaurar_method(conn, schema, slug) -> bool`; `False` quando não estava arquivado
- [ ] Teste: arquivar método livre → `archived_at` preenchido, versões e arestas intactas
- [ ] Teste: arquivar `affinity-diagram` (que agentes declaram) → bloqueadores com slug e
      nome, e `archived_at` continua `NULL`
- [ ] Teste: arquivar método que só um `squad_method` aponta → bloqueador do tipo `squad`
- [ ] Teste: restaurar devolve `True`; restaurar não-arquivado devolve `False`
- [ ] `ruff check src` limpo

**Tests**: integration (`tests/test_pg_ai_crew_gravar_method.py`)
**Gate**: back-pg
**Commit**: `feat(api-ai-squad): arquiva e restaura método do acervo`

---

### T6: `scoping.methods_visiveis`

**What**: o recorte de posse e de arquivamento do acervo de métodos, numa consulta só.
**Where**: `src/ai_crew/scoping.py`, `tests/test_pg_ai_crew_scoping.py`
**Depends on**: T5
**Reuses**: `dossiers_visiveis` (`scoping.py:233`) como molde — mesmo `DISTINCT ON (i.slug)`
e o mesmo desempate de três níveis
**Requirement**: R11
**Design**: §3.7

**Done when**:
- [ ] `MethodVisivel` (dataclass) e `methods_visiveis(conn, schema, tenant_id)`
- [ ] **Uma** consulta, não duas — método não tem filhas (é o que exige a segunda em dossiê)
- [ ] `AND i.archived_at IS NULL` no `WHERE`
- [ ] `size` = `COALESCE(octet_length(v.body), 0)`
- [ ] `origin` derivado de **`v.source_path IS NULL`** → `panel` (**RF-3**), e o docstring
      explica a divergência deliberada com dossiê (lá é `created_by` da identidade, porque é
      cadeado; aqui é procedência)
- [ ] `visualArtifact` por `LEFT JOIN` em `method_visual_artifact` + `visual_artifact`, pela
      versão escolhida
- [ ] Teste: arquivado não aparece
- [ ] Teste: método ingerido responde `origin: "files"`; depois de `gravar_method`, `panel`
- [ ] `ruff check src` limpo

**Tests**: integration (`tests/test_pg_ai_crew_scoping.py`)
**Gate**: back-pg
**Commit**: `feat(api-ai-squad): recorte de métodos visíveis no scoping`

---

### T7: `routes/studio_methods.py` — módulo e as duas leituras

**What**: o módulo novo, registrado, com `GET /studio/methods` e `GET /studio/methods/{slug}`.
**Where**: `src/routes/studio_methods.py` (novo), `src/main.py`,
`tests/test_pg_routes_studio_methods.py` (novo)
**Depends on**: T6
**Reuses**: `routes/studio_dossiers.py` como molde exato (estrutura, `_iso`, `run_sync`,
`_guard`); `routes/_contratos.Corpo`; `tenant.get_resolved_tenant_id` — **todos já existem**
**Requirement**: R12, R13
**Design**: §2, §3.1, §3.2

**Done when**:
- [ ] Módulo novo, `router = APIRouter(tags=["studio-methods"])`, registrado em `main.py` com
      `API_PREFIX`; `routes/__init__.py` continua **vazio**
- [ ] `GET /studio/methods` devolve o acervo **sem `body`**, com `size`, `origin`,
      `updatedAt`, `sources`, `visualArtifact` e `generates`
- [ ] Docstring registra a medição que justifica omitir `body`: 132.610 B de corpos contra
      12.124 B de metadados nos 43 cards — 11×
- [ ] `GET /studio/methods/{slug}` devolve a ficha **com** `body`; 404 no inexistente **e no
      arquivado**
- [ ] As duas **sem** `require_mjv_admin` — ler é de todo mundo (R18/AC3) — mas **com**
      `get_resolved_tenant_id`, que é quem produz o 401
- [ ] O recorte vem de `scoping.methods_visiveis`, não de filtro na rota
- [ ] Docstring do módulo cita a pendência do ALB (`/squad/*` publicado sem gateway) e por que
      aqui ela é menos grave que em agentes: método não tem `persona` nem system prompt
- [ ] Teste: 401 sem `x-user-sub`; 200 com `customer-admin`
- [ ] `ruff check src` limpo

**Tests**: integration (`tests/test_pg_routes_studio_methods.py`)
**Gate**: back-pg
**Commit**: `feat(api-ai-squad): rotas de leitura do acervo de métodos`

---

### T8: As quatro escritas

**What**: `POST`, `PUT`, `DELETE` e `restore`, todas atrás de `require_mjv_admin`.
**Where**: `src/routes/studio_methods.py`, `tests/test_pg_routes_studio_methods.py`
**Depends on**: T7
**Reuses**: as quatro escritas de `studio_dossiers.py` (335, 369, 404, 434) como molde,
inclusive `_bloqueio()` (o 409 com corpo estruturado) e o par `_JaExiste`/`_NaoExiste`
**Requirement**: R14, R15, R16, R17, R18
**Design**: §2

⚠ **A ordem dos portões é 401 → 403 → 422**, e não é escolha da rota: o FastAPI resolve as
dependencies antes de validar o corpo, e `get_current_user_id` é dependency de
`require_mjv_admin`. Um `POST` sem header e com corpo inválido responde **401**.

**Done when**:
- [ ] `POST /studio/methods` → **201**; `slug` vem do cliente, validado (sem espaço, sem
      barra, não vazio); `name` não vazio
- [ ] `PUT /studio/methods/{slug}` → **200**; corpo **sem** `slug`; 404 no inexistente ou
      arquivado; renomear **não** muda o endereço
- [ ] ⚠ `gravar_method` é UPSERT — quem separa criar de editar é a **rota**, com a checagem
      **antes** da escrita (deixar o upsert rodar e olhar `acao` depois já teria gravado)
- [ ] `DELETE` → **204**; em uso → **409** com `bloqueadores[]` **no topo do corpo**
- [ ] `POST /{slug}/restore` → **200**; não arquivado → **404** (pedido sem objeto, não conflito)
- [ ] Slug tomado → 409 · slug de arquivado → 409 citando que existe arquivado
- [ ] `visualArtifact` que não resolve → 422, transação desfeita
- [ ] Teste: as **seis** rotas sem `x-user-sub` → 401
- [ ] Teste: com `x-app-roles: customer-admin` → 403 nas quatro de escrita, 200 nas duas leituras
- [ ] `ruff check src` limpo

**Tests**: integration (`tests/test_pg_routes_studio_methods.py`)
**Gate**: back-pg
**Commit**: `feat(api-ai-squad): CRUD de método do Estúdio pelas rotas`

---

### T9: O ingestor sai de cena, e as travas transversais

**What**: `ingest_ai_crew.py` para de escrever a família `method`, e as duas travas
transversais cobrem as rotas novas.
**Where**: `src/ai_crew/writer.py` (`coletar`, `_arestas`), `scripts/ingest_ai_crew.py`,
`tests/test_pg_ai_crew_ingest.py`, `tests/test_nao_vaza_llm.py`
**Depends on**: T8
**Reuses**: o resumo do ingestor, que já nomeia as famílias
**Requirement**: R19, R28
**Design**: §3.9

**Done when**:
- [ ] `writer.coletar()` deixa de devolver `"method"`
- [ ] O bloco `method_visual_artifact` de `_arestas` (`writer.py:346`) sai junto — a aresta
      não tem quem a declare depois que o método não é coletado
- [ ] `squad_method` **continua** sendo escrita: é declarada pelo manifesto
      (`quality_gate.rubric`), não pelo card do método
- [ ] O resumo do ingestor **diz** que a família `method` está fora por decisão (D-6) —
      silêncio aqui viraria "sumiu sem ninguém notar"
- [ ] Teste: rodar o ingestor depois de um `gravar_method` **não** desfaz a edição
- [ ] Teste: `COUNT(*) FROM method_version` não muda entre duas ingestões
- [ ] `test_nao_vaza_llm.py`: as **seis** rotas não têm `model`, provider nem endpoint —
      asserção sobre o **schema OpenAPI**, que não precisa de banco (o arquivo é unit, usa
      `TestClient` sem lifespan)
- [ ] `ruff check src` limpo

**Tests**: unit (`test_nao_vaza_llm.py`) + integration (`test_pg_ai_crew_ingest.py`)
**Gate**: back-pg
**Commit**: `feat(api-ai-squad): banco vira fonte de verdade do método`

---

### T10 [P]: `studio-types`, store e fixture

**What**: o tipo do método ganha o que a rota traz, o store ganha as ações de carga, e a
fixture para de semear.
**Where**: `studio/lib/studio-types.ts`, `studio/lib/studio-store.tsx`,
`studio/lib/studio-fixture.ts`, `studio-store.test.tsx`, `studio-fixture.test.ts`
**Depends on**: T9
**Reuses**: `StudioFonte` (`studio-types.ts:450`), que **já existe** e já aceita as duas
formas de fonte
**Requirement**: R20, R21, R27
**Fronteira**: 🟢
**Design**: §4

⚠ **`state.methods` NÃO sai do store.** Tem cinco consumidores fora da aba
(`AgentEditorView:116,167`, `ComposeView:334,342,349,1072`, `QualityGateSection:124`,
`studio-to-vitrine.ts:115`). O que muda é **quem o semeia**.

**Done when**:
- [ ] `StudioMethod` ganha `sources`, `visualArtifact`, `origin`, `updatedAt`, `size`, e
      `body?` (**preguiçoso**); `generates` deixa de ser opcional
- [ ] Ações novas: **`methods/loaded`** (substitui a coleção) e **`method/body-loaded`**
      (preenche um corpo)
- [ ] `method/create` e `method/update` **ficam** com a mesma forma; `method/archive` entra
- [ ] `studio-fixture.ts` para de semear `methods`; **`comGera()` sai inteiro** — era o único
      consumidor do `gera` de `modulos-corpus.json`
- [ ] `parseStudioCorpus` **continua** exigindo `methods` no JSON — tirar da validação
      mudaria o contrato do gerador por um motivo que não é dele
- [ ] Os cinco consumidores **não mudam de assinatura** (provado por `typecheck` limpo)

**Tests**: unit (`studio-store.test.tsx`, `studio-fixture.test.ts`)
**Gate**: web
**Commit**: `feat(web): store do estúdio semeado por rota para métodos`

---

### T11 [P]: `method-card.ts` — o card real

**What**: o serializador para de fabricar um `.md` e passa a compor (e a parsear) o card
verdadeiro.
**Where**: `studio/shelf/method-card.ts`, `studio/shelf/method-card.test.ts` (novo)
**Depends on**: T9
**Reuses**: o próprio `lerMethodCard`, que já valida frontmatter e devolve frase de erro
**Requirement**: R24
**Fronteira**: 🟢
**Design**: §4 (`method-card.ts`), **RF-1**

**As sete chaves são uniformes nos 43 cards**, na mesma ordem:
`name, type, kind, description, sources, visual-artifact, modes` — conferido arquivo a arquivo.

**Done when**:
- [ ] `methodCard(m)` compõe o frontmatter nas sete chaves, **nessa ordem**, seguido de `body`
- [ ] **`type: knowledge`** emitido como constante (está em 43 de 43 e não existe no modelo);
      `lerMethodCard` o **aceita e ignora**
- [ ] **`visual-artifact: none`** no caminho de volta de `null` — são **12** dos 43
- [ ] **`gera:`** emitida só quando `generates` não está vazio — os 34 sem componentes mantêm
      o card idêntico ao arquivo
- [ ] `lerMethodCard` **deixa de exigir** o `# ` na primeira linha do corpo: a regra existia
      para extrair o nome, que agora vem do frontmatter
- [ ] Teste de **round-trip sobre os 43** da fixture: `lerMethodCard(methodCard(m))` devolve
      `m`, incluindo os 12 com `visual-artifact: none`
- [ ] Teste: texto ilegível devolve **frase**, não exceção (comportamento atual preservado)

**Tests**: unit (`method-card.test.ts`)
**Gate**: web
**Commit**: `feat(web): o card de método no estúdio é o card real`

---

### T12: `methods-api.ts`

**What**: o cliente de transporte das seis rotas, e as frases de erro.
**Where**: `studio/lib/methods-api.ts` (novo), `studio/lib/methods-api.test.ts` (novo)
**Depends on**: T10, T11
**Reuses**: `studio-api.ts` como molde exato — `apiFetch`, `ApiError` e o desenho de
`erroDoEstudio` (linha 90)
**Requirement**: R22
**Fronteira**: 🟢 (consome `@/lib/api`, que é 🟡 — **consumo, não edição**)

**Done when**:
- [ ] Uma função por rota, todas por `apiFetch` (base URL, `Bearer`, CSRF, retry no 401)
- [ ] `erroDoMetodo(e)` distingue as **duas** causas de 409 pela presença de `bloqueadores`
      no corpo — slug tomado pede renomear, método em uso pede tirar dos agentes primeiro
- [ ] Os `bloqueadores` entram na frase, nomeando quem impede
- [ ] ⚠ Nenhum campo de provider, modelo ou endpoint no tipo do cliente (herda o aviso que
      abre `studio-api.ts`)

**Tests**: unit (`methods-api.test.ts`)
**Gate**: web
**Commit**: `feat(web): cliente das rotas de método do estúdio`

---

### T13: `use-studio-methods.ts`

**What**: o hook que carrega o acervo e expõe as mutações, cada uma escrevendo na API
**antes** de tocar o store.
**Where**: `studio/lib/use-studio-methods.ts` (novo), `use-studio-methods.test.ts` (novo)
**Depends on**: T12
**Reuses**: `hooks/use-fetch.ts` (dedup por `url::token::invalidateKey`, que impede o
double-invoke do StrictMode de virar duas requisições) e `hooks/use-mutation.ts`
(`isPending`, `error`, toast com id estável) — **os dois 🟡, consumidos e não editados**
**Requirement**: R23
**Fronteira**: 🟢 (o hook mora na feature, **não** em `src/hooks/`)

**Done when**:
- [ ] `useFetch` sobre `/squad/studio/methods`; expõe `{ loading, error, recarregar }`
- [ ] Quatro mutações: criar, salvar, arquivar, restaurar
- [ ] `carregarCorpo(slug)` busca o `body` e despacha `method/body-loaded`
- [ ] Cada mutação despacha no store **só** no sucesso — falhou a rota, o store não muda
- [ ] Sucesso bump o `invalidateKey` → a estante reflete sem F5

**Tests**: unit (`use-studio-methods.test.ts`)
**Gate**: web
**Commit**: `feat(web): hook de métodos do estúdio ligado à API`

---

### T14: `MethodShelf.tsx` — a estante troca o reducer por rede

**What**: os gestos passam a chamar o hook, e as recusas que sobram ganham motivo verdadeiro.
**Where**: `studio/shelf/MethodShelf.tsx`, `MethodShelf.test.tsx`
**Depends on**: T13
**Reuses**: o próprio componente — ele **não muda de forma**, perde `dispatch` e ganha chamadas
**Requirement**: R25, R26, e a história P2 da estante
**Fronteira**: 🟢 — consumido **só** pelo `ComposeView`
(`grep -rn "MethodShelf" apps/web/src`)

⚠ **`MOTIVO_METODO` vira mentira depois desta entrega.** Hoje é *"Os cards de método vêm do
repositório do motor"* — com D-6, deixa de ser verdade. Cada gesto que continua recusando
ganha o motivo **dele**, e o bloco ⚠ da Trava 1 no cabeçalho do módulo **sai**.

**Done when**:
- [ ] `useStudioStore().dispatch` direto sai; entra `use-studio-methods`
- [ ] Criar método → `POST`, e só então entra na estante
- [ ] Apagar → confirmação → `DELETE`; **409 → diálogo nomeando** agentes e squads, e o
      método **permanece** na estante
- [ ] Editar → carrega o corpo (`carregarCorpo`) antes de abrir o detalhe no código
- [ ] `Mover` continua recusando, com motivo **novo**: mover é editar os modos (D-7)
- [ ] `Baixar`, `Enviar`, `Novo modo`, `Renomear modo`, `Apagar modo` continuam recusando,
      cada um com o motivo dele
- [ ] Carregando → estado de carregamento; erro de rede → erro nomeado, **nunca** grade de
      modos vazia
- [ ] Os gestos de escrita não são renderizados fora de `mjv-admin`
      (`useCanCurateLibrary()`, `providers/app-role.ts:70` — **já existe**)
- [ ] `ShelfCommandRow.onUpload` omitido para quem não cura — a prop **já é opcional** e o
      comentário dela já cita `canCurateLibrary`. **Zero código novo**
- [ ] Método sem `modes` continua caindo no balde `Sem modo`

**Tests**: unit (`MethodShelf.test.tsx`)
**Gate**: web
**Commit**: `feat(web): estante de Métodos lê e escreve no banco`

---

### T15: `MethodDetailPanel.tsx` — corpo, componentes e o Salvar

**What**: o detalhe mostra o card verdadeiro, edita `generates`, e o Salvar passa a enxergar
edição de corpo.
**Where**: `studio/shelf/MethodDetailPanel.tsx`, `MethodDetailPanel.test.tsx`
**Depends on**: T14
**Reuses**: `ChatMarkdown` (já importado, linha 21) e o `TagInput` que `modes` já usa
**Requirement**: R21, e a história P2 dos Componentes
**Fronteira**: 🟢
**Design**: **RF-4**

⚠ **Bug que esta tarefa fecha.** `disabled={!metadataDirty || cardError !== null}`
(linha 230) e `metadataDirty` só olha `name`, `kind`, `modes` e `description`. Hoje funciona
por acidente — o corpo do card falso **é** a descrição. Com o card real, editar um parágrafo
de `## Armadilhas` deixa o Salvar **desabilitado**.

**Done when**:
- [ ] Preview mostra o `body` real por `ChatMarkdown`, em vez da descrição solta
- [ ] Código mostra o card composto (T11), e escrever nele atualiza os campos
- [ ] `generates` ganha um `TagInput` ao lado de `modes`
- [ ] `sujo = metadataDirty || bodyDirty || generatesDirty`; o Salvar usa `!sujo`
- [ ] `salvar()` (linha 163) passa a enviar `body`, `generates`, `sources` e `visualArtifact`
      — hoje envia só `{...method, name, kind, modes, description}`
- [ ] `reverter()` e o `useEffect` de troca de método zeram também os campos novos
- [ ] Aba Componentes lê `generates` **do método** (que veio da rota), e o preview continua
      vindo de `modulos-corpus.json`
- [ ] Componente que o catálogo não conhece aparece **sem preview** e **não** quebra a aba
- [ ] `onCreateKind` continua recusando (D-7): os três `kind` são os do `CHECK` do banco
- [ ] Teste: editar **só** o corpo habilita o Salvar
- [ ] Teste: método sem `generates` não mostra a aba Componentes

**Tests**: unit (`MethodDetailPanel.test.tsx`)
**Gate**: web
**Commit**: `feat(web): detalhe do método mostra o card real e grava o corpo`

---

### T16: `ComposeView` e `PickMethodDialog` — a porta do agente

**What**: cadastrar método pela ficha do agente vira `POST`, e o passo some para quem não cura.
**Where**: `studio/compose/ComposeView.tsx`, `components/PickMethodDialog.tsx`,
`ComposeView.test.tsx`
**Depends on**: T15
**Reuses**: `useCanCurateLibrary()` — **já existe**
**Requirement**: R25 (AC5), D-10
**Fronteira**: `ComposeView` 🟢 · `PickMethodDialog` 🟡 — **consumido também pelo
`AgentEditorView`** (`grep -rn "PickMethodDialog" apps/web/src`)

**Done when**:
- [ ] `onCreateMethod` (linha 1168) deixa de despachar e chama o hook; o `await` acontece
      **antes** do passo de aviso do diálogo
- [ ] A promessa do diálogo (*"fica disponível para os outros agentes"*) passa a ser verdade
- [ ] `PickMethodDialog` ganha `podeCadastrar?: boolean` com **default `true`**, que esconde
      o passo `novo` — default permissivo para o `AgentEditorView` não perder o gesto sem
      ninguém ter pedido
- [ ] `ComposeView` passa `podeCadastrar={useCanCurateLibrary()}`
- [ ] `metodosCadastrados` (linha 347) continua derivando de `state.methods` — **sem mudança**
- [ ] ⚠ **Diff do `PickMethodDialog` mostrado antes de entregar** (`fronteiras.md`)
- [ ] Teste: com `customer-admin`, o passo "novo" não aparece e a lista de escolha continua

**Tests**: unit (`ComposeView.test.tsx`)
**Gate**: web
**Commit**: `feat(web): cadastrar método pela ficha do agente grava no banco`

---

### T17: Fechamento — portões, UAT e registro

**What**: provar a entrega contra a baseline da T0 e fazer o passo a passo na tela.
**Where**: `.specs/features/studio-metodos-crud/validacao.md` (novo)
**Depends on**: T16
**Reuses**: o roteiro "Na tela" da `spec.md` (10 passos)
**Requirement**: todos

**Done when**:
- [x] Os quatro portões rodados **um de cada vez** e comparados por **conjunto de IDs** com a
      T0 — zero falha nova
- [ ] `alembic heads` mostra **um** head
- [ ] UAT com `mjv-admin`: os 10 passos da seção "Na tela"
- [ ] UAT com `customer-admin`: nenhum gesto de escrita, estante visível, sem o passo de
      cadastrar no `PickMethodDialog`
- [ ] Verificado **no banco** que salvar duas vezes sem editar não criou versão — inclusive
      na **primeira** gravação de um método do corpus (é o que RF-2 existe para garantir)
- [ ] Verificado que `ingest_ai_crew.py` rodado depois de uma edição **não** a desfaz
- [ ] **Dito ao usuário, em uma frase e não em rodapé:** o método criado aqui ainda **não é
      aplicado por agente nenhum** em sessão (R-2 / Out of Scope)
- [ ] R-2 (o método autorado não roda) e R-3 (`generates` sem FK) registrados em
      `.specs/codebase/CONCERNS.md`
- [ ] Pendência registrada: atualizar a linha do `api-ai-squad` no `TESTING.md`, que está
      desatualizada desde 2026-09-01

**Tests**: — **Gate**: back-rapido + back-pg + web + alembic
**Commit**: `docs(studio-metodos): registra validação da entrega`

---

## Conferência 1 — Granularidade

| Tarefa | Escopo | Status |
|---|---|---|
| T0 | 1 documento | ✅ |
| T1 | 1 migration + 3 mudanças de schema (coeso: "o banco aceita método do painel") | ⚠️ coeso — uma migration só, por ser um assunto |
| T2 | 1 classe + 1 linha em `_payload_de` | ✅ |
| T3 | 2 funções irmãs, 1 arquivo | ✅ |
| T4 | 1 função + 1 auxiliar + 1 exceção | ✅ |
| T5 | 3 funções de ciclo de vida, 1 arquivo | ⚠️ coeso — "sair e voltar do acervo" |
| T6 | 1 função + 1 dataclass | ✅ |
| T7 | 1 módulo + 2 rotas de leitura + registro | ✅ |
| T8 | 4 rotas do mesmo recurso | ⚠️ coeso — CRUD de uma entidade |
| T9 | 2 mudanças no ingestor + 2 testes transversais | ⚠️ coeso — "o banco vira fonte de verdade" |
| T10 | 3 arquivos irmãos (tipo → store → fixture) | ⚠️ coeso — uma mudança de contrato |
| T11 | 1 arquivo | ✅ |
| T12 | 1 arquivo | ✅ |
| T13 | 1 arquivo | ✅ |
| T14 | 1 componente | ✅ |
| T15 | 1 componente | ✅ |
| T16 | 2 arquivos (o chamador e o diálogo — a mesma prop) | ⚠️ coeso |
| T17 | 1 documento | ✅ |

Nenhum ❌. As seis ⚠️ são coesão deliberada: em cada uma, separar produziria uma tarefa que
não compila sozinha ou um commit que não descreve nada.

## Conferência 2 — Diagrama × definição

| Tarefa | `Depends on` (corpo) | Diagrama mostra | Status |
|---|---|---|---|
| T0 | — | raiz | ✅ |
| T1 | T0 | T0 → T1 | ✅ |
| T2 | T1 | T1 → T2 | ✅ |
| T3 | T2 | T2 → T3 | ✅ |
| T4 | T3 | T3 → T4 | ✅ |
| T5 | T4 | T4 → T5 | ✅ |
| T6 | T5 | T5 → T6 | ✅ |
| T7 | T6 | T6 → T7 | ✅ |
| T8 | T7 | T7 → T8 | ✅ |
| T9 | T8 | T8 → T9 | ✅ |
| T10 [P] | T9 | T9 → T10 | ✅ |
| T11 [P] | T9 | T9 → T11 | ✅ |
| T12 | T10, T11 | T10 → T12, T11 → T12 | ✅ |
| T13 | T12 | T12 → T13 | ✅ |
| T14 | T13 | T13 → T14 | ✅ |
| T15 | T14 | T14 → T15 | ✅ |
| T16 | T15 | T15 → T16 | ✅ |
| T17 | T16 | T16 → T17 | ✅ |

T10 e T11 são `[P]` e **não dependem uma da outra** — arquivos disjuntos, e as duas só
precisam do contrato da rota (T9). ✅

## Conferência 3 — Co-locação de testes

| Tarefa | Camada tocada | Matriz exige | Tarefa diz | Status |
|---|---|---|---|---|
| T0 | — (só medição) | — | — | ✅ |
| T1 | migrations + `ai_crew` schema | Integration (`-m pg`) | integration | ✅ |
| T2 | `src/ai_crew/*` (entidade) | Unit (`test_ai_crew_*.py`) | unit | ✅ |
| T3 | `ai_crew` escritor (com banco) | Integration (`-m pg`) | integration | ✅ |
| T4 | `ai_crew` escritor | Integration (`-m pg`) | integration | ✅ |
| T5 | `ai_crew` escritor | Integration (`-m pg`) | integration | ✅ |
| T6 | `ai_crew` scoping | Integration (`-m pg`) | integration | ✅ |
| T7 | rotas (com banco) | Integration (`-m pg`) | integration | ✅ |
| T8 | rotas (com banco) | Integration (`-m pg`) | integration | ✅ |
| T9 | ingestão + borda de rota | Integration + Unit | unit **+** integration | ✅ |
| T10 | `web hooks/services` | Unit (Vitest) | unit | ✅ |
| T11 | `web hooks/services` | Unit (Vitest) | unit | ✅ |
| T12 | `web hooks/services` | Unit (Vitest) | unit | ✅ |
| T13 | `web hooks/services` | Unit (Vitest) | unit | ✅ |
| T14 | `web components` | Unit (jsdom) | unit | ✅ |
| T15 | `web components` | Unit (jsdom) | unit | ✅ |
| T16 | `web components` | Unit (jsdom) | unit | ✅ |
| T17 | — (validação) | — | — | ✅ |

Nenhum ❌ e **nenhum `Tests: none` de código**. As duas tarefas sem teste (T0 e T17) não
produzem código — são medição e validação.

---

## Rastreabilidade — requisito → tarefa

| Req | Tarefa | Req | Tarefa |
|---|---|---|---|
| R1, R2, R3 | T1 | R15 | T8 |
| R4 | T2, T4 | R16 | T8 |
| R5 | T3, T4 | R17 | T8 |
| R6 | T4 | R18 | T7, T8 |
| R7 | T4 | R19 | T9 |
| R8 | T4 | R20 | T10 |
| R9 | T5 | R21 | T10, T15 |
| R10 | T5 | R22 | T12 |
| R11 | T6 | R23 | T13 |
| R12 | T7 | R24 | T11 |
| R13 | T7 | R25 | T14, T16 |
| R14 | T8 | R26 | T14 |
| | | R27 | T10 |
| | | R28 | T9 |

Os 28 requisitos da spec têm tarefa. ✅
