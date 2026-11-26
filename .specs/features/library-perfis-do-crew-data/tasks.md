# Perfis da biblioteca vindos do crew_data — Tasks

**Design:** `.specs/features/library-perfis-do-crew-data/design.md`
**Spec:** `.specs/features/library-perfis-do-crew-data/spec.md`
**Status:** Done — ver `SUMMARY.md`
**Commits:** `e77ac468` … `f4b974ff` (T0–T10)

---

## Como ler o gate deste trabalho

Duas suítes, dois rituais diferentes (`.specs/codebase/TESTING.md`):

| App | Comando | Verde significa |
|---|---|---|
| `api-ai-squad` | `cd apps/api-ai-squad && .venv/bin/pytest -q` | **o mesmo conjunto de IDs** das 22 falhas ambientais pré-existentes — comparação por `diff` de baseline, nunca por contagem |
| `web` | `cd apps/web && pnpm test` | 788 testes atuais + os novos, zero falhas |

Nenhuma task aqui exige `-m pg`: todo o código novo é testável sem Postgres (fetcher com
sessão falsa, rota com `TestClient` sem lifespan). Isso mantém tudo paralelizável — a suíte
`-m pg` é a única marcada **Parallel-Safe: Não**.

---

## Execution Plan

### Fase 0 — Baseline (sequencial, obrigatória)

```
T0
```

### Fase 1 — Contrato (sequencial)

```
T0 → T1
```

### Fase 2 — Adaptadores e constantes (paralelo)

```
        ┌→ T2 [P] ─┐
T1 ─────┼→ T3 [P] ─┼──→ T4
        └→ T5 [P] ─┘
T0 ─────→ T8 [P] ────────→ T9
```

### Fase 3 — Porta e composição (sequencial)

```
T2, T3 → T4 → T6 → T7
T5 ──────────→ T6
```

### Fase 4 — Front (sequencial após T9)

```
T9 → T10
```

### Fase 5 — Fechamento

```
T7, T10 → T11
```

---

## Task Breakdown

### T0: Congelar a baseline das falhas pré-existentes

**What**: gravar o conjunto de IDs de teste que já falha antes de qualquer mudança, nas duas suítes.
**Where**: `.specs/features/library-perfis-do-crew-data/baseline.txt`
**Depends on**: None
**Reuses**: ritual documentado em `.specs/codebase/TESTING.md` § "api-ai-squad — como ler o gate"
**Requirement**: pré-requisito de todos os gates

**Tools** — MCP: NONE · Skill: NONE

**Done when**:
- [ ] `baseline.txt` contém os IDs (`FAILED …` sem a mensagem) do `pytest -q`
- [ ] O arquivo tem **22** linhas; se tiver outro número, PARAR e reportar antes de seguir
- [ ] `cd apps/web && pnpm test` registrado como verde (788 testes) ou, se não estiver, os IDs anotados no mesmo arquivo

**Tests**: none (não cria camada de código)
**Gate**: none

**Verify**:
```bash
cd apps/api-ai-squad && .venv/bin/pytest -q 2>&1 | grep '^FAILED' | sed 's/ - .*//' | sort \
  > ../../.specs/features/library-perfis-do-crew-data/baseline.txt
wc -l < ../../.specs/features/library-perfis-do-crew-data/baseline.txt   # esperado: 22
```

---

### T1: DTO `AgentProfile` sem campo sensível

**What**: criar `AgentProfile` e `AgentProfileMethod` — a representação de um agente do corpus que **não tem** `persona`, `model`, `source_path` nem `content_hash`.
**Where**: `apps/api-ai-squad/src/corpus_contract.py` (modificar)
**Depends on**: T0
**Reuses**: `pydantic.BaseModel`; o tom de comentário de `store_corpus.load_agent` sobre por que o campo NÃO existe
**Requirement**: LPCD-12

**Tools** — MCP: NONE · Skill: `coding-guidelines`

**Done when**:
- [ ] `AgentProfile(slug, name, archetype, description, methods)` e `AgentProfileMethod(slug, name, purpose, modes)` definidos
- [ ] Comentário explicando que a ausência de `persona`/`model` é a defesa estrutural, não esquecimento
- [ ] Teste novo em `tests/test_corpus_contract.py` afirmando que `set(AgentProfile.model_fields)` **não** intersecta `{"persona", "model", "source_path", "content_hash"}`
- [ ] Gate: `cd apps/api-ai-squad && .venv/bin/pytest -q` → `diff` com `baseline.txt` vazio

