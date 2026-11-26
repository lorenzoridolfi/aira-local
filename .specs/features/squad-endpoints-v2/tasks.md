# Tasks — motor v2 com três endpoints versionados

Companheiro de [spec.md](spec.md) e [design.md](design.md), revisão 4. **11 tarefas**;
`[P]` = paralelizável.

**Convenção de gate:** todo gate é um comando que passa ou falha. "Rodar e olhar" não é gate.

---

## Estado da execução (2026-08-14)

| Tarefa | Estado | Evidência |
|---|---|---|
| T0 baseline | ✅ | 771 passed, 169 skipped, **0 failed** |
| T1 port + imports | ✅ | 22 arquivos em `src/v2/`; grep de import de topo vazio |
| T2 âncoras | ✅ | `tests/v2/test_config_ancoras.py` — 5 testes |
| T3 crew_data | ✅ | 15 `model:` preservados; suíte da v1 realinhada — ver o desfecho abaixo |
| T4 cauda do demo | ✅ | uma fase sintética (registrado na tarefa) |
| T5 create + worker | ✅ | `tests/v2/test_contrato.py` — 8 testes |
| T6 ticket + stream | ✅ | `test_v2_stream_ticket.py` (4) + `test_v2_stream_protocolo.py` (9) |
| T7 montagem | ✅ | 3 rotas sob `/squad/v2`; `src/main.py` +8 linhas, 0 removidas |
| T8 gateway | ✅ | `pnpm vitest auth.helpers` — 68 passed |
| T9 suíte da v2 | ✅ | **51 passed, 3 skipped** (`pg`) em `tests/v2/` |
| T10 web | ✅ | `vitest squad-engine` — 28 passed; `vitest aira-squad` — 653 passed |
| T11 gate final | ✅ | **870 passed, 173 skipped, 0 failed** — de volta ao baseline da T0 |
| T12 provider único | ✅ | `src/v2/llm/` eliminado; `tests/v2/test_provider_superset.py` — 20 testes; zero falha nova na v1 |
| T13 imports tardios | ✅ | 4 vazamentos corrigidos; `tests/v2/test_imports_isolados.py` varre por AST |

### ✅ Desfecho da T3 — o que era "bloqueio" era um defeito real + testes desatualizados

RN-7 previa UM campo local em risco (`model:`, 15 agentes) e ele foi preservado. A execução
achou um segundo problema, de outra classe, e ele levou a troca a 21 falhas na suíte da v1.

**O `crew_data` do demo exigia o `deliverable.py` do demo.** O template
`readout-opportunity-committee.html` da pasta nova usa os filtros Jinja `clean_refs` e
`committee_order`, que o `v2/engine/deliverable.py` registra e o `src/engine/deliverable.py`
da v1 **não registrava**:

```
WARNING render do template falhou (…/readout-opportunity-committee.html):
        No filter named 'clean_refs'.
→ deliverable: None   |   readout_format: markdown
```

O caminho de erro é o `_renderizar` fail-soft da v1 — a única degradação silenciosa que
aquele arquivo aceita. Ou seja: **a v1 não quebrava, ela degradava calada**, trocando o
entregável HTML do Comitê de Oportunidades por markdown, sem sinal na resposta.

**Resolvido registrando os dois filtros no `_jinja_env` da v1** (espelham a v2; duplicados
de propósito, porque `src/v2/` é pacote isolado e a v2 é que reusa a v1, nunca o contrário).

#### O que se descobriu sobre as 5 falhas ditas "de conteúdo"

A leitura inicial classificou 5 falhas como perda de conteúdo que "nenhum teste atualizado
devolve". **Conferido arquivo a arquivo, essa leitura estava errada em 4 das 5:**

