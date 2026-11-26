# CRUD de dossiês do Estúdio — Tarefas

**Spec**: `.specs/features/studio-dossies-crud/spec.md`
**Design**: `.specs/features/studio-dossies-crud/design.md`
**Decisões**: `.specs/features/studio-dossies-crud/context.md`
**Status**: **T0 a T9 concluídas ✅** — o BACKEND está completo: as nove rotas de pé, com portão.
**Próxima**: T10 (borda de auth das nove, sem banco) — última do backend, gate `back-rapido`.
**Total**: 18 tarefas · 5 fases · **um único par paralelo**

---

## Comandos de portão

| Portão | Comando | Baseline |
| --- | --- | --- |
| `back-rapido` | `pnpm --filter api-ai-squad test` | 🔴 **17 failed / 1640 passed / 353 skipped** — medido na T0 (`baseline.md`) |
| `back-pg` | `AWS_SECRET_ARN= AWS_SECRET_NAME= AI_SQUAD_TEST_DB=postgresql://aira:aira@localhost:5432/aira_ai_squad_test .venv/Scripts/python.exe -m pytest -m pg -q` | 🔴 medido na T0 — ver `baseline.md` |
| `web` | `pnpm --filter web typecheck` **+** `pnpm --filter web test -- --run src/features/aira-squad` | typecheck ✅ exit 0 · suíte **4 failed / 1607 passed** (2 timeouts + 2 asserções) — oscila, critério próprio em `baseline.md` |
| `alembic` | `CREW_DB_SCHEMA=crew AI_CREW_DB_SCHEMA=ai_crew AWS_SECRET_ARN= AWS_SECRET_NAME= AI_SQUAD_TEST_DB=… .venv/Scripts/python.exe -m alembic heads` | ✅ **um head**: `d1a4b7e92c05` |

### Cinco avisos que custam caro quando esquecidos

⚠ **O `TESTING.md` está desatualizado para o `back-rapido`.** Ele registra *"2 failed /
1366 passed / 275 skipped"* (medido 2026-09-01); o medido na T0 é **17 / 1640 / 353** —
~280 testes a mais e 15 falhas a mais. **A `spec.md` desta entrega foi corrigida para os
números medidos.** As 59 do `-m pg` batem exatamente com o documento. Atualizar o
`TESTING.md` é entrega própria — mexer nela aqui misturaria assuntos.

⚠ **`pnpm --filter api-ai-squad test` roda `ruff check src` ANTES da suíte e aborta se
reprovar** (`scripts/test.mjs`). Lint sujo = suíte não roda. Local é onde deve doer.

⚠ **`AWS_SECRET_ARN=` e `AWS_SECRET_NAME=` zerados não são opcionais no `back-pg`.** A
precedência do `Settings` é `init > AWS Secret > AI_SQUAD_TEST_DB > env > .env`: com o
ponteiro do secret ativo, o secret do LocalStack vence e a `DATABASE_URL` aponta para o
banco de **desenvolvimento** (`aira_app`). Rodar Alembic assim aplica a migration no banco
errado — **já aconteceu** na T2 da entrega irmã.

⚠ **No Windows o interpretador é `.venv/Scripts/python.exe -m pytest`**, não `.venv/bin/pytest`.

⚠ **`CREW_DB_SCHEMA=crew` e `AI_CREW_DB_SCHEMA=ai_crew` são obrigatórias em QUALQUER comando
do alembic** — descoberto na T0, não estava registrado pela entrega irmã. Sem elas,
`a1b2c3d4e5f6` e `707c3224e148` falham alto **no import**, antes de qualquer conexão:
`RuntimeError: AI_CREW_DB_SCHEMA não definida`. É o comportamento desejado (o banco é
compartilhado com `crew`, `ai_squad` e `personas`), mas custa uma rodada para descobrir.

⚠ **Nunca medir dois portões pesados ao mesmo tempo.** A primeira medição do `web test` da
entrega irmã rodou junto com o `-m pg` e fechou com 6 falhas, **todas**
`Test timed out in 15000ms`.

---

## Paralelismo: por que quase não existe aqui

Do `TESTING.md` § Parallelism Assessment:

| Tipo | Parallel-Safe? | Por quê |
|---|---|---|
| `api-ai-squad -m pg` | **Não** | o fixture `conftest.py::prepared_db` faz `DROP SCHEMA crew CASCADE` |
| `api-ai-squad` unit | Sim | sem I/O de banco |
| `web` | Sim | jsdom isolado por arquivo |

**Onze das doze tarefas de backend são verificadas por `-m pg`.** A regra é explícita: se o
tipo de teste não é paralelizável, a tarefa roda sequencial **mesmo que o código não tenha
dependência** — a execução do teste é o gargalo. Logo, **o backend inteiro é sequencial**,
e o único par `[P]` desta entrega está no front (T12 ‖ T13).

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

### Fase 2 — Escritor e leitor (tudo sequencial — `-m pg`)

```
T1 → T2 → T3 → T4 → T5 → T6
```

### Fase 3 — Rotas (sequencial — mesmo arquivo)

```
T6 → T7 → T8 → T9 → T10
```

### Fase 4 — Front (o único paralelo da entrega)

```
                ┌→ T12 [P] ─┐
T10 → T11 ──────┤           ├──→ T14 → T15 → T16
                └→ T13 [P] ─┘
```

⚠ T14 depende de **T12** (o cliente) e T15 de **T13** (o adaptador) — as setas acima
convergem porque a fase inteira só avança quando as duas terminam. O cruzamento exato
está na tabela de conferência ao fim.

### Fase 5 — Fechamento

```
T16 → T17
```

---

## Task Breakdown

### T0: Medir a baseline dos três portões ✅

**What**: registrar a saída de `back-rapido`, `back-pg`, `web typecheck` e `web test`
(isolado) **na árvore de hoje**, para comparar depois por conjunto de IDs.
**Where**: `.specs/features/studio-dossies-crud/baseline.md` (novo)
**Depends on**: nenhuma
**Reuses**: `.specs/features/studio-agentes-crud/baseline.md` — mesma branch, mesmo dia
**Requirement**: — (higiene de verificação)

⚠ **Não é cópia da baseline irmã.** Ela foi medida **antes** da T1 da entrega de agentes.
Qualquer delta contra aquele documento vem do trabalho **de agentes**, não deste — e
precisa ser nomeado assim, senão vira discussão sem prova.

✅ **Atualização durante a execução da T0:** a T1 de agentes foi **commitada**
(`407c5858`) entre o planejamento e a medição. O `d1a4b7e92c05` deixou de ser arquivo não
rastreado e virou revisão commitada — o **R-4 cai de risco ativo para conferência de
rotina**. `alembic heads` confirma **um** head. Detalhe em `baseline.md`.

**Done when**:
- [x] Os quatro comandos rodados **um de cada vez**, em árvore sem alteração desta entrega
- [x] Conjunto de IDs de falha registrado, não só o total — `back-pg` provado por `comm`
- [x] Delta contra `studio-agentes-crud/baseline.md` explicado linha a linha
- [x] Estado do `alembic heads` registrado: **um** head, `d1a4b7e92c05`

**Tests**: — **Gate**: os três
**Commit**: `docs(studio-dossies): registra baseline dos portões`

