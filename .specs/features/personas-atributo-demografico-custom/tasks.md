# Atributos custom (demográfico + firmográfico) ponta-a-ponta — Tasks

**Design**: `.specs/features/personas-atributo-demografico-custom/design.md`
**Status**: In Progress — T1–T7 ✅ implementadas, testadas e commitadas (branch `feat/personas-atributos-custom`); **T8 (UAT) pendente** (exige VPN + LLM no ambiente do usuário)

## Progresso
- ✅ T1 gera+persiste custom (9 testes) · commit `4d7db93b`
- ✅ T2 contrato (+campos) · commit `921515bf`
- ✅ T3 projeção+dedupe+gate B2B (46 testes em test_persona_dados) · commit `4e7c8dd3`
- ✅ T4 roteamento firmográfico FE (9 testes) · commit `c4d790b0`
- ✅ T5 tipos FE · commit `b5cf616d`
- ✅ T6 ficha (3 testes) · commit `2c7e41e1`
- ✅ T7 PDF (3 testes) · commit `867440fc`
- ⏳ T8 UAT (B2C + B2B) — pendente do usuário
- Gates: pytest unit 180 passed (+1 falha pré-existente conhecida); web typecheck limpo; 15 testes web novos verdes.

> Tasks agrupadas **por arquivo/camada** — cada task cobre demográfico **e** firmográfico quando tocam o mesmo arquivo (evita edições duplicadas e conflitos entre tasks paralelas).

---

## Execution Plan

### Phase 1 — independentes (paralelo)
```
T1 [P] BE geração+persistência (gerador + persona_generation)
T2 [P] BE contrato (schemas_v3)
T4 [P] FE roteamento (map-chips-to-atributos)
```

### Phase 2 — dependem do contrato/tipo
```
T2 ──┬──→ T3 [P] BE projeção (persona_dados)
     └──→ T5 [P] FE tipos (types.ts)
```

### Phase 3 — consumo frontend
```
T5 ──┬──→ T6 [P] FE ficha (PersonaCoreDataAccordions)
     └──→ T7 [P] FE PDF (export-research-pdf)
```

### Phase 4 — verificação
```
T1, T3, T4, T6, T7 ──→ T8 (UAT B2C + B2B)
```

---

## Task Breakdown

### T1: Geração determinística + persistência (demo + firmo) [P]

**What**: Extrair atributos custom (demográficos e firmográficos) e atribuir 1 valor/persona (round-robin) em `p["atributos_demograficos"]` e `p["atributos_firmograficos"]`; persistir ambas as listas.
**Where**:
- `apps/api-personas-sinteticas-quali/src/personas_sinteticas_quali/application/geracao/gerador_personas.py` (constante `_IDS_DEMOGRAFICOS_PADRAO`; novo helper `_extrair_atributos_customizados`; dois loops novos após `_validar_e_corrigir_perfis:584`; `_indexar_atributos` e call sites **intocados**)
- `apps/api-personas-sinteticas-quali/src/personas_sinteticas_quali/application/persona_generation.py:240` (persistir `atributos_demograficos` + `atributos_firmograficos`)
**Depends on**: None
**Reuses**: loop comportamental `gerador_personas.py:561-584`; `_IDS_DEMOGRAFICOS_B2B:418`; `B2B_IDS` (mesma lista); persist `persona_generation.py:240`
**Requirement**: DEMO-01, DEMO-02, DEMO-03, DEMO-04, FIRM-02, FIRM-03

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `_IDS_DEMOGRAFICOS_PADRAO` (padrão ∪ B2B) definido
- [ ] Payload com demográfico custom (id fora do padrão, cat `demograficos`) → perfis ganham `atributos_demograficos=[{id,nome,valor}]`
- [ ] Payload com firmográfico custom (cat `firmograficos`, id ∉ B2B_IDS) → perfis ganham `atributos_firmograficos=[{id,nome,valor}]`
- [ ] Atributo **padrão** (ex.: `genero`) ou **B2B padrão** (`setor_atividade`) NÃO entram nas listas custom (sem regressão)
- [ ] `_inferir_tipo_publico` inalterado (B2B padrão continua em `demograficos`)
- [ ] Atributo sem tags ignorado
- [ ] Ambas as listas persistidas em `dados_completos` espelhando `atributos_comportamentais`
- [ ] Gate check passa: `cd apps/api-personas-sinteticas-quali && pytest tests/unit`
- [ ] Test count: ≥142 passed (baseline; 1 falha pré-existente `test_personas_concurrency_sanitization` permitida — DK-REN-01) + novos verdes

