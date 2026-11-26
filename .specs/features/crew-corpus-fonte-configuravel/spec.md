# Origem do corpus configurável por flag — Specification

**Escopo:** Large
**App:** `apps/api-ai-squad`
**Depende de:** `crew-data-corpus-entidades` (14 tabelas `crew_*` + ingestor) e
`crew-corpus-runtime-do-banco` (MR !233, commit `0d91ea17` — motor lendo do banco). Ambas mergeadas.
**Decisões do usuário:** `context.md` (D-1 a D-5)

---

## Problem Statement

O corpus do motor (agentes, receitas, manifestos de time, dossiês, métodos e templates de
readout) migrou 100% para o banco no MR !233. Hoje a leitura de arquivo **não existe mais
em produção**: `src/store_corpus.py` é a única fonte, e a decisão D-1 daquela spec removeu
qualquer fallback de propósito.

Isso deixou dois custos concretos. Editar um agente ou uma receita em `crew_data/` não tem
efeito nenhum sem rodar `scripts/ingest_crew_data.py` contra o banco daquele ambiente — o
ciclo de iteração no corpus passou a exigir Postgres. E, no outro extremo, um ambiente em
que a ingestão falhou ou está defasada não tem para onde cair: o corpus vive na imagem
Docker, ali do lado, e o serviço não consegue usá-lo.

Esta spec devolve a leitura de arquivo como **origem selecionável por env**, sem devolver a
degradação silenciosa que motivou removê-la.

---

## Mapa da situação atual

Todo o corpus entra no motor por **7 funções** de `src/store_corpus.py` (async). Não há
nenhuma outra leitura de corpus no caminho de execução.

| # | Função (contrato) | Tabelas | Equivalente em arquivo (já existe) |
|---|---|---|---|
| 1 | `load_recipe(slug) -> Recipe` | `crew_recipes` + roles + phases | `crew_data/engine/session-recipes/{slug}.md` |
| 2 | `load_agent(slug) -> Agent` | `crew_agents` | `crew_data/library/agents/{slug}.md` |
| 3 | `load_squad(slug) -> Squad` | `crew_squad_manifests` + members | `data/squads/{slug}.yaml` |
| 4 | `list_squads() -> list[dict]` | `crew_squad_manifests` | varredura de `data/squads/*.yaml` |
| 5 | `load_dossier_parts(slug) -> list[str]` | `crew_dossiers` + slices | `crew_data/library/knowledge/dossiers/{slug}/*.md` |
| 6 | `load_rubric(slug) -> str \| None` | `crew_methods.body` | `crew_data/library/knowledge/methods/{slug}.md` |
| 7 | `load_visual_bundle(path) -> VisualBundle \| None` | `crew_visual_artifacts` | `crew_data/library/visual-artifacts/*.html` + `.context.json` |

**Consumidores, e em que contexto rodam** — a distinção não é cosmética: o pool asyncpg é
preso ao event loop do app, e o worker de sessão roda em thread daemon.

| Consumidor | Local | Como chama hoje |
|---|---|---|
| `engine/runner.py` (sessão inteira: squad, receita, agentes, dossiês, rubrica, sintetizador) | thread daemon | `engine/loader.*` (fachada síncrona sobre `db.db_call`) |
| `engine/deliverable.py:521` (template do readout) | thread daemon | `loader.load_visual_bundle` |
| `routes/sessions.py:229` (valida o slug do time) | event loop | `await store_corpus.load_squad` |
| `routes/squads.py:18,26,27` (`GET /squad/squads`) | event loop | `await store_corpus.*` |
| `triage_catalog.py:45` (cruza catálogo visual × executável) | event loop | `await store_corpus.list_squads` |

**O leitor de arquivo não foi apagado.** Está em `tests/corpus_files.py` (290 linhas): as 7
leituras, mais `bundle_from_files`, mais um adaptador async (`_async`) que já converte
`FileNotFoundError` em `CorpusNotFound`. Foi posto em `tests/` justamente para não virar
fallback de produção — e é ele que esta spec promove, sob interruptor declarado (D-4).

---

## Goals

- [ ] Uma env obrigatória (`CREW_CORPUS_SOURCE`, valores `db` | `files`) decide a origem do
      corpus no boot, e **todos** os 5 consumidores obedecem — os que rodam em thread e os
      que rodam no event loop.
- [ ] As duas origens honram o **mesmo contrato**: mesmos tipos de retorno, mesmas chaves de
      payload, mesma política de erro (`CorpusNotFound`), mesmo formato de texto de dossiê.
- [ ] Em `files`, uma sessão inteira executa sem nenhuma consulta de corpus ao banco;
      em `db`, sem nenhum acesso a disco no caminho do corpus. As duas provas são testes.
