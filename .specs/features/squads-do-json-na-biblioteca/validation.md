# Squads da biblioteca a partir do JSON — Validation

**Date**: 2026-08-24
**Spec**: `.specs/features/squads-do-json-na-biblioteca/spec.md`
**Diff range**: `develop..2e95204c` (10 commits, branch `feat/squads-do-json`)
**Verifier**: passe standalone de `validate.md`. **Autor = verificador** — este ambiente proíbe despachar sub-agente sem pedido explícito. A separação author ≠ verifier do skill não foi obtida; é a limitação principal deste relatório.

---

## Task Completion

| Task | Status | Notes |
| ---- | ------ | ----- |
| T1 — JSON + spec | ✅ Done | `e1568eca` |
| T2 — adapter + suíte | ✅ Done | `2424192a` |
| T3 — troca do call site | ✅ Done | `e56b2396` |
| Fix 1 — auto-consistência do JSON | ✅ Done | `23d2f656`, veio da validação |
| T4 — lead fora de `members` | ✅ Done | `7d1492a3`, veio de achado do usuário; spec amendada (SQJSON-06, 08, 14..20) |
| T5 — lead visível no detalhe + skills escopadas | ✅ Done | `6cc79b5a`, veio de achado do usuário; spec amendada (SQJSON-18, 19, 21..24) |
| Fix 2 — posição e escopo do lead | ✅ Done | `4b8a7feb`, veio do sensor (P6 e P7 sobreviveram) |
| T6 — facilitador volta a contar como membro | ✅ Done | `2e95204c`, decisão de produto trocada; SQJSON-14..20 viram `Superseded`, SQJSON-25..28 entram |

---

## Spec-Anchored Acceptance Criteria

Evidência em `apps/web/src/features/aira-squad/lib/json-library-squads.test.ts` salvo onde indicado.

