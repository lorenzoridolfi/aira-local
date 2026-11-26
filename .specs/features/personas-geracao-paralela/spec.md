# Geração Paralela de Personas (`POST /gerar-direto`) — Specification

> **Tipo:** Implementação (Medium).
> **Escopo:** `apps/api-personas-sinteticas-quali` (backend) + ajuste mínimo no frontend (`apps/web`).
> **Base:** branch `develop` @ `9a42b35d`. Ver análise em `.specs/features/analise-gerar-direto-personas/spec.md`.

---

## Problem Statement

Hoje o endpoint `POST /gerar-direto` gera personas **uma de cada vez**. Apesar de usar `threading.Thread`, o orquestrador `gerar_direto_sse` (`services/persona.py:438-452`) faz **start → drena fila → `join()`** por persona, então há **uma thread ativa por vez** (execução efetivamente sequencial). Cada persona custa 5 chamadas LLM sequenciais; N personas rodam em série, tornando a geração lenta e proporcional a N.

Queremos processar personas **em paralelo**, com grau de concorrência configurável (default **3**), reduzindo o tempo total de geração.

## Goals

- [ ] Processar as personas de `/gerar-direto` em paralelo, com no máximo `PERSONAS_CONCURRENCY` (default 3) simultâneas.
- [ ] Manter a barra de progresso **monotônica e agregada** apesar dos eventos SSE intercalados.
- [ ] Preservar o contrato de saída SSE (`progresso` / `erro` / `concluido`) e a persistência atual (nenhuma persona perdida/duplicada).
- [ ] Zero regressão no fluxo sequencial de fallback (`PERSONAS_CONCURRENCY=1` reproduz o comportamento atual).

## Out of Scope

| Feature | Motivo |
| --- | --- |
| Paralelizar `gerar_personas_sse` (`/gerar`), `confirmar_preview_sse`, `gerar_de_arquivo_sse` | O pedido é específico de `/gerar-direto`; loops idênticos podem ser tratados como follow-up. |
| Paralelizar as 5 chamadas LLM **dentro** de uma persona | São dependentes (narrativa → personalidade → …); o ganho vem do paralelismo entre personas. |
| Tornar a **fase de perfis** (ETAPA A) paralela | É 1 chamada única compartilhada; não é o gargalo por-persona. |
| Redesenho visual da tela de progresso | Ajuste é apenas de rótulo/leitura do progresso agregado. |

---

## User Stories

### P1: Geração paralela com pool configurável ⭐ MVP

**User Story**: Como usuário que gera personas, quero que várias personas sejam construídas ao mesmo tempo, para que a geração termine em uma fração do tempo atual.

**Why P1**: É o objetivo central do pedido.

**Acceptance Criteria**:

1. WHEN `/gerar-direto` recebe `quantidade > 1` THEN o sistema SHALL construir até `PERSONAS_CONCURRENCY` personas simultaneamente (default 3), iniciando a próxima assim que um slot liberar.
2. WHEN `quantidade > PERSONAS_CONCURRENCY` THEN o sistema SHALL processar em "ondas", nunca excedendo `PERSONAS_CONCURRENCY` workers ativos.
3. WHEN `quantidade <= PERSONAS_CONCURRENCY` THEN o sistema SHALL iniciar todas as personas de uma vez.
4. WHEN a variável `PERSONAS_CONCURRENCY` não está definida THEN o sistema SHALL usar o default `3`.
5. WHEN `PERSONAS_CONCURRENCY=1` THEN o comportamento SHALL ser equivalente ao sequencial atual.

**Independent Test**: Chamar `/gerar-direto` com `quantidade=6` e `PERSONAS_CONCURRENCY=3`; observar nos logs/timestamps 3 workers ativos ao mesmo tempo e tempo total ~metade do sequencial; as 6 personas persistidas.

---

### P1: Progresso agregado e monotônico ⭐ MVP

**User Story**: Como usuário, quero uma barra de progresso que sobe de forma consistente até 100%, mesmo com personas sendo geradas em paralelo, para não ver a barra “pulando” entre personas.

**Why P1**: Sem isso, o paralelismo quebra a UX de progresso (eventos intercalados fazem `progresso_percentual` oscilar).

**Acceptance Criteria**:

1. WHEN múltiplos workers emitem eventos de progresso intercalados THEN o orquestrador SHALL derivar `progresso_percentual` de um **contador global de sub-etapas concluídas** (`concluidas / (quantidade × etapas_por_persona) × 100`), garantindo monotonicidade.
2. WHEN cada sub-etapa de qualquer persona avança THEN o `progresso_percentual` emitido SHALL ser ≥ ao último emitido (nunca regride).
3. WHEN todas as personas terminam THEN o evento `concluido` SHALL ser emitido com `progresso_percentual=100` e a lista `personas:[{id,nome}]` completa.
4. WHEN o frontend recebe os eventos THEN a barra SHALL refletir o progresso agregado (ex.: rótulo “Gerando personas… (X/Y etapas)”), sem depender de `persona_atual` de uma persona específica.

**Independent Test**: Registrar a sequência de `progresso_percentual` emitidos em uma geração com `quantidade=4`; verificar que a série é não-decrescente e termina em 100.

---

### P2: Robustez a falhas parciais

**User Story**: Como usuário, quero que a falha de uma persona não derrube as demais que rodam em paralelo.

**Why P2**: Comportamento de tolerância já existe por-worker; precisa ser preservado sob concorrência.

