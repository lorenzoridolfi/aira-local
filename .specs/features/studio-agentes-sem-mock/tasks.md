# Agentes do Squad Studio sem mock — Tarefas

**Spec**: `.specs/features/studio-agentes-sem-mock/spec.md`
**Design**: `.specs/features/studio-agentes-sem-mock/design.md`
**Decisões**: `.specs/features/studio-agentes-sem-mock/context.md` (D-1 a D-4)
**Status**: **T0 a T6 COMPLETAS** — backend pronto, C2 verde. **T7 em diante é front**
**Total**: 20 tarefas · 6 fases · 7 paralelizáveis · 4 checkpoints de portão

---

## Comandos de portão

| Portão | Comando | Baseline (medida 28/09, árvore `ea0df184`) |
| --- | --- | --- |
| `back-rapido` | `pnpm --filter api-ai-squad test` | ✅ **18 failed / 1740 passed / 540 skipped** — conjunto de IDs em `baseline.md`; nenhuma toca esta entrega |
| `back-pg` | `AWS_SECRET_ARN= AWS_SECRET_NAME= AI_SQUAD_TEST_DB=postgresql://aira:aira@localhost:5432/aira_ai_squad_test .venv/Scripts/python.exe -m pytest -m pg -q` | 🔴 **INOPERANTE**: 10 passed / **531 errors** / 1757 deselected em 2:34 — todos os erros são `Multiple head revisions`. Só volta a medir depois da T1 |
| `web` | `pnpm --filter web typecheck` **+** `pnpm --filter web test -- --run src/features/aira-squad` | ✅ typecheck limpo · **2 failed / 1714 passed**, ambas em `library/SquadSessionCard.test.tsx` e **determinísticas** |
| `alembic` | `CREW_DB_SCHEMA=crew AI_CREW_DB_SCHEMA=ai_crew AWS_SECRET_ARN= AWS_SECRET_NAME= .venv/Scripts/python.exe -m alembic heads` — **só `heads`**, ver B-1 | 🔴 **2 heads**: `a7c3e9f1b2d4` e `f2b8c5a91d47` — a T1 existe para zerar isso |
| `sem-mock` | ver o bloco abaixo — tem pipes, não cabe na célula | 🔴 **23 não-teste**, das quais **17 desta entrega** — alvo **zero** (B-3) |

O `sem-mock`, na forma com exclusões (B-3 da `baseline.md`):

```bash
grep -rn "MOCK_EXPERTS_ALL\|MOCK_PERSONA_GROUPS\|MOCK_KNOWLEDGE_DOCS\|loadStudioCorpus" \
  apps/web/src/features/aira-squad/{studio,components,lib} \
  | grep -v "\.test\." \
  | grep -v "use-squad-do-banco\|use-studio-squads-v3\|studio-types\|persona-profile"
```

Hoje devolve **17**. As 4 ocorrências de squads e as 2 de comentário ficam de fora porque
são de outra superfície, declarada fora de escopo pela spec.

### Avisos que custam caro quando esquecidos

Herdados da `studio-dossies-crud/tasks.md`, todos pagos com tempo por ela:

⚠ **`pnpm --filter api-ai-squad test` roda `ruff check src` ANTES da suíte e aborta se
reprovar** (`scripts/test.mjs`). Lint sujo = suíte não roda.

⚠ **`AWS_SECRET_ARN=` e `AWS_SECRET_NAME=` zerados só funcionam SOB PYTEST** (B-1 da
`baseline.md`). O `_inject_secret_env` é fail-loud e trata string vazia como ausente
(`config.py:252-258`), mas é no-op quando `pytest` está em `sys.modules`. Fora do pytest,
zerar quebra no import; e **não zerar** é pior: a precedência de
`settings_customise_sources` (`config.py:686-704`) é `init > AwsSecretSource >
TestDbUrlSource > env(filtrado) > .env(filtrado)`, com `database_url` na lista de campos
que env e `.env` **não alimentam** — então o secret do LocalStack vence o
`AI_SQUAD_TEST_DB` e o Alembic aplica no banco de **desenvolvimento**. Foi assim que a T2
da entrega irmã aplicou migration no banco errado.

⚠ **Consequência prática**: `alembic heads` roda (nunca importa o `env.py`); `current`,
`upgrade` e `downgrade` **não têm receita por CLI**. A única porta é o pytest, onde o
`prepared_db` (`conftest.py:406-436`) faz `DROP SCHEMA` nos dois schemas e chama
`command.upgrade(cfg, 'head')` em processo.

⚠ **No Windows o interpretador é `.venv/Scripts/python.exe -m pytest`**, não `.venv/bin/pytest`.

⚠ **`CREW_DB_SCHEMA=crew` e `AI_CREW_DB_SCHEMA=ai_crew` são obrigatórias em QUALQUER comando
do alembic.** Sem elas, `a1b2c3d4e5f6` e `707c3224e148` falham no import.

⚠ **Nunca medir dois portões pesados ao mesmo tempo** — a irmã teve 6 falsas falhas, todas
`Test timed out in 15000ms`, por rodar `web` junto com `-m pg`.

E um desta entrega:

⚠ **O `-m pg` dropa e recria os schemas** (`conftest.py::prepared_db`: `DROP SCHEMA crew
CASCADE` + `DROP SCHEMA ai_crew CASCADE`). Isso é o que torna a T1 barata: a suíte não se
importa com o histórico do Alembic, só com `upgrade head`. Mas também significa que
**rodar o `-m pg` apaga qualquer banco local que você esteja usando para conferir a mão**.

### Estratégia de portões — quatro checkpoints

Decidido em 28/09. Rodar os cinco portões em cada uma das 20 tarefas custa ~20 rodadas do
`-m pg`, que passa de 10 min e já derrubou a máquina por memória. Em vez disso: cada
tarefa roda só o **portão barato** que cabe nela, e os **caros** rodam em quatro pontos de
convergência.

**Barato, por tarefa** (segundos, não minutos):

| Tarefa | Portão barato |
| --- | --- |
| backend (T3, T4, T6) | `ruff check src` + o arquivo de teste da própria tarefa |
| front (T7-T18) | `pnpm --filter web typecheck` + o arquivo de teste da própria tarefa |
| T1, T2 (migrations) | **não há barato** — só o C1 vale como prova |

**Caros, nos checkpoints:**

| # | Depois de | Roda | Fecha |
| --- | --- | --- | --- |
| **C1** | T2 | `alembic`, `back-pg`, `back-rapido` | a cadeia do Alembic e as 3 colunas |
| **C2** | T6 | `back-rapido`, `back-pg` | o contrato da v3 |
| **C3** | T13 | `web` | as fundações do front |
| **C4** | T18 | os cinco + `sem-mock` | a entrega |

A linha `Gate:` de cada tarefa continua valendo como **quais** portões aquela tarefa
precisa ver verdes; os checkpoints dizem **quando** eles rodam de fato.

Custo: ~4 rodadas do `-m pg` em vez de ~20. Quando um checkpoint fica vermelho, a janela
de suspeitos é de 5 a 6 tarefas, não 20 — e como cada tarefa tem commit próprio, bissecar
dentro da janela é barato.

⚠ **O C1 é a primeira medição útil do `back-pg`.** Hoje o portão está inoperante (531
erros de `Multiple head revisions`), então não há baseline anterior: o C1 estabelece a
baseline ao mesmo tempo que prova a T1. Do C2 em diante vale a comparação normal.

⚠ **Antes de um checkpoint, feche Chrome e VS Code.** A suíte pesa 0,20 GB, mas eles somam
~4,8 GB numa máquina de 15,7 GB — foi o que derrubou a 1ª tentativa do `-m pg`.

---

## Execution Plan

### Fase 0 — Baseline (obrigatória, antes de tudo)

```
T0
```

### Fase 1 — Alembic (bloqueante: nada de backend anda antes)

```
T1 → T2
```

### Fase 2 — Contrato da v3

```
T2 → T3 → T4 → T5
          T6 [P]  (independente de tudo)
```

### Fase 3 — Front: fundações

```
        ┌→ T7  [P] ─┐
        ├→ T8  [P] ─┤
T4 ─────┼→ T9  [P] ─┼──→ T11 ──┐
        ├→ T12 [P] ─┤          │
        ├→ T13 [P] ─┤          │
        └→ T10 ─────┘          │
                               ↓
```

⚠ T10 (`agent-ficha-v3`) depende da T4 porque o mapeamento precisa dos campos novos no
schema. T11 converge T8 + T9 + T10.

### Fase 4 — Front: a tela

```
T11 → T14 → T15
T13 → T16
T11 → T17
```

### Fase 5 — Fechamento

```
T14,T15,T16,T17 → T18 → T19
```

---

## Task Breakdown

### T0: Medir a baseline dos seis portões — **COMPLETA** ✅

**What**: registrar a saída dos portões **na árvore de hoje**, para comparar depois por
conjunto de IDs.
**Where**: `.specs/features/studio-agentes-sem-mock/baseline.md` ✅ escrito
**Depends on**: nenhuma
**Requirement**: — (higiene de verificação)

**Feito** (28/09, árvore `ea0df184` sem alteração desta entrega):
- [x] `sem-mock` — 23 não-teste, distribuição por arquivo registrada
- [x] `alembic heads` — 2 heads, como a F-1 previu
- [x] `alembic current` — lido direto do Postgres (o CLI não roda, B-1). Local OK;
      `aira_app` fica órfão depois da T1 (B-2)
- [x] `back-rapido` — 18 failed / 1740 passed / 540 skipped, as 18 classificadas por
      causa; **nenhuma toca `ai_crew`, v3 ou agentes**
- [x] `back-pg` — **10 passed / 531 errors**, todos `Multiple head revisions`. O portão
      está **inoperante**, não apenas vermelho: o `prepared_db` dropa os schemas e o
      `upgrade head` morre na bifurcação, então todo teste de banco erra no setup
- [x] **memória** — a suíte tem pico de **0,20 GB**; Chrome + VS Code somam ~4,8 GB numa
      máquina de 15,7 GB. O kill da 1ª tentativa foi pressão do ambiente, não da suíte
