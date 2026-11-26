# Persistir o squad autorado do Estúdio no schema `ai_crew`

## Problem Statement

O Squad Studio (`/canvas/studio/squads`) deixa o mjv-admin criar um squad do zero,
responder a decisão que ele ajuda a tomar e compor a mesa — e **nada disso sobrevive a um
F5**. A loja é um reducer em memória (`studio-store.tsx:1-13`: *"Trava 1: a rota de
escrita do painel não existe; nada daqui persiste além da aba"*), semeado de uma fixture
JSON. O backend confirma o outro lado: **zero** rotas de escrita no corpus em todo o
`api-ai-squad` (31 rotas mapeadas, todas de sessão ou leitura).

Em paralelo, o `Sugerir squad` do plano chama um stub determinístico que casa palavras em
comum (`plan/propose.ts:22-31`), declarado no próprio arquivo como provisório *"com o
mesmo contrato que o endpoint terá"*.

Esta feature abre a primeira rota de escrita do painel e troca o stub de elenco por uma
sugestão real da LLM sobre os experts que existem no banco.

## Goals

- [ ] Um squad autorado no Estúdio existe como linha em `ai_crew` e sobrevive ao F5,
      ao logout e ao próximo deploy.
- [ ] O clique em `Sugerir squad` devolve experts **do banco** escolhidos pela LLM para
      os papéis do processo, com o motivo de cada um.
- [ ] **Squad, expert, método e dossiê passam a ter tenant dono** — hoje nenhuma das 35
      tabelas de corpus (14 em `crew`, 21 em `ai_crew`) tem coluna de tenant, cliente ou
      autor.

## Out of Scope

| Item | Razão |
| --- | --- |
| Executar o squad autorado (rodar sessão com ele) | **Decisão D-1**: o motor lê de `crew.crew_*` / arquivos, nunca de `ai_crew`. Projetar `ai_crew` → `crew` é entrega própria, e esbarra na semântica de espelho do `ingest_crew_data.py` (apaga o que não está em `crew_data/`). |
| Publicar (`draft` → `published`) pelo painel | A mecânica existe (`versioning.publish`, `validators.publish_gate`) e não tem chamador. Ligar o `PublishDialog` a ela é a entrega seguinte. |
| LLM propor processo, fases e entregável | **Decisão D-2**: a LLM sugere só o elenco. `proporDoAcervo` segue produzindo papéis e fases localmente. |
| Autoria de agente, método, dossiê e receita | O Estúdio edita os quatro em memória. Só o **squad** ganha rota agora. |
| Mostrar o squad autorado na vitrine (`/squad/catalog/*`) | A vitrine é projeção de `crew.squads`; ver D-1. |
| Trocar a fixture `studio-corpus.json` por leitura do banco | O acervo (agentes, métodos, dossiês) continua vindo da fixture. Só o squad autorado viaja pela rede. |
| `tenant_id` em `ai_crew.visual_artifact` | O artefato visual é template de renderização (`category IN ('method','readout','partial')`), não conteúdo de cliente. Nenhuma tela do Estúdio o cria. Fica compartilhado; entra quando houver autoria de template. |
| `tenant_id` nas 14 tabelas `crew_*` do schema `crew` | Aquelas são o espelho do filesystem que o motor lê (D-1). Dar dono a elas só faz sentido junto com a projeção `ai_crew` → `crew`, que está fora do escopo. |
| Filtrar as rotas de leitura existentes (`/squad/catalog/*`) por tenant | São públicas e sem auth hoje (`routes/catalog.py:8-10`) e servem a vitrine, que vem de `crew.squads`. Mudá-las é outra entrega — e de segurança, não de autoria. |

---

## User Stories

### P1: Squad, expert, método e dossiê têm tenant dono ⭐ MVP — base das demais

**User Story**: Como plataforma multi-cliente, preciso que cada squad, expert, método e
dossiê do `ai_crew` diga a que cliente pertence, para que o acervo de um cliente nunca
apareça — nem seja referenciável — por outro.

**Why P1**: É pré-requisito das outras duas histórias. Sem dono não há como listar "os
squads deste cliente", e a primeira rota de escrita do corpus nasceria sem escopo — que
é exatamente o defeito que já ocorreu em `api-personas` (persona nascendo no tenant
`0000`).

**Modelo de posse** (vale para as quatro identidades):

| `tenant_id` | Significado | Quem enxerga |
| --- | --- | --- |
| `NULL` | Acervo compartilhado da MJV — o corpus ingerido de `crew_data/` | todos os tenants |
| `<uuid>` | Criado/personalizado por aquele cliente | só aquele tenant |

**Acceptance Criteria**:

1. WHEN a migration roda THEN `ai_crew.squad`, `ai_crew.expert`, `ai_crew.method` e
   `ai_crew.dossier` SHALL ganhar `tenant_id TEXT NULL` (indexada) e `created_by TEXT NULL`,
   na **identidade** e não na versão — posse não muda entre versões, pelo mesmo argumento
   que põe `category` na identidade de `visual_artifact` (`models.py:220-224`).
   `Text` e sem FK, seguindo `crew.sessions.tenant_id` (`src/models.py:120`):
   `public.users` é de outro serviço.
2. WHEN a migration roda sobre o banco existente THEN todas as linhas já ingeridas
   SHALL ficar com `tenant_id IS NULL` (acervo compartilhado), sem backfill.
3. WHEN dois tenants criam entidades com o mesmo slug THEN ambas SHALL ser aceitas;
   WHEN dois registros compartilhados (`tenant_id IS NULL`) disputam o mesmo slug
   THEN o segundo SHALL ser rejeitado.
4. WHEN uma entidade de um tenant referencia outra entidade THEN o alvo SHALL ser do
   **mesmo tenant** ou do acervo compartilhado (`tenant_id IS NULL`) — nunca de outro
   tenant. Vale para `squad_expert`, `expert_method`, `expert_dossier`,
   `expert_dossier_slice`, `squad_method` e `squad_visual_artifact`.
5. WHEN uma escrita violaria o critério 4 THEN a transação SHALL voltar atrás inteira.
6. WHEN `ai_crew.dossier_slice` é lida THEN seu dono SHALL ser o do `dossier` pai —
   a fatia é composição (`dossier_id` CASCADE, `models.py:192-212`), não tem coluna
   própria.

**Independent Test**: rodar a migration num banco `-m pg`; inserir dois experts de
tenants diferentes com o mesmo slug (passa), dois compartilhados com o mesmo slug
(falha), e um `squad_expert` cruzando tenants (falha).

---

### P1: O squad autorado é gravado ao pedir sugestão ⭐ MVP

**User Story**: Como mjv-admin, quero que o squad que montei seja gravado quando eu clico
em `Sugerir squad`, para não perder o trabalho ao recarregar a página.

**Why P1**: É o pedido literal, e sem ele o Estúdio inteiro é um rascunho descartável.

**Acceptance Criteria**:

1. WHEN o mjv-admin clica em `Sugerir squad` com o squad tendo nome preenchido
   THEN o sistema SHALL gravar uma linha em `ai_crew.squad` (identidade) e uma em
   `ai_crew.squad_version` com `status='draft'`, `origin='panel'`, `version=1`.
2. WHEN o squad já tem rascunho gravado e o autor clica de novo
   THEN o sistema SHALL **reescrever o rascunho no lugar** (INV-08: índice único parcial
   `WHERE status='draft'` proíbe um segundo), sem criar `version=2`.
3. WHEN o squad tem papéis e fases no processo local
   THEN o sistema SHALL gravar `ai_crew.squad_role` e `ai_crew.squad_phase` daquela
   versão, apagando antes as linhas da versão tocada (mesma disciplina de `_arestas`).
4. WHEN a gravação conclui THEN o sistema SHALL carimbar `tenant_id` e `created_by` a
   partir do token, nunca do corpo da requisição.
5. WHEN o corpo traz um campo que o contrato não conhece
   THEN o sistema SHALL responder 422 (`extra="forbid"`, a disciplina de `corpus.entities`).

**Independent Test**: criar squad pela UI, preencher a decisão e o nome, clicar em
`Sugerir squad`, e conferir no banco:
`SELECT s.slug, v.version, v.status, v.origin FROM ai_crew.squad s JOIN ai_crew.squad_version v ON v.squad_id = s.id;`

---

### P2: A LLM sugere os experts da mesa

**User Story**: Como mjv-admin, quero que o `Sugerir squad` me traga experts que existem
de verdade no banco, escolhidos pelo que eu escrevi, para não montar a mesa no escuro.

**Why P2**: É a segunda metade do pedido. Depende da P1 porque a sugestão é sobre um
squad que já tem papéis gravados — mas é testável sozinha (a rota aceita o slug de um
squad já persistido).

**Acceptance Criteria**:

1. WHEN o front pede sugestão para um squad com papéis
   THEN o sistema SHALL responder um expert por papel, cada um com `roleId`, `slug` e
   `motivo` em uma frase em pt-BR.
2. WHEN a LLM devolve um slug que não está no universo enviado
   THEN o sistema SHALL **descartar** aquela escolha (id alucinado não vira assento),
   como faz `routes/triage.py:1-16`.
3. WHEN nenhuma escolha válida sobra, ou a LLM está fora
   THEN o sistema SHALL responder 502 e o front SHALL mostrar erro **sem** cair num
   elenco assumido.
4. WHEN a resposta é montada THEN ela SHALL conter `name` e `slug` lidos do **banco**,
   nunca do texto do modelo.
5. WHEN a resposta é serializada THEN ela SHALL NOT conter provider, modelo, endpoint ou
   qualquer campo que identifique a LLM (regra da casa; `test_nao_vaza_llm.py`).
6. WHEN não há expert nenhum em `ai_crew.expert` THEN o sistema SHALL responder 502
   **antes** de gastar chamada de LLM.

**Independent Test**: `POST /squad/studio/squads/{slug}/suggest-experts` via curl
autenticado num squad já gravado; conferir que todo `slug` devolvido existe em
`ai_crew.expert` e que a resposta não cita modelo.

---

### P3: O squad autorado volta ao abrir a página

**User Story**: Como mjv-admin, quero reabrir `/canvas/studio/squads/<slug>` e ver o que
gravei, para o "persistido" ser observável sem SQL.

**Why P3**: Sem ele a P1 só se prova no banco. Fica P3 porque exige mexer na semeadura da
loja (`studio-fixture.ts` + `studio-store.tsx`), que hoje é síncrona e por montagem do
provider — é o ponto de maior risco de regressão da feature inteira.

**Acceptance Criteria**:

1. WHEN o mjv-admin abre o Estúdio THEN o sistema SHALL listar, junto dos squads da
   fixture, os squads autorados do tenant dele.
2. WHEN um slug existe na fixture **e** no banco THEN o do banco SHALL vencer.
3. WHEN a leitura falha THEN o Estúdio SHALL abrir com a fixture e avisar, nunca em branco.

---

## Edge Cases

- WHEN dois autores **do mesmo tenant** criam `squad-novo` (o slug nasce no cliente,
  `use-create-squad.ts:10`, e `freeSquadSlug` só olha a loja local) THEN o sistema SHALL
  responder **409** com o slug em conflito. Autores de tenants diferentes SHALL passar
  os dois.
- WHEN um tenant cria uma entidade com slug que já existe no acervo compartilhado
  THEN o sistema SHALL aceitar, e a do tenant SHALL vencer na resolução daquele tenant —
  é o que torna "personalizar um expert da MJV" possível sem renomear.
- WHEN a resolução de um slug encontra a versão compartilhada e a do tenant
  THEN a do tenant SHALL vencer, sempre.
- WHEN o squad tem nome vazio (o squad em branco nasce assim) THEN o sistema SHALL
  responder 422: `SquadDoc` herda `ManifestDoc`, onde `name` é obrigatório.
- WHEN o processo local não tem papel nenhum (squad recém-criado) THEN a gravação SHALL
  passar com `squad_role` vazio, e a sugestão de experts SHALL responder 422 —
  `squad_expert` tem FK composta para `squad_role` (INV-05): não existe assento sem papel.
- WHEN o autor pede sugestão duas vezes THEN a segunda SHALL reescrever o mesmo rascunho,
  e o custo das duas chamadas SHALL aparecer no ledger `llm_usage` com `correlation_id`
  próprio (a triagem já faz assim: `routes/triage.py`).
- WHEN a versão corrente do squad já está `published` THEN a gravação SHALL criar
  `version = N+1` com `status='draft'` — a publicada é imutável por trigger
  (`8b1e4c9a2d70_ai_crew_publicada_imutavel.py`).
- WHEN um expert sugerido não existe mais em `ai_crew.expert` no momento da gravação
  THEN o INSERT SHALL falhar por FK e a transação inteira SHALL voltar atrás.
- WHEN a LLM recebe o universo de experts THEN ele SHALL conter apenas os do tenant do
  autor mais os compartilhados — sugerir um expert de outro cliente vazaria o acervo
  alheio pelo próprio texto da justificativa.
- WHEN um método compartilhado referencia um `visual_artifact` THEN nada muda: o
  artefato visual **não** ganha tenant nesta entrega (ver Out of Scope).

---

## Requirement Traceability

| ID | Story | Fase | Status |
| --- | --- | --- | --- |
| STUDIO-01 | P1-tenant — migration: `tenant_id` + `created_by` em `squad`, `expert`, `method`, `dossier` | Design | Pending |
| STUDIO-02 | P1-tenant — unicidade de slug por tenant (2 índices parciais por tabela, substituindo `uq_*_slug`) | Design | Pending |
| STUDIO-03 | P1-tenant — **INV-13**: referência entre entidades não cruza tenant (validador + teste) | Design | Pending |
| STUDIO-04 | P1-tenant — resolução de slug: a do tenant vence a compartilhada | Design | Pending |
| STUDIO-05 | P1-gravar — migration: `origin='panel'` no CHECK, `source_path` anulável | Design | Pending |
| STUDIO-06 | P1-gravar — migration: `objective_goal`, `objective_decision`, `objective_truth`, `context_strategic` | Design | Pending |
| STUDIO-07 | P1-gravar — escritor extraído de `scripts/ingest_ai_crew.py` para `src/ai_crew/` | Design | Pending |
| STUDIO-08 | P1-gravar — `PUT /squad/studio/squads/{slug}` | Design | Pending |
| STUDIO-09 | P1-gravar — cliente e wiring no `PlanContent` | Design | Pending |
| STUDIO-10 | P2 — `POST /squad/studio/squads/{slug}/suggest-experts` | Design | Pending |
| STUDIO-11 | P2 — prompt + guarda de id alucinado + universo recortado por tenant + ledger `llm_usage` | Design | Pending |
| STUDIO-12 | P2 — `propor` do `PlanContent` passa a falar com a rota | Design | Pending |
| STUDIO-13 | P3 — `GET /squad/studio/squads` e semeadura da loja | - | Pending |

**Coverage:** 13 requisitos, 0 mapeados em tarefas ainda.

---

## Lacunas do schema que a spec assume resolver (STUDIO-01 a STUDIO-06)

Apuradas lendo `src/ai_crew/models.py:141-435`. Não são opinião — são colunas e
constraints que não existem:

| O que é preciso | Onde | Situação hoje |
| --- | --- | --- |
| dono (tenant + autor) | identidades `squad`, `expert`, `method`, `dossier` | **NÃO EXISTE** em nenhuma das 35 tabelas de corpus |
| slug único **por tenant** | idem | `uq_squad_slug`, `uq_expert_slug`, `uq_method_slug`, `uq_dossier_slug` são UNIQUE de coluna única, globais (`models.py:154,172,188,254`) |
| referência não cruzar tenant | `squad_expert`, `expert_method`, `expert_dossier`, `expert_dossier_slice`, `squad_method`, `squad_visual_artifact` | **NÃO EXISTE** — as FKs são por `id`; nada impede o squad de A sentar o expert de B |
| `objectiveChain.{goal,decision,truth}` — **a resposta da pergunta que abre o fluxo** | `squad_version` | **NÃO EXISTE.** Sem isso, a decisão que o usuário digita no modal é gravada em lugar nenhum. |
| `contextStrategic` | `squad_version` | NÃO EXISTE (só `context`, que é outro texto) |
| `origin='panel'` | `squad_version.origin` | CHECK só aceita `squads\|squads-inprogress\|recipe-template` (`models.py:429-432`) |
| squad sem arquivo de origem | `squad_version.source_path` | `nullable=False` (`models.py:421`) |

### Por que índice parcial, e não `UNIQUE (tenant_id, slug)`

Em Postgres, `NULL` é distinto de `NULL` num UNIQUE comum: `UNIQUE (tenant_id, slug)`
aceitaria **dois** registros compartilhados com o mesmo slug — perdendo a garantia que
`uq_expert_slug` dá hoje ao corpus. A solução são dois índices parciais por tabela:

```
UNIQUE (slug)            WHERE tenant_id IS NULL      -- o acervo compartilhado
UNIQUE (tenant_id, slug) WHERE tenant_id IS NOT NULL  -- cada cliente no seu
```

É o idioma que o próprio arquivo já usa para INV-08 (`_um_rascunho`, `models.py:112-119`:
índice único parcial `WHERE status='draft'`). `UNIQUE NULLS NOT DISTINCT` resolveria em
uma linha, mas exige PG 15+ — o compose local é `pgvector/pgvector:pg16`, e **não
verifiquei a versão do RDS de dev**. O índice parcial não depende disso.

### INV-13 — referência não cruza tenant

Invariante nova, no padrão dos 12 de `src/ai_crew/validators.py`. Enunciado: *toda
associação cujo lado A pertence a um tenant só pode apontar para um lado B do mesmo
tenant ou do acervo compartilhado (`tenant_id IS NULL`)*.

Não dá para expressar em `CHECK` (não enxerga outra tabela) nem em FK (a condição é
sobre uma coluna da tabela alvo). Entra como consulta no `validators.check()` e como
guarda no escritor, que é quem tem a transação aberta.

Os demais campos "rascunho local" do `studio-types.ts` (`orchestratorRights`, `briefing`,
`rationale`, `deliverableTabs`, `validationState`, `scope`) **continuam sem destino** e
serão descartados na gravação — é o regime que o próprio arquivo já declara. A diferença
da `objectiveChain` é que ela é o insumo da sugestão e a primeira pergunta do produto.

---

## Success Criteria

- [ ] Criar squad pela UI → `Sugerir squad` → F5 → o squad ainda existe no banco com a
      decisão que foi digitada.
- [ ] Todo expert sugerido tem linha em `ai_crew.expert`; nenhuma resposta cita modelo
      ou provider.
- [ ] `pnpm --filter api-ai-squad test` verde (inclui `ruff check src`, que aborta o gate).
- [ ] `pnpm --filter web typecheck` e `pnpm --filter web test` sem regressão contra a
      baseline medida em worktree limpo.
- [ ] `-m pg` cobre a gravação: identidade, rascunho único, reescrita no lugar, 409 de
      slug e rollback por FK.
- [ ] `-m pg` cobre a posse: dois tenants com o mesmo slug passam; dois compartilhados
      com o mesmo slug falham; associação cruzando tenant falha (INV-13).
- [ ] Depois da migration, `SELECT count(*) FROM ai_crew.expert WHERE tenant_id IS NOT NULL`
      = 0 — nenhuma linha do corpus existente mudou de dono.
- [ ] `validators.check()` roda limpo sobre o banco de dev depois da migration.