- [ ] Env ausente/inválida **impede o boot**, com mensagem que nomeia a chave e os valores
      aceitos — nenhum valor assumido no código.
- [ ] Nenhum campo sensível do corpus (`model`, `persona`, `source_path`) passa a vazar
      pelas rotas públicas `/squad/*` por causa da nova origem.

## Out of Scope

| Item | Razão |
|---|---|
| CRUD/UI de administração do corpus | O corpus continua editado por arquivo + MR. |
| Sincronizar ou comparar as duas origens | Deferred Idea registrada no `context.md`. |
| Cache, TTL ou carga de corpus no boot | Otimização aditiva; medida antes, se necessário. |
| Hot reload da flag ou do corpus sem reiniciar | A flag é de boot. Outra feature, outros modos de falha. |
| Mudar o schema das 14 tabelas `crew_*` | Já validado contra o corpus real e ingerido no RDS dev. |
| Ingestão automática no boot | Recusada por duas specs anteriores: é passo operacional explícito. |
| Auth de `/squad/*` | Pendência conhecida e independente. Esta spec não a resolve — só evita piorá-la. |
| Remover `crew_data/`/`data/squads/` da imagem | O oposto: por D-1 eles passam a ser **contrato**. |

---

## User Stories

### P1: A flag decide a origem, e o motor inteiro obedece ⭐ MVP

**User Story**: Como operador da plataforma, quero declarar numa env se o corpus vem do
banco ou de `crew_data/`, para iterar no corpus sem re-ingerir em dev e para ter uma saída
quando a ingestão de um ambiente falha.

**Why P1**: É a feature. Sem isto, não há flag.

**Acceptance Criteria**:

1. WHEN o processo sobe com `CREW_CORPUS_SOURCE=db` THEN o sistema SHALL ler as 7 funções
   de corpus das tabelas `crew_*`, com comportamento idêntico ao de hoje.
2. WHEN o processo sobe com `CREW_CORPUS_SOURCE=files` THEN o sistema SHALL ler as 7
   funções de `CREW_SKILL_DIR` (`crew_data/`) e `SQUADS_DIR` (`data/squads/`).
3. WHEN a origem é `files` THEN uma sessão completa (POST `/squad/sessions` → entregável)
   SHALL executar **sem nenhuma consulta de corpus ao banco** — as tabelas de sessão
   (`store.py`) continuam no banco normalmente.
4. WHEN a origem é `db` THEN o caminho de execução SHALL não abrir arquivo, listar
   diretório nem testar existência de pasta de corpus (a garantia atual de `CORE-09`).
5. WHEN a origem muda THEN **nenhum consumidor** SHALL precisar mudar: `engine/runner.py`,
   `engine/deliverable.py`, `routes/sessions.py`, `routes/squads.py` e `triage_catalog.py`
   continuam chamando as mesmas assinaturas.
6. WHEN um consumidor roda no event loop (rotas, triagem) THEN ele SHALL alcançar a origem
   ativa por `await`, e WHEN roda em thread daemon (runner, entregável) THEN por
   `db.db_call` **apenas na origem `db`** — chamar `db_call` no modo `files` seria
   travessia inútil pelo loop.

**Independent Test**: subir o serviço com cada valor da flag e rodar a mesma sessão;
`GET /squad/squads` devolve o mesmo payload e o entregável sai equivalente nas duas.

---

### P2: A env é obrigatória e a origem ativa é auditável

**User Story**: Como operador, quero que a origem seja explícita no boot e visível no log,
para nunca descobrir por sintoma qual corpus o serviço está usando.

**Why P2**: Não é MVP funcional, mas é o que impede a flag de virar um novo
`CREW_SYNTH_PROVIDER` caindo em default e produzindo entregável vazio.

**Acceptance Criteria**:

1. WHEN `CREW_CORPUS_SOURCE` está ausente ou vazia THEN o boot SHALL falhar com
   `ConfigError`, agregada às demais envs faltantes, nomeando a chave.
2. WHEN `CREW_CORPUS_SOURCE` tem valor não reconhecido THEN o boot SHALL falhar nomeando os
   valores aceitos (`db|files`) — nunca cair em `db` em silêncio.
3. WHEN o serviço sobe THEN o log de boot SHALL declarar a origem ativa, e no modo `files`
   também o caminho resolvido de `CREW_SKILL_DIR` e `SQUADS_DIR`.
4. WHEN a origem é `files` e `CREW_SKILL_DIR` ou `SQUADS_DIR` não existe como pasta THEN o
   sistema SHALL falhar no boot, não na primeira sessão.
