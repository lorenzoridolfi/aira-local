# Spec — Chat de follow-up sobre a sessão do AI Squad

**Escopo:** Large (tabela + migration nova, port/adapter de mensagens, caso de uso com LLM
fora do grafo, rota SSE nova, cliente web, `CanvasView`)
**Status:** 📝 **ESPECIFICADA** — aguardando aprovação para Design/Tasks
**Data:** 2026-07-20
**Branch:** `feat/api-ai-squad`
**Fonte da verdade:** leitura direta do código (`apps/api-ai-squad/src`, `apps/web/src`,
`apps/api-app/prisma`). Nenhum documento foi usado como base.
**Irmãs (independentes):** `ai-squad-sessoes-persistencia` (executada — dá a tabela
`sessions`, os artefatos com conteúdo e a autorização por dono) e
`ai-squad-catalogo-persistencia` (executada). Esta é o item 6 do recorte de 2026-07-19,
registrado em `STATE.md` como "spec a escrever".

---

## Contexto (fatos do código, não suposições)

### O que existe hoje

**No modo real, o follow-up não existe.** `CanvasView.tsx:663-726` (`handleSend`) tem três
ramos, e o que roda sob `AI_SQUAD_ENABLED` é o **fallback** (`:708-724`): cria um balão
vazio e chama `streamInto(ackMsg.id, "Ajuste registrado. O <squad> revisa os artefatos e
aviso por aqui quando atualizar.")`. O `streamInto` (`:323-341`) **não é rede** — é
`streamMockText` (`workspaces/mock-chat-responses.ts:95-111`), que fatia uma string pronta
em pedaços de 12 chars a cada ~8ms só para simular digitação.

O texto que o usuário escreveu é **descartado**. Nenhuma request sai do navegador.

**O ramo de chat que existe é do protótipo e está morto no modo real.** `:687-706` só entra
com `CREW_ENGINE_ENABLED && squadActive && squadSessionIdRef.current`, e chama
`askSquadSession` (`lib/squad-engine.ts:426-434`) contra `POST /api/sessions/{id}/chat` em
`CREW_ENGINE_URL` (default `localhost:5810`).

**⚠ O backend desse protótipo NÃO EXISTE neste repositório.** Não há `crew-engine/` nem
`prototypes/`; `grep -rn "/chat"` em todos os `.py` do monorepo retorna **zero**. A porta
`5810` só aparece em `lib/env.ts:28-29` e num comentário. O contrato `{question} → {answer}`
é conhecido **apenas pelo cliente TypeScript** — não há implementação a portar, só um
formato a honrar ou descartar.

**Histórico de conversa: nenhum, em lugar nenhum.** No front é state React
(`setMessages`), zerado no unmount. No `api-ai-squad`,
`adapters/persistence/models.py` tem exatamente 5 modelos (`SessionORM`,
`SessionArtifactORM`, `CatalogExpertORM`, `CatalogTeamORM`, `CatalogVersionORM`) — **nenhuma
tabela de mensagem**.

### O que já está pronto e favorece a mudança

1. **O LLM já é invocável fora do grafo.** `LLMPort.invoke_text(role, system_prompt, task)
   -> str` (`ports/llm.py:85-89`, impl. `adapters/clients/langchain_llm.py:139-154`) é uma
   chamada de **texto livre**, sem `response_format` e sem tools — a forma exata de um
   chat. Hoje o único consumidor é o designer (`application/designer.py:50`). E
   `routes/analyze.py:25-73` já é **precedente de rota que chama LLM sem grafo de fases**
   (`run_triage`). Esta spec **não toca o LangGraph**.
2. **O contexto da resposta está no banco e já é escopado por dono.**
   `ai_squad.session_artifacts.content` (`models.py:103-140`) guarda o markdown **íntegro**
   de cada fase, com `position` e `UNIQUE (session_id, filename_stem)`. É o mesmo material
   que `GET /sessions/{id}/deliverable` já serve.
