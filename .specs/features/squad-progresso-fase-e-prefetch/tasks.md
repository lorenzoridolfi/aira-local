# Progresso por fase + prefetch único de banco — Tasks

**Design:** [design.md](./design.md) · **Spec:** [spec.md](./spec.md) · **Decisões:** [context.md](./context.md)
**Status:** Draft — aguardando o go para executar

## Ferramentas da execução (definidas pelo usuário, 2026-07-28)

- **Skill em todas as tarefas de código (T1–T15):** `coding-guidelines`. Nenhuma outra.
- **MCP:** nenhum (os disponíveis — cdk, Drive, Gmail — não tocam este escopo).
- **Modo:** **sequencial**, uma tarefa por vez, mesmo nas fases marcadas `[P]`. O `[P]`
  fica no documento como informação de dependência (o que *poderia* correr junto), não
  como instrução de paralelismo. Sub-agentes paralelos já custaram trabalho perdido neste
  repo; o ganho de tempo não paga o risco no working tree.
- **Reporte:** resultado do gate ao fim de cada tarefa, antes de seguir para a próxima.

---

## Ambiente de execução (mudou em 2026-07-28, durante a T4)

A execução saiu do working tree principal para um **git worktree isolado**:
`.claude/worktrees/squad-progresso`, na branch `feat/squad-progresso-fase-e-prefetch`.

**Motivo:** outra sessão estava editando `src/store_corpus.py` no mesmo diretório
(feature `crew-corpus-fonte-configuravel`, que cria `src/corpus_contract.py`). As duas
mudanças chegaram a coexistir e depois a outra sessão desfez a dela. Duas sessões no
mesmo arquivo é como se perde trabalho — e T5 mexe em `engine/loader.py`, que aquela
feature provavelmente também toca.

**Conflito de desenho ainda em aberto:** aquela feature quer `VisualBundle` e
`CorpusNotFound` em `corpus_contract.py` (para o adaptador de arquivo não depender do de
banco); a T3 daqui moveu `VisualBundle` para `engine/models.py` (para o motor não
depender do store). Quando as duas forem integrar, isto vira um merge explícito — que é
exatamente o que o worktree torna visível em vez de silencioso.

**Bug observado no código da outra feature** (enquanto existiu, para quando refizerem):
`store_corpus.py` importava `CorpusNotFound` de `corpus_contract` **e continuava
definindo a classe abaixo** — a definição local vencia o import. Medido:
`store_corpus.CorpusNotFound is corpus_contract.CorpusNotFound` → `False`, contra o que
a própria docstring afirmava. Um `raise` do adaptador de arquivo não seria pego pelos
`except CorpusNotFound` das rotas.

**Comando do gate no worktree** (o worktree não tem `.venv`; o binário do tree principal
serve, porque o `rootdir` do pytest é o diretório corrente):

```bash
cd .claude/worktrees/squad-progresso/apps/api-ai-squad && \
  /Users/user/Projetos/Aira/Plataform/apps/api-ai-squad/.venv/bin/pytest -q
```

⚠ **Normalize o caminho antes do diff de IDs.** Dois testes são parametrizados com o
caminho absoluto do repo (`test_readout_template_and_context_exist[...]`), então no
worktree eles têm ID diferente e o diff acusa 2 falhas novas que não existem:

```bash
norm() { sed -E 's#/Users/user/Projetos/Aira/Plataform(/\.claude/worktrees/[^/]+)?#<ROOT>#g'; }
```

---

## Regras de gate deste feature

| Gate | Comando | Critério |
| --- | --- | --- |
| **quick-py** | `cd apps/api-ai-squad && .venv/bin/pytest -q` | Falhas = **os mesmos IDs** do baseline (22 ambientais). Compare com `grep '^FAILED' \| sed 's/ - .*//' \| sort` + `diff` — **nunca** por contagem. |
| **quick-web** | `cd apps/web && pnpm vitest run "src/features/aira-squad/"` | Verde no subconjunto. ⚠ **A barra final é obrigatória**: sem ela o filtro também casa `aira-squad-legacy/`, que tem 1 falha pré-existente (timeout em `LibraryView.test.tsx`) e produziria vermelho não relacionado. |
| **build-web** | `cd apps/web && pnpm test && pnpm typecheck` | `pnpm lint` fica **fora**: o eslint do `apps/web` está quebrado no ambiente (dependência faltando), então incluí-lo produziria vermelho não relacionado. |
| **pg** | `cd apps/api-ai-squad && AWS_SECRET_ARN= AWS_SECRET_NAME= AI_SQUAD_TEST_DB=… .venv/bin/pytest -m pg -q` | Só T16. **Nunca** dois agentes com `-m pg` ao mesmo tempo (o fixture faz `DROP SCHEMA crew CASCADE`). |

⚠ Após qualquer fase `[P]`, revisar `git diff` de **todos** os arquivos antes de commitar —
sub-agentes paralelos já produziram perda de trabalho neste repo.

---

## Execution Plan

