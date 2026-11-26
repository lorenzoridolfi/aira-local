# Motor v2 do AI Squad — três endpoints versionados, tabelas existentes

**Status:** IMPLEMENTADO — todas as tarefas verdes. A T3 (`crew_data`) esteve bloqueada e
saiu do bloqueio em 2026-08-14: o que parecia exigência do corpus era um defeito da v1
(filtros Jinja não registrados, degradando o readout em silêncio). Gate final:
**870 passed, 173 skipped, 0 failed**. Ver o desfecho em `tasks.md`.
**Revisão:** 4 — 2026-08-13. Rev. 1: 16 rotas + 3 tabelas. Rev. 2: 1 rota. Rev. 3: 3 rotas.
Rev. 4: o front vai para a v2 **sem variável de ambiente**.
Rev. 5: o motor da v2 usa o **provider da v1**, que virou superconjunto. Ver §9.
**Base:** `.specs/features/sessao-de-trabalho-stream/tech-doc.md`
**Escopo:** Large — um pacote Python novo, três rotas, uma linha no gateway, três chamadas no front.

---

## 1. Objetivo

Rodar o **motor** do `aira-demo-febraban` dentro do `api-ai-squad`, exposto por **três endpoints
versionados** — os que compõem o *início e o acompanhamento* de uma sessão —, gravando nas
**tabelas que já existem**. Todo o resto do ciclo de vida continua nas rotas atuais da v1, sem
alteração nenhuma.

```
POST /squad/v2/sessions                        ┐
POST /squad/v2/sessions/{id}/stream/ticket     │ AS TRÊS ROTAS NOVAS
GET  /squad/v2/sessions/{id}/stream            ┘

GET    /squad/sessions            ┐
GET    /squad/sessions/{id}       │ rotas da v1, INTOCADAS,
PATCH  /squad/sessions/{id}       │ servindo as sessões da v2
DELETE /squad/sessions/{id}       │ porque leem as MESMAS tabelas
PATCH  /squad/sessions/{id}/hitl  │
GET|POST /squad/sessions/{id}/chat┘
```

A ideia que sustenta o desenho continua a mesma da revisão 2: **se o motor novo escreve nas
mesmas tabelas, todas as rotas de leitura da v1 já servem as sessões dele**. O que a revisão 3
acrescenta é que o *acompanhamento ao vivo* também é da v2 — o que dá a ela um canal próprio,
livre para divergir sem tocar na v1.

**O trio é indivisível.** Não é uma escolha de granularidade: o `EventSource` não envia
`Authorization`, então o stream exige um ticket, e o ticket tem de ser emitido pela mesma versão
que valida — daí os três juntos, e não o stream sozinho.

---

## 2. O que o motor do demo traz

Levantado do fonte (tech-doc §11): ferramental de spawn com rodadas de tool-use, modos de
dossiê e de métodos, cache de prompt, `service tier`, extração estruturada por JSON schema,
`ProviderUnavailable` com mensagem legível, verificação com `VerdictClaim`, e um
`deliverable.py` de 3.270 linhas contra 672 da v1.

---

## 3. Decisões

| # | Decisão | Escolha | Rev. |
|---|---|---|---|
| D1 | Como servir | Pacote `src/v2/` montado por **uma linha aditiva** em `src/main.py` | 1 |
| D2 | Persistência | ~~Tabelas novas~~ → **as existentes** (`sessions`, `artifacts`, `chat`), pelo `src/store.py` atual | 2 |
| D3 | Config | `src/v2/config.py` = o config do demo, com seus defaults, isolado | 1 |
| D4 | Chave no front | ~~Flag `VITE_SQUAD_API_VERSION`~~ → **constante de código**: `SQUAD_RUN_BASE = '/squad/v2'` | **4** |
| D5 | Superfície | ~~16 rotas~~ → ~~1 rota~~ → **3 rotas** (criação + ticket + stream) | **3** |
| D6 | Canal de eventos | **O broker da v1**, compartilhado — não um próprio | **3** |
| D7 | Evento `token` | Branch presente no gerador, **produtor desligado** | **3** |
| D8 | Provider de LLM | ~~`src/v2/llm/provider.py` próprio~~ → **o `src/llm/provider.py` da v1**, que recebeu as capacidades do demo como superconjunto aditivo | **5** |

