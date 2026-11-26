# Spec: "Dados da amostra" com dados reais na `/quali/research`

> Status: **DRAFT — aguardando aprovação antes do Design/Tasks/Execute**
> Criado em 2026-06-25. Tamanho: **Large** (backend api-personas-sinteticas-quali +
> frontend web; mudança de contrato do stream `/v2/gerar` + agregação + rewire da aba).
> Branch atual: `feature/entrevista-v2-stream-resultado-final`.

## 1. Contexto e problema

Na página `http://localhost:5173/quali/research`, ao iniciar a pesquisa, a aba
**"Dados da amostra"** não carrega dados reais — fica vazia (ou mostra mock que não
corresponde ao grupo da pesquisa). O usuário levantou a hipótese de que a geração
desses dados estaria no script `generate_interview_responses_v2.py`.

### 1.1 Diagnóstico (investigação 2026-06-25)

**Hipótese do script: REFUTADA.** `generate_interview_responses_v2.py`
(`apps/api-personas-sinteticas-quali/metodologia_testes/`) é uma **ferramenta CLI
standalone de metodologia/testes** — não é deployada nem invocada pelo botão
"Iniciar pesquisa". Ela gera **apenas respostas por persona**
(`{persona_id, persona_nome, respostas: {blocos:[...]}}`); **nenhum** dado
demográfico/atributo agregado. O fluxo real do produto é
`POST /personas/entrevistas/v2/gerar` (SSE) → `services/entrevista.py` →
`resultados_entrevista`.

**Causa real:** a aba "Dados da amostra" (`ResearchView` → `ResearchDashboard`) é
alimentada **100% por mock**, em duas frentes independentes:

1. **`chipsByBlock`** (atributos demográficos/contextuais/comportamentais que
   gateiam/preenchem os gráficos) ← `MOCK_PERSONA_GROUPS.find(g => g.id === activeClusterId)?.attributes`
   (`ResearchView.tsx:168-186`). Numa pesquisa real, `activeClusterId` é o id do
   grupo real, que **não existe** em `MOCK_PERSONA_GROUPS` → `attributeChips = []`
   → os 3 blocos exibem "Nenhum atributo…".
2. **`users`** passados ao `DemograficosBlock` (que computa as distribuições de
   gênero/idade/escolaridade on-the-fly) ← `INITIAL_USERS` (mock), **não** as
   personas reais que responderam.

**Os dados existem no backend, mas não chegam à tela:**

| Bloco | Fonte real persistida | Estado hoje |
|---|---|---|
| Demográficos | `persona.dados` por persona (gênero, idade, escolaridade, ocupação, cidade, classe) | `personas[].info` no stream traz só 6 campos parciais (**sem `escolaridade`**); o gráfico usa `INITIAL_USERS` mock |
| Comportamentais | `persona.dados.perfil_basico.atributos_comportamentais[]` `{id, nome, valor}` (tag escolhida por persona) | não lido; chips vêm do mock |
| Contextuais | matriz do briefing do grupo em `persona.dados.perfil_basico.atributos_definidos.categorias[id="contextuais"]`; Etapa 2 unifica contextuais dentro de `atributos_comportamentais` | não lido; chips vêm do mock; **distribuição por persona pode não existir** (ver Risco R1) |

> A categoria de cada atributo (demográfico/contextual/comportamental) é resolvível
> por `atributos_definidos.categorias[].id`; o valor escolhido por persona vem de
> `atributos_comportamentais[].valor`. Cruzando os dois, é possível agregar
> distribuições reais por atributo.

## 2. Objetivo

Fazer a aba **"Dados da amostra"** renderizar **dados reais** das personas que
participaram da entrevista, nos **3 blocos** (Demográficos, Contextuais e
Comportamentais), eliminando a dependência de `MOCK_PERSONA_GROUPS` e `INITIAL_USERS`
para pesquisas reais — entregue pelo **próprio stream `/v2/gerar`** (sem chamada
HTTP adicional), preservando o fallback mock quando não há entrevista real.

