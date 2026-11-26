# Triagem: origem pelo `CREW_CORPUS_SOURCE` + o front migra para a v2

**Status:** ESPECIFICADO — aguardando aprovação
**Escopo:** Large — 2 rotas de backend, 1 módulo de composição, o cliente e o reducer do
front, e uma mudança de COMPORTAMENTO na tela. Sem DDL.
**Data:** 2026-08-14
**Revisão:** 2 — acrescenta a migração do front para a v2 (P1-B). Rev. 1: só a origem.

---

## Problem Statement

`POST /squad/triage/suggest` decide quais times a LLM pode sugerir lendo **só o banco**
(`store_catalog.list_squads("live")`). O motor que **executa** a sessão lê o manifesto de
**arquivo** (`crew_data/squads/{slug}.yaml`, `v2/engine/loader.py:347`). As duas pontas não
têm nada que as obrigue a concordar.

O resultado é um card que a triagem sugere, o usuário escolhe, e o botão Executar falha com
**404 depois de o desafio já estar escrito**. Não há erro de build, de boot nem log de
aviso — só o log do servidor, se alguém estiver olhando.

Isso deixou de ser hipotético: 5 manifestos foram para `crew_data/squads-inprogress/`
(MR !335) e seguem `live` no banco de dev/homolog/produção, porque o `_seed()` da migration
`b2c3d4e5f6a7` é guardado por idempotência e não alcança banco já semeado.

`CREW_CORPUS_SOURCE` **já é `files` em dev** (verificado no secret `dev/aira/app`), e mesmo
assim a triagem não olha para o disco: a flag simplesmente não é consultada nesta rota.

### O estado hoje, por rota

| Caminho | Candidatos | Filtro por manifesto | Respeita `CORPUS_SOURCE`? |
|---|---|---|---|
| `/triage/suggest` (v1) | banco, `status=live` | **nenhum** | ❌ |
| `/triage/suggest/v2` | banco, `status=live` | corpus (`corpus_source`) | ⚠️ só no filtro |
| Executar (motor v2) | — | — | ❌ sempre ARQUIVO |

A v1 é a mais exposta: sem filtro nenhum, todo squad `live` sem manifesto vira sugestão.

### O precedente que já existe no repositório

`catalog_squads.list_library_squads()` resolveu este mesmo problema para a biblioteca:
**o corpus dirige a lista, a vitrine só enriquece, e em `files` o banco não é consultado
nem uma vez** (`catalog_squads.py:187`). Esta spec estende esse padrão à triagem.

---

## Goals

- [ ] A triagem só pode sugerir time que o motor consegue executar — em qualquer modo.
- [ ] `CREW_CORPUS_SOURCE` passa a governar a ORIGEM dos squads da triagem, não só um filtro.
- [ ] Em `files`, a triagem funciona **sem tocar o banco** (paridade com `catalog_squads`).
- [ ] O contrato HTTP das duas rotas não muda: nenhum campo novo, nenhum removido.

## Out of Scope

| Item | Motivo |
|---|---|
| `UPDATE` em `crew.squads` para corrigir dev/homolog/prod | Decisão de produto pendente (MR !335); esta spec torna o defeito inócuo, não corrige o dado |
| Aposentar a rota v1 | Ela é rota-irmã declarada; remover é mudança à parte (D9) |
| Trazer `keywords`/`category` para o corpus | Mudança de formato do manifesto; ver CONSEQ-1 |
| Fazer o motor da v2 ler do banco | Inverteria a direção; o loader do demo é de arquivo por desenho |
| **Redesenhar a tela de escolha** (lista escolhível no lugar do "Alternar time") | Esta spec entrega o COMPORTAMENTO correto (não pré-selecionar) reusando os controles atuais; refazer a UX da escolha é trabalho de design — ver CONSEQ-5 |

---

## User Stories

### P1: A triagem só sugere time executável ⭐ MVP

**User Story:** Como usuário da triagem, quero que todo time sugerido possa de fato ser
executado, para não descobrir que ele não existe **depois** de escrever o desafio.

**Why P1:** é o defeito que produz 404 na cara do usuário, e o único que já está no ar.

**Acceptance Criteria:**

1. WHEN `CREW_CORPUS_SOURCE=files` THEN `/triage/suggest` SHALL montar o universo de
   candidatos a partir de `crew_data/squads/*.yaml`, e não do banco.
2. WHEN `CREW_CORPUS_SOURCE=files` THEN `/triage/suggest` SHALL **não abrir conexão com o
   banco** em nenhum momento da requisição.
3. WHEN `CREW_CORPUS_SOURCE=db` THEN `/triage/suggest` SHALL montar o universo a partir de
   `crew_squad_manifests`, e não de `crew.squads`.