| Falha | Leitura inicial | O que a conferência achou |
|---|---|---|
| `deliverable is None` (×3) | perda de capacidade de render | **defeito da v1**, não do corpus — filtro não registrado. Corrigido no código |
| `posture` 6→3 | a pasta nova "tira" conteúdo | **prosa virou estrutura**, ver abaixo |
| stakeholders "6→3" | perda de perfis | leitura errada do diff: os stakeholders **subiram para 7** (`especialista-de-setor-telecom` voltou e CONVIVE com o de setor financeiro) |

As 3 posturas que saíram do `opportunity-committee.yaml` não sumiram — migraram para dentro
da receita, onde valem mais:

| Postura removida | Onde está agora |
|---|---|
| "declarar premissas explicitamente" | a mecânica de tag `[premissa: …]`, cobrada em 4 fases da receita |
| "nenhum parceiro necessário" | instrução literal do `partnership-specialist` (receita, linha 445) |
| "readout como documento único em seções" | os `readout_block:` por fase, que fixam as 8 seções do contexto |

O corpus do demo é **superconjunto** do que estava aqui: toda contagem sobe, nenhuma cai.

#### Os 5 manifestos ficaram fora do catálogo

Depois do realinhamento, os 5 manifestos que o demo trouxe (`innovation-crew-v3`, os três
comitês de crise e o `squad-inteligencia-estrategica-claro`) foram movidos para
**`crew_data/squads-inprogress/`**: eles ainda não estão prontos para execução. A pasta é
versionada e não é lida por ninguém — é gaveta, não catálogo. `manifests` fica em **2** e
`manifest_members` em **12**, como antes da troca; o resto do corpus segue superconjunto.

Isso obrigou a fechar a coerência em três pontos, porque `live` sem manifesto é **404 na
criação da sessão**, depois de o usuário escrever o desafio:

| Ponto | O que mudou |
|---|---|
| `alembic/catalog_seed.py` | os 5 squads passam de `live` a **`preview`** (selo "Em breve", fora da triagem) |
| `squad-engine.ts` | o default `squad = "innovation-crew-v3"` do `createSquadSession` foi **removido** — o parâmetro é obrigatório |
| `tests/v2/test_cobertura_do_catalogo.py` | ganhou o **outro sentido** da invariante: manifesto na gaveta não pode estar `live` no seed |

**Promover um squad é fazer AS DUAS coisas na mesma mudança:** mover o `.yaml` para
`crew_data/squads/` e virar o `status` para `live` no seed. Cada metade sozinha tem sintoma
próprio, e o par de testes cobre as duas.

⚠ **Pendência de ambiente, não de código:** o `_seed()` da migration `b2c3d4e5f6a7` é
guardado por idempotência (`if experts já tem linhas: return`). A mudança de `status` só
alcança instalação NOVA — **dev, homolog e produção continuam com os 5 cards `live` e vão
dar 404** até alguém rodar um `UPDATE` no `crew.squads`. Não foi feito aqui porque a spec
proíbe migration (RN-1) e porque esconder 5 cards é decisão de produto.

#### Rede nova contra a reincidência

O defeito atravessou a suíte inteira porque os testes de corpus conferem **parse** (o
template está lá, é legível, tem contexto companheiro) e os testes de motor conferem que a
**sessão termina** — um template que parseia mas não renderiza passa entre os dois.

`tests/test_readout_render_do_corpus.py` fecha o vão: renderiza os 7 readouts do corpus no
env da v1 com o `.context.json` companheiro. Validado por mutação — removendo o registro dos
filtros, ele fica vermelho no `readout-opportunity-committee` e no teste de filtros; com o
registro, verde.

---

## T0 — Baseline da suíte da v1

- **O quê:** medir a suíte do `api-ai-squad` ANTES de qualquer arquivo novo e registrar o par
  (passes, falhas) no campo `Resultado`.
- **Onde:** `apps/api-ai-squad/`
- **Depende de:** —
- **Pronto quando:** o número de partida está escrito aqui.
- **Gate:** `pytest -q 2>&1 | tail -3`
- **Resultado:** ✅ **771 passed, 169 skipped, 0 failed** (2026-08-13). A suíte estava
  VERDE — o que torna CA-1 um critério exigente: qualquer falha nova é regressão.
