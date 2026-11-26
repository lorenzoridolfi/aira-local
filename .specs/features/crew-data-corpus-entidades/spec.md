# crew-data-corpus-entidades — Specification

Modelar o **framework conceitual** que hoje vive como documentos em
`apps/api-ai-squad/crew_data/` (+ `data/squads/*.yaml`) como **entidades tipadas** e
persisti-las em **tabelas novas do schema `crew`**, alimentadas por um script de ingestão
idempotente.

## Problem Statement

O corpus que define o comportamento do Crew Engine — 22 agentes, 9 receitas, 42 métodos,
1 dossiê com 7 slices, 39 templates visuais e 6 manifestos de time — só existe como
markdown/YAML/HTML em disco. Ele é lido por caminho literal em quatro pontos do motor
(`loader.load_recipe`, `loader.load_agent`, `loader.load_dossier`, `deliverable._tpl_path`,
`runner._rubric`), sem esquema, sem validação e sem consulta possível: não há como listar
agentes por arquétipo, descobrir quais métodos uma receita mobiliza, saber qual dossiê
ancora qual lente, nem provar que o corpus embarcado numa imagem é o mesmo do repositório.

Consequências concretas hoje:

- **Nada é consultável.** O único endpoint sobre o corpus (`GET /squad/squads`) devolve
  `{slug, name, recipe, description}` — quatro campos de seis manifestos. Métodos,
  dossiês, artefatos visuais e a persona dos agentes não têm superfície nenhuma.
- **Erro de referência é mudo.** `loader.list_squads` engole manifesto inválido num
  `except Exception: continue`; um `agent:` com slug inexistente só explode no meio da
  sessão, depois de gastar LLM.
- **Perda silenciosa de campo.** `slots:` existe em `ideation-workshop` fase 2 e o
  `RecipePhase` não tem esse campo — o loader descarta sem avisar.
- **O grafo do framework é invisível.** O binding agente→método vive em tabela de prosa
  (`## Seus instrumentos`), o binding agente→dossiê em outra (`## Seus dossiês`), e o
  binding papel→agente num YAML de outra pasta. Ninguém consegue percorrer isso.

## Goals

- [x] Um modelo de entidades Pydantic que cobre **100% das 4 famílias** do corpus e que
      valida as referências cruzadas (agente↔método, agente↔dossiê, receita↔papel↔fase,
      manifesto↔receita↔agente, método↔artefato visual).
- [x] **14 tabelas novas** no schema `crew`, prefixo `crew_*`, com **chave primária e chave
      estrangeira reais entre si**, criadas por uma migration Alembic encadeada, sem tocar
      nas 10 tabelas existentes.
- [x] Um script de ingestão **idempotente**: rodar duas vezes seguidas deixa o banco
      byte-a-byte igual, e a segunda execução reporta 0 alterações.
- [ ] O corpus fica **consultável por API** sem jamais expor provider/modelo de LLM.

## Out of Scope

| Item | Motivo |
|---|---|
| Cutover do motor para ler do banco | D1: o `loader.py`/`deliverable.py`/`runner.py` continuam lendo o filesystem. Feature seguinte. |
| CRUD de escrita do corpus (POST/PUT/DELETE) | A fonte da verdade continua sendo o repositório; escrita pela API contradiz D1. |
| Reconciliar `crew_agents` (22) com `experts` (48, do mock TS) | D3: tabelas separadas. A duplicação é consciente e documentada. |
| Alterar `apps/web` | Nenhum consumidor novo nesta onda. |
| Ingerir `INDEX.md` como entidade | São listagens derivadas dos cards. Entram como **fonte de validação** (CORPUS-13), não como linha de tabela. |
| Corpus do `api-ai-squad-legacy/src/content/` | Fonte diferente (tem `primitives/`, `protocols/`, `design-system/` que o `crew_data` não tem). Comparação de escopo fica para depois. |
| Entidade `dataset` | `datasets: false` em 17/17 agentes que declaram o campo; não existe um único dataset no corpus. Ingerir vira **erro fail-loud** se aparecer. |
| Corrigir o corpus (ex.: `slots` perdido, `orchestrator_auto`) | Esta feature **registra** as anomalias como dado; consertá-las é decisão de conteúdo, não de persistência. |

---

## Fonte → entidade

Mapa verificado contra os arquivos reais (contagens conferidas em 2026-07-26).

