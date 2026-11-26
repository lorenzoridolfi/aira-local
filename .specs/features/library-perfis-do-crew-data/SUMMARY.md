# Perfis da biblioteca vindos do crew_data — Fechamento

**Status:** implementado, UAT visual pendente
**Branch:** `feat/squad-library-do-web-mock` (não pushada)
**Commits:** `e77ac468` … `f4b974ff` (9 commits atômicos, T0–T10)

---

## Success Criteria da spec — conferidos contra a rota real

| Critério | Esperado | Medido | |
|---|---|---|---|
| Perfis na aba | 22 | **22** | ✅ |
| `cliente-usuario` presente | sim | **sim** | ✅ |
| `especialista-de-governanca-de-portfolio` ausente | sim | **sim** | ✅ |
| Stakeholders | 7 | **7** | ✅ |
| `design-thinker` habilidades | 11 | **11** | ✅ |
| `model`/`sourcePath`/`contentHash` no payload | zero | **zero** | ✅ |
| Chave `persona` no payload | zero | **zero** | ✅ |
| Gate `api-ai-squad` | mesmas 22 falhas | **diff vazio** (676→719 passando) | ✅ |
| Typecheck `apps/web` | limpo | **limpo** | ✅ |
| Testes `apps/web` | verde | **1415**, ver ressalva | ⚠ |
| Aba Times sem regressão | mesmos membros | coberto por teste | ✅ |

**Ressalva do gate do web:** `CreateWorkspaceModal.test.tsx > "com o picker de ícone
aberto…"` falhou por timeout de 5s na suíte cheia, com `load average` **124 em 16 cores**.
Isolado, o arquivo passa em 8,4s (23/23). Mesmo sintoma já observado na captura do
baseline (T0, load 42) — é ruído de carga da máquina, não regressão desta feature.
Arquivo alheio ao escopo (workspaces).

**`persona` como substring:** aparece 2× no corpo, dentro de
`skills[].description` do método `empathy-map` ("aprofundar a persona-alvo em seis
quadrantes"). É prosa do corpus, não chave — exatamente por isso a asserção de segurança
em `test_nao_vaza_llm.py` é **estrutural** (varredura recursiva por chave) e não por
substring: um grep por `"persona"` daria falso positivo aqui e, pior, um grep por
`"haiku"` daria falso NEGATIVO no vazamento real.

## Verificação por mutação (as duas asserções que mais importam)

| O que | Mutação aplicada | Resultado | |
|---|---|---|---|
| Vazamento de LLM | injetar `"model": "anthropic:claude-5"` na composição | teste falhou em `$[0].model` | ✅ revertida |
| Request duplicado sob StrictMode | trocar `useFetch` por `useEffect` cru | teste falhou: 2 chamadas em vez de 1 | ✅ revertida |

## Arquivos tocados — 20, todos previstos no design

`api-ai-squad`: `corpus_contract.py`, `store_corpus.py`, `corpus_files.py`,
`corpus_source.py`, `catalog_profiles.py` (novo), `routes/catalog.py` + 8 arquivos de teste.

`web`: `squad-catalog.ts`, `use-library-profiles.ts` (novo), `LibraryView.tsx` + 3 de teste.

**Intocados, conferidos um a um:** `catalog_seed.py`, `store_catalog.py`, a rota
`/catalog/experts` (a única menção a ela no diff é um comentário), `use-squad-catalog.tsx`,
`ExpertsExplorer.tsx`, `ExpertFormDialog.tsx`, `SquadsExplorer.tsx`.

---

## Divergências do design, decididas durante a implementação

**1. Query do adaptador de banco — `select(ORM)` em vez de colunas explícitas** (T2)

O design pedia `select(CrewAgentORM.slug, .name, …)` como defesa em profundidade. Um
select de COLUNAS devolve tuplas, e o `FakeSession` de `test_store_corpus_fetchers.py`
roteia por `stmt.column_descriptions[0]["entity"]` devolvendo `.scalars().all()` — teria
exigido estender o fake e divergir do idioma dos outros 6 fetchers do módulo. Optei pelo
select de entidade + tradução explícita: a defesa real é o TIPO de destino (`AgentProfile`
não tem `persona`/`model`), não a forma da query.

**2. Dois ícones dos 6 novos mudaram** (T5)

A contagem original do design (36 com ícone existente, 6 sem) veio de um regex sobre o
TEXTO de `catalog_seed.py`, que parca mal `id`/`icon` quando o `id` de um EXPERT (que não
tem `icon` próprio) colava no primeiro ícone do seu array de skills. Refeita importando o
módulo como dado Python: a contagem 36/6 se confirmou, mas o "irmão" citado como
justificativa de dois dos seis usa outro ícone —
`balancing-feedback-loop` foi para `patterns` (não `systems`, porque
`reinforcing-feedback-loop` usa `patterns`) e `experience-map` para `observation` (não
`empathy`, porque `customer-experience-map` é majoritariamente `observation`). Design
corrigido no commit `5631f8f6`.

Ainda: 4 dos 36 métodos aparecem no seed com ícones diferentes entre experts —
resolvidos por maioria (`business-model-canvas` 6×`market` vs 1×`finance`, etc.).

**3. `LibraryView.test.tsx` precisou mockar o hook novo**

O import de `useLibraryProfiles` puxou `useFetch` → `@/lib/api` → `api-mocks`, que exige
exports de `@/mocks` que o arquivo não stuba. Mockado na mesma fronteira do
`use-squad-catalog`, que já era mockado ali.

---

## Achados que não bloquearam, mas alguém precisa saber

**Os nomes das habilidades vão aparecer como slug cru.** Os 42 arquivos em
`crew_data/library/knowledge/methods/` repetem o slug no `name:` do frontmatter — nenhum
tem rótulo humano. Então a UI vai mostrar `frame-challenge`, não "Reenquadrar o desafio".
A `description` (que vem do `purpose` do vínculo) é prosa boa e carrega o significado.
Curar os `name:` no corpus é trabalho de conteúdo, não de código — e a rota já passa a
refletir na hora em que for feito.

**Os 5 perfis novos são o pior caso concentrado.** `cliente-usuario`,
`diretor-financeiro`, `lider-de-operacoes`, `parceiro-comercial` e `regulador-compliance`
não estão no seed (sem `role`/`traits`/`avatar`), têm `methods:` ausente no frontmatter
(zero habilidades) e não têm `.webp`. Caem no DiceBear com `role` = rótulo do arquétipo.
É o caso que o UAT visual precisa olhar primeiro.

## Dívida deixada em aberto (explicitamente fora de escopo)

| Item | Por quê ficou fora |
|---|---|
| Os 12 squads "preview" ainda dependem dos 31 experts inventados do seed | D-1 escolheu preservá-los; limpar a vitrine é onda própria |
| `SkillView` monta um corpo de markdown FABRICADO | `crew_methods.body` existe e substituiria, mas é onda de UI |
| Dossiês e tensões do agente não aparecem na UI | o corpus tem (`crew_agent_dossiers`, `crew_agent_tensions`), a UI não tem onde mostrar |
| Avatares `.webp` dos 5 perfis novos | ativo de design |
| `name:` humano nos 42 métodos do corpus | conteúdo |

## O que falta

- **UAT visual** em `http://localhost:5173/canvas/library/profiles` — com o backend em
  `CREW_CORPUS_SOURCE=files` roda sem Postgres.
- **MR** para `develop` (branch não pushada).