**Tests**: unit
**Gate**: quick

**Commit**: `feat(ai-squad): DTO de perfil de agente sem campo sensivel`

---

### T2: `store_corpus.fetch_agent_profiles` / `list_agent_profiles` [P]

**What**: adaptador de BANCO — todos os agentes + métodos vinculados, em colunas explícitas.
**Where**: `apps/api-ai-squad/src/store_corpus.py` (modificar)
**Depends on**: T1
**Reuses**: par `fetch_*(s, …)` / `load_*()` do módulo; `db.read` (shield); `_jarr` para `modes`
**Requirement**: LPCD-09, LPCD-12

**Tools** — MCP: NONE · Skill: `coding-guidelines`

**Atenção medida** — `tests/test_store_corpus_fetchers.py::FakeSession.execute` roteia por
`stmt.column_descriptions[0]["entity"]` e devolve `.scalars().all()`. Um `select` de
COLUNAS devolve tuplas, não escalares: a task precisa **estender** o `FakeSession` com um
ramo para select de colunas, preservando o comportamento atual para select de entidade. Os
6 testes de fetcher existentes têm de continuar passando — é o que prova que a extensão não
quebrou o roteamento.

**Done when**:
- [ ] `async def fetch_agent_profiles(s) -> list[AgentProfile]` seleciona **colunas nomeadas** de `CrewAgentORM` (`slug`, `name`, `archetype`, `description`) — nunca a entidade inteira
- [ ] Métodos vêm de `CrewAgentMethodORM` com `join` em `CrewMethodORM.name`, ordenados por `(agent_slug, ordinal)`
- [ ] `async def list_agent_profiles() -> list[AgentProfile]` = `db.read(fetch_agent_profiles)`
- [ ] Testes em `tests/test_store_corpus_fetchers.py`: uma sessão serve a tudo (`acessos` não cresce por agente); ordem por `ordinal` respeitada; agente sem método vira `methods: []`
- [ ] Os 6 testes de fetcher pré-existentes seguem verdes
- [ ] Gate: `.venv/bin/pytest -q` → `diff` com `baseline.txt` vazio

**Tests**: unit
**Gate**: quick

**Commit**: `feat(ai-squad): leitura de perfis de agente no adaptador de banco`

---

### T3: `corpus_files.list_agent_profiles` [P]

**What**: adaptador de ARQUIVO — varre `crew_data/library/agents/*.md` e devolve os mesmos `AgentProfile`.
**Where**: `apps/api-ai-squad/src/corpus_files.py` (modificar)
**Depends on**: T1
**Reuses**: `corpus.parser.parse_agent` (já devolve `(AgentDoc, [AgentMethodBinding], …)`); `corpus.parser.parse_method` para o nome do método; padrão de pasta ausente de `list_squads` (`CorpusError`)
**Requirement**: LPCD-04, LPCD-09

**Tools** — MCP: NONE · Skill: `coding-guidelines`

**Done when**:
- [ ] `def list_agent_profiles() -> list[AgentProfile]` (síncrona — a porta a põe em `to_thread`)
- [ ] Ordem estável: `sorted(os.listdir(...))`, `INDEX.md` ignorado
- [ ] `AgentDoc.persona` e `.model` **descartados** na conversão (não copiados "por conveniência")
- [ ] Método vinculado sem arquivo correspondente → habilidade omitida + `WARNING` no log
- [ ] Pasta ausente → `CorpusError`, como `list_squads`
- [ ] Testes em `tests/test_corpus_files.py`: 22 perfis contra o `crew_data` real; `design-thinker` com 11 métodos na ordem da tabela; `cliente-usuario` com `methods: []`; nenhum perfil carrega `persona`/`model`
- [ ] Gate: `.venv/bin/pytest -q` → `diff` com `baseline.txt` vazio

**Tests**: unit
**Gate**: quick

**Commit**: `feat(ai-squad): leitura de perfis de agente no adaptador de arquivo`

---

### T5: Mapa `METHOD_ICONS` [P]

