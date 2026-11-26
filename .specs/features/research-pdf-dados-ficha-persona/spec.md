# Dados de ficha da persona no PDF da research Specification

**Scope:** Medium — 1 arquivo (`apps/web/src/lib/export-research-pdf.ts`), feature clara, sem backend.
**Design:** inline (abaixo)
**Tasks:** lista atômica inline (abaixo)

## Problem Statement

Na página `/quali/:entrevistaId/research`, ao gerar o PDF (menu "Baixar"), a seção **"Respostas
individuais"** mostra, no topo de cada card de persona, apenas uma linha de **badges soltas**
(`sexo · Classe X · escolaridade · estadoCivil · filhos`) e, em seguida, as respostas por bloco.
Falta a apresentação estruturada dos três grupos de dados de ficha que já existem na aplicação
para cada persona: **Dados demográficos, Dados comportamentais e Dados firmográficos**.

Esses três conjuntos já estão disponíveis no contexto do PDF — vêm de `PersonaProfile`
(`ctx.users`), o mesmo shape renderizado no app por `PersonaCoreDataAccordions`. Ou seja, o dado
já chega ao gerador; falta renderizá-lo no PDF, no mesmo padrão de layout já usado, mantendo os
três blocos **separados**.

## Goals

- [ ] Cada persona no PDF exibe três blocos separados e rotulados: **Dados demográficos**,
      **Dados comportamentais**, **Dados firmográficos**.
- [ ] Cada bloco usa o padrão de layout já existente no PDF (rótulo:valor, tokens/paleta atuais),
      sem bibliotecas novas.
- [ ] As **badges soltas** do topo do card são **removidas** (substituídas pelos três blocos).
- [ ] Aplicado em **todos os exports que renderizam cards de persona** (Baixar tudo, Respostas
      individuais e o PDF de grupo de personas), sem duplicar código.

## Out of Scope

| Feature | Motivo |
| --- | --- |
| Backend / novos campos em `GET /personas` ou no `EntrevistaResultado` | Dados já vivem em `PersonaProfile` (`atributosComportamentais`, `b2b`, campos demográficos); nada a expor. |
| Seção agregada da amostra por categoria (chips demographic/contextual/behavioral) | Decisão do usuário: dados vão **por persona**; agregado não tem "firmográfico" (D1). |
| Export "Dados da amostra" (`exportResearchDashboardPDF` / `buildDashboardHtml`) | Não renderiza cards de persona; os três blocos são por-persona e não se aplicam ali (D2). |
| Accordions interativos no PDF | PDF é HTML estático para impressão; os blocos são estáticos (rótulo:valor). |
| Alterar a ficha in-app (`PersonaCoreDataAccordions` / `PersonaProfileSections`) | A mudança é só no gerador de PDF. |

---

## User Stories

### P1: Três blocos de ficha por persona no PDF ⭐ MVP

**User Story**: Como usuário que baixa o PDF da pesquisa, quero ver, para cada persona, os
dados demográficos, comportamentais e firmográficos em blocos separados e rotulados, para ter
o perfil completo da persona junto das respostas — no mesmo visual do restante do PDF.

**Why P1**: É exatamente o pedido; hoje o card só tem badges soltas + respostas.

**Acceptance Criteria**:

1. WHEN um card de persona é montado no PDF THEN ele SHALL renderizar, entre o cabeçalho
   (avatar/nome/profissão) e as respostas, três blocos separados e rotulados nesta ordem:
   **Dados demográficos**, **Dados comportamentais**, **Dados firmográficos**.
2. WHEN o bloco **Dados demográficos** é renderizado THEN ele SHALL listar como `rótulo: valor`
   os mesmos campos da ficha (`PersonaCoreDataAccordions`): Idade, Educação, Gênero, Cargo,
   Cidade, Classe Social, Bairro, Renda Familiar, Ocupação, Filhos, Idade dos Filhos, Estado Civil.
3. WHEN o bloco **Dados comportamentais** é renderizado THEN ele SHALL listar cada
   `atributosComportamentais[i]` como `nome: valor`.
4. WHEN o bloco **Dados firmográficos** é renderizado THEN ele SHALL listar os campos de
   `user.b2b` como `rótulo: valor` (Características da Empresa, Responsabilidades Profissionais,
   Processo de Decisão, Exposição a Risco, Ambição e Evolução).
5. WHEN os três blocos são renderizados THEN eles SHALL usar os design tokens/paleta e o padrão
   visual já existentes no arquivo (ex.: rótulo estilo `INK_FAINT` pequeno + valor `INK_MID`,
   cabeçalho de bloco no estilo já usado), sem introduzir biblioteca de PDF.
6. WHEN um card de persona é montado THEN a antiga linha de **badges soltas** SHALL NÃO ser mais
   renderizada.

**Independent Test**: Abrir `/quali/<id>/research` → menu "Baixar" → "Respostas individuais";
no PDF, cada persona mostra os três blocos rótulo:valor no lugar das badges, antes das respostas.