**Tests**: unit — novo `tests/unit/test_gerador_atributos_custom.py` (demo custom; firmo custom; padrão/B2B-padrão não vazam; sem-tags; inferência intacta)
**Gate**: quick

**Verify**: `pytest tests/unit/test_gerador_atributos_custom.py -q` → verdes; perfil contém as duas listas só p/ ids custom.

**Commit**: `feat(personas-quali): gera e persiste atributos demográficos e firmográficos custom`

---

### T2: Campos no contrato da ficha (demo + firmo) [P]

**What**: Adicionar `atributosDemograficos` e `atributosFirmograficos: Optional[List[AtributoComportamentalDetalhe]] = None` ao `PersonaDetalheResponse`.
**Where**: `apps/api-personas-sinteticas-quali/src/personas_sinteticas_quali/application/geracao/schemas_v3.py:800`
**Depends on**: None
**Reuses**: `AtributoComportamentalDetalhe:758-762`, `atributosComportamentais:800`
**Requirement**: DEMO-05, FIRM-04

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Dois campos aditivos, opcionais, default `None` (retrocompat)
- [ ] `import` OK; `PersonaDetalheResponse` valida dict com e sem os campos
- [ ] Gate check passa: `cd apps/api-personas-sinteticas-quali && pytest tests/unit`
- [ ] Test count: ≥142 passed; nenhum teste removido

**Tests**: unit — coberto pelo round-trip da projeção em **T3** (schema data-only)
**Gate**: quick

**Verify**: `python -c "from personas_sinteticas_quali.application.geracao.schemas_v3 import PersonaDetalheResponse"` → sem erro.

**Commit**: `feat(personas-quali): adiciona atributos{Demograficos,Firmograficos} ao contrato`

---

### T3: Projeção + dedupe + gate B2B case-insensitive (backend)

**What**: Helpers de projeção para as duas listas, dedupe por rótulo, gate B2B case-insensitive, e inclusão do firmográfico custom no "tem conteúdo" da seção B2B.
**Where**: `apps/api-personas-sinteticas-quali/src/personas_sinteticas_quali/domain/persona_dados.py` (novos `atributos_demograficos_frontend`/`atributos_firmograficos_frontend` ~`:162`; gate `:268` → `.strip().upper()`; `:288` inclui firmo; wiring no return ~`:357`)
**Depends on**: T2
**Reuses**: `atributos_comportamentais_frontend:162-187`, `titlecase_ptbr`, `_norm`, projeção B2B `:261-289`
**Requirement**: DEMO-05, DEMO-07, DEMO-09, FIRM-04, FIRM-05

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `perfil_detalhe` retorna `atributosDemograficos` e `atributosFirmograficos` (`{nome,valor}`) das chaves persistidas
- [ ] Itens com `nome`/`valor` vazio filtrados
- [ ] Dedupe por rótulo: demográfico vs campos fixos; firmográfico vs 5 campos B2B fixos (DEMO-09)
- [ ] Gate B2B reconhece "b2b"/"B2B"/" B2B " (case-insensitive)
- [ ] Seção B2B tem conteúdo quando só há firmográfico custom (sem os 5 fixos)
- [ ] `dados` sem as chaves → listas `None` (retrocompat); rótulo `titlecase_ptbr`, valor `capitalize`
- [ ] Gate check passa: `cd apps/api-personas-sinteticas-quali && pytest tests/unit/test_persona_dados.py`
- [ ] Test count: 23 baseline + novos casos, verdes

**Tests**: unit — estender `tests/unit/test_persona_dados.py` (demo custom; firmo custom; vazios filtrados; dedupe; gate "b2b" minúsculo → b2b presente; None quando ausente)
**Gate**: quick

**Verify**: `pytest tests/unit/test_persona_dados.py -q` → verdes.

**Commit**: `feat(personas-quali): projeta atributos custom + corrige gate B2B case-insensitive`

---

### T4: Roteamento firmográfico no frontend [P]

**What**: `categoriaFor` roteia chips `b2b` com `id ∉ B2B_IDS` para categoria `firmograficos`; exportar `B2B_IDS`.
**Where**: `apps/web/src/features/review/lib/map-chips-to-atributos.ts:17-22` + `export const B2B_IDS` em `apps/web/src/features/review/lib/map-atributos-to-chips.ts:4-10`
**Depends on**: None
**Reuses**: `B2B_IDS`
**Requirement**: FIRM-01, FIRM-03

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Chip `b2b` id ∉ B2B_IDS → categoria `{id:"firmograficos", nome:"Firmográficos"}`
- [ ] Chip `b2b` id ∈ B2B_IDS → `demograficos` (inalterado)
- [ ] `behavioral` → comportamentais; demográfico → demograficos (inalterado)
- [ ] Gate check passa: `cd apps/web && pnpm test map-chips-to-atributos`
- [ ] Test count: baseline do arquivo + novos casos, verdes