```
Fase 0 (sequencial — obrigatória antes de tudo)
  T0  captura do baseline de falhas

Fase 1 (paralela)
  ├── T1  store_corpus: fetchers com sessão
  ├── T2  store: fetchers com sessão
  ├── T3  RunBundle (modelo)
  ├── T4  session_live (registro em memória)
  ├── T6  deliverable recebe `visual`
  └── T13 squad-engine.ts: tipos + handlers

Fase 2 (paralela)
  ├── T5  loader.load_run_bundle          (dep: T1, T2, T3)
  └── T14 ReasoningFeed + HubChatPanel    (dep: T13)

Fase 3 (paralela)
  ├── T7  runner consome o bundle         (dep: T5, T6)
  └── T15 CanvasView: fábrica + estados   (dep: T13, T14)

Fase 4 (sequencial)
  T8  runner emite plan/progress          (dep: T7)

Fase 5 (sequencial)
  T9  _run_session: prefetch + live + heartbeat   (dep: T4, T5, T8)

Fase 6 (paralela)
  ├── T10 catch-up do stream              (dep: T9)
  ├── T11 remoção do loader por entidade  (dep: T7, T9)
  └── T12 teste anti-vazamento de LLM     (dep: T9)

Fase 7 (sequencial)
  T16 validação medida + UAT              (dep: T10, T11, T12, T15)
```

---

## Task Breakdown

### T0: Capturar o baseline de falhas ✅

**What**: Gravar os IDs das falhas pré-existentes das duas suítes, para o gate ser
comparação de conjunto e não de número.
**Where**: `<scratchpad>/baseline-squad.txt` (fora do repo)
**Depends on**: None · **Requirement**: gate de todas

**Done when**:
- [x] `.venv/bin/pytest -q | grep '^FAILED' | sed 's/ - .*//' | sort` gravado — **22 linhas**, conforme esperado (504 passando, 139 skipped)
- [x] Front rodado: escopo `src/features/aira-squad/` = **40 arquivos / 272 testes, verde**
- [x] Divergência do número esperado seria **bloqueio** — não houve

**Resultado (2026-07-28):**

| Suíte | Baseline |
| --- | --- |
| `api-ai-squad` (default) | 22 failed · 504 passed · 139 skipped |
| `apps/web` — `src/features/aira-squad/` | 0 failed · 272 passed (40 arquivos) |
| `apps/web` — `aira-squad-legacy/` | 1 failed (timeout `LibraryView.test.tsx`) — **fora de escopo**, motivo da barra final no filtro |

**Tests**: none · **Gate**: none
**Commit**: `docs(ai-squad): registra o baseline de falhas do gate`

---

### T1: `store_corpus` — promover os `_op` a fetchers que recebem a sessão [P] ✅
**Status:** ✅ 2026-07-28 · `02d31fb4` · gate: mesmos 22 IDs, 511 passando (+7)


**What**: Extrair de cada `load_*` o corpo do `_op(s)` para uma função nomeada
`fetch_*(s, …)`; o público vira `await db.read(lambda s: fetch_*(s, …))`.
**Where**: `apps/api-ai-squad/src/store_corpus.py`
**Depends on**: None · **Reuses**: os próprios `_op(s)` já existentes
**Requirement**: PREF-01, PREF-06

**Done when**:
- [ ] Existem `fetch_recipe`, `fetch_agent`, `fetch_squad`, `fetch_dossier_parts`, `fetch_rubric`, `fetch_visual_bundle`, todos recebendo a `AsyncSession` como 1º parâmetro
- [ ] Os públicos (`load_recipe`, `load_agent`, `load_squad`, `load_dossier_parts`, `load_rubric`, `load_visual_bundle`) mantêm assinatura, retorno e **as mesmas exceções** (`CorpusNotFound`)
- [ ] Nenhum `fetch_*` abre sessão por conta própria (grep: nenhum `db.read` dentro deles)
- [ ] Teste novo: duas entidades carregadas **na mesma** sessão devolvem o mesmo resultado dos públicos
- [ ] Gate quick-py passa (IDs iguais ao baseline)

**Tests**: unit · **Gate**: quick-py
**Verify**: `.venv/bin/pytest -q tests/test_pg_corpus_runtime.py tests/test_corpus_load.py` (os que não exigem banco continuam verdes)
**Commit**: `refactor(ai-squad): fetchers de corpus recebem a sessão`

---

### T2: `store` — fetchers de sessão e ajustes [P] ✅
**Status:** ✅ 2026-07-28 · `5aa6df74` · gate: mesmos 22 IDs, 515 passando (+4). Testes provados por mutação (a implementação veio antes do teste nesta task).


**What**: Mesma promoção para o que a retomada lê: `fetch_session(s, sid)` e
`fetch_adjustments(s, sid)`; `get_session`/`get_adjustments` delegam.
**Where**: `apps/api-ai-squad/src/store.py`
**Depends on**: None · **Reuses**: `_op(s)` de `get_session` (linha ~283) e `get_adjustments` (~194)
**Requirement**: PREF-02

**Done when**:
- [ ] `fetch_session` e `fetch_adjustments` existem e recebem a sessão
- [ ] `get_session`/`get_adjustments` mantêm assinatura e retorno (inclusive `None` para sid inexistente)
- [ ] `get_hitl` **não** é tocado (por decisão: o modo sai do registro em memória)
- [ ] Gate quick-py passa

**Tests**: unit · **Gate**: quick-py
**Commit**: `refactor(ai-squad): fetchers de sessão recebem a sessão`

---

### T3: Modelo `RunBundle` [P] ✅
**Status:** ✅ 2026-07-28 · `d69873e0` · gate: mesmos 22 IDs, 520 passando (+5)


**What**: Um modelo pydantic imutável com tudo que a run consome.
**Where**: `apps/api-ai-squad/src/engine/models.py`
**Depends on**: None · **Reuses**: `Squad`, `Recipe`, `Agent`, `PhaseArtifact` do mesmo arquivo
**Requirement**: PREF-01

