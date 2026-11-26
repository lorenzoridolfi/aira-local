# Squads da biblioteca vindos do corpus — Tasks

**Design:** `.specs/features/library-squads-do-corpus/design.md`
**Spec:** `.specs/features/library-squads-do-corpus/spec.md`
**Status:** Done (T0–T10) · T11 com UAT visual pendente — ver `SUMMARY.md`

---

## Como ler o gate deste trabalho

Duas suítes, dois rituais diferentes (`.specs/codebase/TESTING.md`):

| App | Comando | Verde significa |
|---|---|---|
| `api-ai-squad` | `cd apps/api-ai-squad && .venv/bin/pytest -q` | **o mesmo conjunto de IDs** das 22 falhas ambientais pré-existentes — comparação por `diff` de baseline, nunca por contagem |
| `web` | `cd apps/web && pnpm test` | os 1415 testes do baseline + os novos, zero falhas (o baseline tinha 1 flake de timeout em `CreateWorkspaceModal`, que passou na rodada final) |

Gate **quick** = só o arquivo de teste da task. Gate **full** = a suíte do app + `diff` contra
`baseline.txt`.

Nenhuma task exige `-m pg`: tudo é stubável pela porta `corpus_source`. Logo, todas as tasks
marcadas `[P]` são de fato paralelizáveis.

⚠ **Disciplina de paralelo** (lição registrada): sub-agentes em `[P]` compartilham a working
tree. Antes de commitar qualquer fase `[P]`, revisar `git diff` de **todos** os arquivos
tocados — nunca só os da task. Nada de `git stash` na working tree principal.

---

## Execution Plan

### Fase 0 — Baseline (sequencial, obrigatória)

```
T0
```

### Fase 1 — Backend: composição e rota (sequencial)

```
T0 → T1 → T2
```

### Fase 2 — Testes do backend + contrato do front (paralelo)

```
        ┌→ T3 [P] ─┐
T2 ─────┼→ T4 [P] ─┤
        └→ T5 [P] ─┘
T0 ─────→ T6 [P] ──→ T7
```

### Fase 3 — Front: ligação (sequencial)

```
T6 → T7 → T8 → T9
```

### Fase 4 — Fechamento

```
T3,T4,T5,T9 → T10 → T11
```

---

## Task Breakdown

### T0: Baseline das duas suítes

**What**: registrar o retrato pré-mudança das suítes, para o gate ser comparação e não contagem.
**Where**: `.specs/features/library-squads-do-corpus/baseline.txt`
**Depends on**: None
**Reuses**: `.specs/features/library-perfis-do-crew-data/baseline.txt` (formato)
**Requirement**: SC7, SC8

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `cd apps/api-ai-squad && .venv/bin/pytest -q` rodado; linhas `FAILED …` salvas ordenadas
- [ ] O conjunto tem 22 IDs (se divergir, **parar** e reportar antes de tocar em código)
- [ ] `cd apps/web && pnpm test` rodado; total de testes e falhas anotados no mesmo arquivo
- [ ] `uptime` conferido antes de concluir "falha nova" — load alto produz timeout falso

**Tests**: none · **Gate**: full · **Parallel-Safe**: Não

---

### T1: Módulo de composição `catalog_squads.py`

**What**: compor manifestos do corpus + perfis + vitrine no `ExpertSquad` do front, com os orquestradores sintéticos à parte.
**Where**: `apps/api-ai-squad/src/catalog_squads.py` (novo)
**Depends on**: T0
**Reuses**: `src/catalog_profiles.py` (`_hash_slug`, `_TONES`, padrão do `try/except` da vitrine), `src/corpus_source.py` (porta, **sem alterar**), `src/store_catalog.py::list_squads`
**Requirement**: R1.2 a R1.8, R1.10, R1.11, R3.1

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:

- [ ] `list_library_squads() -> dict` devolve `{"squads": [...], "orchestrators": [...]}`
- [ ] Lê **só** por `corpus_source` (`list_squads`, `load_squad`, `list_agent_profiles`) — zero import de `store_corpus`/`corpus_files`
- [ ] Membros na ordem do manifesto; `synthesizer` ao final quando declarado e ausente de `members` (DD-4)
- [ ] `skillIds` = slugs dos métodos do agente nos perfis do corpus
- [ ] Membro sem agente no corpus é descartado com `logger.warning` nomeando squad **e** agente
- [ ] Vitrine indexada por `engineSlug` preenche só `category`/`keywords`/`knowledgeIds`; `name`/`mission` sempre do manifesto (D-5)
- [ ] `try/except (OperationalError, InterfaceError)` na vitrine com a concessão do modo `files`, idêntica à de `catalog_profiles.list_profiles`
- [ ] Orquestrador `id="orch:<slug>"`, `name`/`leadTitle` do manifesto, `avatarUrl` da vitrine quando existir, DiceBear determinístico sem ela
- [ ] Dict montado **campo a campo** — nenhum `model_dump()` de `Squad` no caminho
- [ ] Docstring explica por que o módulo enxerga as duas fontes (mesmo motivo de `catalog_profiles`)