| Fonte em disco | n | Vira | Origem dos campos |
|---|---|---|---|
| `crew_data/library/agents/*.md` | 22 | `crew_agents` | frontmatter (`name`, `type`, `archetype`, `description`, `tensions`, `methods`, `dossiers`, `datasets`, `model`, `default-knowledge`) + corpo markdown (persona) |
| ↳ tabela `## Seus instrumentos` | 17 agentes / 0 órfãos | `crew_agent_methods` | linhas `` \| `slug` \| para que serve \| modos `` |
| ↳ tabela `## Seus dossiês` | 11 linhas / 6 agentes | `crew_agent_dossiers` | linhas `` \| `dossiê` \| arquivo(s) \| para que serve `` |
| ↳ `tensions:` do frontmatter | 39 arestas | `crew_agent_tensions` | lista de slugs de agente (auto-referência N:N) |
| `crew_data/engine/session-recipes/*.md` | 9 | `crew_recipes` | frontmatter (`name`, `type`, `backbone`, `readout-template`) + corpo |
| ↳ `roles[]` | 34 | `crew_recipe_roles` | `id`, `archetype`, `hint`, `min`, `max` |
| ↳ `phases[]` | 53 | `crew_recipe_phases` | `id`, `name`, `primitive`, `participants`, `tasks`, `rounds`, `slots`, `artifact`, `variant`, `gate`, `hitl` |
| `crew_data/library/knowledge/methods/*.md` | 42 | `crew_methods` | frontmatter (`name`, `type`, `kind`, `description`, `sources`, `visual-artifact`, `modes`) + corpo |
| `crew_data/library/knowledge/dossiers/<slug>/INDEX.md` | 1 | `crew_dossiers` | frontmatter (`name`, `kind`, `description`, `sources`) + corpo do INDEX |
| ↳ demais `.md` da pasta | 7 | `crew_dossier_slices` | frontmatter (`dossier`, `slice`, `sources`) + corpo |
| `crew_data/library/visual-artifacts/*.html` | 39 | `crew_visual_artifacts` | HTML integral + categoria derivada (método / readout / partial) |
| ↳ `*.context.json` | 7 | mesma tabela, coluna `context_schema` | contrato JSON do readout |
| `data/squads/*.yaml` | 6 | `crew_squad_manifests` | `name`, `recipe`, `description`, `language`, `orchestrator.title`, `synthesizer`, `quality_gate`, `context`, `posture` |
| ↳ `members[]` | 24 | `crew_squad_manifest_members` | `role`, `agent`, `dossier` |
| — (nova) | — | `crew_ingest_runs` | auditoria de cada execução do ingestor |

**14 tabelas.** Todas as tabelas-raiz com `source_path` e `content_hash` (SHA-256 do arquivo
de origem) para provar procedência e detectar drift.

**Convenções herdadas de `src/models.py`** (não reinventar): flags 0/1 em `Integer`;
ids de negócio (slug) em `Text`; índices nomeados `ix_{schema}_{tabela}_{coluna}`; schema
vindo de `CREW_DB_SCHEMA` (fail-loud, sem default).

**Convenção deliberadamente rompida:** hoje o serviço tem **zero** chave estrangeira — as
relações são "FK lógico" em comentário (`expert_id`, `squad_id`, `lead_id`…). As tabelas
novas usam **FK reais**, e o que hoje seria lista JSON opaca vira tabela de junção quando
os elementos são referências (`tensions`, instrumentos, dossiês, membros). Listas que **não**
são referências (`sources`, `modes`, `participants`, `tasks`, `rounds`, `slots`, `posture`)
continuam em `Text`/JSON.

---

## Chaves primárias e estrangeiras

Todas as referências abaixo foram **validadas contra o corpus real** em 2026-07-26: nenhuma
FK proposta reprova um único arquivo hoje.

### Tabelas-raiz (PK = chave natural do corpus)

| Tabela | PK | Por quê |
|---|---|---|
| `crew_agents` | `slug` | nome do arquivo `.md`, já é o identificador usado nos manifestos |
| `crew_recipes` | `slug` | idem; é o valor de `recipe:` nos manifestos |
| `crew_methods` | `slug` | idem; é o valor citado nas tabelas de instrumento |
| `crew_dossiers` | `slug` | nome da pasta |
| `crew_visual_artifacts` | `path` | caminho relativo à raiz do corpus — **exatamente** a string que `visual-artifact:` e `readout-template:` guardam, então a FK casa sem transformação |
| `crew_squad_manifests` | `slug` | nome do `.yaml` |
| `crew_ingest_runs` | `id` (autoincrement) | tabela de auditoria, sem chave natural |

### Tabelas-filhas (PK composta, FK para o pai)