3. **A autorização existe e acabou de ser endurecida.** `require_owner`
   (`adapters/http/auth.py:55`) autentica e `ensure_session_owner`
   (`adapters/http/session_access.py`) autoriza — criado em 2026-07-20 ao fechar o furo de
   SQSP-09. Uma rota nova de sessão herda os dois de graça, e **tem obrigação de usá-los**.
4. **O formato de fio SSE está estabelecido.** `adapters/http/sse.py:26-28` (`event:` +
   `data:` JSON) e os nomes de evento já usados pelas 4 rotas de sessão.
5. **Há um modelo de mensagem maduro para espelhar** no `api-app`
   (`prisma/schema.prisma:294-311`, `ChatMessage`): `role`, `content`, `sourcesUsed`,
   `llmModel`, `tokensSpent`, índice `(sessionId, createdAt)`. **Outro serviço e outro
   banco** (Prisma/NestJS) — espelhar o modelo, nunca a tabela. O tipo `Message` do front
   (`workspaces/types/index.ts:99-112`) já nasceu desse schema, então o balão do
   `CanvasView` é compatível.

### O atrito real

**O contexto pode não caber no prompt.** Uma sessão executada tem N artefatos de fase, cada
um com markdown íntegro; concatenar tudo em toda pergunta é caro e pode estourar a janela.
A spec exige uma política de montagem de contexto **explícita e testável** (SQCF-05), não um
`"\n".join(...)` implícito.

**Ler o checkpoint seria caro e é desnecessário.** O `SessionState`
(`domain/session/state.py:42-80`) tem `transcript`, `phase_outputs` e `user_inputs`, que
seriam contexto ainda mais rico — mas `sse.py:44-51` documenta que as projeções **nunca**
despejam esses campos crus porque carregam VOs não-serializáveis, e lê-los exige o serde
msgpack com allowlist (`checkpoint_serde.py`). **Fora de escopo (DR-3).**

### Decisões do usuário (discuss, 2026-07-20)

1. **Escopo:** o chat **só responde sobre o entregável**. Não altera artefato nenhum, não
   re-executa fase. Motivo: pedir ajuste esbarraria em DR-3 da spec de sessões
   (versionamento — hoje `write_phase_artifact` sobrescreve), e responder é o que fecha a
   lacuna real de hoje, que é o texto fabricado.
2. **Histórico:** **persistido** em tabela nova. Mesma razão que motivou a spec de sessões
   — Fargate não tem disco durável e o state React morre no reload; e sem histórico cada
   pergunta seria isolada, sem memória do turno anterior.
3. **Transporte:** **SSE**, como as outras 4 rotas de sessão. O contrato JSON do protótipo
   (`{question} → {answer}`) é **descartado** — ele pertence a um backend que não existe
   aqui, e adotá-lo criaria uma quinta rota de sessão com um padrão de fio próprio.

---

## Requisitos

### Persistência

- **SQCF-01** — Existe `ai_squad.session_messages` com: `id`, `session_id` (FK →
  `ai_squad.sessions`, `ON DELETE CASCADE`), `role` (`user` | `assistant`), `content`
  (text), `created_at`. Migration Alembic encadeada na cabeça atual (`c4a91d7b2e58`).
- **SQCF-02** — Índice `(session_id, created_at)` — é a única leitura que existe (o
  histórico de uma sessão em ordem cronológica), espelhando o índice do `ChatMessage` do
  `api-app`.
- **SQCF-03** — As mensagens **não repetem `tenant_id`/`user_sub`**: o dono é o da sessão,
  via FK. Uma segunda cópia da identidade poderia divergir da primeira, e a autorização
  (SQCF-08) já resolve o escopo pela sessão. *(Difere do `ChatMessage` do `api-app`, que
  carrega `tenantId` próprio — lá não há sessão dona com identidade.)*
- **SQCF-04** — Port `ChatMessageRepository` + adapter Postgres, no padrão dos ports
  existentes (`SessionRepository`, `ArtifactRepository`): sem SQLAlchemy vazando para a
  borda, contrato async.