- [x] `web` — typecheck limpo; suíte **2 failed / 1714 passed**, as duas em
      `library/SquadSessionCard.test.tsx` (`Unable to find ... Ideation workshop`) e
      **determinísticas** — reproduzem com o arquivo isolado. Fora da superfície desta
      entrega

⚠ **A T1 NÃO espera baseline do `back-pg`** — e a inversão está explicada na `baseline.md`.
Não existe baseline para medir enquanto houver dois heads; o `back-pg` é a **prova de que a
T1 funcionou**, medida no C1. A baseline do `web` já existe, então o C3 compara normal.

🔴 **Pré-condição da T1 ainda aberta**: `alembic current` de **dev e homolog** não é
alcançável desta sessão. Vale o STOP da T1 até alguém rodar a consulta da `baseline.md`
contra eles.

**Tests**: — **Gate**: os seis
**Commit**: `docs(studio-agentes): registra baseline dos portões`

---

### T1: Linearizar a cadeia do Alembic (caminho A) — **COMPLETA** ✅

**What**: apagar `d1a4b7e92c05` e `f2b8c5a91d47`; reescrever `e3c6d9a15b28` sobre
`a7c3e9f1b2d4`, mantendo **só** a parte de `dossier_slice`.
**Where**: `apps/api-ai-squad/alembic/versions/` — 2 arquivos apagados, 1 reescrito
**Depends on**: T0
**Reuses**: o docstring de `a7c3e9f1b2d4` (declara a substituição) e o de `e3c6d9a15b28`
(a justificativa de arquivar em vez de apagar, que se preserva)
**Requirement**: pré-requisito de ASM-08 · design F-1

⚠ **PARE se a pré-condição falhar.** Se o `alembic current` da T0 mostrar algum ambiente
compartilhado em `d1a4b7e92c05`, `e3c6d9a15b28` ou `f2b8c5a91d47`, esta tarefa muda de
forma: precisa de migration de reparo, e isso é replanejamento, não execução.

⚠ **São migrations de OUTRA entrega.** Alinhar com quem fez `studio-dossies-crud` antes de
commitar. O código de dossiês não muda — só a numeração das revisões.

**Done when**:
- [x] `d1a4b7e92c05_ai_crew_expert_arquivado.py` apagado
- [x] `f2b8c5a91d47_ai_crew_dossie_do_painel_sem_arquivo.py` apagado
- [x] `e3c6d9a15b28` com `down_revision = "a7c3e9f1b2d4"` e corpo reduzido: `archived_at`,
      `archived_by` e `ix_dossier_slice_ativa` **só em `dossier_slice`**
- [x] Docstring reescrito explicando a linearização e apontando esta spec
- [x] `alembic heads` devolve **UM** head: `e3c6d9a15b28`
- [x] `upgrade head` provado pelo **`back-pg` verde** — o `prepared_db` roda
      `command.upgrade(cfg, 'head')` em processo (`conftest.py:406-436`). **Não existe
      receita por CLI**: ver B-1 da `baseline.md`
- [x] `downgrade` → `upgrade head` provado pelos testes de migration sob pytest, no molde
      do `prepared_db` — o CLI não roda por causa do fail-loud do secret
- [x] **`back-pg` voltou a rodar** — de 531 erros de setup para uma suíte que executa. Não
      é "sem falha nova contra a baseline": não há baseline, o portão está inoperante hoje
      (ver `baseline.md`). Esta é a primeira medição real, e vira a baseline do C2 em diante
- [x] Os testes de dossiê do `-m pg` passam — é a prova de que o CRUD de dossiês continua
      de pé com a cadeia nova

**Tests**: os existentes de dossiê no `-m pg` **Gate**: `alembic`, `back-pg`, `back-rapido`
**Commit**: `fix(api-ai-squad): lineariza a cadeia de migrations do ai_crew`

---

### T2: Migration das três colunas do crachá — **COMPLETA** ✅

**What**: `avatar_url TEXT NULL`, `group_label TEXT NULL`, `traits TEXT[] NOT NULL DEFAULT '{}'`
em `ai_crew.expert_version`.
**Where**: `apps/api-ai-squad/alembic/versions/<nova>.py`
**Depends on**: T1
**Reuses**: estilo de `a7c3e9f1b2d4` — `AI_CREW_DB_SCHEMA` fail-loud, `schema=_SCHEMA` em
toda operação, downgrade honesto
**Requirement**: ASM-08 · D-1 · TD-1

**Done when**:
- [x] `down_revision` = `e3c6d9a15b28`, o head único da T1
- [x] A coluna é **`group_label`**, não `group` (TD-1: palavra reservada, e o código monta
      SQL por f-string a partir de `CAMPOS`)
- [x] `traits` é `NOT NULL DEFAULT '{}'`, como `tensions` já é
- [x] **Nenhum backfill** — toda linha existente fica com `NULL`/`{}`
- [x] Docstring explica por que estes três campos saem da vitrine `crew.experts` e passam a
      ser autorados (D-1), e por que o nome é `group_label`
- [x] `upgrade` → `downgrade` → `upgrade` limpo, em banco vazio **e** populado —
      provado por `tests/test_pg_ai_crew_cracha_schema.py` (6 testes)
- [x] Head único depois da revisão: `b4d7f2e6c318`

**Tests**: `test_pg_ai_crew_cracha_schema.py` (novo) **Gate**: `alembic`, `back-rapido`
**Commit**: `feat(ai_crew): avatar, grupo e traços na versão do agente`

---

### T3: `models.py` e `leitura.py` — **COMPLETA** ✅

**What**: os três campos no ORM, em `CAMPOS["expert"]` e em `_RESUMO_EXTRA["expert"]`.
**Where**: `src/ai_crew/models.py` (`ExpertVersion`), `src/ai_crew/leitura.py`
**Depends on**: T2
**Reuses**: `_RESUMO_EXTRA` é uma string por entidade — estender é uma linha
**Requirement**: ASM-08, ASM-09

**Done when**:
- [x] `ExpertVersion` tem `avatar_url`, `group_label` e `traits` com os tipos da migration
- [x] `CAMPOS["expert"]` inclui os três — **é o que faz a escrita funcionar de graça**,
      porque `escrita.gravar` monta as colunas a partir daí
- [x] `_RESUMO_EXTRA["expert"]` virou `"v.archetype, v.avatar_url, v.group_label, v.traits"`
- [x] `escrita.py` **não** foi tocado
- [x] `ruff check src` limpo

**Tests**: `test_ai_crew_models.py` **Gate**: `back-rapido`
**Commit**: `feat(ai_crew): lê e grava avatar, grupo e traços do agente`

---

### T4: `schemas.py` — o contrato das rotas — **COMPLETA** ✅

**What**: os três campos em `AgentCorpo` e no resumo do agente, com `group_label` exposto
como `group`.
**Where**: `src/v3/schemas.py`
**Depends on**: T3
**Reuses**: `AgentFicha = AgentCorpo + _Meta` — a ficha herda sem mudança
**Requirement**: ASM-08, ASM-09 · TD-1

**Done when**:
- [x] `AgentCorpo` ganhou `avatar_url`, `group_label` (com `validation_alias`/
      `serialization_alias` para **`group`**) e `traits`
- [x] `AgentResumo` ganhou os três — **sem isso o card exige uma chamada por agente**
- [x] `extra="forbid"` continua valendo: chave desconhecida ainda é 422 (verificado)
- [x] Nenhum campo de LLM entra nem sai (`test_nao_vaza_llm.py` verde)
- [x] `ruff check src` limpo

**Tests**: `test_routes_v3_borda.py` (sem banco) **Gate**: `back-rapido`
**Commit**: `feat(v3): avatar, grupo e traços no contrato do agente`

---

### T5: Testes `-m pg` do contrato novo — e a prova da F-2 — **COMPLETA** ✅

**What**: round-trip dos três campos, e o teste que prova que o `PUT` não apaga campo não
modelado.
**Where**: `apps/api-ai-squad/tests/test_pg_routes_v3_agents.py`
**Depends on**: T4
**Reuses**: `tests/_v3_apoio.py` (`ADMIN`, `AGENTE`, `criar`, `acervo`)
**Requirement**: ASM-08, ASM-09 · design F-2

**Done when**:
- [x] `POST` com os três campos → `GET` devolve os três iguais
- [x] `PUT` altera os três → `GET` reflete, e a versão anterior fica intacta
- [x] Os três aparecem no `GET /agents` (lista), não só na ficha
- [x] **`GET` → `PUT` sem mexer devolve `inalterado`** com os campos novos presentes —
      é o teste que trava a F-2 (o teste `:101-108` já existe; estender, não duplicar)
- [x] Agente criado sem os três nasce com `NULL`/`NULL`/`{}`
- [x] Nenhuma falha nova contra a baseline da T0

**Tests**: os acima **Gate**: `back-pg`
**Commit**: `test(v3): avatar, grupo e traços no round-trip do agente`

---

### T6 [P]: Corrigir o texto do R-1 — **COMPLETA** ✅

**What**: reescrever o parágrafo do ingestor em `src/v3/__init__.py` para o mecanismo
verificado.
**Where**: `src/v3/__init__.py` (docstring do pacote)
**Depends on**: nenhuma
**Requirement**: ASM-24 · D-4

**Done when**:
- [x] O texto deixa de dizer que o ingestor "reverte a edição"
- [x] Passa a descrever: cria `vN+1` **draft**, **não** reaponta `published_version_id`
      (`writer.aplicar:265-266`), a publicada continua vigente — e o que de fato acontece é
      a vaga do INV-08 ocupada e o próximo `PUT` promovendo esse rascunho
      (`escrita._gravar_versao:246-259`)
- [x] Aponta `context.md` D-4 desta spec
- [x] Nenhum comportamento muda — é só comentário

**Tests**: — **Gate**: `back-rapido`
**Commit**: `docs(v3): corrige o R-1 para o mecanismo verificado do ingestor`

---

### T7 [P]: Manifesto de avatares — aposenta `MOCK_EXPERTS_ALL` — **COMPLETA** ✅