---

### T1: Migration e modelos — arquivar dossiê e slice ✅

**What**: `archived_at`/`archived_by` nas **duas** identidades (`dossier`, `dossier_slice`),
com índice parcial em cada, escritos, aplicados e provados.
**Where**: `apps/api-ai-squad/alembic/versions/<rev>_ai_crew_dossie_arquivado.py` (novo),
`src/ai_crew/models.py`, `tests/test_pg_ai_crew_schema.py`
**Depends on**: T0
**Reuses**: `d1a4b7e92c05_ai_crew_expert_arquivado.py` como molde exato — mesma forma,
mesma justificativa de `RESTRICT`, mesmo aviso sobre o trigger
**Requirement**: R1

**Done when**:
- [x] `down_revision = "d1a4b7e92c05"` — **encadeada na de agentes** (R-4)
- [x] `alembic heads` mostra **um** head: `e3c6d9a15b28`; o `upgrade head` do `prepared_db`
      roda a cadeia inteira em todo teste `-m pg`, sem reclamar de múltiplos heads
- [x] `downgrade()` remove colunas e índices, e o par upgrade→downgrade→upgrade é limpo —
      provado por **teste**, não por script (ver ⚠ abaixo)
- [x] Schema vem de `AI_CREW_DB_SCHEMA` e a migration **falha alto** sem ela (verificado na
      prática: `RuntimeError` no import, antes de qualquer conexão)
- [x] `Dossier` e `DossierSlice` ganham os dois campos; índices parciais
      `ix_dossier_ativo` e `ix_dossier_slice_ativa` com `WHERE archived_at IS NULL`
- [x] Docstring da migration explica **por que arquivar e não apagar**: as três FKs
      (`expert_dossier.dossier_id`, `squad_expert.dossier_id`,
      `expert_dossier_slice.dossier_slice_id`) são `ondelete="RESTRICT"` — e há um teste
      por FK, que levanta `IntegrityError` no `DELETE`
- [x] Docstring registra que `uq_dossier_slug_*` **não** enxerga `archived_at` — slug de
      arquivado segue reservado, e é por isso que `POST` sobre ele é 409
- [x] Nenhuma linha muda de estado: sem backfill
- [x] `ruff check src` limpo

⚠ **A prova do `downgrade` virou TESTE, não script.** `alembic/env.py` importa `config`, e
`config._inject_secret_env()` só é no-op com `pytest` em `sys.modules` — o que não vale num
processo filho. A entrega irmã contornou definindo `AWS_SECRET_ARN`, e foi assim que a
migration dela foi aplicada no banco de **desenvolvimento**. Aqui o alembic roda
**in-process**, como o `conftest.prepared_db` já faz. O motivo está no docstring de
`_alembic_cfg()`, para ninguém "simplificar" de volta.

⚠ **Descoberto na verificação**: o `back-rapido` **também oscila** —
`test_stream_protocolo.py::test_unsubscribe_acontece_no_finally` falhou uma vez e sumiu na
rodada seguinte, sem edição nenhuma. Registrado em `baseline.md`.

**Resultado dos portões** (comparado por conjunto de IDs contra a T0):

| Portão | T0 | Depois da T1 | Veredito |
|---|---|---|---|
| `ruff check src` | — | All checks passed | ✅ |
| `back-rapido` | 17 / 1640 / 353 | **17 / 1640 / 361** | ✅ mesmo conjunto; +8 *skipped* = os 8 testes `-m pg` novos |
| `back-pg` | 59 / 295 | **59 / 303** | ✅ `comm` **vazio nas duas direções**; +8 *passed* = os mesmos 8 |
| `test_pg_ai_crew_schema.py` | 14 testes | **22 passed** | ✅ sem deleção silenciosa |

**Tests**: integration (`tests/test_pg_ai_crew_schema.py`)
**Gate**: back-pg
**Commit**: `feat(api-ai-squad): permite arquivar dossiê e slice no ai_crew`

---

### T2: `_estado_da_identidade` parametrizado por entidade ✅

**What**: refactor puro — a função tem `squad` cravado na f-string e passa a receber a
entidade, resolvendo tabelas pela tupla `FAMILIAS` que já existe.
**Where**: `apps/api-ai-squad/src/ai_crew/writer.py` (linha ~535)
**Depends on**: T1
**Reuses**: `FAMILIAS` (linha ~35), `EstadoIdentidade` de `versioning.py`
**Requirement**: — (habilita R2/R3)

⚠ **Commit próprio, e o motivo não é estética.** Esta função está no caminho que o
**ingestor** usa. Misturar refactor com comportamento novo é o que a fronteira de tamanho
proíbe (*"refatoração e correção de bug não viajam juntas"*) — se o `-m pg` ficar vermelho
depois, é preciso saber qual metade quebrou.

**Done when**:
- [x] `_estado_da_identidade(conn, schema, entidade, ident_id)` serve `squad`, `dossier` e
      `dossier_slice` sem cópia
- [x] `gravar_squad` continua chamando-a e **nada** do comportamento dele muda
- [x] Nome de tabela vem de `FAMILIAS`, **nunca** de entrada do usuário (mesma disciplina
      da allowlist de `scoping._tabela`)
- [x] `back-pg` idêntico à T0 por conjunto de IDs — **zero** teste novo, zero falha nova
- [x] `ruff check src` limpo

**Resultado medido** (2026-09-24):

| Portão | T1 | Depois da T2 | Veredito |
| --- | --- | --- | --- |
| `ruff check src` | All checks passed | All checks passed | ✅ |
| `back-pg` | 59 failed / 303 passed | **59 / 303** (475.47s) | ✅ `comm` **vazio nas duas direções** |
| `test_pg_ai_crew_gravar_squad.py` | 14 passed | **14 passed** (26.77s) | ✅ |

Diff: **+16 / −6** em `src/ai_crew/writer.py`, arquivo único. Zero teste novo, como pedido
— a não-regressão é provada pelos três testes que já cruzavam a função
(`test_regravar_sem_editar_nao_cria_versao`,
`test_regravar_editado_reescreve_o_rascunho_no_lugar`,
`test_regravar_sobre_publicada_cria_a_versao_seguinte`): são os únicos que caem no ramo
`existente is not None`, o único que a chama.

⚠ **Ao comparar conjuntos de IDs, normalize o prefixo `FAILED `.** A primeira comparação
desta tarefa deu "59 novas e 59 sumidas" — não era regressão, era `agora_t1.txt` gravado
sem o prefixo e `agora_t2.txt` com ele. O `comm` compara texto, não teste. Sempre
`sed 's/^FAILED //; s/ - .*//'` nos dois lados antes de concluir qualquer coisa.

⚠ **`_gravar_versao()` e `_apontar_publicada()` já resolviam a família por
`FAMILIAS[entidade]`** — a função nova segue o idioma dos vizinhos em vez de inventar uma
segunda allowlist. Entidade desconhecida levanta `KeyError` antes de qualquer SQL ser
montado, que é a mesma garantia de `scoping._tabela` por outro mecanismo.

**Tests**: integration (`tests/test_pg_ai_crew_gravar_squad.py` — os que já existem provam
a não-regressão)
**Gate**: back-pg
**Commit**: `refactor(api-ai-squad): parametriza _estado_da_identidade por entidade`

