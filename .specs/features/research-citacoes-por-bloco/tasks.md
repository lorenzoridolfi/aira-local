# Tasks: research-citacoes-por-bloco

Ordem por dependência. Backend primeiro (schema/DB → síntese → endpoint), depois frontend.

---

## T1 — Coluna `citacoes` no modelo + migration (RCB-04)
- **Where:** `models.py` (`SinteseEntrevista`), `alembic/versions/`
- **What:** add `citacoes: Mapped[Optional[str]] = mapped_column(MediumText, nullable=True)` em `SinteseEntrevista`. Criar migration que faz `op.add_column('sinteses_entrevista', sa.Column('citacoes', sa.Text(), nullable=True), schema='personas')`; `downgrade` faz drop. Encadear no head atual (`down_revision`).
- **Depends on:** —
- **Done when:** `alembic upgrade head` adiciona a coluna; `alembic downgrade -1` remove; sem multiple-heads.

## T2 — `get_respostas_por_bloco` inclui persona (RCB-03)
- **Where:** `db.py:842`
- **What:** estender o `select` para trazer `RespostaEntrevista.persona_id` + nome via `outerjoin(Persona, RespostaEntrevista.persona_id == Persona.id)` (padrão de `get_respostas_entrevista_por_persona`). Retornar `{"pergunta", "resposta", "persona_id", "persona_nome"}`.
- **Depends on:** —
- **Done when:** retorna persona_id/nome por linha; chamadas existentes continuam lendo `pergunta`/`resposta`.

## T3 — `salvar_sintese_entrevista` persiste citações (RCB-04) [P após T1]
- **Where:** `db.py:867`
- **What:** assinatura `salvar_sintese_entrevista(entrevista_id, bloco, sintese, citacoes=None)`; grava `citacoes` (string JSON já serializada ou `None`) na coluna nova.
- **Depends on:** T1
- **Done when:** persiste `citacoes`; chamada sem o arg continua válida (default `None`).

## T4 — `get_citacoes_entrevista` (RCB-05) [P após T1]
- **Where:** `db.py` (junto de `get_sinteses_entrevista`)
- **What:** novo getter que retorna `{bloco: [{"texto","persona_id"}]}` parseando a coluna `citacoes` (JSON); bloco com `citacoes` null/inválido → `[]`. **Não** alterar `get_sinteses_entrevista` (mantém `{bloco: texto}`).
- **Depends on:** T1
- **Done when:** retorna dict por bloco; tolera `null`/JSON inválido sem lançar.

## T5 — Schema tipado + `_llm_call_json` no loop de bloco (RCB-01, RCB-02)
- **Where:** `services/entrevista.py` (schemas no topo do módulo ou em `schemas.py`; loop em `_sintetizar_entrevista_events:710-733`)
- **What:**
  - Definir `CitacaoBloco {texto:str, persona_id:str}` e `SinteseBlocoOut {sintese:str, destaques:list[CitacaoBloco]=[]}`.
  - Montar `respostas_text` com `[persona_id | nome]` por resposta (usa T2).
  - Trocar prompt para pedir JSON `{sintese, destaques(máx 3, personas distintas, verbatim)}`.
  - Trocar `_llm_call(...)` → `_llm_call_json(..., SinteseBlocoOut, max_tokens=1200)`.
  - Validar cada `destaque.persona_id` contra os persona_id reais do bloco; descartar inválidos; truncar em 3.
  - `db.salvar_sintese_entrevista(entrevista_id, bloco, out.sintese, json.dumps(destaques_validos, ensure_ascii=False) or None)`.
  - `sinteses[bloco] = out.sintese` (texto — mantém `done` e compat `_gerar_sintese_geral`).
  - Fallback em exceção: `sintese = "Erro ao gerar síntese: ..."`, `citacoes = None`.
- **Depends on:** T2, T3
- **Done when:** após `/sintetizar`, a coluna `citacoes` tem até 3 destaques com persona_id válido; `sintese` segue texto; evento `done` inalterado.

## T6 — `citacoes_por_bloco` no `/resultados` (RCB-05)
- **Where:** `services/entrevista.py` (`_agregar_resultados:454`, `resultados_entrevista:502`)
- **What:** em `_agregar_resultados`, `citacoes_por_bloco = db.get_citacoes_entrevista(entrevista_id, user_id)`; incluir no dict retornado. Em `resultados_entrevista`, add `"citacoes_por_bloco": agg["citacoes_por_bloco"]`. (`resultados_por_persona` não precisa.)
- **Depends on:** T4
- **Done when:** `GET .../resultados` retorna `citacoes_por_bloco` (dict bloco→lista).

## T7 — `ResultadosApi` + `mapResultados` (RCB-06)
- **Where:** `apps/web/src/features/research/services/entrevistas-api.ts:229,271`
- **What:** add `citacoes_por_bloco?: Record<string, { texto: string; persona_id: string }[]>` em `ResultadosApi`; em `mapResultados` trocar `citacoes: []` por `citacoes: api.citacoes_por_bloco?.[titulo] ?? []`. Atualizar o comentário (linha 268) que diz "citacoes ... não vêm do backend".
- **Depends on:** T6
- **Done when:** tipa compila; mapResultados popula citacoes a partir do backend.

## T8 — Verificação / gates (RCB-07)
- **Where:** backend + `apps/web`
- **What:**
  - Frontend: `entrevistas-api.resultados.test.ts` e suíte de research passam; `tsc`/lint do app web.
  - Backend: import do módulo OK; rodar testes Python existentes do app; `alembic upgrade head` na base local.
  - Conferir manualmente shape do `/resultados` (citacoes_por_bloco presente).
- **Depends on:** T1–T7
- **Done when:** todos os gates verdes; sem regressão visual em `/research`.

---

### Paralelizáveis
- T1 e T2 independentes (podem ir juntas).
- T3 e T4 dependem de T1 (paralelas entre si).
- T5 depende de T2+T3. T6 depende de T4. T7 depende de T6.
