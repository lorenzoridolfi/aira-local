# Corpus do `crew_data/` em runtime vindo do banco — Specification

**Escopo:** Large
**App:** `apps/api-ai-squad`
**Depende de:** `.specs/features/crew-data-corpus-entidades/` (as 14 tabelas `crew_*`, migration `d4e5f6a7b8c9`, ingestor `scripts/ingest_crew_data.py`) — **concluída e ingerida no RDS dev**.
**Decisões do usuário:** `context.md` (D-1 a D-4)

---

## Problem Statement

O motor do api-ai-squad lê o corpus (agentes, receitas, manifestos de time, dossiês,
métodos e templates de entregável) **direto de arquivos** em `crew_data/` e
`data/squads/`, em quatro pontos do código. Isso amarra o comportamento do serviço ao
conteúdo da imagem Docker: mudar um agente exige rebuild e redeploy, ambientes
diferentes podem rodar corpus diferentes sem ninguém perceber, e nenhuma consulta
(“quais times usam este método?”) é respondível sem abrir arquivo.

A spec anterior (`crew-data-corpus-entidades`) já resolveu a metade difícil: o corpus
inteiro está modelado em 14 tabelas `crew_*` com PK/FK reais, o ingestor é idempotente
e o corpus **já está no RDS dev**. Mas **nenhuma linha do motor lê essas tabelas** — o
banco é hoje um espelho passivo. Esta spec liga o motor no banco.

---

## Mapa da situação atual (o levantamento que originou a spec)

Toda leitura de arquivo do corpus em runtime, e a tabela que já a cobre:

| # | Consumidor | Local | O que lê do disco | Tabela(s) equivalentes |
|---|---|---|---|---|
| 1 | `loader.load_recipe` | `src/engine/loader.py:45-81` | `crew_data/engine/session-recipes/{slug}.md` (frontmatter: roles, phases, readout-template) | `crew_recipes` + `crew_recipe_roles` + `crew_recipe_phases` |
| 2 | `loader.load_agent` | `src/engine/loader.py:84-95` | `crew_data/library/agents/{slug}.md` (frontmatter + corpo = persona) | `crew_agents` |
| 3 | `loader.load_squad` | `src/engine/loader.py:98-123` | `data/squads/{slug}.yaml` (binding papel→agente, synthesizer, quality_gate, posture) | `crew_squad_manifests` + `crew_squad_manifest_members` |
| 4 | `loader.load_dossier` | `src/engine/loader.py:133-153` | `crew_data/library/knowledge/dossiers/{slug}/*.md` (INDEX primeiro, depois slices) | `crew_dossiers.index_body` + `crew_dossier_slices` |
| 5 | `loader.list_squads` | `src/engine/loader.py:156-172` | varredura de `data/squads/*.yaml` | `crew_squad_manifests` |
| 6 | `runner._load_rubric` | `src/engine/runner.py:367-377` | `crew_data/library/knowledge/methods/{slug}.md` | `crew_methods.body` |
| 7 | `deliverable._skill_path` + `_load_context_example` | `src/engine/deliverable.py:66-75` | `{template}.context.json` | `crew_visual_artifacts.context_schema` |
| 8 | `deliverable.build` (Jinja) | `src/engine/deliverable.py:540, 600-601` | template `.html` + partials via `FileSystemLoader` | `crew_visual_artifacts.html` |

**Chamadores** (quem depende de 1-8):

- `runner.py:235-244` — `load_squad`, `load_recipe`, `load_agent` (×N membros), `load_dossier` (×M) no início de cada sessão. **Roda em thread daemon**, fora do event loop.
- `runner.py:423` — `load_agent(squad.synthesizer)` na síntese, também na thread.
- `routes/sessions.py:226` — `load_squad(body.squad)` para validar o slug. **Roda no event loop** (`async def create_session`).
- `routes/squads.py:11,19-20` — `list_squads` e `load_squad`+`load_recipe`. Rotas `def` (síncronas → threadpool do Starlette).

**Cobertura:** as 14 tabelas cobrem **100%** dos 8 pontos. Nenhuma tabela nova é necessária.

---

## Goals