**Done when**:
- [ ] Campos exatamente como no design (§Data Models): `squad`, `recipe`, `agents`, `dossiers`, `rubric`, `visual`, `done_artifacts`, `adjustments`
- [ ] `frozen=True` (lido pelas threads do `ThreadPoolExecutor` do `_spawn`)
- [ ] `arbitrary_types_allowed` só pelo `VisualBundle` (classe com `__slots__`, não pydantic)
- [ ] Teste: instanciar com o mínimo (sem retomada) e afirmar que mutar levanta
- [ ] Gate quick-py passa

**Tests**: unit · **Gate**: quick-py
**Commit**: `feat(ai-squad): modelo RunBundle`

---

### T4: `session_live` — registro em memória por sessão [P] ✅
**Status:** ✅ 2026-07-28 · `6d9c5416` · gate: mesmos 22 IDs, 530 passando (+10)


**What**: Módulo novo com o estado vivo da sessão (modo HITL + último plan/progress),
protegido por lock.
**Where**: `apps/api-ai-squad/src/session_live.py` (novo) + `tests/test_session_live.py` (novo)
**Depends on**: None · **Reuses**: padrão do `events.Broker` (dict de módulo + `threading.Lock`)
**Requirement**: PREF-05, PROG-07

**Done when**:
- [ ] API: `start(sid, *, hitl)`, `set_hitl`, `get_hitl(sid, *, default)`, `set_plan`, `set_progress`, `snapshot(sid)`, `end(sid)`
- [ ] `get_hitl` de sid desconhecido devolve o `default` (não levanta)
- [ ] `snapshot` de sid desconhecido devolve `None`
- [ ] `end` é idempotente
- [ ] Teste: `start` → `set_hitl(True)` → `get_hitl` reflete; `end` → volta ao `default`
- [ ] Teste: 2 threads escrevendo e lendo em paralelo não corrompem o dict (loop curto com `threading`)
- [ ] Docstring registra a premissa **por processo** (mesma do `broker` e do `_ConcurrencyGate`)
- [ ] Gate quick-py passa

**Tests**: unit · **Gate**: quick-py
**Commit**: `feat(ai-squad): registro em memória do estado vivo da sessão`

---

### T6: `build_deliverable` recebe o bundle visual [P] ✅
**Status:** ✅ 2026-07-28 · gate: mesmos 22 IDs, 544 passando · `test_deliverable.py` 21/21


**What**: Trocar a leitura interna `loader.load_visual_bundle(rel)` por um parâmetro
`visual: VisualBundle | None`, mantendo a degradação atual (None → fallback markdown).
**Where**: `apps/api-ai-squad/src/engine/deliverable.py`, `src/engine/runner.py` (1 linha, chamador), `tests/test_deliverable.py`
**Depends on**: None · **Reuses**: o `if bundle is None` já existente (linha ~522)
**Requirement**: PREF-04

**Done when**:
- [ ] `build_deliverable(..., visual)` é kwarg **obrigatório**
- [ ] `deliverable.py` não importa mais `loader`
- [ ] O chamador em `runner.py` passa `loader.load_visual_bundle(recipe.readout_template)` **provisoriamente** (vira `bundle.visual` em T7)
- [ ] `visual=None` continua produzindo `None` + o `logger.warning` de template ausente
- [ ] `tests/test_deliverable.py` ajustado; nenhum teste some (contar antes/depois)
- [ ] Gate quick-py passa

**Tests**: unit · **Gate**: quick-py
**Commit**: `refactor(ai-squad): entregável recebe o bundle visual por parâmetro`

---

### T5: `loader.load_run_bundle` — a travessia única ✅
**Status:** ✅ 2026-07-28 · gate: mesmos 22 IDs, 544 passando (+14)


**What**: Uma função que, num `db.db_call` + um `db.read`, monta o `RunBundle` inteiro.
**Where**: `apps/api-ai-squad/src/engine/loader.py` + `tests/test_run_bundle.py` (novo)
**Depends on**: T1, T2, T3 · **Reuses**: `fetch_*` (T1/T2), `_cap_dossier` já existente
**Requirement**: PREF-01, PREF-02, PREF-06

**Done when**:
- [ ] `load_run_bundle(squad_slug, *, sid, resume) -> RunBundle` existe e faz **1** `db.db_call` envolvendo **1** `db.read`
- [ ] Ordem interna: squad → recipe → agentes (membros + `synthesizer`, deduplicados) → dossiês → rubrica → visual → (se `resume`) artefatos + ajustes
- [ ] `cap_dossier(parts)` extraída, aplicando `DOSSIER_FILE_MAX_CHARS` por parte e `DOSSIER_MAX_CHARS` no total (comportamento idêntico ao `load_dossier` de hoje)
- [ ] `resume=False` devolve `done_artifacts=[]` e `adjustments={}` **sem** consultar sessão
- [ ] Slug morto de time/receita/agente/dossiê/rubrica levanta `CorpusNotFound` (um teste por entidade)
- [ ] Template ausente devolve `visual=None` (única degradação silenciosa, como hoje)
- [ ] Teste: espião em `db.read` conta **1** chamada durante `load_run_bundle`
- [ ] As funções por entidade do loader **continuam existindo** (remoção é T11 — cada task tem de ficar verde sozinha)
- [ ] Gate quick-py passa

**Tests**: unit · **Gate**: quick-py
**Verify**: `.venv/bin/pytest -q tests/test_run_bundle.py` → contador de `db.read` == 1
**Commit**: `feat(ai-squad): prefetch único do corpus por run`

---

### T7: `CrewRunner.run` consome o bundle ✅
**Status:** ✅ 2026-07-28 · gate: mesmos 22 IDs, 544 passando

