# Spec — Renomear bloco do questionário em `/quali/forms` com persistência no backend

**Feature slug:** `quali-forms-renomear-bloco-persistente`
**Escopo:** Medium (frontend-only; reusa endpoint e serializador existentes)
**Status:** Especificado — aguardando aprovação para Design/Execute

---

## Problem Statement

Na página `/quali/forms`, aba **Questionário**, cada bloco de perguntas já pode ter o nome
(`label`) editado inline pelo componente `GroupQuestionsPanel` (lápis, `Enter`/`Esc`). Porém essa
renomeação hoje é **puramente em memória**: ela só muta `review.questionnaireBlocks` no
`ReviewContext` (`QualiFormsView.handleBlocksChange`), sem tocar no backend. No fluxo de **edição**
de uma pesquisa já salva, o usuário renomeia um bloco, sai da tela e a mudança se perde — ela nunca
chega à entrevista persistida.

Queremos que, ao renomear um bloco em `/quali/forms` **no fluxo de edição** (quando existe uma
entrevista salva), a mudança seja **persistida diretamente no backend**, sem depender de o usuário
voltar a `/quali/setup` e clicar em "Salvar alterações".

---

## Contexto técnico (levantado na exploração)

- **No backend não existe entidade "bloco".** O questionário é o JSON `roteiro` da tabela
  `personas.entrevistas`. Renomear um bloco = reescrever o `roteiro`.
- Já existe o endpoint de update: **`PUT /personas/entrevistas/{id}`**, payload `{ nome?, roteiro? }`
  (`apps/api-personas-sinteticas-quali/adapters/http/routes/entrevistas.py:171-179`). **Nenhuma
  mudança de backend nem migração é necessária.**
- No frontend já existem:
  - `updateEntrevista(id, { nome?, roteiro? })` — `apps/web/src/features/research/services/entrevistas-api.ts:114-126`.
  - `blocksParaRoteiro(blocks)` (serializa `QuestionnaireBlock[]` → roteiro JSON) — hoje **local** em
    `apps/web/src/features/quali-research/QualiResearchView.tsx:29-38` (precisa ser extraído para
    reuso).
  - Precedente de persistência de edição: `QualiResearchView.handleSalvarAlteracoes`
    (`QualiResearchView.tsx:66-87`), que só aparece quando `review.editingEntrevistaId` existe.
- **Âncora do fluxo de edição:** `hydrateReviewFromEntrevista` grava `review.editingEntrevistaId`
  (`entrevistas-api.ts:185-200`); esse id **é preservado** até `/quali/forms` (spread em
  `QualiResearchView.handleRun`), mas hoje `QualiFormsView` **não o lê nem persiste**.
- **Nome do bloco** = campo `label` do tipo `QuestionnaireBlock`
  (`apps/web/src/mocks/ouvintes-questionnaire-mock-data.ts:7-16`).

## Decisões (gray areas resolvidas com o usuário)

- **Quando persiste** → **somente no fluxo de edição** (quando `review.editingEntrevistaId` existe).
  No fluxo de **criação** não há entrevista no backend nesse ponto; renomear segue em memória até
  "Iniciar pesquisa" (comportamento atual mantido). Isso **evita reabrir** a decisão revertida da
  feature [`quali-persistir-entrevista-questionario`](../quali-persistir-entrevista-questionario/spec.md).
- **Momento do save** → **ao confirmar o rename** (`Enter` / clicar no check / `blur` do input),
  um request por confirmação. Sem debounce por tecla.
- **Feedback** → **silencioso no sucesso, erro visível**: sucesso sem toast (indicador sutil
  opcional); em falha, exibe toast de erro e **reverte** o nome do bloco para o valor anterior.
- **Granularidade do save** → reusar `PUT /personas/entrevistas/{id}` reescrevendo o **roteiro
  completo** (não criar endpoint granular de bloco).

---

## Goals

- [ ] Ao confirmar a renomeação de um bloco em `/quali/forms` **com entrevista em edição**, persistir
      a mudança via `PUT /personas/entrevistas/{id}`.