---

### T3: `writer.gravar_dossier` e `writer.gravar_slice` ✅

**What**: a escrita transacional do dossiê e da slice — identidade + versão **publicada**,
numa transação só.
**Where**: `apps/api-ai-squad/src/ai_crew/writer.py`, `src/ai_crew/entities.py`
**Depends on**: T2
**Reuses**: `versioning.plan()`, `hash_do_payload()`, `_gravar_versao()`,
`_apontar_publicada()`, `scoping.resolver` via `_ref()` — **todos já existem**, e
`_identidade_de`/`_payload_de`/`_chave_de` **já têm ramo** para `dossier` e `dossier_slice`
**Requirement**: R2, R3, R4, R5, R8

**Done when**:
- [x] `gravar_dossier(conn, schema, doc, *, created_by)` e `gravar_slice(conn, schema, doc)`
      gravam em UMA transação
- [x] `tenant_id` é carimbado **`NULL`** (D-3) e `created_by` vem do argumento, nunca do
      documento
- [x] Versão nasce **`published`** com `published_at` e `published_version_id` repontado —
      nunca `draft` (não há gesto de publicar)
- [x] Conteúdo igual ao publicado → `acao: "inalterado"`, **zero** escrita
- [x] A versão publicada anterior fica **intacta** — provado por teste que a relê depois
      (INV-10)
- [x] `created_by` divergente **não** levanta `SlugEmUso` (≠ de `gravar_squad`), com
      comentário citando `context.md` D-3 consequência 2
- [x] `gravar_slice` resolve `dossier_slug → dossier_id` e recusa dossiê inexistente com
      `ReferenciaDesconhecida` — por `_dossier_do_acervo`, não por `scoping.resolver` (⚠)
- [x] `gravar_slice` atribui `ordinal = MAX(ordinal)+1` na criação e **preserva** no update
- [x] Escrita em dossiê de origem `files` (`created_by IS NULL`) → recusa nomeada (§3.6)
- [x] `ruff check src` limpo

⚠ **O design não fechava, e só dava para saber tentando.** `dossier_version.source_path`
é `NOT NULL` (nasceu assim em `707c3224e148`), e dossiê do painel não tem arquivo. Nasceu
a migration **`f2b8c5a91d47`**, que repete o que `c9f2a7d31b04` já fizera por
`squad_version`. Virou **R1b** na `spec.md`. Descartado o caminho do `source_path`
sintético: faria a coluna mentir sobre onde o arquivo está — e ela não é o critério de
origem de qualquer forma (`created_by IS NULL` é).

⚠ **Três assinaturas encolheram, e quem pegou foi o `ARG001` do ruff.** `tenant_id` saiu
de `gravar_dossier` e `gravar_slice`; `created_by` saiu de `gravar_slice`. O acervo é um
só (D-3), então não há tenant a recortar, e `DossierSlice` não tem `PosseMixin`, então não
há coluna onde carimbar autoria. R2/R3 corrigidas na `spec.md`. **Consequência para a
T7**: a rota resolve o tenant para o gate de papel e para a leitura, e **não** o repassa
ao escritor.

⚠ **`ResultadoGravacao.squad_id` virou `identidade_id`.** A dataclass passou a servir três
entidades; um campo `squad_id` carregando o id de uma slice engana quem chega depois. Não
é refactor oportunista — é consequência direta do reuso que esta tarefa introduz.

**Tests**: integration (`tests/test_pg_ai_crew_gravar_dossier.py`, novo) — molde:
`test_pg_ai_crew_gravar_squad.py`
**Gate**: back-pg
**Commit**: `feat(api-ai-squad): grava dossiê e slice autorados no painel`

---

### T4: Arquivar, restaurar e mover ✅

**What**: arquivar dossiê (e as slices dele junto) ou recusar nomeando quem usa; restaurar;
mover slice entre dossiês.
**Where**: `apps/api-ai-squad/src/ai_crew/writer.py`
**Depends on**: T3
**Reuses**: as três consultas de aresta do `design.md` §3.4
**Requirement**: R6, R7

**Done when**:
- [x] `arquivar_dossier(conn, schema, slug, *, arquivado_por)` devolve **lista vazia**
      quando arquivou e a **lista de bloqueadores** (tipo + slug + nome) quando recusou
- [x] Arquivar dossiê arquiva **as slices dele junto**, na mesma transação
- [x] `arquivar_slice` consulta `expert_dossier_slice` e recusa igual
- [x] Recusa → **nenhuma** escrita (provado relendo `archived_at` depois)
- [x] Arquivar → versões e arestas continuam no banco, íntegras
- [x] `restaurar_dossier` zera `archived_at`/`archived_by` **e o das slices que saíram com
      ele**; sobre um não-arquivado devolve `False`
- [x] Arquivar duas vezes é idempotente
- [x] `mover_slice` faz `UPDATE dossier_slice SET dossier_id`, preservando id, versões e
      arestas — provado relendo `expert_dossier_slice` depois
- [x] `mover_slice` com `filename` já existente no destino → erro nomeado
      (`uq_dossier_slice_arquivo`), e nada é escrito
- [x] Comentário registra a escolha do §3.4: a checagem do **dossiê** consulta só
      `expert_dossier` e `squad_expert`; quem prende uma slice prende por dentro do dossiê
      que está saindo
- [x] `ruff check src` limpo

⚠ **Restaurar NÃO ressuscita slice apagada antes.** Apagar um documento, depois apagar a
pasta, depois restaurar a pasta — o documento tem de continuar fora. Restaurar a pasta não
é desfazer todo apagamento que já houve dentro dela. O critério é igualdade de
`archived_at`: `now()` no Postgres é o instante de início da TRANSAÇÃO, então o que saiu
junto tem marcador idêntico ao microssegundo e o que saiu antes, não. Nem o design nem
esta tarefa previam o caso; tem teste.

⚠ **`mover_slice` recusa as DUAS pontas de origem `files`.** O §3.6 lista `move` entre os
gestos proibidos em dossiê do motor, mas nem a T4 nem a T7 pediam a checagem por extenso —
ia cair no vão entre as duas. Sair de um dossiê do motor o altera tanto quanto entrar num.

⚠ **`arquivar_*` não reusa `_so_o_painel_escreve`.** Aquela função recusa dossiê
arquivado, e arquivar o que já está arquivado é IDEMPOTENTE, não erro. A recusa de origem
foi separada em `_recusa_origem`. A idempotência vem do `WHERE archived_at IS NULL` do
`UPDATE`, não de um `if` antes dele — é o que preserva o rastro de quem arquivou primeiro.

**Tests**: integration (`tests/test_pg_ai_crew_gravar_dossier.py`)
**Gate**: back-pg
**Commit**: `feat(api-ai-squad): arquiva, restaura e move dossiê e slice`

**Resultado medido — T3 e T4 juntas** (2026-09-25):

| Portão | T2 | Depois de T3+T4 | Veredito |
| --- | --- | --- | --- |
| `ruff check src` | All checks passed | All checks passed | ✅ |
| `back-pg` | 59 failed / 303 passed | **59 / 337** (1060s) | ✅ `comm` **vazio nas duas direções** |
| `test_pg_ai_crew_gravar_dossier.py` | — | **34 passed** (44s) | ✅ 17 da T3 + 17 da T4 |
| `alembic heads` | `f2b8c5a91d47` | `f2b8c5a91d47` | ✅ um head |

