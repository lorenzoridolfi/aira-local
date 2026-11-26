# Atributos custom (demográfico + firmográfico) ponta-a-ponta — Design

**Spec**: `.specs/features/personas-atributo-demografico-custom/spec.md`
**Context**: `.specs/features/personas-atributo-demografico-custom/context.md`
**Status**: Draft

---

## Estratégia central

Espelhar a máquina já comprovada dos **atributos comportamentais** (`atributos_comportamentais`), criando **duas** listas livres paralelas — `atributos_demograficos` e `atributos_firmograficos` — que percorrem: geração → persistência → contrato → projeção → ficha → PDF. Cada custom aparece na **seção correta** ("Dados demográficos" / "Dados firmográficos").

**Decisões-chave (baixo risco):**
1. **Atribuição determinística** do valor por persona — construída no loop de correção `_validar_e_corrigir_perfis` (mesmo padrão do loop comportamental, `gerador_personas.py:561-584`), **sem alterar o schema de saída do LLM** (`DemografiaIndividualV3`/`B2BPersonaV3`/`PersonaIndividualV3` intactos).
2. **`_indexar_atributos` fica intocado** (usado por `_inferir_tipo_publico`); um **novo helper** `_extrair_atributos_customizados` extrai os custom (demo + firmo) sem mexer nos call sites existentes.
3. **Roteamento firmográfico só do custom:** custom firmográfico tem `id ∉ B2B_IDS`. O frontend roteia **só esses** para uma categoria `firmograficos`; os B2B **padrão** (`id ∈ B2B_IDS`) continuam em `demograficos` → `_inferir_tipo_publico` e o mapeamento p/ campos fixos **não mudam**.
4. **`_normalizar_demograficos` intocado** — não roda no path `gerar-direto` (o botão "Gerar personas").
5. **Gate B2B case-insensitive** — `persona_dados.py:268` `tipo_publico=="B2B"` → `str(tipo_publico).strip().upper()=="B2B"` (corrige mem. `project_pdf_b2b_firmografico_case_gate` e garante a seção firmográfica).

**Definição de "custom":**
- Demográfico: categoria `demograficos`, `id ∉ _IDS_DEMOGRAFICOS_PADRAO` (∪ `_IDS_DEMOGRAFICOS_B2B`).
- Firmográfico: categoria `firmograficos` (por construção só custom; `B2B_IDS` são excluídos defensivamente).

**Rede de segurança (colisão de rótulo):** a projeção deduplica por **rótulo normalizado** contra os campos fixos da respectiva seção (demográficos fixos / 5 campos B2B fixos).

---

## Architecture Overview

```mermaid
graph TD
    FE1["Briefing: add atributo custom (Demográficos ou Profissional) + tags"] --> FE2["handleGenerate → mapChipsToAtributos"]
    FE2 -->|"custom b2b (id∉B2B_IDS) → categoria 'firmograficos'<br/>demográfico custom → 'demograficos'"| BE1["_gerar_perfis_basicos"]
    BE1 --> BE2["_validar_e_corrigir_perfis + _extrair_atributos_customizados<br/>→ p['atributos_demograficos'] / p['atributos_firmograficos']"]
    BE2 --> BE3["_worker_persona → persiste ambas as listas"]
    BE3 --> DB[("personas.dados JSONB")]
    DB --> BE4["perfil_detalhe: projeta atributosDemograficos/atributosFirmograficos<br/>+ dedupe + gate B2B case-insensitive"]
    BE4 --> FE3["Ficha: PersonaCoreDataAccordions<br/>Fields extras nas seções Demográficos / Firmográficos"]
    BE4 --> FE4["PDF: export-research-pdf.ts<br/>linhas extras nos blocos Demográficos / Firmográficos"]
```

---

## Code Reuse Analysis

| Componente | Location | Como usar |
| ---------- | -------- | --------- |
| Loop de correção comportamental (round-robin) | `gerador_personas.py:561-584` | Replicar p/ `atributos_demograficos` e `atributos_firmograficos` |
| `_indexar_atributos` / `_IDS_DEMOGRAFICOS_B2B` | `gerador_personas.py:388-418` | Referência de padrão + reusar o set B2B; NÃO modificar |
| Linha persist `atributos_comportamentais` | `persona_generation.py:240` | Espelhar 2 linhas |
| `atributos_comportamentais_frontend` | `domain/persona_dados.py:162-187` | Clonar p/ demo + firmo |
| Gate/projeção B2B | `domain/persona_dados.py:261-289` | Hardening do gate + append custom no "has content" |
| `AtributoComportamentalDetalhe {nome,valor}` | `schemas_v3.py:758-762` | Reusar p/ ambos os campos novos |
| Seção comportamental (Field rótulo:valor) | `PersonaCoreDataAccordions.tsx:27-42` | Padrão de render p/ Fields custom |
| Bloco demográfico/firmográfico do PDF | `export-research-pdf.ts:395-427` | Concatenar itens custom aos arrays |
| `B2B_IDS` | `map-atributos-to-chips.ts:4-10` | **Exportar** e reusar no roteamento `categoriaFor` |
| `categoriaFor` | `map-chips-to-atributos.ts:17-22` | Rotear custom b2b → `firmograficos` |
| Tipo `atributosComportamentais` / `b2b` | `features/users/types.ts:54,136` | Espelhar `atributosDemograficos`/`atributosFirmograficos` |

