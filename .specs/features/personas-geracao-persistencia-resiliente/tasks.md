# Tasks — Persistência resiliente na geração de personas

Executa [`spec.md`](./spec.md) segundo [`design.md`](./design.md).
Serviço: `apps/api-personas-sinteticas-quali` (venv `.venv`, Python 3.13.12).

## Gate de toda task

```bash
cd /Users/user/Projetos/Aira/Plataform/apps/api-personas-sinteticas-quali && \
  .venv/bin/pytest -q
```

✅ **A suíte É verde localmente** — T0 mediu **330 passed, 82 skipped, 0 failed** em
2026-08-20. A `TESTING.md` e o Concern #14 diziam "26 falhas de DB pré-existentes"; isso
**deixou de ser verdade** quando os testes de DB passaram a pular na ausência de banco. Ambos
os documentos foram corrigidos.

Portanto o critério de gate é o mais forte possível: **`0 failed`**. Qualquer falha é
regressão desta feature — sem ritual de `comm` sobre IDs, sem "ruído de baseline".

⚠️ **Os 82 skips são todos `PERSONAS_QUALI_TEST_DB` ausente** e cobrem
**`tests/integration/` inteiro**. Consequência direta para o plano: os critérios de aceite de
T3, T4 e T6 que dependem de Postgres real **pulam nesta máquina** — não há Docker daemon nem
Postgres local. Eles são escritos e valem no CI; a prova local vem dos testes unitários.
Para rodá-los aqui seria preciso subir o `docker-compose.yml` do serviço e exportar
`PERSONAS_QUALI_TEST_DB` (o conftest recria o schema por teste e **recusa** host RDS).

⚠️ Use caminho **absoluto** no `cd`. Um `cd` que falha em `cd X && cmd` não impede o `cmd` de
rodar no diretório errado, e a suíte "verde" do lugar errado parece confirmação.

📝 `.specs/codebase/TESTING.md` dizia que este serviço usa `pytest.ini`. **Não usa** — a config
está em `pyproject.toml [tool.pytest.ini_options]` (`asyncio_mode=auto`, `pythonpath=["src"]`,
markers `pg` e `integration`). Já corrigido na `TESTING.md` em 20/08/2026, junto com a linha de
comando, que omitia a venv.

## Status

**T0–T3 completas** (2026-08-20). T4–T11 pendentes. Duas MRs, confirmadas com o usuário:

- **MR A — defeito A (NUL):** T1–T3 ✅ **implementada**, branch `fix/personas-saneamento-nul`.
  **MR !411 → `develop` MERGEADA** e **MR !412 `develop`→`homolog` ABERTA**, 2026-08-20.
  https://gitlab.mjv.com.br/mjv-aira/aira-plataform/-/merge_requests/411
  https://gitlab.mjv.com.br/mjv-aira/aira-plataform/-/merge_requests/412
  Inclui um 6º commit: `tests/unit/test_briefing_setor_financeiro.py`, regressão ponta a ponta
  com briefing real de segmentação do setor financeiro (15 casos).
- **MR B — defeito B (grupo em voo):** T4–T11 pendente.

### Progressão do gate

| após | passed | skipped | failed |
|---|---|---|---|
| T0 (baseline) | 330 | 82 | **0** |
| T1 | 351 | 82 | **0** |
| T2 | 370 | 82 | **0** |
| T3 | 381 | 83 | **0** |

O +1 skip em T3 é o teste de regressão PG, que só roda com banco.

### Desvios da spec/design (MR A)

- **O design listava 3 saídas do adapter LLM; são 4.** `_structured_via_responses`
  também tem fast path (`resp.output_parsed`, `openai_client.py:195`), além do
  `msg.parsed` de `_extrair_structured`. Ambos saneados.
- **`tem_nul` acrescentado ao domínio (não previsto).** `_sanear_modelo` na primeira
  versão re-validava sempre que faltava texto bruto, e isso **quebrou 3 testes
  pré-existentes** que afirmam `out is expected` — o SDK entrega `output_parsed` sem
  `output_text` em vários casos. `tem_nul` permite devolver o **mesmo objeto** quando
  não há nada a sanear, preservando a identidade.