**What**: um manifesto com as 49 artes reais (`{id, nome, sexo}`), e `expert-avatar.ts`
lendo dele.
**Where**: `apps/web/src/features/aira-squad/lib/avatar-library.ts` (novo) +
`lib/expert-avatar.ts`
**Depends on**: nenhuma
**Requirement**: ASM-10, ASM-22 · design F-3

⚠ **Corrige um bug junto**: `SO_NO_ACERVO` lista 8 artes que **não existem no repositório**
(`git ls-files` conta 98 = 49 avatares + 49 corpos). Hoje o diálogo anuncia 57 e renderiza
8 `<img>` quebrados, nas duas vistas.

⚠ `expert-avatar.ts` é consumido por `LibraryView` e pela superfície `Experts*`. Rodar
`grep -rn "expert-avatar" apps/web/src` antes de editar — se cruzar feature, é 🟡.

**Done when**:
- [x] Manifesto com as 49 entradas; `avatarUrl` e corpo **derivados** do `id`
- [x] `SO_NO_ACERVO` removido, e com ele as 8 imagens quebradas
- [x] `NAME_ALIASES` continua, agora sem depender de `AVATAR_BY_ID` do mock
- [x] `expert-avatar.ts` não importa mais `MOCK_EXPERTS_ALL`
- [x] `AvatarLibraryDialog` mostra 49 e nenhuma imagem quebrada
- [x] Teste que afirma que todo `id` do manifesto tem arquivo correspondente

**Tests**: `avatar-library.test.ts` (novo), `expert-avatar.test.ts` **Gate**: `web`
**Commit**: `refactor(aira-squad): biblioteca de avatares por manifesto, sem mock`

---

### T8 [P]: `agents-api.ts` — transporte puro — **COMPLETA** ✅

**What**: as seis chamadas de `/squad/v3/agents`, a tradução de erro e o parser do 409.
**Where**: `apps/web/src/features/aira-squad/studio/lib/agents-api.ts` (novo)
**Depends on**: nenhuma (o contrato dos 3 campos só entra na T10)
**Reuses**: `studio/lib/dossiers-api.ts` como molde estrutural · `apiFetch` de `@/lib/api`
**Requirement**: ASM-02..ASM-07 · design F-4

⚠ **NÃO copie `bloqueadoresDe` do `dossiers-api.ts`.** O 409 da v3 usa
`referenciado_por[].entidade`; o dos dossiês usa `bloqueadores[].tipo`. O parser copiado
devolveria `[]` para todo 409 da v3 — diálogo nunca abre, frase errada no toast.

**Done when**:
- [x] `listarAgentes`, `lerAgente`, `criarAgente`, `salvarAgente`, `arquivarAgente`,
      `restaurarAgente` — todas por `apiFetch`, nunca `fetch` cru
- [x] `bloqueadoresDe` lê **`referenciado_por`** e normaliza `entidade` → `tipo` na saída
- [x] `erroDoAgente` cobre 401, 403, 404, 409 (três causas), 422 e 5xx
- [x] Nenhum React neste arquivo

**Tests**: `agents-api.test.ts` — inclusive um corpo 409 **literal da v3** (prova da F-4)
**Gate**: `web`
**Commit**: `feat(studio): cliente HTTP dos agentes da v3`

---

### T9 [P]: Store — `agents/loaded`, e menos ações — **COMPLETA (parcial declarada)** ⚠

**What**: a coleção passa a vir da rota; as ações de escrita local saem.
**Where**: `apps/web/src/features/aira-squad/studio/lib/studio-store.tsx`
**Depends on**: nenhuma
**Reuses**: `dossiers/loaded` e `dossiersCarregados` como molde
**Requirement**: ASM-11 · TD-3

**Done when**:
- [x] `seed()` nasce com `agents: []` (hoje `corpus.agents`)
- [x] Flag `agentesCarregados`, com comentário na mesma linha de raciocínio do
      `dossiersCarregados`: separa "não há agente" de "ainda não chegou"
- [x] Ação `agents/loaded` — **substituição pura** (agente não tem campo preguiçoso
      equivalente ao `body` da slice)
- [ ] `agent/create` e `agent/remove` **removidas** (TD-3)
- [ ] `agent/update` mantida só se o teste de "aparece sem F5" provar que é necessária —
      senão sai também
- [ ] Nenhum consumidor órfão: `grep -rn "agent/create\|agent/remove" apps/web/src`

**Tests**: `studio-store.test.tsx` **Gate**: `web`
**Commit**: `refactor(studio): o acervo de agentes vem da rota, não da fixture`

---

### T10: `agent-ficha-v3.ts` — o mapeamento, e a rede da F-2 — **COMPLETA** ✅

**What**: `AgentFicha` ⇄ `StudioAgent`, guardando a ficha crua.
**Where**: `apps/web/src/features/aira-squad/studio/lib/agent-ficha-v3.ts` (novo)
**Depends on**: T4
**Reuses**: `studio/lib/squad-ficha-v3.ts` como molde de formato
**Requirement**: ASM-02, ASM-04 · design F-2, TD-5

**Done when**:
- [x] `agenteDaFicha(ficha)` devolve `StudioAgent` **+ a ficha crua**
- [x] `corpoDoAgente(cru, edicoes)` parte do cru, tira os 4 metadados e aplica as edições
- [x] `uses_methods`, `uses_dossiers`, `uses_datasets` e `default_knowledge` **sobrevivem**
      ao round-trip — teste dedicado (F-2)
- [x] `methods[]` ⇄ `methodBindings[]` com renomeação de chave
- [x] `dossierBindings` **não é reconvertido** — a ficha não edita dossiês, o cru resolve (TD-5)
- [x] `group` alargado para `string` no caminho do Studio (TD-2)

**Tests**: `agent-ficha-v3.test.ts` **Gate**: `web`
**Commit**: `feat(studio): mapeia a ficha do agente da v3`

---

### T11: `use-studio-agents.ts` — a junção — **COMPLETA (parcial declarada)** ⚠

**What**: o único lugar que junta transporte e store. Absorve `use-studio-agents-v3.ts`.
**Where**: `apps/web/src/features/aira-squad/studio/lib/use-studio-agents.ts` (novo)
**Depends on**: T8, T9, T10
**Reuses**: `use-studio-dossiers.ts` — literalmente, incluindo o escape do `useMutation`
**Requirement**: ASM-01..ASM-07

⚠ **A ordem é o motivo de o hook existir**: escreve na rota PRIMEIRO, despacha DEPOIS.
Sem optimistic update.

⚠ **`apagarAgente` NÃO usa `useMutation`** — ele sempre dá `toast.error`, e o 409 precisa
de diálogo. Mesmo escape de `use-studio-dossiers.ts:151-163`.

⚠ **Sem `customerHeaders`** — o acervo de agentes é compartilhado. Comentário explícito no
ponto onde o hook de personas diverge (R-9).

**Done when**:
- [x] Leitura por `useFetch` + `invalidateKey`; despacho num `useEffect`, não na mapperFn
- [x] `criarAgente`, `salvarAgente`, `restaurarAgente` por `useMutation` com
      `onSuccess: recarregar`
- [x] `apagarAgente` devolve `Bloqueador[]` — **`[]` = arquivou**
- [x] `carregarFicha(slug)` sob demanda, sem recarregar a lista
- [x] `agents` sai do **store**, não do `data` do fetch
- [ ] `use-studio-agents-v3.ts` removido ou reduzido a reexport

**Tests**: `use-studio-agents.test.ts` no molde do `roteia` — cadeia real, `fetch` stubado,
ordem rota→store, `[]` vs bloqueadores, e o "criar recarrega e aparece sem F5"
**Gate**: `web`
**Commit**: `feat(studio): CRUD de agentes pela rota da v3`

---

### T12 [P]: `use-studio-methods.ts` — catálogo por rota — **COMPLETA** ✅

**What**: o seletor de métodos da ficha deixa de ler a fixture.
**Where**: `apps/web/src/features/aira-squad/studio/lib/use-studio-methods.ts` (novo)
**Depends on**: nenhuma
**Requirement**: ASM-12 · D-3 · TD-7

**Done when**:
- [x] `GET /squad/v3/methods` por `useFetch`
- [x] Devolve o que o `PickMethodDialog` pede (`{slug, name, description}`)
- [x] **Só leitura** — nenhuma escrita (D-3)
- [x] `state.methods` deixa de alimentar o seletor

**Tests**: `use-studio-methods.test.ts` **Gate**: `web`
**Commit**: `feat(studio): catálogo de métodos da ficha vem da v3`

---

### T13 [P]: `use-studio-personas.ts` — grupos e pessoas do cliente — **COMPLETA** ✅

**What**: substituir `MOCK_PERSONA_GROUPS`/`MOCK_USERS` pela API real, com escopo de cliente.
**Where**: `apps/web/src/features/aira-squad/studio/lib/use-studio-personas.ts` (novo)
**Depends on**: nenhuma
**Reuses**: `features/synthetic-users/hooks/use-personas.ts:20-49` — o padrão literal
**Requirement**: ASM-16..ASM-19 · D-2 · TD-4

⚠ **`customerHeaders` é ausente, nunca `{'x-customer-id': ''}`** — string vazia faz o
backend resolver o cliente DEFAULT.

**Done when**:
- [x] `GET /personas/grupos` por `useFetch` com `customerHeaders`
- [x] Pessoas **por grupo, sob demanda**, com cache por `grupo.id` (TD-4)
- [x] `deferred === true` → URL `null`, nada é buscado
- [x] Trocar de cliente refaz as chamadas (os headers entram na chave de dedup do `useFetch`)
- [x] Estados de `loading` e `error` expostos
- [x] A ficha da persona vem de `detalhe()` — **sem adaptador**, bate 1:1 com `PersonaProfile`

**Tests**: `use-studio-personas.test.ts` — inclusive `deferred` e troca de cliente
**Gate**: `web`
**Commit**: `feat(studio): personas da aba de agentes vêm da API real`

---

### T14: A aba lista, abre, cria e salva pela rota — **COMPLETA** ✅

