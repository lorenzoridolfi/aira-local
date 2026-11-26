# Squads da biblioteca a partir do JSON do protótipo

## Problem Statement

A aba Squads de `/canvas/library` seeda a vitrine com `useLibrarySquads()`, que busca `GET /squad/catalog/library-squads`. Sem backend no ar a aba fica vazia ou em erro, e a demo depende de subir a API só para mostrar dois cards. O protótipo `aira-demo-febraban` já exporta esses mesmos dois times para `squad-screen-data.json`, com membros idênticos aos manifestos do corpus. Esta feature troca a fonte da aba para esse JSON.

## Goals

- [ ] A aba Squads monta a vitrine a partir do JSON, sem nenhuma requisição a `/squad/catalog/library-squads`.
- [ ] Os cards de time resolvem lead e membros sem depender do que a API de perfis devolver.
- [ ] A troca é um seam de uma linha em `LibraryView.tsx`, revertível sem tocar em mais nada.

## Out of Scope

| Feature | Reason |
| ------- | ------ |
| Remover ou alterar `useLibrarySquads` e sua suíte | O hook segue em uso por `LibraryViewLegacy`. Substituir a implementação apagaria 5 testes de fetch/dedup que cobrem comportamento ainda vivo. |
| Aba Perfis, Conhecimento e Sessões | O pedido é a aba Squads. Perfis lê `profilesForDisplay`, um memo separado. |
| Triagem e Canvas | Consomem `useSquadCatalog`/`listSquads`, outro caminho. O `engineSlug` que executa sessão não vem daqui. |
| Backend (`catalog_squads.py`, corpus, ingest) | A troca é de fonte no front. O endpoint continua existindo e servindo. |
| Regenerar o JSON com o catálogo completo | O usuário escolheu manter o recorte de 2 times, que é exatamente o que o corpus ativo serve. |
| Flag de ambiente para alternar JSON × API | Não foi pedido. O isolamento aqui é a branch, não uma flag. |

---

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --------------------- | -------------- | --------- | ---------- |
| Papel do JSON | Substituir o corpus como fonte da aba Squads | Decisão do usuário, tomada com o downside na mesa | y |
| Branch | Worktree novo em `feat/squads-do-json`, a partir de `develop` | Decisão do usuário foi "worktree a partir de main"; `main` não existe neste repo, e `develop` é a base do gitflow (`homolog` é a de release) | y |
| Recorte | Os 2 times do JSON, sem regenerar | Decisão do usuário. Confirmado depois que `crew_data/squads/` tem exatamente esses 2 manifestos | y |
| Onde fica o seam | Trocar a chamada em `LibraryView.tsx:175`, não a implementação do hook | Preserva `useLibrarySquads` e seus 5 testes; a reversão é trocar um import de volta | n |
| Como satisfazer `LibrarySquad` | O adapter acrescenta `engineSlug` e `recipe`, ausentes no JSON | `LibrarySquad extends ExpertSquad` exige os dois. Valores lidos de `crew_data/squads/*.yaml`, não inventados: `squad-opportunity-committee` → slug `opportunity-committee` / receita `opportunity-committee`; `squad-impact-simulation` → slug `simulacao-de-impactos` / receita `crisis-committee` | n |
| Time do JSON sem slug conhecido | Cai com `engineSlug` e `recipe` vazios | A aba Squads não lê nenhum dos dois campos; inventar um slug faria a Triagem executar a receita errada se alguém passasse a ler daqui | n |
| O que vai em `orchestrators` | Os 10 experts do JSON | O pool de `squadExpertPool` é a união de seed + perfis + orchestrators, e `leadId: "facilitador"` não existe nas outras duas coleções. Sem isso o lead some do card EM SILÊNCIO (`experts.find` devolve `undefined`) | n |
| Efeito colateral aceito em `squadExpertPool` | Expert do JSON vence o homônimo do corpus dentro da aba Squads | `LibraryView.tsx:327` faz o último `set` vencer. É coerente com "a aba Squads vem do JSON"; a aba Perfis não é afetada porque lê `profilesForDisplay` | n |
| `loading` e `error` do adapter | Sempre `false` e `null` | O JSON é síncrono. Os ramos de erro e carregando da aba (`LibraryView.tsx`) simplesmente não disparam | n |
| Onde o JSON fica | `apps/web/src/mocks/squad-screen-data.json` | Espelha o lugar que o arquivo ocupa no protótipo e fica junto dos demais mocks do app | n |

**Open questions:** none - all resolved or logged above.

---

## User Stories

### P1: A vitrine de Squads vem do JSON ⭐ MVP

**User Story**: As a quem demonstra a plataforma, I want a aba Squads montada a partir de um JSON local so that a vitrine apareça mesmo sem o backend no ar.

**Why P1**: É o pedido inteiro. Sem isso não há entrega.

**Acceptance Criteria**:

1. The adapter SHALL expor o mesmo contrato de `LibrarySquads`: os campos `squads`, `orchestrators`, `loading` e `error`.
2. WHEN a aba Squads monta THEN the adapter SHALL devolver `loading` igual a `false` e `error` igual a `null`.
3. The adapter SHALL devolver os times do JSON na ordem do arquivo, com os ids `squad-opportunity-committee` e `squad-impact-simulation`.
4. The adapter SHALL acrescentar a cada time o `engineSlug` e a `recipe` correspondentes: `opportunity-committee`/`opportunity-committee` e `simulacao-de-impactos`/`crisis-committee`.
5. IF um time do JSON não tem slug conhecido THEN the adapter SHALL devolvê-lo com `engineSlug` e `recipe` iguais a string vazia, sem descartar o time.
6. The adapter SHALL devolver em `orchestrators` os 10 experts do JSON, preservando `id`, `name` e `skills`.
7. WHEN a aba Squads monta THEN the adapter SHALL NOT disparar requisição para `/squad/catalog/library-squads`.
8. The adapter SHALL preservar de cada time os campos `name`, `mission`, `leadId`, `leadTitle`, `members` e `keywords` exatamente como estão no JSON.

**Independent Test**: abrir `/canvas/library/squads` com o backend desligado e ver os dois cards com lead e membros.

---

### P1: Os cards resolvem lead e membros ⭐ MVP

**User Story**: As a usuário da biblioteca, I want cada card de time mostrando o lead e os membros so that a vitrine não apareça com cards vazios.

**Why P1**: Um card sem membro é a falha silenciosa que o comentário de `squadExpertPool` já documenta. Entregar a lista sem isso seria entregar a tela quebrada.

**Acceptance Criteria**:

1. The pool de experts da aba Squads SHALL conter um expert cujo `id` é igual ao `leadId` de cada time devolvido pelo adapter.
2. The pool de experts da aba Squads SHALL conter um expert para cada `expertId` citado em `members` dos times devolvidos.
3. WHEN o JSON e o corpus têm experts de mesmo `id` THEN the pool SHALL usar o do JSON dentro da aba Squads.

**Independent Test**: renderizar a aba e conferir que nenhum `members.expertId` fica sem expert correspondente.

---

### ~~P1: O lead sai de `members`, como no corpus~~ — SUPERADA

> **Superada em 2026-08-24 pela história abaixo.** Implementada em `7d1492a3` e revertida em seguida: a decisão de alinhar a contagem ao manifesto foi trocada pela de contar o facilitador como membro. SQJSON-14..20 ficam registrados como `Superseded` — o comportamento que descrevem não é mais o desejado.

**User Story**: As a quem compara a vitrine com o manifesto, I want o lead fora da lista de membros so that a contagem do card bata com o corpus.

**Why P1**: O card imprime `members.length`. Com o lead dentro, a aba dizia 7 onde o manifesto declara 6 — divergência visível entre plataforma e corpus.

**Acceptance Criteria**:

1. The adapter SHALL remover de `members` o membro cujo `expertId` é igual ao `leadId` do JSON, devolvendo 6 membros para cada um dos dois times.
2. The adapter SHALL preservar os demais membros na ordem original, com os mesmos `skillIds`.
3. The adapter SHALL trocar o `leadId` de cada time por um id sintético no formato `orch:<engineSlug>`, espelhando `catalog_squads.orchestrator_id`.
4. IF o time não tem `engineSlug` conhecido THEN the adapter SHALL montar o id sintético a partir do id do time, no formato `orch:<id do time>`.
5. The adapter SHALL publicar cada lead sintético em `orchestrators` com o `leadTitle` do time como `name` e com as habilidades que o JSON escopa para o lead naquele time, na ordem do catálogo do expert.
6. WHEN a aba calcula o entregável final de um time THEN the resultado SHALL ser a primeira habilidade escopada do lead: `readout-opportunity-committee` no Comitê de Oportunidades e `readout-crisis-committee` na Simulação de Impactos.
7. IF um time do JSON não declara membro algum com o `expertId` do lead THEN the adapter SHALL devolver `members` inalterado.

**Independent Test**: abrir a aba e ver "6 membros" nos dois cards, com o lead ainda no topo da pilha de avatares.

---

### P1: O lead aparece no detalhe do time ⭐ MVP

**User Story**: As a usuário da biblioteca, I want ver o lead na grade de Experts do detalhe so that o time não apareça sem quem o conduz.

**Why P1**: `SquadDetail` renderiza só `squad.members`. Com o lead fora dessa lista ele não tem card nenhum — some ao abrir o time. O caminho do corpus tem o mesmo buraco desde sempre: `orch:<slug>` nunca esteve em `members`.

**Acceptance Criteria**:

1. WHEN o detalhe de um time é renderizado THEN the grade de Experts SHALL incluir um card do lead, na primeira posição.
2. The card do lead SHALL exibir o `leadTitle` do time no lugar do nome do expert.
3. IF o lead também consta em `members` THEN the grade SHALL renderizá-lo uma única vez, com as habilidades escopadas daquela entrada.
4. IF o `leadId` não resolve na lista de experts recebida THEN the grade SHALL renderizar apenas os membros, sem lançar.

**Independent Test**: abrir o Comitê de Oportunidades e ver 7 cards na grade — o Facilitador Estratégico primeiro, seguido dos 6 membros.