**Tests**: unit (em T3) · **Gate**: quick · **Parallel-Safe**: Não

---

### T2: Rota `GET /squad/catalog/library-squads`

**What**: expor a composição sob o namespace de catálogo, com a guarda de 503.
**Where**: `apps/api-ai-squad/src/routes/catalog.py`
**Depends on**: T1
**Reuses**: `src/routes/_guard.py::guard`, bloco de `/catalog/profiles` (comentário-modelo)
**Requirement**: R1.1, R1.9, R1.12

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Rota registrada ao lado de `/catalog/profiles`, com o mesmo bloco de comentário de alerta sobre `/squad/*` sem auth
- [ ] Corpo é `return await _guard(catalog_squads.list_library_squads())`
- [ ] `GET /squad/catalog/squads` e `/catalog/experts` inalterados (`git diff` prova)

**Tests**: unit (em T4) · **Gate**: quick · **Parallel-Safe**: Não

---

### T3: Testes da composição [P]

**What**: fixar shape, ordem, merge e os caminhos de degradação da composição.
**Where**: `apps/api-ai-squad/tests/test_catalog_squads.py` (novo)
**Depends on**: T2
**Reuses**: `tests/test_catalog_profiles.py` (stubs da porta e da vitrine)
**Requirement**: R1.4 a R1.8, R1.10, R1.11, SC1

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Squad do corpus sai com `id`/`name`/`mission`/`recipe`/`leadId`/`leadTitle` esperados
- [ ] Ordem dos membros preservada; `synthesizer` ao final; **não** duplicado quando já é membro
- [ ] Membro órfão descartado **e** `WARNING` emitido (`caplog`)
- [ ] Vitrine ausente → sem `category`/`knowledgeIds`, `keywords: []`; vitrine presente → campos preenchidos, `name` **não** sobrescrito
- [ ] Vitrine derrubando `OperationalError`: em `files` degrada com `WARNING`; em `db` propaga
- [ ] Orquestrador: `avatarUrl` da vitrine quando existe; DiceBear determinístico quando não
- [ ] Teste de guarda: nenhum id de manifesto colide com id do seed (DD-3)
- [ ] Gate: `.venv/bin/pytest tests/test_catalog_squads.py -q` verde

**Tests**: unit · **Gate**: quick · **Parallel-Safe**: Sim

---

### T4: Testes da rota + paridade da flag [P]

**What**: provar 200/503 na rota e que a origem do corpus não muda o payload.
**Where**: `apps/api-ai-squad/tests/test_catalog_squads.py` (mesmo arquivo, bloco próprio)
**Depends on**: T2
**Reuses**: `tests/conftest.py` (`client` sem lifespan), padrão de `test_rotas_catalogo.py`
**Requirement**: R1.1, R1.9, SC2

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `GET /squad/catalog/library-squads` → 200 com `squads` e `orchestrators`
- [ ] Vitrine derrubando `OperationalError` em modo `db` → **503**, não 500
- [ ] Mesmo payload com `CREW_CORPUS_SOURCE=files` e `=db` (adaptadores stubados com o mesmo conteúdo) — comparação de dicts, não de contagem
- [ ] Gate: `.venv/bin/pytest tests/test_catalog_squads.py -q` verde

**Tests**: unit · **Gate**: quick · **Parallel-Safe**: Sim

---

### T5: Cobertura no teste de vazamento de LLM [P]

**What**: incluir a rota nova na varredura que prova que nada de LLM/prompt sai ao cliente.
**Where**: `apps/api-ai-squad/tests/test_nao_vaza_llm.py`
**Depends on**: T2
**Reuses**: o teste existente de `/squad/catalog/profiles` (linhas ~184-210) como molde
**Requirement**: R3.1, R3.2, G7

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Stub do corpus devolve manifesto **com** `context`, `posture`, `quality_gate` e agente com `persona`/`model` preenchidos
- [ ] Asserção varre o JSON inteiro (recursiva) por: `model`, `persona`, `context`, `posture`, `quality_gate`, `language`, `openai`, `azure`, `ollama`, `haiku`, `gpt-`
- [ ] Guarda por **chave**, não por substring solta — `persona` como substring dá falso positivo, e nome de modelo muda
- [ ] Vale pelas duas entradas (gateway e ALB direto), como os testes vizinhos
- [ ] Gate: `.venv/bin/pytest tests/test_nao_vaza_llm.py -q` verde