### Resposta

- **SQCF-05** — A resposta é produzida por `LLMPort.invoke_text`, com contexto montado por
  uma **função pura e testável** a partir de: o `challenge` da sessão, os artefatos
  (`session_artifacts`, em ordem de `position`) e os últimos turnos do histórico. A política
  de truncagem é **explícita** (o que entra, em que ordem, e o que é cortado primeiro
  quando não cabe) — não um `join` implícito.
- **SQCF-06** — O prompt deixa claro que o assistente responde **sobre uma sessão já
  executada** e **não pode alterá-la**. Um pedido de mudança recebe uma resposta que diz
  isso — nunca uma confirmação fabricada como a de hoje (`CanvasView.tsx:715-719`), que é
  precisamente o defeito que esta spec remove.
- **SQCF-07** — Sessão sem artefato nenhum ainda (`running`, ou execução que não consolidou)
  é caso de primeira classe: o chat responde que ainda não há material, em vez de mandar um
  prompt vazio ao LLM.

### Contrato HTTP

- **SQCF-08** — `POST /squad/sessions/{id}/chat` exige `require_owner` **e**
  `ensure_session_owner(..., must_exist=True)`, com a recusa **antes do primeiro `yield`**
  (depois dele a resposta já é 200 e a falha de autorização viraria `event: error`). Sessão
  de outro dono → **404 com o mesmo corpo** do 404 de inexistente.
- **SQCF-09** — A rota responde **SSE** no formato de `sse.py`. A pergunta do usuário é
  persistida **antes** da chamada ao LLM e a resposta **ao fim**; falha do LLM vira
  `event: error` no fio, como nas rotas de execução — nunca 500 no meio do stream.
- **SQCF-10** — `GET /squad/sessions/{id}/chat` devolve o histórico da sessão em ordem
  cronológica, com a mesma regra de propriedade. É o que permite reidratar a conversa
  depois de um F5 — sem ele, persistir seria inútil para o usuário.
- **SQCF-11** — Sem repositório (boot sem `DATABASE_URL`) as duas rotas respondem **503**,
  como `deliverable` e `sessions`. Não há caminho degradado: um chat sem histórico e sem
  dono conhecido é pior do que a recusa.

### Web

- **SQCF-12** — No modo `AI_SQUAD_ENABLED`, `handleSend` do `CanvasView` deixa de responder
  o texto canned e passa a consumir o SSE de `POST /squad/sessions/{id}/chat`. O ramo do
  protótipo (`CREW_ENGINE_ENABLED`, `askSquadSession`) **permanece intacto** — é outro modo.
- **SQCF-13** — A conversa é reidratada de `GET .../chat` ao abrir o canvas de uma sessão
  existente.
- **SQCF-14** — Erro (503, 404, rede) vira estado visível de erro no chat, **nunca** uma
  resposta vazia ou um balão silencioso — mesma regra que a spec de sessões impôs à
  biblioteca ("falha nunca vira lista vazia"). Vale também para o `CanvasView.tsx:574-576`,
  onde hoje o `.catch` do entregável faz um 503 renderizar como "sessão sem artefatos".

---

## Fora de escopo (declarado)

- **DR-1 — Alterar o entregável pelo chat.** Decisão 1 do usuário. Exigiria versionamento
  de artefato (DR-3 da spec de sessões: `write_phase_artifact` sobrescreve hoje) e
  re-execução de fase. O schema de SQCF-01 **não deve impedir** isso depois.
- **DR-2 — Chat com voz de persona.** Responder como o expert/lead via
  `catalog_experts.persona_md` foi considerado e adiado: levanta uma questão de produto
  ainda não respondida (quem responde — o lead? o time todo?) e encarece o prompt.
- **DR-3 — Contexto vindo do checkpoint.** `transcript`/`phase_outputs`/`user_inputs` do
  `SessionState` seriam contexto mais rico, mas exigem o serde msgpack com allowlist e
  carregam VOs não-serializáveis (`sse.py:44-51`). Os artefatos consolidados bastam.