**What**: mapa explícito de 42 métodos → `SkillIconKey`, com fallback documentado.
**Where**: `apps/api-ai-squad/src/catalog_profiles.py` (novo — só a constante nesta task)
**Depends on**: T1
**Reuses**: as 36 atribuições já existentes em `src/catalog_seed.py` (copiadas uma vez, **não** importadas em runtime)
**Requirement**: LPCD-10, LPCD-11

**Tools** — MCP: NONE · Skill: NONE

**Done when**:
- [ ] `METHOD_ICONS: dict[str, str]` com as 42 entradas e `_ICONE_PADRAO = "analysis"`
- [ ] As 6 novas conforme o design: `affinity-diagram→organize`, `backcasting→scenarios`, `balancing-feedback-loop→systems`, `design-fiction→vision`, `experience-map→empathy`, `sensorial-brainstorming→brainstorm`
- [ ] Comentário explicando por que o mapa é copiado e não derivado de `catalog_seed`
- [ ] Teste novo `tests/test_catalog_profiles_icons.py`: todo método vinculado no `crew_data` real tem entrada no mapa (falha alto quando o corpus ganhar um método novo); slug desconhecido → `"analysis"`
- [ ] Nenhum valor do mapa fora da união `SkillIconKey` do front (lista conferida contra `apps/web/src/features/aira-squad/types.ts`)
- [ ] Gate: `.venv/bin/pytest -q` → `diff` com `baseline.txt` vazio

**Tests**: unit
**Gate**: quick

**Commit**: `feat(ai-squad): mapa de icone por metodo do corpus`

---

### T4: Porta `corpus_source.list_agent_profiles`

**What**: registrar a função nova na porta e em `FUNCOES`.
**Where**: `apps/api-ai-squad/src/corpus_source.py` (modificar)
**Depends on**: T2, T3
**Reuses**: o despacho `_do_arquivo()` + `asyncio.to_thread` das 7 funções existentes
**Requirement**: LPCD-04

**Tools** — MCP: NONE · Skill: NONE

**Done when**:
- [ ] `async def list_agent_profiles() -> list[AgentProfile]` despachando pelos dois adaptadores
- [ ] `"list_agent_profiles"` adicionado a `FUNCOES` (a constante é o que faz `test_corpus_contract` exigir a paridade)
- [ ] `tests/test_corpus_contract.py` passa a exercitar 8 funções, não 7 — mesma assinatura nos dois lados
- [ ] Teste em `tests/test_corpus_source_dispatch.py`: `CREW_CORPUS_SOURCE=files` chama `corpus_files`, `=db` chama `store_corpus`
- [ ] Gate: `.venv/bin/pytest -q` → `diff` com `baseline.txt` vazio

**Tests**: unit
**Gate**: quick

**Commit**: `feat(ai-squad): porta do corpus expoe lista de perfis`

---

### T6: Composição `catalog_profiles.list_profiles`

**What**: transformar `AgentProfile` + vitrine no `Expert` camelCase do front, com os fallbacks do design.
**Where**: `apps/api-ai-squad/src/catalog_profiles.py` (modificar)
**Depends on**: T4, T5
**Reuses**: convenção de camelCase e de omissão de opcional de `store_catalog._expert_dict`; `store_catalog.list_experts()`
**Requirement**: LPCD-02, LPCD-03, LPCD-06, LPCD-07, LPCD-08

**Tools** — MCP: NONE · Skill: `coding-guidelines`, `aira-ux-writing` (os rótulos de arquétipo são texto de interface em PT-BR — sentence case)

**Done when**:
- [ ] `async def list_profiles() -> list[dict]` implementa a tabela de mapeamento do design
- [ ] `kind` = `"stakeholder"` só quando `archetype == "stakeholder"`; qualquer outro valor → `"expert"`; arquétipo desconhecido → `"expert"` + `WARNING`
- [ ] `role` cai no rótulo do arquétipo quando não há vitrine (nunca string vazia — `SkillView` faz `.toLowerCase()` nele)
- [ ] `sexo`/`tone` derivados por hash estável do slug, reproduzindo `hashString` do `LibraryView`
- [ ] Vitrine indisponível: em `CREW_CORPUS_SOURCE=files` devolve os perfis sem os campos de vitrine + `WARNING`; em `db` propaga o erro (a rota converte em 503)
- [ ] Testes em `tests/test_catalog_profiles.py` (`corpus_source` e `store_catalog` monkeypatchados): `design-thinker` com `avatarUrl`/`traits` da vitrine e `description` do corpus; `cliente-usuario` sem `avatarUrl`, com `role` = rótulo e `skills: []`; os 5 arquétipos → `kind` esperado; arquétipo inválido → `expert`
- [ ] Gate: `.venv/bin/pytest -q` → `diff` com `baseline.txt` vazio

