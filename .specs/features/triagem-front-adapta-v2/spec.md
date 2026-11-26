# Front consome a triagem v2 (guardrail), sem mudar o contrato interno

## Problem Statement

O front (`apps/web`) chama `POST /squad/triage/suggest` (v1), que faz a LLM eleger um
vencedor sozinha — o defeito que a spec `.specs/features/triage-suggest-v2-dispatcher/`
já corrigiu no backend com `POST /squad/triage/suggest/v2` (guardrail: 1 candidato →
`selected`, 2+ ou 0 → `options` para o usuário decidir). O front continua na v1.

Esta spec migra o front para a v2, com uma restrição explícita do usuário: **o retorno que
o restante do front consome continua sendo o mesmo da v1** (`Promise<SquadSuggestion[]>`).
A mudança de contrato de rede é absorvida inteiramente pelo cliente HTTP
(`lib/triage-suggest.ts`) — nenhum outro arquivo do front muda.

## Goals

- [ ] `suggestSquads()` chama `POST /squad/triage/suggest/v2` em vez da v1.
- [ ] A assinatura pública de `suggestSquads()` (`Promise<SquadSuggestion[]>`) não muda —
      `triage-agent.ts`, `use-triage-agent.ts` e `TriageView.tsx` continuam intocados.
- [ ] `{selected}` vira uma lista de 1 item; `{prompt, options}` (ambíguo OU catálogo
      inteiro) vira uma lista de N itens — mesma função de mapeamento para os dois casos.
- [ ] `limit`/`SUGGEST_LIMIT` saem do cliente (a v2 não aceita o campo).
- [ ] `suggestErrorMessage()` continua cobrindo os status reais da v2 (422/502/503/401/403/429).

## Out of Scope

| Item | Razão |
| --- | --- |
| Mudar `triage-agent.ts` (a máquina de estados) | D1 (`context.md`): o reducer já pré-seleciona `suggestions[0]` e já só troca dentro de `suggestions[]` — é exatamente o comportamento do guardrail. Nada a mudar. |
| Mudar `TriageView.tsx` (UI) | D1: "Alternar time" já cicla `suggestions[]`; serve para 2+ candidatos E para o catálogo inteiro sem distinção. |
| Tela nova para "escolha entre os candidatos" ou "catálogo inteiro" | D1/D2: ambos os casos já têm UI — é o botão de alternar existente. |
| Remover ou deprecar `POST /squad/triage/suggest` (v1) no backend | D5: decisão separada; o front para de chamar, mas a rota continua existindo. |
| Mudar `suggestErrorMessage()` | Os status HTTP (422/502/503/401/403/429) são os mesmos da v1 — nenhum caso novo a mapear. |
| Rodar a copy nova (`rationale` do caso `selected`) pela skill `aira-ux-writing` | D3: texto não é renderizado hoje em nenhuma tela; decisão de baixo risco, registrada e pronta para revisão se ganhar tela depois. |

---

## User Stories

### P1: `suggestSquads()` fala com a v2 e devolve o formato de sempre ⭐ MVP

**User Story**: Como o restante do front (a máquina de triagem e a tela), quero continuar
recebendo `SquadSuggestion[]` de `suggestSquads()`, para não precisar saber que o backend
mudou de decisão (ranking → guardrail).

**Why P1**: é a migração inteira — sem isso, nada do resto da spec existe.

**Acceptance Criteria**:

1. WHEN `suggestSquads(challenge, token)` é chamado THEN o cliente SHALL fazer
   `POST /squad/triage/suggest/v2` com corpo `{challenge}` (sem `limit`) e o mesmo Bearer
   de hoje.
2. WHEN a resposta é `{"selected": {squadId, engineSlug, name}}` THEN `suggestSquads` SHALL
   resolver para `[{squadId, engineSlug, name, rationale: "Único time identificado para
   esse desafio."}]` — lista de exatamente 1 item.
3. WHEN a resposta é `{"prompt", "options": [...]}` (2+ candidatos OU catálogo inteiro)
   THEN `suggestSquads` SHALL resolver para `options.map(o => ({squadId: o.squadId,
   engineSlug: o.engineSlug, name: o.name, rationale: o.reason}))`, **preservando a ordem**
   de `options`.
4. WHEN a resposta HTTP não é 200 THEN `suggestSquads` SHALL propagar o `ApiError` com o
   `status` original (mesmo comportamento de hoje) — `suggestErrorMessage` decide o texto.
