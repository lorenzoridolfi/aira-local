# Spec — Persistência resiliente na geração de personas (incidente 19/08/2026)

**Escopo:** Large — 2 defeitos independentes no `api-personas-sinteticas-quali`, ~7 arquivos + testes
**Origem:** incidente em AIRA-DEV (546494700342), 19/08/2026, 17:21–17:34 BRT
**Serviço:** `apps/api-personas-sinteticas-quali`

## Evidência

Log group `AiraPlatformDevStack-...PersonasLogGroupFE40012A-MuVVYzX4wnlt`, task
`8d71655711754621afb940889d640324` (sem restart, sem 4xx/5xx no ALB — os dois defeitos são
invisíveis para a infra porque o `except Exception` do worker os engole).

**8 falhas de worker**, em dois incidentes de causa distinta:

| hora (BRT) | n | exceção |
|---|---|---|
| 17:21:10 | 1 | `asyncpg.exceptions.CharacterNotInRepertoireError: invalid byte sequence for encoding "UTF8": 0x00` |
| 17:31:36 → 17:33:53 | 7 | `asyncpg.exceptions.ForeignKeyViolationError` em `fk_personas_grupo_id` |

---

## Defeito A — byte NUL (`\x00`) do LLM chega cru ao Postgres

### Causa raiz (confirmada)

O INSERT que estourou grava 9 colunas:

```sql
INSERT INTO personas.personas (id, nome, criado_em, dados, grupo, grupo_id,
                               prompt_simulacao, user_id, tenant_id)
```

**`dados` não é o vetor.** `_dumps` (`adapters/persistence/mappers.py:36-39`) usa `json.dumps`,
que escapa caracteres de controle: `json.dumps({'a': 'x\x00y'})` → `'{"a": "x\\u0000y"}'`, sem
nenhum NUL cru. Verificado executando.

O vetor são as **colunas de texto puro** do mesmo mapper, atribuídas sem passar por JSON
(`mappers.py:58-70`): `nome` (`Text`), `grupo` (`Text`) e sobretudo **`prompt_simulacao`**
(`MediumText`), que vem direto de `p.dados.get("prompt_simulacao")` — texto longo gerado pelo LLM.
O Postgres recusa `\x00` em qualquer coluna `text`/`varchar`, e o insert inteiro morre.

**Como o byte entra** (medido em `design.md` §0): o LLM não emite um NUL cru — um NUL cru dentro
de JSON faz `json.loads` levantar `JSONDecodeError`. Ele emite a **sequência de escape
`\u0000`**, que é JSON válido e que o `json.loads` **decodifica em um NUL real** na string
Python. Por isso o saneamento tem de ocorrer **depois** do parse, sobre os valores já decodificados.

Não é exclusivo de personas: `respostas_entrevista.resposta`, `sinteses_entrevista.sintese`,
`sinteses_perguntas.sintese` e `entrevistas.roteiro` guardam a mesma classe de texto e correm o
mesmo risco.

### Requisitos

- **RF-01 — Saneamento na origem:** nenhuma string produzida pelo cliente LLM
  (`adapters/llm/openai_client.py`) sai do adapter contendo `\x00`. Os pontos de saída são o
  retorno de `chat()` (linha 144), a **saída** de `_parse_json_response()` (linha 59 — atende
  `_structured_via_responses` e `_structured_via_chat`) e o caminho de `msg.parsed` do SDK
  (linhas 192-197, vivo porque `_structured_via_chat` cai em `.beta…parse()` quando
  `_strict_response_format` devolve `None`). Sanear a **entrada** do parse não remove nada — ver
  `design.md` §0.
- **RF-02 — Defesa no destino:** as colunas de texto puro escritas fora do `_dumps` também são
  saneadas antes do flush: `persona_to_orm`, `grupo_to_orm`, `entrevista_to_orm` (`mappers.py`) e
  `PersonaRepo.inserir_respostas` (`repositories.py:715-731`).