- [ ] Os 8 pontos de leitura passam a ler do banco; zero `open()` de corpus no caminho de execução de uma sessão.
- [ ] Comportamento observável idêntico ao de hoje para corpus íntegro: mesmo entregável, mesmas fases, mesma persona injetada no spawn.
- [ ] Corpus ausente/incompleto no banco falha **alto e cedo**, com mensagem que nomeia o slug e a tabela — nunca degrada em silêncio.
- [ ] Nenhum campo sensível do corpus (`crew_agents.model`, `persona`) vaza pelas rotas públicas `/squad/*`.

## Out of Scope

| Item | Razão |
|---|---|
| Alterar o Dockerfile / remover `crew_data/` da imagem | D-4: pastas ficam. Reversão vira `git revert`, sem tocar pipeline. |
| CRUD/UI de administração do corpus | O corpus continua editado por arquivo + MR; o banco é destino da ingestão, não origem de edição. |
| Cache, TTL ou carga de corpus no boot | D-2: leitura por sessão. Cache é otimização aditiva futura, medida antes. |
| Mudar o schema das 14 tabelas `crew_*` | Já validado contra o corpus real e ingerido no RDS dev. Se um gap aparecer, vira blocker registrado, não migration oportunista. |
| Ligar as tabelas `crew_*` às 7 tabelas do catálogo (`squads`/`experts` do `aira-squad-catalog-backend`) | São dois catálogos com propósitos diferentes (hub visual × motor). Unificar é feature própria. |
| Autenticação de `/squad/*` | Pendência conhecida e independente (`project_squad_alb_bypassa_gateway_sem_auth`). Esta spec **não** a resolve — só evita piorá-la. |
| Rodar o ingestor automaticamente no boot | A spec anterior já decidiu: ingestão é passo operacional explícito. |

---

## User Stories

### P1: O motor executa uma sessão inteira lendo só do banco ⭐ MVP

**User Story**: Como operador da plataforma, quero que uma sessão do squad leia agentes,
receita, manifesto, dossiês e métodos do banco, para que o comportamento do serviço seja
determinado pelo ambiente em que ele roda — não pelo conteúdo da imagem.

**Why P1**: É a feature. Sem os pontos 1-6, nada mais importa.

**Acceptance Criteria**:

1. WHEN uma sessão é criada para um squad cujo manifesto está no banco THEN o sistema SHALL montar `Squad`, `Recipe`, `Agent[]` e dossiês exclusivamente a partir das tabelas `crew_*`, sem abrir nenhum arquivo de `crew_data/` ou `data/squads/`.
2. WHEN o mesmo squad é executado com o corpus do banco e com o corpus do disco (mesma versão) THEN os objetos de domínio (`Squad`, `Recipe`, `Agent`) SHALL ser **iguais campo a campo** — incluindo ordem de `phases`, ordem de `roles` e ordem de `members`.
3. WHEN um dossiê é carregado do banco THEN o texto montado SHALL preservar a ordem de hoje (INDEX primeiro, demais slices em ordem alfabética de filename) e aplicar os mesmos limites `config.DOSSIER_FILE_MAX_CHARS` / `config.DOSSIER_MAX_CHARS`.
4. WHEN a receita declara `gate` numa fase THEN a pausa HITL SHALL disparar nos mesmos pontos de hoje (ex.: `ideation-workshop-v2` fases `1`=framing e `5`=winner).
5. WHEN o manifesto declara `quality_gate.rubric` THEN a rubrica SHALL vir de `crew_methods.body` daquele slug.
6. WHEN o manifesto declara `synthesizer` THEN o agente sintetizador SHALL ser carregado do banco como qualquer outro membro.

**Independent Test**: rodar `innovation-crew-v3` ponta a ponta com provider dublê,
comparar o `Squad`/`Recipe`/`Agent[]` montados contra os do loader de arquivo, e provar
que nenhum `open()` tocou `crew_data/` (ver `CORE-09`).

---

### P1: Corpus ausente no banco falha alto, com a mensagem certa ⭐ MVP

**User Story**: Como operador, quero que a ausência do corpus no banco pare a execução
com um erro que nomeia o que faltou, para não descobrir o problema num entregável vazio
depois de gastar LLM.

**Why P1**: D-1 é a decisão que dá sentido a tirar o fallback. Sem esta história, o modo
de falha piora em vez de melhorar — hoje ao menos `FileNotFoundError` é explícito.

**Acceptance Criteria**:

