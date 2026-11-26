# Paridade entre o modal da persona e o PDF individual Specification

**Scope:** Medium — 1 arquivo de produção (`apps/web/src/lib/export-persona.ts`) + seu teste.
Feature clara, sem backend, sem decisão de arquitetura.
**Design:** inline (abaixo) — nenhum `design.md`
**Tasks:** lista atômica inline (abaixo) — nenhum `tasks.md`

---

## Problem Statement

Em `/personas`, o modal (`PersonaExplorerModal` → `PersonaProfileSections`) e o PDF individual
(botão "Baixar" → `exportPDF` → `exportPDFInternal`, em `apps/web/src/lib/export-persona.ts`)
montam a ficha da persona por caminhos **independentes**: o modal em React, o PDF em string HTML.
Nada liga os dois, então eles divergem sem que nenhum teste ou tipo acuse.

**A causa raiz é declarada, não sutil.** O arquivo já tem os dois helpers que faltam
(`comportamentoSectionHtml` na linha 199 e `psicologiaSectionHtml` na linha 216), e o PDF **de
grupo** os chama (`personaBlockHtml`, linhas 369–370 e 391–392). O PDF **individual** simplesmente
não os declara nem os interpola (`exportPDFInternal`, linhas 272–280 e 309–317). São duas linhas de
ausência — não há dado faltando, nem contrato de API envolvido.

Consequência para quem usa: a persona baixada avulsa perde exatamente os blocos que o modal
apresenta como os mais decisivos — **Tensão central**, **Objetivos e motivações** e as três caixas
**Ganhos / Dores / Necessidades** — enquanto a mesma persona baixada dentro do PDF de grupo os traz.

**Defeito secundário no próprio helper.** `comportamentoSectionHtml` retorna `""` quando
`comportamento.resumo` está vazio (linha 201), abortando a seção inteira e levando embora
`ganhos`, `dores` e `necessidades` mesmo quando estão preenchidos. O modal não faz isso: as caixas
gateiam pelas **listas** (`PersonaProfileSections`, linhas 38–41), independentes do resumo. Isso
afeta o PDF de grupo hoje, e afetaria o individual assim que ele passasse a chamar o helper — logo
entra no escopo, não fora dele.

## Goals

- [ ] O PDF individual passa a exibir **Psicologia** (tensão central, objetivos e motivações).
- [ ] O PDF individual passa a exibir **Comportamento**, incluindo ganhos, dores e necessidades.
- [ ] Ganhos/dores/necessidades aparecem **mesmo sem** `comportamento.resumo` — nos dois PDFs.
- [ ] Cabeçalho do PDF individual ganha a `fraseAxioma`, que o modal mostra e o PDF omite.
- [ ] O conjunto de seções do PDF individual passa a ser **superconjunto** do PDF de grupo, com a
      mesma ordem — a divergência entre os dois exports deixa de existir.
- [ ] Teste que **falha antes** do conserto, provando as seções ausentes.

## Out of Scope

| Item | Motivo |
| --- | --- |
| Backend / novos campos | Todo o dado já vive em `PersonaProfile` (`comportamento`, `psicologia`, `fraseAxioma`) e já chega ao modal. |
| Unificar modal e PDF num renderizador único | Reescrita de `PersonaProfileSections` + `export-persona.ts`; outro assunto, outra MR (ver **Q1**). |
| Divergência de **Narrativa** e **Personalidade** (shape legado × canônico) | Decisão de produto pendente, não defeito de código — ver **Q2**. |
| `export-research-pdf.ts` | PDF de research tem template próprio; não é tocado. `git diff` deve provar. |
| Ordem das seções do modal | O PDF segue a ordem do PDF de grupo, não a do modal — ver **D3**. |
| Remover `vulnerabilidadesMedos` do PDF | O modal não o renderiza, o PDF de grupo sim; PDF mais completo não é defeito — ver **D2**. |

---

## User Stories

### P1: Psicologia e Comportamento no PDF individual ⭐ MVP