---

## 4. Requisitos funcionais

### RF-1 — `POST /squad/v2/sessions`

Contrato **idêntico** ao `POST /squad/sessions` da v1, com as mesmas guardas na mesma ordem:
`challenge` vazio → 422; time inexistente → 404; `client_key` com sessão viva → devolve a
existente com `reused: true`; teto de concorrência cheio → 429.

```jsonc
{ "challenge": "…", "squad": "opportunity-committee", "client_key": "…" }
→ { "session_id": "a1b2c3d4e5f6", "status": "running" }
```

### RF-2 — `POST /squad/v2/sessions/{id}/stream/ticket`

Emite o ticket de curta duração para abrir o stream da v2. Reusa `src/stream_ticket.py`
(importado, **não alterado**): JWT HS256 com `sid`, `jti`, `exp`, uso único no Redis. 404 quando
a sessão não existe. Exige JWT (é `fetch` com Bearer).

### RF-3 — `GET /squad/v2/sessions/{id}/stream`

O gerador SSE portado do demo (`demo/routes/sessions.py:373`), com três adaptações:

1. **valida o ticket** antes de abrir (RN-2);
2. **relaia `plan` e `progress`** além de `phase`/`gate`/`ended`, para a UI manter checklist e
   barra (RN-6);
3. o branch de `token` fica no gerador, **sem produtor** (D7).

Mantém do demo: catch-up das fases persistidas, keepalive de 1 s, watchdog que encerra pelo
store, e o `sent` que evita fase duplicada.

### RF-4 — Persistência nas tabelas existentes

O worker da v2 grava por `src/store.py` (o da v1, **importado, não alterado**):
`create_session`, `add_artifact`, `set_status`, `set_readout`, `set_deliverable`. Nenhuma
tabela, coluna, índice ou migration é criada.

### RF-5 — As rotas da v1 servem as sessões da v2

Sem alteração, passam a atender sessões criadas pela v2: `GET /sessions`,
`GET /sessions/{id}`, `PATCH /sessions/{id}`, `DELETE /sessions/{id}`,
`PATCH /sessions/{id}/hitl`, `GET|POST /sessions/{id}/chat`.

### RF-6 — Canal de eventos compartilhado

O worker da v2 publica no `events.broker` da v1 (D6). Consequência deliberada: **os dois streams
são intercambiáveis** — o da v1 entrega uma sessão da v2 e vice-versa. É o que faz uma sessão
criada antes da virada continuar acompanhável depois dela, em vez de cair em keepalive mudo.

### RF-7 — `crew_data` substituída

`apps/api-ai-squad/crew_data` passa a ser a do demo, preservando os campos locais (RN-7). É dela
que o motor da v2 lê receitas, agentes, manifestos e dossiês — o loader do demo é de arquivo.

**Exceção:** dos 7 manifestos que o demo traz, 5 ficam em `crew_data/squads-inprogress/` —
pasta versionada que ninguém lê, para os squads que ainda não executam. O catálogo os
publica como `preview`. Ver o desfecho da T3 em `tasks.md`: promover é mover o `.yaml` para
`crew_data/squads/` **e** virar o `status` no seed, na mesma mudança.

### RF-8 — O front aponta para as três, sem variável de ambiente

O `squad-engine.ts` monta **create, ticket e stream** sobre `/squad/v2`; as outras seis
chamadas continuam em `/squad/...` sem alteração.

A base é **constante de código** (`SQUAD_RUN_BASE = '/squad/v2'`), não env. Um build fala
com uma versão, e trocar de versão é um commit revisável — em vez de uma variável que
diverge entre ambientes sem rastro no diff e que, faltando num deploy, volta em silêncio
para a v1.

**Consequência:** `createSquadSession` deixa de enviar `hitl` em qualquer caso. O parâmetro
segue na assinatura (o `CanvasView` o passa a partir de `HITL_ENABLED`), mas não tem mais
efeito — a v2 não pausa em gate (RN-4), e o contrato de lá é `extra="forbid"`, então enviar
o campo não seria ignorado: viraria 422 e a sessão não nasceria.

---

## 5. Restrições

### RN-1 — Alteração no código existente do `api-ai-squad`: **duas**