- **Armadilha do escape, agora comentada no fonte.** `_ESCAPE_NUL_JSON` precisa ser
  `"\\u0000"`. Escrito como `"\u0000"`, o literal Python vira o **próprio byte NUL** e a
  guarda passa a procurar a coisa errada — o saneamento silenciosamente nunca roda.
  Custou uma rodada de teste vermelho para achar.
- **`_dumps` ganhou docstring explicando por que NÃO é saneado**, com teste travando o
  não-comportamento. Sanear `dados` mudaria o conteúdo de linhas já gravadas.
- **Cobertura PG só no CI.** `test_persona_com_byte_nul_persiste_saneada` pula nesta
  máquina (sem Docker daemon, sem Postgres local).

---

## T0 — Baseline da suíte

**O quê:** congelar a lista de testes que já falham, antes de tocar em qualquer arquivo.

**Onde:** nada versionado no serviço. Saída em `/tmp` ou scratchpad; a lista vai para a
seção **Baseline medido** deste arquivo.

**Depende de:** —

**Done when:**
- `.venv/bin/pytest -q` rodado em working tree limpa; IDs das falhas extraídos e **ordenados**
  em arquivo.
- Contagem de passed/failed registrada abaixo, com data.
- ✅ A contagem divergiu do que a `TESTING.md` afirmava; a medição venceu e o documento foi
  atualizado (runner, comando e números).

**Tests:** —

**Gate:** n/a (é o gate).

**Status:** ✅ **Completa** (2026-08-20).

### Baseline medido — ✅ EXECUTADO 2026-08-20

```
.venv/bin/pytest -q -p no:cacheprovider
→ 330 passed, 82 skipped, 26 warnings  (412 coletados)  exit=0
```

**Zero falhas.** Lista de IDs de falha: vazia — não há arquivo a comparar.

Os 82 skips, todos de `tests/integration/`, por três mensagens equivalentes de
`tests/integration/conftest.py:41-43` (`PERSONAS_QUALI_TEST_DB` não definida):

| arquivo | skips |
|---|---|
| `test_repositories.py` | 16 |
| `test_services.py` | 10 |
| `test_routes.py` | 10 |
| `test_entrevista_service.py` | 10 |
| `test_entrevista_repositories.py` | 9 |
| `test_routes_orquestracao.py` | 6 |
| `test_sintese_service.py` | 4 |
| `test_settings_service.py` | 3 |
| `test_routes_grupos_personas.py` | 3 |
| `test_routes_entrevistas.py` | 3 |
| `test_resultado_agregado.py` | 2 |
| `test_relacionamentos.py` | 2 |
| `test_migrations.py` | 3 |
| `test_database_connection.py` | 1 |

**Docs corrigidas nesta task:**
- `.specs/codebase/TESTING.md` — runner (`pyproject.toml`, não `pytest.ini`), comando (com
  venv), e contagem (330/82/0, não "~350 — 26 falhas").
- `.specs/codebase/CONCERNS.md` #14 — marcado **resolvido**: a própria recomendação do
  concern ("isolar testes de DB atrás de marker/skip") foi implementada.

---

# MR A — defeito A: byte NUL

## T1 [P] — Helper `sem_nul`

**O quê:** remover **apenas** `\x00` de strings, recursivamente em `dict`/`list`/`tuple`.

**Onde:** `src/personas_sinteticas_quali/domain/persona_dados.py` (existente).

**Depende de:** —

**Reusa:** o módulo já abriga helpers de texto genéricos (`strip_diacritics`,
`titlecase_ptbr`, `normalize_ocean`) e o `safe_json_load` que os mappers consomem, e declara
no docstring "zero import de framework". Não criar módulo novo.

**Superfície:**
```python
def sem_nul(valor): ...
```
- `str` → `valor.replace("\x00", "")`
- `dict`/`list`/`tuple` → recursão preservando o tipo
- demais tipos → devolvidos **sem tocar** (int, float, bool, None, datetime, BaseModel)

**Done when:**
- Nenhum caractere além de `\x00` é alterado (RF-03).
- Recursão preserva o tipo do container.
- Não levanta para nenhum tipo de entrada.

