# Sincronizar o banco com o `crew_data` — corpus e vitrine

**Status:** ESPECIFICADA — aguarda aprovação para executar.
**Data:** 2026-08-16
**Escopo:** Medium/Large — 1 script novo + testes + uma operação no RDS de dev.
**Alvo:** RDS de **dev** (`aira-postgres-dev…/airadb`, schema `crew`). Homolog e produção
ficam fora (§7).
**Base medida:** leitura read-only do RDS de dev em 2026-08-16 + parse do
`apps/api-ai-squad/crew_data/` na árvore atual de `develop`.

---

## 1. Objetivo

O banco de dev descreve um `crew_data/` que não existe mais. A última ingestão é de
**2026-07-26** e apontava para a pasta antiga (`data/squads/`, hoje `crew_data/squads/`).
Desde então o corpus virou o do setor financeiro, ganhou um agente e teve 5 manifestos
movidos para a gaveta `crew_data/squads-inprogress/`.

Esta spec faz **duas** coisas, e é importante que sejam duas:

1. **Corpus** — rodar `scripts/ingest_crew_data.py`, que já existe, é idempotente e espelha
   `crew_data/` nas 13 tabelas `crew_*`.
2. **Vitrine** — reconciliar `crew.experts` e `crew.squads` com o corpus. **O ingestor não
   toca nessas duas tabelas** (elas vêm do seed da migration `b2c3d4e5f6a7`, guardado por
   idempotência, que não alcança banco já semeado). É aqui que está o defeito visível ao
   usuário.

---

## 2. Estado medido em 2026-08-16

`alembic_version` = `d4e5f6a7b8c9`, que é o **head do repositório** — não falta migration,
falta dado.

### 2.1 Corpus: banco (26/07) × disco (hoje)

| tabela | banco | disco | Δ |
|---|---:|---:|---:|
| `crew_visual_artifacts` | 40 | 40 | — |
| `crew_agents` | 22 | **23** | +1 |
| `crew_dossiers` | 1 | 1 | — |
| `crew_methods` | 42 | **43** | +1 |
| `crew_recipes` | 9 | 9 | — |
| `crew_dossier_slices` | 7 | **26** | +19 |
| `crew_recipe_roles` | 34 | **35** | +1 |
| `crew_recipe_phases` | 53 | 53 | — |
| `crew_agent_tensions` | 39 | **41** | +2 |
| `crew_agent_methods` | 100 | **105** | +5 |
| `crew_agent_dossiers` | 11 | **45** | +34 |
| `crew_squad_manifests` | 6 | **2** | −4 |
| `crew_squad_manifest_members` | 24 | **12** | −12 |

- **Entra** o agente `especialista-em-parcerias-e-ecossistema`.
- **Entra** o manifesto `simulacao-de-impactos`.
- **Saem** 5 manifestos — `innovation-crew-v3`, `comite-de-crise-pensadores`,
  `comite-de-crise-risco`, `comite-de-crise-comportamento-do-consumidor` e
  `squad-inteligencia-estrategica-claro`. Não foram apagados: estão em
  `crew_data/squads-inprogress/`, pasta versionada que nenhum leitor abre (MR !335).
- Nenhum agente sai. `especialista-de-setor-telecom` **continua** no corpus do disco.
- O corpus parseia limpo (`load_corpus` sem `CorpusError`) — não há reparo a fazer.

### 2.2 Vitrine: 3 divergências

**(a) 5 cards `live` sem manifesto.** `crew.squads` tem 20 linhas, 6 `live`. Cinco delas
apontam por `engine_slug` para os manifestos que foram para a gaveta:

| card | `engine_slug` | manifesto no disco |
|---|---|---|
| `squad-innovation-v3` | `innovation-crew-v3` | ✗ |
| `squad-crisis-consumer` | `comite-de-crise-comportamento-do-consumidor` | ✗ |
| `squad-crisis-risk` | `comite-de-crise-risco` | ✗ |
| `squad-crisis-thinkers` | `comite-de-crise-pensadores` | ✗ |
| `squad-claro-intelligence` | `squad-inteligencia-estrategica-claro` | ✗ |
| `squad-opportunity-committee` | `opportunity-committee` | ✓ |

A **triagem já se protege**: `triage_catalog.build_catalog` descarta squad cujo `engineSlug`
não tem manifesto, com `log.warning` nomeando o órfão. O que **não** se protege é o card no
hub: o usuário escolhe o time, escreve o desafio e só então recebe 404 na criação da sessão.
Sem erro de build, de boot ou de log — falha só no uso.

**(b) `simulacao-de-impactos` sem card nenhum.** O manifesto está no disco e o motor o
executa, mas não existe linha em `crew.squads` com esse `engine_slug`. Time executável e
invisível no hub.

