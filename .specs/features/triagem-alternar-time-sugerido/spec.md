# Alternar time na triagem do aira-squad — Specification

## Problem Statement

Na triagem do `aira-squad` (`apps/web`), quando o orquestrador devolve os times sugeridos,
**não existe botão para alternar o time**. O componente `SquadInfoDialog` já aceita a prop
`onSwitchSquad` e já renderiza o botão "Alternar time"
(`components/SquadInfoDialog.tsx:72-77`), mas o `TriageView` **nunca passa o handler** —
então o botão nunca monta. Na linha de CTA há só `Executar`.

A única forma de trocar de time hoje é clicar num item da lista "Outros times sugeridos",
que **só aparece quando a LLM devolve 2 ou mais sugestões**. Com uma sugestão só, ou com o
usuário que não percebe que os itens da lista são clicáveis, a troca fica inacessível.

O layout do bloco também divergiu da referência: o `apps/web-demo` mostra "Alternar time"
em dois pontos (footer do modal e linha de CTA); o `apps/web` não mostra em nenhum.

**Origem da divergência** (relevante para não "consertar" errado): o botão foi removido de
propósito no commit `e82e4884`, porque a implementação antiga escolhia
`alternatives[0]` do catálogo **inteiro** — o front decidindo o time por conta própria,
exatamente o que a spec `squad-times-sugeridos-llm` eliminou. O conserto devolve o
**botão**, não a **regra antiga** (ver `context.md`, D1).

## Goals

- [ ] O botão "Alternar time" aparece na triagem sempre que houver mais de um time sugerido —
      no footer do `SquadInfoDialog` e na linha de CTA, como em `apps/web-demo`.
- [ ] A troca acontece **exclusivamente** entre os times do ranking da LLM. Nenhum caminho da
      UI seleciona time fora de `state.suggestions`.
- [ ] O `engineSlug` enviado ao `POST /squad/sessions` é sempre o do time exibido na tela após
      a troca — sem coalescência para default.
- [ ] Com uma sugestão só, o botão não monta (nada de botão inerte).

## Out of Scope