**Acceptance Criteria**:

1. WHEN uma persona falha em etapa crítica (narrativa/personalidade/conhecimento/âncoras) THEN o sistema SHALL emitir `sub_etapa:"erro"` para ela e continuar as demais, sem persistir a que falhou.
2. WHEN uma ou mais personas falham THEN o evento `concluido` SHALL conter apenas as personas efetivamente persistidas.
3. WHEN o cliente aborta o stream (`signal`) THEN o sistema SHALL parar de emitir sem corromper o estado (personas já persistidas permanecem).

**Independent Test**: Forçar exceção em 1 de 3 workers; confirmar que 2 personas são salvas e o `concluido` lista 2.

---

## Edge Cases

- WHEN `quantidade=1` THEN roda um único worker (sem overhead de pool perceptível).
- WHEN `PERSONAS_CONCURRENCY` é inválido (0, negativo, não-inteiro) THEN o sistema SHALL cair no default seguro (≥1).
- WHEN o pool do banco (5+10) é insuficiente sob concorrência THEN — com default 3 — não há risco; documentar que aumentar `PERSONAS_CONCURRENCY` exige revisar `pool_size`.
- WHEN o provedor LLM aplica rate-limit sob 3× de carga THEN as chamadas já têm `LLM_RETRIES=3` (mitigação existente); risco baixo no default.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| PAR-01 | P1: Pool paralelo configurável | Execute | Verified |
| PAR-02 | P1: Ondas ≤ concorrência | Execute | Verified |
| PAR-03 | P1: Default 3 / env var | Execute | Verified |
| PAR-04 | P1: Progresso agregado monotônico | Execute | Verified |
| PAR-05 | P1: Contrato SSE preservado (`concluido`) | Execute | Verified |
| PAR-06 | P2: Tolerância a falha parcial sob concorrência | Execute | Verified |
| PAR-07 | P1: Ajuste de rótulo/leitura no frontend | Execute | Verified |

**ID format:** `PAR-NN`
**Coverage:** 7 total, 7 verificados.

## Verificação (2026-07-02)

- Backend: `pytest` — 5 testes de orquestrador (`test_gerar_direto_parallel.py`) + 4 de config (`TestPersonasConcurrency`) + 7 de worker (`test_parallel_persona.py`) verdes. Única falha na suite é pré-existente e não relacionada (`test_config.py::test_chama_boto3...`, causada por `AWS_ENDPOINT_URL` local do LocalStack).
- E2E offline (orquestrador + worker reais, camada/DB mockados): 6 personas persistidas, `concluido` lista 6, progresso monotônico 0→100.
- Ganho de paralelismo medido: 6 personas a concurrency 3 = **0,144 s** vs **0,373 s** sequencial (~2,6×).
- Frontend: `tsc --noEmit` sem erros.

---

## Success Criteria

- [ ] Geração de N personas (`N>1`) leva ~`ceil(N/3)`× o tempo de 1 persona (antes: `N`×).
- [ ] Série de `progresso_percentual` é não-decrescente e chega a 100%.
- [ ] Nenhuma persona perdida ou duplicada vs. o fluxo sequencial.
- [ ] `PERSONAS_CONCURRENCY=1` reproduz exatamente o comportamento atual (guard de regressão).

---

## Design Inline (Medium — sem design.md separado)

**Mudança central** — `gerar_direto_sse` (`services/persona.py:389`), ETAPA B:

- Substituir o loop `start → drena → join` (por persona) por um **`ThreadPoolExecutor(max_workers=PERSONAS_CONCURRENCY)`** que submete **todos** os `_worker_persona`, todos escrevendo na **mesma** `queue.Queue` compartilhada.
- Orquestrador (único consumidor da fila) drena até receber **`len(perfis)` sentinelas `None`** (cada worker já emite um `None` em `finally`, `persona.py:352`). Isso substitui o `join()` por-persona.
- **Progresso agregado:** o orquestrador mantém `etapas_concluidas` (int local — não precisa de lock, pois é o único leitor da fila). A cada evento de progresso drenado, incrementa e **sobrescreve** `progresso_percentual = round(min(etapas_concluidas / total_etapas * 100, 99.9), 1)` antes de dar `yield`. Mantém `persona_nome`/`sub_etapa_label` para contexto do rótulo.
- `personas_salvas` continua acumulando dos eventos `_interno`/`resultado`; `evento_concluido` inalterado.

**Config** — `config.py`: adicionar `PERSONAS_CONCURRENCY = int(os.getenv("PERSONAS_CONCURRENCY", "3"))` (espelhando `INTERVIEW_MAX_WORKERS`, linha 28), com sanitização `max(1, ...)`.

**Worker** — `_worker_persona` permanece praticamente inalterado (já é thread-safe: `make_camada` próprio + `get_session()` por chamada). Único cuidado: os campos de progresso por-persona que ele calcula serão sobrescritos pelo orquestrador.

**Frontend** — `apps/web/.../ReviewAttributesView.tsx:285-299`: já lê `progresso_percentual`. Ajuste mínimo no rótulo para refletir agregação (ex.: preferir `sub_etapa_label` + “(X/Y)” em vez de “Persona i/N”), sem quebrar o parsing existente.

**Thread-safety confirmada:** DB `get_session()` cria sessão nova por chamada (`database.py:49`); pool 5+10 cobre 3 workers. `provider.client` (LLM) é compartilhado mas usado read-only/concorrente por design. Fila `queue.Queue` é thread-safe.