| Tabela | PK | FKs | ON DELETE |
|---|---|---|---|
| `crew_recipe_roles` | `(recipe_slug, role_id)` | `recipe_slug` → `crew_recipes` | CASCADE |
| `crew_recipe_phases` | `(recipe_slug, phase_id)` | `recipe_slug` → `crew_recipes` | CASCADE |
| `crew_dossier_slices` | `(dossier_slug, slice)` | `dossier_slug` → `crew_dossiers` | CASCADE |
| `crew_agent_methods` | `(agent_slug, method_slug)` | `agent_slug` → `crew_agents`<br>`method_slug` → `crew_methods` | CASCADE<br>RESTRICT |
| `crew_agent_dossiers` | `(agent_slug, ordinal)` | `agent_slug` → `crew_agents`<br>`dossier_slug` → `crew_dossiers` | CASCADE<br>RESTRICT |
| `crew_agent_tensions` | `(agent_slug, tension_slug)` | ambas → `crew_agents` (auto-referência) | CASCADE |
| `crew_squad_manifest_members` | `(manifest_slug, ordinal)` | `manifest_slug` → `crew_squad_manifests`<br>`agent_slug` → `crew_agents`<br>`dossier_slug` → `crew_dossiers` (nullable)<br>`(recipe_slug, role)` → `crew_recipe_roles` | CASCADE<br>RESTRICT<br>RESTRICT<br>RESTRICT |

Duas PKs usam `ordinal` porque a chave "natural" **não é única no corpus real**:

- `crew_squad_manifest_members` — o mesmo papel se repete num manifesto (`panelist` ×3 nos
  comitês de crise), então `(manifest_slug, role)` colidiria.
- `crew_agent_dossiers` — 4 agentes (`analista-de-mercado`, `especialista-de-setor-financeiro`,
  `gestora-de-risco-e-compliance`, `pesquisador-de-design`) declaram **duas ou três linhas
  para o mesmo dossiê**, cada uma com um grupo de arquivos e um propósito diferentes.
  `(agent_slug, dossier_slug)` colidiria; deduplicar perderia o propósito por agrupamento.
  São **11 linhas** cobrindo 6 pares (agente, dossiê) distintos.

### FKs entre tabelas-raiz

| Coluna | Aponta para | ON DELETE | Nota |
|---|---|---|---|
| `crew_methods.visual_artifact_path` | `crew_visual_artifacts.path` | RESTRICT | **`none` vira `NULL`** — 11 dos 42 métodos declaram `visual-artifact: none` e a string literal quebraria a FK |
| `crew_recipes.readout_template` | `crew_visual_artifacts.path` | RESTRICT | 9/9 resolvem hoje |
| `crew_squad_manifests.recipe_slug` | `crew_recipes.slug` | RESTRICT | |
| `crew_squad_manifests.synthesizer_agent` | `crew_agents.slug` | RESTRICT | nullable — 3 de 6 manifestos não declaram |
| `crew_squad_manifests.quality_gate_rubric` | `crew_methods.slug` | RESTRICT | nullable — `readout-workshop`, único método `kind: rubric` |

### A FK que compra o máximo: papel do membro × socket da receita

`crew_squad_manifest_members(recipe_slug, role)` → `crew_recipe_roles(recipe_slug, role_id)`
torna **impossível** um manifesto plugar um agente num papel que a receita não tem — hoje
esse erro só aparece em runtime, no meio de uma sessão. Custo: a coluna `recipe_slug` é
denormalizada no membro, e sua consistência com o manifesto exige `UNIQUE(slug, recipe_slug)`
em `crew_squad_manifests` + FK composta `(manifest_slug, recipe_slug)`.

**Verificado:** 24/24 membros dos 6 manifestos têm papel declarado na receita. 0 órfãos.

**Alternativa** (se o par de FKs sobrepostas for julgado caro demais no design): manter só a
FK simples para o manifesto e deixar a checagem papel×receita na validação Pydantic de P1.
Perde-se a garantia no banco, ganha-se um schema mais simples. Decisão do `design.md`.

### Verificação prévia das FKs propostas

| Relação | Arestas | Órfãs |
|---|---|---|
| agente → método (instrumentos) | 100 em 17 agentes | 0 |
| agente → dossiê | 11 linhas / 6 pares | 0 |
| agente ↔ agente (tensões) | 39 | 0 |
| membro → agente | 24 | 0 |
| membro → papel da receita | 24 | 0 |
| manifesto → receita | 6 | 0 |
| manifesto → synthesizer | 3 | 0 |
| manifesto → rubrica | 2 | 0 |
| método → artefato visual | 31 (11 são `none` → NULL) | 0 |
| receita → readout | 9 | 0 |