**⚠ DESVIO DE ESCOPO (merge backward, previsto pelo próprio skill):** o prefetch em
`_run_session` veio para cá, não ficou em T9. Trocar a assinatura de `run()` sem adaptar
o único chamador de produção deixaria a suíte vermelha ao fim da task — e "task verde
sozinha" é regra. T9 fica com o que sobrou: `session_live`, eventos de progresso,
heartbeat e o PATCH.

**Dois enganos corrigidos durante a execução, ambos pegos pelo gate:**
1. Embrulhei `loader.load_run_bundle` num `db.db_call` — ela JÁ é síncrona e faz a
   travessia por dentro. O sintoma foi `'NoneType' object has no attribute 'close'`.
2. O regex que trocou `squad_slug=` por `bundle=` acertou também o `RunTrace(...)`, que
   legitimamente recebe `squad_slug`. Revertido só ali.

**Observação de ambiente:** `test_deliverable_fanout_is_independent_of_max_workers` mede
tempo de parede e falhou UMA vez sob carga (quando eu rodava a suíte duas vezes na mesma
invocação). Sozinho passa 5/5; a suíte inteira deu 22/544 em três execuções seguidas. O
gate virou script (`scratchpad/gate.sh`) que roda a suíte UMA vez.


**What**: Substituir as chamadas ao loader dentro do runner pelo `bundle`, e mover
`done_artifacts`/`adjustments` para dentro dele.
**Where**: `apps/api-ai-squad/src/engine/runner.py`
**Depends on**: T5, T6 · **Reuses**: estrutura atual de `run()` (o laço de fases não muda)
**Requirement**: PREF-03, PREF-04

**Done when**:
- [ ] `run(..., bundle: RunBundle)` é parâmetro **obrigatório**; `done_artifacts` e `adjustments` saem da assinatura
- [ ] `runner.py` não importa mais `engine.loader`
- [ ] `_quality_verdict` usa `bundle.rubric`; `_load_rubric` é removido
- [ ] `synthesizer` vem de `bundle.agents` (ausência = chave faltando, com o mesmo fail-soft de hoje: cai no orquestrador com `logger.warning`)
- [ ] `build_deliverable` recebe `bundle.visual`
- [ ] Teste: run completa com bundle stub e provider stub **sem** nenhuma chamada a `db` (espião em `db.db_call` == 0 dentro do runner)
- [ ] `tests/test_runner_stub.py` e demais chamadores de `run()` ajustados; nenhum teste some
- [ ] Gate quick-py passa

**Tests**: unit · **Gate**: quick-py
**Commit**: `refactor(ai-squad): runner consome o RunBundle`

---

### T8: `CrewRunner` emite `plan` e `progress` ✅
**Status:** ✅ 2026-07-28 · gate: mesmos 22 IDs, 554 passando (+10)


**What**: Montar o roteiro (fases da receita + cauda sintética) e narrar cada transição.
**Where**: `apps/api-ai-squad/src/engine/runner.py` + `tests/test_run_progress.py` (novo)
**Depends on**: T7 · **Reuses**: `with self._trace.phase(...)` delimita os pontos de emissão; ids `PHASE_DELIVERABLE`/`PHASE_QUALITY_GATE` de `run_trace`
**Requirement**: PROG-01, PROG-02, PROG-06

**Done when**:
- [ ] `run(..., on_plan=None, on_progress=None)` aceita os callbacks (opcionais: o chat e a suíte antiga seguem sem cerimônia)
- [ ] `on_plan` dispara **uma vez**, antes da primeira fase, com `{session_id, total, phases[{phase_id,name,index,status}]}`
- [ ] A cauda entra no plano: `__quality_gate__` só quando `squad.quality_gate.enabled`; `__deliverable__` só quando `recipe.readout_template`
- [ ] Na retomada, as fases de `bundle.done_artifacts` saem no plano com `status:"done"`
- [ ] `on_progress` dispara `running` ao entrar e `done` ao sair de **toda** fase, inclusive as duas da cauda
- [ ] Nenhum payload contém texto de fase, provider, modelo ou contagem de tokens
- [ ] Teste: run de 3 fases + cauda → 1 `plan` com `total` correto e pares `running`/`done` na ordem
- [ ] Gate quick-py passa

**Tests**: unit · **Gate**: quick-py
**Commit**: `feat(ai-squad): motor narra o roteiro e o progresso por fase`

---

### T9: `_run_session` — prefetch, registro vivo e fim do evento `token` ✅
**Status:** ✅ 2026-07-28 · gate: mesmos 22 IDs, 570 passando (+16). O prefetch já tinha
vindo em T7 (merge backward); aqui entraram registro vivo, progresso publicado, heartbeat
e o PATCH.

**Decisão de semântica do heartbeat, tomada na implementação:** a janela é reiniciada por
QUALQUER publicação de progresso, não só por outro heartbeat. Sem isso, o primeiro delta
logo após um `running` publicava um `generating` redundante com o evento que acabara de
sair. Heartbeat é "não houve novidade há N segundos".

**Acoplamento documentado por teste:** quem cria a entrada em `session_live` é a ROTA. Se
alguém remover esse `start`, o worker segue publicando fase, mas o progresso some para
quem conecta no meio — `test_sem_registro_vivo_nao_ha_heartbeat_nem_catch_up` existe para
essa remoção falhar no CI e não em produção.


