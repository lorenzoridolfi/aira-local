# Spec: Citações por Bloco na Página Research

**ID:** research-citacoes-por-bloco
**Status:** especificado (revisado — abordagem LLM estruturada)
**Scope:** Large — backend (tipagem + schema DB + migration + endpoint) + frontend, ~8 tasks

---

## Diagnóstico

### Comportamento atual
Na página `/quali/:id/research`, o componente `SinteseBlocos` só renderiza pull-quotes se `bloco.citacoes.length > 0`. Na prática, `citacoes` é **sempre** `[]` porque:

1. `mapResultados` (`entrevistas-api.ts:281`) hardcoda `citacoes: []` para cada bloco.
2. `ResultadosApi` não tem campo de citações por bloco — o backend não retorna esse dado.
3. O backend `_sintetizar_entrevista_events` gera a síntese textual de cada bloco via `_llm_call` (**texto puro**), e o prompt do bloco (`services/entrevista.py:712-723`) **já foi alterado** para pedir as 3 melhores respostas verbatim — porém o retorno continua sendo tratado como texto livre, sem tipagem, então as citações ficam diluídas dentro da síntese e não são persistidas separadamente.
4. `SinteseEntrevista` (modelo DB) armazena apenas `bloco` + `sintese` (texto), sem campo de citações.

### Decisão de abordagem (substitui a heurística anterior)
A versão anterior desta spec propunha extração heurística sem LLM (selecionar respostas de 30-200 chars). **Essa abordagem foi descartada.** A extração passa a ser feita pelo **próprio LLM da síntese do bloco**, via saída estruturada (JSON tipado), aproveitando a chamada que já existe — sem chamada LLM adicional. Isso é mais fiel ao "as 3 melhores respostas que evidenciam o resumo do bloco".

### O que funciona hoje e não muda
`citacao_destaque` da `sintese_geral` (`_gerar_sintese_geral`) funciona corretamente e é renderizada em `SinteseGeralCard`. O padrão de validação de `persona_id` contra IDs reais (`entrevista.py:675`) será reaproveitado para os destaques de bloco.

---

## Objetivo

Tipar a saída da síntese de bloco para incluir até **3 destaques** (respostas verbatim das personas que melhor evidenciam o bloco), com atribuição de persona validada; persistir esses destaques no banco; e exibi-los como pull-quotes na coluna direita de cada bloco em `/research`.

---

## Requisitos

### R1 — Saída estruturada do LLM da síntese de bloco (backend)
Substituir, no loop de bloco de `_sintetizar_entrevista_events`, a chamada `_llm_call` (texto) por `_llm_call_json` com um schema Pydantic novo:

```python
class CitacaoBloco(BaseModel):
    texto: str        # resposta verbatim, copiada exatamente
    persona_id: str   # id da persona que deu a resposta

class SinteseBlocoOut(BaseModel):
    sintese: str                       # síntese analítica 3-5 frases (texto, como hoje)
    destaques: list[CitacaoBloco] = []  # até 3 melhores respostas verbatim
```

O prompt do bloco deve:
- Receber, junto de cada resposta, o `persona_id` e o nome da persona (ex.: `[persona_id | Nome] R: ...`).
- Pedir JSON com `sintese` + `destaques` (máx 3, de personas distintas, texto verbatim).

**Critério:** WHEN o LLM responde para um bloco THEN o sistema SHALL obter `sintese` (texto) e até 3 `destaques` tipados com `persona_id`.

### R2 — Validação de persona_id dos destaques (backend)
Após a chamada, validar cada `destaque.persona_id` contra o conjunto de `persona_id` reais daquele bloco (mesmo padrão de `citacao_destaque`). Destaques com `persona_id` inválido são descartados; limita-se a no máximo 3.

**Critério:** WHEN um destaque tem `persona_id` fora das personas do bloco THEN o sistema SHALL descartá-lo silenciosamente.

### R3 — `get_respostas_por_bloco` inclui persona (backend)
`db.get_respostas_por_bloco` passa a retornar também `persona_id` e `persona_nome` (via outerjoin com `Persona`, como em `get_respostas_entrevista_por_persona`), para alimentar o prompt e a validação.

### R4 — Coluna `citacoes` na tabela de síntese (backend)
Adicionar coluna `citacoes` (Text, nullable) em `personas.sinteses_entrevista` para guardar os destaques como JSON: `[{"texto": "...", "persona_id": "..."}]` ou `null`.

- Adicionar campo `citacoes` em `models.SinteseEntrevista`.
- Migration Alembic em `alembic/versions/` (default `null` para registros existentes).
- `db.salvar_sintese_entrevista(entrevista_id, bloco, sintese, citacoes=None)` persiste o JSON.