### Consequências operacionais das FKs

- **Ordem de inserção topológica** na ingestão: `crew_visual_artifacts` → `crew_agents` /
  `crew_methods` / `crew_dossiers` → `crew_recipes` (+ roles/phases) → junções de agente →
  `crew_squad_manifests` → membros. A transação única de CORPUS-10 absorve isso.
- **Ordem inversa na remoção**, e `DROP TABLE` do `downgrade` idem.
- **RESTRICT é intencional**: apagar um método ainda referenciado por um agente deve
  **falhar**, não apagar em cascata o instrumento. CASCADE fica só onde a filha não existe
  sem o pai (fases sem receita, slices sem dossiê).

### Achados do corpus que a modelagem precisa acomodar

Verificados por varredura completa, não presumidos:

1. **`methods:`/`dossiers:` no frontmatter são booleanos**, não listas. A lista real está
   nas tabelas de prosa do corpo. Parsear a prosa é obrigatório para o grafo existir — e é
   viável: 17/22 agentes têm a tabela, com **zero** slug de método desconhecido.
   Os 5 restantes (`cliente-usuario`, `diretor-financeiro`, `lider-de-operacoes`,
   `parceiro-comercial`, `regulador-compliance`) são stakeholders com `methods: false` e
   tabela vazia — ausência legítima, não falha de parse.
2. **`archetype`** tem exatamente 5 valores no corpus: `expert` (8), `stakeholder` (7),
   `thinking-lens` (5), `evaluator` (1), `synthesizer` (1).
3. **`kind` de método** tem 2 valores: `technique` (41) e `rubric` (1 — `readout-workshop`).
   `framework` é citado pelos INDEX mas não existe em nenhum card.
4. **`model: haiku`** aparece em 16/22 agentes. É **identificador de modelo de LLM** e não
   pode vazar por API (ver CORPUS-11).
5. **`participants` aceita string ou lista** (`participants: all`) — normalizar na entidade.
6. **`orchestrator_auto`** é chave de `tasks` em 2 receitas e **não** é um papel declarado.
   `all` e `orchestrator` idem. A validação de referência precisa dessa allowlist.
7. **`slots`** existe em 1 fase (`ideation-workshop` id=2) e o `RecipePhase` atual não tem
   o campo — a entidade nova preserva; o motor segue ignorando (D1).
8. **`min`/`max` de papel** existem em 3 papéis (`advisor ×4-6`, `stakeholder ×4-6`,
   `panelist ×3-4`); nos outros 31 são ausentes, não zero.
9. **8 HTMLs não têm método dono**: 7 readouts (dono é a receita, via `readout-template`)
   e `_readout.html` (partial Jinja, junto de `_readout-base.css`). A categoria precisa
   dos 3 valores.
10. **Um mesmo `role` se repete** dentro de um manifesto (`panelist` ×3). A PK dos membros
    não pode ser `(manifest, role)`.
11. **Referência a slice pendente**: `analista-de-mercado` cita `pme-mercado-2026.md` como
    "pendente de ingestão" no corpo — o arquivo não existe. O parser não pode tratar menção
    em prosa como binding.
12. **Integridade atual está limpa**: 0 métodos órfãos, 0 agentes fora da biblioteca nos 6
    manifestos, 9/9 `readout-template` apontando para arquivo existente, 42/42
    `visual-artifact` resolvendo, `methods/INDEX.md` sem divergência contra os cards.
    O validador nasce verde — e é isso que o torna útil como gate de regressão.

---

## User Stories

### P1: Modelo de entidades tipado com validação referencial ⭐ MVP

**User Story**: Como mantenedor do Crew Engine, quero o corpus representado por entidades
Pydantic validadas, para que uma referência quebrada apareça na hora do parse e não no meio
de uma sessão que já gastou LLM.

**Why P1**: É o pedido literal ("criar entidades"). Sem o modelo não há o que persistir, e
ele é testável isoladamente — sem banco, sem rede, sem LLM.

**Acceptance Criteria**:

1. WHEN o parser lê os 4 diretórios-fonte THEN o sistema SHALL produzir entidades para
   **22 agentes, 9 receitas, 42 métodos, 1 dossiê, 7 slices, 39 artefatos visuais e 6
   manifestos**, sem exceção e sem descartar arquivo em silêncio.