**(c) 6 agentes do corpus sem linha em `crew.experts`:** `cliente-usuario`,
`diretor-financeiro`, `especialista-em-parcerias-e-ecossistema`, `lider-de-operacoes`,
`parceiro-comercial`, `regulador-compliance`. Funciona — `catalog_profiles` cai no rótulo do
arquétipo e no avatar DiceBear determinístico — mas sem avatar curado, traços nem grupo.

**Na direção oposta:** 31 dos 48 experts não têm agente no corpus. **Eles ficam** (RN-1):
sustentam os membros dos 14 cards `preview` e o `facilitador`, que é o doador de avatar do
lead sintético em `catalog_squads`.

### 2.3 Por que isso importa hoje, se dev roda `CREW_CORPUS_SOURCE=files`

Em `files` o motor lê o corpus do **disco da imagem** — as tabelas `crew_*` não estão no
caminho de execução. Duas consequências honestas:

- a parte **(1) corpus** desta spec é de **consistência e prontidão**: é o que permite ligar
  o modo `db` sem que o motor execute um corpus de julho, e é a fonte que a spec
  `crew-corpus-fonte-configuravel` chama de caminho de produção;
- a parte **(2) vitrine** vale em **qualquer modo**: `crew.squads` é lida sempre —
  `triage_catalog` e as rotas de catálogo não passam pela flag. O 404 do card órfão é real
  agora.

---

## 3. Decisões do usuário

Registradas em `context.md`. Em resumo: D-1 os 5 órfãos viram `preview`; D-2 cria-se o card
`live` de `simulacao-de-impactos`; D-3 criam-se as 6 linhas mínimas de expert; D-4 a
reconciliação é **script versionado e idempotente**, não SQL de ocasião.

---

## 4. Requisitos

### Funcionais

- **RF-1 — Corpus espelhado.** Depois da ingestão, as 13 tabelas `crew_*` têm exatamente as
  contagens do disco (40 / 23 / 1 / 43 / 9 / 26 / 35 / 53 / 41 / 105 / 45 / 2 / 12) e
  `crew_ingest_runs` registra a execução com `status='ok'` e `squads_dir` apontando para
  `crew_data/squads`.
- **RF-2 — Órfãos desativados.** Todo card de `crew.squads` com `status='live'` cujo
  `engine_slug` não tem manifesto no corpus passa a `status='preview'`. `deleted` continua
  `0`. Hoje são exatamente os 5 da §2.2(a).
- **RF-3 — Card do manifesto novo.** Todo manifesto do corpus sem card ganha uma linha em
  `crew.squads`: `id = squad-<slug>`, `engine_slug = <slug>`, `status='live'`,
  `name`/`mission` do manifesto, `lead_id='facilitador'` e `lead_title` do
  `orchestrator.title` do manifesto ("Coordenador da Simulação"), `ordinal` ao fim da lista,
  `category`/`keywords`/`knowledge_ids` **vazios** — o corpus não tem esses campos e
  inventá-los seria pior do que deixá-los para o time de produto.
  Junto vêm as linhas de `crew.squad_members`: `facilitador` em `ordinal=0` e depois os
  agentes do manifesto na ordem declarada, com `skill_ids` = métodos do agente no corpus.
  É o mesmo formato de `squad-opportunity-committee`, conferido linha a linha.
- **RF-4 — Experts mínimos.** Todo agente do corpus sem linha em `crew.experts` ganha uma:
  `id = <slug>`, `name`/`description`/`archetype` do corpus,
  `kind = 'stakeholder'` quando o arquétipo é `stakeholder` e `'expert'` caso contrário,
  `ordinal` ao fim, `deleted=0`. `role`, `traits`, `group`, `avatar_url`, `sexo`, `idade` e
  `tone` ficam **nulos** — `catalog_profiles` já tem fallback determinístico para todos, e
  preencher com palpite atrapalharia quem for curar depois.
- **RF-5 — Script.** `apps/api-ai-squad/scripts/sync_catalog_vitrine.py`, no molde do
  `ingest_crew_data.py`: engine síncrona, `--dry-run` que imprime o plano sem escrever,
  `--skill-dir`/`--squads-dir`, relatório por família, **uma transação** para plano +
  aplicação, saída 2 para corpus inválido e 1 para falha de escrita.
- **RF-6 — Idempotência provada.** Segunda execução de cada um dos dois scripts contra o
  mesmo banco reporta **0 alterações**, medido em dev, não presumido.
- **RF-7 — Testes.** As três regras de reconciliação (RF-2, RF-3, RF-4), a idempotência e a
  regra de não-destruição (RN-1) têm teste. Os que exigem Postgres vão sob marca `pg`.

### Não-funcionais