1. WHEN um slug de squad/receita/agente/dossiê/método não existe nas tabelas THEN o sistema SHALL levantar um erro de domínio que nomeia **o slug e a entidade** — nunca devolver objeto vazio, `None` silencioso ou string vazia.
2. WHEN `POST /squad/sessions` recebe um squad inexistente THEN a resposta SHALL continuar sendo **404** com o mesmo formato de hoje (`"time '{slug}' não encontrado"`) — o `except FileNotFoundError` de `routes/sessions.py:227` deixa de casar e precisa passar a casar o erro novo.
3. WHEN `GET /squad/squads/{slug}` recebe um slug inexistente THEN a resposta SHALL continuar sendo **404** (mesma armadilha do critério 2, em `routes/squads.py:22`).
4. WHEN as tabelas `crew_*` estão vazias THEN `GET /squad/squads` SHALL retornar lista vazia **e** registrar `warning` nomeando a tabela vazia — lista vazia sem log é indistinguível de "não há times".
5. WHEN o banco está indisponível durante o carregamento do corpus THEN a sessão SHALL terminar em `status=error` com a causa registrada, e o erro **não** SHALL ser exposto ao cliente com detalhe de infraestrutura.
6. WHEN um dossiê declarado no manifesto não existe no banco THEN o sistema SHALL falhar — **mudança consciente de comportamento**: hoje `load_dossier` é fail-soft e devolve `""` para pasta ausente, e é assim que um agente perde sua âncora factual sem ninguém saber. A FK `fk_crew_squad_manifest_members_dossier_slug` já torna esse estado impossível de ingerir.

**Independent Test**: banco com schema criado e tabelas `crew_*` vazias → `POST /squad/sessions` devolve 404 (não 500), `GET /squad/squads` devolve `[]` com warning no log.

---

### P1: O entregável é renderizado com template vindo do banco ⭐ MVP

**User Story**: Como operador, quero que o HTML do entregável seja montado a partir de
`crew_visual_artifacts`, para que o último ponto de dependência de arquivo do motor
desapareça.