2. WHEN um agente declara `methods: true` THEN o sistema SHALL extrair os pares
   (método, propósito, modos) da tabela `## Seus instrumentos` do corpo.
3. WHEN um agente declara `methods: false` THEN o sistema SHALL aceitar lista de
   instrumentos vazia sem erro.
4. WHEN qualquer binding aponta para um slug inexistente (agente→método, agente→dossiê,
   manifesto→receita, manifesto→agente, receita→`readout-template`, método→`visual-artifact`)
   THEN o sistema SHALL falhar com mensagem nomeando **arquivo de origem, campo e slug**.
5. WHEN uma fase referencia participante ou tarefa fora dos papéis declarados THEN o
   sistema SHALL aceitar apenas a allowlist `all`, `orchestrator`, `orchestrator_auto` e
   falhar em qualquer outro valor.
6. WHEN o frontmatter traz campo desconhecido (ex.: um `datasets` populado, uma chave nova
   de fase) THEN o sistema SHALL falhar em vez de descartar — o corpus evolui e a perda
   silenciosa de `slots` é precisamente o que se quer impedir.
7. WHEN `participants` vem como string THEN o sistema SHALL normalizar para lista de um
   elemento.

**Independent Test**: `.venv/bin/pytest tests/test_corpus_parse.py` — roda contra o
`crew_data` do repo, sem banco; conta as entidades e falha ao mutar um slug de propósito.

---

### P1: Tabelas no schema `crew` + ingestão idempotente ⭐ MVP

**User Story**: Como operador, quero o corpus persistido em tabelas do schema `crew` por um
comando re-executável, para consultar o framework em SQL e reingerir a cada mudança do
corpus sem escrever migration nova.

**Why P1**: É o alvo da feature ("criar as tabelas no schema crew"). Fatia vertical
completa: entidade → tabela → dado dentro.

**Acceptance Criteria**:

1. WHEN a migration nova roda THEN o sistema SHALL criar as **14 tabelas `crew_*`** no
   schema de `CREW_DB_SCHEMA`, **vazias**, encadeada em `down_revision="c3d4e5f6a7b8"`.
2. WHEN a migration roda THEN o sistema SHALL criar **toda PK e toda FK** da seção
   "Chaves primárias e estrangeiras", com as políticas `ON DELETE` ali declaradas e
   constraints **nomeadas** (`pk_{tabela}`, `fk_{tabela}_{coluna}`) — nome gerado pelo
   banco impede `downgrade`/alteração previsível.
3. WHEN a migration roda THEN o sistema SHALL deixar as 10 tabelas existentes
   (`sessions`, `artifacts`, `chat`, `experts`, `expert_skills`, `squads`,
   `squad_members`, `squad_suggestions`, `triage_script_lines`, `squad_edit_grants`)
   sem nenhuma alteração de estrutura ou de dado — **nenhuma FK nova apontando para elas**.
4. WHEN `downgrade` roda THEN o sistema SHALL derrubar apenas as 14 tabelas novas, em
   ordem topológica inversa (nenhum `DROP` bloqueado por FK pendente).
5. WHEN a ingestão insere THEN o sistema SHALL respeitar a ordem topológica
   (artefatos visuais → agentes/métodos/dossiês → receitas+papéis+fases → junções →
   manifestos → membros), sem depender de `SET CONSTRAINTS DEFERRED`.
6. WHEN a ingestão tenta remover uma entidade ainda referenciada (ex.: método usado por
   agente) THEN o banco SHALL **recusar** via `RESTRICT` e a transação SHALL abortar com
   mensagem nomeando a constraint — remoção em cascata silenciosa é o que se quer impedir.
7. WHEN um método declara `visual-artifact: none` THEN o sistema SHALL gravar `NULL`
   (nunca a string `"none"`), sob pena de violar a FK.
8. WHEN `scripts/ingest_crew_data.py` roda com o banco vazio THEN o sistema SHALL inserir
   todas as entidades de P1 e imprimir um relatório por família (`inseridos`,
   `atualizados`, `inalterados`, `removidos`).
9. WHEN o script roda uma segunda vez sem mudança no corpus THEN o sistema SHALL reportar
   **0 inseridos, 0 atualizados, 0 removidos** e não emitir nenhum `UPDATE`.
10. WHEN um arquivo do corpus muda THEN o sistema SHALL atualizar somente as linhas cujo
    `content_hash` divergiu.
11. WHEN um arquivo some do corpus THEN o sistema SHALL remover a linha correspondente
    (o banco é espelho, não acumulador) e contabilizá-la em `removidos`.