**User Story**: Como pessoa que baixa o PDF de uma persona avulsa, quero encontrar nele os mesmos
blocos que o modal me mostrou — tensão central, objetivos e motivações, ganhos, dores e
necessidades — para não precisar voltar à tela para ler o que o dossiê deveria conter.

**Why P1**: É o pedido literal, e o conserto é chamar dois helpers que já existem e já são
exercitados pelo PDF de grupo.

**Acceptance Criteria**:

1. WHEN a persona tem `psicologia.tensaoCentral` ou `psicologia.objetivosMotivacoes` THEN o PDF
   individual SHALL exibir a seção **"Psicologia"** com esses parágrafos rotulados.
2. WHEN a persona tem `comportamento` com `resumo`, `ganhos`, `dores` ou `necessidades` THEN o PDF
   individual SHALL exibir a seção **"Comportamento"** com o resumo e os grupos de tags presentes.
3. WHEN `psicologia` está ausente ou com todos os campos vazios THEN a seção "Psicologia" SHALL ser
   omitida — sem título órfão.
4. WHEN `comportamento` está ausente ou totalmente vazio THEN a seção "Comportamento" SHALL ser
   omitida — sem título órfão.
5. WHEN o PDF individual é gerado THEN as seções SHALL usar os **mesmos helpers** do PDF de grupo
   (`comportamentoSectionHtml`, `psicologiaSectionHtml`), sem HTML duplicado.

**Independent Test**: `/personas` → abrir grupo → clicar numa persona → "Baixar". O PDF traz
"Comportamento" (com ganhos/dores/necessidades) e "Psicologia" (com tensão central e objetivos).

### P1: Ganhos, dores e necessidades sobrevivem sem resumo ⭐ MVP

**User Story**: Como pessoa que baixa o PDF, quero as caixas de ganhos, dores e necessidades sempre
que a persona as tiver — independentemente de o resumo comportamental ter vindo preenchido.

**Why P1**: Sem isso, o AC-2 acima é entregue e ainda assim falha em campo: basta o LLM devolver
`comportamento` sem `resumo` para as três listas desaparecerem, no individual **e** no grupo.

**Acceptance Criteria**:

1. WHEN `comportamento.resumo` é vazio/ausente MAS há ao menos um item em `ganhos`, `dores` ou
   `necessidades` THEN a seção "Comportamento" SHALL renderizar com os grupos de tags presentes e
   **sem** parágrafo de resumo.
2. WHEN `comportamento.resumo` existe MAS as três listas estão vazias THEN a seção SHALL renderizar
   apenas o parágrafo de resumo (comportamento atual, preservado).
3. WHEN `comportamento` existe com resumo **e** listas THEN a saída SHALL ser **byte-idêntica** à
   atual — o snapshot do PDF de grupo permanece verde sem `-u`.

**Independent Test**: teste unitário com `comportamento: { resumo: "", ganhos: ["Tempo"] }` — o HTML
contém "Ganhos" e "Tempo" e não contém parágrafo de resumo vazio.

### P2: `fraseAxioma` no cabeçalho do PDF individual

**User Story**: Como pessoa que baixa o PDF, quero a frase de axioma que o modal exibe sob o nome,
porque ela é a síntese em uma linha da persona.

**Why P2**: Mesma família de divergência (dado no modal, ausente no PDF), custo de duas linhas, mas
não foi citado no pedido — separável se a revisão preferir encolher a entrega.

**Acceptance Criteria**:

1. WHEN `user.fraseAxioma` está preenchido THEN o cabeçalho do PDF individual SHALL exibi-la entre
   aspas tipográficas abaixo da linha `profissão · idade`, no mesmo tom secundário do modal.
2. WHEN `fraseAxioma` está ausente THEN nada SHALL ser renderizado no lugar — sem aspas vazias.
3. WHEN o PDF de grupo é gerado THEN seu cabeçalho SHALL permanecer inalterado nesta entrega
   (assimetria deliberada — ver **D4**).

---

## Edge Cases

- WHEN `psicologia` tem só `vulnerabilidadesMedos` THEN a seção "Psicologia" SHALL renderizar com
  esse único parágrafo (comportamento atual do helper, preservado — **D2**).