**Tests:** `tests/unit/test_persona_dados.py` (existente, adicionar casos) —
`sem_nul` sobre str com NUL no meio/início/fim; dict aninhado com NUL em folha;
lista e tupla (tipo preservado); **caso de controle** `"ação 😀\n\tç — ok"` sai **idêntico**
por comparação de bytes; `None`/`int`/`bool` devolvidos por identidade.

**Gate:** padrão.

**Status:** ✅ **Completa** — commit `b864a1d5`. 351/82/0; mutação (no-op em str) derruba 9 casos; ruff limpo.

---

## T2 — Saneamento na origem (adapter LLM)

**O quê:** nenhuma string produzida pelo cliente LLM sai do adapter com `\x00` (RF-01).

**Onde:** `src/personas_sinteticas_quali/adapters/llm/openai_client.py`.

**Depende de:** T1.

**Reusa:** o módulo já importa de `domain/` (`domain.errors.ProviderNaoConfigurado`) — a
direção da dependência não muda.

**Três pontos, cada um atrás de uma guarda barata** (`design.md` §1.2 — sem cópia quando não
há NUL, atende RNF-03):

| ponto | guarda | ação |
|---|---|---|
| `chat()` retorno (linha ~144) | `"\x00" in texto` | `sem_nul(texto)` |
| `_parse_json_response()` (linha 59) | `"\\u0000" in texto` (o escape literal, **antes** do parse) | sanear o **dict devolvido** |
| `_extrair_structured()` (linhas 191-198) | `"\\u0000" in (msg.content or "")` | `response_model.model_validate(sem_nul(parsed.model_dump()))` |

⚠️ **Sanear a *entrada* de `_parse_json_response` não remove nada.** No texto bruto o NUL não
existe — existe o escape `\u0000`, de 6 caracteres, que o `json.loads` decodifica **em** um
NUL real. Medido em `design.md` §0. O saneamento é sempre **pós-decode**.

⚠️ O caminho `msg.parsed` **é vivo**: `_structured_via_chat` cai em
`client.beta.chat.completions.parse()` quando `_strict_response_format` devolve `None`
(linhas 187-188). Não ignorar.

**Done when:**
- `chat()` nunca devolve string com `\x00`.
- `structured()` nunca devolve modelo cujo dump contenha `\x00`, pelos **dois** caminhos
  (`response_format` estrito e `.beta…parse`).
- Sem NUL na resposta, nenhum `model_dump()`/`model_validate()` extra é executado.

**Tests:** `tests/unit/test_llm_client.py` (existente) —
resposta de `chat` com NUL cru → sem NUL; JSON com `\u0000` escapado dentro de um campo →
`structured()` valida e o modelo não carrega NUL; **caminho `msg.parsed`** com `\u0000` no
`msg.content` → modelo saneado; e um teste que prova a guarda: com resposta sem NUL, o
`model_dump` do dublê **não é chamado**.

**Gate:** padrão.

**Status:** ✅ **Completa** — commit `33e08d96`. 370/82/0; duas mutações derrubam 2 testes cada; +1 achado ruff (UP045, idioma do arquivo). Saneou **4** saídas, não 3.

---

## T3 [P] — Saneamento no destino (persistência)

**O quê:** defesa nas colunas de texto puro que não passam por `_dumps` (RF-02). Cobre também
texto que não veio do LLM (`instrucoes`/`label` colados pelo usuário).

**Onde:**
- `src/personas_sinteticas_quali/adapters/persistence/mappers.py` — `persona_to_orm`
  (`nome`, `grupo`, `prompt_simulacao`), `grupo_to_orm` (`label`, `description`),
  `entrevista_to_orm` (`nome`, `objetivo`, `arquivo_path`)
- `src/personas_sinteticas_quali/adapters/persistence/repositories.py:715-731` —
  `inserir_respostas` (`bloco`, `pergunta`, `resposta`)

**Depende de:** T1. `[P]` com T2 — arquivos disjuntos.

**Reusa:** `sem_nul` de T1; guarda `"\x00" in s` no mesmo estilo de T2.

**Done when:**
- Nenhuma das colunas listadas recebe `\x00`.
- **`_dumps` NÃO é alterado** — `json.dumps` já re-escapa o NUL como `\u0000`; a coluna
  `dados` nunca carregou o byte. Mudar isso quebraria a leitura de linhas existentes.