### Integration Points

| Sistema | Método |
| ------- | ------ |
| Contrato `GET /personas/{id}` | Novos campos opcionais `atributosDemograficos`, `atributosFirmograficos` (aditivos) |
| `personas.dados` (JSONB) | Novas chaves `atributos_demograficos`, `atributos_firmograficos` (aditivas; personas antigas → None) |
| Payload de geração | Nova categoria `firmograficos` (só custom b2b) |

---

## Components

### C1 — Geração: extração + atribuição determinística (backend)
- **Location**: `application/geracao/gerador_personas.py`
- **Mudanças**:
  - Constante `_IDS_DEMOGRAFICOS_PADRAO: set[str]` (ver Data Models) ∪ `_IDS_DEMOGRAFICOS_B2B`.
  - **Novo helper** `_extrair_atributos_customizados(atributos) -> Tuple[List, List]`: percorre `categorias`; para `"demograf" in cat_id` e `aid ∉ _IDS_DEMOGRAFICOS_PADRAO` → `demo_custom [{id,nome,tags}]`; para `"firmograf" in cat_id` e `aid ∉ B2B_IDS` → `firmo_custom [{id,nome,tags}]`. Preserva `nome`/rótulo. (`_indexar_atributos` e seus 2 call sites **intocados**.)
  - Em `_validar_e_corrigir_perfis` (após o loop comportamental `:584`): dois loops análogos que constroem `p["atributos_demograficos"]` e `p["atributos_firmograficos"]` (valor = `tags[i % len(tags)]`).
- **Reuses**: `gerador_personas.py:561-584`, `_norm`, `_IDS_DEMOGRAFICOS_B2B`.

### C2 — Persistência (backend)
- **Location**: `application/persona_generation.py:224-246`
- **Mudança**: adicionar `"atributos_demograficos": perfil.get("atributos_demograficos", [])` e `"atributos_firmograficos": perfil.get("atributos_firmograficos", [])` ao `dados_completos`.

### C3 — Contrato (backend)
- **Location**: `application/geracao/schemas_v3.py`
- **Mudança**: em `PersonaDetalheResponse` (`:779-808`): `atributosDemograficos` e `atributosFirmograficos: Optional[List[AtributoComportamentalDetalhe]] = None` (reusa o model `{nome,valor}`).

### C4 — Projeção + dedupe + gate B2B (backend)
- **Location**: `domain/persona_dados.py`
- **Mudanças**:
  - Novos helpers `atributos_demograficos_frontend` e `atributos_firmograficos_frontend` (clones de `:162-187`, lendo `dados.atributos_demograficos` / `dados.atributos_firmograficos`).
  - Dedupe por rótulo: demográfico vs rótulos fixos ("Idade", "Educação/Escolaridade", "Gênero", "Cargo", "Cidade", "Classe Social", "Bairro", "Renda Familiar", "Ocupação", "Filhos", "Estado Civil"); firmográfico vs 5 rótulos B2B fixos.
  - **Gate B2B** (`:268`): `str(tipo_publico).strip().upper() == "B2B"`.
  - Incluir `atributos_firmograficos` no gate de "tem conteúdo" da seção B2B (`:288`) e projetar `atributosFirmograficos` mesmo quando os 5 fixos vierem vazios (persona B2B).
  - Wiring: `atributosDemograficos` e `atributosFirmograficos` no dict de retorno de `perfil_detalhe`.
- **Reuses**: `atributos_comportamentais_frontend`, `titlecase_ptbr`, `_norm`.

### C5 — Roteamento firmográfico (frontend)
- **Location**: `apps/web/src/features/review/lib/map-chips-to-atributos.ts:17-22` (+ `export const B2B_IDS` em `map-atributos-to-chips.ts:4-10`)
- **Mudança**: `categoriaFor(chip)` recebe o chip; se `category === "b2b"` e `id ∉ B2B_IDS` → `{id:"firmograficos", nome:"Firmográficos"}`; se `b2b` e `id ∈ B2B_IDS` → `{id:"demograficos"}` (inalterado); `behavioral` → comportamentais; resto → demograficos.
- **Reuses**: `B2B_IDS`.

### C6 — Tipos (frontend)
- **Location**: `apps/web/src/features/users/types.ts`
- **Mudança**: `atributosDemograficos?: {nome,valor}[]` (espelha `:54`) e `atributosFirmograficos?: {nome,valor}[]` (top-level, ao lado de `b2b`).