4. WHEN um squad está `live` no banco mas não tem manifesto na origem ativa THEN o sistema
   SHALL descartá-lo do universo e registrar `log.warning` nomeando `squadId` e `engineSlug`.
5. WHEN o universo resultante está vazio THEN o sistema SHALL responder **502** com
   `catálogo sem time executável`, **sem gastar chamada de LLM**.

**Independent Test:** com `CORPUS_SOURCE=files` e um `crew.squads` contendo os 6 `live`
atuais, `POST /squad/triage/suggest` só pode devolver `opportunity-committee` — e um espião
no `db` prova zero consultas.

---

### P1-B: O front passa a chamar a v2 ⭐ MVP

**User Story:** Como usuário, quero que a triagem **me pergunte** quando mais de um time
serve, em vez de eleger um por mim, para eu não executar um time que ninguém escolheu.

**Why P1:** é a razão de a v2 existir (*"2+ candidatos nunca resolvem sozinhos"*), e hoje o
front a anula: `onMatchOk` pré-seleciona `suggestions[0]`.

**⚠ Não é troca de URL.** Os contratos são diferentes:

| | v1 (`/triage/suggest`) | v2 (`/triage/suggest/v2`) |
|---|---|---|
| Request | `{ challenge, limit }` | `{ challenge }` — `limit` é **422** (`extra="forbid"`) |
| Response | `{ suggestions: [...] }` sempre | `{ selected }` **ou** `{ prompt, options: [...] }` |
| Justificativa | `rationale` | `reason` |
| Quem elege | o front (`suggestions[0]`) | o servidor, **e só quando há 1 candidato** |
| 0 candidatos | lista vazia → erro na tela | `options` = **catálogo inteiro**, `reason` = missão |

**Acceptance Criteria:**

1. WHEN a triagem é disparada THEN o cliente SHALL chamar `POST /squad/triage/suggest/v2`
   com `{ challenge }` e **sem** `limit`.
2. WHEN a resposta traz `selected` THEN o front SHALL entrar em `review` com aquele time
   **já selecionado** e habilitar Executar.
3. WHEN a resposta traz `options` THEN o front SHALL entrar em `review` com a lista e
   **nenhum time pré-selecionado**, e Executar SHALL ficar **desabilitado** até o usuário
   escolher.
4. WHEN a resposta traz `options` THEN o front SHALL exibir o `prompt` do servidor como a
   pergunta da fase — é o texto do guardrail, não do script local.
5. WHEN o usuário escolhe um time da lista THEN o front SHALL selecioná-lo e habilitar
   Executar, reusando `selectSuggestion` (sem escolher fora da lista devolvida).
6. WHEN a resposta é `502`/`503`/`422` THEN as mensagens de tela SHALL seguir as atuais
   (`suggestErrorMessage` inalterada).

**Independent Test:** com `fetch` mockado devolvendo `{selected}`, a tela chega em `review`
com Executar habilitado; devolvendo `{prompt, options:[a,b]}`, chega em `review` com
Executar **desabilitado** e o `prompt` do servidor visível.

---

### P2: As duas rotas derivam o universo da mesma função

**User Story:** Como mantenedor, quero que as duas rotas de triagem derivem o universo da
mesma função, para não corrigir o mesmo defeito duas vezes com dois comportamentos.

**Why P2:** a v1 fica no ar até o front migrar (P1-B) e sessões antigas ainda a exercitam.

**Acceptance Criteria:**

1. WHEN qualquer das duas rotas monta o universo THEN ambas SHALL usar
   `triage_catalog.build_catalog()`.
2. WHEN `build_catalog()` roda em `files` THEN `store_catalog` SHALL não ser chamado.
3. WHEN o contrato de resposta é comparado antes/depois THEN os campos SHALL ser idênticos
   (`squadId`, `engineSlug`, `name`, `rationale` na v1; `selected`/`options` na v2).

**Independent Test:** `grep store_catalog src/routes/triage.py` sai vazio; a suíte de
contrato das duas rotas passa sem alteração de asserção de schema.

---

### P3: O modo ativo é legível quando a triagem esvazia

**User Story:** Como operador, quero que o 502 de catálogo vazio diga em que modo o serviço
está lendo, para não confundir "corpus ausente no container" com "banco sem squad live".

**Why P3:** diagnóstico; não altera comportamento.

**Acceptance Criteria:**

1. WHEN a triagem responde 502 por universo vazio THEN o **log** SHALL citar
   `config.corpus_backend_log()`.
2. WHEN a resposta HTTP é montada THEN ela SHALL **não** citar origem, caminho ou modo —
   `/squad/*` é alcançável sem auth pelo ALB, e isso é reconhecimento de graça.

---

## Decisões (derivadas de precedente, não inventadas)