| Req | Critério | Outcome definido na spec | `file:line` + asserção | Result |
| --- | -------- | ------------------------ | ---------------------- | ------ |
| SQJSON-01 | contrato `LibrarySquads` | as 4 chaves | `:25` — `expect(Object.keys(useJsonLibrarySquads()).sort()).toEqual(["error","loading","orchestrators","squads"])` | ✅ PASS |
| SQJSON-02 | `loading` false, `error` null | false / null | `:35-36` — `expect(loading).toBe(false)`; `expect(error).toBeNull()` | ✅ PASS |
| SQJSON-03 | times na ordem do arquivo | os 2 ids | `:40` — `expect(...squads.map(s=>s.id)).toEqual(["squad-opportunity-committee","squad-impact-simulation"])` | ✅ PASS |
| SQJSON-04 | engineSlug e recipe | `opportunity-committee`/`opportunity-committee` e `simulacao-de-impactos`/`crisis-committee` | `:48` e `:52` — dois `toMatchObject` com os valores exatos | ✅ PASS |
| SQJSON-05 | slug desconhecido → strings vazias, sem descartar | `""` / `""` | `:101-103` — `expect(squad.id).toBe("squad-que-nao-existe")`; `expect(squad.engineSlug).toBe("")`; `expect(squad.recipe).toBe("")` | ✅ PASS |
| SQJSON-06 | 10 experts do JSON, sem lead sintético | 10 | `:61-66` — `toHaveLength(10)`; `toEqual(squadScreenData.experts)`; `toContain("facilitador")`; `not.toContain("orch:opportunity-committee")` | ✅ PASS |
| SQJSON-07 | sem requisição ao endpoint | `fetch` não chamado | `:82` — `expect(fetchSpy).not.toHaveBeenCalled()` | ⚠️ PASS na camada do adapter; a integração (a TELA usar o adapter) é coberta só incidentalmente — ver Sensor M6 |
| SQJSON-08 | campos preservados do JSON | igualdade campo a campo | `:74-79` — seis asserções (`name`, `mission`, `leadId`, `leadTitle`, `members`, `keywords`) | ✅ PASS |
| SQJSON-09 | pool contém o lead de cada time | `leadId` resolvível | `:105` (bloco novo) — `for (const squad of squads) expect(ids).toContain(squad.leadId)` | ✅ PASS |
| SQJSON-10 | pool contém cada membro | todo `expertId` resolvível | `:114` (bloco novo) — `for (const expertId of membros) expect(ids).toContain(expertId)` | ✅ PASS |
| SQJSON-11 | expert do JSON vence homônimo do corpus | último `set` vence | `LibraryView.tsx:327` põe `orchestrators` por último; a lógica de união é fixada em `LibraryView.test.tsx:968` — `expect(pool).toEqual(["expert-do-seed","agente-do-corpus","orch:innovation-crew-v3"])` | ⚠️ Coberto por fixture, não pelo JSON real |
| SQJSON-12 | JSON vazio → lista vazia, sem lançar | `[]` / `null` | `:111-112` (deslocado) — `expect(comMock().squads).toEqual([])`; `expect(comMock().error).toBeNull()` | ✅ PASS |
| SQJSON-13 | mesma referência entre chamadas | identidade estável | `:88-89` — `expect(segunda.squads).toBe(primeira.squads)` | ✅ PASS |
| SQJSON-14 | — | — | — | ⛔ Superseded por SQJSON-25..28 |
| SQJSON-15 | — | — | — | ⛔ Superseded por SQJSON-25..28 |
| SQJSON-16 | — | — | — | ⛔ Superseded por SQJSON-25..28 |
| SQJSON-17 | — | — | — | ⛔ Superseded por SQJSON-25..28 |
| SQJSON-18 | — | — | — | ⛔ Superseded por SQJSON-25..28 |
| SQJSON-19 | — | — | — | ⛔ Superseded por SQJSON-25..28 |
| SQJSON-20 | — | — | — | ⛔ Superseded por SQJSON-25..28 |
| SQJSON-21 | lead na 1ª posição da grade | ordem exata | `SquadsExplorer.test.tsx:116` — `expect(tituloDosCards()).toEqual(["Research lead","Pesquisadora","Estrategista"])` | ✅ PASS |
| SQJSON-22 | card do lead exibe o `leadTitle` | "Research lead" no lugar do nome | mesma asserção `:116` (o título substitui "Coordenação") | ✅ PASS |
| SQJSON-23 | lead que é membro: card único, skills escopadas | 2 cards; escopo respeitado | `:122` — `toEqual(["Research lead","Estrategista"])`; `:148` — `expect(iconesComEscopo([])).toBeLessThan(iconesComEscopo(["e1-s1","e1-s2"]))` | ✅ PASS |
| SQJSON-24 | `leadId` que não resolve → só membros, sem lançar | 2 membros, sem lead | `:133-135` — `getByText("Pesquisadora")`, `getByText("Estrategista")`, `queryByText("Research lead")).not.toBeInTheDocument()` | ✅ PASS |
| SQJSON-25 | `members` com as 7 entradas, `leadId` entre elas | 7 | `json-library-squads.test.ts:112-113` — `expect(squad.members).toHaveLength(7)`; `toContain(squad.leadId)` | ✅ PASS |
| SQJSON-26 | `leadId` do JSON preservado | `facilitador` | `:118` — `expect(squad.leadId).toBe("facilitador")` | ✅ PASS |
| SQJSON-27 | sem leads sintéticos em `orchestrators` | 10 | `:66` — `not.toContain("orch:opportunity-committee")` | ✅ PASS |
| SQJSON-28 | entregável = 1ª habilidade escopada do lead | `readout-opportunity-committee` / `readout-crisis-committee` | `:132-133` — duas asserções `expect(final(id)).toBe(...)` | ✅ PASS |

**Status**: 19/21 ACs ativos com asserção direta batendo no valor da spec; 2 com ressalva de camada (SQJSON-07, SQJSON-11). SQJSON-14..20 superados e sem cobertura por decisão.

---

## Discrimination Sensor

Worktree git temporário a partir de `HEAD`, nunca `git stash`. Porcelain do worktree de trabalho conferido antes e depois: idêntico.

| # | File:line | Mutação | Killed? |
| - | --------- | ------- | ------- |
| M1 | `lib/json-library-squads.ts:33` | `recipe` do impact-simulation → `opportunity-committee` | ✅ Killed |
| M2 | `lib/json-library-squads.ts:42` | remove o fallback `?? NO_ENGINE` | ✅ Killed |
| M3 | `lib/json-library-squads.ts:50` | `ORCHESTRATORS` → `[]` | ✅ Killed |
| M4 | `lib/json-library-squads.ts:57` | devolve cópia nova a cada chamada | ✅ Killed |
| M5 | `lib/json-library-squads.ts:57` | `loading` nasce `true` | ✅ Killed |
| M6 | `LibraryView.tsx:29,175` | volta a chamar `useLibrarySquads` | ⚠️ Killed **por motivo incidental** |
| M7 | `mocks/squad-screen-data.json` | `leadId` do 1º time → `fantasma` | ✅ Killed (depois do fix `23d2f656`; antes dele sobrevivia) |