**Tests**: unit — estender `apps/web/src/features/review/lib/__tests__/map-chips-to-atributos.test.ts` (firmográfico custom → `firmograficos`; B2B padrão → `demograficos`)
**Gate**: quick

**Verify**: `cd apps/web && pnpm test map-chips-to-atributos` → verde.

**Commit**: `feat(web): roteia atributos firmográficos custom para categoria própria`

---

### T5: Tipos `atributosDemograficos`/`atributosFirmograficos` (frontend)

**What**: Adicionar os dois campos opcionais `{nome,valor}[]` ao `PersonaProfile`.
**Where**: `apps/web/src/features/users/types.ts:54,136`
**Depends on**: T2
**Reuses**: `atributosComportamentais:54`
**Requirement**: DEMO-06, FIRM-05

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Dois campos opcionais adicionados espelhando o comportamental
- [ ] Gate check passa: `cd apps/web && pnpm typecheck` (0 erros nos arquivos tocados)

**Tests**: none — só tipo (sem runtime); validado por `typecheck`. Consumo testado em T6/T7.
**Gate**: build (typecheck)

**Verify**: `cd apps/web && pnpm typecheck` → sem novos erros.

**Commit**: `feat(web): tipa atributos{Demograficos,Firmograficos} no PersonaProfile`

---

### T6: Ficha — Fields custom nas seções Demográficos e Firmográficos [P]

**What**: Renderizar `atributosDemograficos` na seção demográfica e `atributosFirmograficos` na firmográfica (ajustando o gate da seção B2B).
**Where**: `apps/web/src/components/shared/PersonaCoreDataAccordions.tsx:44-87`
**Depends on**: T5
**Reuses**: padrão comportamental `:35-37`, `Field`
**Requirement**: DEMO-06, DEMO-07, FIRM-05

**Tools**: MCP: NONE · Skill: `aira-ux-writing` (rótulos)

**Done when**:
- [ ] Bloco demográfico: após fixos, mapeia `atributosDemograficos` (condicional a `?.length`)
- [ ] Bloco firmográfico: gate `user.b2b || atributosFirmograficos?.length`; após os 5 fixos, mapeia `atributosFirmograficos` (fixos com optional chaining `user.b2b?.`)
- [ ] Sem custom → só campos fixos
- [ ] Gate check passa: `cd apps/web && pnpm test PersonaCoreDataAccordions`
- [ ] Test count: baseline + novo teste, verdes

**Tests**: unit (Vitest jsdom) — novo `PersonaCoreDataAccordions.test.tsx` (demo custom na seção demográfica; firmo custom na firmográfica; B2C sem firmo; sem custom → ausentes)
**Gate**: quick

**Verify**: `cd apps/web && pnpm test PersonaCoreDataAccordions` → verde.

**Commit**: `feat(web): exibe atributos demográficos e firmográficos custom na ficha`

---

### T7: PDF — linhas custom nos blocos Demográficos e Firmográficos [P]

**What**: Concatenar `atributosDemograficos`/`atributosFirmograficos` aos blocos do PDF; expor `buildPersonaCoreDataHtml`.
**Where**: `apps/web/src/lib/export-research-pdf.ts:394-433`
**Depends on**: T5
**Reuses**: `buildFieldGrid`, blocos demográfico/firmográfico existentes
**Requirement**: DEMO-08, FIRM-05

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Bloco demográfico do HTML inclui itens `atributosDemograficos` (após fixos)
- [ ] Bloco firmográfico: gate `user.b2b || atributosFirmograficos?.length`; inclui itens custom (após fixos)
- [ ] Sem custom → blocos só com fixos
- [ ] `buildPersonaCoreDataHtml` exportado p/ teste
- [ ] Gate check passa: `cd apps/web && pnpm test export-research-pdf`
- [ ] Test count: baseline + novo teste, verdes

**Tests**: unit (Vitest) — novo `apps/web/src/lib/export-research-pdf.test.ts` (HTML contém linha demográfica custom; linha firmográfica custom p/ B2B; ausência quando vazio)
**Gate**: quick

**Verify**: `cd apps/web && pnpm test export-research-pdf` → verde.

**Commit**: `feat(web): inclui atributos demográficos e firmográficos custom no PDF`

---

### T8: UAT ponta-a-ponta (B2C + B2B)