**Tests:**
- `tests/unit/test_mappers_sanitizacao.py` (novo) — `persona_to_orm` com `\x00` nas três
  colunas → ORM limpo; idem `grupo_to_orm` e `entrevista_to_orm`; caso de controle sem NUL
  sai idêntico byte a byte.
- `tests/integration/test_repositories.py` (existente, marcador `pg`) — inserir `Persona`
  com `\x00` em `prompt_simulacao` contra Postgres real persiste **sem**
  `CharacterNotInRepertoireError`, e a releitura devolve o texto sem o NUL.

**Gate:** padrão (`0 failed`). ⚠️ O teste `pg` novo **pula** nesta máquina — `test_repositories.py`
está entre os 16 skips do baseline. Ele vale no CI; a prova local é o `test_mappers_sanitizacao.py`.

**Status:** ✅ **Completa** — commit `21477e72`. 381/83/0; mutação derruba 7 dos 11 casos; zero achado ruff novo.

---

# MR B — defeito B: grupo excluído em voo

## T4 [P] — `GrupoRepository.existe` + erros de domínio

**O quê:** a peça que permite ao worker saber que o grupo sumiu, e os dois erros novos.

**Onde:**
- `src/personas_sinteticas_quali/ports/repositories.py` — `GrupoRepository` (Protocol)
- `src/personas_sinteticas_quali/adapters/persistence/repositories.py` — impl SQLAlchemy
- `src/personas_sinteticas_quali/domain/errors.py` — dois erros + o **docstring-mapa** do topo
- `src/personas_sinteticas_quali/adapters/http/error_handlers.py:24-38` — `_ERROR_STATUS`

**Depende de:** —

**Reusa:** o precedente inteiro de `PersonaEmEntrevistaAtiva` → 409 (`errors.py:64-79`,
`error_handlers.py:37`). Mesmo desenho, sem inventar.

**Superfície:**
```python
# ports/repositories.py :: GrupoRepository
async def existe(self, grupo_id: str) -> bool: ...
"""Existência crua, SEM escopo de tenant/dono — quem chama é o worker de geração,
já autorizado no POST que criou o lote. `obter()` exige user_id e não serve aqui."""

# domain/errors.py
class GrupoEmGeracao(DomainError): ...              # → 409, sai como resposta HTTP
class GrupoRemovidoDuranteGeracao(DomainError): ... # nunca vira HTTP, só evento SSE
```

**Done when:**
- Impl usa `select(exists().where(GrupoORM.id == grupo_id))` — sem carregar a linha.
- `GrupoEmGeracao` mapeado para `HTTP_409_CONFLICT` em `_ERROR_STATUS`.
- `GrupoRemovidoDuranteGeracao` **não** entra no `_ERROR_STATUS` (é intencional: só existe
  dentro do worker). Documentar isso no docstring da classe, senão a ausência parece
  esquecimento.
- Docstring-mapa do topo de `errors.py` atualizado com as duas entradas.

**Tests:**
- `tests/unit/test_ports.py` (existente) — `SQLAlchemyGrupoRepository` continua satisfazendo
  `GrupoRepository` com o método novo (`runtime_checkable`).
- `tests/integration/test_repositories.py` — `existe()` True para grupo criado, False para
  UUID inexistente, False depois de `deletar()`.
- `tests/e2e/` ou `tests/integration/test_routes.py` — `GrupoEmGeracao` levantada numa rota
  vira **409**, não 400.

**Gate:** padrão.

---

## T5 [P] — Port + adapter + setting + wiring do marcador

**O quê:** o estado "existe geração ativa para este grupo", multi-instância.

**Onde:**
- `src/personas_sinteticas_quali/ports/messaging.py` — `GeracaoEmVooStore` (Protocol)
- `src/personas_sinteticas_quali/adapters/messaging/redis_geracao_em_voo.py` (novo)
- `src/personas_sinteticas_quali/adapters/messaging/__init__.py` — export
- `src/personas_sinteticas_quali/config.py` — `personas_geracao_em_voo_ttl_seconds: int = 180`,
  bloco `--- SSE ---`, **fora** de `_BOOTSTRAP_FIELDS`
- `src/personas_sinteticas_quali/dependencies.py` — fábrica