- [ ] Manter o comportamento atual (in-memory) quando **não** há entrevista em edição (fluxo de criação).
- [ ] Reaproveitar `updateEntrevista` + `blocksParaRoteiro` existentes; **zero** mudança de backend/migração.
- [ ] Em falha de persistência, reverter o nome exibido e alertar o usuário (toast de erro).

## Out of Scope

| Item | Motivo |
| ---- | ------ |
| Persistir rename no **fluxo de criação** | Não há entrevista no backend nesse ponto; reabriria decisão revertida (`quali-persistir-entrevista-questionario`). |
| Persistir **outras edições** do bloco (adicionar/remover bloco, editar/adicionar/remover perguntas) | Pedido explícito é só o **nome do bloco**; demais edições permanecem in-memory (deferido). |
| Novo endpoint granular de bloco (`PATCH .../blocos/{...}`) | `PUT /entrevistas/{id}` com roteiro completo já cobre o caso; granular não traz ganho. |
| Propagar o novo nome para as colunas `bloco` de `respostas_entrevista`/`sinteses_entrevista` | Em edição o questionário ainda não gerou respostas; fora do escopo. |
| Alterar a UI de rename inline (já existe em `GroupQuestionsPanel`) | Só adicionamos a persistência; a interação atual é mantida. |

---

## User Stories

### P1: Persistir renomeação de bloco no fluxo de edição ⭐ MVP

**User Story**: Como usuário editando uma pesquisa já salva, quero que ao renomear um bloco do
questionário em `/quali/forms` a mudança seja gravada no backend na hora, para que eu não perca a
alteração ao sair da tela.

**Why P1**: É o núcleo do pedido — sem isso, o rename continua efêmero no fluxo de edição.

**Acceptance Criteria**:

1. WHEN o usuário confirma a renomeação de um bloco (`Enter` / check / `blur`) em `/quali/forms`
   E `review.editingEntrevistaId` existe THEN o sistema SHALL chamar
   `PUT /personas/entrevistas/{editingEntrevistaId}` com `roteiro` = serialização do estado atual dos
   blocos (via `blocksParaRoteiro`), refletindo o novo nome.
2. WHEN a persistência retorna sucesso THEN o sistema SHALL manter o novo nome exibido sem toast de
   sucesso (feedback silencioso; indicador sutil opcional).
3. WHEN o valor confirmado é **igual** ao nome anterior (sem mudança efetiva) THEN o sistema SHALL
   **não** disparar request.
4. WHEN não há `review.editingEntrevistaId` (fluxo de criação) THEN o sistema SHALL **não** chamar o
   backend e manter o comportamento atual (apenas atualiza `ReviewContext` em memória).

**Independent Test**: Abrir uma pesquisa salva via "Editar" (que hidrata `editingEntrevistaId`),
navegar até `/quali/forms`, renomear um bloco e confirmar; verificar a chamada `PUT` com o roteiro
contendo o novo `titulo_bloco`; recarregar/reabrir a pesquisa e ver o nome persistido.

---

### P2: Tratamento de erro com reversão

**User Story**: Como usuário, quero ser avisado se a renomeação não foi salva e ver o nome antigo de
volta, para não achar que salvei algo que não foi.

**Why P2**: Sem isso, uma falha de rede deixaria a UI mostrando um nome que não está no backend
(estado enganoso).

**Acceptance Criteria**:

1. WHEN a chamada `PUT` falha (rede/4xx/5xx) THEN o sistema SHALL exibir um toast de erro
   (copy PT-BR, sentence case — ver `aira-ux-writing`).
2. WHEN a chamada `PUT` falha THEN o sistema SHALL **reverter** o `label` do bloco exibido para o
   valor anterior à edição.
3. WHEN uma nova confirmação de rename ocorre enquanto a anterior ainda está em voo THEN o sistema
   SHALL persistir o estado mais recente sem corromper o roteiro (última confirmação vence).

