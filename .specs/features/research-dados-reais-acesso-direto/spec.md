# Spec: `/quali/:id/research` carrega dados reais no acesso direto/reload

> Status: **DRAFT — aguardando aprovação antes do Design/Tasks/Execute**
> Criado em 2026-06-26. Tamanho: **Medium** (frontend `apps/web` apenas; backend já
> devolve `amostra` + `personas[].info`). Branch atual: `develop`.
>
> ⚠️ Esta spec **substitui o diagnóstico otimista** de
> `research-dados-amostra-reais` (e da memória `project_amostra_done_not_deployed`),
> que afirmava o feature "completo em develop". A investigação de 2026-06-26 sobre o
> **código real** mostrou que está quebrado no caminho de acesso por URL/reload.

## 1. Contexto e problema

Ao clicar **"Iniciar pesquisa"**, o app gera a entrevista via SSE
(`POST /personas/entrevistas/v2/gerar`) e navega para
`https://aira-plataform.mjvmobile.com.br/quali/{entrevistaId}/research`.

Nessa página, **três blocos de dados não carregam** quando a página é aberta
diretamente pela URL ou recarregada (cenário real, pois o `entrevistaId` está
persistido na URL):

1. **Informações demográficas** (aba "Dados da amostra" → bloco Demográficos)
2. **Informações contextuais/comportamentais** (mesma aba, blocos Contextuais e
   Comportamentais)
3. **Respostas individuais** (aba "Respostas individuais")

### 1.1 Diagnóstico (investigação 2026-06-26, sobre o código)

O `ResearchView` monta corretamente o objeto de dados
(`ResearchView.tsx:152`):

```ts
const data = entrevistaResultado ?? fetchedData ?? mockFallback;
```

- `entrevistaResultado` = resultado recebido **via SSE**, guardado em estado React
  **em memória** no contexto `useReview()` — **não é persistido**; some no reload /
  acesso direto.
- `fetchedData` = `GET /personas/entrevistas/{id}/resultados` — caminho do acesso
  direto/reload. **O backend já devolve `personas[].info` (com `escolaridade`) e
  `amostra { total, attributes[] }`** (`services/entrevista.py:202` `_agregar_amostra`,
  `:477` `_persona_info_from_dados`, `:517` monta o payload).

**O bug:** três entradas de UME do `ResearchView` são derivadas de **mock +
contexto de review**, e não do `data` já buscado. Quando não há contexto SSE
(acesso direto/reload), as fontes mock não casam com a entrevista real e tudo fica
vazio:

| Consumidor | Fonte hoje (errada) | Efeito no acesso direto |
|---|---|---|
| **Chips dos 3 blocos** (`attributeChips`, `:202-208`) | só `entrevistaResultado?.amostra` → fallback `MOCK_PERSONA_GROUPS.find(activeClusterId)` | `entrevistaResultado` undefined; cluster real ausente no mock → `attributeChips = []` → `chipsByBlock` vazio |
| **Gráficos demográficos** (`DemograficosBlock`, gate `hasChip` em `:73,136,177`) | dados reais via `dashboardUsers` (`:172`, ok), **mas gateados** pelos chips acima | sem chip de gate → gráficos não renderizam, mesmo com personas reais |
| **Respostas individuais** (`activeUsers`, `:167-170` → sidebar + `RespostasView`) | `INITIAL_USERS` (mock) filtrado por `groups` do contexto de review | sem review, `groups` = placeholders `group-1/2`; nenhum `clusterId` casa → `activeUsers = []` → `selectedUser = null` → `RespostasView` não renderiza (`:442`) |

Pontos adicionais confirmados no código:
- `dashboardUsers` (`:172-177`) **já** usa `data.personas` reais — só está sendo
  desperdiçado por causa do gate de chips vazio.
- `RespostasView` usa `data.personas` (real) **apenas no corpo** das respostas
  (`RespostasView.tsx:30-34,134`); o **cabeçalho** (avatar, nome, profissão, badges
  em `:76-97`) vem do `user` **mock** passado por `activeUsers`. Mesmo populando a
  lista, o header exibiria persona mock desalinhada do conteúdo real.
- `entrevistaPersonaToProfile` (`ResearchView.tsx:72-94`) já mapeia
  `genero→sexo`, `idade`, `escolaridade`, `classe`, `cidade`, `ocupacao→profissao`;
  campos sem origem (`estadoCivil`, `filhos`, `cargo`, …) saem como vazio/0.

### 1.2 Relação com prod (fora do escopo de código)

Em **produção** há, adicionalmente, um **gap de deploy**: a imagem antiga do
`api-personas` pode não emitir `amostra`/`personas` no formato atual. Mesmo com o
código corrigido, prod só popula após **promover homolog→prod**
(`api-personas` + `web`). Isso é ação de deploy, **não** entra nesta spec.