**Tests**: unit
**Gate**: quick

**Commit**: `feat(ai-squad): compoe perfil de biblioteca do corpus com a vitrine`

---

### T7: Rota `GET /squad/catalog/profiles`

**What**: expor a composição por HTTP e estender o teste de vazamento de LLM para cobri-la.
**Where**: `apps/api-ai-squad/src/routes/catalog.py` (modificar), `apps/api-ai-squad/tests/test_nao_vaza_llm.py` (modificar), `apps/api-ai-squad/tests/test_routes_profiles.py` (novo)
**Depends on**: T6
**Reuses**: `routes/_guard.py::guard` (503); padrão `TestClient` sem lifespan de `test_nao_vaza_llm.py`; rodapé de aviso de `routes/squads.py`
**Requirement**: LPCD-01, LPCD-05, LPCD-13, LPCD-14

**Tools** — MCP: NONE · Skill: `security-best-practices`

**Done when**:
- [ ] `@router.get("/catalog/profiles")` chamando `_guard(catalog_profiles.list_profiles())`
- [ ] Rodapé no arquivo avisando para não adicionar campo sem revisar `test_nao_vaza_llm.py`
- [ ] `tests/test_routes_profiles.py`: 22 itens; contém `cliente-usuario`; **não** contém `especialista-de-governanca-de-portfolio`; `OperationalError` → 503 e o corpo não traz nenhum expert do seed
- [ ] `test_nao_vaza_llm.py` cobre a rota na fixture já parametrizada `db`/`files`, com asserção **estrutural** — ausência das chaves `model`/`persona`/`sourcePath`/`contentHash` em qualquer nível do JSON, recursivamente
- [ ] A asserção estrutural é provada por **mutação**: adicionar `model` ao dict de resposta faz o teste falhar (verificar e desfazer)
- [ ] Gate: `.venv/bin/pytest -q` → `diff` com `baseline.txt` vazio

**Tests**: unit
**Gate**: quick

**Commit**: `feat(ai-squad): rota GET /squad/catalog/profiles`

---

### T8: Cliente `listProfiles()` no front [P]

**What**: função de leitura da rota nova no cliente de catálogo.
**Where**: `apps/web/src/features/aira-squad/lib/squad-catalog.ts` (modificar)
**Depends on**: T0
**Reuses**: `apiFetch` e o formato das 6 funções já existentes no arquivo
**Requirement**: LPCD-01

**Tools** — MCP: NONE · Skill: NONE

**Done when**:
- [ ] `export function listProfiles(token?): Promise<Expert[]>` apontando para `/squad/catalog/profiles`
- [ ] Teste em `squad-catalog.test.ts` no mesmo formato dos existentes (path e token corretos)
- [ ] Gate: `cd apps/web && pnpm test` verde

**Tests**: unit
**Gate**: quick

**Commit**: `feat(web): cliente de leitura dos perfis do corpus`

---

### T9: Hook `useLibraryProfiles`

**What**: hook de carga dos perfis para a biblioteca, fora do `SquadCatalogProvider`.
**Where**: `apps/web/src/features/aira-squad/lib/use-library-profiles.ts` (novo)
**Depends on**: T8
**Reuses**: `useFetch` (dedup por chave `url::token::invalidateKey` — o motivo documentado em `use-squad-catalog.tsx` para não usar `useEffect` cru)
**Requirement**: LPCD-05

**Tools** — MCP: NONE · Skill: `react-composition-patterns`

**Done when**:
- [ ] `useLibraryProfiles(): { profiles: Expert[]; loading: boolean; error: Error | null }`
- [ ] Array vazio com **identidade estável** (constante de módulo), pelo mesmo motivo do `NO_EXPERTS` do provider
- [ ] Teste `use-library-profiles.test.tsx` usando **`render()`, não `renderHook`** — `renderHook` invoca o efeito 1× e não reproduz o StrictMode, então um teste de request duplicado ficaria verde contra código bugado
- [ ] O teste prova UMA requisição sob `<StrictMode>`
- [ ] Gate: `cd apps/web && pnpm test` verde