**What**: Ligar tudo no worker: uma leitura, progresso publicado, `token` fora do ar,
HITL da memória.
**Where**: `apps/api-ai-squad/src/routes/sessions.py` + `tests/test_run_session_progress.py`, `tests/test_run_session_db_once.py` (novos)
**Depends on**: T4, T5, T8 · **Reuses**: `broker.publish`, `_sse`, o `finally` que já libera a vaga
**Requirement**: PROG-01..05, PREF-01, PREF-02, PREF-05

**Done when**:
- [ ] `bundle = db.db_call(loader.load_run_bundle(...))` substitui os `db_call` de `get_session`, `get_adjustments` e `get_hitl`
- [ ] `create_session` chama `session_live.start(sid, hitl=body.hitl)` **antes** de abrir a thread; `approve_gate` refaz o registro com `await store.get_hitl(sid)`
- [ ] `gate_pause` e o snapshot `interactive` leem `session_live.get_hitl(sid, default=False)`
- [ ] `PATCH /sessions/{id}/hitl` grava no banco **e** em `session_live`
- [ ] `on_plan`/`on_progress` publicam no broker e gravam em `session_live`
- [ ] `on_token` não publica mais: vira heartbeat throttled por `PROGRESS_HEARTBEAT_S` (constante de módulo, **não** env), republicando o `progress` corrente com `activity:"generating"`
- [ ] `finally` chama `session_live.end(sid)` junto do `_session_gate.release()`
- [ ] Escritas inalteradas (`add_artifact`, `set_status`, `set_readout`, `set_deliverable`, `set_gate`) e os 4 desfechos do trace preservados
- [ ] Teste: contador em `db.db_call` durante uma run completa (LLM stub) → **1 leitura**; escritas seguem contadas à parte
- [ ] Teste: a captura de eventos da run não contém **nenhum** `type == "token"`
- [ ] Teste: provider espião confirma `on_delta is not None` em todas as chamadas (o streaming interno sobreviveu)
- [ ] Teste: `PROGRESS_HEARTBEAT_S` monkeypatchado para ~0 → deltas produzem `progress` com `activity`
- [ ] Teste: `PATCH /hitl` durante a run muda o gate seguinte sem nenhum `db_call` na thread
- [ ] `tests/test_run_session_trace.py` (4 desfechos) continua verde
- [ ] Gate quick-py passa

**Tests**: unit · **Gate**: quick-py
**Verify**: `.venv/bin/pytest -q tests/test_run_session_db_once.py tests/test_run_session_progress.py tests/test_run_session_trace.py`
**Commit**: `feat(ai-squad): progresso por fase e leitura única de banco no worker`

---

### T10: Catch-up do stream com `plan` + último `progress` [P] ✅
**Status:** ✅ 2026-07-28 · gate: mesmos 22 IDs, 574 passando


**What**: O gerador SSE reidrata o progresso de quem conecta no meio.
**Where**: `apps/api-ai-squad/src/routes/sessions.py` (`stream_session`) + `tests/test_stream_catchup_progress.py` (novo)
**Depends on**: T9 · **Reuses**: o bloco de catch-up de `phase` já existente
**Requirement**: PROG-07

**Done when**:
- [ ] Antes dos `phase` persistidos, emite `plan` e o último `progress` de `session_live.snapshot(sid)` quando existirem
- [ ] Sessão sem snapshot (encerrada / processo reiniciado) segue o caminho de hoje, sem quebrar
- [ ] Sessão `done`/`error` continua indo direto ao `ended`
- [ ] Watchdog e a pausa em gate intactos
- [ ] Teste com `TestClient`: `plan` e `progress` chegam **antes** do primeiro `phase`
- [ ] Gate quick-py passa

**Tests**: unit · **Gate**: quick-py
**Commit**: `feat(ai-squad): catch-up do progresso no stream`

---

### T11: Remover o loader por entidade [P] ✅
**Status:** ✅ 2026-07-28 · gate: mesmos 22 IDs, 574 passando

**⚠ Um teste `-m pg` foi REESCRITO e ainda não foi executado.** `tests/test_pg_loader.py`
exercitava `loader.load_recipe/load_agent/load_squad` contra o banco. Essas funções não
existem mais, então o arquivo passou a exercitar `load_run_bundle` — mesmas asserções,
mesma topologia (fachada síncrona chamada de outra thread, como o worker). A execução
depende de Postgres e fica pendente de **T16**; até lá, o arquivo está verificado só por
coleta (`--collect-only`).

**11 testes quebraram na remoção e o conserto revelou o que eles de fato testavam:**
committees e `test_runner_stub` chamavam `loader.load_squad/load_agent/load_dossier`, que
a fixture `corpus_do_disco` substituía pelo leitor de ARQUIVO. Ou seja, liam disco o tempo
todo — agora com `import corpus_files as loader`, explícito.


**What**: Apagar o que ficou sem chamador depois de T7/T9.
**Where**: `apps/api-ai-squad/src/engine/loader.py`
**Depends on**: T7, T9 · **Requirement**: PREF-03

**Done when**:
- [ ] Removidas: `load_recipe`, `load_agent`, `load_squad`, `load_dossier`, `load_rubric`, `load_visual_bundle` e `list_squads` (esta já não tinha chamador — só menções em docstrings de `src/corpus/*`)
- [ ] `grep -rn "loader\." apps/api-ai-squad/src` só encontra `load_run_bundle` e `cap_dossier`
- [ ] Docstring do módulo atualizada (⚠ do deadlock permanece: continua valendo para `load_run_bundle`)
- [ ] Nenhum import órfão (`ruff`/`python -c "import loader"` limpo)
- [ ] Gate quick-py passa