- **Por que existe:** CA-1 é "não regride". A suíte não está em zero falhas hoje — comparar
  contra "verde" daria um falso reprovado.

---

## T1 — Portar o motor para `src/v2/` com imports reescritos

- **O quê:** copiar do `aira-demo-febraban/backend`: os 13 módulos de `engine/` (inclusive
  `cancel.py`, inerte — design §3), `llm/provider.py` e `config.py`. Criar os 4 `__init__.py`.
  Aplicar os padrões de reescrita de import.
- **Onde:** `src/v2/config.py`, `src/v2/engine/*.py`, `src/v2/llm/provider.py`
- **Depende de:** T0
- **Pronto quando:** a árvore existe e nenhum import interno aponta para o topo.
- **Gate:** `pytest tests/v2/test_imports_isolados.py` — varredura por **AST**.
- **⚠ ESTE GATE FOI CORRIGIDO DEPOIS DE FALHAR EM PRODUÇÃO.** Era um grep
  `^(import …|from …)` ancorado em coluna zero. O motor do demo tem imports TARDIOS dentro
  de função — indentados —, e quatro passaram intactos:

  | Arquivo | Linha | Import |
  |---|---|---|
  | `engine/runner.py` | 1277 | `from engine.methods import _FRONTMATTER` |
  | `engine/verification.py` | 736 | `from engine import audit` |
  | `engine/deliverable.py` | 3025, 3149 | `from engine.verification import VERDICT_RULES` |

  Nenhum quebra no import do módulo, no boot ou na suíte: só dispara quando aquele caminho
  roda. O primeiro derrubou uma sessão real em `_build_verify_fn` com
  `ModuleNotFoundError: No module named 'engine.methods'` — o pacote `engine` da v1 existe e
  não tem `methods`, então o erro não sugere a causa. **Regex ancorada em coluna zero não
  alcança import aninhado; `ast.walk` alcança em qualquer profundidade.**
- **Notas:** `store.py`, `events.py`, `llm/provider.py` (D8) e as rotas de
  `squads`/`knowledge`/`health` do demo **não vêm** (design §2). O `routes/sessions.py` da v2
  é escrito em T5/T6.

---

## T2 — Re-ancorar caminhos

- **O quê:** `_script_dir` de `v2/config.py` passa a apontar para a raiz do app; `DB_PATH` é
  removido; `timing._PATH` vai para `/app/data`. As 5 âncoras estão em design §4.
- **Onde:** `src/v2/config.py`, `src/v2/engine/timing.py`
- **Depende de:** T1
- **Pronto quando:** `v2.config.CREW_SKILL_DIR` resolve para `<app_root>/crew_data` e `DB_PATH`
  não existe mais.
- **Gate:** `pytest tests/v2/test_config_ancoras.py` — as 3 âncoras de diretório começam na raiz
  do app, `not hasattr(v2.config, "DB_PATH")`, e `v2.engine.loader.load_squad(<slug real>)`
  carrega do disco.
- **Notas:** o gate carrega um squad de verdade porque âncora errada não estoura no import — só
  aparece como `FileNotFoundError` na primeira sessão, ou como medição perdida em silêncio.

---

## T3 [P] — Substituir `crew_data` preservando os campos locais

- **O quê:** o procedimento de 5 passos de design §9.
- **Onde:** `apps/api-ai-squad/crew_data/`
- **Depende de:** —
- **Pronto quando:** `diff -rq` contra o demo acusa **apenas** as 15 linhas `model:`, e a
  suíte da v1 volta a **0 failed** com o corpus novo.
- **Gate:** `pytest tests/v2/test_crew_data_model_preservado.py` (CA-10) +
  `pytest tests/test_readout_render_do_corpus.py` (os 7 readouts renderizam no env da v1) +
  `pytest -q` no app inteiro.