---

### P1: O facilitador conta como membro ⭐ MVP

**User Story**: As a quem apresenta a plataforma, I want o facilitador na lista de membros so that a vitrine mostre o time inteiro, quem conduz incluído.

**Why P1**: É a forma que o protótipo já entrega e a que o usuário quer ver na tela. O facilitador produz entregável (o readout do time), então contá-lo como membro descreve melhor quem trabalha no time do que a separação do manifesto.

**Acceptance Criteria**:

1. The adapter SHALL devolver `members` com as 7 entradas do JSON, o `leadId` entre elas, para cada um dos dois times.
2. The adapter SHALL manter o `leadId` do JSON, sem substituí-lo por id sintético.
3. The adapter SHALL NOT acrescentar leads sintéticos a `orchestrators`, que fica com os 10 experts do JSON.
4. WHEN a aba calcula o entregável final de um time THEN the resultado SHALL ser a primeira habilidade que o time escopa para o lead: `readout-opportunity-committee` no Comitê de Oportunidades e `readout-crisis-committee` na Simulação de Impactos.

**Independent Test**: abrir a aba e ver "7 membros" nos dois cards, com o facilitador na grade de Experts.

**Nota de divergência:** a contagem passa a ser 7 onde `crew_data/squads/*.yaml` declara 6 membros + `orchestrator`. É deliberado: a decisão do usuário é que o facilitador conta. Registrado aqui para quem comparar os dois lados não tratar como defeito.

---

## Edge Cases

- IF o JSON não tiver nenhum time THEN the adapter SHALL devolver `squads` como lista vazia e `error` igual a `null`, sem lançar.
- The adapter SHALL devolver a MESMA referência de array entre renders, para não re-executar os memos que o têm em deps.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| SQJSON-01 | P1: A vitrine vem do JSON | Execute | Verified |
| SQJSON-02 | P1: A vitrine vem do JSON | Execute | Verified |
| SQJSON-03 | P1: A vitrine vem do JSON | Execute | Verified |
| SQJSON-04 | P1: A vitrine vem do JSON | Execute | Verified |
| SQJSON-05 | P1: A vitrine vem do JSON | Execute | Verified |
| SQJSON-06 | P1: A vitrine vem do JSON | Execute | Verified |
| SQJSON-07 | P1: A vitrine vem do JSON | Execute | Verified (ressalva de camada) |
| SQJSON-08 | P1: A vitrine vem do JSON | Execute | Verified |
| SQJSON-09 | P1: Cards resolvem lead e membros | Execute | Verified |
| SQJSON-10 | P1: Cards resolvem lead e membros | Execute | Verified |
| SQJSON-11 | P1: Cards resolvem lead e membros | Execute | Verified (ressalva de camada) |
| SQJSON-12 | Edge cases | Execute | Verified |
| SQJSON-13 | Edge cases | Execute | Verified |
| SQJSON-14 | ~~P1: O lead sai de members~~ | Execute | Superseded |
| SQJSON-15 | ~~P1: O lead sai de members~~ | Execute | Superseded |
| SQJSON-16 | ~~P1: O lead sai de members~~ | Execute | Superseded |
| SQJSON-17 | ~~P1: O lead sai de members~~ | Execute | Superseded |
| SQJSON-18 | ~~P1: O lead sai de members~~ | Execute | Superseded |
| SQJSON-19 | ~~P1: O lead sai de members~~ | Execute | Superseded |
| SQJSON-20 | ~~P1: O lead sai de members~~ | Execute | Superseded |
| SQJSON-21 | P1: O lead aparece no detalhe | Execute | Verified |
| SQJSON-22 | P1: O lead aparece no detalhe | Execute | Verified |
| SQJSON-23 | P1: O lead aparece no detalhe | Execute | Verified |
| SQJSON-24 | P1: O lead aparece no detalhe | Execute | Verified |
| SQJSON-25 | P1: O facilitador conta como membro | Execute | Verified |
| SQJSON-26 | P1: O facilitador conta como membro | Execute | Verified |
| SQJSON-27 | P1: O facilitador conta como membro | Execute | Verified |
| SQJSON-28 | P1: O facilitador conta como membro | Execute | Verified |

**Mapa ID → critério:** SQJSON-01..08 = os 8 ACs da história 1, na ordem. SQJSON-09..11 = os 3 ACs da história 2, na ordem. SQJSON-12..13 = os 2 edge cases, na ordem. SQJSON-14..20 = os 7 ACs da história 3, na ordem. SQJSON-21..24 = os 4 ACs da história 4, na ordem. SQJSON-25..28 = os 4 ACs da história 5, na ordem; eles substituem SQJSON-14..20.

**Coverage:** 28 total, 21 ativos e mapeados, 7 superados (SQJSON-14..20), 0 sem mapa.

---

## Success Criteria

- [ ] A suíte de `apps/web` passa, incluindo os 5 testes de `use-library-squads` intocados.
- [ ] A aba Squads renderiza os 2 cards com lead e membros sem backend.
- [ ] Reverter é trocar um import em `LibraryView.tsx`.