**Independent Test**: Mockar `updateEntrevista` para rejeitar; renomear e confirmar; verificar toast
de erro e `label` revertido ao valor original.

---

## Edge Cases

- WHEN o rename resulta em nome **vazio**/só espaços THEN o sistema SHALL aplicar a mesma validação
  já usada por `GroupQuestionsPanel.handleSaveLabel` (não persistir nome inválido — confirmar
  comportamento atual e mantê-lo).
- WHEN o backend retorna 404 (`EntrevistaNaoEncontrada`, entrevista de outro tenant/deletada) THEN o
  sistema SHALL tratar como erro (toast + reversão), sem quebrar a tela.
- WHEN `blocksParaRoteiro` é extraído para reuso THEN o resultado SHALL ser **idêntico** ao produzido
  hoje por `QualiResearchView` (paridade de serialização — evitar divergência de roteiro entre as
  duas telas).

---

## Requirement Traceability

| Requirement ID | Story | Fase | Status |
| -------------- | ----- | ---- | ------ |
| RENBLK-01 | P1: persistir rename (edição) | Tasks | Pending |
| RENBLK-02 | P1: no-op sem `editingEntrevistaId` (criação) | Tasks | Pending |
| RENBLK-03 | P1: no-op quando nome não mudou | Tasks | Pending |
| RENBLK-04 | P2: toast de erro em falha | Tasks | Pending |
| RENBLK-05 | P2: reverter `label` em falha | Tasks | Pending |
| RENBLK-06 | Edge: extrair `blocksParaRoteiro` com paridade | Tasks | Pending |

**Status values:** Pending → In Design → In Tasks → Implementing → Verified
**Coverage:** 6 total, 0 mapeados a tasks ainda.

---

## Reuso previsto (implementação)

- `updateEntrevista` — `apps/web/src/features/research/services/entrevistas-api.ts:114`.
- `blocksParaRoteiro` — extrair de `QualiResearchView.tsx:29-38` para módulo compartilhado
  (ex.: `features/research/services/entrevistas-api.ts` ou util próximo), e passar a ser importado
  também por `QualiResearchView` (uma única fonte de verdade).
- Interação de rename já pronta — `GroupQuestionsPanel` (`apps/web/src/features/users/components/GroupQuestionsPanel.tsx`),
  callback `onGroupLabelChange` → `QuestionnaireSection.handleBlockLabelChange`
  (`QuestionnaireSection.tsx:53-55`) → `onBlocksChange` → `QualiFormsView.handleBlocksChange`
  (`QualiFormsView.tsx:102-105`).
- Ponto de wiring: `QualiFormsView` passa a ler `review.editingEntrevistaId` e a disparar a
  persistência na **confirmação** do rename (definir no Design se via callback dedicado
  `onBlockRename` propagado até `GroupQuestionsPanel.handleSaveLabel`, ou detectando a mudança de
  `label` em `handleBlocksChange`).

## Sinais de que a fase Tasks é necessária (safety valve)

A extração de `blocksParaRoteiro` + threading de um callback de confirmação por 3 níveis de
componente (`QualiFormsView → QuestionnaireTabContent → QuestionnaireSection → GroupQuestionsPanel`)
+ persistência com reversão/erro provavelmente ultrapassa 5 passos atômicos. Recomenda-se **criar
`tasks.md`** no Execute em vez de tratar os passos como implícitos.

---

## Success Criteria

- [ ] No fluxo de edição, renomear um bloco e confirmar grava o novo `titulo_bloco` no `roteiro` da
      entrevista (verificável recarregando a pesquisa).
- [ ] No fluxo de criação, nenhum request de persistência é disparado ao renomear.
- [ ] Falha de persistência mostra erro e reverte o nome, sem estado enganoso na UI.
- [ ] `QualiResearchView` e `/quali/forms` usam o **mesmo** serializador de roteiro (sem duplicação).
- [ ] Testes cobrindo: persistência em edição, no-op em criação, no-op sem mudança, erro+reversão.
</content>
</invoke>