| Arquivo | Alteração | Por quê |
|---|---|---|
| `src/main.py` | **+8 linhas** (2 de código, 6 de comentário): import do router da v2 e `include_router(prefix="/squad/v2")` | FastAPI não tem autodiscovery |
| `src/llm/provider.py` | **+290 / −5** — superconjunto aditivo (D8) | ver abaixo |

⚠ **A rev. 5 sobrepõe a restrição original** ("o código atual não deve ser alterado"), por
decisão explícita: ter DOIS providers lendo as mesmas envs `CREW_*` significava duas
construções de client, dois tratamentos de erro e dois lugares por onde a credencial entra,
sem nada que garantisse que seguiriam concordando.

As 5 linhas "removidas" são 4 assinaturas de `complete()` estendidas com um keyword-only
novo e 1 chamada que passa a repassá-lo. **Nenhum comportamento saiu**: todo parâmetro
acrescentado tem default que reproduz o corpo de requisição anterior, e o campo só entra no
JSON quando pedido — um `"tools": None` quebraria servidor compat local, que é a mesma
armadilha do `max_completion_tokens` já documentada no arquivo.

`alembic/` continua intocado.

**O que entrou em `src/llm/provider.py`:** `NO_DASH_RULE`; `ProviderUnavailable` +
`is_terminal_provider_error` + `raise_if_terminal`; `medindo()` e o acúmulo de usage por
thread; `sem_fallback`, `supports_tools()`, `supports_json_schema()` e `complete_tools()` na
base (com degradação para `complete` em quem não suporta); e, no `OpenAICompatProvider`, o
laço de function calling e o repasse de `tools`/`tool_choice`/`response_format`.

**O que NÃO entrou** (o motor da v2 não chama): cache de prompt, `service tier`,
`FallbackProvider` e `available_models`.

### RN-2 — O stream da v2 é autenticado

**Desvio deliberado do código do demo**, que abre o stream sem autenticação. Na Plataform o
`EventSource` não envia `Authorization`, e declarar um path público num serviço que o ALB expõe
é abrir de verdade. A v2 reusa o ticket da v1 — mesmo módulo, mesmo segredo, mesmo Redis.

**O ticket autoriza uma SESSÃO, não uma versão:** o claim carrega `sid`, não o prefixo. Um
ticket emitido pela v1 abre o stream da v2 e vice-versa. É coerente com RF-6 e não é uma brecha
— quem tem o ticket já tinha JWT para emiti-lo.

### RN-3 — O gateway precisa liberar o path novo

`isPublicPath` isenta de JWT só o path exato `^/squad/sessions/[^/]+/stream$`. O stream da v2 é
outro path e seria barrado com 401 antes de chegar ao serviço. **Uma linha** em
`apps/api-gateway/src/plugins/auth.helpers.ts` acrescenta o regex da v2 — e continua **não**
casando `/stream/ticket`, que é JWT normal.

Fora da restrição de RN-1, que nomeia o `api-ai-squad`.

### RN-4 — Sessões da v2 rodam em modo autônomo (`hitl=false`)

**Limitação direta de D5.** Retomar um gate é `POST /squad/sessions/{id}/approve`, que **não
está entre os três endpoints versionados** e relança o motor da v1. Sem coluna que marque qual
motor criou a sessão, ela não tem como saber.

Portanto a rota nova não aceita `hitl` e passa `gate_pause=None` ao motor. Reverter custa um
quarto endpoint (`POST /squad/v2/sessions/{id}/approve`) — fora deste escopo.

### RN-5 — Campos do demo que as tabelas atuais não guardam

| Campo | Destino |
|---|---|
| `degraded_reason` | **descartado** — a UI volta a inferir a causa da degradação |
| `missing_slots` | **descartado** |
| `contributions` (quem disse o quê, cru) | **descartado** |
| `artifact` (nome do trilho) | **descartado** |

`degraded`, `panel_ok` e `panel_total` continuam gravados: o *sinal* de degradação sobrevive; o
que se perde é o *motivo*.

### RN-6 — `plan` e `progress` derivados no worker