**Why P1**: D-3. Sem isto o ponto 8 fica de fora e a P1 anterior não fecha ("zero
`open()` de corpus").

**Acceptance Criteria**:

1. WHEN a receita declara `readout_template` THEN o Jinja SHALL resolver o template pelo `path` em `crew_visual_artifacts.html`, sem `FileSystemLoader`.
2. WHEN o template usa `{% include %}` / `{% import %}` de um partial (`_readout.html`, `_readout-base.css`) THEN o loader SHALL resolvê-lo pelo `path` no banco — hoje a resolução é por **vizinhança de diretório**, que não existe no banco.
3. WHEN o template tem exemplo de contexto companheiro THEN ele SHALL vir de `crew_visual_artifacts.context_schema` (JSON), substituindo a leitura de `{template}.context.json`.
4. WHEN o template declarado pela receita não está no banco THEN o comportamento SHALL ser o de hoje para template ausente: `warning` e entregável `None` (a sessão não morre por causa do readout) — a FK `fk_crew_recipes_readout_template` já torna isso improvável.
5. WHEN o mesmo `readout_template` é renderizado com o mesmo contexto pelas duas fontes THEN o HTML produzido SHALL ser **byte a byte idêntico**.

**Independent Test**: renderizar `readout-ideation-workshop.html` com o contexto de exemplo pelas duas vias e comparar os bytes.

---

### P2: Nenhum campo sensível do corpus vaza pelas rotas públicas

**User Story**: Como responsável pela plataforma, quero garantia de que ligar o motor no
banco não abriu superfície nova em `/squad/*`, que está publicado sem autenticação.

**Why P2**: não é a feature, mas é o risco que a feature carrega. `crew_agents` tem
`model` (identificador de LLM) e `persona` (system prompt) — dois campos que hoje o
motor lê mas **nunca serializa**, e que passam a estar a um `.model_dump()` de distância.

**Acceptance Criteria**:

1. WHEN `GET /squad/squads` ou `GET /squad/squads/{slug}` responde THEN o payload SHALL conter exatamente as chaves de hoje (`slug`, `name`, `recipe`, `description`, `phases[]`) — nenhuma chave nova.
2. WHEN qualquer rota `/squad/*` responde THEN o corpo SHALL não conter `model`, `persona`, `source_path` nem `content_hash`.
3. WHEN uma mensagem de erro de corpus chega ao cliente THEN ela SHALL não conter nome de provider, modelo, endpoint, nome de tabela ou trecho de SQL.

**Independent Test**: estender `tests/test_nao_vaza_llm.py` varrendo as respostas de `/squad/squads` e `/squad/squads/{slug}` contra a lista de campos proibidos.

---

### P2: A ponte sync→async não trava o event loop

**User Story**: Como desenvolvedor, quero que o carregamento do corpus funcione tanto na
thread do worker quanto dentro de uma rota `async`, sem deadlock.

**Why P2**: é pré-condição técnica de P1, mas merece critérios próprios porque a falha é
silenciosa até acontecer em produção.

**Acceptance Criteria**:

1. WHEN o corpus é carregado a partir da thread daemon do `_run_session` THEN a leitura SHALL usar a ponte `db.db_call` (o pool asyncpg é preso ao loop do app).
2. WHEN o corpus é carregado de dentro de `async def create_session` THEN a leitura SHALL **não** passar por `db.db_call` — `asyncio.run_coroutine_threadsafe(...).result()` chamado de dentro do próprio loop bloqueia o loop para sempre. Hoje `db_call` **não tem guarda** contra isso (`src/db.py:189-198`).
3. WHEN o corpus é carregado de uma rota `def` síncrona (`routes/squads.py`, que roda no threadpool do Starlette) THEN o caminho usado SHALL ser explícito e testado — as duas rotas de `squads.py` são síncronas hoje.
4. WHEN `db_call` é chamado a partir do event loop THEN o sistema SHALL levantar erro imediato em vez de travar. *(Guarda defensiva: a ausência dela é o que transforma um erro de programação em serviço pendurado.)*

**Independent Test**: teste que chama o caminho de corpus de dentro de uma rota `async` e falha por timeout curto se houver deadlock.

---

### P3: O código do motor deixa de conhecer o layout de arquivos

**User Story**: Como desenvolvedor, quero que `CREW_SKILL_DIR` e `SQUADS_DIR` não sejam
mais lidos por `engine/`, para que a fonte do corpus seja uma só no código também.

**Why P3**: limpeza. Não muda comportamento, mas é o que impede o caminho de arquivo de
voltar por descuido.

**Acceptance Criteria**:

1. WHEN se faz grep por `CREW_SKILL_DIR` ou `SQUADS_DIR` em `src/engine/` e `src/routes/` THEN o resultado SHALL ser vazio.
2. WHEN `config.CREW_SKILL_DIR` / `config.SQUADS_DIR` são lidos THEN os únicos consumidores SHALL ser `src/corpus/` (parser, usado pelo ingestor) e `scripts/ingest_crew_data.py`.
3. As envs `CREW_SKILL_DIR` e `SQUADS_DIR` SHALL permanecer obrigatórias na config (D-4): são âncoras do ingestor e da suíte de corpus.

---

## Edge Cases

- WHEN uma fase da receita tem `slots:` (existe em 1 fase do corpus real, e o motor **descarta em silêncio** hoje) THEN o comportamento SHALL permanecer o de hoje — a coluna `crew_recipe_phases.slots` existe, mas ligá-la ao motor é mudança de comportamento fora desta spec.
- WHEN um papel se repete no manifesto (`panelist` ×3) THEN a ordem dos membros SHALL ser preservada via `crew_squad_manifest_members.ordinal` — a PK é `(manifest_slug, ordinal)` justamente por isso.
- WHEN um agente aparece em duas linhas de `crew_agent_dossiers` (4 agentes repetem o mesmo dossiê com agrupamentos diferentes) THEN o dossiê SHALL ser montado uma única vez, sem duplicar texto no prompt.
- WHEN `crew_methods.visual_artifact_path` é NULL (11 dos 42 métodos declaram `visual-artifact: none`) THEN o carregamento SHALL tratar como "sem artefato", não como referência quebrada.
- WHEN `min_count`/`max_count` de um papel são NULL (31 dos 34 papéis) THEN o motor SHALL tratar como "não declarado" — nunca coagir para `0`.
- WHEN o corpus no banco está mais novo que os arquivos do repositório (ou vice-versa) THEN o sistema SHALL usar o banco sem reclamar — mas `crew_ingest_runs.corpus_hash` SHALL permitir ao operador diagnosticar a divergência.
- ~~WHEN o texto de um dossiê excede `DOSSIER_MAX_CHARS` THEN o corte SHALL cair no mesmo caractere de hoje.~~ **REVOGADO no Design (§3.1)**: o loader de arquivo injeta o frontmatter YAML no prompt e o banco guarda o corpo já separado, então o texto muda de tamanho e o corte muda de posição. Substituído por: WHEN um dossiê é montado do banco THEN o texto SHALL seguir o formato declarado em `design.md` §3.1 (cabeçalho `### {filename}`, linha `_Fontes: …_`, corpo), pinado por teste.

---

## Requirement Traceability

| ID | História | Ponto do mapa | Fase | Status |
|---|---|---|---|---|
| CORE-01 | P1: sessão só do banco | 1 — `load_recipe` | Design | Verified |
| CORE-02 | P1: sessão só do banco | 2 — `load_agent` | Design | Verified |
| CORE-03 | P1: sessão só do banco | 3 — `load_squad` | Design | Verified |
| CORE-04 | P1: sessão só do banco | 4 — `load_dossier` (ordem + caps) | Design | Verified |
| CORE-05 | P1: sessão só do banco | 5 — `list_squads` | Design | Verified |
| CORE-06 | P1: sessão só do banco | 6 — `_load_rubric` | Design | Verified |
| CORE-07 | P1: paridade campo a campo com o loader de arquivo | 1-6 | Design | Verified |
| CORE-08 | P1: HITL/gates disparam nos mesmos pontos | 1 | Design | Verified |
| CORE-09 | P1: prova de ausência de leitura de arquivo | 1-8 | Design | Verified |
| FAIL-01 | P1: erro de domínio nomeia slug + entidade | 1-6 | Design | Verified |
| FAIL-02 | P1: 404 preservado em `POST /sessions` e `GET /squads/{slug}` | 3 | Design | Verified |
| FAIL-03 | P1: tabela vazia → lista vazia **com warning** | 5 | Design | Verified |
| FAIL-04 | P1: banco fora → `status=error`, sem detalhe de infra ao cliente | 1-6 | Design | Verified |
| FAIL-05 | P1: dossiê ausente passa a falhar (fim do fail-soft) | 4 | Design | Verified |
| TPL-01 | P1: template do banco | 8 | Design | Verified |
| TPL-02 | P1: `{% include %}` resolvido por `path` | 8 | Design | Verified |
| TPL-03 | P1: contexto de exemplo de `context_schema` | 7 | Design | Verified |
| TPL-04 | P1: template ausente → warning + entregável `None` | 8 | Design | Verified |
| TPL-05 | P1: HTML byte a byte idêntico | 7-8 | Design | Verified |
| SEC-01 | P2: payload de `/squad/squads*` sem chave nova | 5 | Design | Verified |
| SEC-02 | P2: `model`/`persona`/`source_path`/`content_hash` nunca serializados | 2 | Design | Verified |
| SEC-03 | P2: erro ao cliente sem provider/modelo/tabela/SQL | 1-8 | Design | Verified |
| ASYNC-01 | P2: thread do worker usa `db_call` | 1-6 | Design | Verified |
| ASYNC-02 | P2: rota `async` **não** usa `db_call` | 3 | Design | Verified |
| ASYNC-03 | P2: rotas `def` de `squads.py` com caminho explícito | 3, 5 | Design | Verified |
| ASYNC-04 | P2: `db_call` do loop levanta em vez de travar | — | Design | Verified |
| CLEAN-01 | P3: `engine/` e `routes/` sem `CREW_SKILL_DIR`/`SQUADS_DIR` | 1-8 | Design | Verified |
| CLEAN-02 | P3: âncoras só em `src/corpus/` e no ingestor | - | Design | Verified |

**Coverage:** 28 requisitos, 28 implementados e verificados por teste (T1-T10 concluídas).
`CORE-04` teve um caso de borda revogado no Design (§3.1) e `TPL-05` vale só para o HTML — não para o texto do dossiê.

---

## Riscos conhecidos

| Risco | Evidência | Mitigação proposta |
|---|---|---|
| **Teste verde pelo motivo errado**: `crew_data/` continua no disco (D-4), então um teste que só verifica o resultado passa mesmo se o código ainda ler arquivo | Precedente registrado: gate verde provado contra amostra de 1; `.env` do checkout furando `env=` no harness de subprocess | `CORE-09`: a prova é de **ausência de leitura** (instrumentar `open`/`os.listdir` sobre os paths do corpus durante uma sessão completa), não de presença do resultado |
| **404 vira 500**: `except FileNotFoundError` em 2 rotas deixa de casar quando a fonte é o banco | `routes/sessions.py:227`, `routes/squads.py:22` | `FAIL-02` como critério explícito, com teste por rota — as **duas** entradas |
| **Deadlock no event loop**: `db_call` chamado de dentro do loop pendura o serviço; não há guarda | `src/db.py:189-198` | `ASYNC-02` + `ASYNC-04` |
| **Vazamento de `model`/`persona`** por `/squad/*` sem auth | `crew_agents.model` está marcado `⚠ SENSÍVEL` em `src/models.py:284` | `SEC-01/02/03`; varrer a superfície inteira, não só o campo apontado |
| **Fim do fail-soft do dossiê** muda comportamento em produção | `loader.load_dossier` devolve `""` hoje | `FAIL-05` é mudança **consciente** e declarada; a FK já impede o estado no banco |
| **Suíte tem 22 falhas pré-existentes** (corpus do skill ausente nesta máquina) | Conhecido do serviço | Gate = **mesmos IDs** de falha antes/depois, comparados por diff de IDs — não por contagem |
| **Testes de corpus leem o disco de propósito** (`test_corpus_*`, `test_loader.py`) | `tests/test_loader.py` chama `loader.load_recipe("ideation-workshop")` | **Resolvido (D-5)**: `src/corpus/` segue sendo a fonte de arquivo (ingestor) e `test_corpus_*` fica intacto; `test_loader.py` vira `test_pg_loader.py`. Custo: o baseline de falhas da suíte muda e precisa ser recapturado (`design.md` §4.3) |

---

## Success Criteria

- [ ] Uma sessão completa (`innovation-crew-v3`, provider dublê) executa sem uma única leitura de arquivo sob `crew_data/` ou `data/squads/`, provado por instrumentação — não por inspeção visual.
- [ ] Paridade: `Squad`/`Recipe`/`Agent[]` montados do banco são iguais campo a campo aos montados do disco, para os 6 manifestos de `data/squads/`.
- [ ] Dossiê: o texto montado segue o formato de `design.md` §3.1 (paridade byte a byte foi revogada com justificativa — o loader de arquivo injeta frontmatter YAML no prompt).
- [ ] O HTML do entregável é byte a byte idêntico entre as duas fontes, para os 7 readouts.
- [ ] Banco com `crew_*` vazias: `POST /squad/sessions` → 404, `GET /squad/squads` → `[]` + warning. Nenhum 500.
- [ ] `/squad/squads` e `/squad/squads/{slug}` não expõem `model`, `persona`, `source_path` nem `content_hash`.
- [ ] Suíte: baseline de IDs de falha recapturado **antes** da T1 e comparado depois; o delta é exatamente o previsto por D-5 (`test_loader` → `pg`), nada mais.
- [ ] `grep -rn "CREW_SKILL_DIR\|SQUADS_DIR" src/engine src/routes` retorna vazio.

---

## Perguntas em aberto — **RESOLVIDAS** (ver `context.md` D-5/D-6/D-7)

1. ✅ `test_loader.py` **vira teste de banco** (D-5). Efeito colateral: a lista de IDs de falha da suíte muda de propósito — o baseline precisa ser recalibrado uma vez (`design.md` §4.3, risco R-1).
2. ✅ Jinja com **`DictLoader` pré-carregado** (D-6). O design resolve a armadilha das duas grafias de chave — o template importa por nome cru, a PK é o caminho completo (`design.md` §2.3).
3. ✅ Código novo em **`src/store_corpus.py`** (D-7), com `engine/loader.py` reimplementado por trás das assinaturas atuais — diff zero em `runner.py`.

**Aberto após o Design** (`design.md` §7): três blockers no ingestor (`B-1`/`B-2`/`B-3`), herdados da spec anterior e **tornados consequentes** por esta. Não bloqueiam a implementação; bloqueiam a operação que D-1 torna obrigatória.