### P1: Cobertura em todos os exports com card de persona ⭐ MVP

**User Story**: Como usuário, quero o mesmo formato de persona em qualquer download que liste
personas, para consistência.

**Why P1**: Usuário pediu "todos aplicáveis"; evita cards inconsistentes entre exports.

**Acceptance Criteria**:

1. WHEN "Baixar tudo" (`exportResearchFullPDF`) é gerado THEN cada persona da seção "Respostas
   individuais" SHALL usar os três blocos (via `buildRespostasHtml`).
2. WHEN "Respostas individuais" (`exportResearchResponsesPDF`) é gerado THEN idem.
3. WHEN o PDF de grupo de personas (`exportPersonasGroupPDF`) é gerado THEN cada persona SHALL
   usar os três blocos (badges removidas), reutilizando o mesmo helper.
4. WHEN "Dados da amostra" (`exportResearchDashboardPDF`) é gerado THEN nada SHALL mudar
   (não renderiza cards de persona).

**Independent Test**: Gerar os três PDFs (tudo, respostas, grupo) e verificar os três blocos
em cada persona; gerar "Dados da amostra" e verificar que segue inalterado.

---

## Edge Cases

- WHEN `atributosComportamentais` é vazio/ausente THEN o bloco **Dados comportamentais** SHALL
  NÃO renderizar (mesma condição da ficha).
- WHEN `user.b2b` é ausente (persona B2C) THEN o bloco **Dados firmográficos** SHALL NÃO
  renderizar (mesma condição da ficha).
- WHEN um campo demográfico/firmográfico individual está vazio/undefined THEN aquele `Field`
  SHALL ser omitido (não renderizar `rótulo:` sem valor). Demográficos: se todos vazios, o bloco
  inteiro é omitido.
- WHEN um `atributosComportamentais[i]` não tem `nome` ou `valor` THEN o item SHALL ser omitido.
- WHEN a persona não tem respostas THEN o comportamento atual de pular o card SHALL ser
  preservado em `buildRespostasHtml` (sem regressão).
- WHEN há muitos campos numa mesma página THEN os blocos SHALL respeitar `page-break-inside:avoid`
  no card (comportamento atual do `.section`), sem quebrar layout.

---

## Decisões

**D1 — Nível dos dados = por persona (não agregado):** Confirmado pelo usuário. Os três grupos
saem de `PersonaProfile`; o agregado da amostra (chips) não tem categoria "firmográfico" e não
seria o pedido.

**D2 — "Dados da amostra" fora de escopo:** Aquele export só tem gráficos agregados (gênero,
idade, escolaridade) e nenhum card de persona; os três blocos por-persona não se encaixam ali.

**D3 — Badges removidas:** Confirmado pelo usuário ("opção 1, só que remova as badges"). A linha
de badges do topo do card é substituída pelos três blocos. Vale para `buildRespostasHtml` e para
`exportPersonasGroupPDFBody` (que hoje têm a mesma linha de badges).

---

## Design (inline)

**Arquivo único:** `apps/web/src/lib/export-research-pdf.ts`. Sem backend, sem novos tipos
(campos já em `PersonaProfile`). Sem novas libs (mantém o mecanismo `printHtml` → `window.print()`).

**Fonte dos dados (já em `ctx.users: PersonaProfile[]`):**
- Demográficos: campos diretos (`idade`, `escolaridade`, `sexo`, `cargo`, `cidade`, `classe`,
  `bairro`, `rendaFamiliar`, `profissao`, `filhos`, `idadeFilhos`, `estadoCivil`).
- Comportamentais: `atributosComportamentais: { nome, valor }[]`.
- Firmográficos: `b2b: { caracteristicasEmpresa, responsabilidadesProfissionais, processoDecisao,
  exposicaoRisco, ambicaoEvolucao }` (opcional).

**Novos helpers (privados no arquivo):**

1. `buildFieldGrid(pairs: { label: string; value?: string }[], cols: 1 | 2): string`
   - Renderiza uma grade `rótulo:valor` no padrão do PDF (label pequeno `INK_FAINT`, valor
     `INK_MID`), usando `display:grid` com `cols` colunas e `gap`. Omite pares com `value`
     vazio/undefined. Retorna `""` se não sobrar nenhum par.
   - Reaproveita a estética já usada em `buildObjetivoCardHtml` (label 10px `INK_FAINT`,
     valor 13px `INK_MID`) e escapa via `esc()`.

2. `buildPersonaCoreDataHtml(user: PersonaProfile): string`
   - Monta os três blocos separados, cada um com um cabeçalho de bloco (rótulo estilo
     `font-size:11px;font-weight:700;color:${ACCENT}` — mesmo tom dos títulos de bloco da síntese)
     e o `buildFieldGrid` correspondente:
     - **Dados demográficos** (grid 2 colunas) — sempre que houver ao menos 1 campo preenchido.
     - **Dados comportamentais** (grid 1 coluna) — só quando `atributosComportamentais?.length`,
       filtrando itens sem `nome`/`valor`.
     - **Dados firmográficos** (grid 1 coluna) — só quando `user.b2b` e houver ao menos 1 campo.
   - Concatena só os blocos não-vazios, com espaçamento vertical entre eles. Retorna `""` se
     nenhum bloco tiver conteúdo.