- **RF-03 — Saneamento cirúrgico:** a remoção atinge **apenas** `\x00`. Acentos, emoji, `\n`,
  `\t`, `\r` e qualquer outro caractere permanecem byte a byte idênticos.
- **RF-04 — Sem migration:** nenhuma alteração de schema. Linhas já gravadas não são reescritas.

---

## Defeito B — grupo excluído com geração em voo

### Causa raiz (confirmada)

Linha do tempo do lote de 12 personas:

```
17:26:29  POST /personas/grupos                    → 201  grupo 2caab558-…
17:27:07  12 workers arrancam (Semaphore, PERSONAS_CONCURRENCY=5)
17:29:17…17:29:30  p1..p5 persistem normalmente
17:30:21  DELETE /personas/grupos/2caab558-…       → 204   ← grupo some
17:31:36…17:33:53  p6..p12 terminam a geração e estouram a FK, um a um
```

`GrupoService.deletar` (`application/grupo_service.py:109-126`) já **tem** uma trava de exclusão —
`entrevistas_ativas_do_grupo` → `PersonaEmEntrevistaAtiva` → 409 — mas ela só cobre pesquisa ativa.
Não existe nada equivalente para geração em andamento, e o estado "gerando" não é persistido em
lugar nenhum (`grupos_persona` não tem coluna de status).

Os workers, por sua vez, só descobrem o problema no `INSERT`, depois de já terem pago a chamada do
LLM: **cada um dos 7 queimou 129–150 s** antes de falhar.

### Consequências que o incidente expôs

1. **Vazamento de interno para o cliente.** `persona_generation.py:299` monta o evento SSE com
   `str(e)[:80]`, então o navegador recebeu literalmente
   `⚠️ Erro na persona Edson Martins: (sqlalchemy.dialects.postgresql.asyncpg.IntegrityError) <class 'asyncpg.excepti`.
2. **Sucesso falso no evento terminal.** Com 5 de 12 salvas, `gerar_direto_sse` ainda emite
   `evento_concluido(personas_salvas, total)` (`geracao/progress.py:136-145`), cuja mensagem é
   `"5 personas geradas com sucesso!"` e cujo `tipo` é `concluido`. O stream fecha em sucesso
   apesar das 7 falhas.

### Decisão de produto (tomada com o usuário, 20/08/2026)

Bloquear o DELETE com **409** enquanto houver geração em voo, seguindo o precedente do
`PersonaEmEntrevistaAtiva`, **e** cancelar limpo como defesa em profundidade.

### Requisitos

**B.1 — Trava de exclusão**

- **RF-05 — Marcador de geração em voo:** enquanto existir geração ativa para um `grupo_id`, existe
  um marcador em Redis com TTL. Redis já está wired no serviço (`adapters/messaging/redis_provider.py`,
  `get_redis_async_client`) e o padrão `set(key, "1", ex=TTL)` já é usado em
  `grupos_stream_service.py:79`.
- **RF-06 — Contrato hexagonal:** o marcador entra como `Protocol` em `ports/messaging.py`
  (ao lado de `JobStore`/`TicketStore`/`EventBus`) com adapter próprio em `adapters/messaging/`,
  injetado por `dependencies.py`. Nenhum `import redis` na camada `application`.
- **RF-07 — 409 no DELETE:** `DELETE /personas/grupos/{grupo_id}` responde **409** quando o
  marcador existe. Novo erro de domínio `GrupoEmGeracao` em `domain/errors.py`, mapeado em
  `_ERROR_STATUS` (`adapters/http/error_handlers.py:24-38`) e registrado no docstring-mapa de
  `errors.py`. A verificação vem **antes** de `u.grupos.deletar`.
- **RF-08 — Fail-open:** falha de Redis (indisponível, timeout) **não** bloqueia nem derruba o
  DELETE nem a geração. Loga em WARNING e segue — a trava do RF-11 continua protegendo o banco.
- **RF-09 — Liberação garantida:** o marcador é removido ao fim da geração em **qualquer** desfecho
  — sucesso, exceção ou desconexão do cliente (`finally`). O TTL é a rede de segurança para crash
  do processo, e é renovado enquanto o lote progride, para que um lote longo não expire sozinho.