**Tests**: none (remoção coberta pelos testes de T5/T7/T9 — a matriz não exige teste próprio para deleção) · **Gate**: quick-py
**Commit**: `refactor(ai-squad): remove o loader por entidade`

---

### T12: Anti-vazamento de LLM nos eventos novos [P] ✅
**Status:** ✅ 2026-07-28 · gate: mesmos 22 IDs, 576 passando

Verificado POR MUTAÇÃO: injetei `provider`/`deployment` no payload do plano e os dois
testes ficaram vermelhos; revertido em seguida. Um dos testes usa lista FECHADA de campos,
não lista de proibidos — campo novo com nome inocente ("engine", "backend") passaria na
varredura de pistas.


**What**: Estender a varredura existente para `plan` e `progress`.
**Where**: `apps/api-ai-squad/tests/test_nao_vaza_llm.py`
**Depends on**: T9 · **Reuses**: o padrão de varredura por substring já usado no arquivo
**Requirement**: PROG-06

**Done when**:
- [ ] A serialização de `plan` e `progress` é varrida contra provider, modelo, deployment e endpoint configurados
- [ ] O teste falha se alguém adicionar `model`/`provider` ao payload (verificar por mutação: adicionar o campo, ver vermelho, remover)
- [ ] Gate quick-py passa

**Tests**: unit · **Gate**: quick-py
**Commit**: `test(ai-squad): progresso não vaza identidade de LLM`

---

### T13: `squad-engine.ts` — tipos e handlers novos [P] ✅
**Status:** ✅ 2026-07-28 · `streamSquadSession` não tinha teste nenhum; agora tem 5.


**What**: Contrato do cliente: entram `plan`/`progress`, sai `token`.
**Where**: `apps/web/src/features/aira-squad/lib/squad-engine.ts` + `squad-engine.test.ts`
**Depends on**: None · **Reuses**: o `addEventListener` de `phase` como molde
**Requirement**: UI-03

**Done when**:
- [ ] Tipos `SquadPlanPhase`, `SquadPlan`, `SquadProgress` exportados conforme o design
- [ ] `SquadToken` e o listener `token` **removidos**
- [ ] `streamSquadSession` aceita `onPlan` e `onProgress`
- [ ] Teste: fake EventSource emitindo `plan`/`progress` chama os handlers; emitir `token` não chama nada
- [ ] `grep -rn "SquadToken\|onToken" apps/web/src/features/aira-squad` volta vazio ao fim da fase 3 (o legacy em `aira-squad-legacy` **não** é tocado)
- [ ] Gate quick-web passa

**Tests**: unit · **Gate**: quick-web
**Commit**: `feat(web): cliente do squad consome plan e progress`

---

### T14: `ReasoningFeed` vira checklist (+ prop do `HubChatPanel`) ✅
**Status:** ✅ 2026-07-28 · 8 testes novos.

**Bug latente encontrado:** o efeito de auto-scroll chamava `scrollIntoView` sem
opcional, e o jsdom não implementa esse método. O componente nunca tinha tido teste, então
ninguém batia nessa linha fora do navegador. Passou a `?.()`, seguindo a convenção que já
existia em `OpportunityCommitteeReadout.tsx:202`.


**What**: Trocar o texto ao vivo por lista de fases com estado.
**Where**: `apps/web/src/features/aira-squad/components/ReasoningFeed.tsx`, `HubChatPanel.tsx` (só a forma da prop `reasoning`) + `ReasoningFeed.test.tsx` (novo)
**Depends on**: T13 · **Reuses**: `PhaseCard` (vira o item concluído), `fmtDuration`
**Requirement**: UI-01, UI-02, UI-03, UI-04

**Done when**:
- [ ] Props: `{ steps, running, plan, progress }`; `LivePhaseCard` removido
- [ ] Cada fase do `plan` renderiza em um de três estados: concluída (expande o markdown), em andamento (spinner + rótulo + tempo da fase), pendente (neutra)
- [ ] Cabeçalho mostra `Fase N de M · <nome>` — **sentence case**, sem CAPSLOCK (tom de voz Aira)
- [ ] Sem `plan` (backend antigo), degrada para a lista de `steps` de hoje, sem texto ao vivo
- [ ] Sessão concluída não deixa fase presa em "em andamento"
- [ ] `aria-live` de fase concluída preservado
- [ ] Teste RTL: `plan(3) → progress(2, running) → phase(1)` → DOM mostra "2 de 3", 1 concluída, 1 em andamento, 1 pendente
- [ ] Teste RTL: sem `plan`, renderiza como hoje
- [ ] Gate quick-web passa

**Tests**: unit · **Gate**: quick-web
**Commit**: `feat(web): checklist de fases no lugar do texto ao vivo`

---

### T15: `CanvasView` — fábrica única de handlers e estados novos ✅
**Status:** ✅ 2026-07-28 · `pnpm typecheck` limpo · escopo `aira-squad/` 287 verdes ·
suíte inteira do web com as MESMAS falhas do baseline (mesmos arquivos e contagens).

**A duplicação escondia uma divergência real:** o bloco do início da sessão escrevia uma
mensagem no chat ao perder a conexão; o da reidratação, não. Virou o parâmetro
`avisaNoChat`, explícito, em vez de continuar como diferença acidental entre duas cópias.

**A prova do segundo call site foi para `CanvasView.session.test.tsx`** (SQSD-3c), que já
tem a montagem com auth — no `CanvasView.test.tsx` o `useFetch` nunca dispara, porque ele
retorna cedo sem `accessToken`, e o teste passaria sem exercitar nada.


