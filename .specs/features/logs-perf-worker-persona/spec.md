# Spec — Instrumentação de logs no `_worker_persona`

**Escopo:** Medium — 1 arquivo (`apps/api-personas-quali/src/personas_quali/application/persona_generation.py`)
**Branch:** `feat/reescrita-personas-quali`

## Problema

O `_worker_persona` gera cada persona em ~7 etapas (5 chamadas LLM + persistência) sem
observabilidade server-side de tempo. Suspeita-se de lentidão e de uma possível "trava"
que impediria a leitura dos dados após a inserção no banco.

## Requisitos

- **RF-01 — Log de rastreio de passos:** cada etapa do worker (voz, narrativa,
  personalidade_axiomas, conhecimento_ignorancia, ancoras_midia, resumo, prompt,
  persistência) emite log server-side de início/fim, identificando persona (`i+1/total`, nome).
- **RF-02 — Log de performance:** cada chamada LLM e o bloco de persistência
  (insert + commit) são cronometrados (ms) e logados. Ao final, o tempo total do worker.
- **RF-03 — Isolar insert de commit:** medir separadamente `inserir` (flush) e `commit`
  para revelar se o custo/latência está na escrita ou no commit (contenção de pool / RTT).
- **RF-04 — Sem alterar comportamento:** logs não podem mudar SSE, ordem de eventos,
  tratamento de exceção ou o resultado. Falha de log nunca derruba a geração.

## Investigação da "trava" (parte 3) — CONCLUÍDA

**Resultado: não há trava.** Evidências:

- Persistência é atômica e curta: `add → flush → commit → close`
  (`persona_generation.py:209-216`). Cada worker usa sessão **própria** via `uow_factory`.
- `expire_on_commit=False` (`database.py:78`) → sem SELECT silencioso pós-commit.
- Isolamento default do Postgres é READ COMMITTED → leitura posterior (endpoint separado,
  sessão nova) enxerga o dado comitado.
- Não há `SELECT ... FOR UPDATE`, advisory lock nem transação longa segurando linha.
- Leituras (`listar`, `obter`, `por_grupo`) rodam em requisições HTTP independentes.

**Riscos latentes a confirmar pelos logs (não são trava lógica):**
- Contenção de pool: `pool_size=5 + max_overflow=10` = 15 conexões (`database.py:39-40`).
- `statement_timeout=30000` (30s) pode capar inserts/queries lentos (`database.py:48`).

## Fora de escopo

- Alterar tuning de pool/isolamento (só instrumentar; decidir depois com dados).
- Instrumentar os endpoints de leitura (`entrevista_service` já tem `_perf_log`/`_timed`).

## Verificação

- `_worker_persona` mantém assinatura e fluxo; testes existentes seguem verdes
  (`tests/unit/test_persona_generation.py`).
- Logs aparecem em nível INFO no logger `personas_quali.perf`.