**What**: o branch `tab === "agents"` do `ComposeView` passa a falar com o hook.
**Where**: `apps/web/src/features/aira-squad/studio/compose/ComposeView.tsx`
**Depends on**: T11
**Requirement**: ASM-01..ASM-05, ASM-20, ASM-21

**Done when**:
- [x] `agentesDaAba` some: a lista é a resposta da rota. Sem `comAutoriaDoCorpus`, sem o
      filtro `daFixture`, sem `loadStudioCorpus`
- [x] Criar agente/stakeholder chama `POST` e a lista recarrega no 201
- [x] O agente em branco vive em **estado do componente** até o 201 (TD-3)
- [x] Salvar chama `PUT` com o corpo montado do cru
- [x] `acao: "inalterado"` é sucesso silencioso
- [x] Falha mantém a ficha aberta com o rascunho intacto
- [x] Os gestos de escrita só aparecem para `mjv-admin`
- [x] O toast *"Válido nesta aba até a rota de escrita do painel existir."* **não existe mais**

**Tests**: `ComposeView.test.tsx` — as quatro operações, carregando, erro, e o recorte de papel
**Gate**: `web`
**Commit**: `feat(studio): a aba de agentes grava no banco`

---

### T15: Excluir, com o diálogo de bloqueadores — **COMPLETA** ✅

**What**: o gesto que não existe hoje.
**Where**: `ComposeView.tsx`, `components/AgentCard.tsx`, `components/AgentsExplorer.tsx`
**Depends on**: T14
**Reuses**: `KnowledgeExplorer.tsx:338-355` e `:1078-1095` — confirma → chama → se
`quem.length`, abre `Dialog`
**Requirement**: ASM-06, ASM-07

**Done when**:
- [x] Prop opcional `onDeleteAgent` no `AgentCard`, dentro da const `acoes`, ramo
      `!editando`, à esquerda de "Editar conteúdo"
- [x] `AgentsExplorer` só repassa
- [x] A confirmação (`useConfirm`, `tone: "destructive"`) e o `Dialog` de bloqueio ficam no
      `ComposeView` — `useConfirm` exige o `ConfirmProvider`, e os testes montam a ficha sem ele
- [x] 409 → diálogo nomeando os squads; o agente **permanece** na lista
- [x] 204 → o agente some da lista
- [x] Restaurar existe como gesto (ASM-07) ou fica declarado como não exposto na UI

**Tests**: `ComposeView.test.tsx` — 204 e 409 com corpo literal da v3
**Gate**: `web`
**Commit**: `feat(studio): excluir agente arquiva e recusa quando em uso`

---

### T16: A sub-aba Personas — **COMPLETA** ✅

**What**: ligar a sub-aba ao hook, com os estados que ela nunca teve.
**Where**: `ComposeView.tsx` (o `PERSONAS` de módulo, linha 192, some)
**Depends on**: T13
**Requirement**: ASM-16..ASM-19

⚠ `PERSONAS` é **const de módulo** hoje — trocar por hook exige movê-la para dentro do
componente.

**Done when**:
- [x] `MOCK_PERSONA_GROUPS` e `personasDosGrupos` fora do `ComposeView`
- [x] Estado vazio próprio para `mjv-admin` sem cliente, pedindo a seleção — **nunca**
      "Nenhuma persona sintética gerada ainda."
- [x] Carregando e erro na sub-aba
- [x] Cliente sem grupo → estado vazio do produto, sem quebrar as outras sub-abas
- [x] A busca da aba continua funcionando sobre nome, grupo e descrição

**Tests**: `ComposeView.test.tsx` — com cliente, sem cliente (`deferred`), vazio, erro
**Gate**: `web`
**Commit**: `feat(studio): sub-aba de personas com dados do cliente`

---

### T17: `AgentEditorView` grava pela rota — **COMPLETA** ✅

**What**: a outra porta da ficha (`/canvas/library/agents/:slug/edit`) para de falar com o
reducer.
**Where**: `apps/web/src/features/aira-squad/studio/agent/AgentEditorView.tsx`
**Depends on**: T11
**Requirement**: ASM-04, ASM-21

**Done when**:
- [x] O agente vem de `GET /squad/v3/agents/{slug}`, não de `agentBySlug(state, slug)`
- [x] Salvar chama `POST`/`PUT` pelo hook
- [x] O toast de ressalva sai
- [x] Tensões (`TensionsField`) e lente (`LensProseEditor`) entram no corpo do `PUT`
- [x] ⚠ Esta rota não chama `useStudioDossiers` hoje, então `state.dossiers` fica vazio e
      as opções de `/` do editor de prosa ficam incompletas — **corrigir ou declarar**

**Tests**: `AgentEditorView.test.tsx` **Gate**: `web`
**Commit**: `feat(studio): o editor de agente grava no banco`

---

### T18: Limpeza — o grep tem de zerar — **COMPLETA, com um residual declarado** ⚠

**What**: tirar o que ficou órfão e provar a ausência de mock.
**Where**: `ComposeView.tsx`, `lib/agent-repertoire.ts`, `lib/corpus-agents.ts`,
`studio/lib/studio-to-vitrine.ts`
**Depends on**: T14, T15, T16, T17
**Requirement**: ASM-13, ASM-14, ASM-15, ASM-22, ASM-23

**Done when**:
- [x] `MOCK_KNOWLEDGE_DOCS` fora de `agent-repertoire.ts` — o catálogo é o acervo de rota
- [x] `FACET_BY_NAME` fora de `studio-to-vitrine.ts` — `group` e `kind` vêm do banco
- [x] "Squads que usam este agente" **não sai mais de `state.squads`** — resolvido por
      REMOÇÃO da superfície: a v3 não tem rota que a sirva (ver o registro)
- [x] O gesto de cadastrar método pela ficha **sai da tela** (D-3)
- [x] Import morto `useCorpusAgents` removido; `corpus-agents.ts` **deletado**, e junto
      com ele `use-studio-agents-v3.ts`
- [~] **`sem-mock`**: de **17** para **10**, e **zero ocorrências de CÓDIGO** dos três
      marcadores `MOCK_*`. As 10 são 4 comentários que documentam a remoção + 6
      `loadStudioCorpus` da superfície de SQUADS (ver o registro). As 4 ocorrências de squads
      (`use-squad-do-banco.ts`, `use-studio-squads-v3.ts`) e as 2 de comentário em prosa
      ficam fora do portão porque são de OUTRA superfície — não porque o alvo afrouxou
- [x] `sexo`/`idade`/`tone` derivados por hash ganham comentário dizendo que são derivação
      determinística, não mock (TD-6)

**Tests**: os existentes continuam verdes **Gate**: `web`, `sem-mock`
**Commit**: `refactor(studio): remove os mocks da aba de agentes`

---

### T19: Verificação de tela (UAT)

**What**: rodar a tela e conferir o que teste não pega.
**Where**: `pnpm --filter web dev`
**Depends on**: T18
**Requirement**: todos

**Done when**:
- [ ] Caminho feliz, vazio e erro em cada sub-aba
- [ ] **Trocar de cliente muda as personas e NÃO muda os agentes** — a prova do R-9
- [ ] `mjv-admin` sem cliente: estado vazio pedindo seleção
- [ ] Criar agente → F5 → continua lá, com avatar e métodos
- [ ] Excluir agente escalado → diálogo com o nome do squad
- [ ] Sem requisição duplicada na aba Network
- [ ] Tema claro e escuro; navegação por teclado
- [ ] Nenhum portão abaixo da baseline da T0

**Tests**: — **Gate**: os cinco
**Commit**: `docs(studio-agentes): registra a UAT`

---

## Conferência de cobertura

| Requisito | Tarefa |
|---|---|
| ASM-01, ASM-05 | T14 |
| ASM-02, ASM-04 | T10, T11, T14, T17 |
| ASM-03 | T11, T14 |
| ASM-06, ASM-07 | T8, T15 |
| ASM-08, ASM-09 | T2, T3, T4, T5 |
| ASM-10 | T7 |
| ASM-11 | T9 |
| ASM-12 | T12 |
| ASM-13, ASM-14, ASM-15 | T18 |
| ASM-16..ASM-19 | T13, T16 |
| ASM-20 | T14 |
| ASM-21 | T14, T17 |
| ASM-22, ASM-23 | T18 |
| ASM-24 | T6 |

**24 requisitos · 24 mapeados · 0 órfãos.**


---

## Registro de execução — T1 (28/09)

| Portão | Antes (T0) | Depois (C1) | Leitura |
| --- | --- | --- | --- |
| `alembic heads` | 2 heads | **1**: `e3c6d9a15b28` | ✅ |
| `back-pg` | inoperante (10 passed / 531 errors) | **59 failed / 482 passed** | ✅ conjunto de IDs **idêntico** ao da irmã (`comm` vazio dos dois lados) |
| `back-rapido` | 18 failed / 1740 passed | **17 failed / 1741 passed** | ✅ nenhuma nova; 1 flake passou |

**Arquivos tocados** (nenhum commitado):

- `alembic/versions/d1a4b7e92c05_ai_crew_expert_arquivado.py` — apagado
- `alembic/versions/f2b8c5a91d47_ai_crew_dossie_do_painel_sem_arquivo.py` — apagado
- `alembic/versions/e3c6d9a15b28_ai_crew_dossie_arquivado.py` — reescrito
- `tests/test_pg_ai_crew_schema.py` — 2 testes (B-5 da `baseline.md`)
- `tests/test_pg_ai_crew_arquivamento_schema.py` — 1 teste (`-1` → revisão nomeada)

🔴 **Pendências de MERGE, não de execução** — a T1 está feita, mas não deve ser mergeada
antes de:

1. `alembic current` de **dev e homolog** (consulta na `baseline.md`). Se algum estiver em
   `d1a4b7e92c05`, `e3c6d9a15b28` ou `f2b8c5a91d47`, precisa de migration de reparo.
2. Alinhamento com quem entregou `studio-dossies-crud` — são migrations daquela entrega.
3. Avisar quem usa `aira_app` local: o banco fica órfão (B-2), recuperação é recriar.
4. `studio-metodos-crud` precisa saber que o `down_revision` planejado sumiu (B-4).