**What**: Unificar os dois blocos de handlers duplicados e trocar `squadLive` por
`squadPlan`/`squadProgress`.
**Where**: `apps/web/src/features/aira-squad/CanvasView.tsx` + `CanvasView.test.tsx`
**Depends on**: T13, T14 · **Reuses**: os próprios handlers de hoje (linhas ~528 e ~934)
**Requirement**: UI-01, UI-02, UI-03

**Done when**:
- [ ] `buildSquadHandlers({...})` é a **única** definição de `onPhase`/`onPlan`/`onProgress`/`onGate`/`onEnded`; os dois call sites (início e reidratação) a usam
- [ ] Estados `squadPlan`/`squadProgress` substituem `squadLive` em **todas** as 8 ocorrências (start, reidratação, cleanup, ended, gate)
- [ ] `reasoning` passado ao `HubChatPanel` carrega `plan` e `progress`
- [ ] `CanvasView.test.tsx` deixa de mockar `onToken` e passa a exercitar `onPlan`/`onProgress`
- [ ] Teste: reidratação de sessão em andamento (o segundo call site) também mostra o checklist — a prova não pode ser feita só no caminho de criação
- [ ] Gate build-web passa (`pnpm test && pnpm typecheck`)

**Tests**: unit · **Gate**: build-web
**Commit**: `refactor(web): handlers do stream do squad numa fábrica única`

---

### T16: Validação medida + UAT ⚠ PARCIAL (o `-m pg` fechou)

**Status:** ⚠ 2026-07-28 — a parte que dependia SÓ desta máquina foi feita; o resto está
**bloqueado por ambiente** (sem Postgres local, sem VPN/dev).

### Feito

**Medição do "antes", por time real do catálogo** (contagem das travessias que o código
antigo faria: manifesto + receita + 1 agente por membro + 1 dossiê por membro + rubrica +
template + `get_hitl` por gate):

| time | antes | depois |
| --- | ---: | ---: |
| comite-de-crise-comportamento-do-consumidor | 8 | 1 |
| comite-de-crise-pensadores | 9 | 1 |
| comite-de-crise-risco | 8 | 1 |
| innovation-crew-v3 | 13 | 1 |
| opportunity-committee | 14 | 1 |
| squad-inteligencia-estrategica-claro | 11 | 1 |
| **média** | **10,5** | **1** |

Retomada de gate somava outras 2 (`get_session` + `get_adjustments`).

⚠ **Isto CORRIGE um número que eu vinha repetindo.** Spec, design, docstrings e mensagens
de commit diziam "20+", extrapolado de um time hipotético de 8 membros com dossiê. O
catálogo real vai de 8 a 14. Todas as ocorrências foram corrigidas no código e nos
documentos; as mensagens de commit antigas ficam com o número inflado no histórico.

### Bloqueado

### `-m pg` ✅ (rodado em 2026-07-28, depois de liberar disco)

O bloqueio não era falta de Postgres: a VM do Docker estava com **58,4 GB 100% ocupados,
0 disponível** — era isso que mantinha o `aira-db` (MySQL) em loop de restart e impedia o
`aira-postgres` (definido no `docker-compose.yml` do repo, pgvector/pg16) de subir. Um
`docker builder prune -f` (só cache de build, nada de imagem ou volume) devolveu o disco
a 37%.

| Suíte `-m pg` | Resultado |
| --- | --- |
| Esta branch | **7 failed, 136 passed** |
| `develop` (worktree temporário, mesmo banco) | **7 failed, 135 passed** |
| Diferença | **Mesmos 7 IDs** — todos em `test_api_flow.py`, que faz `POST /squad/sessions` sem o campo `squad`, obrigatório no contrato desde outra feature (422 → `KeyError: 'session_id'`). Pré-existentes. |

**`tests/test_pg_loader.py`, o arquivo reescrito às cegas em T11, passou: 10/10** contra o
corpus real ingerido — incluindo o fail-loud de `CorpusNotFound`, a rubrica e o template
do readout chegando no mesmo bundle.

O banco descartável é `aira_ai_squad_test` no container `aira-postgres`; ele já existia de
sessões anteriores (volume persistido). Para desligar: `docker compose stop postgres`.

### Ainda bloqueado (exige VPN + dev)

| Item | Bloqueio |
| --- | --- |
| Sessão real em dev: captura do SSE com 0 `token`, ≥1 `plan`, `progress` por fase | VPN + dev |
| Tempo entre `POST /sessions` e o primeiro `progress` (antes × depois) | Idem |
| UAT visual no canvas + retomada de gate | Idem |


**What**: Provar os números da spec em ambiente real, não só em stub.
**Where**: dev (VPN) · **Depends on**: T10, T11, T12, T15
**Requirement**: todos os Success Criteria

**Done when**:
- [ ] `-m pg` verde: mesmos **7** IDs de falha do baseline (rodar **sozinho**, sem outro agente no banco)
- [ ] Sessão real em dev: captura do SSE tem **0** eventos `token`, ≥1 `plan` e pares `progress` por fase
- [ ] Contagem de leituras de banco por run medida no log/instrumentação: **1** (registrar o número anterior medido no mesmo time, para o antes/depois ser real)
- [ ] Tempo entre `POST /sessions` e o primeiro `progress` anotado (antes × depois)
- [ ] UAT visual no canvas: checklist preenche, nenhum texto picado, entregável abre ao final
- [ ] Retomada de gate: aprovar um gate e ver o checklist continuar de onde parou (não zerar)
- [ ] Resultado registrado no fim deste arquivo (seção Validação)