⚠ **O portão rodou UMA vez para as duas tarefas.** A primeira tentativa (só T3) foi morta
em 18% pelo Claude Code por pressão de memória da máquina — não por falha de teste. Rodar
uma vez só ao fim da T4 cobre o mesmo raio de alcance pela metade do custo. O que NÃO pode
é fechar tarefa sem o `comm`: nos três arquivos onde moram as 59 falhas o vermelho já é o
normal, e uma troca de falha passaria despercebida na contagem.

---

### T5: `scoping.dossiers_visiveis` ✅

**What**: o leitor do acervo, com o arquivado fora e o desempate de posse correto.
**Where**: `apps/api-ai-squad/src/ai_crew/scoping.py`
**Depends on**: T4
**Reuses**: `experts_visiveis` (linha 116) como molde **exato** — `DISTINCT ON (i.slug)` e o
mesmo desempate de três níveis
**Requirement**: R9

**Done when**:
- [x] `dossiers_visiveis(conn, schema, tenant_id)` devolve dossiê + metadados de slice,
      `size` (`octet_length(body)`) e `updatedAt` (`published_at`) — **sem `body`** (RF-1)
- [x] `AND i.archived_at IS NULL` no `WHERE`, e o mesmo para as slices
- [x] `origin` derivado de `created_by IS NULL` (§3.6), não de coluna nova
- [x] `scoping.resolver` também ignora arquivado — senão o `PUT` do squad ainda
      conseguiria vincular um dossiê arquivado
- [x] Docstring diz por que o corte é aqui e não depois — mesma razão já escrita para o
      recorte por tenant
- [x] `ruff check src` limpo
- [x] **`back-pg`** — rodado ao fim da T9, junto com T7/T8/T9 (ver a tabela da T9)

**Resultado medido** (2026-09-25):

| Verificação | Resultado |
| --- | --- |
| `ruff check src` | All checks passed |
| `test_pg_ai_crew_scoping.py` | **22 passed** (38s) — 9 que já existiam + 13 novos |
| subconjunto do raio largo | **46 passed / 6 failed** — as 6 herdadas de `test_pg_corpus_ingest.py`, mesmos IDs |
| `back-pg` completo | ✅ fechado na rodada da T9 |

⚠ **O portão desta tarefa foi adiado, não pulado.** Ele chegou a ser iniciado e foi
**interrompido a pedido** para seguir direto à T6. Antes da T7, rodei os três arquivos que
cobrem o raio LARGO da mudança — `test_pg_ai_crew_gravar_squad.py`,
`test_pg_ai_crew_ingest.py` e `test_pg_corpus_ingest.py` —, porque `scoping.resolver` está
no caminho de `writer._ref` → `gravar_squad` → ingestor, e era a única mudança do lote com
alcance fora do próprio arquivo. As 6 falhas são as mesmas 6 herdadas. O `back-pg`
completo veio ao fim da T9 e confirmou.

⚠ **O filtro de arquivado no `resolver` é CONDICIONAL, e não por gosto.** `squad` e
`method` não têm a coluna `archived_at`: um `AND archived_at IS NULL` fixo quebraria os
dois com erro de SQL. A allowlist é `_ARQUIVAVEIS = {"expert", "dossier"}`, e
`test_o_resolver_continua_servindo_quem_nao_tem_a_coluna` existe para pegar quem
"simplificar" isso depois.

⚠ **Isto alcança `expert`, que é da entrega irmã.** Deliberado: o módulo inteiro existe
para que a regra de resolução seja escrita UMA vez. Hoje é inócuo — nada arquiva agente
ainda — e quando a entrega de agentes chegar, o comportamento já estará certo.

⚠ **Duas consultas, não um `JOIN`.** A junção repetiria a ficha da pasta uma vez por
documento, e o `DISTINCT ON (i.slug)` — que é o que resolve o desempate de posse —
deixaria passar UM documento por pasta. Os dois recortes não cabem no mesmo `DISTINCT`.

⚠ **`index_body` fica fora da listagem, e foi conferido, não suposto.** `grep` em
`apps/web` não acha `indexBody` em lugar nenhum: o front nunca produz nem consome o campo.
Era candidato a round-trip destrutivo no `PUT`; não é.

**Tests**: integration (`tests/test_pg_ai_crew_scoping.py`)
**Gate**: back-pg
**Commit**: `feat(api-ai-squad): dossiers_visiveis com recorte de posse e arquivamento`

---

### T6: `require_mjv_admin` e `routes/_contratos.py` ✅

**What**: o gate de papel de servidor e a base de corpo com `extra="forbid"`, hoje privada
de `studio.py`.
**Where**: `apps/api-ai-squad/src/tenant.py`, `src/routes/_contratos.py` (novo),
`src/routes/studio.py` (passa a importar `_Corpo`)
**Depends on**: T5
**Reuses**: `MJV_ADMIN_ROLE` (linha 87) e a leitura de `x-app-roles` (linha 143) que já
existem em `tenant.py`
**Requirement**: R18 (parcial)

⚠ **Artefato compartilhado com a entrega de agentes (D-8).** Se ela chegou primeiro, os dois
arquivos já existem — esta tarefa vira conferência de que a assinatura serve, e o commit
some. **Conferir antes de escrever.**

**Done when**:
- [x] `require_mjv_admin` devolve o `sub` e levanta **403** para quem não tem `mjv-admin`
- [x] O **401** vem antes, de `get_current_user_id` — portão antes da forma
- [x] Docstring registra que `x-tenant-id` também é exigido: um request só com o `sub` já é
      401 hoje (`squad-sessoes-tenant-real-do-token`)
- [x] Mora em `tenant.py`, não em módulo novo — um segundo leitor de `x-app-roles` seria a
      semente de dois critérios de "é admin"
- [x] `_Corpo` sai de `studio.py` para `_contratos.py`; `studio.py` importa e **nada** do
      comportamento dele muda
- [x] `ruff check src` limpo

**Conferência de D-8 feita ANTES de escrever**, como a tarefa manda: `src/routes/` não
tinha `_contratos.py` e `grep require_mjv_admin` não achava nada. A entrega irmã **não**
chegou primeiro — os dois artefatos nasceram aqui, e o commit desta tarefa existe.

**Resultado medido** (2026-09-25):

| Portão | Baseline T0 | Depois da T6 | Veredito |
| --- | --- | --- | --- |
| `back-rapido` | 17 failed / 1640 passed / 353 skipped | **17 / 1653 / 408** (129s) | ✅ `comm` **vazio nas duas direções** |
| `test_tenant_resolucao.py` + `test_routes_studio.py` | — | **45 passed** (11s) | ✅ |

As contas fecham: **+13 passed** são os testes desta tarefa; **+55 skipped** são os 47
testes `-m pg` da T3/T4/T5 somados aos 8 da T1, que o gate default pula.