5. WHEN qualquer resposta HTTP é montada THEN ela SHALL **não** expor a origem do corpus:
   `/health` continua devolvendo só `{"status": "ok"}` (rota pública, alcançável direto
   pelo ALB sem auth).

**Independent Test**: subir sem a env (boot falha, mensagem cita a chave); subir com
`CREW_CORPUS_SOURCE=banco` (boot falha citando `db|files`); subir com `files` e
`CREW_SKILL_DIR` inexistente (boot falha); `curl /health` não menciona a origem.

---

### P2: Paridade de contrato entre as duas origens

**User Story**: Como desenvolvedor, quero que trocar a origem não mude o comportamento do
motor, para que o modo `files` seja de fato utilizável em produção (D-1) e não um segundo
sistema com bugs próprios.

**Why P2**: É o que separa "flag" de "dois caminhos que divergem em silêncio". Sem isto,
D-1 (emergência em prod) não se sustenta.

**Acceptance Criteria**:

1. WHEN qualquer das 7 funções é chamada THEN as duas origens SHALL devolver o mesmo tipo:
   `Recipe`, `Agent`, `Squad`, `list[dict]`, `list[str]`, `str | None`, `VisualBundle | None`.
2. WHEN `list_squads()` é chamada THEN as duas origens SHALL devolver dicts com exatamente
   as chaves `slug`, `name`, `recipe`, `description` — nada de `model`, `context` ou
   `posture` (a rota é pública).
3. WHEN um slug pedido não existe THEN as duas origens SHALL levantar
   `CorpusNotFound(entidade, slug)` — **inclusive dossiê ausente**, que no leitor de arquivo
   atual devolve `""` (D-2).
4. WHEN um manifesto YAML é inválido THEN `list_squads()` no modo `files` SHALL falhar
   nomeando o arquivo, e não removê-lo do catálogo silenciosamente (D-2).
5. WHEN um dossiê é carregado THEN o modo `files` SHALL separar o frontmatter YAML e emitir
   as partes no **mesmo formato do banco** (`### {filename}` + `_Fontes: …_` + corpo), sem
   aplicar corte — o cap por `DOSSIER_FILE_MAX_CHARS`/`DOSSIER_MAX_CHARS` continua sendo
   política do motor, aplicada em `engine/loader` (D-5).
6. WHEN `load_rubric(None)` é chamada THEN as duas origens SHALL devolver `None`; WHEN o
   slug está preenchido e não existe THEN as duas SHALL levantar.
7. WHEN `load_visual_bundle(path)` não encontra o template THEN as duas origens SHALL
   devolver `None` — a única exceção ao fail-loud, preservada: o entregável degrada para
   markdown em vez de perder uma sessão inteira de LLM na apresentação.
8. WHEN um `Agent` é montado THEN nenhuma origem SHALL preencher campos de LLM: `model`,
   `source_path` e `content_hash` não existem em `engine.models.Agent`, e é isso que impede
   o identificador do provider de alcançar uma resposta HTTP.

**Independent Test**: teste de paridade que roda as 7 funções contra as duas origens com o
mesmo corpus e compara os resultados campo a campo (o corpus real já está ingerido no RDS
dev, e o teste `-m pg` já tem o fixture).

---

### P3: Operação documentada e a chave distribuída

**User Story**: Como operador, quero a chave presente no secret e no `.env.example` com o
valor de cada ambiente, para que o deploy desta feature não derrube a task por env faltando.

**Why P3**: Não é código, mas é o passo cuja ausência transforma o merge num incidente —
`CREW_CORPUS_SOURCE` é obrigatória (D-3) e o serviço lê **toda** env do Secret Manager.

**Acceptance Criteria**:

1. WHEN o `.env.example` é lido THEN ele SHALL conter `CREW_CORPUS_SOURCE` documentada com
   os dois valores e a consequência de cada um.
2. WHEN o secret `dev/aira/app` é inspecionado THEN ele SHALL conter a chave **antes** do
   deploy da imagem que a exige.
3. WHEN o README do app é lido THEN ele SHALL descrever como alternar a origem e o que cada
   modo exige do ambiente (banco ingerido × pastas na imagem).
4. WHEN a imagem Docker é construída THEN `crew_data/` e `data/squads/` SHALL continuar
   dentro dela — por D-1 isso deixa de ser incidental e passa a ser contrato verificado.

**Independent Test**: `docker build` + `docker run` com `CREW_CORPUS_SOURCE=files` sobe e
serve `GET /squad/squads` sem corpus ingerido no banco.

---

## Edge Cases

- WHEN a origem é `db` e o corpus não foi ingerido THEN `list_squads()` devolve `[]` **com
  warning** (comportamento atual, preservado) e qualquer `load_*` levanta `CorpusNotFound`.