---

## Registro de execução — T2 (28/09)

**Migration**: `b4d7f2e6c318_ai_crew_expert_cracha.py` (nova), sobre `e3c6d9a15b28`.
**Teste**: `tests/test_pg_ai_crew_cracha_schema.py` (novo, 6 testes, todos passam).

| Portão | Resultado |
| --- | --- |
| `alembic heads` | ✅ **1**: `b4d7f2e6c318` |
| `back-rapido` | ✅ **17 failed / 1741 passed / 546 skipped** — conjunto de IDs **idêntico** ao da T1 (`comm` vazio dos dois lados); +6 skipped são os 6 testes `-m pg` novos, que o gate default pula |
| `ruff` | ✅ limpo na migration e no teste |

### Desvio declarado

O critério dizia *"`upgrade` → `downgrade -1` → `upgrade`"*. Usei **revisão nomeada**
(`e3c6d9a15b28`), não `-1`. É a lição que a T1 cobrou caro: `-1` testa "a última migration,
seja qual for" e muda de assunto calado quando alguém insere uma revisão acima. O ciclo
testado é o mesmo; o alvo é que deixou de ser relativo.

### O que o teste pegou, e que o docstring já previa

A primeira versão do teste escrevia o crachá por `UPDATE` numa versão publicada, e o
trigger do INV-10 recusou: *"versao publicada e imutavel (INV-10)"*. O teste é que estava
errado, não a migration — o crachá entra no **INSERT**, e é assim que a v3 grava de
verdade: editar cria versão nova, não reescreve a que está no ar. Está registrado no
docstring do helper `_versao`.


---

## Registro de execução — T3 + T4 (28/09)

⚠ **T3 e T4 não são separáveis.** Descoberto na execução: `escrita.gravar` faz
`colunas = {c: corpo[c] for c in CAMPOS[entidade]}` (`escrita.py:175`) — exige que TODA
coluna de `CAMPOS` exista no corpo. Adicionar os três campos a `CAMPOS["expert"]` (T3) sem
que `AgentCorpo` os tenha (T4) derruba a escrita com `KeyError: 'avatar_url'`: **20 erros**
em `test_pg_routes_v3_agents.py`. O estado intermediário é vermelho por construção, então
as duas viram um commit só.

O plano não estava errado no conteúdo — estava errado no recorte. Fica o aviso para quem
for dar `CAMPOS` a outra entidade: o schema vai junto.

| Portão | Resultado |
| --- | --- |
| `back-rapido` | ✅ **17 / 1741 / 546** — conjunto de IDs idêntico ao da T2 |
| `ruff check src` | ✅ limpo |
| alvo `-m pg` | ✅ **121 passed** em `test_pg_routes_v3_agents.py`, `test_routes_v3_borda.py`, `test_nao_vaza_llm.py` |

### O alias de `group`, verificado nos dois sentidos

`GROUP` é reservada no SQL e o `ai_crew` monta consulta por f-string a partir de `CAMPOS`,
então a coluna e o campo pydantic se chamam `group_label`. O contrato expõe `group`:

| Caminho | Chave | Por quê |
| --- | --- | --- |
| entrada do cliente | `group` | `validation_alias=AliasChoices("group", "group_label")` |
| `model_dump()` → `escrita` | `group_label` | `_crud` e `escrita` trabalham por NOME de campo |
| resposta da rota | `group` | `serialization_alias`, e o FastAPI serializa `by_alias=True` |

Verificado por execução: entrada `group` chega em `group_label`; `model_dump()` devolve
`group_label`; `model_dump(by_alias=True)` devolve `group`; e chave desconhecida continua
sendo `ValidationError`.


---

## Registro de execução — T5 + T6 e o checkpoint C2 (29/09)

**T5**: 7 testes novos em `tests/test_pg_routes_v3_agents.py` (26 no arquivo, todos verdes).
Round-trip dos três campos, versão anterior intacta conferida no banco, crachá na lista, e
`test_o_contrato_diz_group_e_nunca_group_label` — que trava os DOIS lados do alias.

A F-2 virou executável: o `test_get_depois_put_da_ficha_inalterado` ganhou asserções de
PRESENÇA dos quatro campos não modelados, e `test_put_que_omite_campo_nao_modelado_zera_o_campo`
demonstra o perigo em vez de descrevê-lo. Esse teste **não descreve um bug, descreve o
contrato**: `PUT` é substituição total, omitir é dizer "vazio". É a razão de o front guardar
a ficha crua (TD-5), e está escrito no docstring para o próximo leitor não "consertar".

**T6**: o R-1 de `src/v3/__init__.py` trocado pelo mecanismo verificado — rascunho fantasma
que ocupa a vaga do INV-08 e faz o próximo `PUT` devolver `publicar_rascunho`, em vez da
"reversão da edição" que o texto afirmava. Marcado como leitura estática, não verificado
contra Postgres (D-4).

| Portão | Resultado |
| --- | --- |
| `back-pg` (C2) | ✅ 58 failed + 1 error / 494 passed — **59 IDs, idênticos à C1** |
| `back-rapido` | ✅ 17 / 1741 / 552 — conjunto idêntico; +6 skipped são os da T5 |
| `ruff check src` | ✅ limpo |

⚠ **B-6 na `baseline.md`**: o comando de comparação herdado só olha `^FAILED ` e é cego a
`ERROR`. Nesta rodada um teste virou `ERROR` por queda de conexão do Postgres e teria sido
lido como "falha que sumiu". Comando corrigido lá; é o que vale daqui em diante.

---

## Registro de execução — T7 (29/09)

Manifesto `lib/avatar-library.ts` com as 49 artes reais (`{id, nome, sexo}`, ordenadas por
nome). Caminhos são **derivados** do `id` — `avatarDoId` e `corpoDoId` —, nunca guardados:
é o que impede o manifesto de voltar a divergir do disco como `SO_NO_ACERVO` divergia.

`expert-avatar.ts` não importa mais o mock: `AVATAR_LIBRARY`, `AVATAR_BY_NAME` e
`AVATAR_BY_ID` saem todos de `ARTES`. Com `SO_NO_ACERVO` foram embora as 8 artes
inexistentes — o diálogo anunciava 57 e renderizava 8 `<img>` quebrados nas duas vistas.

O teste do manifesto usa `import.meta.glob` contra `public/assets/.../avatars/*.webp`, não
`node:fs` — o tsconfig do `web` não tem `@types/node`, e o precedente do repo é
`library-nav.test.ts`. Tem guarda que falha se o glob vier vazio, senão a asserção passaria
por vacuidade.

| Portão (barato, o da tarefa) | Resultado |
| --- | --- |
| `pnpm --filter web typecheck` | ✅ limpo |
| `avatar-library` + `expert-avatar` + `AgentsExplorer` | ✅ 3 arquivos / 71 testes |

**O portão `web` NÃO rodou aqui, e é por desenho** — ele é do C3, depois da T13. As quatro
tentativas de rodá-lo na T7 foram erro meu de sequenciamento, não exigência da estratégia.

### A lição das quatro rodadas inválidas

Nenhuma das quatro mediu nada. A 3ª eu disparei com uma rodada isolada do `ComposeView`
ainda viva; elas competiram (`[vitest-pool]: Timeout terminating forks worker`) e deixaram
**uma árvore de vitest órfã** — 1 `vitest.mjs` + 10 workers, ~1,25 GB — que contaminou as
seguintes. A 4ª, tida como "limpa", levou **1155 s contra 262 s da baseline**, com 22
timeouts e só 93 de 135 arquivos processados; as falhas caíam em `DeliverableReadout`,
`readout-print` e `paridade`, que não têm relação com avatar. Disputa de recurso, não
regressão.

⚠ **Interromper a suíte do `web` no Windows deixa a árvore órfã.** Matar a tarefa mata o
shell, não os filhos do vitest. Depois de qualquer interrupção, conferir
`Get-CimInstance Win32_Process -Filter "Name='node.exe'"` e limpar — **preservando os
processos do `@playwright/mcp`**, que aparecem na mesma lista.

### O que fica em aberto para o C3

- `ComposeView`: 2 falhas apareceram na 2ª rodada, antes da contaminação. Não é arquivo da
  T7 e não há medição confiável dizendo se é regressão ou ruído. **Suspeito declarado do C3.**
- `SquadSessionCard`: 2 falhas, pré-existentes segundo a `baseline.md`. Confirmar lá.

`AgentsExplorer` **não** fica em aberto: o `49` está verde na rodada dirigida acima.

---

## Registro de execução — T8 + T9 (29/09)

**T8** — `studio/lib/agents-api.ts`, as seis rotas por `apiFetch`, mais `bloqueadoresDe` e
`erroDoAgente`. Molde estrutural do `dossiers-api.ts`; o parser do 409 é próprio, por F-4.

Duas coisas que a leitura do servidor mudou em relação ao planejado:

- **A listagem vem NUA.** A v3 responde `list[AgentResumo]`, sem envelope — `_crud.py:90`.
  Desembrulhar uma chave aqui, como o cliente dos dossiês faz com `dossiers`, devolveria
  lista vazia sempre. Tem teste com essa frase.
- **O 409 tem QUATRO causas, não três.** Além de em uso, slug tomado e slug arquivado,
  `escrita.VersaoConcorrente` também é 409. A ordem dos ramos importa: `SlugArquivado`
  também diz "já existe", e testar `ARQUIVADO` primeiro é o que evita mandar a pessoa
  renomear quando a saída é restaurar. Superset do previsto — cobre mais, não menos.

| Portão da T8 | Resultado |
| --- | --- |
| `pnpm --filter web typecheck` | ✅ limpo |
| `agents-api.test.ts` | ✅ 19 testes |

---

**T9** — feita em PARTE, e a parte que falta não é minha de decidir. O que entrou:
`seed()` com `agents: []`, a flag `agentesCarregados` e a ação `agents/loaded` (substituição
pura — o agente não tem campo preguiçoso equivalente ao `body` da slice).