12. WHEN qualquer validação de P1 falha THEN o sistema SHALL abortar **antes de escrever
    qualquer linha** — ingestão é tudo-ou-nada, numa transação.
13. WHEN a ingestão termina THEN o sistema SHALL gravar uma linha em `crew_ingest_runs`
    com início, fim, diretório-fonte, totais por família e status.
14. WHEN `CREW_DB_SCHEMA` está ausente THEN o sistema SHALL falhar como já falha hoje
    (`src/models.py`), sem assumir schema.

**Independent Test**: `.venv/bin/pytest -m pg tests/test_pg_corpus_ingest.py` com
`AI_SQUAD_TEST_DB` apontando para um Postgres descartável: ingere, conta, reingere e prova
idempotência.

---

### P3: Leitura do corpus por API

**User Story**: Como consumidor autorizado, quero endpoints de leitura do corpus para
navegar agentes, receitas, métodos e dossiês sem abrir o repositório.

**Why P3**: Consultar em SQL já satisfaz o objetivo imediato; a API é o que torna o
espelho útil ao produto. Fica depois porque carrega a decisão de exposição (abaixo), que
não deve atrasar a persistência.

**Acceptance Criteria**:

1. WHEN o cliente chama `GET /squad/corpus/agents` THEN o sistema SHALL devolver os
   agentes com `slug`, `name`, `archetype`, `description`, `tensions` e os métodos/dossiês
   ligados.
2. WHEN qualquer rota de corpus responde THEN o sistema SHALL **omitir** os campos
   `model` e `persona` — o primeiro identifica o modelo de LLM (memória: nunca expor a LLM
   ao cliente) e o segundo é o system prompt.
3. WHEN o banco está fora THEN o sistema SHALL responder **503**, como o resto do serviço
   (`routes/_guard.py`), sem degradar em silêncio.
4. WHEN o slug não existe THEN o sistema SHALL responder 404 com mensagem sem eco do input
   bruto.

**Nota de decisão pendente**: `/squad/*` está **aberto na internet sem autenticação** (o
ALB desvia do gateway). Antes de implementar P3 é preciso decidir se o corpus — metodologia
proprietária e dossiês setoriais — pode ser público. A recomendação é **não** publicar sem
exigir identidade. Ver `spec.md` → Riscos.

---

### P3b: Gate de drift banco × filesystem

**User Story**: Como revisor, quero um teste que falhe quando o banco e o corpus em disco
divergirem, para que o espelho não apodreça em silêncio.

**Acceptance Criteria**:

1. WHEN o corpus em disco tem entidade ausente no banco (ou hash diferente) THEN o teste
   SHALL falhar nomeando as entidades divergentes.
2. WHEN banco e disco batem THEN o teste SHALL passar sem tocar em LLM nem em rede externa.

---

## Edge Cases

- WHEN um arquivo `.md` não tem frontmatter THEN o sistema SHALL falhar nomeando o arquivo
  (hoje `_split_frontmatter` devolve `{}` e segue).
- WHEN o frontmatter tem YAML inválido THEN o sistema SHALL falhar com a linha do erro, não
  com um `except Exception: continue`.
- WHEN um manifesto YAML é inválido THEN o sistema SHALL falhar — divergindo de propósito do
  `loader.list_squads`, que engole e omite o time do catálogo.
- WHEN o corpo do agente não tem `# Título` THEN o sistema SHALL cair para o `name:` do
  frontmatter (comportamento atual de `load_agent`).
- WHEN dois agentes declaram o mesmo método THEN o sistema SHALL aceitar — a relação é N:N e
  o propósito/modos são por par, não por método.
- WHEN uma pasta de dossiê não tem `INDEX.md` THEN o sistema SHALL falhar: sem o INDEX não
  há entidade-pai para as slices.
- WHEN um HTML de artefato visual passa de 26 KB (maior atual) THEN o sistema SHALL
  persistir integralmente — `Text` no Postgres não tem o limite que justificaria truncar.
- WHEN um `.context.json` existe sem o `.html` irmão (ou vice-versa) THEN o sistema SHALL
  falhar: o par é o contrato do readout.
- WHEN o corpus está vazio ou o diretório não existe THEN o sistema SHALL falhar em vez de
  esvaziar o banco — apagar 14 tabelas por um `CREW_SKILL_DIR` errado é destrutivo e mudo.
- WHEN a ingestão roda concorrente com outra THEN o sistema SHALL serializar por transação;
  duas execuções simultâneas não podem intercalar deleção e inserção.