**Tests**: unit · **Gate**: quick · **Parallel-Safe**: Sim

---

### T6: Cliente `listLibrarySquads` + tipos [P]

**What**: função de leitura da rota nova e os tipos do payload.
**Where**: `apps/web/src/features/aira-squad/lib/squad-catalog.ts`
**Depends on**: T0
**Reuses**: `listProfiles` (mesmo arquivo) e `apiFetch`
**Requirement**: R1.1, R2.1

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `LibrarySquad` e `LibrarySquadsResponse` exportados
- [ ] `listLibrarySquads(token)` chama `/squad/catalog/library-squads` via `apiFetch`
- [ ] Comentário aponta a spec, como o de `listProfiles`
- [ ] Gate: `pnpm test src/features/aira-squad/lib/squad-catalog.test.ts` verde

**Tests**: unit · **Gate**: quick · **Parallel-Safe**: Sim

---

### T7: Hook `useLibrarySquads` + teste

**What**: hook de leitura da aba, fora do `SquadCatalogProvider`.
**Where**: `apps/web/src/features/aira-squad/lib/use-library-squads.ts` + `.test.tsx` (novos)
**Depends on**: T6
**Reuses**: `use-library-profiles.ts` (molde completo), `hooks/use-fetch.ts`
**Requirement**: R2.1, R2.2, R2.8

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Retorna `{ squads, orchestrators, loading, error }` com vazios de identidade estável
- [ ] `error: string` do `useFetch` convertido em `Error`
- [ ] Teste usa **`render()`**, não `renderHook`: `renderHook` invoca o efeito 1× e o teste de request duplicado ficaria verde contra código bugado
- [ ] Teste prova **uma** requisição sob `StrictMode`
- [ ] Teste prova que o vazio mantém a mesma referência entre renders
- [ ] Gate: `pnpm test src/features/aira-squad/lib/use-library-squads.test.tsx` verde

**Tests**: unit · **Gate**: quick · **Parallel-Safe**: Não

---

### T8: Ligação no `LibraryView`

**What**: a aba Squads passa a renderizar corpus + preview, com a pool de experts unificada e o CRUD espelhado.
**Where**: `apps/web/src/features/aira-squad/LibraryView.tsx`
**Depends on**: T7
**Reuses**: os 2 effects de seed já existentes (padrão `useRef` + `if (loading) return`), `handleSaveExpert` (padrão de escrita nas duas coleções)
**Requirement**: R2.3 a R2.7, G4, G5

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:

- [ ] Estado `librarySquads` semeado uma vez com `[...hook.squads, ...catalog.squads.filter(s => s.status === "preview")]`
- [ ] Terceiro seed em effect próprio, com `useRef` — não sobrescreve o que o CRUD adicionou
- [ ] `squadExpertPool` memoizado = união deduplicada por id de `experts` + `profiles` + `orchestrators`, corpus vencendo
- [ ] `SquadsExplorer` recebe `squads={librarySquads}` e `experts={squadExpertPool}`
- [ ] `handleSaveSquad` / `handleDeleteSquad` escrevem em **`librarySquads` e `squads`** (DD-7)
- [ ] `LibrarySessions` (Atividades) e `SquadFormDialog` seguem em `squads` — `git diff` prova que a prop não mudou
- [ ] Sem `navigate` nas deps de effect de entrada (a identidade dele muda com o pathname)
- [ ] Comentário explica por que as coleções não se fundem (D-1/D-4), no mesmo tom do comentário de `profiles`

**Tests**: unit (em T9) · **Gate**: quick · **Parallel-Safe**: Não

---

### T9: Testes da aba Squads

**What**: fixar na tela o que a spec promete — 6 + 14, títulos do manifesto, preview intacto.
**Where**: `apps/web/src/features/aira-squad/LibraryView.test.tsx`
**Depends on**: T8
**Reuses**: helper `renderLibrary` já existente no arquivo
**Requirement**: SC3, SC4, SC5, G4, G5, R2.3, R2.4, R2.8

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `/canvas/library/squads` renderiza os 6 do corpus **e** os 14 `preview`
- [ ] Os títulos exibidos são os do manifesto (usar ao menos 2 da tabela de D-5)
- [ ] Um squad `preview` continua com **todos** os seus membros (guarda contra DD-6 quebrado) — asserção por contagem de avatares, não por "renderizou"
- [ ] Um squad do corpus resolve membros contra os perfis do corpus, com as habilidades de lá
- [ ] Squad criado pelo dialog aparece na aba (guarda de DD-7)
- [ ] Rota nova em erro: os `preview` seguem na tela, sem crash
- [ ] Aba Atividades continua listando a partir de `squads` (não regrediu)
- [ ] Gate: `pnpm test src/features/aira-squad/LibraryView.test.tsx` verde