⚠ **`_Corpo` virou `Corpo`.** Um nome com underscore significa "privado do módulo", e o
ponto desta tarefa é justamente que ele passe a atravessar módulos — manter o underscore
seria manter escrito o contrário do que passou a valer. O módulo `_contratos.py` é que
carrega a privacidade, no nível do pacote. `studio.py` importa
`from routes._contratos import Corpo as _Corpo`, então as cinco subclasses dele não mudam
uma linha.

⚠ **Este gate NÃO fecha a forja de header.** A regra de prioridade 10 do ALB publica
`/squad/*` sem passar pelo gateway (decisão C-3): quem forja `x-app-roles: mjv-admin`
direto no ALB passa por `require_mjv_admin`. A mitigação é o gateway apagar headers
forjados (`tenant-context.ts:16-25`), e a pendência do ALB segue registrada. Está escrito
no docstring da função — chamá-la de barreira de perímetro seria mentir sobre o que ela
cobre.

**Tests**: unit sem banco (`tests/test_tenant_resolucao.py` estendido)
**Gate**: back-rapido
**Commit**: `feat(api-ai-squad): gate de servidor mjv-admin e contrato de corpo compartilhado`

---

### T7: Módulo de rotas e as duas leituras ✅

**What**: `routes/studio_dossiers.py` nasce com `GET /studio/dossiers` e
`GET /studio/dossiers/{slug}/slices/{filename}`, registrado no `main.py`.
**Where**: `apps/api-ai-squad/src/routes/studio_dossiers.py` (novo), `src/main.py`
**Depends on**: T6
**Reuses**: `routes/_guard.guard` (503), `Depends(get_resolved_tenant_id)`,
`Depends(get_current_user_id)`, `db.read` — o molde é `routes/studio.py`
**Requirement**: R10

**Done when**:
- [x] `GET /studio/dossiers` devolve o acervo com metadados de slice, `size` e `updatedAt`,
      e **sem `body`** — provado por asserção explícita da ausência da chave
- [x] `GET …/slices/{filename}` devolve o `body` de **uma** slice; 404 para slug ou
      filename inexistente ou arquivado
- [x] Os dois `GET` respondem normalmente **sem** `mjv-admin` (R18/AC3)
- [x] Docstring do módulo registra que `{filename}` **não vira caminho em disco** — é
      parâmetro ligado de `WHERE filename = :f`. É a diferença para `v2/knowledge`, que
      abre arquivo e por isso precisa da allowlist de forma em `read_slice_for_reader`
- [x] Docstring registra o R-1: o dossiê gravado aqui **não chega a sessão nenhuma**
- [x] `routes/__init__.py` continua **vazio** — o registro é `from routes import …` no `main.py`
- [x] `ruff check src` limpo

**Medido**: `test_pg_routes_studio_dossiers.py` → **15 passed** (52s).

⚠ **A rota da slice resolve o dossiê por `scoping.resolver`, não por um `WHERE d.slug`
próprio.** Quem forçou isso foi o `ARG001` do ruff: `tenant_id` estava declarado só para
produzir o 401 e não era lido. A saída certa não era silenciar o aviso — era usar a MESMA
resolução da listagem. Sem isso, esta rota poderia abrir o documento de uma pasta que a
listagem não mostrou (o desempate de posse e o recorte de arquivamento vivem lá).

⚠ **A fixture `espia` precisa de `AUTOCOMMIT`, e a primeira versão custou 7 falhas.**
Aqui ela ESCREVE o cenário antes de a rota ler, e a rota lê por OUTRA conexão (o pool
asyncpg do `db.py`). Dentro de um `eng.begin()`, o `INSERT` só apareceria no commit — que
acontece no teardown, depois do corpo do teste. O sintoma é 404 em cima de linha que
existe, e que some quando se olha o banco à mão. Diferente do `espia` de
`test_pg_routes_studio.py`, que só LÊ depois de a rota gravar.

⚠ **O teste de travessia de caminho passa, e isso não prova a segurança.** `..%2F..%2F`
dá 404 — mas continuaria dando se alguém trocasse a consulta por leitura de arquivo. Quem
segura a decisão é o docstring do módulo. Está escrito dentro do próprio teste.

**Tests**: integration (`tests/test_pg_routes_studio_dossiers.py`, novo) — molde:
`test_pg_routes_studio.py`
**Gate**: back-pg
**Commit**: `feat(api-ai-squad): expõe leitura do acervo de dossiês do estúdio`

---

### T8: As quatro rotas de escrita do dossiê ✅

**What**: `POST`, `PUT`, `DELETE` e `restore` do dossiê, atrás de `require_mjv_admin`.
**Where**: `apps/api-ai-squad/src/routes/studio_dossiers.py`
**Depends on**: T7
**Reuses**: `writer.gravar_dossier` / `arquivar_dossier` / `restaurar_dossier` (T3, T4),
`db.write(lambda s: s.run_sync(...))` — a ponte greenlet que `studio.py` já usa
**Requirement**: R11, R12, R13, R14

**Done when**:
- [x] `POST` cria (**201**) · slug tomado → **409** · slug de arquivado → **409**, citando
      que existe arquivado
- [x] `PUT` atualiza (**200**) · inexistente ou arquivado → **404** · `inalterado` sai no corpo
- [x] `DELETE` arquiva (**204**) · em uso → **409** com `bloqueadores[]` (tipo, slug, nome)
- [x] `POST /{slug}/restore` desarquiva (**200**) · não arquivado → **404**
- [x] Escrever em dossiê de origem `files` → **409** com o motivo do corpus
- [x] `slug` vem do cliente, **não** é derivado do `name` no servidor
- [x] Chave desconhecida no corpo → **422** (`extra="forbid"` de `routes._contratos.Corpo`)
- [x] `ruff check src` limpo

**Medido**: `test_pg_routes_studio_dossiers.py` → **43 passed** (88s), 28 novos.

⚠ **`gravar_dossier` é UPSERT — quem separa criar de editar é a ROTA.** O `POST` checa
existência ANTES de escrever; deixar o upsert rodar e olhar o `acao` depois já teria
gravado uma versão que ninguém pediu, e versão aqui é linha que a INV-10 torna imutável. O
`PUT` faz o simétrico: sem a checagem ele CRIARIA o dossiê, e um `PUT` que cria em cima de
um 404 é surpresa pura. Há teste dos dois lados afirmando que nada foi escrito.

⚠ **O 409 de uso é o único erro desta família com corpo estruturado.** `HTTPException`
envelopa tudo em `{"detail": …}`, então a resposta é montada com `JSONResponse` para
`bloqueadores` sair no topo. O motivo é o R25: *"está em uso por 3 agentes"* não deixa
ninguém resolver nada — a tela precisa do NOME.

⚠ **O `slug` ganhou validação de forma (vazio, barra, espaço → 422)**, além do que a spec
pedia. Ele vira segmento de URL nas oito rotas seguintes, e um slug que não resolve de
volta produziria erro só na próxima navegação, longe da causa.

**Tests**: integration (`tests/test_pg_routes_studio_dossiers.py`)
**Gate**: back-pg
**Commit**: `feat(api-ai-squad): CRUD de dossiê do estúdio`

---

### T9: As três rotas de slice ✅

**What**: `PUT` (upsert), `DELETE` e `move` do documento.
**Where**: `apps/api-ai-squad/src/routes/studio_dossiers.py`
**Depends on**: T8
**Reuses**: `writer.gravar_slice` / `arquivar_slice` / `mover_slice` (T3, T4)
**Requirement**: R15, R16, R17