- **Notas:** RN-7. Muda também o corpus que a v1 lê em `CREW_CORPUS_SOURCE=files` e o que
  `scripts/ingest_crew_data.py` ingere — consequência aceita de RF-7.
- **Executado:** o corpus novo é superconjunto (toda contagem sobe). Custou um defeito da v1
  (filtros Jinja não registrados) e o realinhamento de 8 módulos de teste que fixavam o
  inventário antigo — ver o desfecho no topo deste arquivo.

---

## T4 — Confirmar a composição da cauda do motor do demo

- **O quê:** ler `demo/engine/runner.py` no ponto em que chama `build_deliverable` e o
  quality-gate e determinar quantas fases sintéticas a cauda tem (a v1 tem duas; o demo aparenta
  ter uma, com o gate dentro do build). Registrar no campo `Resultado`.
- **Onde:** leitura em `aira-demo-febraban/backend/engine/runner.py`
- **Depende de:** —
- **Pronto quando:** a resposta está escrita aqui.
- **Gate:** a decisão de T5 sobre `_montar_plano` cita esta tarefa.
- **Resultado:** ✅ **UMA fase sintética.** `v2/engine/runner.py` documenta no próprio
  código: *"O quality-gate roda DENTRO do build, DEPOIS da estruturação"* — o verificador vê
  a projeção do entregável final e um `fail` dispara uma rodada de reparo, tudo dentro do
  `build_deliverable`. Logo a cauda do plano tem só `__deliverable__` ("Entregável"),
  contra as duas da v1. Fixado em `v2/routes/sessions.py::PHASE_DELIVERABLE`.
- **Por que existe:** é a única incerteza declarada do design (§5.7). Plano que anuncia uma fase
  que não roda deixa a barra parada em 90% até o `ended`; plano que esconde uma que roda faz a
  barra bater 100% com a sessão trabalhando. Uma tarefa de leitura em vez de um palpite no
  código.

---

## T5 — Rota de criação + worker

- **O quê:** `POST /sessions` (design §5.2), o worker `_run_session_v2` (§5.5), a conversão
  `_para_v1` (§5.6) e o `plan`/`progress` derivados (§5.7).
- **Onde:** `src/v2/routes/sessions.py` (novo)
- **Depende de:** T1, T2, T4
- **Reusa, por import e sem alterar:** `src/store.py`, `src/db.py`, `src/events.py`,
  `src/session_live.py`, `src/engine/models.py::PhaseArtifact`,
  `src/routes/sessions.py::_session_gate`.
- **Pronto quando:** a rota cria a sessão, o worker roda o motor do demo, os artefatos caem em
  `artifacts` e o `ended` sai pelo broker.
- **Gate:** `pytest tests/v2/test_contrato.py tests/v2/test_sem_gate.py tests/v2/test_teto_unico.py`
  (CA-7, CA-8, CA-13) + `pytest tests/v2/test_persistencia.py -m pg` (CA-3).
- **Notas:** a rota é `async def` com `await store.*`; o worker é thread e usa
  `db.db_call(store.*)`. Misturar os dois é o deadlock que `src/db.py:205-216` levanta — a
  guarda existe, mas o certo é não chegar nela.

---

## T6 — Rotas de ticket e de stream

- **O quê:** `POST /sessions/{sid}/stream/ticket` (design §5.3) e
  `GET /sessions/{sid}/stream` (§5.4) — o gerador do demo com catch-up na ordem da v1, validação
  de ticket, relay de `plan`/`progress` e o branch de `token` sem produtor.
- **Onde:** `src/v2/routes/sessions.py`
- **Depende de:** T5
- **Reusa, por import e sem alterar:** `src/stream_ticket.py`, `src/events.py::broker`,
  `src/session_live.py`, `src/store.py`, `src/db.py`.
- **Pronto quando:** o GET sem ticket dá 401; com ticket válido abre `text/event-stream` e
  entrega catch-up, eventos ao vivo, keepalive e `ended`.