## 3. Decisões (confirmadas com o usuário — 2026-06-25)

- **D1 — Agregação no backend:** `resultados_entrevista`/`_agregar_resultados`
  calcula a composição da amostra a partir das personas reais e devolve um **novo
  campo `amostra`** no payload do evento `resultado` de `/v2/gerar` (e, por
  consistência, em `GET /resultados`). Autoritativo, testável em pytest, reusável
  pelo export PDF.
- **D2 — Cobertura dos 3 blocos:** Demográficos **+** Contextuais **+**
  Comportamentais usam dados reais.
- **D3 — Campos completos da persona:** estender a extração demográfica
  (`_persona_info_from_dados` ou reuso de `_perfil_from_dados` em `db.py`) para
  expor os campos que os gráficos exigem — em especial **`escolaridade`** (hoje
  ausente), além de gênero, idade, ocupação, cidade, classe.

## 4. Escopo

### Dentro do escopo
- **Backend** (`apps/api-personas-sinteticas-quali`):
  - Ler, por persona da entrevista, `perfil_basico.atributos_comportamentais` e
    `perfil_basico.atributos_definidos` de `persona_dados`.
  - Agregar distribuições reais por atributo e montar o campo **`amostra`** (ver §6).
  - Enriquecer `personas[].info` com os campos demográficos completos (D3).
  - Incluir `amostra` no payload de `resultados_entrevista` (stream `resultado` +
    `GET /resultados`).
  - Testes em `tests/test_entrevista_resultados.py` cobrindo `amostra`.
- **Frontend** (`apps/web`):
  - Tipar `amostra` em `ResultadosApi` e mapear em `mapResultados` →
    `EntrevistaResultado`.
  - `ResearchView`: derivar `chipsByBlock` e os `users` do dashboard a partir do
    resultado real (quando houver), em vez de `MOCK_PERSONA_GROUPS`/`INITIAL_USERS`.
  - Manter **fallback mock** quando não há resultado real (jornadas/dev).

### Fora do escopo
- Alimentar a **lista de personas da sidebar/abas** (`INITIAL_USERS`) com dados
  reais fora do dashboard — a aba "Respostas individuais" já tem trilha própria
  (`research-resultados-reais`); aqui só o **dashboard** consome personas reais.
- Persistir uma nova tag contextual por persona na **geração de personas** (Etapa 2)
  caso ela não exista — ver Risco R1; o tratamento é degradar, não alterar o gerador.
- `CrossChartSlot` (cruzamento de dimensões) — permanece como está (`chipIds={[]}`).
- Alterar o script `generate_interview_responses_v2.py` (não participa do fluxo).
- `sintese_geral` e demais campos do `resultado` (já entregues em specs anteriores).

---

## 5. User Stories

### P1: Backend devolve `amostra` agregada no `resultado` ⭐ MVP

**User Story:** Como o frontend da `/quali/research`, quero que o evento `resultado`
do stream `/v2/gerar` traga um campo `amostra` com a composição real das personas
que responderam, para renderizar os 3 blocos sem mock e sem requisição extra.

**Acceptance Criteria:**
1. WHEN `/v2/gerar` conclui e emite `resultado` THEN o payload SHALL conter
   `amostra: { total, attributes[] }`, com `total` = nº de personas com respostas e
   `attributes[]` no formato `AttributeChip` (`{ id, label, value, type, category, source }`).
2. WHEN há atributos comportamentais por persona THEN cada atributo SHALL virar um
   chip `category:"behavioral"` cujo `value` expressa a **distribuição real** das
   tags escolhidas (ex.: `"Maximizador (62%), Satisfeito (38%)"`), com `type:"list"`
   e `source:"ai"`.
3. WHEN um atributo do briefing é da categoria contextual THEN o chip
   correspondente SHALL ter `category:"contextual"` (distribuição real quando
   houver valor por persona; ver R1 para o degrade).