- WHEN um agente declara tensão consigo mesmo THEN o sistema SHALL rejeitar — a FK
  auto-referencial aceitaria a linha, mas `agent_slug = tension_slug` não é tensão.
- WHEN o corpus ganhar tensão assimétrica (A cita B, B não cita A) THEN o sistema SHALL
  aceitar: hoje as 39 arestas são simétricas, mas simetria não é regra declarada e não deve
  virar constraint.
- WHEN um artefato visual em `crew_visual_artifacts` não tiver nenhum método nem receita
  apontando para ele THEN o sistema SHALL aceitar e classificá-lo como `partial` ou órfão —
  `_readout.html` e `_readout-base.css` existem legitimamente sem dono.
- WHEN uma fase referencia papel válido mas o manifesto não plugou ninguém nele THEN o
  sistema SHALL aceitar: a FK garante que o papel existe, não que esteja preenchido
  (`min`/`max` são de 3 papéis apenas e não viram constraint).
- WHEN uma receita for removida do corpus enquanto um manifesto a usa THEN o `RESTRICT`
  SHALL abortar a ingestão inteira, nomeando manifesto e receita.

---

## Requirement Traceability

| ID | História | Fase | Status |
|---|---|---|---|
| CORPUS-01 | ✅ P1: entidades das 4 famílias (14 tipos) | — | **Verified** |
| CORPUS-02 | ✅ P1: parser de frontmatter fail-loud | — | **Verified** |
| CORPUS-03 | ✅ P1: parser das tabelas de prosa (instrumentos/dossiês) | — | **Verified** |
| CORPUS-04 | ✅ P1: validação referencial cruzada + allowlist de papéis | — | **Verified** |
| CORPUS-05 | ✅ P1: normalização (`participants` string→lista, `slots` preservado) | — | **Verified** |
| CORPUS-06 | ✅ P1: 14 tabelas ORM no schema `crew`, prefixo `crew_*` | — | **Verified** |
| CORPUS-07 | ✅ P1: migration encadeada em `c3d4e5f6a7b8`, tabelas vazias | — | **Verified** |
| CORPUS-08 | ✅ P1: script de ingestão com upsert por `content_hash` | — | **Verified** |
| CORPUS-09 | ✅ P1: idempotência provada (2ª execução = 0 alterações) | — | **Verified** |
| CORPUS-10 | ✅ P1: transação tudo-ou-nada + auditoria em `crew_ingest_runs` | — | **Verified** |
| CORPUS-11 | P3: rotas de leitura sem `model`/`persona` (não vazar LLM) | — | Pending |
| CORPUS-12 | P3: 503 sem banco, 404 sem eco de input | — | Pending |
| CORPUS-13 | ✅ P1: `methods/INDEX.md` como oráculo de validação dos cards | — | **Verified** |
| CORPUS-14 | P3b: teste de drift banco × filesystem | — | Pending |
| CORPUS-15 | ✅ P1: PK natural/composta em todas as 14 tabelas | — | **Verified** |
| CORPUS-16 | ✅ P1: FK reais com `ON DELETE` explícito e constraints nomeadas | — | **Verified** |
| CORPUS-17 | ✅ P1: junções para referências (`crew_agent_tensions` etc.) no lugar de lista JSON | — | **Verified** |
| CORPUS-18 | ✅ P1: ordem topológica de inserção/remoção/`DROP` | — | **Verified** |
| CORPUS-19 | ✅ P1: `visual-artifact: none` → `NULL` (FK só aceita path existente) | — | **Verified** |

**Cobertura:** 19 requisitos. 15 em P1 (MVP), 4 em P3.

---

## Riscos e restrições