| # | Questão | Decisão | Precedente |
|---|---|---|---|
| D1 | Que identidade usar como `squadId` em `files`? | **o slug do manifesto** — `squadId == engineSlug` | `catalog_squads._to_squad_dict`: `"id": slug`, `"engineSlug": slug` |
| D2 | Time do corpus tem `status`? | **é `live` por definição** — `preview` é o que só existe na vitrine | `catalog_squads.py:125-126` (comentário literal) |
| D3 | Em `files`, consultar o banco para enriquecer? | **não, nem uma vez** | `catalog_squads._vitrine()`: a flag significa "os dados vêm da pasta" |
| D4 | Qual a ordem dos candidatos em `files`? | **alfabética por arquivo**, como `corpus_files.list_squads()` | o `ordinal` da vitrine não existe no disco |
| D5 | E em `db`? | universo = `crew_squad_manifests` (corpus), **não** `crew.squads` (vitrine) | é a mesma troca de origem, do outro lado da flag |
| D6 | Como o front normaliza os dois formatos da v2? | `selected` → lista de 1 **com** pré-seleção; `options` → lista N **sem** pré-seleção. `MATCH_OK` ganha um segundo campo (`preselect: boolean`) | o reducer já guarda `suggestions[] + selectedSquadId`; só o "quem pré-seleciona" muda |
| D7 | `rationale` × `reason` | o cliente **normaliza para `rationale`** na fronteira | `SquadSuggestion` é consumido em 4 arquivos; renomear vazaria a v2 para dentro da tela |
| D8 | O que fazer com `SUGGEST_LIMIT`? | **removido** — só é usado por `triage-suggest.ts` e seu teste | a v2 rejeita `limit` com 422; manter a constante seria manter uma mentira exportada |
| D9 | E a v1, sai do ar? | **fica**, atendida pelo P2 | a v1 é rota-irmã e o `routes/triage.py` documenta que "convivem até o front migrar" — remover é outra mudança |

---

## Consequências declaradas

**CONSEQ-1 — o prompt da v1 perde `keywords` em modo `files`.**
O `_user_prompt` monta `id | nome | missão | keywords`, e `keywords` só existe na vitrine.
Em `files` a linha fica `slug | nome | missão | `. A missão vem do `description` do
manifesto, que é prosa rica, mas **a qualidade da triagem pode cair** — é a mesma perda que
`catalog_squads` já aceitou para `category`/`keywords` na biblioteca, agora num lugar onde
ela afeta uma decisão de LLM em vez de um card.
Mitigação possível (fora do escopo): mover `keywords` para o manifesto.

**CONSEQ-2 — em `files`, a triagem deixa de respeitar `status`/`ordinal` da vitrine.**
Todo manifesto em `crew_data/squads/` vira candidato. Hoje são 2. Um manifesto colocado ali
passa a ser sugerível sem passar por curadoria de vitrine — que é exatamente o que a gaveta
`squads-inprogress/` existe para evitar.

**CONSEQ-3 — o defeito de dado de MR !335 fica inócuo, não corrigido.**
Os 5 cards seguem `live` no banco de dev/homolog/prod. Com esta mudança eles deixam de ser
sugeridos (não têm manifesto na origem ativa), mas continuam aparecendo em outras leituras
da vitrine até alguém rodar o `UPDATE`.

**CONSEQ-4 — a tela ganha um estado que hoje não existe: `review` sem time escolhido.**
Todo caminho atual chega em `review` com `selectedSquadId` preenchido. Com `options`, o
botão Executar passa a poder estar desabilitado nessa fase. É preciso conferir se
`TriageView`/`handleExecutar` tratam `selected === null` sem quebrar — hoje `startSquad`
faz `if (!suggestion) throw new Error("Nenhum time selecionado.")`, que viraria erro de
runtime em vez de botão inerte.

**CONSEQ-5 — "Alternar time" deixa de ser a única forma de trocar.**
`canSwitchSquad` (circular, entre os sugeridos) foi desenhado para um ranking com um
vencedor. Com `options`, a escolha é o ato principal, não uma alternância. O botão continua
funcionando, mas a tela provavelmente pede uma lista escolhível — **isto é decisão de UX e
está fora do que esta spec resolve** (ver Out of Scope).

**CONSEQ-6 — no caso "0 candidatos", a lista vira o catálogo inteiro.**
A v2 devolve `options` com TODOS os times e `reason` = missão. O front hoje trata lista
vazia como erro (`"A triagem não indicou nenhum time"`); com a v2 esse caminho deixa de ser
alcançável por "nenhum casou" e passa a valer só para catálogo vazio (502). É uma melhora,
e muda o que aquela mensagem significa.

---

## Edge Cases