**Depende de:** —

**Reusa:** `get_redis_async_client()` (`adapters/messaging/redis_provider.py`) e o padrão
`set(key, "1", ex=TTL)` já usado em `grupos_stream_service.py:79`.

**Superfície:**
```python
class GeracaoEmVooStore(Protocol):
    """⚠️ NENHUM método levanta. Falha de infra é engolida com log WARNING e
    `em_voo` devolve False (fail-open, RF-08)."""
    async def marcar(self, grupo_id: str) -> None: ...   # também renova — é o mesmo SET..EX
    async def liberar(self, grupo_id: str) -> None: ...
    async def em_voo(self, grupo_id: str) -> bool: ...
```
Chave: `personas_geracao_em_voo:{grupo_id}`.

**Done when:**
- Os três métodos envolvem a chamada Redis em `try/except Exception` → `logger.warning` →
  segue. O `except` amplo é **deliberado** — comentar isso na linha, senão o próximo leitor
  (ou o Sonar) o remove como smell e reintroduz o defeito.
- `marcar` é idempotente e reseta o TTL.
- Setting **não** entra em `_BOOTSTRAP_FIELDS` (vem do secret como as demais).
- Nenhum `import redis` fora de `adapters/`.

**Tests:** `tests/unit/test_messaging.py` (existente) — com dublê de Redis: `marcar` emite
`SET` com `ex` igual à setting; `em_voo` True/False conforme `EXISTS`; `liberar` emite `DEL`;
e **os três com o dublê levantando** → nenhum propaga, `em_voo` devolve `False`, WARNING logado.

**Gate:** padrão.

---

## T6 — 409 no DELETE de grupo

**O quê:** `DELETE /personas/grupos/{grupo_id}` recusa enquanto houver geração em voo (RF-07).

**Onde:** `src/personas_sinteticas_quali/application/grupo_service.py:109-126` e
`dependencies.py:get_grupo_service`.

**Depende de:** T4 (`GrupoEmGeracao`), T5 (store).

**Reusa:** a trava existente de `entrevistas_ativas_do_grupo` → `PersonaEmEntrevistaAtiva`.
A verificação nova entra **antes** de `u.grupos.deletar`, no mesmo estilo.

**Done when:**
- `GrupoService.__init__` recebe o store; `get_grupo_service` o injeta.
- `em_voo(grupo_id)` True → `GrupoEmGeracao` → 409, e `u.grupos.deletar` **não** é chamado.
- Store indisponível → exclusão prossegue (fail-open, RF-08).
- Ordem preservada: a trava de entrevista ativa continua sendo avaliada.

**Tests:**
- `tests/unit/test_grupo_service.py` (novo) — store "em voo" → levanta `GrupoEmGeracao` e o
  fake de repo registra **zero** chamadas a `deletar`; store "livre" → deleta como hoje;
  store levantando → deleta assim mesmo.
- `tests/integration/test_routes_grupos_personas.py` (existente) — DELETE com marcador
  presente → **409** e o grupo **continua existindo** no banco; sem marcador → 204.

**Gate:** padrão.

---

## T7 — Marcar / renovar / liberar durante a geração

**O quê:** o marcador existe enquanto o lote roda e some ao fim, em qualquer desfecho (RF-05,
RF-09).

**Onde:** `src/personas_sinteticas_quali/application/persona_generation.py` —
`__init__`, `gerar_direto_sse`, `gerar_personas_sse`; e `dependencies.py:get_persona_generation_service`.

**Depende de:** T5.

**Reusa:** `contextlib.asynccontextmanager`.

**Superfície** (`design.md` §2.5):
```python
@asynccontextmanager
async def _marcando_em_voo(self, grupo_id):   # grupo_id None → no-op
    ...  # marcar; yield renovador; finally: liberar
```

**Done when:**
- `gerar_direto_sse` e `gerar_personas_sse` (os dois que recebem `grupo_id`) envolvem o lote.
- `confirmar_preview_sse` fica **fora** — não recebe `grupo_id`.
- Marcador renovado a cada evento SSE emitido pelo agregador.
- `liberar` no `finally` — sucesso, exceção **e** `GeneratorExit`.
- `grupo_id=None` não fala com o Redis.