4. WHEN as personas têm dados demográficos THEN `amostra.attributes` SHALL incluir
   os chips demográficos que **gateiam** os gráficos do bloco (no mínimo `sexo`,
   `idade`, `escolaridade`) com `category:"demographic"`.
5. WHEN `persona_dados` não tem `atributos_definidos`/`atributos_comportamentais`
   (personas legadas) THEN o backend SHALL degradar sem erro
   (`amostra.attributes` sem os chips ausentes), nunca lançar 500.
6. WHEN `GET /personas/entrevistas/{id}/resultados` é chamado após a geração THEN
   SHALL retornar o mesmo `amostra` (paridade stream ↔ REST).

**Independent Test:** fixture de entrevista com ≥2 personas com
`atributos_comportamentais` e demografia → `resultados_entrevista` retorna `amostra`
com `total` correto, chips comportamentais com percentuais somando ~100% e chips
demográficos presentes. Persona sem atributos → degrade sem erro.

---

### P2: Backend enriquece `personas[].info` (campos completos)

**User Story:** Como o `DemograficosBlock`, preciso que cada persona traga
escolaridade (e demais campos demográficos), para computar as distribuições reais
de gênero/idade/escolaridade.

**Acceptance Criteria:**
1. WHEN `resultado`/`/resultados` retorna `personas[]` THEN cada `info` SHALL
   incluir, além de `genero, idade, ocupacao, cidade, classe`, o campo
   **`escolaridade`** (quando disponível em `persona_dados`).
2. WHEN um campo demográfico não existe em `persona_dados` THEN SHALL vir `null`
   (sem quebrar o contrato existente).
3. WHEN o contrato é estendido THEN os campos atuais SHALL permanecer
   retrocompatíveis (sem remoção/renome).

**Independent Test:** persona com escolaridade em `persona_dados` → `info.escolaridade`
preenchido; sem escolaridade → `null`. Testes atuais de shape continuam verdes.

---

### P3: Frontend renderiza o dashboard com a `amostra` real

**User Story:** Como usuário, quero ver na aba "Dados da amostra" a composição real
das personas que responderam, não dados mock.

**Acceptance Criteria:**
1. WHEN o `resultado` real chega ao `ReviewContext` (via stream) THEN `ResearchView`
   SHALL derivar `chipsByBlock` de `entrevistaResultado.amostra.attributes` (em vez
   de `MOCK_PERSONA_GROUPS`), e os `users` do `ResearchDashboard` das personas reais
   (mapeadas para `PersonaProfile` com `sexo/idade/escolaridade`).
2. WHEN os dados reais existem THEN os 3 blocos (Demográficos, Contextuais,
   Comportamentais) SHALL refletir a amostra real; gráficos sem chip
   correspondente permanecem ocultos (comportamento atual de `hasChip`).
3. WHEN **não** há resultado real (sem `amostra`) THEN SHALL manter o **fallback
   mock** atual (lookup em `MOCK_PERSONA_GROUPS`/`INITIAL_USERS`), sem regressão.
4. WHEN `amostra.attributes` está vazio para uma categoria THEN o bloco SHALL
   exibir o estado vazio existente ("Nenhum atributo…"), sem quebrar.
5. WHEN o export PDF "Dados da amostra" é acionado com dados reais THEN SHALL
   exportar a amostra real (sem regressão do export atual).

**Independent Test:** com `entrevistaResultado.amostra` stub → dashboard renderiza
chips/gráficos reais nos 3 blocos; sem `amostra` → mock; categoria vazia → estado
vazio. `vitest` + `typecheck` verdes.

---

## 6. Contrato do campo `amostra` (evento `resultado` e `GET /resultados`)

Superconjunto aditivo do payload atual (`research-resultados-reais` +
`entrevista-v2-stream-resultado-final`). Não remove nem renomeia campos.

