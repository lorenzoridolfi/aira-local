# Tasks — Chat de follow-up sobre a sessão do AI Squad

**Spec:** `spec.md` · **Design:** `design.md`
**Status:** 📝 **PLANEJADA** — aguardando aprovação para executar
**Branch:** `feat/api-ai-squad` (pushada até `aa511f33`)

## Baseline de gate (medida em 2026-07-20, não estimada)

- `apps/api-ai-squad`: **267 passed / 93 deselected** (`pnpm test`)
- `apps/api-ai-squad`: **13 passed** (`pnpm test:pg`, exige Docker + `AI_SQUAD_TEST_DB`)
- `apps/web` (feature aira-squad): **235 passed / 25 arquivos**
- `apps/web` (suíte inteira): 8 falhas **pré-existentes** — não são regressão, não tentar consertar

## ⚠ Regras que valem para toda tarefa desta spec

1. **`apps/web` não tem `strictNullChecks`** — "o `tsc` aponta" **nunca** é critério de
   pronto. Teste real ou não está pronto (`project_web_sem_strict_null_checks`).
2. **Precedência de config é `init > AWS Secret > env > .env`** — o secret **vence** o env.
   Rodar com banco local exige `AWS_SECRET_ARN= AWS_SECRET_NAME= DATABASE_URL=…`, senão o
   valor resolve para o **RDS de dev**.
3. **Toda rota nova de sessão é uma rota de propriedade.** SQSP-09 valia em 1 de 4 rotas
   porque três nasceram sem teste HTTP. Aqui nascem duas: **cada uma precisa do seu teste
   de 404**, e os testes de recusa devem ser validados **por mutação** (desligar a guarda e
   confirmar que ficam vermelhos). Ver `feedback_criterio_aceite_amostra_de_um`.

---

## Fase 1 — Persistência

### T1 — Modelo, migration e índice
**O quê:** `SessionMessageORM` em `models.py` (ao lado dos 5 existentes) e migration Alembic
encadeada na cabeça atual (`c4a91d7b2e58`), criando `ai_squad.session_messages` conforme
design §2: `bigserial` PK, FK `ON DELETE CASCADE`, `role` text com CHECK, `content` text,
`created_at timestamptz`, índice `(session_id, created_at, id)`.
**Onde:** `src/adapters/persistence/models.py`, `alembic/versions/`.
**Reusa:** `SessionArtifactORM` (`models.py:103-140`) — mesmo schema, mesmo estilo de FK,
mesmo `BigInteger`.
**⚠ Armadilha (lição da T2 da spec de sessões):** `index=True` gera nome com prefixo de
schema e diverge da migration; usar `Index(...)` explícito. E `alembic check` **pega drift**
entre model e migration — rodar antes de fechar a tarefa, não depois.
**Pronto quando:** `alembic upgrade head` sobe do zero e é idempotente; `alembic check`
limpo; o índice inclui `id` como desempate (DD-2).

### T2 — Port + adapter de mensagens
**O quê:** `ports/chat_message_repository.py` (`ChatMessage`, `ChatRole`,
`ChatMessageRepository` com `append`/`history(limit)`) e
`adapters/persistence/chat_message_repository.py` sobre o `async_sessionmaker` **existente**.
`history` corta pelos mais recentes e devolve em ordem cronológica (DD-6).
**Onde:** os dois arquivos novos + `AppState.messages` em `adapters/http/deps.py` (default
`None`, como `sessions`/`artifacts`) + wiring no `lifespan` (`main.py`).
**Depende de:** T1.
**Reusa:** `ports/session_repository.py` e `adapters/persistence/session_repository.py` —
mesma forma de port, mesmo `_to_record`, mesmo estilo de docstring.
**⚠ Nenhum pool novo:** o serviço já tem dois (asyncpg + psycopg3). Usar o `sessionmaker` de
`database.py`.
**Pronto quando:** `append` grava e `history` devolve em ordem determinística com `limit`
respeitado.
**Testes:** unit com fake; a escrita real fica na T8 (`pg`).

---

## Fase 2 — O contexto (a parte que o gate consegue provar)

### T3 — `build_chat_context` puro + system prompt
**O quê:** `domain/chat/context.py` com a função pura de design §4 e o system prompt de
DD-11 como constante. Política de corte: desafio sempre; artefatos por `position`, truncados
**individualmente** preservando o início e marcando o corte; últimos turnos; pergunta por
último e **nunca** truncada. Orçamento em caracteres (DD-9), constante nomeada.
**Onde:** `src/domain/chat/context.py` (novo).
**Depende de:** nada (pura — pode ir em paralelo com T1/T2).
**Pronto quando:** o prompt diz explicitamente que a sessão **já foi executada e não pode
ser alterada** (SQCF-06/DD-11).
**Testes (é aqui que a cobertura vale mais):** cabe → não trunca; não cabe → trunca; **todas
as fases sobrevivem ao corte** (o `readout`, `position=999`, não pode ser o primeiro a
sumir — DD-8); a pergunta nunca é cortada; ordem por `position`; histórico vazio; artefatos
vazios.

---

## Fase 3 — Contrato HTTP (duas rotas, duas baterias de propriedade)