**Pontos de uso (substituir a linha de badges pelos blocos):**

3. `buildRespostasHtml` (`export-research-pdf.ts:369-413`)
   - Remover a montagem `const badges = [...]` e o `<div>` que as renderiza
     (`export-research-pdf.ts:375-381` e `409-411`).
   - Inserir `${buildPersonaCoreDataHtml(user)}` entre o cabeçalho do card e `${blocosHtml}`.

4. `exportPersonasGroupPDFBody` (`export-research-pdf.ts:516-559`)
   - Mesma substituição: remover `badges` (`518-524` e `553-555`) e inserir
     `${buildPersonaCoreDataHtml(user)}` antes de `${respostasHtml}` (mantém o `resumo` atual).

**Layout / "mesmo padrão":** blocos estáticos (sem accordion), com o cabeçalho de bloco no tom
`ACCENT` e a grade `rótulo:valor` no estilo já presente no arquivo; `page-break-inside:avoid`
herdado do card `.section`.

---

## Requirement Traceability

| Requirement ID | Story | Arquivo(s) | Status |
| -------------- | ----- | ---------- | ------ |
| RPDF-01 | P1 blocos (3 separados, ordem) | `export-research-pdf.ts` (`buildPersonaCoreDataHtml`) | Implementado (typecheck OK; UAT pendente) |
| RPDF-02 | P1 demográficos (campos) | `export-research-pdf.ts` | Implementado |
| RPDF-03 | P1 comportamentais (nome:valor) | `export-research-pdf.ts` | Implementado |
| RPDF-04 | P1 firmográficos (b2b) | `export-research-pdf.ts` | Implementado |
| RPDF-05 | P1 padrão de layout/tokens | `export-research-pdf.ts` (`buildFieldGrid`) | Implementado |
| RPDF-06 | P1 remover badges | `buildRespostasHtml`, `exportPersonasGroupPDFBody` | Implementado |
| RPDF-07 | P1 cobertura (tudo/respostas/grupo) | `buildRespostasHtml`, `exportPersonasGroupPDFBody` | Implementado |
| RPDF-08 | Edge: condicionais/omissão | `buildPersonaCoreDataHtml`, `buildFieldGrid` | Implementado |

**Coverage:** 8 total, 8 mapeadas às tasks — todas implementadas (typecheck OK; verificação visual do PDF pendente de UAT).

---

## Tasks (atômicas)

1. **[FE] Helper de grade** — `buildFieldGrid(pairs, cols)`: grade `rótulo:valor` no padrão do
   PDF, omitindo pares sem valor; `""` se vazio. _Done when:_ retorna HTML esperado e ignora
   valores vazios. (RPDF-05, RPDF-08)
2. **[FE] Helper dos 3 blocos** — `buildPersonaCoreDataHtml(user)`: demográficos (2 col, sempre
   que houver campo), comportamentais (1 col, condicional a `atributosComportamentais`),
   firmográficos (1 col, condicional a `b2b`), cada um com cabeçalho de bloco `ACCENT`,
   separados. _Done when:_ 3 blocos separados e condicionais corretos. (RPDF-01..04, RPDF-08)
3. **[FE] Respostas individuais** — em `buildRespostasHtml`: remover badges e inserir
   `buildPersonaCoreDataHtml(user)` antes das respostas. _Done when:_ card sem badges, com os 3
   blocos; personas sem resposta seguem puladas. (RPDF-06, RPDF-07)
4. **[FE] PDF de grupo** — em `exportPersonasGroupPDFBody`: remover badges e inserir
   `buildPersonaCoreDataHtml(user)` (mantendo `resumo`). _Done when:_ card sem badges, com os 3
   blocos. (RPDF-06, RPDF-07)

**Gate:** `pnpm --filter web typecheck` (ou build tsc) limpo nos arquivos tocados; verificação
manual gerando "Baixar tudo", "Respostas individuais" e o PDF de grupo — conferir os três blocos,
condicionais (persona B2C sem firmográficos; sem comportamentais quando lista vazia) e ausência
das badges; conferir que "Dados da amostra" segue inalterado.

---

## Success Criteria

- [ ] No PDF, cada persona mostra **Dados demográficos**, **Dados comportamentais** e **Dados
      firmográficos** como blocos separados (rótulo:valor), no lugar das badges.
- [ ] Formato/paleta consistentes com o restante do PDF; sem libs novas.
- [ ] B2C sem `b2b` não mostra firmográficos; sem `atributosComportamentais` não mostra
      comportamentais; sem regressão nas respostas.
- [ ] Aplicado a "Baixar tudo", "Respostas individuais" e ao PDF de grupo de personas.
- [ ] "Dados da amostra" inalterado.
</content>
</invoke>