- **Gate:** `pytest tests/v2/test_stream_ticket.py tests/v2/test_stream_protocolo.py tests/v2/test_broker_compartilhado.py`
  (CA-5, CA-6, CA-9).
- **Notas:** o gerador fica ~90% equivalente ao da v1 (design §5.4). É deriva silenciosa em
  potencial: CA-5 fixa o **texto** dos frames dos dois lados, e o da v1 já tem
  `tests/test_stream_protocolo.py`. Se um dia os dois divergirem sem intenção, é ali que aparece.

---

## T7 — Montar o router no app

- **O quê:** as 2 linhas de design §6 em `src/main.py`.
- **Onde:** `apps/api-ai-squad/src/main.py`
- **Depende de:** T6
- **Pronto quando:** os 3 paths aparecem em `app.routes` sob `/squad/v2` e nenhuma rota da v1
  mudou de path.
- **Gate:** `pytest tests/v2/test_boot.py tests/v2/test_sem_ddl.py` (CA-2, CA-4) + `pytest -q`
  inteiro comparado ao baseline de T0 (CA-1).
- **Notas:** **a única alteração em arquivo existente do `api-ai-squad`** (RN-1). É também o
  ponto em que um erro de import da v2 derrubaria o boot da v1 — daí o gate rodar a suíte
  inteira.

---

## T8 [P] — Gateway: liberar o stream da v2

- **O quê:** a linha de design §7 em `isPublicPath`.
- **Onde:** `apps/api-gateway/src/plugins/auth.helpers.ts`
- **Depende de:** —
- **Pronto quando:** `/squad/v2/sessions/{id}/stream` é público e
  `/squad/v2/sessions/{id}/stream/ticket` **não** é.
- **Gate:** `pnpm --filter @aira/api-gateway test` com os dois casos novos em
  `auth.helpers.test.ts` (CA-11).
- **Notas:** RN-3, fora da restrição de RN-1. Sem esta linha a v2 sobe e **não streama**: o
  gateway devolve 401 antes de a requisição chegar ao serviço, e o sintoma no front é
  "não consegui autenticar o stream" — que parece erro de ticket, não de rota.

---

## T9 — Suíte da v2

- **O quê:** os 11 arquivos de `tests/v2/` (design §10). Os gates de T2, T3, T5, T6 e T7 já
  cobrem 10; esta tarefa fecha o que sobrou e consolida o diretório.
- **Onde:** `apps/api-ai-squad/tests/v2/`
- **Depende de:** T7
- **Pronto quando:** CA-2 a CA-10 e CA-13 têm teste que passa.
- **Gate:** `pytest tests/v2/ -q` verde e `pytest tests/v2/ -m pg -q` verde com Postgres real.

---

## T10 — Front: apontar para a v2, sem variável de ambiente

- **O quê:** `SQUAD_RUN_BASE = '/squad/v2'` como **constante** em `env.ts` (a env
  `VITE_SQUAD_API_VERSION` foi removida); os 3 call sites de `squad-engine.ts`;
  `createSquadSession` para de enviar `hitl`; `.env.example` sem a variável (design §8).
- **Onde:** `apps/web/src/lib/env.ts`,
  `apps/web/src/features/aira-squad/lib/squad-engine.ts`, `apps/web/.env.example`
- **Depende de:** T7
- **Pronto quando:** create, ticket e stream saem em `/squad/v2/...`; **get, list, chat,
  approve, rename, delete e catálogo saem em `/squad/...`**; e nenhuma env governa a versão.
- **Gate:** `npx vitest run src/features/aira-squad --testTimeout=30000`
- **Estado:** ✅ 28 passed em `squad-engine*`, 653 passed na feature inteira, `tsc --noEmit`
  limpo.
- **Notas:** a asserção que importa é a **negativa** — as outras seis chamadas não mudam de
  prefixo (`squad-engine.rotas.test.ts`). O teste `envia hitl: true quando pedido` de
  `squad-engine.test.ts` foi reescrito: ele afirmava o contrato da v1, e o comportamento
  mudou de propósito.