**Done when**:
- [x] `PUT …/slices/{filename}` cria (**201**) / atualiza (**200**) / `inalterado` ·
      dossiê inexistente → **404**
- [x] `ordinal` **não** é aceito no corpo — o servidor atribui (a tela não tem gesto de
      reordenar, e aceitá-lo abriria estado que nenhuma interface corrige)
- [x] `DELETE …/slices/{filename}` arquiva (**204**) · slice em uso por
      `expert_dossier_slice` → **409** com `bloqueadores[]`
- [x] `POST …/slices/{filename}/move` move (**200**) · destino inexistente → **404** ·
      `filename` colidindo no destino → **409**
- [x] `body` vazio → **422**
- [x] `ruff check src` limpo

**Resultado medido — T5, T7, T8 e T9 numa rodada só** (2026-09-25):

| Portão | T4 | Depois | Veredito |
| --- | --- | --- | --- |
| `ruff check src` | limpo | All checks passed | ✅ |
| `back-pg` | 59 failed / 337 passed | **59 / 414** (992s) | ✅ `comm` **vazio nas duas direções** |
| `test_pg_routes_studio_dossiers.py` | — | **64 passed** (66s) | ✅ 15+28+21 |

**+77 passed** = 13 da T5 (scoping) + 64 das rotas. Zero falha nova, zero que sumiu.

⚠ **`ordinal` é recusado pela AUSÊNCIA no modelo, não por uma regra.** O `extra="forbid"`
de `Corpo` transforma "não declarei o campo" em 422 automático. É mais difícil de remover
sem perceber do que um `if` explícito.

⚠ **`writer._slice_do_dossie` virou público (`slice_do_dossie`).** A rota de `move`
precisa do id da slice para chamar `mover_slice`, e um segundo
`WHERE dossier_id AND filename` do lado do HTTP divergiria deste na primeira mudança de
semântica do arquivado. Uma linha em código da T3, justificada no docstring.

⚠ **O status do `PUT` varia com o desfecho** (201 criou / 200 atualizou), então a resposta
é montada à mão — `status_code` no decorator é fixo. É o que faz a tela saber se acabou de
criar um documento ou de salvar um que já estava lá.

O teste que mais importa é `test_o_move_preserva_id_versoes_e_arestas`: duas versões, uma
aresta `expert_dossier_slice`, move de pasta, e tudo sobrevive. É a prova de por que mover
é gesto próprio — apagar+criar geraria identidade nova com `v1` e deixaria o agente
apontando para a antiga, que pela mesma aresta `RESTRICT` nem poderia ser apagada.

**Tests**: integration (`tests/test_pg_routes_studio_dossiers.py`)
**Gate**: back-pg
**Commit**: `feat(api-ai-squad): CRUD e movimentação de slice de dossiê`

---

### T10: A borda de auth das nove, e o não-vazamento de LLM

**What**: os testes transversais — 401/403 em todas as rotas, sem tocar o banco; e a
garantia de que nenhuma serializa identificador de modelo.
**Where**: `apps/api-ai-squad/tests/test_routes_studio_dossiers.py` (novo),
`tests/test_nao_vaza_llm.py`
**Depends on**: T9
**Reuses**: `test_routes_studio.py` inteiro como molde — o `_DiretorioFalso` e o
`dependency_overrides[tenant.get_user_directory]`
**Requirement**: R18, R19

⚠ **Teste de borda roda SEM Postgres, de propósito.** Todo caso aqui tem de ser recusado
**antes** de qualquer acesso ao banco. Se algum passar do portão, o teste falha por erro de
conexão — que é exatamente o sinal desejado.

**Done when**:
- [ ] Sem `x-user-sub` → **401** nas nove
- [ ] Sem `x-tenant-id` → **401** nas nove (é o portão que fecha a entrada direta pelo ALB,
      que publica `/squad/*` sem auth)
- [ ] Com `x-app-roles: customer-admin` → **403** nas sete de escrita e **200** nas duas de
      leitura
- [ ] Corpo inválido **sem** header responde 401, não 422 — portão antes da forma
- [ ] `test_nao_vaza_llm.py` cobre as nove: nenhuma serializa `model`, provider ou endpoint
- [ ] Um teste registra, em nome, que **não há `persona` neste contrato** — dossiê não tem
      system prompt, e é por isso que o R-1 da entrega de agentes não se repete aqui

**Tests**: unit sem banco (`tests/test_routes_studio_dossiers.py`) + unit
(`test_nao_vaza_llm.py`)
**Gate**: back-rapido
**Commit**: `test(api-ai-squad): borda de auth e não-vazamento nas rotas de dossiê`

> ───── **backend verde — nenhuma falha nova contra T0** ─────

---

### T11: Tipos, store e fixture

**What**: `StudioDossier`/`StudioDossierSlice` ganham `origin`, `size`, `updatedAt` e `body`
opcional; o store ganha duas ações; a fixture para de semear `dossiers`.
**Where**: `apps/web/src/features/aira-squad/studio/lib/studio-types.ts`,
`studio-store.tsx`, `studio-fixture.ts`
**Depends on**: T10
**Reuses**: a forma das ações que o reducer já tem
**Requirement**: R20 (parcial)
**Fronteira**: 🟢

⚠ **`state.dossiers` NÃO sai do store.** Tem cinco consumidores fora da aba
(`AgentEditorView:122,168`, `use-studio-draft:245`, `PlanContent:739`,
`agent-repertoire:83`, `use-corpus-dossiers`). O que muda é **quem o semeia** (RF-2).

**Done when**:
- [ ] `StudioDossierSlice` ganha `size: number`, `updatedAt: string` e `body?: string`
      (preguiçoso), com comentário citando a medição 238,3 KB × 8,9 KB
- [ ] `StudioDossier` ganha `origin: "files" | "panel"` e `updatedAt`
- [ ] Ações novas: **`dossiers/loaded`** (substitui a coleção) e **`slice/body-loaded`**
      (preenche um corpo)
- [ ] `studio-fixture.ts` para de semear `dossiers`; continua semeando `squads`,
      `recipes`, `agents` e `methods`
- [ ] `parseStudioCorpus` **continua** exigindo `dossiers` no JSON — tirar da validação
      mudaria o contrato do gerador por um motivo que não é dele
- [ ] Os cinco consumidores **não mudam de assinatura** (provado por `typecheck` limpo)

**Tests**: unit (`studio-store.test.tsx`, `studio-fixture.test.ts`)
**Gate**: web
**Commit**: `feat(web): store do estúdio semeado por rota para dossiês`

---

### T12 [P]: `dossiers-api.ts`

**What**: o cliente de transporte das nove rotas, e as frases de erro.
**Where**: `apps/web/src/features/aira-squad/studio/lib/dossiers-api.ts` (novo)
**Depends on**: T11
**Reuses**: `studio-api.ts` como molde exato — `apiFetch`, `ApiError`, e o desenho de
`erroDoEstudio` (linha 90)
**Requirement**: R21
**Fronteira**: 🟢 (consome `@/lib/api`, que é 🟡 — **consumo, não edição**)

