# Spec: Briefing de personas deve iniciar com campos vazios

## Contexto / Problema

Ao abrir `http://localhost:5173/personas/briefing` em uma carga limpa (sem
`location.state`), o formulário aparece com **dados de demonstração
pré-preenchidos**. O esperado é que os campos iniciem vazios para o usuário
preencher do zero.

A origem **não** é API, localStorage nem store global — são **literais mock
hardcoded** no código.

### Causa raiz (arquivos)

- `apps/web/src/features/review/ReviewView.tsx:12-13` — fallback `??` com texto
  literal para `descricao` ("Adultos entre 25-55 anos...") e `objetivos`
  ("Mapear comportamentos de compra...").
- `apps/web/src/features/review/ReviewAttributesView.tsx:57,66` — `descricao`
  inicial herda esse literal (via prop `initialDescricao`).
- `apps/web/src/features/review/ReviewAttributesView.tsx:77,87,92` — estado de
  atributos inicia com `MOCK_ATTRIBUTES` (chips de demonstração).

## Decisões do usuário

- Zerar: **Perfil das personas** (descrição), **Objetivos** e **Atributos**
  (chips mock do passo seguinte).
- **Participantes** (slider): **manter o default em 12** — slider não tem estado
  "vazio"; só os textos e atributos ficam vazios.
- `MOCK_B2B_ATTRIBUTES` é regra de schema (campos obrigatórios B2B), **não** é
  demonstração → **manter** o comportamento do toggle de audiência.

## Requisitos

- **FR-01** — Ao abrir o briefing sem `location.state`, o campo "Perfil das
  personas" (descrição) deve iniciar vazio (`""`).
- **FR-02** — Ao abrir o briefing sem `location.state`, o campo "Objetivos" deve
  iniciar vazio (`""`).
- **FR-03** — O estado inicial de atributos (global e por grupo) deve iniciar
  vazio (`[]`), sem os chips `MOCK_ATTRIBUTES`.
- **FR-04** — O slider "Participantes" deve continuar iniciando em `12`.
- **FR-05** — Quando a página recebe `location.state` (fluxo de edição / vinda de
  outro passo), os valores recebidos continuam sendo respeitados (sem regressão).
- **FR-06** — O toggle de audiência B2B continua adicionando os campos
  obrigatórios `MOCK_B2B_ATTRIBUTES` (sem alteração de comportamento).

## Fora de escopo

- Persistência do briefing entre navegações.
- Alterar o fluxo de geração de atributos via API (`gerarAtributos`).

## Plano de alteração (preview)

1. `ReviewView.tsx:12` → `descricao={locationState?.descricao ?? ""}`
2. `ReviewView.tsx:13` → `objetivos={locationState?.objetivos ?? ""}`
3. `ReviewAttributesView.tsx:77` → `useState<AttributeChip[]>([])`
4. `ReviewAttributesView.tsx:87` → `groupAttributes[groupId] ?? []`
5. `ReviewAttributesView.tsx:92` → `fn(prev[groupId] ?? [])`
6. `ReviewAttributesView.tsx:8` → remover `MOCK_ATTRIBUTES` do import (passa a
   ficar sem uso), mantendo `MOCK_B2B_ATTRIBUTES`.

## Verificação

- Abrir `/personas/briefing` direto (carga limpa) → Perfil, Objetivos vazios;
  Participantes = 12.
- Avançar o briefing preenchido → atributos vêm da API normalmente.
- Selecionar audiência B2B → campos B2B obrigatórios continuam aparecendo.
- `pnpm` typecheck/lint sem erro de import não usado.
