# Squads da biblioteca vindos do corpus — Summary

**Spec:** `spec.md` · **Design:** `design.md` · **Tasks:** `tasks.md`
**Branch:** `feat/squad-library-do-web-mock` (não pushada)
**Commits:** `8ddb99c4` … `cbeac7d5` (6 commits)
**Status:** Implementado · gates verdes · UAT parcial (ver "D-1 revista")

---

## O que entrou

| Camada | Arquivo | O quê |
|---|---|---|
| Backend | `src/catalog_squads.py` (novo) | Compõe manifesto do corpus + perfis + vitrine no `ExpertSquad` do front |
| Backend | `src/routes/catalog.py` | `GET /squad/catalog/library-squads` |
| Backend | `src/catalog_profiles.py` | `_hash_slug`/`_TONES` → `hash_slug`/`TONES` (públicos) |
| Backend | `tests/test_catalog_squads.py` (novo) | 20 testes |
| Backend | `tests/test_nao_vaza_llm.py` | +3 testes: chaves de manifesto + marcadores de texto |
| Front | `lib/squad-catalog.ts` | `listLibrarySquads` + `LibrarySquad`/`LibrarySquadsResponse` |
| Front | `lib/use-library-squads.ts` (novo) | Hook da aba |
| Front | `LibraryView.tsx` | Estado `librarySquads`, pool unificada, CRUD espelhado |
| Front | 3 arquivos de teste | +16 testes |

## O que a aba mostra agora

**Só os 6 manifestos do corpus** (nomes do manifesto, D-5). Nenhum squad do seed entra —
nem os 6 `live` (substituídos pelo manifesto de mesmo `engineSlug`) nem os 14 `preview`.

| Squad | Receita | Membros | Lead |
|---|---|---|---|
| Inovação v3 | `ideation-workshop-v3` | 6 | Facilitador |
| Comitê de Oportunidades | `opportunity-committee` | 5 | Facilitador |
| Comitê de Crise: Risco | `crisis-committee` | 3 | Coordenador do Comitê |
| Comitê de Crise: Comportamento do Consumidor | `crisis-committee` | 3 | Coordenador do Comitê |
| Comitê de Crise: Pensadores | `crisis-committee` | 4 | Coordenador do Comitê |
| Squad de Inteligência Estratégica Claro | `concept-ideation-sprint` | 5 | Facilitador |

Medido contra o corpus real do disco, não contra stub (`test_corpus_de_verdade_*`).

## Gates

| Suíte | Baseline | Depois |
|---|---|---|
| `api-ai-squad` | 22 falhas / 719 passados | **mesmas 22** (diff de IDs vazio) / 742 passados |
| `web` | 1 falha / 1415 testes | **0 falhas** / 1431 testes |
| `tsc --noEmit` | — | limpo |

A falha do baseline do web (`CreateWorkspaceModal`, 5079 ms) passou na rodada final: era
flake de timeout, não regressão nem correção desta feature.

## Achados durante a execução (não estavam no plano)

**1. A injeção de squad por router state sumiria da aba.** O seed do catálogo limpa o
`location.state` (`navigate` com `state: null`), e o seed novo tem gatilho independente —
quem lesse depois acharia state nulo. Corrigido capturando o squad injetado **no primeiro
render** (`injectedSquadRef`), imune à ordem dos dois effects. Coberto por teste.

**2. O CRUD de expert também sincroniza times.** `syncExpertSquadMembership` e
`removeExpertFromSquads` escreviam só em `squads`: marcar um time no form de expert
deixaria de refletir na aba. Passaram a escrever nas duas coleções, como o resto do CRUD.

**3. `makeSquad` dos testes passou a nascer `preview`.** Consequência semântica direta da
D-1: um squad de seed marcado `live` é deliberadamente substituído pelo manifesto e não
aparece mais na aba. Os testes que afirmam sobre a aba precisam de um squad que sobreviva
ao filtro; quem testa o corpus usa `held.corpusSquads`.

## Verificação por mutação

Teste verde só prova algo se falha quando o código quebra. Três mutações rodadas:

| Mutação | Resultado |
|---|---|
| `context` do manifesto adicionado ao payload | 2 falhas (`corpus-db` e `corpus-files`) |
| `experts={profiles}` no explorer (em vez da pool) | 2 falhas, incluindo a dos membros do `preview` |
| `handleSaveSquad` escrevendo só em `squads` | 2 falhas |

## Mudança de layout do corpus (2026-07-31, pós-implementação)