- **DR-4 — Reusar o contrato do protótipo** (`{question} → {answer}` em `localhost:5810`).
  Descartado na decisão 3: o backend não existe neste repo e o formato destoaria das 4
  rotas de sessão.
- **DR-5 — `streamMockText` / `EXPERT_WORK_MS`.** Continuam servindo o modo mock
  (`VITE_AI_SQUAD=0`) e outros consumidores (`ChatView`, `HomeView`). Saem quando a flag
  virar permanente — mesma decisão da spec de sessões (DR-4 lá).
- **DR-6 — `api-gateway`.** Nada a fazer: `/squad` é proxy identidade e o hook de tenant é
  global. Uma rota nova sob `/squad` já chega com os headers.

---

## Riscos e incertezas

- **R1 (alto) — Custo e janela de contexto.** Cada pergunta manda artefatos + histórico ao
  LLM. Uma sessão longa pode ficar cara por turno, e o `TranscriptEntry`/`total_cost` do
  motor **não cobre** chamadas fora do grafo. Sem medição, o custo do chat é invisível.
  A política de SQCF-05 precisa ser conservadora por default. **A decidir no Design:** o
  `session_messages` guarda `tokens_spent`/`llm_model` (como o `ChatMessage` do `api-app`)?
- **R2 (médio) — Ainda não há UAT com LLM real.** As duas specs irmãs foram executadas sem
  nenhuma sessão ponta-a-ponta (R5 delas: Azure exige VPN). Esta feature é **inteiramente**
  sobre qualidade de resposta de LLM — é a primeira em que o gate automatizado prova pouco.
  O risco é maior aqui do que nas irmãs, não igual.
- **R3 (médio) — Bloqueios operacionais herdados.** `DATABASE_URL` não existe em secret
  nenhum do `api-ai-squad` e dev roda a imagem antiga do `api-squad`. Com SQCF-11, o chat
  responde 503 em dev até isso cair — igual às rotas de sessão.
- **R4 (baixo) — `apps/web` sem `strictNullChecks`.** `tsc --noEmit` não verifica nulo neste
  app; toda tarefa de web precisa de teste real (ver `project_web_sem_strict_null_checks`).
- **R5 (baixo) — Concorrência de turnos.** Duas perguntas simultâneas na mesma sessão
  gravariam duas linhas; a ordem por `created_at` pode empatar. Improvável na UI (o input
  bloqueia durante o stream), mas o `ORDER BY` precisa de desempate determinístico.

---

## Critérios de aceite

| # | Critério |
|---|---|
| 1 | `alembic upgrade head` cria `ai_squad.session_messages`; `alembic check` limpo |
| 2 | `POST /squad/sessions/{id}/chat` responde SSE com texto do LLM sobre a sessão |
| 3 | A pergunta e a resposta ficam em `session_messages` e voltam em `GET .../chat` |
| 4 | Sessão de outro `x-user-sub` → **404** nas duas rotas, corpo idêntico ao de inexistente, **e nenhuma linha gravada** |
| 5 | Sem banco → **503** nas duas rotas |
| 6 | Sessão sem artefato → resposta explicando, sem chamada ao LLM com prompt vazio |
| 7 | Pedido de alteração recebe recusa honesta, não confirmação fabricada |
| 8 | No canvas, a resposta real substitui o texto canned; F5 reidrata a conversa |
| 9 | Erro (503/404/rede) vira estado de erro visível, nunca balão vazio |

**Nota de verificação (lição de SQSP-09, 2026-07-20):** o critério 4 vale para **as duas**
rotas novas, e cada uma precisa do seu teste. Um critério provado contra uma rota só já
passou por completo nesta plataforma uma vez — ver `feedback_criterio_aceite_amostra_de_um`.
Os testes de recusa devem ser validados por **mutação** (desligar a guarda e confirmar que
ficam vermelhos).