```typescript
amostra: {
  total: number;                 // nº de personas com respostas na entrevista
  attributes: Array<{
    id: string;                  // id do atributo (ex.: "sexo", "idade", "estilo_decisao")
    label: string;               // rótulo legível (ex.: "Gênero", "Estilo de decisão")
    value: string;               // distribuição/resumo (ex.: "Maximizador (62%), Satisfeito (38%)")
    type: "range" | "list" | "boolean" | "freetext";
    category: "demographic" | "contextual" | "behavioral";
    source: "schema" | "ai";
  }>;
};
```

- **Demográficos:** chips de gate (`sexo`, `idade`, `escolaridade`, …) — as
  distribuições numéricas dos gráficos são computadas no front a partir das
  personas reais enriquecidas (P2). *(Se preferir agregar 100% no backend e
  refatorar `DemograficosBlock`, decidir no Design — ver D-A.)*
- **Comportamentais/Contextuais:** chips com `value` já agregado (distribuição real
  por tag), consumidos por `DimensionChart` (parser de `value`).

### Posição na sequência SSE (inalterada, só o payload do `resultado` cresce)
```
iniciada → progress(geracao)* → progress(sintese)* → progress(sintese_geral)
        → resultado { ...ResultadosApi, sintese_geral, amostra }   // + amostra
```

---

## 7. Edge cases

- WHEN nenhuma persona tem `atributos_comportamentais` THEN os blocos
  Comportamentais/Contextuais ficam vazios (estado "Nenhum atributo…"); Demográficos
  ainda renderiza se houver demografia.
- WHEN uma tag aparece em parte das personas THEN os percentuais são sobre `total`
  de personas da amostra (não sobre quem tem a tag) — decidir denominador no Design
  (ver R1/D-B).
- WHEN `persona_dados` é JSON inválido/ausente THEN a persona é ignorada na
  agregação (best-effort), sem 500 (padrão de `_persona_info_from_dados`).
- WHEN a entrevista não tem respostas THEN `amostra.total = 0` e `attributes = []`;
  o dashboard mostra estado vazio coerente.
- WHEN o usuário abre `/quali/research` por jornada mock (sem `entrevistaId`) THEN
  segue 100% mock (zero regressão).

---

## 8. Riscos e itens a resolver no Design

- **R1 (alto) — Distribuição contextual por persona:** a Etapa 2 da geração unifica
  contextuais dentro de `atributos_comportamentais`; **confirmar** se atributos da
  categoria `contextuais` recebem `valor` por persona. Se **não**, opções:
  (a) classificar cada item de `atributos_comportamentais` pela categoria via
  `atributos_definidos` e agregar igual (preferido se houver `valor`);
  (b) para contextuais sem valor por persona, exibir só as tags do briefing (sem
  distribuição) ou ocultar o bloco. **Decidir no Design.**
- **R2 — Personas legadas sem `atributos_definidos`:** garantir degrade (P1-AC5).
- **R3 — Mapear personas reais → `PersonaProfile`:** o `DemograficosBlock` espera
  `PersonaProfile` (`sexo`, `idade`, `escolaridade`); confirmar nomes de campos
  (`genero` no backend vs `sexo` no front) no mapper.
- **D-A — Local da agregação demográfica:** chips de gate + cálculo no front
  (menor churn, reusa gráficos) **vs** distribuições demográficas também no
  `amostra` (consistência total com D1, exige refatorar `DemograficosBlock`).
- **D-B — Denominador dos percentuais** comportamentais/contextuais (sobre `total`
  vs sobre quem tem a tag).

---

## 9. Requirement Traceability

