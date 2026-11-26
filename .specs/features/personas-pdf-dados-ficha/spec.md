# Comportamentais e firmográficos no PDF da /personas Specification

**Scope:** Medium — 1 arquivo (`apps/web/src/lib/export-persona.ts`), feature clara, sem backend.
**Design:** inline (abaixo)
**Tasks:** lista atômica inline (abaixo)

## Problem Statement

Na página `/personas`, o botão "Baixar" gera um PDF via `apps/web/src/lib/export-persona.ts`
(card de grupo → `exportGroupPDF`/`personaBlockHtml`; modal de persona → `exportPDF`/
`exportPDFInternal`). O objetivo é aplicar o **mesmo tipo de ajuste da spec anterior**
(`research-pdf-dados-ficha-persona` — remover badges e apresentar os dados de ficha por persona),
porém **usando o layout nativo deste template** (`sectionHtml` + tabela `fieldRow`), e **não** o
estilo visual do PDF de research.

Estado atual do card: abre com uma linha de **badges soltas** (`sexo · Classe X · escolaridade ·
estadoCivil · filhos`) e já possui a seção "Demografia" (demográficos) e — só no export de grupo —
uma seção "B2B" (firmográficos). Falta a apresentação de **comportamentais** (de
`atributosComportamentais`) e a nomenclatura de **firmográficos**.

## Goals

- [ ] Remover a linha de **badges** do card de persona (grupo e individual).
- [ ] **Não** duplicar demográficos: a seção "Demografia" já existe e permanece.
- [ ] Adicionar **"Dados comportamentais"** (de `atributosComportamentais`, `rótulo: valor`) no
      layout nativo (`sectionHtml` + `fieldRow`).
- [ ] Surgir **"Dados firmográficos"** no layout nativo: no export de grupo, a seção "B2B" passa a
      se chamar "Dados firmográficos"; no export individual (que não tinha B2B) ela é adicionada.
- [ ] Aplicar em `exportGroupPDF` **e** `exportPDF`.

## Out of Scope

| Feature | Motivo |
| --- | --- |
| Backend / novos campos | Dados já vivem em `PersonaProfile` (`atributosComportamentais`, `b2b`, demográficos). |
| Adicionar/duplicar seção de demográficos | "Demografia" já existe — decisão do usuário: não duplicar (D1). |
| Renomear "Demografia" → "Dados demográficos" | Usuário pediu para não mexer no que já existe; título mantido (D1). |
| Reuso do helper de research / módulo compartilhado | Layout deve ser o **nativo** deste template, não o de research (D2). |
| Alterar `export-research-pdf.ts` | Fora de escopo; PDF de research permanece inalterado (D2). |
| Remover a seção "Comportamento" (resumo/ganhos/dores de `user.comportamento`) | Dado distinto de `atributosComportamentais`; permanece (D3). |

---

## User Stories

### P1: Comportamentais + firmográficos no layout nativo, badges removidas ⭐ MVP

**User Story**: Como usuário que baixa o PDF em `/personas`, quero ver os dados comportamentais e
firmográficos da persona no mesmo estilo das demais seções do dossiê, sem as badges soltas.

**Why P1**: É o pedido corrigido ("mesmo layout deste template", adicionar só os novos).

**Acceptance Criteria**:

1. WHEN o card de uma persona é montado THEN a linha de **badges** SHALL NÃO ser mais renderizada.
2. WHEN a persona tem `atributosComportamentais` (itens com `nome` e `valor`) THEN o card SHALL
   exibir uma seção **"Dados comportamentais"** no layout nativo (`sectionHtml` + `fieldRow`,
   `rótulo: valor` = `nome: valor`); senão a seção SHALL ser omitida.
3. WHEN a persona tem `b2b` (com ao menos 1 campo) THEN o card SHALL exibir uma seção
   **"Dados firmográficos"** no layout nativo (`sectionHtml` + `fieldRow`); senão omitida.
4. WHEN a seção "Demografia" existe THEN ela SHALL permanecer **inalterada** (sem duplicar
   demográficos, sem renomear).
5. WHEN as demais seções do dossiê existem (Narrativa, Personalidade, Axiomas, Conhecimento,
   Consumo, Comportamento, Psicologia) THEN elas SHALL permanecer inalteradas.

**Independent Test**: `/personas` → "Baixar" (grupo e modal); o card mostra "Dados comportamentais"
e "Dados firmográficos" no mesmo estilo de "Demografia", sem badges.

### P1: Cobertura grupo + individual ⭐ MVP

**Acceptance Criteria**:

1. WHEN `exportGroupPDF` gera o PDF (`personaBlockHtml`) THEN cada persona SHALL usar as seções
   nativas; a antiga seção "B2B" SHALL passar a se chamar "Dados firmográficos".
2. WHEN `exportPDF` gera o PDF individual (`exportPDFInternal`) THEN a persona SHALL ganhar as
   seções "Dados comportamentais" e "Dados firmográficos" (que antes não existiam no individual).

---

## Edge Cases

- WHEN `atributosComportamentais` vazio/ausente THEN "Dados comportamentais" SHALL NÃO renderizar.
  (Risco R1: personas do endpoint de grupo podem não popular esse campo → seção só não aparece.)