- WHEN `comportamento` é `{}` (objeto presente, tudo vazio) THEN a seção SHALL ser omitida.
- WHEN qualquer texto contém `<`, `>`, `&` ou `"` THEN o `esc()` existente SHALL escapá-lo — os
  helpers reutilizados já o fazem, nenhum caminho novo de interpolação é criado.
- WHEN a persona vem da listagem do grupo (`GET /personas/grupos/{id}/personas`) THEN os campos
  SHALL estar presentes: é a mesma projeção `detalhe()` do `GET /personas/{id}` que alimenta o modal
  (comentário em `PersonaExplorerModal.tsx`, linhas 194–196). Nenhuma busca extra é necessária.
- WHEN o pop-up é bloqueado THEN o tratamento atual (`POPUP_BLOCKED` → toast) SHALL permanecer
  intocado.

---

## Decisões

**D1 — Reusar os helpers, não escrever HTML novo.** `comportamentoSectionHtml` e
`psicologiaSectionHtml` já existem no arquivo e já são o dono do layout dessas seções. O conserto é
declarar e interpolar, como as outras oito seções de `exportPDFInternal`. Copiar o HTML para dentro
do individual criaria a segunda cópia que a spec anterior (`personas-pdf-dados-ficha`) extraiu de
propósito.

**D2 — `vulnerabilidadesMedos` permanece no PDF.** O modal o omite por decisão registrada
(`PersonaProfileSections.tsx`, linhas 12–13: "o rascunho do PO listou só tensão + objetivos"), mas o
PDF de grupo o exibe. Retirá-lo do PDF seria **perder dado** para resolver uma assimetria que
ninguém reclamou. A paridade que o pedido exige é "o PDF não pode ter menos que o modal", não "tem
de ter exatamente o mesmo".

**D3 — Ordem: a do PDF de grupo, não a do modal.** As duas seções entram no **fim**, depois de
"Consumo", reproduzindo a ordem de `personaBlockHtml`. O modal as põe no topo (antes dos
accordions), então essa escolha mantém os dois PDFs idênticos ao custo de divergir do modal na
ordem. Trocar para a ordem do modal é reordenar interpolações nos dois exports — uma linha cada, se
a revisão preferir.

**D4 — `fraseAxioma` só no individual nesta entrega.** O pedido é sobre o PDF da persona avulsa. O
cabeçalho do PDF de grupo é um bloco por persona com constraint de paginação diferente; mexer nele
amplia a superfície de verificação sem demanda. Fica registrado como assimetria conhecida.

**D5 — O gate do `resumo` é defeito, não configuração.** Consertar o helper altera o PDF de grupo
também. É mudança de comportamento assumida: hoje o grupo perde silenciosamente ganhos/dores/
necessidades quando o resumo não vem. Entregar a P1 sem isso seria entregar o mesmo bug com mais
alcance.

---

## Perguntas abertas (não bloqueiam o P1)

**Q1 — Vale unificar modal e PDF num renderizador único?** A divergência corrigida aqui nasceu de
duas árvores independentes para o mesmo dossiê (React em `PersonaProfileSections`, string HTML em
`export-persona.ts`). Este conserto fecha o sintoma, não a causa: a próxima seção nova vai divergir
de novo. Uma fonte única de "quais seções, em que ordem, sob qual condição" — uma lista declarativa
consumida pelos dois renderizadores — eliminaria a classe do problema. É refatoração de porte médio
e **um assunto separado**; não deve viajar nesta MR.

**Q2 — Narrativa e Personalidade: qual shape é o canônico?** Divergência achada ao levantar o fluxo,
**fora** do que foi reportado, e em ambas as direções:

| Bloco | O modal renderiza | O PDF renderiza |
| --- | --- | --- |
| Narrativa | `statusAtual`, `timeline`, `relacionamentos`, `geracao`, `referenciasCulturais` | `resumo`, `expressaoComunicacao`, `detalhesHumanizadores` |
| Personalidade | OCEAN + `resumo` | OCEAN + `tomBase`, `estiloDecisao`, `toleranciaRisco`, `racionalidade`, `comunicacao`, `valoresSchwartz` |