**Tests**: unit
**Gate**: quick

**Commit**: `feat(web): hook de perfis da biblioteca`

---

### T10: `LibraryView` usa os perfis do corpus na aba Perfis

**What**: coleção `profiles` separada, alimentando só o `ExpertsExplorer`; criação nas duas coleções; Excluir escondido para perfil do corpus.
**Where**: `apps/web/src/features/aira-squad/LibraryView.tsx` (modificar)
**Depends on**: T9
**Reuses**: `seededRef` do effect de seed já existente; `onDelete` opcional do `ExpertFormDialog` (linha 166 — botão só renderiza quando presente); filtro por `kind ?? "expert"` que o `ExpertsExplorer` já faz
**Requirement**: LPCD-01, LPCD-15, LPCD-16

**Tools** — MCP: NONE · Skill: `react-composition-patterns`

**Done when**:
- [ ] Estado `profiles` semeado do `useLibraryProfiles` pelo mesmo padrão de seed-uma-vez
- [ ] `<ExpertsExplorer experts={profiles} …/>`; `<SquadsExplorer experts={experts} …/>` **inalterado**
- [ ] `handleSaveExpert` (criação) empurra o perfil novo para `profiles` **e** para `experts`
- [ ] `onDelete` só é passado para perfis `custom-*`
- [ ] Nenhuma prop nova em `ExpertsExplorer`, `SquadsExplorer` ou `ExpertFormDialog`
- [ ] Testes em `LibraryView.test.tsx`: aba Perfis lista os perfis do corpus e nenhum exclusivo do seed; aba Stakeholders lista os `archetype: stakeholder`; aba Times mantém a contagem de membros por squad; criar stakeholder aparece na aba e resolve no squad marcado; perfil do corpus abre o dialog **sem** botão Excluir
- [ ] Gate: `cd apps/web && pnpm test` verde

**Tests**: unit
**Gate**: quick

**Commit**: `feat(web): aba Perfis passa a listar os agentes do corpus`

---

### T11: Fechamento — gate completo e conferência dos números

**What**: provar os Success Criteria da spec ponta a ponta e registrar o resultado.
**Where**: `.specs/features/library-perfis-do-crew-data/` (relatório)
**Depends on**: T7, T10
**Reuses**: `baseline.txt` do T0
**Requirement**: Success Criteria da spec

**Tools** — MCP: NONE · Skill: NONE

**Done when**:
- [ ] `diff baseline.txt agora.txt` vazio no `api-ai-squad`
- [ ] `cd apps/web && pnpm test` verde e `pnpm typecheck` limpo
- [ ] `git diff --stat` conferido arquivo a arquivo: **nenhum** arquivo fora da lista do design foi tocado
- [ ] Números conferidos contra a rota real: 22 perfis, 7 stakeholders, `design-thinker` com 11 habilidades
- [ ] Grep do corpo da resposta por `haiku`/`sonnet`/`persona`: zero ocorrências
- [ ] Relatório curto anotando o que ficou como dívida (corpo real do método na `SkillView`; squads "preview" ainda apoiados nos 31 experts do seed)

**Tests**: none (verificação, não cria camada)
**Gate**: build

**Verify**:
```bash
cd apps/api-ai-squad && .venv/bin/pytest -q 2>&1 | grep '^FAILED' | sed 's/ - .*//' | sort > /tmp/agora.txt
diff ../../.specs/features/library-perfis-do-crew-data/baseline.txt /tmp/agora.txt   # vazio
cd ../web && pnpm test && pnpm typecheck
```

> `pnpm lint` do `apps/web` está quebrado por ambiente (eslint ausente) — não entra no gate,
> conforme já registrado. `typecheck` do `apps/web` **não** tem `strictNullChecks`: afrouxar
> tipo lá é documentação, não verificação.

---

## Parallel Execution Map

```
Fase 0:  T0

Fase 1:  T0 ──→ T1

Fase 2:  T1 ──┬── T2 [P]  (api-ai-squad/src/store_corpus.py)
              ├── T3 [P]  (api-ai-squad/src/corpus_files.py)
              └── T5 [P]  (api-ai-squad/src/catalog_profiles.py)
         T0 ──── T8 [P]  (web/src/.../squad-catalog.ts)

Fase 3:  T2, T3 ──→ T4 ──┐
         T5 ─────────────┴──→ T6 ──→ T7

Fase 4:  T8 ──→ T9 ──→ T10

Fase 5:  T7, T10 ──→ T11
```

