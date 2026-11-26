# Design — Chat de follow-up sobre a sessão do AI Squad

**Spec:** `spec.md` · **Data:** 2026-07-20 · **Branch:** `feat/api-ai-squad`

---

## §1 — O fluxo, ponta a ponta

```
POST /squad/sessions/{id}/chat   { "question": "..." }
  │
  ├─ require_owner                → 401 sem x-tenant-id/x-user-sub
  ├─ ensure_session_owner(must_exist=True) → 404 (corpo único) se não existe OU não é seu
  ├─ AppState.messages / .sessions / .artifacts ausentes → 503
  │        ⬑ TUDO isto ANTES do primeiro yield (depois dele já é 200)
  │
  └─ StreamingResponse
       ├─ persiste a PERGUNTA  (role="user")
       ├─ yield sse("meta",  {session_id})
       ├─ monta contexto  ← build_chat_context(...)  [função pura, §4]
       │     └─ sem artefato nenhum → yield sse("answer", <texto fixo>) e encerra
       │                              SEM chamar o LLM (SQCF-07)
       ├─ llm.invoke_text(role="chat-followup", system_prompt=…, task=…)
       ├─ yield sse("answer", {content})
       ├─ persiste a RESPOSTA (role="assistant")
       └─ yield sse("complete", {})
             ⬑ exceção em qualquer ponto → sse("error", {message}), nunca 500 (§5)
```

`GET /squad/sessions/{id}/chat` → mesma autorização, devolve `{messages:[…]}` em ordem
cronológica. É JSON simples: não há nada a streamar num histórico já pronto.

**O grafo LangGraph não aparece neste diagrama, e é de propósito.** `invoke_text` é
invocação direta (`adapters/clients/langchain_llm.py:139-154`) e `routes/analyze.py` já é o
precedente de rota que chama LLM sem grafo. Nada em `dependencies.py`/`composition` muda.

---

## §2 — Schema

```sql
CREATE TABLE ai_squad.session_messages (
    id          bigserial PRIMARY KEY,
    session_id  text NOT NULL REFERENCES ai_squad.sessions(id) ON DELETE CASCADE,
    role        text NOT NULL,          -- 'user' | 'assistant'
    content     text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_session_messages_session_created
    ON ai_squad.session_messages (session_id, created_at, id);
```

**DD-1 — `bigserial`, não `uuid`.** Espelha `session_artifacts` (`models.py:103-140`), que
já é `BigInteger` autoincremento no mesmo schema. Consistência interna vence a semelhança
com o `ChatMessage` do `api-app` (uuid), que é outro banco.

**DD-2 — `id` entra no índice como desempate.** `created_at` de dois turnos pode empatar
(R5 da spec); o `ORDER BY (created_at, id)` é determinístico e servido pelo mesmo índice.
Sem isso, a ordem da conversa poderia variar entre leituras — que é o defeito mais visível
possível num chat.

**DD-3 — Sem `tenant_id`/`user_sub` na tabela** (SQCF-03). O dono é o da sessão, pela FK.
Duas cópias da identidade podem divergir, e a autorização já resolve pelo `sessions`.
Consequência aceita: toda leitura de mensagem passa por uma checagem de dono da sessão
antes — que é exatamente o que `ensure_session_owner` faz, e é barato (uma linha por PK).

**DD-4 — `role` é `text` com CHECK, não `enum` do Postgres.** O ciclo de `SessionStatus`
(`ports/session_repository.py:22`) já é `text` no banco com `Literal` no Python, e o serviço
não tem enum nativo em lugar nenhum. Manter a convenção evita uma migration de tipo quando
surgir um terceiro papel (`system`).

**DD-5 — `ON DELETE CASCADE`**, como `session_artifacts`. Apagar a sessão leva a conversa;
mensagem órfã não tem dono e viraria exatamente o vazamento que SQSP-09 fechou.

---

## §3 — Port e adapter

```python
# ports/chat_message_repository.py
@dataclass(frozen=True)
class ChatMessage:
    role: ChatRole          # Literal["user", "assistant"]
    content: str
    created_at: datetime

class ChatMessageRepository(Protocol):
    async def append(self, session_id: str, role: ChatRole, content: str) -> None: ...
    async def history(self, session_id: str, *, limit: int | None = None) -> list[ChatMessage]: ...
```