Os conjuntos são **disjuntos** fora do OCEAN — não é "um tem menos", é "os dois leem campos
diferentes". Agrava que o comentário do tipo (`features/users/types.ts`, na declaração de
`narrativa`) afirma que os campos estruturados são "dados legados — a UI não os renderiza mais",
enquanto o modal os renderiza e ignora o `resumo` que o comentário chama de canônico. **O comentário
está desatualizado ou o modal está errado**, e a resposta é de produto: decidir qual shape o dossiê
apresenta. Não foi decidido aqui porque escolher em silêncio mudaria o conteúdo de duas seções que
ninguém reclamou.

---

## Design (inline)

**Arquivos:** `apps/web/src/lib/export-persona.ts` (produção) e `export-persona.test.ts` (teste).
Nenhum tipo novo, nenhuma dependência, nenhum endpoint. Ambos 🟢 em `fronteiras.md` — `lib/` de
export não é `lib/api*`; `grep` confirma que os dois únicos consumidores são
`PersonaExplorerModal.tsx` (individual) e `SyntheticUsersGrid.tsx` (grupo).

**1. `comportamentoSectionHtml` — trocar o gate (linhas 199–208).**
O `if (!c?.resumo) return ""` vira gate por conteúdo: sai `""` só quando não há resumo **nem**
nenhum item nas três listas. O parágrafo de resumo passa a ser condicional, como os
`tagGroupHtml` já são. Sem resumo e sem listas, nada renderiza — a seção fantasma continua evitada.

**2. `exportPDFInternal` — declarar e interpolar (linhas 272–280 e 309–317).**
Duas `const` novas (`comportamentoHtml`, `psicologiaHtml`) e duas interpolações depois de
`${consumoHtml}` — exatamente as posições de `personaBlockHtml`.

**3. Cabeçalho (P2, linhas 299–305).** Uma linha condicional com `user.fraseAxioma`, escapada por
`esc()`, no padrão dos parágrafos secundários já presentes (tom `#71717a`).

**Efeito previsto nos golden masters** — verificável, e é como se sabe que nada mais mudou:

| Snapshot | Efeito |
| --- | --- |
| `exportPDF` "documento completo" | **muda** — ganha Comportamento, Psicologia e a frase de axioma. É a prova do conserto. |
| `exportPDF` "documento mínimo" | inalterado — `personaMinima()` não tem `comportamento`, `psicologia` nem `fraseAxioma`. |
| `exportGroupPDF` "grupo com completa + mínima" | **inalterado** — `personaCompleta()` tem `comportamento.resumo`, então o gate reescrito produz o mesmo HTML. |

Um snapshot de grupo que mude é sinal de que a reescrita do gate alterou o caminho com resumo:
investigar, **não** rodar `-u`.

**Desvio verificado na execução.** Os dois snapshots de grupo ficaram verdes, como previsto. O do
"documento mínimo" **mudou** — mas só em espaço em branco: as duas interpolações novas e o ternário
da `fraseAxioma` rendem `""` e deixam linhas vazias, sem nenhum conteúdo. A previsão de
"inalterado" estava errada na letra e certa no efeito; o template já emitia linhas vazias pelas
seções ausentes, então o padrão é o do vizinho.

---

## Requirement Traceability

| Requirement ID | Story | Arquivo(s) | Status |
| -------------- | ----- | ---------- | ------ |
| PPM-01 | P1 seção Psicologia no individual | `export-persona.ts` (`exportPDFInternal`) | Implementado |
| PPM-02 | P1 seção Comportamento no individual | `export-persona.ts` (`exportPDFInternal`) | Implementado |
| PPM-03 | P1 omissão quando ausente/vazio (sem seção fantasma) | `export-persona.ts` | Implementado |
| PPM-04 | P1 reuso dos helpers, zero HTML duplicado | `export-persona.ts` | Implementado |
| PPM-05 | P1 ganhos/dores/necessidades sem `resumo` | `export-persona.ts` (`comportamentoSectionHtml`) | Implementado |
| PPM-06 | P1 saída com resumo + listas byte-idêntica (grupo verde) | `export-persona.test.ts` | Implementado |
| PPM-07 | P2 `fraseAxioma` no cabeçalho individual | `export-persona.ts` (`exportPDFInternal`) | Implementado |
| PPM-08 | P1 research e demais seções sem diff | `git diff` | Implementado |