- WHEN `b2b` ausente (B2C) THEN "Dados firmográficos" SHALL NÃO renderizar.
- WHEN um campo individual é vazio/undefined THEN o `fieldRow` já o omite (comportamento atual).
- WHEN o PDF de research é gerado THEN sua saída SHALL permanecer **idêntica** (arquivo não tocado).

---

## Decisões

**D1 — Não duplicar/renomear demográficos:** Usuário: "não adicionar dados demográficos, pois já
existe". A seção "Demografia" é mantida como está (sem duplicar, sem renomear).

**D2 — Layout nativo, sem reuso do helper de research:** Usuário: "utilizar o mesmo layout desse
template atual". As seções novas usam `sectionHtml` + `fieldRow` (estilo local). O helper de
research (`buildPersonaCoreDataHtml`) **não** é usado; `export-research-pdf.ts` fica intacto.
(Correção do rumo inicial, que havia reusado o estilo de research.)

**D3 — Firmográficos = seção B2B renomeada:** No grupo, "B2B" (mesmo dado `b2b`) passa a
"Dados firmográficos" — surface do nome sem duplicar. No individual, a seção é nova.
A seção "Comportamento" (`user.comportamento`) é dado distinto e permanece.

---

## Design (inline)

**Arquivo único:** `apps/web/src/lib/export-persona.ts`. Sem backend, sem novos tipos, sem libs.

**Novos helpers (estilo nativo, ao lado de `sectionHtml`):**
- `comportamentaisSectionHtml(user)` — filtra `atributosComportamentais` (itens com `nome`/`valor`),
  monta `fieldRow(nome, valor)` numa tabela, via `sectionHtml("Dados comportamentais", ...)`;
  `""` se não houver itens.
- `firmograficosSectionHtml(user)` — reaproveita a montagem antiga da seção B2B (5 `fieldRow` de
  `user.b2b`) sob o título `sectionHtml("Dados firmográficos", ...)`; `""` se `b2b` ausente/vazio.

**`exportPDFInternal` (individual):**
- Remover `const badges = [...]` e o `<div>${badges.map(badgeHtml)...}</div>`.
- Declarar `comportamentaisHtml`/`firmograficosHtml`; inserir `${comportamentaisHtml}` após
  `${demografiaHtml}` e `${firmograficosHtml}` ao fim das seções.

**`personaBlockHtml` (grupo):**
- Remover `const badges = [...]` e o `<div>${badges.map(badgeHtml)...}</div>`.
- Substituir a construção inline da seção "B2B" por `firmograficosSectionHtml(user)`; declarar
  `comportamentaisHtml`; inserir `${comportamentaisHtml}` após `${demografiaHtml}` e
  `${firmograficosHtml}` na posição onde estava o B2B.

`badgeHtml` permanece (ainda usado por `tagGroupHtml`). "Demografia" e demais seções intactas.

---

## Requirement Traceability

| Requirement ID | Story | Arquivo(s) | Status |
| -------------- | ----- | ---------- | ------ |
| PPDF-01 | P1 helper comportamentais (nativo) | `export-persona.ts` | Implementado (typecheck OK; UAT pendente) |
| PPDF-02 | P1 helper firmográficos (nativo) | `export-persona.ts` | Implementado |
| PPDF-03 | P1 remover badges (grupo + individual) | `export-persona.ts` | Implementado |
| PPDF-04 | P1 seções novas no grupo (B2B→firmográficos) | `export-persona.ts` (`personaBlockHtml`) | Implementado |
| PPDF-05 | P1 seções novas no individual | `export-persona.ts` (`exportPDFInternal`) | Implementado |
| PPDF-06 | P1 Demografia/demais seções intactas + research intacto | `export-persona.ts` | Implementado |

**Coverage:** 6 total, 6 implementadas (typecheck OK; verificação visual do PDF pendente de UAT).

---

## Tasks (atômicas)

1. **[FE] Helpers nativos** — `comportamentaisSectionHtml` + `firmograficosSectionHtml`
   (`sectionHtml`/`fieldRow`). _Done when:_ retornam seção no estilo nativo; `""` quando vazio. (PPDF-01, PPDF-02)
2. **[FE] Individual** — em `exportPDFInternal`: remover badges; inserir comportamentais (após
   Demografia) e firmográficos (ao fim). _Done when:_ card sem badges, com as 2 seções. (PPDF-03, PPDF-05)
3. **[FE] Grupo** — em `personaBlockHtml`: remover badges; trocar B2B por
   `firmograficosSectionHtml`; inserir comportamentais após Demografia. _Done when:_ card sem
   badges; "Dados firmográficos" no lugar de "B2B"; "Dados comportamentais" presente. (PPDF-03, PPDF-04)
4. **[FE] Não-regressão** — "Demografia" e demais seções intactas; `export-research-pdf.ts` sem
   diff. _Done when:_ `git diff` só toca `export-persona.ts`. (PPDF-06)

**Gate:** `tsc --noEmit` do web limpo; verificação manual do PDF de grupo (card /personas) e do
individual (modal) — conferir seções novas no estilo nativo, ausência de badges, condicionais
(B2C sem firmográficos; sem comportamentais quando `atributosComportamentais` vazio); PDF de
research inalterado.

---

## Success Criteria

- [ ] PDF da /personas (grupo e individual) mostra "Dados comportamentais" e "Dados firmográficos"
      no layout nativo, sem badges.
- [ ] "Demografia" não é duplicada nem renomeada.
- [ ] Demais seções do dossiê preservadas; PDF de research inalterado.
</content>