O motor do demo não tem os callbacks `on_plan`/`on_progress`. O worker da v2 os deriva: o `plan`
das fases da receita mais a cauda, publicado uma vez; o `progress` no `on_phase` — a fase que
chegou vira `done`, a seguinte vira `running`. Ambos vão ao `session_live` da v1 (importado, não
alterado), que é de onde o catch-up do stream os relê.

Sem isso a UI da v2 fica sem checklist e sem barra, com o canvas parado até a primeira fase
concluir.

### RN-7 — Preservar os campos locais de `crew_data`

15 agentes do `crew_data` atual declaram `model:`; nenhum do demo declara, e o parser da v1 lê
esse campo (`src/corpus/parser.py:223`). A substituição preserva as 15 linhas.

### RN-8 — Nada identifica a LLM numa resposta

O contrato da rota de criação não tem `models` (mesmo motivo que o removeu da v1,
`src/routes/sessions.py:83-87`), e `extra="forbid"` faz campo desconhecido virar 422. O
`GET /models` e o `/health` com provider do demo não são portados — D5 não os inclui.
`models_effective` é gravado como auditoria e a rota `GET` da v1 já o exclui da resposta.

### RN-9 — A v2 não pode derrubar a v1

O import da v2 acontece no boot da v1. Proibido em `src/v2/`: `raise`/`sys.exit` em tempo de
import, I/O de rede no import, criação de diretório no import. Verificado no fonte do demo.

---

## 6. Fora de escopo

- Retomada de gate no motor da v2 (RN-4) — exigiria um quarto endpoint.
- `POST /cancel` e `GET /logs.md` do demo — quinto e sexto.
- Ligar o produtor de `token` (D7) — exige o `onToken` de volta no cliente do web.
- Persistir `degraded_reason`, `missing_slots`, `contributions`, `artifact` (RN-5).
- Catálogo, triagem e biblioteca: continuam na v1 e nem existem no demo.
- **A UI do entregável.** O port trouxe o MOTOR; os componentes do `apps/web` ficaram na
  geração anterior. Medido em 2026-08-14 no Comitê de Oportunidades:
  `OpportunityCommitteeReadout.tsx` tem 689 linhas no web contra 1.208 no demo, e **nove
  campos que a v2 emite não são renderizados** — `brief.como_podemos`,
  `conceitos[].impacto`, `.esforco`, `.lentes`, `.parceiro_sugerido`, `decisao.eliminados`,
  `recomendacao.primeira_acao`, `.criterio_de_sucesso` e o `fontes` de topo (o
  `SourceChips.tsx` nem existe no web). Os TIPOS de `squad-engine.ts` também não os
  conhecem, então é a cadeia inteira que está atrás. **Não quebra**: `apps/web` não tem
  `strictNullChecks`, campo ausente é `undefined` e some da tela sem sinal nenhum.
  ⚠ Sincronizar não é cópia: há áreas em que o web está À FRENTE do demo (ver a memória de
  perfis/firmográficos B2B), e `verificacao` é um exemplo de reorganização, não de atraso —
  o demo a moveu para o bloco compartilhado `readout-viz.tsx`.
- Depreciar a v1, mexer em infra, fazer deploy.

---

## 7. Critérios de aceite