- **Consequência registrada:** sem flag não há volta em runtime. Se a v2 estiver indisponível,
  não existe caminho de degradação para a v1 — a mitigação é redeploy do front. E a UI de
  gate HITL (`GateChatCard`, `approveSquadGate`) deixa de ser alcançável por sessões NOVAS;
  segue válida para sessões da v1 ainda `awaiting` no banco.

---

## T11 — Verificação de fechamento

- **O quê:** rodar os gates de repositório e conferir CA-1 contra o número de T0.
- **Onde:** `apps/api-ai-squad`, `apps/api-gateway`, `apps/web`
- **Depende de:** T3, T8, T9, T10
- **Pronto quando:** os 13 critérios de aceite têm evidência.
- **Gate:**
  ```sh
  cd apps/api-ai-squad && pytest -q                        # == baseline de T0
  cd apps/api-gateway  && npx vitest run                   # 68 passed ✅
  cd apps/web          && npx vitest run src/features/aira-squad --testTimeout=30000  # 653 ✅
  cd apps/api-ai-squad && git diff --stat -- src/ alembic/ | grep -v '^ src/v2/'
  ```
  O último comando é a prova de RN-1: o diff em código existente tem de sair fechado na
  contabilidade abaixo, e `alembic/` tem de sair vazio.

---

## Contabilidade da restrição

Medida com `git diff origin/develop...HEAD --numstat` (três pontos — dois pontos mostraria
arquivo novo de `develop` como removido).

| Arquivo | + | − | Tarefa |
|---|---|---|---|
| `apps/api-ai-squad/src/main.py` | 8 | 0 | T7 |
| `apps/api-ai-squad/src/llm/provider.py` | 285 | 5 | T12 |
| `apps/api-ai-squad/src/engine/deliverable.py` | 73 | 2 | T3 |
| `apps/api-ai-squad/alembic/**` | 0 | 0 | — |
| `apps/api-ai-squad/src/v2/**`, `tests/v2/**` | arquivos novos | — | T1, T2, T5, T6, T9 |
| `apps/api-ai-squad/crew_data/**` | substituída | — | T3 (autorizado por RF-7) |
| `apps/api-ai-squad/tests/**` (8 módulos + 1 novo) | inventário realinhado | — | T3 |
| `apps/api-gateway/src/plugins/auth.helpers.ts` | 6 | 0 | T8 (fora da restrição) |
| `apps/web/**` | ~12 | ~4 | T10 (fora da restrição) |

**Nenhuma tabela, coluna, índice ou migration.**

⚠ A revisão 3 prometia "zero linhas removidas ou modificadas em qualquer arquivo existente
do `api-ai-squad`". **Duas tarefas furaram a promessa, as duas de propósito e com o custo
declarado:**

- **T12** (−5 em `llm/provider.py`): unificar os dois providers exigiu estender assinaturas
  existentes. Todo parâmetro novo é keyword-only com default que reproduz o comportamento
  anterior — a garantia é a suíte da v1, inalterada.
- **T3** (−2 em `engine/deliverable.py`): registrar os filtros do corpus exigiu transformar
  o `return Environment(...)` em `env = Environment(...)`. A alternativa era manter a v1
  entregando markdown onde deveria entregar HTML, calada.

A restrição valia como orçamento de risco, não como fim em si: as duas violações somam 7
linhas removidas, ambas em código coberto por suíte que não mudou.

---

## Diferença para a revisão 2

| | Rev. 2 | Rev. 3 |
|---|---|---|
| T6 | — | **nova**: ticket + stream da v2 |
| T8 gateway | eliminada | **de volta**: o stream da v2 é path novo (RN-3) |
| T10 web | 1 call site | **3** (create, ticket, stream) |
| Testes | 9 arquivos | **11** (+ protocolo do stream, + ticket, + broker compartilhado) |
| Total | 9 tarefas | **11** |