## 2. Objetivo

Fazer a página `/quali/:id/research` renderizar **dados reais** (demográficos,
contextuais/comportamentais e respostas individuais) **no acesso direto pela URL e
no reload**, derivando as entradas de UI do resultado já buscado (`data`), e
mantendo o **fallback mock** intacto para jornadas sem entrevista real (dev /
jornada-mãe sem `entrevistaId`).

## 3. Escopo

### Dentro do escopo (frontend `apps/web`)
- `attributeChips` derivado de `data?.amostra?.attributes` (cobre SSE **e**
  fetched), não só de `entrevistaResultado`.
- Lista de personas das respostas (`activeUsers` / `selectedUser` /
  `selectedUserIndex`) derivada de `data.personas` reais quando houver resultado
  real; fallback `INITIAL_USERS` quando não.
- `RespostasView`: cabeçalho (avatar, nome, profissão, badges) coerente com a
  persona **real** exibida no corpo (eliminar divergência mock↔real).
- Preservar o gate `hasChip` do `DemograficosBlock` funcionando com chips reais;
  garantir que os chips demográficos de gate (`sexo`, `idade`, `escolaridade`)
  cheguem (já vêm do backend em `amostra`).
- Testes `vitest` cobrindo: com `data.amostra`/`data.personas` (sem contexto SSE) →
  3 blocos e respostas renderizam reais; sem resultado real → mock; resultado real
  vazio (`isResultadoVazio`) → estado vazio coerente.

### Fora do escopo
- **Backend** `api-personas-sinteticas-quali`: nenhuma mudança — `amostra` e
  `personas[].info` já são retornados (P-anteriores). Apenas consumir.
- **Deploy/promover homolog→prod** (ação de infra; ver §1.2).
- Persistir `entrevistaResultado` do contexto SSE entre reloads (a solução é
  derivar do `fetchedData`, não cachear o contexto).
- `CrossChartSlot` / cruzamento de dimensões (permanece `chipIds={[]}`).
- Enriquecer `entrevistaPersonaToProfile` com campos sem origem no backend
  (`estadoCivil`, `filhos`, `cargo`, …) — degradam para vazio (sem regressão).

---

## 4. User Stories

### P1: Chips dos 3 blocos a partir do resultado buscado ⭐ MVP

**User Story:** Como usuário que abre `/quali/:id/research` por URL/reload, quero ver
os blocos Demográficos, Contextuais e Comportamentais com a composição real da
amostra, sem depender de ter acabado de clicar "Iniciar".

**Acceptance Criteria:**
1. WHEN `data` tem `amostra.attributes` (vindo de `fetchedData` **ou** do contexto
   SSE) THEN `attributeChips` SHALL ser `data.amostra.attributes`.
2. WHEN não há resultado real com `amostra` THEN SHALL manter o fallback
   `MOCK_PERSONA_GROUPS.find(activeClusterId)` atual (sem regressão para jornadas
   mock/dev).
3. WHEN `attributeChips` tem chips demográficos de gate (`sexo`/`idade`/
   `escolaridade`) THEN os gráficos do `DemograficosBlock` SHALL renderizar usando
   `dashboardUsers` (personas reais).
4. WHEN uma categoria não tem chips THEN o bloco SHALL exibir o estado vazio atual
   ("Nenhum atributo…"), sem quebrar.

**Independent Test:** stub de `useEntrevistaResultados` retornando `amostra` real,
**sem** `entrevistaResultado` no contexto → os 3 blocos renderizam chips/gráficos
reais. Sem `amostra` → mock.

---

### P2: Respostas individuais a partir das personas reais

**User Story:** Como usuário, quero ver a lista de personas reais que responderam e,
ao selecionar uma, ver cabeçalho e respostas coerentes — também no acesso direto.

**Acceptance Criteria:**
1. WHEN `data.personas` tem personas reais THEN a lista lateral de respostas
   (`activeUsers`/sidebar) SHALL ser derivada dessas personas (não de
   `INITIAL_USERS`), e a primeira SHALL ser auto-selecionada.
2. WHEN uma persona real é selecionada THEN `RespostasView` SHALL exibir cabeçalho
   (nome, profissão, idade, badges) **da mesma persona real** cujas respostas são
   listadas (sem divergência mock↔real).
3. WHEN não há resultado real THEN SHALL manter `INITIAL_USERS` + comportamento de
   match por nome/índice atual (sem regressão para jornadas mock).
4. WHEN `isResultadoVazio(fetchedData)` THEN SHALL exibir o estado vazio existente
   (`:294`), sem listar personas fantasma.

