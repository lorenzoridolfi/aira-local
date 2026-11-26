# Tasks — Persistir entrevista e questionário ao gerar via IA

> ⛔ **REVERTIDA (2026-06-15).** Tasks T1–T3 foram implementadas e depois **revertidas** (`git restore`)
> a pedido do usuário — ver banner em `spec.md`. Nada a executar.

**Feature:** `quali-persistir-entrevista-questionario`
**Status:** ⛔ Revertida

## T1 — Backend: db.py + schemas.py [P]

**O que:** Adicionar helper de persistência em `db.py`; adicionar response model em `schemas.py`;
filtrar linhas-esqueleto (`persona_id IS NULL`) nas queries de resultados.

**Onde:**
- `apps/api-personas-sinteticas-quali/db.py`
- `apps/api-personas-sinteticas-quali/schemas.py`

**Depende de:** nada

**O que adicionar em `db.py`:**

Nova função `criar_entrevista_com_questionario(entrevista_id, nome, criado_em, roteiro_normalizado, user_id, tenant_id)`:
- Abre UMA sessão e persiste em atomicidade: 1 `Entrevista` (status=`pendente`, arquivo_path=None,
  roteiro=`json.dumps(roteiro_normalizado)`) + N `RespostaEntrevista` (por item de `roteiro_normalizado`,
  `persona_id=None`, `resposta=None`).

Adicionar `.where(RespostaEntrevista.persona_id.isnot(None))` nas seguintes funções:
- `get_respostas_paginadas` (stmt principal)
- `get_respostas_entrevista_por_persona` (stmt principal)
- `count_respostas_entrevista` (select count)
- `count_perguntas_distintas_entrevista` (select count distinct pergunta)
- `get_blocos_entrevista` (select distinct bloco)
- `get_entrevista_completa_para_pdf` (query respostas_rows)

**O que adicionar em `schemas.py`:**

```python
class GerarQuestionarioResult(BaseModel):
    """Response de /questionarios/gerar com persistência: inclui entrevista criada + roteiro."""
    entrevista_id: str
    blocos: List[BlocoRoteiroInput]
```

**Done when:** Novo helper existe; filtros aplicados; `GerarQuestionarioResult` existe.
**Gate:** `python -c "import db, schemas; print('ok')"` no diretório do app.

---

## T2 — Backend: service + route [após T1]

**O que:** Orquestrar no service; atualizar a rota para persistir e retornar `entrevista_id`.

**Onde:**
- `apps/api-personas-sinteticas-quali/services/questionario.py`
- `apps/api-personas-sinteticas-quali/routes/questionarios.py`

**Depende de:** T1

**O que alterar em `services/questionario.py`:**

Nova função `criar_entrevista_com_questionario(objetivo, grupo_nome, contexto, *, nome, user_id, tenant_id, provider) -> Tuple[str, RoteiroEstruturadoInput]`:
1. Chama `gerar_questionario(...)` — se levantar exceção, propaga (sem escrever em DB).
2. Normaliza roteiro: `[{bloco: titulo_bloco, pergunta: p} for bloco in roteiro.blocos for p in bloco.perguntas]`.
3. Gera `entrevista_id = str(uuid.uuid4())`, `criado_em = datetime.now().isoformat()`.
4. Chama `db.criar_entrevista_com_questionario(...)`.
5. Retorna `(entrevista_id, roteiro)`.

Imports necessários: `import json, uuid; from datetime import datetime; import db`.

**O que alterar em `routes/questionarios.py`:**
- Importar `get_resolved_tenant_id` de `auth_dependency`.
- Importar `GerarQuestionarioResult` de `schemas`.
- Importar `criar_entrevista_com_questionario` do service.
- Adicionar `tenant_id: str = Depends(get_resolved_tenant_id)` ao endpoint.
- Alterar `response_model` para `GerarQuestionarioResult`.
- Dentro do try: chamar `criar_entrevista_com_questionario`; retornar
  `GerarQuestionarioResult(entrevista_id=eid, blocos=roteiro.blocos)`.
- Comentário do docstring: remover "efêmero", refletir nova responsabilidade.

**Done when:** `POST /questionarios/gerar` cria entrevista + insere linhas; resposta inclui `entrevista_id`.
**Gate:** testes do app passam / import funciona.

---

## T3 — Frontend: tipos + hook + view [P com T1]

**O que:** Atualizar o tipo de resposta da API; propagar `entrevista_id`; guardar no `review`.

**Onde:**
- `apps/web/src/features/quali-research/services/questionario-api.ts`
- `apps/web/src/features/quali-research/hooks/use-criar-questionario.ts`
- `apps/web/src/providers/ReviewContext.tsx`
- `apps/web/src/features/quali-research/QualiResearchView.tsx`

**Depende de:** nada (tipagem; backend é validado em runtime)

### `questionario-api.ts`
- Renomear `RoteiroEstruturado` → manter ou adicionar `GerarQuestionarioResult` com `entrevista_id: string` + `blocos: RoteiroBloco[]`.
- Alterar tipo de retorno de `questionarioApi.gerar` para `GerarQuestionarioResult`.

### `ReviewContext.tsx`
- Adicionar campo `entrevistaId?: string` em `GroupObjective`.

### `use-criar-questionario.ts`
- Criar interface `CriarQuestionarioResult { blocks: QuestionnaireBlock[]; entrevistaIds: Array<{ groupId: string; entrevistaId: string }> }`.
- Alterar `mutationFn` para retornar `CriarQuestionarioResult`:
  - Renomear var `roteiros` → `resultados` (para clareza).
  - Extrair `entrevistaIds` de `resultados[gi].entrevista_id`.
  - Retornar `{ blocks, entrevistaIds }`.

### `QualiResearchView.tsx` — `handleRun`
- `const result = await criarQuestionario.mutate(objectives);`
- `if (!result) return;`
- Construir `updatedObjectives` mapeando `entrevistaId` por `groupId` dos `result.entrevistaIds`.
- Em `setReview`: usar `result.blocks` (não `blocks`), incluir `groupObjectives: updatedObjectives`.

**Done when:** TypeScript compila sem erros; `entrevistaId` fica em `review.groupObjectives[*]` após o clique.
**Gate:** `cd apps/web && pnpm tsc --noEmit` sem erros novos.

---

## Traceability

| Req | Task |
| --- | ---- |
| PERSIST-01 criar entrevista | T2 (service + route) |
| PERSIST-02 gerar roteiro via IA | T2 (reuso de gerar_questionario) |
| PERSIST-03 gravar respostas_entrevista + roteiro | T1 (db helper) + T2 (orchestrator) |
| PERSIST-04 resposta inclui entrevista_id | T1 (schema) + T2 (route) + T3 (api type) |
| PERSIST-05 front guarda entrevista_id no review | T3 (hook + view) |
| PERSIST-06 falha IA → sem órfão + erro HTTP | T2 (IA antes da escrita) |
| PERSIST-07 toast/loading em erro | T3 (sem mudança — useMutation já trata) |
| PERSIST-08 idempotência por grupo | fora de escopo desta iteração |
| PERSIST-09 resultados ignoram linhas-esqueleto | T1 (filtros) |
</content>
</invoke>