**B.2 — Cancelamento limpo (defesa em profundidade)**

- **RF-10 — Sinal cooperativo no lote:** ao detectar que o grupo sumiu, os workers do lote que
  **ainda não começaram** não chamam o LLM. O sinal é compartilhado entre as tasks de
  `gerar_direto_sse` (`persona_generation.py:367-376`) e checado antes da primeira chamada de LLM
  do worker.
- **RF-11 — Confirmação antes do INSERT:** o worker confirma que `grupo_id` ainda existe na mesma
  UoW do insert (`persona_generation.py:259-269`); se não existe, não insere e não deixa
  `IntegrityError` escapar. A FK segue como última linha de defesa.
- **RF-12 — Desfecho honesto:** um lote interrompido pela remoção do grupo **não** termina com
  `tipo: "concluido"` + `"N personas geradas com sucesso!"`. O evento terminal informa o
  cancelamento e quantas personas foram efetivamente salvas.

**B.3 — Não vazar interno**

- **RF-13 — Mensagem de erro sem stack:** o evento SSE de falha de persona
  (`persona_generation.py:294-302`) não carrega `str(e)`. O cliente recebe mensagem em PT-BR,
  sentence case, sem nome de exceção, driver, ORM, provider ou modelo. O detalhe técnico continua
  **apenas** no log (`_perf_log.warning`, linhas 290-293, inalterado).
  **Segundo site, achado no design:** `sse.py:88` faz `yield _sse_erro(str(e))` — **qualquer**
  exceção do generator vira texto cru no browser. Mesmo tratamento: mensagem genérica no evento,
  `str(e)` só no log. O terceiro candidato, `error_handlers.py:59`, fica **como está**: só trafega
  `DomainError`, cuja mensagem é escrita por nós e é contrato do serviço.
- **RF-14 — Falha parcial visível:** com N salvas de M e M−N falhas por qualquer motivo, o evento
  terminal não afirma sucesso pleno. Reporta o número de falhas junto do número de salvas.

---

## Requisitos não-funcionais

- **RNF-01 — Caminho feliz intacto:** geração sem remoção de grupo e sem NUL produz exatamente os
  mesmos eventos SSE de hoje (`progresso` por sub-etapa, `concluido` ao fim, mesmas chaves).
- **RNF-02 — Sem migration, sem coluna nova.**
- **RNF-03 — Custo:** o saneamento do RF-01 roda uma vez por resposta de LLM; não pode introduzir
  cópia adicional do payload por persona no caminho quente.

---

## Fora de escopo (registrar como dívida)

- **Front.** O consumo do novo desfecho de cancelamento e da falha parcial em `apps/web` não entra
  aqui. A decisão de "fim de stream ≠ sucesso" já vive em
  [`.specs/features/sse-conclusao-falsa-personas/spec.md`](../sse-conclusao-falsa-personas/spec.md);
  esta spec só garante que o backend emita um terminal honesto para o front consumir.
- **Retry das personas perdidas.** As 8 personas do incidente não são recuperadas nem regeradas.
- **Backfill.** Linhas já gravadas antes do fix não são varridas atrás de `\u0000` escapado dentro
  de `dados` (que é válido e legível — não é corrupção).
- **`confirmar_preview_sse` e `gerar_personas_sse`** usam o mesmo `_worker_persona` e herdam RF-11
  e RF-13 de graça, mas o cancelamento cooperativo do RF-10 é especificado só para o caminho
  paralelo (`gerar_direto_sse`), que foi o do incidente. Auditar os sequenciais depois.

---

## Verificação

Runner: `cd apps/api-personas-sinteticas-quali && .venv/bin/pytest`.

Baseline medido em 2026-08-20 (T0): **330 passed, 82 skipped, 0 failed**. A suíte **é verde** —
as "~26 falhas de DB pré-existentes" do Concern #14 não existem mais; `tests/integration/`
inteiro pula sem `PERSONAS_QUALI_TEST_DB`. Logo o critério é **`0 failed`**, e qualquer falha é
regressão desta feature.