**Tests:** `tests/unit/test_gerar_direto_stream.py` (existente) — lote normal: `marcar` no
início, ≥1 renovação, `liberar` no fim; generator abandonado no meio (`aclose()` explícito)
→ `liberar` chamado; `grupo_id=None` → store nunca tocado.

**Gate:** padrão.

---

## T8 — Cancelamento cooperativo no worker

**O quê:** grupo sumiu ⇒ os workers que ainda não começaram **não chamam o LLM**, e o que
está persistindo não deixa `IntegrityError` escapar (RF-10, RF-11).

**Onde:** `src/personas_sinteticas_quali/application/persona_generation.py` —
`_worker_persona` (entrada ~linha 100, persistência ~linha 259, `except` ~linha 289) e
`gerar_direto_sse` (~linha 367).

**Depende de:** T4 (`existe`, `GrupoRemovidoDuranteGeracao`).

**Reusa:** o `queue.put(None)` sentinela e o `finally` que já existem no worker — o retorno
antecipado tem de passar por eles, senão o agregador trava esperando a sentinela.

**Done when:**
- `asyncio.Event` por lote, passado como keyword-only `cancelado`.
- **Checagem de entrada** logo após adquirir o semáforo e **antes** de `_step("voz")` — é
  este ponto que economiza os 129–150 s por worker.
- **Checagem de persistência** dentro da UoW do insert, antes de `u.personas.inserir`:
  `existe()` False → `cancelado.set()` + `GrupoRemovidoDuranteGeracao`.
- `except GrupoRemovidoDuranteGeracao` **antes** do `except Exception` genérico, com evento
  `sub_etapa: "cancelada"` e log próprio.
- `task.cancel()` **não** é usado — ver alternativa 7 do design; `CancelledError` no meio de
  uma chamada LLM já queimou o time uma vez (`sse.py:_evento_pronto`).
- Documentar em comentário que `existe()`+`INSERT` é check-then-act e que **a FK segue sendo
  a última linha de defesa** — a janela não foi eliminada, só estreitada.

**Tests:** `tests/unit/test_gerar_direto_stream.py` — lote de 12 com fake de repo cujo
`existe()` vira False após a 5ª persona: o fake de LLM registra chamadas **apenas** dos
workers já iniciados (os posteriores: zero); nenhum `IntegrityError` escapa do generator;
a fila recebe as 12 sentinelas (o agregador termina).

**Gate:** padrão.

---

## T9 — Evento terminal honesto

**O quê:** o stream para de mentir sucesso (RF-12, RF-14).

**Onde:** `src/personas_sinteticas_quali/application/geracao/progress.py:136-145`
(`evento_concluido` + terminal de cancelamento) e o fim de `gerar_direto_sse`.

**Depende de:** T8.

**Done when:**
- **Falha parcial:** segue `tipo: "concluido"`, ganha `falhas: N`.
  `falhas == 0` → mensagem **idêntica** à de hoje (RNF-01); `falhas > 0` →
  `"5 de 12 personas geradas. 7 falharam."`
- **Cancelamento:** emite `tipo: "erro"` com `motivo: "grupo_removido"`, `quantidade`,
  `total_personas`, `personas` e mensagem em PT-BR.
- **NÃO** criar `tipo: "cancelado"`. O front de hoje leria um `tipo` desconhecido como
  fim-de-laço, que ele trata como **sucesso** — exatamente o defeito da spec irmã
  `sse-conclusao-falsa-personas`. `erro` já dispara o caminho certo sem mudança no front.
  Comentar o porquê no código, senão alguém "melhora" isso depois.

**Tests:** `tests/unit/test_persona_generation.py` e `test_gerar_direto_stream.py` —
lote 12/12 sem falha: evento terminal **byte a byte igual** ao de hoje (RNF-01);
lote 5 de 12 com falhas: `tipo` segue `concluido`, `falhas == 7`, mensagem cita os dois
números; lote cancelado: `tipo == "erro"`, `motivo == "grupo_removido"`, `quantidade == 5`.

**Gate:** padrão.

---

## T10 — Mensagens de erro sem stack

**O quê:** fechar os **dois** sites que mandam texto de exceção ao browser (RF-13).