**Tests**: unit · **Gate**: quick · **Parallel-Safe**: Não

---

### T10: Gate completo das duas suítes

**What**: provar que nada regrediu fora do alvo.
**Where**: — (execução)
**Depends on**: T3, T4, T5, T9
**Reuses**: `baseline.txt` de T0
**Requirement**: SC7, SC8

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `cd apps/api-ai-squad && .venv/bin/pytest -q` → `diff` de IDs contra `baseline.txt` **vazio**
- [ ] `cd apps/web && pnpm test` → zero falhas, total ≥ baseline + testes novos
- [ ] Nenhum teste apagado ou marcado `skip` para fechar o gate (`git diff` dos arquivos de teste revisado)
- [ ] `uptime` conferido antes de classificar qualquer falha nova

**Tests**: none · **Gate**: full · **Parallel-Safe**: Não

---

### T11: UAT visual + fechamento

**What**: validar na tela e registrar o resultado.
**Where**: `.specs/features/library-squads-do-corpus/SUMMARY.md` (novo)
**Depends on**: T10
**Reuses**: `library-perfis-do-crew-data/SUMMARY.md` (formato)
**Requirement**: SC3 a SC6

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `localhost:5173/canvas/library/squads` com o backend real: 20 cards, títulos do manifesto
- [ ] Abrir um squad do corpus na árvore: membros e habilidades do corpus
- [ ] Abrir um `preview`: membros intactos, selo "Em breve"
- [ ] Canvas, Triagem e Atividades conferidos sem mudança (G5)
- [ ] `SUMMARY.md` com o que entrou, divergências e dívidas
- [ ] Commits atômicos por task, mensagens em PT-BR no padrão do repo

**Tests**: none · **Gate**: full · **Parallel-Safe**: Não

---

## Traceability

| Requisito | Tasks |
|---|---|
| R1.1 rota | T2, T4, T6 |
| R1.2 porta única | T1, T3 |
| R1.3 payload objeto | T1, T4, T6 |
| R1.4 campos do squad | T1, T3 |
| R1.5 ordem + synthesizer | T1, T3 |
| R1.6 skillIds | T1, T3 |
| R1.7 merge da vitrine | T1, T3 |
| R1.8 nome do manifesto | T1, T3, T9 |
| R1.9 503 | T2, T4 |
| R1.10 concessão em files | T1, T3 |
| R1.11 membro órfão | T1, T3 |
| R1.12 rota pública | T2 |
| R2.1 hook próprio | T7 |
| R2.2 dedup StrictMode | T7 |
| R2.3 corpus + preview | T8, T9 |
| R2.4 pool união | T8, T9 |
| R2.5 estado separado | T8, T9 |
| R2.6 seed uma vez | T8 |
| R2.7 sem piscar | T8, T9 |
| R2.8 erro não derruba | T7, T8, T9 |
| R3.1 payload sem LLM | T1, T5 |
| R3.2 teste de vazamento | T5 |
| SC1–SC2 | T3, T4 |
| SC3–SC6 | T9, T11 |
| SC7–SC8 | T0, T10 |

**Cobertura:** todos os requisitos de `spec.md` têm ao menos uma task. Nenhuma task sem requisito.

## Test Co-location

| Task | Entrega | Tipo de teste | Onde | Confere com TESTING.md |
|---|---|---|---|---|
| T1 | módulo Python puro/async | unit | `apps/api-ai-squad/tests/` | ✅ pytest, `pythonpath=src` |
| T2 | rota FastAPI | unit (`TestClient`) | `apps/api-ai-squad/tests/` | ✅ padrão das rotas de catálogo |
| T3, T4, T5 | testes | — | idem | ✅ |
| T6 | cliente HTTP | unit | `.../lib/squad-catalog.test.ts` (existente) | ✅ vitest jsdom |
| T7 | hook React | unit | `.../lib/use-library-squads.test.tsx` | ✅ vitest jsdom + `render()` |
| T8 | componente | unit | `.../LibraryView.test.tsx` (existente) | ✅ vitest jsdom |
| T9 | testes | — | idem | ✅ |
| T0, T10, T11 | gate/UAT | none | — | ✅ (execução, não código) |

Nenhuma task exige `-m pg` ou E2E — a porta `corpus_source` é stubável e não há caminho novo
de banco.