**Independent Test:** stub com `data.personas` reais, sem contexto SSE → sidebar
lista personas reais, seleção popula header+respostas coerentes. Resultado vazio →
estado vazio.

---

## 5. Edge cases

- WHEN abre por URL com `entrevistaId` válido e `GET /resultados` 200 com personas
  THEN demográficos/contextuais/comportamentais/respostas reais (sem SSE).
- WHEN abre sem `entrevistaId` (jornada mock) THEN 100% mock (zero regressão).
- WHEN `amostra` ausente mas `personas` presentes THEN respostas reais; blocos da
  amostra caem no fallback/estado vazio (degrade coerente).
- WHEN `personas` vazio / `isResultadoVazio` THEN estado vazio; sem persona mock
  fantasma na sidebar de respostas.
- WHEN persona real sem `escolaridade`/`classe` THEN badge/gráfico degrada para
  vazio, sem quebrar (campo `null`).

---

## 6. Riscos e itens p/ o Design

- **R1 — `activeUsers` é reusado em vários pontos** (`:258,315,337,349,437,466`):
  trocar sua fonte exige verificar todos os consumidores (sidebar mobile,
  dashboard, export). Decidir no Design: criar um `respostasUsers` derivado de
  `data.personas` separado de `activeUsers`, ou unificar.
- **R2 — Export PDF "Dados da amostra"/respostas** (`:258,466`): garantir que o
  export use a mesma fonte real (sem regressão).
- **R3 — `RespostasView` header**: hoje recebe `user: PersonaProfile`; mapear a
  persona real (`entrevistaPersonaToProfile`) para esse header ou refatorar a
  prop para a persona real.
- **R4 — `generateAvatar`** usa `user.sexo`/`user.idade`; garantir que venham da
  persona real mapeada.

---

## 7. Requirement Traceability

| ID | Story | Fase | Status |
|----|-------|------|--------|
| RAD-01 | P1: `attributeChips` ← `data.amostra.attributes` | Design | Pending |
| RAD-02 | P1: fallback mock preservado sem `amostra` | Design | Pending |
| RAD-03 | P1: gráficos demográficos reais sob gate de chip | Design | Pending |
| RAD-04 | P1: estados vazios por categoria sem quebra | Design | Pending |
| RAD-05 | P2: lista de respostas ← `data.personas` reais | Design | Pending |
| RAD-06 | P2: header do `RespostasView` coerente com persona real | Design | Pending |
| RAD-07 | P2: fallback `INITIAL_USERS` sem resultado real | Design | Pending |
| RAD-08 | P2: `isResultadoVazio` → estado vazio sem persona fantasma | Design | Pending |

**ID format:** `RAD-NN`. **Coverage:** 8 total, 0 mapeados a tasks.

## 8. Success Criteria

- [ ] Abrir `/quali/{id}/research` por URL/reload (sem SSE) → demográficos,
      contextuais/comportamentais e respostas individuais reais.
- [ ] Fallback mock intacto para jornadas sem `entrevistaId`.
- [ ] Cabeçalho e corpo das respostas referem-se à **mesma** persona real.
- [ ] Sem mudança de backend; nenhuma requisição extra além do `GET /resultados`.
- [ ] Gates: web `vitest` + `typecheck` verdes.

## 9. Referências `arquivo:linha`

**Frontend** (`apps/web/src/features/research`)
- `ResearchView.tsx:152` (`data`), `:167-177` (`activeUsers`/`dashboardUsers`),
  `:202-222` (`attributeChips`/`chipsByBlock`), `:240-246` (seleção de persona),
  `:294` (`isResultadoVazio`), `:430,437-446` (render dashboard/respostas),
  `:72-94` (`entrevistaPersonaToProfile`)
- `components/blocks/DemograficosBlock.tsx:22,73,136,177` (gate `hasChip`)
- `components/blocks/ContextuaisBlock.tsx`, `ComportamentaisBlock.tsx` (chip → `DimensionChart`)
- `components/RespostasView.tsx:30-34` (match persona real), `:76-97` (header mock),
  `:134` (corpo real)
- `services/entrevistas-api.ts:229-302` (`ResultadosApi`/`mapResultados`, já mapeia `amostra`)
- `hooks/use-entrevista-resultados.ts` (GET `/resultados`)

**Backend** (já pronto — só consumir)
- `services/entrevista.py:202` (`_agregar_amostra`), `:477` (`_persona_info_from_dados`),
  `:517` (monta `amostra` no payload de `resultados_entrevista`)

**Relacionado / a desconsiderar**
- `.specs/features/research-dados-amostra-reais/` — diagnóstico anterior afirmava
  "completo"; **incorreto** para o caminho fetched/reload (ver §1).
- Memória `project_amostra_done_not_deployed` — a corrigir após esta spec.