| ID | Story | Fase | Status |
|----|-------|------|--------|
| AMO-01 | P1: campo `amostra {total, attributes[]}` no `resultado` | Design | Pending |
| AMO-02 | P1: agregação real de chips comportamentais (distribuição de tags) | Design | Pending |
| AMO-03 | P1: chips contextuais (categoria via `atributos_definidos`; R1) | Design | Pending |
| AMO-04 | P1: chips demográficos de gate (`sexo/idade/escolaridade`) | Design | Pending |
| AMO-05 | P1: degrade sem 500 p/ personas sem atributos | Design | Pending |
| AMO-06 | P1: paridade `amostra` em `GET /resultados` | Design | Pending |
| AMO-07 | P2: `personas[].info.escolaridade` + campos completos | Design | Pending |
| AMO-08 | P2: retrocompat dos campos de `info` | Design | Pending |
| AMO-09 | P3: `ResearchView` deriva `chipsByBlock` da `amostra` real | Design | Pending |
| AMO-10 | P3: `users` do dashboard = personas reais (PersonaProfile) | Design | Pending |
| AMO-11 | P3: fallback mock sem `amostra`; estados vazios | Design | Pending |
| AMO-12 | P3: `ResultadosApi.amostra` + `mapResultados` | Design | Pending |

**ID format:** `AMO-NN`. **Coverage:** 12 total, 0 mapeados a tasks.

## 10. Success Criteria

- [ ] Pesquisa real → aba "Dados da amostra" mostra os 3 blocos com composição real;
      **uma** requisição de geração (sem GET extra), zero mock para grupo real.
- [ ] `amostra` presente no `resultado` e em `GET /resultados` (paridade); degrade
      sem 500 para personas legadas.
- [ ] `personas[].info` inclui `escolaridade`; retrocompatível.
- [ ] Fallback mock intacto para jornadas sem entrevista real.
- [ ] Gates: backend `pytest` (incl. novo teste de `amostra`); web `vitest` + `typecheck` verdes.

## 11. Referências `arquivo:linha`

**Frontend**
- Aba/dashboard: `apps/web/src/features/research/ResearchView.tsx:165-191,337,382-393`
- `ResearchDashboard`: `apps/web/src/features/research/components/ResearchDashboard.tsx`
- Blocos: `.../components/blocks/DemograficosBlock.tsx` (computa de `users`, gate `hasChip`),
  `ContextuaisBlock.tsx`, `ComportamentaisBlock.tsx` (puro chip → `DimensionChart`)
- Tipos: `AttributeChip` em `apps/web/src/features/review/types.ts:3-10`;
  `EntrevistaResultado`/`ResultadosApi` em `apps/web/src/features/users/types.ts` e
  `apps/web/src/features/research/services/entrevistas-api.ts:229-287` (`mapResultados`)
- Stream/tipos SSE: `apps/web/src/features/research/services/entrevistas-gerar-sse.ts:36-55`
- Hook do `resultado`: `apps/web/src/features/forms/hooks/use-iniciar-pesquisa.ts:62-92`
- Mock a substituir: `apps/web/src/mocks/persona-groups-mock-data.ts` (`MOCK_PERSONA_GROUPS.attributes`)

**Backend** (`apps/api-personas-sinteticas-quali`)
- Rota: `routes/entrevistas.py:48-65` (`/entrevistas/v2/gerar`)
- Stream/montagem do `resultado`: `services/entrevista.py:668-755` (`gerar_entrevista_stream`),
  `:403-415` (`resultados_entrevista`), `:356-` (`_agregar_resultados`),
  `:180-198` (`_persona_info_from_dados` — estender p/ escolaridade)
- Fonte dos atributos: `persona.dados.perfil_basico.atributos_comportamentais`
  (`schemas_personas.py:67-98`, `AtributoEscolhido {id,nome,valor}`) e
  `…atributos_definidos.categorias[]` (`schemas_personas.py:32-60`, `Categoria/AtributoTag`)
- Reuso possível: `db.py:147-330` (`_perfil_from_dados` — perfil completo)
- Testes: `tests/test_entrevista_resultados.py:37-88`

**Não impactado / refutado**
- `metodologia_testes/generate_interview_responses_v2.py` — ferramenta CLI; não
  participa do fluxo (hipótese inicial refutada).