- WHEN a origem é `files` e `data/squads/` está vazio THEN `list_squads()` devolve `[]` com
  o mesmo warning — "não há times" e "o corpus não está aqui" não podem ser a mesma resposta
  silenciosa em nenhuma das origens.
- WHEN a origem é `files` e dois artefatos visuais têm o mesmo basename em pastas diferentes
  THEN o sistema SHALL falhar como o banco já falha (`CorpusNotFound("artefato visual
  (basename ambíguo)")`) — um partial vencendo o outro em silêncio quebra o render.
- WHEN a origem é `files` e um `.md` de agente/receita está malformado (frontmatter
  inválido) THEN o erro SHALL nomear o arquivo, não devolver objeto vazio.
- WHEN a origem é `files` e um manifesto referencia um agente/dossiê/método inexistente THEN
  a falha SHALL nomear a referência quebrada. No banco isso é impossível de ingerir (FKs
  reais); em arquivo não há FK, então a checagem é do leitor.
- WHEN a suíte roda sob pytest THEN a injeção do secret continua em no-op e a flag SHALL ser
  parametrizável por teste, sem exigir Postgres para o modo `files`.
- WHEN o `alembic` roda THEN nada muda: esta feature não toca migration.

---

## Requirement Traceability

| ID | Story | Fase | Status |
|---|---|---|---|
| CSRC-01 | P1: flag decide a origem | Design | Pending |
| CSRC-02 | P1: porta única async + as duas implementações | Design | Pending |
| CSRC-03 | P1: `files` não consulta corpus no banco | Design | Pending |
| CSRC-04 | P1: `db` não toca disco (preserva CORE-09) | Design | Pending |
| CSRC-05 | P1: consumidores inalterados (thread × event loop) | Design | Pending |
| CSRC-06 | P2: env obrigatória, fail-loud agregado | Design | Pending |
| CSRC-07 | P2: origem no log de boot; pastas validadas no boot | Design | Pending |
| CSRC-08 | P2: `/health` e rotas não expõem a origem | Design | Pending |
| CSRC-09 | P2: paridade de tipos e de chaves de payload | Design | Pending |
| CSRC-10 | P2: paridade de política de erro (`CorpusNotFound`) | Design | Pending |
| CSRC-11 | P2: formato do dossiê idêntico nas duas origens (D-5) | Design | Pending |
| CSRC-12 | P2: `Agent` sem `model`/`source_path` em ambas as origens | Design | Pending |
| CSRC-13 | P3: `.env.example` + README + secret | - | Pending |
| CSRC-14 | P3: `crew_data/` e `data/squads/` na imagem, verificado | - | Pending |

**Cobertura:** 14 requisitos, 0 mapeados para tasks (fase Tasks pendente).

---

## Success Criteria

- [ ] `CREW_CORPUS_SOURCE=files` roda uma sessão completa em máquina sem corpus ingerido, e
      o entregável sai equivalente ao do modo `db`.
- [ ] `CREW_CORPUS_SOURCE=db` mantém o comportamento de hoje, com `CORE-09` (instrumentação
      de `open`/`os.listdir`/`os.path.isdir`) ainda verde.
- [ ] Teste de paridade cobrindo as 7 funções × 2 origens, incluindo os casos de erro.
- [ ] Boot falha, nomeando a chave, quando a env está ausente ou inválida.
- [ ] Gate default: **as mesmas 22 falhas ambientais pré-existentes**, comparadas por ID de
      teste, não por contagem. Gate `-m pg`: as mesmas 7.
- [ ] Nenhuma resposta de `/squad/*` ganha campo novo — `test_nao_vaza_llm` continua verde.

---

## Riscos conhecidos

| Risco | Mitigação |
|---|---|
| Deploy com a imagem nova antes de a chave existir no secret → task não sobe (D-3) | CSRC-13 é pré-requisito de deploy, não tarefa de follow-up. Ordem: secret primeiro, imagem depois. |
| Promover `tests/corpus_files.py` para `src/` reverte a D-1 da spec anterior | Reversão declarada em `context.md` (D-4). O que a torna segura é a env obrigatória + log + paridade testada — não a ausência do arquivo. |
| Modo `files` mascarar corpus defasado em produção | O log de boot declara a origem; o modo é escolha explícita por ambiente, não fallback automático em erro. Nenhum caminho de código troca de origem sozinho. |
| Divergência futura entre as duas implementações | O teste de paridade (CSRC-09/10/11) é o gate. Se ele não roda nas duas origens, a feature perde a garantia que a justifica. |
| A suíte tem 22 falhas ambientais pré-existentes | Gate por **diff de IDs** contra o baseline capturado antes de começar — contagem igual não prova nada. |