**Done when**:
- [ ] Uma função por rota, todas por `apiFetch` (base URL, `Bearer`, CSRF, retry no 401)
- [ ] `erroDoDossie(e)` distingue **três** causas de 409 — slug tomado, em uso
      (`bloqueadores` presente no corpo) e origem `files` — com frase própria para cada
- [ ] Os `bloqueadores` entram na frase, nomeando quem impede
- [ ] ⚠ Nenhum campo de provider, modelo ou endpoint no tipo do cliente (herda o aviso que
      abre `studio-api.ts`)

**Tests**: unit (`dossiers-api.test.ts`, novo) — molde: `studio-api.test.ts`
**Gate**: web
**Commit**: `feat(web): cliente das rotas de dossiê do estúdio`

---

### T13 [P]: `dossier-to-knowledge.ts` — origem em vez de prefixo

**What**: o adaptador para de derivar `size`/`updatedAt` e passa a usá-los do dado;
`isCorpusId` passa a consultar `origin`.
**Where**: `apps/web/src/features/aira-squad/studio/lib/dossier-to-knowledge.ts`
**Depends on**: T11
**Reuses**: ele mesmo — só a fonte dos campos muda
**Requirement**: R20 (parcial)
**Fronteira**: 🟢

**Done when**:
- [ ] `size` vem do dado, não de `new TextEncoder().encode(s.body).length`
- [ ] `updatedAt` vem do dado — **deixa de ser `""`**, e "Mais recentes" passa a ordenar de
      verdade (o comentário atual admite que derivar data do nada faria a ordenação mentir)
- [ ] `isCorpusId` deriva de `origin === "files"`; `CORPUS_PREFIX` segue sendo como o id é
      **montado**, não o que decide origem
- [ ] `semComentariosHtml` **fica** — os `<!-- Audience: … -->` estão no `body` gravado, e a
      razão de escondê-los na exibição não mudou
- [ ] Docstring atualizado: o módulo adapta a **rota**, não mais a fixture

**Tests**: unit (`dossier-to-knowledge.test.ts`)
**Gate**: web
**Commit**: `refactor(web): adaptador de dossiê lê origem e tamanho do dado`

---

### T14: `use-studio-dossiers.ts`

**What**: o hook que carrega o acervo e expõe as sete mutações, cada uma escrevendo na API
**antes** de tocar o store.
**Where**: `apps/web/src/features/aira-squad/studio/lib/use-studio-dossiers.ts` (novo)
**Depends on**: T12
**Reuses**: `hooks/use-fetch.ts` (dedup por `url::token::invalidateKey`, que impede o
double-invoke do StrictMode de virar duas requisições) e `hooks/use-mutation.ts`
(`isPending`, `error`, toast com id estável) — **os dois 🟡, consumidos e não editados**
**Requirement**: R21
**Fronteira**: 🟢 (o hook mora na feature, **não** em `src/hooks/`)

**Done when**:
- [ ] `useFetch` sobre `/squad/studio/dossiers`; expõe `{ loading, error, recarregar }`
- [ ] Sete mutações: criar/renomear/apagar/restaurar dossiê; upsert/apagar/mover slice
- [ ] Cada mutação despacha no store **só** no sucesso — falhou a rota, o store não muda
- [ ] Sucesso bump o `invalidateKey` → a árvore reflete sem F5
- [ ] `carregarCorpo(slug, filename)` busca o `body` e despacha `slice/body-loaded`

**Tests**: unit (`use-studio-dossiers.test.ts`, novo)
**Gate**: web
**Commit**: `feat(web): hook de dossiês do estúdio ligado à API`

---

### T15: `KnowledgeExplorer.tsx` — os dez gestos

**What**: o arquivo pesado (998 linhas) troca `useState` por rede, e três gestos que o
banco não sustenta somem da interface.
**Where**: `apps/web/src/features/aira-squad/studio/knowledge/KnowledgeExplorer.tsx`
**Depends on**: T13, T14
**Reuses**: o próprio componente — ele **não muda de forma**, perde estado e ganha chamadas
**Requirement**: R20, R22, R25
**Fronteira**: 🟢 — consumido **só** pelo `ComposeView`
(`grep -rn "studio/knowledge/KnowledgeExplorer" apps/web/src`). O explorer da biblioteca é
arquivo **diferente** (`features/knowledge/`) e **não** é tocado.

**Done when**:
- [ ] `useState(MOCK_KNOWLEDGE_DOCS)` e `useState(KNOWLEDGE_FOLDER_SEED)` saem; os dois
      imports de mock saem do arquivo
- [ ] Os dez gestos chamam o hook: criar/renomear/apagar pasta, upload, renomear/editar/
      mover/apagar documento, baixar, buscar
- [ ] **"Nova subpasta"** e **"Mover"** de pasta saem de `folderActions` (D-5)
- [ ] `UPLOAD_ACCEPT` vira `.md,.txt`; arrastar outro tipo **recusa nomeando o motivo**,
      sem subir nada
- [ ] O seletor de destino de "Mover documento" lista dossiês em **um nível só**, sem
      indentação
- [ ] Abrir documento é assíncrono: `selected` só é preenchido **depois** que o corpo
      resolve, com estado pendente na linha — evita piscar painel vazio e **não** exige
      prop nova no `KnowledgeDocPanel`
- [ ] Carregando → estado de carregamento; erro de rede → erro nomeado, **nunca** árvore
      vazia
- [ ] 409 por uso → diálogo **nomeando** os agentes, e o dossiê **permanece** na árvore
- [ ] `ShelfCommandRow.onUpload` omitido para quem não cura — a prop **já é opcional** e o
      comentário dela já cita `canCurateLibrary`. **Zero código novo.**

**Tests**: unit (`KnowledgeExplorer.test.tsx`)
**Gate**: web
**Commit**: `feat(web): tela de Dossiês do estúdio lê e escreve no banco`

---

### T16: `KnowledgeDocPanel` e `ComposeView` — o gate e o read-only

**What**: o painel deixa de oferecer salvar onde não pode, e o `canUpload` vira gate de
papel de verdade.
**Where**: `apps/web/src/features/aira-squad/studio/knowledge/KnowledgeDocPanel.tsx`,
`studio/compose/ComposeView.tsx`
**Depends on**: T15
**Reuses**: `useCanCurateLibrary()` (`providers/app-role.ts:70`) — **já existe**; e o
`onSave` opcional do painel, que **já** torna tudo leitura quando omitido
**Requirement**: R23, R24
**Fronteira**: 🟢

⚠ **Fecha um bug vivo, de graça.** Hoje `onSave` é passado **sempre**, e `updateDoc` filtra
`ownDocs` — então editar uma slice do corpus já perde a edição em silêncio.

**Done when**:
- [ ] Documento de origem `files`, ou usuário sem `mjv-admin` → **`onSave` não é passado**,
      e o painel inteiro vira leitura (comportamento que o próprio docstring já promete)
- [ ] `description` e `tags` viram read-only, derivados de `sources` — não têm coluna em
      `dossier_slice_version`
- [ ] `ComposeView`: `canUpload` deixa de ser a constante `true` e vira
      `useCanCurateLibrary()`