O usuário moveu `data/squads/` para **`crew_data/squads/`** e apagou a pasta `data/`. O
corpus passou a ser UMA pasta, e o pedido original ("os squads que estão em `crew_data`")
virou literalmente verdade.

| O quê | Mudança |
|---|---|
| `config.SQUADS_DIR` | passou a derivar de `CREW_SKILL_DIR` (`<corpus>/squads`) em vez da raiz do app |
| `tests/test_corpus_load.py`, `test_corpus_parse_engine.py` | fixavam `"data/squads"` em string — agora derivam da raiz do corpus |
| `corpus/graph.py` | o caminho do rótulo de erro virou a constante `_MANIFESTOS_DIR` |
| 18 arquivos de doc/docstring | README, `.env.example`, módulos do corpus, ingestor, testes e o front |

Duas coisas que sobreviveram sem tocar:

- **`source_path` não mudou de semântica.** `corpus/parser.py` deriva a raiz com dois
  `dirname` sobre `squads_dir`; como `crew_data/squads` também tem dois níveis, o
  `source_path` continua relativo à raiz do app. Foi verificado por teste, não presumido.
- **As specs de features já fechadas não foram reescritas.** Elas descrevem o que era
  verdade quando foram escritas; corrigi-las apagaria o histórico da decisão.

Gate após a mudança: as **mesmas 22** falhas do baseline (diff de IDs vazio), 742 passados.
A rota no ar responde 200 com os 6 squads lendo do caminho novo — o processo recarregou
depois da mudança de `config.py` (18:01 × 17:55).

### Dívida que a mudança expôs

`source_path` dos manifestos é relativo à raiz do APP (`crew_data/squads/x.yaml`), enquanto
o de agentes e métodos é relativo ao CORPUS (`library/agents/x.md`). A inconsistência
existia porque os manifestos viviam fora; agora que estão dentro, unificar seria coerente —
mas muda dado persistido (`crew_squad_manifests.source_path`) e exige re-ingestão. Fora do
escopo desta correção.

## D-1 revista na UAT (2026-07-31)

A primeira UAT devolveu: *"carregando mais squads do que tem dentro da pasta de squads"*. Não
era falha de carregamento — eram os 20 cards previstos pela D-1 original (6 do corpus + 14
`preview` da vitrine comercial). Confrontado o sintoma com a decisão, o usuário revogou a
D-1: a aba passa a listar só o corpus.

| O quê | Mudança |
|---|---|
| `LibraryView` | o seed de `librarySquads` deixa de concatenar os `preview`; só espera o hook do corpus (não mais o `catalog.loading`) |
| 4 testes pré-existentes | afirmavam sobre a aba usando `held.squads`; as fixtures foram para as duas coleções, que é o estado real (o form de expert oferece o seed, a aba mostra o corpus) |
| 3 testes da feature | passaram a fixar o comportamento novo: só corpus, empty state quando a rota não traz nada |

A pool de experts continua sendo a UNIÃO (DD-6): saíram os `preview`, mas seguem o
orquestrador sintético e os experts do seed que um squad criado no dialog referencia.

**Verificado por mutação:** reintroduzir o filtro de `preview` derruba 4 testes.

Gate: web **1430/1431** — a única falha é o flake conhecido do `CreateWorkspaceModal`, com
load average em 66 (o cenário clássico de timeout falso). `tsc --noEmit` limpo.

## Pendente

- **UAT visual (SC3–SC6)** — a rodada anterior mostrou os cards e gerou a revisão da D-1;
  falta confirmar na tela que agora são 6, com os títulos do manifesto e os membros
  resolvidos. O diagnóstico do que estava "sem aparecer" já se resolveu: era a D-1.
- **MR** — a branch não foi pushada.

## Dívidas registradas

| Item | Nota |
|---|---|
| `role` da receita não é exibido | `RecipeRole` no front é união de 6 valores; os manifestos usam 18 (`panelist`, `advisor`, `sector-specialist`…). Alargar é mudança de contrato que respinga em Perfis e no Canvas |
| Dossiê por membro (`members[].dossier`) | `SquadMember` não tem onde carregá-lo |
| N+1 no modo banco | 1 + 6 leituras do corpus. Aceito e documentado (DD-8) |
| `ExpertFormDialog` só oferece os times do seed | Editar a participação de um expert num squad do CORPUS não é possível — o corpus é read-only por rota. Coerente, mas não é óbvio na UI |
| Os 14 `preview` seguem vivos | D-1 escolheu preservá-los; a limpeza da vitrine continua sendo dívida da spec irmã |