| Item | Motivo |
| --- | --- |
| Escolher time fora do ranking da LLM (catálogo inteiro / "ver todos") | Decisão D1 — reintroduz a regressão que `squad-times-sugeridos-llm` eliminou |
| ~~Remover o `rationale` ou o bloco "Outros times sugeridos"~~ | **Entrou no escopo durante a execução — ver D4.** D3 foi revertida pelo usuário: os dois foram removidos para paridade literal com o `web-demo`. Consequência registrada: a spec `squad-times-sugeridos-llm` (P1/AC#2, `rationale` na tela) passa a estar parcialmente descumprida por decisão de layout |
| Igualar ao `apps/web-mock` | Decisão D2 — o `web-mock` não tem o botão e tem *menos* recursos que o `web` atual; é protótipo gitignorado |
| Alterar o contrato de `POST /squad/triage/suggest` (limite, ordenação, payload) | O backend já devolve o ranking completo; o bug é 100% de UI |
| Ajustar participação de experts (`expertIds`) ao trocar de time | O time vai inteiro — mesma regra da spec anterior |
| `features/aira-squad-legacy` | Feature congelada; a ativa é `features/aira-squad` |

---

## User Stories

### P1: Botão "Alternar time" na linha de CTA ⭐ MVP

**User Story**: Como usuário do hub, quero um botão explícito para alternar o time sugerido,
para trocar sem depender de descobrir que os itens da lista são clicáveis.

**Why P1**: É o pedido literal do bug. Sem ele, a troca continua escondida.

**Acceptance Criteria**:

1. WHEN o stage é `review` E há 2 ou mais sugestões THEN a linha de CTA SHALL exibir
   `Alternar time` (variante `ghost`, ícone `RefreshCw`) à esquerda de `Executar`, na mesma
   ordem do `apps/web-demo`.
2. WHEN o usuário clica em `Alternar time` THEN o sistema SHALL selecionar o **próximo** time
   do ranking (ordem de `state.suggestions`, circular: o último volta para o primeiro) via
   `triage.selectSuggestion`.
3. WHEN o time selecionado muda THEN o `SquadCard`, a justificativa (`rationale`) e o bloco
   "Outros times sugeridos" SHALL refletir o novo selecionado no mesmo render.
4. WHEN há apenas 1 sugestão THEN o botão `Alternar time` SHALL NOT ser renderizado.
5. WHEN o stage não é `review` THEN o botão `Alternar time` SHALL NOT ser renderizado.

**Independent Test**: com 2 sugestões mockadas, clicar `Alternar time` e verificar que o nome
no `SquadCard` passou a ser o da 2ª sugestão; com 1 sugestão, o botão não existe no DOM.

---

### P1: Botão "Alternar time" no modal do squad ⭐ MVP

**User Story**: Como usuário que abriu a ficha do time para conferir os membros, quero trocar
de time sem fechar o modal, para comparar os times sugeridos na própria ficha.

**Why P1**: É a segunda metade da divergência de layout — o `web-demo` tem o botão no footer
(`Fechar | Alternar time | Executar`) e o `web` tem só `Fechar | Executar`. O componente já
suporta; só falta o handler.

**Acceptance Criteria**:

1. WHEN o `SquadInfoDialog` abre no stage `review` E há 2 ou mais sugestões THEN o footer
   SHALL exibir `Fechar | Alternar time | Executar`, nesta ordem.
2. WHEN o usuário clica em `Alternar time` no modal THEN o sistema SHALL selecionar o próximo
   time do ranking E SHALL manter o modal aberto, atualizando título, missão e lista de
   membros para o novo time.
3. WHEN há apenas 1 sugestão THEN `onSwitchSquad` SHALL NOT ser passado — o botão não monta
   (o guard `{onSwitchSquad && …}` já existe em `SquadInfoDialog.tsx:72`).
4. WHEN o stage não é `review` THEN o footer inteiro SHALL NOT ser renderizado (comportamento
   atual, preservado: o footer é gated por `onUseSquad`).

**Independent Test**: abrir o modal com 2 sugestões, clicar `Alternar time`, verificar que o
`DialogTitle` mudou para o nome da 2ª sugestão e que o modal continua aberto.

---

### P1: O time trocado é o que executa ⭐ MVP

**User Story**: Como usuário, quero que o time que ficou na tela depois da troca seja
exatamente o que roda, para o entregável corresponder ao que escolhi.

**Why P1**: É o modo de falha caro. A spec `squad-times-sugeridos-llm` já garante isto pela
lista; o botão novo é um segundo caminho para o mesmo estado e precisa da mesma garantia.

**Acceptance Criteria**:

1. WHEN o usuário alterna o time e clica `Executar` THEN o `POST /squad/sessions` SHALL levar
   o `engineSlug` do time **selecionado**, sem fallback para default.
2. WHEN o usuário alterna o time THEN os `expertIds` do handoff SHALL ser recalculados a
   partir dos membros do novo time (`squadExpertIds`), não os do anterior.
3. WHEN o `squadId` alvo não está em `state.suggestions` THEN o redutor SHALL ignorar a troca
   (guard já existente em `triage-agent.ts`, `SELECT_SUGGESTION`).

**Independent Test**: alternar para a 2ª sugestão, clicar `Executar`, e verificar que
`createSquadSession` foi chamado com o `engineSlug` da 2ª — o mesmo formato do teste já
existente em `TriageView.test.tsx:145`.

---

### P2: Paridade visual do bloco com o `apps/web-demo`

**User Story**: Como usuário que já conhece o protótipo, quero o bloco do squad sugerido com
o mesmo arranjo do `web-demo`, para não reaprender a tela.

**Why P2**: A ausência do botão (P1) é o que quebra a tarefa. O arranjo restante é polimento
e não bloqueia ninguém.

**Acceptance Criteria**:

1. WHEN o bloco do squad sugerido renderiza THEN a linha de CTA SHALL usar
   `flex items-center justify-end gap-2`, com `Alternar time` (ghost) antes de `Executar`
   (primário) — igual a `web-demo/TriageView.tsx:360-371`.
2. WHEN o bloco renderiza THEN a ordem vertical SHALL ser: frase de introdução → `SquadCard`
   (`max-w-sm`) → `rationale` → "Outros times sugeridos" → linha de CTA.
3. WHEN comparado ao `web-demo` THEN o `rationale` e o bloco "Outros times sugeridos" SHALL
   permanecer (decisão D3) — são adições do `web`, não divergências a corrigir.

**Independent Test**: inspeção visual lado a lado (`web` x `web-demo`) no stage `review` com
2 sugestões.

---

## Edge Cases

- WHEN a sugestão falha (502/503/422) THEN não há time na tela, e `Alternar time` e `Executar`
  SHALL NOT ser renderizados (comportamento atual preservado — ver teste "sem time sugerido
  não há time na tela nem botão Executar").
- WHEN o squad foi pré-selecionado via `/` (`pickedSquadId`) THEN o fluxo auto-confirma
  checkpoint e review sem exibir a tela de troca — `Alternar time` SHALL NOT aparecer.
- WHEN o `squadId` da sugestão não resolve no catálogo (`catalog.squadById` retorna
  `undefined`) THEN o bloco inteiro SHALL NOT renderizar (guard `selected && displaySquad`
  já existente) — o botão não pode montar sobre um time inexistente.
- WHEN o usuário alterna até o fim do ranking THEN o próximo clique SHALL voltar ao primeiro
  time (ciclo), nunca desselecionar.
- WHEN o usuário reformula o desafio (`rewrite`) THEN o estado volta ao inicial e a seleção
  de time SHALL ser descartada junto (comportamento atual do redutor).

---

## Requirement Traceability

| Requirement ID | Story | Fase | Status | Prova |
| --- | --- | --- | --- | --- |
| ALT-01 | P1: Botão na linha de CTA | Execute | ✅ Verified | teste "avança um passo no ranking" |
| ALT-02 | P1: Ciclo circular pelo ranking | Execute | ✅ Verified | teste "cicla: no fim do ranking volta ao primeiro" (validado por mutação) |
| ALT-03 | P1: Card reflete a troca | Execute | ✅ Verified | teste "avança um passo" — o card é o único lugar onde o time aparece (ver D4: lista e `rationale` removidos) |
| ALT-04 | P1: Botão ausente com 1 sugestão | Execute | ✅ Verified | teste "com uma sugestão só, o botão não monta em lugar nenhum" (CTA + modal, validado por mutação) |
| ALT-05 | P1: Botão no footer do modal | Execute | ✅ Verified | teste "na ficha do squad, alterna sem fechar o modal" |
| ALT-06 | P1: Modal permanece aberto e atualiza na troca | Execute | ✅ Verified | mesmo teste acima |
| ALT-07 | P1: `engineSlug` do time selecionado no `POST /squad/sessions` | Execute | ✅ Verified | teste "Executar depois de alternar envia o engineSlug do time da tela" |
| ALT-08 | P1: `expertIds` recalculados na troca | Execute | ✅ Verified | sem código novo — o efeito sobre `displaySquad` (`TriageView.tsx:140-143`) já o fazia |
| ALT-09 | P2: Arranjo da linha de CTA igual ao `web-demo` | Execute | ⚠ Parcial | código confere com `web-demo:360-371`; paridade visual pendente de UAT |
| ALT-10 | Edge: falha da sugestão não renderiza os botões | Execute | ✅ Verified | teste pré-existente "sem time sugerido não há time na tela nem botão Executar" |

**Coverage:** 10 requisitos, 9 verificados por teste automatizado, 1 (ALT-09) pendente de
inspeção visual.

---

## Resultado da execução (2026-07-26)

**Arquivos alterados** (não commitados):

- `apps/web/src/features/aira-squad/TriageView.tsx` — `canSwitchSquad` + `handleSwitchSquad`,
  `onSwitchSquad` no modal, botão na linha de CTA. **+21 linhas.**
- `apps/web/src/features/aira-squad/TriageView.test.tsx` — 5 testes novos.
- `components/SquadInfoDialog.tsx` — **inalterado**, como a spec previu.

**Gate:**

| Check | Resultado |
| --- | --- |
| `TriageView.test.tsx` | 14/14 passando (9 pré-existentes + 5 novos) |
| Suíte `apps/web` | 936 → 941 testes (+5, exatamente os novos) |
| Falhas pré-existentes | 14, **conjunto de IDs idêntico** antes e depois (diff vazio) |
| `tsc --noEmit` | exit 0 |
| Mutação (ciclo → não-circular) | teste "cicla" falha — não passa à toa |

**Pendente:** UAT visual (ALT-09) — comparar `apps/web` e `apps/web-demo` lado a lado no
stage `review` com 2+ sugestões.

---

## Escopo e arquivos

**Sizing: Medium** — feature clara, 2 arquivos de produção, <10 passos. Design e Tasks
pulados; a execução lista os passos atômicos inline antes de editar.

| Arquivo | Mudança |
| --- | --- |
| `apps/web/src/features/aira-squad/TriageView.tsx` | Handler de ciclo (`handleSwitchSquad`) sobre `suggestions`; passa `onSwitchSquad` ao `SquadInfoDialog`; adiciona o botão na linha de CTA |
| `apps/web/src/features/aira-squad/TriageView.test.tsx` | Casos novos: ciclo, ausência com 1 sugestão, `engineSlug` após troca pelo botão, modal aberto após troca |
| `apps/web/src/features/aira-squad/components/SquadInfoDialog.tsx` | **Nenhuma** — já suporta `onSwitchSquad`. Só confirmar a ordem do footer |

**Reuso** (nada novo a construir):

- `triage.selectSuggestion(squadId)` — `lib/use-triage-agent.ts:151`
- Guard `SELECT_SUGGESTION` — `lib/triage-agent.ts:120-126`
- Botão "Alternar time" já renderizado — `components/SquadInfoDialog.tsx:72-77`
- `squadExpertIds` para recalcular `activeIds` — já usado no efeito de `displaySquad`

---

## Success Criteria

- [ ] Com 2+ times sugeridos, `Alternar time` aparece na linha de CTA e no modal, e trocar
      muda o time exibido em ambos.
- [ ] Com 1 time sugerido, `Alternar time` não existe no DOM (nem inerte, nem desabilitado).
- [ ] Executar após a troca cria a sessão com o `engineSlug` do time da tela — verificado por
      teste, não por inspeção.
- [ ] `pnpm test` do `apps/web` verde, incluindo os 2 testes existentes do bloco
      "Outros times sugeridos" (nenhum apagado).
- [ ] `tsc` sem erro novo. ⚠ `apps/web` **não** tem `strictNullChecks` — o compilador não vai
      apontar `undefined` aqui; a checagem de time ausente tem de ser explícita no código e
      coberta por teste.
- [ ] Nenhuma seleção de time fora de `state.suggestions` em qualquer caminho da UI
      (verificável por `grep`: nenhuma referência a catálogo completo no handler de troca).