**Tests**: integration + manual · **Gate**: pg + build-web
**Commit**: `docs(ai-squad): resultado da validação do progresso por fase`

---

## Check 1 — Granularidade

| Task | Escopo | Status |
| --- | --- | --- |
| T0 | 2 comandos, 0 arquivo do repo | ✅ |
| T1 | 1 arquivo, 6 extrações mecânicas do mesmo padrão | ✅ coeso |
| T2 | 1 arquivo, 2 extrações | ✅ |
| T3 | 1 modelo | ✅ |
| T4 | 1 módulo novo (7 funções triviais sobre 1 dict) | ✅ coeso |
| T5 | 1 função + 1 helper extraído | ✅ |
| T6 | 1 assinatura + 1 linha no chamador | ✅ |
| T7 | 1 método (`run`) + 2 usos internos | ✅ |
| T8 | 1 responsabilidade nova no mesmo método | ✅ |
| T9 | 1 função (`_run_session`) + 3 pontos de registro nas rotas irmãs | ⚠️ maior task; coesa por ser **um** fluxo, e quebrá-la deixaria estado intermediário quebrado |
| T10 | 1 gerador | ✅ |
| T11 | remoção em 1 arquivo | ✅ |
| T12 | 1 arquivo de teste | ✅ |
| T13 | 1 módulo de cliente | ✅ |
| T14 | 1 componente + 1 prop no pai | ✅ coeso |
| T15 | 1 componente | ✅ |
| T16 | validação | ✅ |

---

## Check 2 — Diagrama × definição

| Task | `Depends on` (corpo) | Diagrama | Status |
| --- | --- | --- | --- |
| T0 | None | Fase 0, sem seta | ✅ |
| T1 | None | Fase 1 | ✅ |
| T2 | None | Fase 1 | ✅ |
| T3 | None | Fase 1 | ✅ |
| T4 | None | Fase 1 | ✅ |
| T5 | T1, T2, T3 | Fase 2 ← T1,T2,T3 | ✅ |
| T6 | None | Fase 1 | ✅ |
| T7 | T5, T6 | Fase 3 ← T5,T6 | ✅ |
| T8 | T7 | Fase 4 ← T7 | ✅ |
| T9 | T4, T5, T8 | Fase 5 ← T4,T5,T8 | ✅ |
| T10 | T9 | Fase 6 ← T9 | ✅ |
| T11 | T7, T9 | Fase 6 ← T7,T9 | ✅ |
| T12 | T9 | Fase 6 ← T9 | ✅ |
| T13 | None | Fase 1 | ✅ |
| T14 | T13 | Fase 2 ← T13 | ✅ |
| T15 | T13, T14 | Fase 3 ← T13,T14 | ✅ |
| T16 | T10, T11, T12, T15 | Fase 7 ← todas | ✅ |

Nenhuma task `[P]` da mesma fase depende de outra da mesma fase. T10/T11/T12 tocam
arquivos diferentes (`routes/sessions.py`, `engine/loader.py`, `tests/`) — sem estado
mutável compartilhado. ⚠ T10 e T11 **não** editam o mesmo arquivo: confirmar no diff.

---

## Check 3 — Co-locação de testes

| Task | Camada | Matriz exige | Task diz | Status |
| --- | --- | --- | --- | --- |
| T0 | — | — | none | ✅ |
| T1 | store/corpus (fora da matriz explícita; convenção do repo = unit em `tests/test_*.py`) | unit | unit | ✅ |
| T2 | store | unit | unit | ✅ |
| T3 | `engine/models.py` | unit | unit | ✅ |
| T4 | módulo novo | unit | unit | ✅ |
| T5 | engine/loader | unit | unit | ✅ |
| T6 | engine/deliverable (já tem `tests/test_deliverable.py`) | unit | unit | ✅ |
| T7 | engine/runner (`tests/test_runner_stub.py`) | unit | unit | ✅ |
| T8 | engine/runner | unit | unit | ✅ |
| T9 | **rotas** (`api-ai-squad rotas → Unit (TestClient)`) | unit | unit | ✅ |
| T10 | rotas | unit | unit | ✅ |
| T11 | remoção pura | — | none | ✅ (a matriz não exige teste para deleção; o comportamento removido é coberto por T5/T7/T9) |
| T12 | teste | unit | unit | ✅ |
| T13 | `web hooks/services` | unit | unit | ✅ |
| T14 | `web components` | unit | unit | ✅ |
| T15 | `web components` | unit | unit | ✅ |
| T16 | integração + manual | integration | integration + manual | ✅ |

Parallel-safety (TESTING.md): `api-ai-squad unit` = **Sim**; `web` = **Sim**;
`api-ai-squad -m pg` = **Não** → o único `-m pg` (T16) é sequencial e sozinho.

---

## Rastreabilidade

| Requisito | Task(s) |
| --- | --- |
| PROG-01, PROG-02 | T8, T9 |
| PROG-03 | T9, T13 |
| PROG-04 | T9 |
| PROG-05 | T9 |
| PROG-06 | T8, T12 |
| PROG-07 | T4, T10 |
| PREF-01 | T1, T3, T5, T9 |
| PREF-02 | T2, T5, T9 |
| PREF-03 | T7, T11 |
| PREF-04 | T6, T7 |
| PREF-05 | T4, T9 |
| PREF-06 | T1, T5 |
| UI-01, UI-02 | T14, T15 |
| UI-03 | T13, T14, T15 |
| UI-04 | T14 |

**Cobertura:** 17 requisitos, 17 mapeados, 0 órfãos.

---

## Validação (preencher em T16)

_(resultado das medições e da UAT)_