**Coverage:** 8 requisitos, 8 implementados (`typecheck` limpo, 27/27 no arquivo; UAT manual pendente).

---

## Tasks (atômicas)

1. **[FE] Teste que falha primeiro** — em `export-persona.test.ts`, asserções sobre o HTML do
   `exportPDF` de `personaCompleta()`: contém "Psicologia", "Tensão Central", "Carreira x família",
   "Objetivos e Motivações", "Comportamento", "Ganhos", "Dores", "Necessidades".
   _Done when:_ o teste **falha** contra o código atual, nomeando as seções ausentes.
   (PPM-01, PPM-02)

2. **[FE] Gate por conteúdo em `comportamentoSectionHtml`** — renderiza quando há resumo **ou**
   qualquer item nas três listas; resumo vira parágrafo condicional.
   _Done when:_ `{ resumo: "", ganhos: ["Tempo"] }` produz seção com "Ganhos"/"Tempo" e sem
   parágrafo vazio; `{}` produz `""`; `{ resumo, ganhos, dores, necessidades }` produz HTML
   idêntico ao anterior. (PPM-05, PPM-06)

3. **[FE] Interpolar as duas seções no individual** — `comportamentoHtml` e `psicologiaHtml` em
   `exportPDFInternal`, depois de `${consumoHtml}`, na ordem de `personaBlockHtml`.
   _Done when:_ o teste da task 1 passa; snapshot "documento completo" atualizado e **lido linha a
   linha** antes de aceitar; snapshot "documento mínimo" e os de grupo verdes sem `-u`.
   (PPM-01, PPM-02, PPM-03, PPM-04)

4. **[FE] `fraseAxioma` no cabeçalho** — linha condicional escapada por `esc()` sob
   `profissão · idade`.
   _Done when:_ persona com frase renderiza uma linha entre aspas; sem frase, nada; snapshot
   "documento completo" atualizado. (PPM-07)

5. **[FE] Não-regressão** — conferir que o diff toca só `export-persona.ts` e seu teste.
   _Done when:_ `git diff --name-only` lista exatamente esses dois arquivos; nenhum snapshot de
   grupo em `-u`. (PPM-08)

**Gate:**

```bash
pnpm --filter web typecheck
pnpm --filter web test
git diff --name-only          # exatamente 2 arquivos
```

**UAT manual** (o CI do front não roda a suíte — apurar com
`grep -nE "^ +- .*(test|lint|sonar)" apps/web/buildspec.yml`):

1. `/personas` → abrir um grupo → clicar numa persona → "Baixar".
2. No PDF: "Comportamento" traz resumo + ganhos + dores + necessidades; "Psicologia" traz tensão
   central e objetivos e motivações; o cabeçalho traz a frase de axioma.
3. Comparar lado a lado com o modal da **mesma** persona: nenhum bloco visível no modal falta no
   PDF (exceto as divergências de Narrativa/Personalidade da **Q2**, ainda em aberto).
4. Baixar o PDF do **grupo** pelo card: idêntico ao de antes, exceto que ganhos/dores/necessidades
   passam a aparecer também nas personas cujo `comportamento.resumo` veio vazio.
5. Persona sem `psicologia`/`comportamento`: nenhum título de seção órfão no PDF.

---

## Success Criteria

- [ ] O PDF da persona avulsa não tem menos seções que o modal da mesma persona.
- [ ] Ganhos, dores e necessidades aparecem nos dois PDFs mesmo sem resumo comportamental.
- [ ] Nenhuma linha de HTML de seção duplicada entre `exportPDFInternal` e `personaBlockHtml`.
- [ ] `typecheck` e `test` verdes; snapshots de grupo verdes sem `-u`; diff em 2 arquivos.
- [ ] Q1 e Q2 registradas para decisão, sem terem sido resolvidas em silêncio dentro desta MR.
