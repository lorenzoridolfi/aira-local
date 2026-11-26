# Dados comportamentais na ficha da persona Specification

**Scope:** Medium — 4 arquivos (2 backend, 2 frontend), feature clara
**Design:** inline (abaixo)
**Tasks:** lista atômica inline (abaixo)

## Problem Statement

Na página `/personas`, ao clicar em um grupo, o `PersonaExplorerModal` abre a ficha da
persona (`ProfileContent`). Os atributos comportamentais da persona hoje aparecem apenas
como badges soltos no topo da ficha, exibindo **só o valor** (ex.: "Alta", "Cético") — sem
o rótulo do atributo, e sem uma seção estruturada equivalente à de "Dados demográficos".

O objetivo é apresentar os dados comportamentais numa seção dedicada e estruturada
(`rótulo: valor`), no mesmo padrão visual do accordion **"Dados firmográficos"**, posicionada
**acima** do accordion "Dados demográficos".

## Goals

- [ ] Exibir os atributos comportamentais como `rótulo: valor` numa seção "Dados comportamentais".
- [ ] Seção segue o formato visual de "Dados firmográficos" (accordion `ghost xs`, grid 1 coluna).
- [ ] Seção renderiza **acima** do accordion "Dados demográficos".
- [ ] `GET /personas/{id}` passa a expor o `nome` (rótulo) de cada atributo comportamental, não só o valor.

## Out of Scope

| Feature | Motivo |
| --- | --- |
| Alterar geração/persistência dos atributos comportamentais | Os pares `{nome, valor}` já vivem em `dados.atributos_comportamentais`; falta só expor o `nome`. |
| Remover/alterar os badges soltos do topo da ficha | Servem como resumo glanceável (curadoria etapa 11.5); mudança é aditiva. Ver decisão D1. |
| Blocks agregados de research (`ComportamentaisBlock`) | Outro contexto (dashboard de pesquisa), não a ficha individual. |
| Card do grupo / `GET /personas/grupos` | A mudança é no detalhe da persona + ficha. |

---

## User Stories

### P1: Seção "Dados comportamentais" estruturada acima da demográfica ⭐ MVP

**User Story**: Como usuário que abre a ficha de uma persona, quero ver os dados comportamentais
como pares `rótulo: valor` numa seção própria acima dos dados demográficos, para entender o perfil
comportamental de forma estruturada e consistente com as demais seções.

**Why P1**: É exatamente o pedido; hoje só existem valores soltos sem rótulo.

**Acceptance Criteria**:

1. WHEN a persona tem atributos comportamentais THEN a ficha SHALL exibir um accordion
   "Dados comportamentais" com um `Field` (`rótulo: valor`) por atributo, no formato de
   "Dados firmográficos" (accordion `type="single" collapsible size="xs"`, trigger `ghost`
   com chevron à esquerda, `<div className="grid grid-cols-1 gap-y-3">`).
2. WHEN a seção "Dados comportamentais" é renderizada THEN ela SHALL aparecer **imediatamente
   acima** do accordion "Dados demográficos" em `PersonaProfileSections`.
3. WHEN a persona não tem nenhum atributo comportamental (lista vazia/ausente) THEN a seção
   "Dados comportamentais" SHALL NOT ser renderizada (mesmo padrão condicional de firmográficos).
4. WHEN um atributo não tem `nome` ou `valor` THEN esse item SHALL ser omitido da seção.

**Independent Test**: Abrir `/personas` → clicar num grupo → abrir uma persona com atributos
comportamentais; ver a seção "Dados comportamentais" (rótulo: valor) logo acima de "Dados
demográficos".

### P1: Detalhe expõe rótulo do atributo comportamental ⭐ MVP

**User Story**: Como frontend da ficha, preciso que `GET /personas/{id}` retorne o `nome` de
cada atributo comportamental (além do valor) para renderizar `rótulo: valor`.

**Why P1**: Hoje o detalhe só devolve `badges: string[]` (valores). Sem o rótulo a seção é impossível.

**Acceptance Criteria**:

1. WHEN `GET /personas/{id}` é chamado THEN a resposta SHALL incluir
   `atributosComportamentais: [{ nome, valor }]` derivado de `dados.atributos_comportamentais`.
2. WHEN um item de `atributos_comportamentais` não tem `nome` ou `valor` THEN ele SHALL ser omitido.
3. WHEN não há atributos comportamentais THEN o campo SHALL ser `null` (ou ausente), sem quebrar o contrato.
4. O campo `badges` existente SHALL permanecer inalterado (retrocompatível com o header atual).

**Independent Test**: `GET /personas/{id}` de uma persona com atributos → JSON contém
`atributosComportamentais` com pares `{nome, valor}`.

---

## Edge Cases