5. WHEN a resposta 200 não tem `selected` nem `options` (contrato quebrado/versão
   divergente) THEN `suggestSquads` SHALL resolver para `[]` — o mesmo "sem sugestão" que a
   máquina de estados já trata como erro de triagem, sem lançar exceção não tratada.

**Independent Test**: `triage-suggest.test.ts` reescrito com fetch mockado nos três shapes
+ HTTP não-200 + corpo malformado. Sem rede, sem backend.

---

### P1: Remoção de `limit`/`SUGGEST_LIMIT` ⭐ MVP

**User Story**: Como mantenedor, quero que o cliente não carregue um parâmetro que o
backend não aceita mais, para não ter um campo morto nem um 422 por engano.

**Why P1**: a v2 usa `extra="forbid"` — mandar `limit` quebraria a chamada com 422.

**Acceptance Criteria**:

1. WHEN o corpo da requisição é montado THEN ele SHALL conter só `{challenge}`.
2. WHEN o módulo é lido THEN `SUGGEST_LIMIT` SHALL não existir mais (export removido, não
   apenas parado de usar).

**Independent Test**: teste de contrato confere `JSON.parse(init.body)` igual a
`{challenge: "..."}`; `tsc`/build falha se algo ainda importar `SUGGEST_LIMIT`.

---

### P2: Comentários e docstrings do módulo refletem o guardrail, não o ranking

**User Story**: Como próximo desenvolvedor a mexer aqui, quero que o comentário do arquivo
diga o que o código faz agora — decide por guardrail, não ranqueia.

**Why P2**: o arquivo hoje documenta "a ORDEM é o ranking" e "o backend escolhe os mais
aderentes" — descreve a v1. Deixar como está engana quem ler depois desta migração.

**Acceptance Criteria**:

1. WHEN o docstring do módulo é lido THEN ele SHALL descrever a origem do array como
   "1 escolhido automaticamente" ou "candidatos/catálogo para o usuário escolher", não como
   ranking da LLM.

---

## Edge Cases

- WHEN `options` vem vazio (`[]`) apesar do backend nunca devolver isso hoje (T1 do backend
  garante catálogo não-vazio antes do guardrail) THEN o front SHALL resolver para `[]` —
  mesmo tratamento do item 5 acima; não é caso a suprimir com um fallback fabricado.
- WHEN `selected.name`/`options[].name` vêm string vazia (o backend permite fallback para
  `""` quando nem hub nem corpus têm nome) THEN o front SHALL exibir a string vazia como
  veio — não é este cliente que inventa rótulo.
- WHEN o token é `null` (usuário sem sessão ainda) THEN o comportamento SHALL ser idêntico
  ao de hoje (a v1 já aceita `token: string | null = null`).

---

## Requirement Traceability

| ID | Story | Fase | Status |
| --- | --- | --- | --- |
| TRIAGEFE-01 | P1: POST para `/triage/suggest/v2`, corpo sem `limit` | Tasks | Pending |
| TRIAGEFE-02 | P1: `selected` → lista de 1, rationale sintetizado | Tasks | Pending |
| TRIAGEFE-03 | P1: `options` → lista de N, ordem preservada, `reason`→`rationale` | Tasks | Pending |
| TRIAGEFE-04 | P1: erro HTTP propagado com o mesmo `status` | Tasks | Pending |
| TRIAGEFE-05 | P1: shape inesperado → `[]`, sem exceção não tratada | Tasks | Pending |
| TRIAGEFE-06 | P1: `SUGGEST_LIMIT` removido (export e uso) | Tasks | Pending |
| TRIAGEFE-07 | P2: docstring do módulo atualizado | Tasks | Pending |

**Coverage**: 7 requisitos, 0 órfãos — mapeamento para tasks pendente (fase Tasks).

---

## Success Criteria

- [ ] `triage-agent.ts`, `TriageView.tsx`, `use-triage-agent.ts`: **zero linhas alteradas**
      (`git diff --stat` confirma).
- [ ] `pnpm --filter web test` verde, incluindo o `triage-suggest.test.ts` reescrito.
- [ ] `pnpm --filter web typecheck` verde (apps/web não tem strictNullChecks — não confiar
      só nisso, mas não pode quebrar).
- [ ] Nenhum arquivo do front importa `SUGGEST_LIMIT` depois da migração.
- [ ] Teste manual (UAT leve): desafio com 1 squad claro → card único, sem botão "Alternar
      time"; desafio ambíguo → botão aparece e cicla; desafio fora do domínio de todos os
      squads → botão aparece e cicla o catálogo inteiro (comportamento novo, verificar que
      não quebra a UI existente).