| Risco | Impacto | Mitigação |
|---|---|---|
| **`/squad/*` público sem auth** — o ALB desvia do gateway e o app não tem middleware de auth | P3 publicaria metodologia proprietária e dossiês setoriais na internet | P3 bloqueada até decisão explícita; P1/P2 não abrem superfície nenhuma |
| **Vazamento de modelo de LLM** — `model: haiku` em 16 agentes | Viola a regra "nunca expor a LLM ao cliente"; já houve 7 vazamentos fechados em 2026-07-25 | CORPUS-11 omite o campo na serialização; teste no espírito de `tests/test_nao_vaza_llm.py` |
| **Drift banco × disco** (consequência aceita de D1) | Espelho desatualizado engana quem consultar | CORPUS-14 + `content_hash` por linha |
| **Duplicação `crew_agents` × `experts`** (consequência aceita de D3) | Dois catálogos de "quem participa" | Documentado; ponte já existe via `squads.engine_slug` |
| **`CREW_SKILL_DIR` apontando para o lugar errado** | Ingestão apagaria as 14 tabelas | Falhar quando o corpus vier vazio (edge case acima) |
| **Suíte com 22 falhas pré-existentes** | Gate verde por contagem engana | Comparar **IDs**, não número — baseline salvo abaixo |
| **FK real diverge da convenção do serviço** — hoje há **zero** FK em 10 tabelas, tudo "FK lógico" em comentário | Duas filosofias de integridade no mesmo schema; quem mexer nas tabelas antigas pode assumir que FK existe lá também | Escolha deliberada do usuário. Documentar no docstring de `src/models.py` que o bloco `crew_*` tem integridade no banco e o restante não |
| **FK amarra a ingestão à ordem** | Um `INSERT` fora de ordem topológica falha em vez de "só ficar inconsistente" | CORPUS-18: ordem explícita e testada; sem `DEFERRABLE` para não mascarar erro de ordem |
| **FK composta membro→papel exige `UNIQUE(slug, recipe_slug)`** no manifesto | Schema mais elaborado que o resto do serviço | Alternativa mais simples registrada na spec; decisão fica no `design.md` |

### Baseline do gate (medido em 2026-07-26)

`.venv/bin/pytest -q` → **22 failed, 278 passed, 46 skipped**. As 22 falhas são ambientais:
todas em `test_concept_ideation_sprint.py`, `test_crisis_committee.py` e
`test_opportunity_committee.py`, apontando para
`docs/_Testes_V1.7_Times_Agentes_Claude_Code` — corpus externo que não existe nesta máquina.

Gate de aceitação: **exatamente esses 22 IDs**, comparados por diff de nomes. Um total de 22
com IDs diferentes é regressão, não empate.

---

## Success Criteria

Estado em 2026-07-26, branch `feat/crew-corpus-entidades` (11 commits):

- [x] `.venv/bin/pytest -q` fecha com o mesmo conjunto de 22 falhas do baseline (diff de IDs
      vazio) e os testes novos verdes.
- [x] `alembic upgrade head` + `downgrade -1` + `upgrade head` roda limpo, com as 10 tabelas
      antigas intactas antes e depois — provado contra Postgres descartável
      (`tests/test_pg_corpus_schema.py`).
- [x] **Aplicada no RDS dev em 2026-07-26** (`airadb`, schema `crew`):
      `c3d4e5f6a7b8` → `d4e5f6a7b8c9`. 14 tabelas criadas vazias, 14 PKs, 18 FKs, 0 FK nas
      tabelas antigas. As 10 tabelas anteriores mantiveram a contagem exata
      (48 experts, 20 squads, 134 membros, 11 sessões, 60 artefatos) e o schema `ai_squad`
      do legacy ficou intacto.
- [x] **Corpus ingerido no RDS dev em 2026-07-26**: 387 linhas em 13 tabelas
      (39/22/1/42/9/7/34/53/39/100/11/6/24), batendo exatamente as contagens do corpus.
      Segunda execução reportou **0 alterações** — idempotência provada em ambiente real.
      Duas linhas `status=ok` em `crew_ingest_runs`; as 10 tabelas antigas inalteradas.
- [x] `scripts/ingest_crew_data.py` popula **22 / 9 / 42 / 1 / 7 / 39 / 6** entidades-raiz e
      **100 / 11 / 39 / 34 / 53 / 24** arestas (agente→método, agente→dossiê, tensões,
      papéis, fases, membros); a segunda execução reporta 0 alterações.
- [x] Uma consulta SQL com `JOIN` responde "quais métodos o `pesquisador-de-design` mobiliza
      e quais têm artefato visual" — hoje impossível sem abrir arquivo.
- [x] `information_schema.table_constraints` mostra **PK em todas as 14 tabelas** e a lista
      completa de FKs da seção "Chaves primárias e estrangeiras", com o `ON DELETE` esperado.
- [x] Um `INSERT` manual de membro com papel inexistente na receita é **recusado pelo
      banco** (não só pela validação Pydantic) — prova de que a FK está fazendo trabalho.
- [x] Um `DELETE` de método ainda referenciado é recusado por `RESTRICT`; um `DELETE` de
      receita remove suas fases e papéis por `CASCADE`.
- [x] Mutar um slug de agente num manifesto faz a ingestão falhar nomeando arquivo e campo.
- [x] `git diff` não toca `src/engine/`, `src/store.py` nem `apps/web/`.