### ⚠ O que NÃO foi removido, e por quê

O plano manda apagar `agent/create` e `agent/remove`. **`PlanContent.tsx:441` despacha
`agent/create`** no fluxo do Propor: a proposta cria agentes no acervo ANTES de o rascunho
apontar para eles, porque assento para agente inexistente é erro na revisão.

`PlanContent` **não aparece em lugar nenhum** da spec, do design ou das tarefas — a entrega
não o enxergou. Apagar a ação agora quebra o Propor, e o conserto não é mecânico: ou o
Propor passa a gravar pela rota (agente proposto vira identidade no banco antes de a pessoa
aceitar a proposta), ou ele mantém um caminho local que o próximo `agents/loaded` apaga.
As duas têm consequência de produto, e nenhuma está decidida.

**Fica como pendência para o T18**, com a decisão em aberto. `agent/update` também
permanece: `ComposeView` e `AgentEditorView` ainda dependem dele até T14–T17.

### O que a T9 revelou e foi consertado junto

**A validação do compor acusava assento órfão enquanto o acervo não chegava.** É
exatamente o defeito que a flag existe para evitar, e o `dossierSlugs` já resolvia do lado
dos dossiês. `ValidationUniverse.agentSlugs` virou opcional — `undefined` = ainda não se
sabe — e a regra do assento não roda nessa janela. Dois testes novos em
`studio-validate.test.ts`: um para a janela, outro fixando que acervo **vazio** continua
sendo erro, porque vazio não é desconhecido.

### O raio do store, medido

Quatro arquivos de teste montavam a tela contando com `corpus.agents` no `seed()`. Todos
passaram a semear pela ação que a rota vai despachar — `agents/loaded` com a fixture —, o
que é mais honesto do que o que havia antes: o conteúdo continua sendo a fixture, mas entra
pelo caminho do dado real. Foram `AgentEditorView`, `ComposeView`, `AgentsExplorer` e
`AgentsExplorerPanel`.

| Portão da T9 | Resultado |
| --- | --- |
| `pnpm --filter web typecheck` | ✅ limpo |
| Os 18 arquivos que tocam o store | ✅ 378 testes |

**`ComposeView`: 95 de 95.** Isso encerra o suspeito que a T7 tinha deixado para o C3 — as
2 falhas vistas antes eram contaminação das rodadas concorrentes, não regressão. Resta no
C3 só o `SquadSessionCard`, que a `baseline.md` dá como pré-existente.

---

## Registro de execução — T10, T11, T13 (29/09)

**T10** — `agent-ficha-v3.ts`, `AgentFicha` ⇄ `StudioAgent`. `StudioAgent` ganhou `group?:
string` (TD-2 — união fechada aqui significaria dado do banco que não compila) e
`traits?: string[]`.

O teste que justifica o arquivo existir é `PRESERVA o que a tela não modela`. O defeito da
F-2 não dá erro: grava um corpo bem-formado com `uses_methods`, `uses_dossiers`,
`uses_datasets` e `default_knowledge` zerados. Sem essa asserção, nada acusaria.

⚠ **Limite declarado**: não há como APAGAR avatar ou grupo por `corpoDoAgente`.
`Partial<StudioAgent>` não distingue "não editei" de "limpei" — os dois chegam `undefined`
e o `??` cai no cru. A ficha de hoje não oferece o gesto; quando oferecer, o caminho é
mandar `null` explícito, que o contrato aceita.

| Portão da T10 | Resultado |
| --- | --- |
| `typecheck` | ✅ limpo |
| `agent-ficha-v3.test.ts` | ✅ 14 testes |

---

**T11** — `use-studio-agents.ts`. Ordem rota→store provada por teste: uma gravação recusada
(422) não muda o store.

### Onde o desenho divergiu do planejado, e por quê

O plano dizia que `agents/loaded` podia ser substituição pura porque "o agente não tem campo
preguiçoso equivalente ao `body` da slice". **Tem.** O `AgentResumo` não traz `persona`,
`methods` nem `dossiers` (P-3: o crachá é público, o system prompt não) — eles são tão
preguiçosos quanto o corpo de uma fatia.

A saída não foi preservar seletivamente no reducer, como `dossiers/loaded` faz. Foi tirar a
ficha do store: ela vive num `Record<slug, AgenteComCru>` dentro do hook. Duas razões, e a
segunda é a que decide:

- a ficha carrega o `_cru`, que é o modelo do FIO; o store guarda o modelo da TELA, e
  enfiar um no outro daria duas fontes para o mesmo agente;
- com a ficha fora, `agents/loaded` continua sendo substituição pura de verdade — e o
  reducer não precisa de uma regra de preservação que alguém teria de manter correta.

Custo: a superfície ganhou `fichaDe(slug)`, e `carregarFicha` devolve a ficha em vez de
`void`. Quem desenha a ficha (T14–T17) lê do hook, não do store.

### O que NÃO foi feito

`use-studio-agents-v3.ts` continua de pé. `ComposeView.tsx:88` o importa, e ele só sai
quando a tela trocar de fonte — **T14**. Reduzi-lo a reexport agora mudaria o tipo de
retorno (`Expert[]` vs `StudioAgent[]`) e quebraria a tela sem ganho nenhum.

| Portão da T11 | Resultado |
| --- | --- |
| `typecheck` | ✅ limpo |
| `use-studio-agents.test.ts` | ✅ 11 testes |

---

**T13** — `use-studio-personas.ts`, feita por subagente. 9 testes verdes, nenhum arquivo 🟡
tocado, nenhum mock removido (a remoção é da T18).

Três coisas que ela verificou contra o servidor e valem registro:

- `GET /personas/grupos` bate **1:1** com `PersonaGroup`, e o detalhe da pessoa bate 1:1
  com `PersonaProfile` — o "sem adaptador" do design se confirmou.
- ⚠ **`clusterId` do detalhe é o NOME do grupo, não o `id`** (`persona_dados.py:508`).
  Casar pessoa↔grupo por `clusterId === group.id` no cliente **não funciona**. O hook
  associa pela URL de onde a pessoa veio, nunca por comparação de campo. **Isto importa
  para a T16.**
- `usePersonas()` **sem** grupo busca `GET /personas` — a lista inteira do cliente. O gate
  `enabled` exige `Boolean(grupoAtivoId)`, e há um teste de regressão só para isso.

Desvio declarado: reusou `usePersonas` de `features/synthetic-users` em vez de copiar o
padrão. Import cross-feature desse hook já é precedente no repo (`features/users/UsersView.tsx`,
`features/forms/QualiFormsView.tsx`).

---

## Registro de execução — T12 (29/09)

`use-studio-methods.ts`, feita por subagente. O catálogo do `PickMethodDialog` deixou de
sair de `state.methods` e passa por `GET /squad/v3/methods`. `description` chega
`string | null` e é normalizada em `""` na fronteira — o diálogo chama `.toLowerCase()` na
busca, e um `null` atravessando faria a busca lançar.

Escopo deliberadamente NÃO tocado: `state.methods` continua alimentando o `MethodShelf`
(aba Métodos, que é a spec `studio-metodos-crud`), o `comAutoriaDoCorpus` do `ComposeView`
e o seletor de referências da prosa do `AgentEditorView`. Nenhum dos três é o seletor da
ficha, que é o alvo da T12.

### ⚠ Regressão temporária, declarada — e ela tem dono

Um teste vizinho precisou mudar de asserção: *"cadastrar um método novo avisa que ele fica
na biblioteca"* afirmava `getByText("Mapa de tensões")` e agora afirma
`getByText("mapa-de-tensoes")`.

Não é um teste enfraquecido por conveniência — é a tela mudando de comportamento. O
`onCreateMethod` despacha `method/create` na LOJA, e o catálogo agora vem do BANCO. Entre
os dois não há ponte: a v3 é só leitura para métodos aqui (D-3), então o método recém-
cadastrado entra no repertório e o card cai no fallback do slug, **para sempre naquela
sessão**. O aviso que o teste nomeia continua sendo afirmado intacto.

**Conferi que isso tem saída, e não é promessa vaga:** a ASM-14 tira o gesto inteiro da
tela — *"cadastrar método pela ficha sai da tela; cadastrar método é gesto da aba Métodos"*
(`spec.md:93` e `spec.md:374`) — e ela está atribuída à **T18** (`tasks.md:633`). Enquanto
a T18 não roda, o branch tem um gesto que mostra slug onde mostrava nome. Nada disso vai
para produção no meio do caminho, mas quem bissecar entre a T12 e a T18 vai encontrar isso
e precisa saber que é conhecido.

| Portão da T12 | Resultado |
| --- | --- |
| `typecheck` | ✅ limpo |
| `use-studio-methods.test.ts` + `ComposeView.test.tsx` | ✅ 2 arquivos / 100 testes |

Nenhum arquivo 🟡 tocado — `use-fetch.ts` foi lido, não alterado.

### A verificação conjunta da Fase 3, e a lição que ela cobrou

Rodada final das seis tarefas: **153 testes verdes** (os cinco arquivos novos da fase, 58,
mais `ComposeView` com 95) e `typecheck` limpo.

Mas a PRIMEIRA tentativa dessa rodada deu uma falha — `o card mostra a ficha à direita` —
com duração de **3.245.990 ms**. Cinquenta e quatro minutos num teste de um segundo. Não
era regressão: eu disparei a verificação enquanto os dois subagentes ainda rodavam o vitest
dos portões DELES. Três instâncias competindo.

Refeito com a máquina só para ele: **95 de 95**.

⚠ **É a mesma armadilha da T7, agora causada por paralelismo que eu mesmo criei.** Delegar
tarefas `[P]` a subagentes é barato; medir junto com elas não é. Regra para o resto da
entrega: **quando houver subagente com portão pendente, esperar ele fechar antes de medir
qualquer coisa.** E a duração de um teste é o sintoma que distingue disputa de recurso de
falha real — antes de investigar o código, olhar o tempo.

### C3 — PULADO por decisão do usuário (29/09)