**Sensor depth**: lightweight (7 mutações)
**Result**: 7/7 killed, com uma ressalva em M6 — PASS ✅ com nota

### Segunda rodada — o código do T4 (lead fora de `members`)

| # | Mutação em `lib/json-library-squads.ts` | Killed? |
| - | -------------------------------------- | ------- |
| N1 | não filtra o lead de `members` (volta ao 7) | ✅ Killed (2) |
| N2 | filtro invertido: guarda só o lead | ✅ Killed (3) |
| N3 | `leadId` continua o do JSON | ✅ Killed (3) |
| N4 | lead sintético herda as skills do facilitador | ✅ Killed (2) |
| N5 | `name` do lead sintético vira o do expert modelo | ✅ Killed (1) |
| N6 | id sintético sem o prefixo `orch:` | ✅ Killed (4) |
| N7 | fallback do id ignora o `squadId` | ✅ Killed (1) |
| N8 | `orchestrators` sem os leads sintéticos | ✅ Killed (3) |

**Result**: 8/8 killed — PASS ✅. N4 é o mutante que importa: ele reintroduz o entregável errado (`readout-ideation` nos dois times).

### Terceira rodada — o código do T5 (lead no detalhe + skills escopadas)

| # | Mutação | Killed? |
| - | ------- | ------- |
| P1 | lead sintético volta a sair sem habilidade | ✅ Killed (2) |
| P2 | lead herda TODAS as skills, sem recorte | ✅ Killed (2) |
| P3 | recorte inverte a ordem do catálogo | ✅ Killed (2) |
| P4 | `SquadDetail` volta a renderizar só `members` | ✅ Killed (1) |
| P5 | lead duplicado (não filtra dos membros) | ✅ Killed (2) |
| P6 | lead vai para o FIM da grade | ❌ **Sobreviveu** → fix `4b8a7feb` → ✅ Killed |
| P7 | lead que já é membro perde as habilidades escopadas | ❌ **Sobreviveu** → fix `4b8a7feb` → ✅ Killed |

**Result**: 7/7 killed após o fix — PASS ✅

### Quarta rodada — o T6 (facilitador de volta como membro)

| # | Mutação em `lib/json-library-squads.ts` | Killed? |
| - | -------------------------------------- | ------- |
| Q1 | volta a filtrar o lead de `members` (6) | ✅ Killed (3) |
| Q2 | `leadId` trocado por id sintético | ✅ Killed (5) |
| Q3 | `orchestrators` ganha um sintético a mais | ✅ Killed (1) |

**Result**: 3/3 killed — PASS ✅. As três mutações reintroduzem exatamente o comportamento revertido, e a suíte as barra.

**O que P6 e P7 revelaram:** os três testes de renderização do lead só verificavam **presença**. `SQJSON-21` fala em "primeira posição" e `SQJSON-23` em "habilidades escopadas daquela entrada", e nenhum dos dois estava sendo medido. O fix fixa a ordem por `[data-slot="card-title"]` (escopado na seção "Experts", porque o card do entregável final também é um `card-title`) e mede o escopo por comparação relativa entre dois renders, para não hardcodar quantos ícones o card tem de chrome.

**A ressalva de M6:** reverter a tela para o hook do corpus derruba a suíte, mas porque o import real puxa `@/lib/api` → `api-mocks` e o ARQUIVO de teste falha ao carregar ("Tests: no tests"), não porque alguma asserção detecte que a fonte mudou. O gate para a regressão, então ela não passa despercebida; mas nenhum teste afirma positivamente que a aba renderiza os dados do JSON. Um Verifier independente deveria reexaminar isto.

**O que M7 revelou:** nada verificava que o `leadId` e os `expertId` de `members` existem entre os experts do próprio JSON. Regenerar o arquivo com um membro de fora esvaziaria o card sem erro — exatamente o bug silencioso que `LibraryView.test.tsx:968` guarda do outro lado da fronteira. Fechado em `23d2f656`.

---

## Code Quality