**DD-6 — `history` com `limit` opcional serve os dois consumidores.** O `GET` quer a
conversa inteira; a montagem de contexto quer só os últimos turnos (§4). Um método com
`limit` evita um segundo método que devolveria a mesma coisa cortada — e o `limit` corta
pelos **mais recentes**, devolvendo em ordem cronológica (o `ORDER BY … DESC LIMIT n`
invertido no Python; o índice de DD-2 serve os dois sentidos).

**DD-7 — Sem escopo de dono no port**, como `SessionRepository.get`. Quem escopa é a rota.
A regra é a mesma da spec irmã, e a lição de SQSP-09 vale: **o port documenta isso e a
rota é obrigada a cumprir**, com teste próprio por rota.

Adapter: `adapters/persistence/chat_message_repository.py`, sobre o **mesmo**
`async_sessionmaker` de `database.py` (nenhum pool novo — o serviço já tem dois, §"três
drivers, dois pools" do README). Modelo ORM em `models.py`, ao lado dos 5 existentes.

---

## §4 — Montagem de contexto (o coração da feature)

```python
# domain/chat/context.py  — PURA, sem I/O
def build_chat_context(
    *, challenge: str, artifacts: Sequence[ArtifactRecord],
    history: Sequence[ChatMessage], question: str,
    budget_chars: int = CONTEXT_BUDGET_CHARS,
) -> ChatPrompt   # {system_prompt, task}
```

**Ordem de montagem e política de corte, explícita (SQCF-05):**

1. **O desafio** (`sessions.challenge`) — sempre entra, é curto e enquadra tudo.
2. **Os artefatos**, em ordem de `position`. Se não couberem, cada um é truncado
   proporcionalmente ao orçamento, **preservando o início** de cada artefato e marcando o
   corte com um sinal explícito (`\n\n[…texto truncado…]`).
3. **Os últimos turnos** do histórico (`limit`), para o chat ter memória.
4. **A pergunta**, sempre por último e **nunca truncada**.

**DD-8 — Truncar por artefato, não pela concatenação.** Cortar o texto final descartaria as
fases finais inteiras (o `readout`, que é o fecho da sessão, tem `position=999` e é o último
— seria o primeiro a sumir). Truncar cada um preservando o início mantém **todas** as fases
representadas, que é o que uma pergunta genérica sobre a sessão precisa.

**DD-9 — Orçamento em CARACTERES, não em tokens.** Contar tokens exigiria o tokenizer do
modelo, e o serviço não tem essa dependência (o único módulo que importa langchain é
`langchain_llm.py`, AD-3). Caracteres são uma aproximação grosseira e **conservadora** se o
default for baixo. O número vira constante nomeada, ajustável sem tocar a lógica.

**DD-10 — Função pura ⇒ testável sem LLM e sem banco.** É a única parte da feature cujo
comportamento o gate consegue provar de verdade (a qualidade da resposta, não — ver R2). O
teste cobre: nada trunca quando cabe; trunca quando não cabe; a pergunta nunca é cortada;
todas as fases sobrevivem ao corte; a ordem é a de `position`.

**DD-11 — O system prompt declara o limite do assistente** (SQCF-06): responder sobre uma
sessão **já executada**, sem poder alterá-la; um pedido de mudança deve ser recusado
explicando. É o contrário do texto de hoje (`CanvasView.tsx:715-719`), que promete uma
revisão que nunca acontece. O prompt vive em `domain/chat/` como constante — não é montado
por f-string espalhada pela rota.

---

## §5 — Rota SSE

**Eventos:** `meta` (`{session_id}`), `answer` (`{content}`), `complete` (`{}`), `error`
(`{message}`). Reusa `sse()` (`adapters/http/sse.py:26-28`) sem tocá-lo.

**DD-12 — A resposta vai num evento único, não em deltas.** `invoke_text` devolve a string
**inteira** (`ports/llm.py:85`, `str` — não um iterador); streamar por token exigiria um
método novo no port e um caminho de streaming no adapter langchain. O front já sabe simular
digitação (`streamInto`/`streamMockText`), então o efeito visual é preservado sem inventar
contrato. **O SSE aqui compra consistência de fio e o caminho de erro, não streaming real** —
e isso está declarado para não parecer um streaming que não é.

**DD-13 — A pergunta é persistida ANTES da chamada ao LLM.** Se o LLM falhar, o que o
usuário escreveu não se perde: a conversa mostra a pergunta e o erro. Persistir só no fim
faria a pergunta desaparecer junto com a falha.

**DD-14 — Falha de escrita no banco não derruba o stream**, mesma decisão do
`SessionTracker` (`session_tracking.py`, decisão 1 do docstring): vira log. Mas **falha do
LLM vira `event: error`** — ela é o produto da rota, não observabilidade.

**DD-15 — Não mexe em `sessions.status`.** Um follow-up não é execução: uma sessão `done`
continua `done` depois de uma conversa. Chamar `set_status` aqui reabriria o ciclo de vida
que `_stream_tracked` (`work.py:41-68`) define para as rotas de execução.

---

## §6 — Custo: o que NÃO dá para medir hoje

**DD-16 — Sem colunas de custo (`tokens_spent`/`llm_model`) nesta spec.** O `ChatMessage`
do `api-app` tem as duas, e a spec (R1) levantou a dúvida. O código responde:
**`invoke_text` devolve só `str`** (`ports/llm.py:85-89`), ao contrário de
`invoke_orchestrator`/`invoke_verdict`, que devolvem `input_tokens`/`output_tokens`. Gravar
tokens exigiria **mudar o `LLMPort`** e o adapter — mudança de contrato de um port que 5
consumidores usam, por uma coluna. Fica declarado como dívida: **o custo do chat é
invisível**, e uma sessão com muitos turnos não aparece em nenhum `total_cost`. Se a
medição virar requisito, o caminho é `invoke_text` devolver uma `TextInvocation` com tokens,
espelhando as irmãs — e aí a coluna entra sem migration de dados.

**DD-17 — `role="chat-followup"`.** `resolve_model_entry` (`domain/config/model.py:85-89`)
faz `getattr(models, role, None) or models.default`, então um papel não configurado **cai no
default sem erro** — nenhuma mudança de `config.yaml` é obrigatória, e quem quiser um modelo
mais barato para o chat pode roteá-lo depois. Mesmo padrão do `_DESIGNER_ROLE`
(`application/designer.py:29-30`).

---

## §7 — Web

**Cliente** (`features/aira-squad/lib/ai-squad-engine.ts`): `askAiSquadSession(sessionId,
question, token)` consumindo o SSE, e `getAiSquadChatHistory(sessionId, token)` reusando o
helper `getJson<T>` (Bearer + retry único em 401 com refresh single-flight + `SquadHttpError`).
O arquivo já tem consumidor SSE POST event-typed para as rotas de execução — o padrão existe.

**DD-18 — O ramo do protótipo fica intacto.** `handleSend` (`CanvasView.tsx:663-726`) ganha
o caminho `AI_SQUAD_ENABLED` **antes** do fallback canned; `CREW_ENGINE_ENABLED` +
`askSquadSession` continuam como estão. Precedência final: `AI_SQUAD` → `CREW` → mock,
mesma ordem que `LibrarySessions.tsx:67-73` estabeleceu.

**DD-19 — Erro nunca vira balão vazio** (SQCF-14). O balão do assistente entra em estado de
erro com texto explícito e possibilidade de tentar de novo. Vale também para o
`.catch(() => setAiDeliverable(null))` de `CanvasView.tsx:574-576`, que hoje faz um 503
renderizar como "sessão concluída sem artefatos" — mentira que a spec de sessões já proibiu
na biblioteca e que passou aqui.

**DD-20 — Reidratação no mount** (SQCF-13): abrir o canvas de uma sessão existente busca o
histórico. **Sem `strictNullChecks`** (R4), todo campo vindo do JSON é tratado com
`typeof x === "string"` / `Array.isArray(...)`, como a spec de sessões estabeleceu — e com
teste de render, porque o `tsc` não protege.

---

## §8 — O que este design deliberadamente NÃO faz

| Não faz | Por quê |
|---|---|
| Tocar o grafo LangGraph | `invoke_text` é invocação direta; `analyze.py` é o precedente |
| Ler o checkpoint | Exige serde msgpack + VOs não-serializáveis (`sse.py:44-51`); artefatos bastam (DR-3) |
| Streamar por token | `invoke_text` devolve `str`; streaming real exigiria port novo (DD-12) |
| Alterar artefato | DR-1: esbarra em versionamento (DR-3 da spec de sessões) |
| Medir custo | `invoke_text` não devolve tokens (DD-16) |
| Voz de persona | DR-2: questão de produto em aberto |
| Novo pool/driver | Reusa o `async_sessionmaker` existente |