- [ ] O comentário atual do `ComposeView` (*"O gate do estúdio é o da rota
      (`canManageSquad`): quem autora envia material para os dossiês"*) **sai** — ficou falso
- [ ] `useCorpusDossiers(true)` continua na linha 373, **sem mudança**
- [ ] Com `customer-admin`: nenhum ⋮ de ação, nenhum "Enviar arquivo", árvore visível e
      navegável

**Tests**: unit (`KnowledgeDocPanel.test.tsx`, `ComposeView.test.tsx`)
**Gate**: web
**Commit**: `feat(web): gate de curadoria e leitura do corpus na tela de Dossiês`

---

### T17: Fechamento — portões, UAT e registro

**What**: provar a entrega contra a baseline de T0 e fazer o passo a passo na tela.
**Where**: `.specs/features/studio-dossies-crud/validacao.md` (novo)
**Depends on**: T16
**Reuses**: o roteiro de "Na tela" da `spec.md` (11 passos)
**Requirement**: todos

**Done when**:
- [ ] Os quatro portões rodados **um de cada vez** e comparados por **conjunto de IDs** com
      T0 — zero falha nova
- [ ] `alembic heads` mostra **um** head (R-4)
- [ ] UAT com `mjv-admin`: os 11 passos da seção "Na tela"
- [ ] UAT com `customer-admin`: nenhum gesto de escrita, árvore visível
- [ ] Verificado **no banco** que salvar duas vezes sem editar não criou versão
- [ ] Verificado que `ingest_ai_crew.py` rodado depois de uma edição **não** a desfaz, e que
      um dossiê do painel não é alvo dele (§3.6)
- [ ] **Dito ao usuário, em uma frase e não em rodapé:** o dossiê criado aqui ainda **não
      entra no prompt de nenhum agente** (R-1 / D-4)
- [ ] R-2 (duas telas, dois acervos) e R-9 (o chip de procedência lê disco) registrados em
      `.specs/codebase/CONCERNS.md`
- [ ] Pendência registrada: atualizar a linha do `api-ai-squad` no `TESTING.md` (17/1640/348)

**Tests**: — **Gate**: back-rapido + back-pg + web
**Commit**: `docs(studio-dossies): registra validação da entrega`

---

## Conferência 1 — Granularidade

| Tarefa | Escopo | Status |
|---|---|---|
| T0 | 1 documento | ✅ |
| T1 | 1 migration + 2 colunas × 2 tabelas (coeso: "o banco aceita arquivar") | ✅ |
| T2 | 1 função | ✅ |
| T3 | 2 funções irmãs, 1 arquivo | ✅ |
| T4 | 4 funções de ciclo de vida, 1 arquivo | ⚠️ coeso — o mesmo assunto ("sair e voltar do acervo") |
| T5 | 1 função | ✅ |
| T6 | 1 função + 1 extração | ✅ |
| T7 | 1 módulo + 2 rotas de leitura | ✅ |
| T8 | 4 rotas do mesmo recurso | ⚠️ coeso — CRUD de uma entidade |
| T9 | 3 rotas do mesmo sub-recurso | ⚠️ coeso |
| T10 | 2 arquivos de teste transversais | ✅ |
| T11 | 3 arquivos irmãos (tipo → store → fixture) | ⚠️ coeso — uma mudança de contrato |
| T12 | 1 arquivo | ✅ |
| T13 | 1 arquivo | ✅ |
| T14 | 1 hook | ✅ |
| T15 | 1 componente | ✅ |
| T16 | 2 componentes, 1 assunto (o gate) | ⚠️ coeso |
| T17 | 1 documento | ✅ |

Nenhum ❌. Os cinco ⚠️ são "2-3 coisas relacionadas no mesmo arquivo/assunto", que a regra
admite. Quebrar T8 em quatro tarefas faria quatro commits no mesmo arquivo pelo mesmo
motivo — ruído, não granularidade.

## Conferência 2 — Diagrama × definição

| Tarefa | `Depends on` (corpo) | Diagrama | Status |
|---|---|---|---|
| T0 | — | raiz | ✅ |
| T1 | T0 | `T0 → T1` | ✅ |
| T2 | T1 | `T1 → T2` | ✅ |
| T3 | T2 | `T2 → T3` | ✅ |
| T4 | T3 | `T3 → T4` | ✅ |
| T5 | T4 | `T4 → T5` | ✅ |
| T6 | T5 | `T5 → T6` | ✅ |
| T7 | T6 | `T6 → T7` | ✅ |
| T8 | T7 | `T7 → T8` | ✅ |
| T9 | T8 | `T8 → T9` | ✅ |
| T10 | T9 | `T9 → T10` | ✅ |
| T11 | T10 | `T10 → T11` | ✅ |
| T12 `[P]` | T11 | `T11 → T12` | ✅ |
| T13 `[P]` | T11 | `T11 → T13` | ✅ |
| T14 | T12 | `T12 → T14` | ✅ |
| T15 | T13, **T14** | `T13 → … → T15` e `T14 → T15` | ✅ |
| T16 | T15 | `T15 → T16` | ✅ |
| T17 | T16 | `T16 → T17` | ✅ |

**T12 e T13 não dependem uma da outra** — arquivos distintos, ambos após T11. `[P]` válido.

## Conferência 3 — Co-locação de teste

| Tarefa | Camada tocada | Matriz exige | Tarefa diz | Status |
|---|---|---|---|---|
| T0 | — | — | — | ✅ |
| T1 | migrations + `ai_crew` schema | Integration `-m pg` | integration | ✅ |
| T2 | `ai_crew` (versão) | Integration `-m pg` | integration | ✅ |
| T3 | `ai_crew` publicação | Integration `-m pg` | integration | ✅ |
| T4 | `ai_crew` publicação | Integration `-m pg` | integration | ✅ |
| T5 | `ai_crew` scoping | Integration `-m pg` | integration | ✅ |
| T6 | borda de auth/tenant | Unit sem banco | unit | ✅ |
| T7 | rotas (com banco) | Integration `-m pg` | integration | ✅ |
| T8 | rotas (com banco) | Integration `-m pg` | integration | ✅ |
| T9 | rotas (com banco) | Integration `-m pg` | integration | ✅ |
| T10 | rotas (borda) | Unit (TestClient) | unit | ✅ |
| T11 | web hooks/services | Unit | unit | ✅ |
| T12 | web hooks/services | Unit | unit | ✅ |
| T13 | web hooks/services | Unit | unit | ✅ |
| T14 | web hooks/services | Unit | unit | ✅ |
| T15 | web components | Unit jsdom | unit | ✅ |
| T16 | web components | Unit jsdom | unit | ✅ |
| T17 | — | — | — | ✅ |

Nenhum ❌. Nenhuma tarefa produz código não verificado, e **nenhuma difere teste para outra
tarefa**.

---

## Rastreabilidade

| Requisito | Tarefas |
|---|---|
| R1 | T1 |
| R2, R3, R4, R5, R8 | T3 |
| R6, R7 | T4 |
| R9 | T5 |
| R10 | T7 |
| R11, R12, R13, R14 | T8 |
| R15, R16, R17 | T9 |
| R18 | T6, T10 |
| R19 | T10 |
| R20 | T11, T13, T15 |
| R21 | T12, T14 |
| R22 | T15 |
| R23, R24 | T16 |
| R25 | T15 |