### T4 — `POST /squad/sessions/{id}/chat`
**O quê:** rota SSE de design §1/§5. Ordem obrigatória: `require_owner` →
`ensure_session_owner(must_exist=True)` → 503 se faltar repositório → **só então** o
`StreamingResponse`. Persiste a pergunta antes do LLM (DD-13), emite `meta`/`answer`/
`complete`, erro do LLM vira `event: error` (DD-14). **Não toca `sessions.status`** (DD-15).
Sessão sem artefato → resposta fixa **sem chamar o LLM** (SQCF-07).
**Onde:** `src/adapters/http/routes/chat.py` (novo), registrado em `main.py`.
**Depende de:** T2, T3.
**Reusa:** `adapters/http/session_access.py` (criado em 2026-07-20), `sse.py`, e
`routes/analyze.py` como modelo de rota SSE que chama LLM **sem grafo**.
**Pronto quando:** a recusa acontece **antes do primeiro `yield`** — resposta 404 é
`application/json`, não um SSE 200 com `event: error`.
**Testes:** 404 de outro dono **e nenhuma linha gravada**; corpo idêntico ao 404 de
inexistente; 401 sem headers; 503 sem repositório; sessão sem artefato não chama o LLM
(fake de `LLMPort` que registra invocações); erro do LLM vira `event: error`.

### T5 — `GET /squad/sessions/{id}/chat`
**O quê:** histórico em ordem cronológica, JSON. Mesma autorização da T4.
**Onde:** mesmo `routes/chat.py`.
**Depende de:** T2.
**Pronto quando:** ordem determinística mesmo com `created_at` empatado (DD-2).
**Testes:** **bateria de propriedade PRÓPRIA** — não herda a da T4 (regra 3 acima); 503 sem
repositório; conversa vazia devolve lista vazia (aqui vazio é verdade, não ignorância).

---

## Fase 4 — Web

### T6 — Cliente do engine
**O quê:** `askAiSquadSession(sessionId, question, token)` (consome o SSE) e
`getAiSquadChatHistory(sessionId, token)` (reusa `getJson<T>`).
**Onde:** `apps/web/src/features/aira-squad/lib/ai-squad-engine.ts`.
**Depende de:** T4, T5.
**⚠ Dois modos de ausência:** o backend produz campo omitido (`undefined`) **e** `null`
explícito do Pydantic. Nenhum pode virar `""` — há precedente e teste na spec de sessões.
**Testes:** Bearer presente; 401 → refresh → retry; 503 rejeita com status real; rede →
`status: 0`.

### T7 — `CanvasView`: resposta real, reidratação e erro visível
**O quê:** o ramo `AI_SQUAD_ENABLED` de `handleSend` (`CanvasView.tsx:663-726`) deixa de
responder o texto canned e passa a chamar a rota; reidratação no mount (SQCF-13); erro vira
estado visível (SQCF-14/DD-19). O ramo `CREW_ENGINE_ENABLED` fica **intacto** (DD-18).
**Inclui o bug adjacente:** `CanvasView.tsx:574-576` (`.catch(() => setAiDeliverable(null))`)
faz 503 renderizar como "sessão concluída sem artefatos" — corrigir para estado de erro.
**Onde:** `apps/web/src/features/aira-squad/CanvasView.tsx`.
**Depende de:** T6.
**Pronto quando:** o texto fabricado *"Ajuste registrado. O {squad} revisa os artefatos…"*
**não existe mais** no caminho AI_SQUAD — é o defeito que originou a spec.
**Testes (obrigatórios, o `tsc` não protege):** resposta renderizada; erro vira estado de
erro e **não** balão vazio; histórico reidratado no mount; `content` `null`/`undefined`/
só-espaços; lista de mensagens vazia.

---

## Fase 5 — Fechamento

### T8 — Integração com Postgres real
**O quê:** estender a bateria `pg` com: `append`/`history` reais, ordem com `created_at`
empatado, e **CASCADE** (apagar a sessão apaga as mensagens).
**Onde:** `apps/api-ai-squad/tests/integration/`.
**Depende de:** T2, T4, T5.
**Reusa:** `tests/integration/conftest.py` — `AI_SQUAD_TEST_DB`, `pytest.skip` sem env,
**guarda que FALHA** se a URL contiver `rds.amazonaws.com`. **Rotas com `AsyncClient` +
`ASGITransport`, não `TestClient`** (o `TestClient` roda em event loop próprio e a engine
asyncpg dos fixtures nasce no do pytest-asyncio → `got Future attached to a different loop`).

### T9 — Documentação e estado
**O quê:** `README.md` do serviço (rotas novas + a tabela nova), `.specs/codebase/` se o
mapa de integração mudar, e `STATE.md`: a decisão de não medir custo (DD-16) e o TODO de
`invoke_text` devolver tokens.
**Depende de:** todas.

---

## Ordem sugerida

```
T3 ─────────────────┐            (pura, independente)
T1 → T2 ─────────────┼→ T4 → T6 → T7 → T8 → T9
              └────→ T5 ─┘
```

T1/T2 e T3 podem ir em paralelo. T4 e T5 dependem de T2; T4 também de T3.

---

## Fora destas tarefas (declarado na spec)

Alterar entregável pelo chat (DR-1), voz de persona (DR-2), contexto do checkpoint (DR-3),
contrato do protótipo (DR-4), `streamMockText` (DR-5), `api-gateway` (DR-6).

## Bloqueios operacionais herdados (não são tarefas de código)

1. **`DATABASE_URL` não existe em secret nenhum** do `api-ai-squad` (R3) — com SQCF-11 o
   chat responde **503** em dev até a chave entrar em `dev/aira/app`.
2. **Dev roda a imagem antiga do `api-squad`** — nada disto existe lá até rebuild da branch.
3. **UAT exige Azure via VPN (R2), e aqui pesa mais que nas specs irmãs:** esta feature *é*
   qualidade de resposta de LLM. O gate vai provar contrato, escopo, persistência e corte de
   contexto — e **não vai dizer nada sobre a resposta ser boa**. Nenhuma tarefa acima
   substitui essa UAT.