Os quatro `[P]` da Fase 2 tocam **quatro arquivos distintos** e não compartilham estado.
Os testes envolvidos são `api-ai-squad unit` e `web` — ambos **Parallel-Safe: Sim** no
`TESTING.md`. Nenhuma task usa `-m pg`, o único tipo marcado Parallel-Safe: Não.

⚠ Depois de qualquer fase `[P]`, revisar `git diff` de **todos** os arquivos antes de
commitar — sessões paralelas na mesma working tree já produziram perda de trabalho aqui.

---

## Check 1 — Granularidade

| Task | Escopo | Status |
|---|---|---|
| T0 | 1 arquivo de baseline | ✅ |
| T1 | 2 modelos coesos, 1 arquivo | ✅ |
| T2 | 1 par fetch/list, 1 arquivo | ✅ |
| T3 | 1 função, 1 arquivo | ✅ |
| T4 | 1 função + 1 constante, 1 arquivo | ✅ |
| T5 | 1 constante, 1 arquivo | ✅ |
| T6 | 1 função, 1 arquivo | ✅ |
| T7 | 1 endpoint (+ os testes que o provam) | ✅ |
| T8 | 1 função, 1 arquivo | ✅ |
| T9 | 1 hook, 1 arquivo | ✅ |
| T10 | 1 componente, 1 arquivo | ✅ |
| T11 | verificação | ✅ |

## Check 2 — Diagrama × definição

| Task | `Depends on` no corpo | Setas no diagrama | Status |
|---|---|---|---|
| T0 | None | — | ✅ |
| T1 | T0 | T0→T1 | ✅ |
| T2 | T1 | T1→T2 | ✅ |
| T3 | T1 | T1→T3 | ✅ |
| T4 | T2, T3 | T2→T4, T3→T4 | ✅ |
| T5 | T1 | T1→T5 | ✅ |
| T6 | T4, T5 | T4→T6, T5→T6 | ✅ |
| T7 | T6 | T6→T7 | ✅ |
| T8 | T0 | T0→T8 | ✅ |
| T9 | T8 | T8→T9 | ✅ |
| T10 | T9 | T9→T10 | ✅ |
| T11 | T7, T10 | T7→T11, T10→T11 | ✅ |

Nenhum `[P]` da Fase 2 depende de outro `[P]` da mesma fase. ✅

## Check 3 — Co-locação de testes

| Task | Camada tocada | Matriz exige | Task diz | Status |
|---|---|---|---|---|
| T0 | nenhuma | — | none | ✅ |
| T1 | `api-ai-squad src/corpus*` | unit | unit | ✅ |
| T2 | `api-ai-squad src/store_corpus` | unit (fetchers sem banco) | unit | ✅ |
| T3 | `api-ai-squad src/corpus_files` | unit | unit | ✅ |
| T4 | `api-ai-squad src/corpus_source` | unit | unit | ✅ |
| T5 | `api-ai-squad src/catalog_profiles` | unit | unit | ✅ |
| T6 | `api-ai-squad src/catalog_profiles` | unit | unit | ✅ |
| T7 | `api-ai-squad rotas` | unit (TestClient) | unit | ✅ |
| T8 | `web hooks/services` | unit | unit | ✅ |
| T9 | `web hooks/services` | unit | unit | ✅ |
| T10 | `web components` | unit (jsdom) | unit | ✅ |
| T11 | nenhuma | — | none | ✅ |

Nenhuma task produz código não verificado; nenhuma difere teste para outra task. ✅

---

## Rastreabilidade

| Requisito | Task | Requisito | Task |
|---|---|---|---|
| LPCD-01 | T7, T8, T10 | LPCD-09 | T2, T3 |
| LPCD-02 | T6 | LPCD-10 | T5 |
| LPCD-03 | T6 | LPCD-11 | T5 |
| LPCD-04 | T3, T4 | LPCD-12 | T1, T2 |
| LPCD-05 | T7, T9 | LPCD-13 | T7 |
| LPCD-06 | T6 | LPCD-14 | T7 |
| LPCD-07 | T6 | LPCD-15 | T10 |
| LPCD-08 | T6 | LPCD-16 | T10 |

**Cobertura:** 16 de 16 requisitos mapeados. Zero órfãos.