**Onde:**
- `src/personas_sinteticas_quali/application/persona_generation.py:294-302` — trocar
  `f"⚠️ Erro na persona {nome}: {str(e)[:80]}"` por mensagem fixa
- `src/personas_sinteticas_quali/adapters/http/sse.py:88` — `yield _sse_erro(str(e))`

**Depende de:** T9.

**Reusa:** convenções do skill `aira-ux-writing` — sentence case, sem CAPSLOCK, PT-BR.

**Done when:**
- Nenhuma das duas mensagens contém nome de exceção, driver, ORM, provider ou modelo.
- O detalhe técnico continua no log: `_perf_log.warning` (linhas 290-293) **inalterado**; em
  `sse.py`, trocar por `logger.exception` com o `str(e)` completo.
- `error_handlers.py:59` fica **como está** — só trafega `DomainError`, cuja mensagem é
  contrato escrito por nós. Não é omissão; registrar em comentário.

**Tests:**
- `tests/unit/test_persona_generation.py` — worker que falha na persistência: o evento SSE
  não contém `IntegrityError`, `asyncpg`, `sqlalchemy`, `gpt`, `azure`.
- `tests/unit/test_sse_wrap.py` (existente) — generator que levanta
  `RuntimeError("segredo: azure/gpt-5.4")`: o evento `tipo: "erro"` **não** contém `segredo`,
  `azure` nem `gpt`; e o log **contém**.

**Gate:** padrão.

---

## T11 — `aclose()` determinístico no `_wrap`

**O quê:** fazer o `finally` do generator rodar de fato quando o cliente desconecta.

**Onde:** `src/personas_sinteticas_quali/adapters/http/sse.py` — `finally` de `_wrap`
(linhas 96-97), depois de `_encerrar_pendente`.

**Depende de:** — (isolada de propósito)

**Contexto:** `_wrap` faz `break` no `_cliente_desconectou` e nunca chama `agen.aclose()`. O
generator fica suspenso e só é finalizado por refcount do CPython. Isso torna a liberação do
marcador (T7) não determinística.

**Done when:**
- `await agen.aclose()` no `finally`, **depois** de `_encerrar_pendente`, envolto em
  `contextlib.suppress` no mesmo estilo já usado no arquivo.
- **Raio de alcance:** afeta **todos** os streams do serviço (grupos, gerar-direto,
  entrevistas). Por isso é task própria e vai em commit próprio — reverte sozinha.
- Registrar que o TTL de T5 é a garantia real: se esta task for revertida, o marcador ainda
  expira (RF-09 continua atendido).

**Tests:** `tests/unit/test_sse_wrap.py` — generator com `finally` que marca um flag:
consumir parcialmente e simular desconexão → o flag é marcado **antes** de o teste terminar
(sem depender de GC); caminho normal de fim de stream segue igual.

**Gate:** padrão. **Rodar a suíte inteira com atenção** — é a task de maior raio de alcance
das onze.

---

## Rastreabilidade

| Task | Requisitos |
|---|---|
| T0 | — (protocolo de gate) |
| T1 | RF-03 |
| T2 | RF-01, RNF-03 |
| T3 | RF-02, RF-04 |
| T4 | RF-07 (parte), RF-11 (parte) |
| T5 | RF-05, RF-06, RF-08 |
| T6 | RF-07, RF-08 |
| T7 | RF-05, RF-09 |
| T8 | RF-10, RF-11 |
| T9 | RF-12, RF-14, RNF-01 |
| T10 | RF-13 |
| T11 | RF-09 (caminho rápido) |

Sem cobertura de task: nenhuma. RNF-02 (sem migration) é uma **restrição** verificada em
todas — nenhuma task cria arquivo em `alembic/versions/`.

## Ordem e paralelismo

```
T0  ──────────────────────────────────────────────► (obrigatória antes de tudo)

MR A:  T1 ──┬── T2
            └── T3        (T2 e T3 são [P] entre si)

MR B:  T4 ──┬───────────── T8 ── T9 ── T10
            └── T6
       T5 ──┴── T7        (T4 e T5 são [P] entre si)
       T11 (isolada, qualquer momento)
```

Commitar **por task**, não ao fim. Este repo já teve working tree disputada por sessão
concorrente, e commit cedo é a única defesa.