O portão `web` completo não rodou depois da T13. A decisão é do usuário e está registrada
aqui porque muda o custo do C4: a janela de suspeitos dele passa de 5–6 tarefas para **11**
(T8 a T18).

O que FOI medido no lugar, e por que a Fase 3 não fica sem prova:

- `typecheck` limpo — cobre todos os arquivos contra quebra estrutural do formato do store;
- os 18 arquivos que tocam o store: **378 testes**;
- os cinco arquivos novos da fase + `ComposeView`: **153 testes**;
- o furo do método foi fechado por leitura: `src/test/providers.tsx` **não** monta o
  `StudioProvider`, e dos 3 arquivos de teste que citam `AuthoringBoundary` (o único outro
  ponto que o monta) os 3 estão verdes — `ComposeView`, `studio-provider-nesting` e
  `providers/app-role`. Não há montagem transitiva escondida.
- `library/SquadSessionCard.test.tsx`: as 2 falhas são **idênticas** às da `baseline.md`,
  em 17 ms e 15 ms. Pré-existentes, determinísticas, fora da superfície.

O que continua sem medição: os arquivos de teste que não tocam o store nem a aba de
agentes. Se algo quebrou lá, aparece no C4.

---

## Registro de execução — T14 (29/09)

A aba Agentes lê, cria e salva pela rota. A lista é `state.agents` e nada além — somem
`comAutoriaDoCorpus`, o filtro `daFixture` e o conceito de "agente que só existe na loja".
O agente em branco vive em estado do componente até o `POST` (TD-3), e a `ExpertGroup`
virou `string` (TD-2).

| Portão da T14 | Resultado |
| --- | --- |
| `pnpm --filter web typecheck` | ✅ limpo |
| `ComposeView.test.tsx` | ✅ 95 testes |

### Três defeitos que apareceram no caminho — dois deles meus, nenhum consertado na asserção

**1. A rolagem de volta ao plano parou de funcionar.** Os dois chamadores usavam
`window.setTimeout(…, 0)` para esperar a aba montar. Isso valia enquanto o pedido nascia
DENTRO de um manipulador de evento — ali o React descarrega o render antes do próximo
tique. Com o Salvar indo à rota, o pedido nasce na continuação de uma promessa, fora do
evento, e o React passa a agendar o render pelo próprio escalonador (MessageChannel, uma
MACROtarefa): o `setTimeout(0)`, registrado antes, ganha a corrida e rola para um bloco
que ainda não existe.

Trocado por estado (`rolarPara`) + efeito que confere `getElementById` — a garantia deixou
de ser de tempo e passou a ser de existência. **O teste `ao voltar da ficha, o bloco
Agentes já existe quando a rolagem é chamada` foi quem pegou.** Ele existia exatamente
para isso e cobrou o preço certo.

**2. Eu perdi o repertório editado no `PUT`.** Montei os vínculos de método e só os usei no
caminho de criação; no de salvar, o `corpoDoAgente` caía de volta nos do `_cru`. Adicionar
um método e salvar não gravava nada — e o sintoma era silencioso, porque o corpo ia
bem-formado.

**3. `map(studioAgentToExpert)` passou a mandar o ÍNDICE como catálogo.** O adaptador
ganhou um segundo parâmetro, e `Array.map` preenche o segundo argumento com o índice. Duas
ocorrências, uma delas num teste — as duas pegas pelo `tsc`, não por mim.

### A única asserção que eu relaxei, e por quê

`a aba Agentes traz a estrutura da biblioteca` afirmava o subtítulo
`"Clusters e síntese navegável"`. Isso era **ficção do dublê antigo**: ele montava o
`Expert` à mão com um `role` próprio, e o adaptador real nunca produziu esse campo
separado — `role` é a descrição (`studioAgentToExpert`). Trocado pela descrição que o
acervo de fato tem.

### O dublê do acervo, refeito

O dublê antigo devolvia uma lista e pronto. Isso não prova mais nada: a tela lê
`state.agents`, que só `agents/loaded` preenche. O novo faz o que o hook real faz — semeia
o store ao montar e, a cada escrita, **atualiza o acervo e despacha de novo**. É o ciclo
"escreve na rota, recarrega, store atualiza", sem rede. E emite os toasts, porque o eco do
gesto é do hook, não da tela.

### Dívida que a T14 deixa para a T18

- `comAutoriaDoCorpus` ficou **sem chamadores**, com um docstring que descreve um mundo de
  duas fontes que não existe mais. Não removi porque tem teste próprio, e apagar os dois é
  limpeza, não T14.
- `loadStudioCorpus` continua no `ComposeView`, mas só no `corpusHash` da publicação —
  nada a ver com a lista de agentes.

---

## Registro de execução — T15 (29/09)

O gesto de apagar, que não existia. Três camadas, cada uma com uma responsabilidade só:
`AgentCard` tem o botão, `AgentsExplorer` **só repassa**, e a confirmação mais o diálogo
de recusa ficam no `ComposeView` — porque `useConfirm` exige o `ConfirmProvider`, e os
testes montam a ficha sem ele.

| Portão da T15 | Resultado |
| --- | --- |
| `pnpm --filter web typecheck` | ✅ limpo |
| `ComposeView.test.tsx` | ✅ 98 testes (3 novos) |

### O que o desenho decide, e por quê

**"Apagar" na tela, ARQUIVAR no banco.** A linha continua lá com `archived_at`, e o slug
segue reservado. A descrição da confirmação diz isso em vez de prometer remoção: prometer
o que o servidor não faz é pior do que o gesto ter um nome menos direto.

**O 409 vira DIÁLOGO, não toast.** Um "está em uso por 2" deixaria a pessoa sem saber onde
desfazer o vínculo. O diálogo nomeia os squads — é a mesma escolha de `KnowledgeExplorer`,
e a razão de `apagarAgente` não passar por `useMutation` (que sempre faz toast no erro).

**O botão é `ghost`, à esquerda do Editar, com a cor destrutiva só no hover.** Apagar é o
gesto raro; um destrutivo com o mesmo peso visual do primário convida ao clique errado.

**Recorte de papel**: `onDeleteAgent` segue exatamente o do `onSaveAgent` — quem não pode
autorar também não apaga.

### ASM-07 (restaurar): declarado como NÃO exposto

`restaurarAgente` existe no hook e tem teste (`use-studio-agents.test.ts`), mas **não tem
gesto na tela**. Faltaria antes uma lista de arquivados para escolher o que restaurar, e a
v3 não tem rota que a sirva — `GET /squad/v3/agents` devolve só os ativos. Expor um botão
sem ter o que listar seria um caminho que não leva a lugar nenhum.

A saída que a tela oferece hoje é a mensagem do 409 de slug arquivado: *"Já existe um
agente arquivado com este identificador. Restaure-o em vez de criar outro."* — ela nomeia
o estado, mas não o resolve. **É dívida conhecida, e precisa de rota antes de tela.**

### Os três testes novos

204 (some da lista, a ficha fecha junto), 409 com o corpo de `RespostaEmUso` já traduzido
pelo parser (nomeia os dois squads, o agente FICA, e nenhum toast de erro), e desistir da
confirmação não chama a rota.

## Registro de execução — T16 (29/09)

**Estado**: COMPLETA. `typecheck` limpo; `ComposeView.test.tsx` **105 de 105** (7 novos),
`AgentsExplorer.test.tsx` + `AgentsExplorerPanel.test.tsx` **85 de 85**.

### O que mudou

- `ComposeView.tsx`: `MOCK_PERSONA_GROUPS` e `personasDosGrupos` fora; entram
  `useStudioPersonas(grupoDePersonas)`, o estado `grupoDePersonas`, o `personasDaAba`
  (as pessoas do grupo aberto + o grupo delas) e o `vazioDePersonas`.
- `AgentsExplorer.tsx`: três props novas — `personaGroups`, `onPersonaGroupChange`,
  `personasVazio` — e o `PersonaGroupTabs` ganhou `comTodos`.

### A decisão que a TD-4 deixou em aberto

O design marcava como **"consequência de UX a confirmar"** o que fazer com a sub-aba
"Todos" da barra de grupos, já que as pessoas passam a vir **um grupo por vez**.

Resolvido assim: **"Todos" some quando os grupos vêm de fora**, e há sempre um grupo
aberto (o primeiro, por default). Um "Todos" que mostrasse só o grupo ativo diria uma
coisa e faria outra; e buscar todos os grupos na montagem é exatamente o N+1 que a TD-4
proíbe. Com um grupo só, a barra FICA (antes ela sumia): é ela que diz de quem são as
pessoas na grade.

**Consequência a comunicar no UAT**: a busca da aba Agentes, na sub-aba Personas, passa a
valer sobre o **grupo aberto**, não sobre o acervo inteiro de personas do cliente. Os
campos são os mesmos (nome, grupo, descrição); o universo encolheu.

### Um defeito achado de lado, e corrigido

O `emptyState` que o `ComposeView` passa ao explorer cobre a área INTEIRA do preview — e
ele fala do acervo de AGENTES (`Carregando agentes…`, `Não foi possível carregar os
agentes`). Na sub-aba Personas isso apagava a grade de gente por um motivo que não era
dela: um 500 na `/squad/v3/agents` escondia personas que tinham carregado bem. Agora o
`emptyState` é `undefined` quando `agentTab === "agent-persona"`; lá quem fala é o
`personasVazio`.

### A armadilha do `clusterId`, evitada por construção

`personasDosGrupos` (o caminho do mock) casa pessoa com grupo por `clusterId === group.id`.
Na ficha real o `clusterId` carrega o **NOME** do grupo, não o id (`persona_dados.py`),
e esse casamento daria lista vazia sempre. O caminho novo não faz casamento nenhum: a
rota `/personas/grupos/{id}/personas` já devolve as pessoas daquele grupo. Está comentado
no `personasDaAba` para ninguém "otimizar" de volta.

### O que NÃO mudou

`personasDosGrupos`, `gruposDasPersonas` e `MOCK_USERS` continuam vivos — a superfície
`Experts*` (`LibraryView` → `ExpertsExplorer`) ainda os usa, e o `AgentsExplorer` sem
`personaGroups` continua derivando a barra das pessoas, com "Todos". A limpeza deles é
da T18, junto com o resto do grep `sem-mock`.