### R5 — `/resultados` retorna `citacoes_por_bloco` (backend)
`_agregar_resultados` carrega as citações por bloco (novo `db.get_citacoes_entrevista` → `{bloco: [{texto, persona_id}]}`) e `resultados_entrevista` inclui no retorno:

```python
"citacoes_por_bloco": { "Rotina": [{"texto": "...", "persona_id": "..."}], "Consumo": [], ... }
```

`db.get_sinteses_entrevista` permanece `{bloco: texto}` (consumido por `_gerar_sintese_geral` — **não alterar a forma**).

### R6 — `ResultadosApi` + `mapResultados` (frontend)
Adicionar campo opcional ao tipo `ResultadosApi` (`entrevistas-api.ts`):

```ts
citacoes_por_bloco?: Record<string, { texto: string; persona_id: string }[]>;
```

E em `mapResultados`, substituir `citacoes: []` por:

```ts
citacoes: api.citacoes_por_bloco?.[titulo] ?? [],
```

(O tipo `SinteseCitacao = { texto; persona_id }` já existe em `features/users/types.ts`.)

### R7 — UI renderiza pull-quotes sem regressão (frontend)
`SinteseBlocos.tsx:66-86` já está pronto: usa `citacao.persona_id` para achar avatar/nome da persona e renderiza a coluna direita só quando `citacoes.length > 0`. Após R6 os pull-quotes aparecem para blocos com destaques; blocos sem destaques permanecem sem a coluna.

---

## O que NÃO muda

- `generate_interview_responses_v2.py` — gera Q&A, não citações.
- `db.get_sinteses_entrevista` — forma `{bloco: texto}` preservada (compat `_gerar_sintese_geral`).
- `SinteseBlocos.tsx` / `BlocoRespostasPanel.tsx` — UI já pronta.
- `SinteseGeralCard` / `citacao_destaque` — inalterados.
- Entrevistas já sintetizadas — `citacoes` fica `null`; fallback `[]` no frontend basta; não é necessário re-sintetizar.

---

## Arquivos envolvidos

| Caminho | Mudança |
|---|---|
| `apps/api-personas-sinteticas-quali/services/entrevista.py` | schema `CitacaoBloco`/`SinteseBlocoOut`; loop de bloco usa `_llm_call_json`; validação persona_id; `_agregar_resultados`/`resultados_entrevista` incluem `citacoes_por_bloco` |
| `apps/api-personas-sinteticas-quali/db.py` | `get_respostas_por_bloco` (+persona); `salvar_sintese_entrevista` (+citacoes); novo `get_citacoes_entrevista` |
| `apps/api-personas-sinteticas-quali/models.py` | coluna `citacoes` em `SinteseEntrevista` |
| `apps/api-personas-sinteticas-quali/alembic/versions/XXX_add_citacoes_sintese_bloco.py` | nova migration |
| `apps/web/src/features/research/services/entrevistas-api.ts` | `ResultadosApi` + `mapResultados` |

---

## Verificação (Done When)

- [ ] Após `/sintetizar`, a coluna `citacoes` da tabela contém até 3 destaques com `persona_id` válido para blocos com respostas substantivas
- [ ] `/resultados` retorna `citacoes_por_bloco` com os destaques por bloco
- [ ] `/research` exibe pull-quotes (avatar + texto) à direita dos blocos com destaques
- [ ] Blocos sem destaques continuam sem a coluna direita (sem regressão visual)
- [ ] `_gerar_sintese_geral` continua funcionando (forma `{bloco: texto}` preservada)
- [ ] Entrevistas já sintetizadas (sem `citacoes`) funcionam sem erro (fallback `[]`)
- [ ] Testes existentes em `entrevistas-api.resultados.test.ts` continuam passando

---

## Requirement Traceability

| ID | Requisito | Camada | Status |
|---|---|---|---|
| RCB-01 | Schema tipado + `_llm_call_json` no loop de bloco | backend | Pending |
| RCB-02 | Validação de `persona_id` dos destaques | backend | Pending |
| RCB-03 | `get_respostas_por_bloco` inclui persona | backend | Pending |
| RCB-04 | Coluna `citacoes` + model + migration + `salvar_sintese_entrevista` | backend/db | Pending |
| RCB-05 | `get_citacoes_entrevista` + `citacoes_por_bloco` no `/resultados` | backend/db | Pending |
| RCB-06 | `ResultadosApi` + `mapResultados` | frontend | Pending |
| RCB-07 | UI sem regressão (verificação) | frontend | Pending |