### C7 — Ficha (frontend)
- **Location**: `apps/web/src/components/shared/PersonaCoreDataAccordions.tsx:44-87`
- **Mudanças**:
  - Bloco demográfico (`:44-67`): após os Fields fixos, mapear `user.atributosDemograficos` em `<Field>`.
  - Bloco firmográfico (`:70-87`): ajustar gate p/ `user.b2b || (user.atributosFirmograficos?.length ?? 0) > 0`; após os 5 Fields fixos, mapear `user.atributosFirmograficos` em `<Field>` (usar `user.b2b?.` com optional chaining nos fixos).
- **Reuses**: padrão comportamental `:35-37`, `Field`.

### C8 — PDF (frontend)
- **Location**: `apps/web/src/lib/export-research-pdf.ts:394-433`
- **Mudanças**:
  - Bloco demográfico (`:395-408`): concatenar `user.atributosDemograficos`.
  - Bloco firmográfico (`:419-427`): gate `user.b2b || user.atributosFirmograficos?.length`; concatenar `user.atributosFirmograficos`.
  - Exportar `buildPersonaCoreDataHtml` (ou sub-helper) para teste.
- **Reuses**: `buildFieldGrid`.

---

## Data Models

### Persistido em `personas.dados` (JSONB)
```jsonc
"atributos_demograficos": [ { "id": "estado-civil", "nome": "Estado civil", "valor": "Casado" } ],
"atributos_firmograficos": [ { "id": "faturamento-anual", "nome": "Faturamento anual", "valor": "R$ 10-50M" } ]
```

### `_IDS_DEMOGRAFICOS_PADRAO` (backend)
Alinhar com os defaults do frontend (`map-atributos-to-chips.ts` + defaults do briefing):
```
genero, faixa_etaria, faixas_etarias, geracoes, classe_social, classes_sociais,
renda_familiar, ocupacao, ocupacoes, localizacao, localizacoes, escolaridade,
estado_civil, presenca_de_filhos, bairro, cidade
```
∪ `_IDS_DEMOGRAFICOS_B2B` (`gerador_personas.py:418`): `setor_atividade, porte_empresa, autoridade_decisao, kpis_profissionais` (+ `cargo`).

### Contrato (resposta ficha)
```typescript
atributosDemograficos?: { nome: string; valor: string }[] | null
atributosFirmograficos?: { nome: string; valor: string }[] | null
```

---

## Error Handling Strategy

| Cenário | Tratamento | Impacto |
| ------- | ---------- | ------- |
| Atributo custom sem tags | Ignorado (filtro no helper) | Não aparece (correto) |
| LLM não produz valor | Round-robin garante um valor por persona | Sempre há valor |
| Item com `nome`/`valor` vazio | Filtrado na projeção | Sem linha vazia |
| Colisão de rótulo com campo fixo | Dedupe por rótulo (seção respectiva) | Sem duplicata |
| `tipo_publico` minúsculo/espaço | Gate `.strip().upper()` | Seção firmográfica renderiza |
| B2B custom padrão (`id ∈ B2B_IDS`) | Fica em `demograficos` → inferência + campos fixos | Sem regressão |
| Persona B2C | Bloco "Profissional" ausente no briefing | Sem firmográfico custom |
| Persona antiga (sem as chaves) | `dados.get(...)` → None | Retrocompat |

---

## Tech Decisions (não-óbvias)

| Decisão | Escolha | Racional |
| ------- | ------- | -------- |
| Atribuição do valor por persona | Determinística (loop correção) | Reusa round-robin; sem alterar schema LLM |
| Extração custom | Novo helper `_extrair_atributos_customizados` | `_indexar_atributos`/inferência intocados |
| Roteamento firmográfico | Só custom (`id ∉ B2B_IDS`) → `firmograficos` | Preserva B2B padrão em `demograficos` (inferência intacta) |
| Gate B2B | `.strip().upper()=="B2B"` | Corrige bug case-sensitive; habilita seção firmográfica |
| Model do contrato | Reusar `AtributoComportamentalDetalhe {nome,valor}` | Shape idêntico |
| Dedupe | Por rótulo, na projeção (1 lugar) | Ficha e PDF herdam a regra |

---

## Riscos

- **R1** — Alinhamento `_IDS_DEMOGRAFICOS_PADRAO` ↔ defaults frontend (mitigado por dedupe por rótulo).
- **R2** — Geração real depende de LLM+VPN (offline não roda); UAT do usuário, B2C **e** B2B.
- **R3** — `categoriaFor` agora depende do id → conferir que `B2B_IDS` exportado cobre todos os B2B padrão (senão um B2B padrão iria p/ `firmograficos`). Testado em T8.
- **R4** — Sub-agentes `[P]`: **não usar git stash** (mem. `feedback_parallel_agents_git_stash`); revisar `git diff` antes de commitar.
```