- WHEN `SQUADS_DIR` não existe em modo `files` THEN o boot SHALL já ter falhado
  (`config._require_corpus_dir`) — a rota nunca vê esse estado.
- WHEN a pasta existe e está vazia THEN `corpus_files.list_squads()` SHALL devolver `[]`
  com `warning`, e a rota SHALL responder 502 sem chamar a LLM (AC P1-5).
- WHEN um `.yaml` é inválido THEN `corpus_files.list_squads()` SHALL **levantar**
  (fail-loud, comportamento atual) e o `_guard` SHALL converter em 503 — corpus quebrado
  não pode virar "não há times".
- WHEN dois manifestos têm o mesmo slug THEN é impossível: o slug É o nome do arquivo.
- WHEN a LLM devolve um id fora do universo THEN o `_validar`/`triage_choice.validar`
  SHALL descartá-lo, como hoje.

---

## Requirement Traceability

| ID | História | Fase | Status |
|---|---|---|---|
| TRIAGE-01 | P1: universo vem da origem ativa (`files`) | Tasks | Pending |
| TRIAGE-02 | P1: zero consulta ao banco em `files` | Tasks | Pending |
| TRIAGE-03 | P1: universo vem de `crew_squad_manifests` em `db` | Tasks | Pending |
| TRIAGE-04 | P1: órfão descartado com `log.warning` nomeando as duas pontas | Tasks | Pending |
| TRIAGE-05 | P1: universo vazio → 502 sem gastar LLM | Tasks | Pending |
| TRIAGE-06 | P2: as duas rotas compartilham `build_catalog()` | Tasks | Pending |
| TRIAGE-07 | P2: contrato HTTP inalterado nas duas rotas | Tasks | Pending |
| TRIAGE-08 | P3: modo ativo no log do 502, nunca na resposta | Tasks | Pending |
| TRIAGE-09 | P1-B: cliente chama `/v2` com `{challenge}`, sem `limit` | Tasks | Pending |
| TRIAGE-10 | P1-B: `selected` → `review` com time pré-selecionado | Tasks | Pending |
| TRIAGE-11 | P1-B: `options` → `review` SEM pré-seleção, Executar desabilitado | Tasks | Pending |
| TRIAGE-12 | P1-B: `prompt` do servidor exibido no caso `options` | Tasks | Pending |
| TRIAGE-13 | P1-B: escolha do usuário habilita Executar (reusa `selectSuggestion`) | Tasks | Pending |
| TRIAGE-14 | P1-B: `selected === null` em `review` não quebra (CONSEQ-4) | Tasks | Pending |

**Cobertura:** 14 requisitos, 0 mapeados para tarefas (fase Tasks não iniciada).

---

## Success Criteria

- [ ] Com `CORPUS_SOURCE=files` e os 6 `live` do seed no banco, `/triage/suggest` devolve
      **só** times com manifesto em disco — provado por teste, não por inspeção.
- [ ] Um espião no `db` registra **zero** chamadas durante `/triage/suggest` em `files`.
- [ ] O front chama `/v2`; com `options`, Executar fica desabilitado até a escolha —
      provado por teste de componente, não por inspeção visual.
- [ ] `pytest -q` no `api-ai-squad` segue em **0 failed** (baseline atual: 870 passed).
- [ ] `tsc --noEmit` limpo e `vitest src/features/aira-squad` em 0 falhas (baseline: 653).
- [ ] Nenhuma alteração de schema de resposta nas duas rotas.

---

## Arquivos previstos

### Backend

| Arquivo | Alteração estimada |
|---|---|
| `src/triage_catalog.py` | `build_catalog()` passa a derivar o universo do corpus; vitrine vira enriquecimento opcional |
| `src/routes/triage.py` | troca `store_catalog.list_squads("live")` por `triage_catalog.build_catalog()` |
| `src/routes/triage_v2.py` | nenhuma (já usa `build_catalog`) |
| `tests/test_triage_catalog*.py`, `tests/test_routes_triage*.py` | casos nos DOIS modos + espião de banco |

### Front

| Arquivo | Alteração estimada |
|---|---|
| `lib/triage-suggest.ts` | URL `/v2`, body sem `limit`, normalização `selected`/`options` → `{suggestions, preselect}`, `reason`→`rationale`, remove `SUGGEST_LIMIT` |
| `lib/triage-agent.ts` | `MATCH_OK` ganha `preselect`; `onMatchOk` só define `selectedSquadId` quando `preselect` |
| `lib/use-triage-agent.ts` | repassa o novo formato ao `dispatch` |
| `TriageView.tsx` | Executar desabilitado com `selected === null`; exibe o `prompt` do servidor |
| testes dos 4 acima | os dois formatos de resposta + o estado `review` sem seleção |

**Sem DDL, sem migration, sem campo novo de resposta.**