**What**: Validar o fluxo real nos dois públicos.
**Where**: ambiente do usuário (VPN + LLM; cf. R2)
**Depends on**: T1, T3, T4, T6, T7
**Reuses**: —
**Requirement**: DEMO-01…09, FIRM-01…05 (success criteria)

**Tools**: MCP: NONE · Skill: `verify`

**Done when**:
- [ ] B2C: grupo com "Estado civil" custom → ficha e PDF exibem na seção "Dados demográficos"
- [ ] B2B: grupo com "Faturamento anual" custom → ficha e PDF exibem na seção "Dados firmográficos" (não na demográfica)
- [ ] Seção firmográfica renderiza mesmo com `tipo_publico` minúsculo
- [ ] Fixos + comportamentais inalterados; inferência B2B intacta (sem regressão)

**Tests**: none (UAT — geração real não roda offline)
**Gate**: build — `pnpm test && pnpm typecheck` (apps tocados)

**Verify**: rodar 1 geração B2C e 1 B2B; conferir ficha + PDF conforme success criteria.

---

## Parallel Execution Map
```
Phase 1:  ├── T1 [P] (BE gen+persist)   ├── T2 [P] (BE schema)   └── T4 [P] (FE routing)
Phase 2:  T2 ──┬── T3 [P] (BE projeção)   └── T5 [P] (FE tipos)
Phase 3:  T5 ──┬── T6 [P] (ficha)         └── T7 [P] (PDF)
Phase 4:  T1,T3,T4,T6,T7 ──→ T8 (UAT)
```
**Constraint (mem. `feedback_parallel_agents_git_stash`):** sub-agentes `[P]` NÃO usam `git stash`; revisar `git diff` de todos os arquivos antes de commitar após cada fase paralela.

---

## Pre-Approval Validation

### Check 1 — Task Granularity

| Task | Escopo | Status |
| ---- | ------ | ------ |
| T1: gen+persist custom | helper + 2 loops + 1 linha persist (1 conceito) | ✅ Granular (coeso) |
| T2: campos no contrato | 2 campos irmãos | ✅ Granular |
| T3: projeção+dedupe+gate | helpers + gate (1 arquivo, 1 conceito) | ✅ Granular |
| T4: roteamento FE | 1 função + export | ✅ Granular |
| T5: tipos FE | 2 campos de tipo | ✅ Granular |
| T6: ficha | 1 componente | ✅ Granular |
| T7: PDF | 1 função | ✅ Granular |
| T8: UAT | 1 validação | ✅ Granular |

### Check 2 — Diagram-Definition Cross-Check

| Task | Depends On (corpo) | Diagrama | Status |
| ---- | ------------------ | -------- | ------ |
| T1 | None | raiz | ✅ |
| T2 | None | raiz | ✅ |
| T3 | T2 | T2→T3 | ✅ |
| T4 | None | raiz | ✅ |
| T5 | T2 | T2→T5 | ✅ |
| T6 | T5 | T5→T6 | ✅ |
| T7 | T5 | T5→T7 | ✅ |
| T8 | T1,T3,T4,T6,T7 | →T8 | ✅ |

`[P]` sem dependência mútua: T1∥T2∥T4 ✅; T3∥T5 ✅; T6∥T7 ✅.

### Check 3 — Test Co-location Validation

| Task | Camada | Matriz exige | Task diz | Status |
| ---- | ------ | ------------ | -------- | ------ |
| T1 | api-personas (application/geração) | Unit (pytest) | unit | ✅ |
| T2 | api-personas (schema, data-only) | Unit (pytest) | unit via T3 | ✅ (sem lógica) |
| T3 | api-personas (domain projeção) | Unit (pytest) | unit | ✅ |
| T4 | web lib | Unit (Vitest) | unit | ✅ |
| T5 | web (tipo) | Unit → typecheck | none + typecheck | ✅ (só tipo) |
| T6 | web components | Unit (Vitest jsdom) | unit | ✅ |
| T7 | web lib | Unit (Vitest) | unit | ✅ |
| T8 | — (UAT) | none | none | ✅ |

> Nota T1: persistência do worker (`persona_generation._worker_persona`) faz I/O de DB, sem harness unit (integração é DB-bound, Concern #14). A forma persistida (`dados.atributos_{demograficos,firmograficos}`) é contratada pelo round-trip da projeção (T3, `dados` sintético idêntico ao persistido) e validada no UAT (T8) — sem código de produção sem verificação.

---

## Tools per Task (resumo)

| Task | MCP | Skill |
| ---- | --- | ----- |
| T1–T4 | NONE | NONE |
| T5 | NONE | NONE |
| T6 | NONE | `aira-ux-writing` |
| T7 | NONE | NONE |
| T8 | NONE | `verify` |