| ID | Critério | Como se prova |
|---|---|---|
| CA-1 | A v1 não regride | `pytest` com o mesmo par (passes, falhas) do baseline de T0 |
| CA-2 | As três rotas existem, e são três | `tests/v2/test_boot.py`: os 3 paths em `app.routes` e **nenhum outro** sob `/squad/v2` |
| CA-3 | Grava nas tabelas existentes | `tests/v2/test_persistencia.py` (`pg`): a sessão da v2 é lida por `store.get_session` e listada por `GET /squad/sessions` |
| CA-4 | Zero DDL | `git diff --stat -- alembic/` vazio; `tests/v2/test_sem_ddl.py` afirma metadata inalterada |
| CA-5 | O stream da v2 fala o protocolo esperado | `tests/v2/test_stream_protocolo.py`: o **texto** dos frames `plan`, `progress`, `phase`, `ended`, o keepalive e o watchdog |
| CA-6 | O stream da v2 exige ticket | `tests/v2/test_stream_ticket.py`: sem ticket → 401; ticket de outro `sid` → 401; válido → 200 `text/event-stream` |
| CA-7 | Contrato de criação idêntico | `tests/v2/test_contrato.py`: 422, 404, 429, `reused`, `models` → 422 |
| CA-8 | Modo autônomo | `tests/v2/test_sem_gate.py`: receita com fase `gate` roda até o fim, sem `awaiting` |
| CA-9 | Streams intercambiáveis | `tests/v2/test_broker_compartilhado.py`: o que o worker da v2 publica sai também pelo gerador da v1 |
| CA-10 | `crew_data` preserva os locais | `tests/v2/test_crew_data_model_preservado.py`: os 15 `model:` |
| CA-11 | O gateway libera só o stream | `apps/api-gateway`: `isPublicPath('/squad/v2/sessions/abc/stream')` verdadeiro; `.../stream/ticket` falso |
| CA-12 | O front chama a versão certa | `apps/web`: create, ticket e stream em `/squad/v2`; **get, list, chat, approve, rename, delete sempre em `/squad/`**; e `SQUAD_RUN_BASE` não vem de env |
| CA-13 | Teto único | `tests/v2/test_teto_unico.py`: a rota nova e a da v1 disputam o mesmo semáforo |
| CA-14 | Todo squad acionável roda na v2 | `tests/v2/test_cobertura_do_catalogo.py`: todo `engine_slug` `live` do seed do catálogo tem manifesto carregável pelo loader da v2 |
| CA-15 | Um provider só, e o antigo intacto | `tests/v2/test_provider_superset.py`: sem os campos novos o corpo da requisição é byte a byte o de antes; `tests/v2/test_boot.py`: `src/v2/llm/` não existe e o motor resolve o provider em `llm.provider` |

---

## 8. Riscos

| Risco | Impacto | Mitigação |
|---|---|---|
| Import da v2 quebra o boot da v1 | serviço inteiro fora | RN-9 + CA-2 |
| Gateway não liberado → stream 401 | a v2 sobe e não streama | RN-3 + CA-11; o teste do gateway roda no gate final |
| Sessão da v2 pausa num gate | fica `awaiting` para sempre (approve retomaria no motor errado) | RN-4: `gate_pause=None`, provado por CA-8 |
| `plan` derivado diverge do que o motor roda | barra da UI mente | RN-6 monta o plano da MESMA receita que o motor carrega; T4 confirma a cauda |
| Reidratar com a flag trocada | stream mudo | D6 elimina: o broker é o mesmo, os dois streams servem as duas versões (CA-9) |
| Perda silenciosa de `degraded_reason` | banner volta a adivinhar | RN-5 registra; regressão aceita, não bug |
| `crew_data` do demo apaga campo local | corpus da v1 degradado na próxima ingestão | RN-7 + CA-10 |
| Gerador da v2 vira cópia que deriva da v1 | dois streams divergindo em silêncio | CA-5 fixa o texto dos frames dos dois; o da v1 já tem `tests/test_stream_protocolo.py` |
| **Squad do catálogo sem manifesto no `crew_data`** | **404 na criação, depois de o usuário escrever o desafio** | **CA-14. Sem a flag não há como voltar para a v1 em runtime, então esta passou a ser falha dura** |

---

## 9. Histórico das revisões

| | Rev. 1 | Rev. 2 | Rev. 3 | Rev. 4 |
|---|---|---|---|---|
| Rotas novas | 16 | 1 | **3**  3 |
| Tabelas | 3 novas + migration | nenhuma | nenhuma  nenhuma |
| `src/v2/store.py` | ~450 linhas | não existe | não existe  não existe |
| Broker | próprio | o da v1 | **o da v1** (D6, agora explícito)  o da v1 |
| Stream | próprio, protocolo do demo | o da v1 | **próprio, protocolo da v1**  próprio |
| Ticket | próprio | o da v1 | **próprio, módulo da v1**  próprio |
| Alterações em código existente (`api-ai-squad`) | 2 | 1 | **1**  **1** |
| `apps/api-gateway` | 1 linha | nenhuma | **1 linha**  1 linha |
| Mudanças no `apps/web` | 9 chamadas | 1 | **3**  **3, sem env** |
| Tarefas | 14 | 9 | **11**  11 |
| Gate HITL na v2 | sim | não | **não** (RN-4)  não |