- WHEN persona sem `atributos_comportamentais` THEN seção não renderiza e campo do detalhe é `null`.
- WHEN atributo com `valor` mas sem `nome` (ou vice-versa) THEN item omitido (não renderiza `Field` órfão).
- WHEN acesso direto por URL/reload THEN os dados vêm do próprio detalhe (`GET /personas/{id}`),
  independentes do `cluster` — sem regressão.

---

## Decisões

**D1 — Badges soltos do topo (recomendação, aguardando ok):** Mantidos **inalterados**. Eles são
um resumo curto e glanceável; a nova seção é a visão estruturada. Se houver preferência por
removê-los para evitar redundância, ajustar em 1 linha de `PersonaExplorerModal.tsx` (linhas 156-172).

---

## Design (inline)

**Fonte dos dados:** `dados.atributos_comportamentais` = `[{id, nome, valor}]` (já persistido).
Hoje `_perfil_from_dados` (`domain/persona_dados.py:223-232`) só extrai `valor` → `badges`.

**Backend (2 arquivos):**

1. `application/geracao/schemas_v3.py`
   - Novo sub-model `AtributoComportamentalDetalhe(BaseModel)` com `nome: str`, `valor: str`.
   - Em `PersonaDetalheResponse`: novo campo
     `atributosComportamentais: Optional[List[AtributoComportamentalDetalhe]] = None`.
2. `domain/persona_dados.py`
   - No dict de retorno de `_perfil_from_dados`, adicionar chave `atributosComportamentais`
     construída de `comportamentais_raw` (reusa a variável já lida na linha 225), incluindo só
     itens com `nome` e `valor` não-vazios; lista vazia → `None`.

**Frontend (2 arquivos):**

3. `apps/web/src/features/users/types.ts`
   - Em `PersonaProfile`: `atributosComportamentais?: { nome: string; valor: string }[];`.
4. `apps/web/src/components/shared/PersonaProfileSections.tsx`
   - Novo accordion "Dados comportamentais" (cópia do padrão firmográficos: `type="single"
     collapsible size="xs"`, `AccordionTrigger chevronPosition="left" variant="ghost"`,
     `<div className="grid grid-cols-1 gap-y-3">`), com um `<Field label={a.nome} value={a.valor} />`
     por item. Renderizado condicionalmente (`atributosComportamentais?.length`).
   - Posição: **antes** do bloco "Dados demográficos" (linha 45), como primeiro filho do
     container (linha 43).

---

## Requirement Traceability

| Requirement ID | Story | Arquivo(s) | Status |
| -------------- | ----- | ---------- | ------ |
| COMP-01 | P1 seção | `PersonaProfileSections.tsx` | Pending |
| COMP-02 | P1 seção (posição acima demográficos) | `PersonaProfileSections.tsx` | Pending |
| COMP-03 | P1 seção (condicional/omissão) | `PersonaProfileSections.tsx` | Pending |
| COMP-04 | P1 detalhe (campo `atributosComportamentais`) | `persona_dados.py`, `schemas_v3.py` | Pending |
| COMP-05 | P1 detalhe (omissão de itens inválidos) | `persona_dados.py` | Pending |
| COMP-06 | P1 tipo front | `types.ts` | Pending |

---

## Tasks (atômicas)

1. **[BE] Schema** — `schemas_v3.py`: `AtributoComportamentalDetalhe` + campo em
   `PersonaDetalheResponse`. _Done when:_ import OK, modelo valida `{nome, valor}`. (COMP-04)
2. **[BE] Projeção** — `persona_dados.py`: adiciona `atributosComportamentais` ao dict,
   filtrando itens sem `nome`/`valor`; vazio → `None`. _Done when:_ dict contém a chave. (COMP-04, COMP-05)
3. **[FE] Tipo** — `types.ts`: campo `atributosComportamentais?`. _Done when:_ typecheck limpo. (COMP-06)
4. **[FE] Seção** — `PersonaProfileSections.tsx`: accordion "Dados comportamentais" no
   formato firmográficos, acima de "Dados demográficos", condicional. _Done when:_ renderiza
   rótulo:valor acima da demografia; some quando vazio. (COMP-01, COMP-02, COMP-03)

**Gate:** typecheck web limpo nos arquivos tocados; `import personas_sinteticas_quali` OK;
verificação manual do JSON do detalhe + render da ficha.

---

## Success Criteria

- [ ] Ficha mostra "Dados comportamentais" (rótulo: valor) acima de "Dados demográficos".
- [ ] Formato idêntico ao de "Dados firmográficos".
- [ ] `GET /personas/{id}` retorna `atributosComportamentais`.
- [ ] Persona sem atributos: seção ausente, sem erro.
</content>
</invoke>