- **RN-1 — Nada é apagado.** O sync não faz `DELETE` nem `deleted=1` em nenhuma tabela. Os
  31 experts sem agente no corpus e os 14 cards `preview` ficam intactos. Ao contrário do
  ingestor, que é espelho, o sync da vitrine é **aditivo + um campo de status**.
- **RN-2 — Curadoria não é sobrescrita.** Em linha que já existe, o único campo que o sync
  escreve é `status` (RF-2). `avatar_url`, `traits`, `group`, `category`, `keywords`,
  `knowledge_ids`, `sexo`, `idade`, `tone` e `role` nunca são tocados — são trabalho de
  design e de produto, não derivados do corpus.
- **RN-3 — Sem migration.** O seed de `b2c3d4e5f6a7` é guardado por idempotência e não
  alcança banco semeado; migration nova para corrigir dado de catálogo repetiria o problema
  no próximo ambiente. A reconciliação é operação, e operação mora em `scripts/`.
- **RN-4 — Corpus inválido não chega perto do banco.** O sync valida o corpus com
  `load_corpus` **antes** de abrir escrita, como o ingestor, e herda a guarda contra corpus
  vazio.
- **RN-5 — Nada de campo sensível na vitrine.** `model`, `persona`, `context`, `posture` e
  `quality_gate` não entram em `crew.experts`/`crew.squads` — `/squad/*` é publicado pelo
  ALB **sem auth**, e essas colunas são servidas por rotas abertas.
  `tests/test_nao_vaza_llm.py` é a rede.
- **RN-6 — Gate.** `pytest` do `api-ai-squad` sem regressão contra a baseline medida no
  início da execução, e `ruff` limpo nos arquivos novos.

---

## 5. Verificação (como se prova que funcionou)

1. `crew_ingest_runs` tem linha nova com `status='ok'` e `totals` igual às 13 contagens do
   disco (RF-1).
2. Reexecução dos dois scripts imprime 0 alterações (RF-6).
3. Consulta de fronteira: **zero** linhas em `crew.squads` com `status='live'` e
   `engine_slug` fora do conjunto de manifestos do corpus (RF-2).
4. **Zero** manifestos do corpus sem card (RF-3) e **zero** agentes do corpus sem expert
   (RF-4).
5. Contagens que **não podem mudar**: `experts` continua com as 31 linhas sem agente no
   corpus; `squad_members` dos 14 `preview` intacto; `sessions` (31) e `artifacts` (197)
   intocados (RN-1).
6. UAT nas rotas contra dev: `/squad/catalog/library-squads` mostra **2** times
   (`opportunity-committee` e `simulacao-de-impactos`), `/squad/catalog/profiles` mostra
   **23** perfis, e a triagem não emite mais `warning` de `engineSlug sem manifesto`.

---

## 6. Riscos

- **A ingestão remove.** O ingestor é espelho: `CREW_SKILL_DIR` errado apagaria as tabelas.
  Mitigado pela guarda de corpus vazio, pelo `--dry-run` obrigatório antes (T1) e por rodar
  com o `--skill-dir` default, que é derivado da raiz do app.
- **Janela entre as duas metades.** Entre a ingestão (T2) e o sync (T6), o banco tem 5 cards
  `live` sem manifesto **também** nas tabelas de corpus. Em dev isso não muda nada — a flag
  é `files` e o runtime já os vê como órfãos hoje —, mas as tarefas ficam vizinhas de
  propósito.
- **`.env` do checkout aponta para o RDS de dev.** `DATABASE_URL` no `.env` local é o banco
  de dev, e o secret do LocalStack também. Qualquer execução destes scripts nesta máquina
  escreve em **dev**, nunca num banco local. É deliberado aqui e é armadilha em qualquer
  outra tarefa.
- **Card novo sem `keywords`.** `simulacao-de-impactos` entra sem palavras-chave, então a
  triagem por termo o encontra pior que os outros. É consequência aceita de RF-3: o corpus
  não tem esse dado. Fica registrado como pendência de produto.

---

## 7. Fora de escopo

- **Homolog e produção.** Mesmos dois scripts resolvem, mas são ambientes compartilhados e a
  decisão de esconder 5 cards `live` lá é de produto. Vira tarefa própria depois de dev
  validado.
- **Promover ou apagar squads.** Mover `.yaml` entre `squads/` e `squads-inprogress/` é
  mudança de repositório, não de banco (D-1 recusou essa via).
- **Preencher curadoria.** Avatares, traços, grupo, categoria e palavras-chave dos registros
  novos são trabalho de design/produto.
- **Remover `especialista-de-setor-telecom` do corpus.** Está no disco; o banco só reflete.
- **Gate de drift banco × filesystem.** Continua sem dono, como registrado desde
  `crew-data-corpus-entidades`.
- **Motor v2.** `src/v2/` lê `crew_data` **sempre do arquivo**, sem flag e sem banco — nada
  nesta spec o alcança.