| Princípio | Status |
| --------- | ------ |
| Código mínimo | ✅ — 57 linhas de adapter, 1 linha trocada na tela |
| Mudanças cirúrgicas | ✅ — 6 arquivos, nenhum fora da feature |
| Sem scope creep | ✅ — backend, Triagem, Canvas e as outras abas intocados |
| Casa com os padrões do repo | ✅ — arrays congelados no módulo espelham `NO_SQUADS`/`NO_ORCHESTRATORS` de `use-library-squads.ts`; mock na fronteira do módulo como as suítes irmãs |
| Asserções batem com o outcome da spec | ✅ — valores exatos |
| Todo teste mapeia para um requisito | ✅ — os 12 testes cobrem SQJSON-01..10, 12, 13 |
| Integridade de teste | ✅ — **nenhuma asserção alterada, nenhum teste apagado ou pulado**. `LibraryView.test.tsx` só teve o dobro repontado de `use-library-squads` para `json-library-squads`; a contagem do arquivo segue 51 |
| `useLibrarySquads` e seus 5 testes | ✅ Intocados — `LibraryViewLegacy` ainda os usa |

---

## Edge Cases

- [x] SQJSON-12 — JSON sem time: `:111`.
- [x] SQJSON-13 — referência estável entre renders: `:88`.

---

## Gate Check

- **Comando**: `npx vitest run` em `apps/web`
- **Resultado**: **3173 passed, 2 failed** (269 arquivos, 1 falhou)
- **Antes da feature**: 3164 passed, 2 failed
- **Delta**: **+19 testes** sobre `develop` (eram +23; 6 saíram com os ACs superados e 2 entraram), e as MESMAS 2 falhas antes e depois
- **As 2 falhas são pré-existentes de `develop`, fora da minha superfície de diff**: `SquadSessionCard.test.tsx` exige o subtítulo da receita na tela, e `SquadSessionsActivity.tsx:342` está com essa linha **comentada**. Meu diff (6 arquivos) não toca nada de sessão. Não corrigido: fora do escopo desta feature.
- **Typecheck**: `npx tsc --noEmit` → limpo (exit 0).
- **Lint**: não executado.

---

## Requirement Traceability Update

| Requisito | Anterior | Novo |
| --------- | -------- | ---- |
| SQJSON-01..06, 08..10, 12, 13, 21..28 | Pending | ✅ Verified |
| SQJSON-14..20 | Verified | ⛔ Superseded |
| SQJSON-07 | Pending | ⚠️ Verified na camada do adapter |
| SQJSON-11 | Pending | ⚠️ Verified por fixture |

---

## Summary

**Overall**: ✅ Ready, com três ressalvas.

**Spec-anchored check**: 19/21 ACs ativos com asserção direta; 2 com ressalva de camada.
**Sensor**: 25/25 killed em quatro rodadas (3 sobreviventes achados e corrigidos; 1 kill incidental).
**Gate**: 3173 passed, +19, mesmas 2 falhas pré-existentes de `develop`.

**O que funciona**: a aba Squads de `/canvas/library/squads` monta os 2 times a partir de `src/mocks/squad-screen-data.json`, sem tocar `/squad/catalog/library-squads`. Cada card mostra **7 membros**, com o facilitador entre eles, e ele aparece na frente da grade do detalhe (o conserto do `SquadDetail` reusa a entrada de `members` e só a promove). O entregável final é o readout do time em cada caso. `engineSlug` e `recipe` saem de `crew_data/squads/*.yaml`, não de palpite.

**Divergência deliberada**: 7 membros aqui contra 6 + `orchestrator` em `crew_data/squads/*.yaml`. Decisão do usuário, registrada na spec (história SQJSON-25..28). Quem comparar os dois lados não deve tratar como defeito.

**Testes removidos**: 6, todos cobrindo SQJSON-14..20, que a decisão do usuário superou. Nenhuma asserção foi enfraquecida para fazer a suíte passar; o comportamento que eles fixavam deixou de ser o desejado.

**Ressalvas**:
1. **Autor = verificador** — sem a independência que o skill exige.
2. **Nenhum teste renderiza a tela com o adapter real.** M6 morre por cascata de import, não por asserção. A verificação visual em `/canvas/library/squads` continua sendo manual e NÃO foi feita — não subi o dev server para não disputar porta com os túneis da demo.
3. **2 falhas pré-existentes** na suíte, de `develop`, intocadas.

**Next steps**: abrir a tela e conferir os 2 cards; decidir sobre um Verifier independente.