⚠️ Os testes marcados `pg` abaixo **pulam** sem Postgres (não há Docker nem banco local nesta
máquina). Valem no CI; a prova local vem dos unitários.

**Defeito A**
- `tests/unit/test_mappers_sanitizacao.py` (novo) — `persona_to_orm` recebendo `Persona` com
  `\x00` em `nome`, `grupo` e em `dados["prompt_simulacao"]`: o `PersonaORM` resultante não tem
  `\x00` em nenhuma das três colunas, e um caso de controle com `"ação 😀\n\tx"` sai idêntico
  (RF-01, RF-02, RF-03).
- `tests/unit/test_llm_client.py` — caso novo: resposta do provider com `\x00` no meio do texto →
  `chat()` devolve sem NUL; JSON estruturado com `\x00` dentro de um campo → `structured()`
  valida e o modelo não carrega NUL (RF-01).
- `tests/integration/test_repositories.py` — inserir uma `Persona` com `\x00` em
  `prompt_simulacao` contra o Postgres real persiste sem `CharacterNotInRepertoireError`, e a
  releitura devolve o texto sem o NUL (RF-01+RF-02 ponta a ponta).

**Defeito B**
- `tests/unit/test_grupo_service.py` (novo) — `GrupoService.deletar` com o store de geração
  respondendo "em voo" levanta `GrupoEmGeracao` e **não** chama `u.grupos.deletar`; com "livre",
  deleta como hoje; com o store levantando exceção, deleta assim mesmo (RF-07, RF-08).
- `tests/integration/test_routes_grupos_personas.py` — `DELETE /personas/grupos/{id}` com marcador
  presente devolve **409** e o grupo continua existindo; sem marcador devolve 204 (RF-07).
- `tests/unit/test_gerar_direto_stream.py` — lote de 12 com o grupo removido após a 5ª persona:
  nenhum worker posterior chama o fake de LLM (RF-10), nenhum `IntegrityError` escapa (RF-11), o
  evento terminal **não** é `concluido`/"com sucesso" (RF-12) e o marcador foi liberado ao fim
  (RF-09).
- `tests/unit/test_persona_generation.py` — worker que falha na persistência: o evento SSE emitido
  não contém nenhuma das substrings `IntegrityError`, `asyncpg`, `sqlalchemy`, `gpt`, `azure`
  (RF-13); e lote com 5 de 12 salvas produz terminal que reporta as 7 falhas (RF-14).
- `tests/unit/test_sse_wrap.py` — generator que levanta `RuntimeError("segredo: azure/gpt-5.4")`:
  o evento `tipo: "erro"` emitido por `_wrap` não contém `segredo`, `azure` nem `gpt` (RF-13,
  segundo site); e o `aclose()` do generator roda quando o cliente desconecta (RF-09, §2.4 do design).

**Gate**
- `.venv/bin/pytest` sem falha nova vs. baseline medido.
- `ruff check src` limpo nos arquivos tocados (guarda D-RUFF-01 do api-ai-squad não cobre este
  serviço, mas o hábito vale: `bugs=0` do Sonar não prova ausência de `NameError`).

---

## Rastreabilidade

| Req | Arquivo alvo |
|---|---|
| RF-01 | `adapters/llm/openai_client.py` |
| RF-02 | `adapters/persistence/mappers.py`, `adapters/persistence/repositories.py` |
| RF-03 | helper compartilhado (local a definir no design) |
| RF-05, RF-06 | `ports/messaging.py`, `adapters/messaging/` (novo), `dependencies.py` |
| RF-07 | `domain/errors.py`, `adapters/http/error_handlers.py`, `application/grupo_service.py` |
| RF-08, RF-09 | `application/grupo_service.py`, `application/persona_generation.py` |
| RF-10, RF-11, RF-12 | `application/persona_generation.py` |
| RF-13 | `application/persona_generation.py:294-302` |
| RF-14 | `application/geracao/progress.py` |