## Registro de execução — T17 (29/09)

**Estado**: COMPLETA. `typecheck` limpo; `AgentEditorView.test.tsx` **11 de 11** na
primeira rodada (eram 6).

### O que mudou

- Leitura: `carregarFicha(slug)` (`GET /squad/v3/agents/{slug}`) no lugar de
  `agentBySlug(state, slug)`. A ficha traz persona, tensões e repertório — nada disso vem
  no resumo da lista, e é exatamente o que esta tela edita.
- Escrita: `criarAgente` / `salvarAgente` do `useStudioAgents`. O `dispatch` de
  `agent/create` e `agent/update` saiu do caminho.
- O `cru` fica ao lado do rascunho e o `PUT` sai de `corpoDoAgente(cru, edicoes)` — F-2.
  Lente e tensões entram pelas `edicoes`; `uses_*`, `default_knowledge` e os vínculos de
  dossiê viajam do cru, intactos. O teste afirma os dois lados.
- O toast de ressalva saiu, e com ele a fala do painel "Salvo — vale nesta aba" e a
  frase de abertura "as mudanças ficam nesta aba". Quem avisa agora é o `useMutation`,
  com o que o servidor respondeu — inclusive o "Nada mudou no agente" do `inalterado`.

### A ressalva do ⚠: corrigida, não declarada

A rota não chamava `useStudioDossiers`, então `state.dossiers` ficava vazio e o menu do
`/` da prosa oferecia só métodos — um editor que promete citar dossiês e não lista
nenhum. Agora chama. De quebra, os métodos passaram a vir de `useStudioMethods` (a v3,
ASM-12) em vez de `state.methods`, que ainda é a fixture; o mapa de nomes do repertório
foi junto.

### Três estados que a tela não tinha

- **Carregando**: o primeiro quadro é "Carregando agente…", porque a ficha chega depois.
- **Falha de leitura**: "Não foi possível abrir este agente." com **Tentar de novo**.
- **Fora do acervo**: o `StudioNotFound` de sempre.

A separação entre os dois últimos é deliberada. "Não está na biblioteca" é afirmação
sobre o ACERVO, e quem a sustenta é a lista de `GET /squad/v3/agents` — não a falha de
uma leitura. Um 500 na ficha de um agente que a lista traz mandaria a pessoa procurar um
agente que está lá. Por isso o `foraDoAcervo` só decide depois de `agentesCarregados`.

### Detalhes que ficam registrados

- **Reset síncrono por slug**: continua (mesma disciplina do `useStudioDraft`), e agora
  vale mais: sem ele o agente anterior ficaria na tela, editável, sob o nome do novo,
  durante a busca da ficha.
- **Recusa mantém o rascunho**: `useMutation` devolve `undefined` quando o servidor
  recusa; o `salvar` sai sem zerar o `dirty`. Tem teste.
- **Relê o cru depois do `PUT`**: o servidor versionou, e o cru na mão é de uma versão
  atrás. Só o cru é relido — o rascunho fica onde está.
- **Colisão de slug arquivado**: o aviso "Já existe agente com este slug" olha o acervo
  ATIVO, e o arquivado não aparece lá. Quem nomeia essa colisão é o 409 do servidor, via
  `erroDoAgente`. O aviso da tela é conveniência, não a guarda.

### Herança para a T18

`agentBySlug` ficou **sem chamador em produção** — só o `studio-store.test.tsx` o usa.
Some junto com `agent/create` e `agent/update`, na limpeza.

## Registro de execução — T18 (29/09)

**Estado**: COMPLETA, com **um residual declarado** e **uma regressão da T14 encontrada e
corrigida**.

| Portão | Resultado |
| --- | --- |
| `web typecheck` | ✅ limpo |
| `web test` (`src/features/aira-squad`) | ✅ **1793 passed / 2 failed** — as 2 são as de
`library/SquadSessionCard.test.tsx`, idênticas a `baseline.md:261-262` |
| `sem-mock` | ⚠ **10** (eram 17) — 4 comentários + 6 `loadStudioCorpus` de squads |

### O que saiu

- **`MOCK_KNOWLEDGE_DOCS`** de `agent-repertoire.ts`. Era o acervo de antes do CRUD de
  dossiês; com `state.dossiers` vindo de rota ele só podia nomear um doc que o banco não
  tem ou sombrear um que ele tem.
- **`FACET_BY_NAME`** de `studio-to-vitrine.ts`, e com ele o import de `MOCK_EXPERTS_ALL`.
  `group` sai da coluna `expert_version.group_label` (`b4d7f2e6c318`) e `kind`, do
  arquétipo. Sem crachá gravado o badge cai no ícone sozinho — nunca num rótulo adivinhado.
- **O gesto de cadastrar método pela ficha** (D-3 / ASM-14). O `PickMethodDialog` perdeu
  os passos "novo" e "aviso" e virou seletor puro; `onCreateMethod` saiu de `AgentCard`,
  de `AgentsExplorer` e do `ComposeView`. Ele gravava por `method/create`, que é sessão de
  navegador: o método entrava no repertório, sumia no F5, e o card prometido em
  `library/methods` nunca existia. Quem não acha o que quer agora lê "Cadastre-o na aba
  Métodos" — saída NOMEADA, não beco sem saída.
- **`corpus-agents.ts`** e **`use-studio-agents-v3.ts`** (+ o teste dele), deletados. O
  `useCorpusAgents` já era import morto no `ComposeView`; o `useStudioAgentsV3` só tinha o
  próprio teste desde a T14.
- **`comAutoriaDoCorpus`** de `studio-to-vitrine.ts` — sem chamador desde a T14.
- **`slugDeMetodo`** mudou de casa: `components/metodo-slug.ts` (+ `metodo-slug.test.ts`).
  O único chamador que sobrou é a estante de Métodos, e um diálogo que só ESCOLHE não
  deveria exportar o helper de cadastrar.

### O residual: `loadStudioCorpus`, 6 ocorrências, todas de SQUADS

| Onde | O quê |
| --- | --- |
| `studio-fixture.ts:82` | a definição |
| `studio-store.tsx:28,122` | o `seed()`: `squads`, `recipes`, `methods` |
| `studio-store.tsx:191`, `ComposeView.tsx:71,689` | `_generated.corpusHash`, o carimbo de revisão do corpus na publicação |

`agents` já nasce `[]` desde a T9 e `dossiers` idem — nenhuma das 6 é dado de agente.
Squads e receitas são a superfície que a spec declara fora de escopo, e o `corpusHash` é
procedência de publicação, não conteúdo.

**A exceção honesta, e é a única:** `state.methods` ainda é a fixture, e
`agent-repertoire.methodOf` lê dela para desenhar o CARD do método no repertório do
agente. Isso é tela de agente com dado de repositório. Não foi corrigido aqui porque o
`MethodResumo` da v3 (`schemas.py:310`) não traz o corpo do card — só slug, nome,
descrição, kind e versão. A rota que traz existe (`GET /squad/v3/methods/{slug}`), mas
ligá-la exige transporte de detalhe e um `methodOf` assíncrono, e a D-3 já atribuiu o CRUD
de métodos à spec `studio-metodos-crud`. **Consequência hoje**: um método que só existe no
banco abre em branco no painel do repertório — `methodOf` devolve `null` e o painel não
monta. O SELETOR já vem da v3 (ASM-12), então dá para vincular um método que o painel
depois não sabe mostrar.

### "Squads que usam este agente": removido, não religado

O Done-when pedia que viesse da v3. **Não vem, porque a v3 não serve.** O `SquadResumo`
(`schemas.py:318`) devolve `members_count`, não o elenco; a lista de squads do banco nunca
é despachada para a loja (nada faz `squads/loaded` — ver `mesclarEstanteV3`, que só lê); e
`state.squads` é a fixture. A ficha listava squads do REPOSITÓRIO, que o painel não tem.

O banco sabe a resposta — o 409 de arquivar nomeia os squads —, mas não há rota que a
LEIA. Então a seção saiu: no `ComposeView` bastou não passar `squadsUsing` (a prop já
previa o degradê "ausente = a ficha não diz"), e no `AgentEditorView` saíram o chip e a
seção "Uso". A prop continua em `AgentsExplorer`, documentada: o dia em que existir
`GET /squad/v3/agents/{slug}/usos` é **uma linha no chamador**, não uma prop nova.

Mesma disciplina da T15 com o restaurar: **precisa de rota antes de tela.**

### Uma regressão da T14 que só apareceu agora

`AgentCard.test.tsx` ainda exigia o helper "Salvar vale nesta sessão do navegador", que a
T14 removeu por ASM-20. O teste estava vermelho desde então e ninguém viu, porque o portão
das tarefas de front é `typecheck` + **o arquivo de teste da própria tarefa**, e a T14
rodou `ComposeView.test.tsx`. É o custo do portão barato, medido: uma regressão levou 4
tarefas para aparecer. Corrigido — o teste agora afirma a AUSÊNCIA da ressalva, nos dois
modos.

### Outro efeito colateral, corrigido no teste

`AgentsExplorerPanel.test.tsx` provava o ícone por formato (pdf/xlsx) dos dossiês usando
os `knowledgeIds` da vitrine, que resolviam pelo `MOCK_KNOWLEDGE_DOCS`. Sem o seed, um id
que o acervo não conhece vira linha com o ENDEREÇO legível (`docDesconhecido`) — o vínculo
continua visível, o nome bonito e o ícone por formato não. O teste passou a afirmar isso.
Não há regressão de produto: `studioAgentToExpert` nunca preenche `knowledgeIds`, e o
caminho que a tela usa é o `dossierBindings`, coberto no bloco "com o corpus montado".

### Contenção, de novo

A rodada de pasta inteira acusou 2 `ComposeView` estouradas em 15s que, rodadas sozinhas,
passam (**105 de 105**). Mesmo sinal da Fase 3: duração absurda = disputa de recurso, não
falha. As 2 do `SquadSessionCard` são as da baseline e são determinísticas.
