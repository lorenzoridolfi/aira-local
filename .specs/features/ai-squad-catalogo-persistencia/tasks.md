# Tasks — Catálogo de times e experts em Postgres

**Spec:** `spec.md` (SQCP-01..23) · **Design:** `design.md` (DD-1..6, A1/A2) · **Data:** 2026-07-19
**Branch:** `feat/api-ai-squad` · **Status:** 📝 aguardando execução

**Gates (de `.specs/codebase/TESTING.md` + `apps/api-ai-squad/pyproject.toml`):**

```bash
cd apps/api-ai-squad && pytest                      # unit — gate default (marker `pg` fica fora)
cd apps/api-ai-squad && AI_SQUAD_TEST_DB=... pytest -m pg   # integração com Postgres real
cd apps/web && pnpm test                            # vitest jsdom
cd apps/web && pnpm typecheck                       # ⚠️ sem strictNullChecks (RD-5/R7)
cd apps/api-gateway && pnpm test                    # deve seguir verde SEM alteração
```

**Regra transversal (R7/RD-5):** nenhuma task pode usar "o `tsc` vai apontar" como verificação no
web. Caminho de erro e de carregamento exigem teste de componente.

**Commits:** um por task, atômico, mensagem no padrão do repo (`feat(api-ai-squad): …`).

---

## Fase 1 — Banco

### T01 — Migration das duas tabelas
- **O quê:** revisão Alembic nova, `down_revision = "b7e2c41f8a30"`, criando `ai_squad.catalog_teams`
  e `ai_squad.catalog_experts` conforme o modelo de dados do design, mais a linha de
  `catalog_version` (DD-2). Índice único **parcial** em `slug WHERE deleted_at IS NULL` (DD-5).
- **Onde:** `apps/api-ai-squad/alembic/versions/`
- **Depende de:** —
- **Reusa:** `alembic/env.py` (schema + `version_table_schema` já resolvidos)
- **Pronto quando:** `alembic upgrade head` e `downgrade` rodam limpos contra Postgres real; o
  `downgrade` **não** dropa o schema (hospeda as tabelas de checkpoint do LangGraph).
- **Testes:** integração `pg` de upgrade/downgrade, espelhando o que existe para `b7e2c41f8a30`.
- **Gate:** `pytest -m pg`

### T02 — ORM das duas tabelas
- **O quê:** `CatalogTeamORM` e `CatalogExpertORM` com `_SCHEMA = "ai_squad"`, colunas JSONB
  tipadas, auditoria e `deleted_at`.
- **Onde:** `apps/api-ai-squad/src/adapters/persistence/models.py`
- **Depende de:** T01
- **Reusa:** `DeclarativeBase` e o padrão `Mapped`/`mapped_column` já no arquivo
- **Pronto quando:** o ORM bate 1:1 com a migration (nome, tipo, nullability, índices).
- **Testes:** unit de metadata (tabela/schema/colunas), sem banco.
- **Gate:** `pytest`

---

## Fase 2 — Leitura

### T03 [P] — Mapeadores ORM ↔ domínio
- **O quê:** funções puras `row → TeamManifest` / `row → AgentSpec` e inversas. É onde os JSONB
  viram os dataclasses congelados (`QualityGate`, `OrchestratorConfig`, `TeamMember`, `Deliverables`,
  `Posture`, `Override`, `AgentMethodRef`, `AgentDossierRef`).
- **Onde:** `apps/api-ai-squad/src/adapters/persistence/catalog_mapping.py` (novo)
- **Depende de:** T02
- **Reusa:** `domain/content/team.py:50-68`, `domain/content/agent.py:32-45`
- **Pronto quando:** round-trip domínio → linha → domínio é identidade para todos os campos,
  incluindo `persona_md`.
- **Testes:** unit de round-trip, com um time do corpus real como fixture.
- **Gate:** `pytest`

### T04 — `DbCatalogSource` (leitura)
- **O quê:** adapter que lê times e experts do Postgres e devolve os dicionários indexados por slug,
  filtrando `deleted_at IS NULL`.
- **Onde:** `apps/api-ai-squad/src/adapters/content/db_catalog_source.py` (novo)
- **Depende de:** T03
- **Reusa:** `get_sessionmaker()` de `adapters/persistence/database.py:77-86` — **não** cria pool novo
- **Pronto quando:** devolve `dict[str, TeamManifest]` e `dict[str, AgentSpec]` equivalentes ao que
  o `FilesystemContentSource` produz para o mesmo conteúdo.
- **Testes:** integração `pg`.
- **Gate:** `pytest -m pg`

### T05 — `CompositeContentSource` (DD-1)
- **O quê:** implementa o Protocol `ContentSource` compondo `DbCatalogSource` (teams, agents) com
  `FilesystemContentSource` (recipes, primitives, knowledge). `load_team_catalog` vem do banco
  (DD-6); `load_lint_inputs` delega inteiro ao filesystem.
- **Onde:** `apps/api-ai-squad/src/adapters/content/composite_content_source.py` (novo)
- **Depende de:** T04
- **Reusa:** `ports/content_source.py:84-99`, `filesystem_content_source.py:192-200`
- **Pronto quando:** `build_registry(composite, root)` produz um `Registry` equivalente ao do
  filesystem para o mesmo conteúdo. **`application/registry.py` não é alterado.**
- **Testes:** integração `pg` comparando os dois registries.
- **Gate:** `pytest -m pg`

### T06 — Tolerância a binding inválido no build (A2/SQCP-23) ⚠️
- **O quê:** `build_registry` deixa de abortar por um time inválido: valida time a time, isola o
  inválido do `Registry` com `logger.warning` e sobe os demais. A função pura `validate_bindings`
  **não** muda — muda quem a chama e o que faz com o erro.
- **Onde:** `apps/api-ai-squad/src/application/registry.py:18-27`
- **Depende de:** —
- **Reusa:** `domain/content/bindings.py:16-31`; espelha o isolamento de `projection.py:106-113`
- **Pronto quando:** registry com 1 time de receita inexistente e 1 time válido devolve o válido e
  loga o inválido, **sem levantar**.
- **Testes:** unit com 4 casos — receita inexistente, papel fora da receita, agente ausente, tudo ok.
- **Gate:** `pytest`
- **Nota:** é o RD-1. Isolada de propósito, para ser revisável sozinha.

---

## Fase 3 — Seed e frescor

### T07 — Seed idempotente no boot (DD-4/SQCP-04/R5)
- **O quê:** no lifespan, sob `pg_advisory_xact_lock`: se `catalog_teams` estiver vazia, lê o corpus
  (incluindo `teams/INDEX.md` para o `mission`, DD-6) e grava times + experts + versão inicial.
  Corpus sem nenhum time → **erro explícito que aborta o boot**, nunca gravar vazio.
- **Onde:** `apps/api-ai-squad/src/application/seed_catalog.py` (novo) + `src/main.py:88-93`
- **Depende de:** T04
- **Reusa:** `FilesystemContentSource`, `domain/content/team_catalog.py:28-43`
- **Pronto quando:** primeira subida semeia; segunda não altera nada; corpus vazio aborta com
  mensagem nomeando `CREW_CONTENT`.
- **Testes:** integração `pg` — seed, re-seed idempotente, corpus vazio, e dois seeds concorrentes.
- **Gate:** `pytest -m pg`

### T08 — Holder de registry versionado (DD-2/SQCP-07)
- **O quê:** célula `(version, Registry)` consultada por request: um `SELECT` do contador; igual →
  usa o cache, diferente → rebuilda e troca. `AppState` continua `frozen` — o holder é que é mutável.
- **Onde:** `apps/api-ai-squad/src/adapters/http/registry_holder.py` (novo), `deps.py:21-60`,
  `main.py:107-118`
- **Depende de:** T05, T06
- **Reusa:** `AppState` e `get_app_state:63-66`
- **Pronto quando:** escrita feita por outro processo é vista na request seguinte; sem escrita,
  nenhuma reconstrução acontece.
- **Testes:** integração `pg` (bump de versão externo → rebuild) + unit de que versão igual não
  rebuilda.
- **Gate:** `pytest -m pg`

### T09 — Reescrever os comentários que o código passou a contradizer
- **O quê:** `teams.py:3-5` ("memória, sem I/O de disco por request"), `main.py:90-93` (justificativa
  do DR-10), `deps.py:33-36` (`team_catalog` carregado uma vez), `LibraryView.tsx:100-101` ("as
  edições vivem aqui e são descartadas"). Todos passam a descrever o desenho novo.
- **Onde:** os 4 pontos acima
- **Depende de:** T08
- **Pronto quando:** nenhum comentário afirma comportamento que o código não tem mais.
- **Testes:** — (documentação)
- **Gate:** `pytest && cd apps/web && pnpm test`
- **Nota:** parece cosmético; é o que impede a próxima pessoa de "consertar" o cache de volta.

---

## Fase 4 — Escrita

### T10 — Port + repositório de catálogo (escrita)
- **O quê:** port `CatalogRepository` (create/update/soft-delete de time e expert, cada escrita
  incrementando `catalog_version` **na mesma transação**) e o adapter Postgres.
- **Onde:** `src/ports/catalog_repository.py`, `src/adapters/persistence/catalog_repository.py`
- **Depende de:** T03
- **Reusa:** padrão de `session_repository.py`
- **Pronto quando:** escrita e bump de versão são atômicos; soft-delete libera o slug.
- **Testes:** integração `pg` de cada operação + atomicidade do bump.
- **Gate:** `pytest -m pg`

### T11 — Casos de uso de escrita, com validação (DD-3/SQCP-11)
- **O quê:** derivação de slug no servidor; `validate_bindings` do time em questão contra as receitas
  do corpus → erro de domínio em caso de falha; `members[].agent` existe e não excluído;
  `lead_expert_slug` ∈ membros; expert exige `persona_md` (SQCP-10); excluir expert usado por time é
  bloqueado nomeando os times (SQCP-18).
- **Onde:** `src/application/catalog_write.py` (novo)
- **Depende de:** T10
- **Reusa:** `domain/content/bindings.py` — a regra **não** é reimplementada
- **Pronto quando:** todas as regras acima têm caso de teste, incluindo papel fora da receita.
- **Testes:** unit (regras) + integração `pg` (bloqueio de exclusão).
- **Gate:** `pytest -m pg`

### T12 — Rotas de escrita e as duas de leitura novas (SQCP-09)
- **O quê:** 6 rotas de escrita com Pydantic de request **e** response; `GET /squad/experts` e
  `GET /squad/recipes` (`{slug, roles[]}`, leitura do corpus). Erros: 404, 409 (expert em uso), 422
  (binding), com corpo `{"detail": ...}` como `teams.py:76`.
- **Onde:** `src/adapters/http/routes/catalog.py` (novo), registrado em `main.py:147-148`
- **Depende de:** T11
- **Reusa:** identidade via `adapters/http/auth.py:42` (`x-user-sub`) para a auditoria
- **Pronto quando:** todos os códigos de status têm teste; **nenhuma alteração no `api-gateway`**.
- **Testes:** rotas com `httpx` + integração `pg`.
- **Gate:** `pytest -m pg && cd apps/api-gateway && pnpm test`

### T13 — `leadId` real na projeção (SQCP-14/F4)
- **O quê:** `project_team` passa a devolver `lead_expert_slug` em vez de `None` fixo. `keywords`
  segue `[]` (não há dado — não inventar).
- **Onde:** `src/adapters/http/projection.py:124-136` (e o comentário de `:129`)
- **Depende de:** T04
- **Pronto quando:** time com lead devolve o slug; sem lead devolve `null`.
- **Testes:** unit de projeção, com e sem lead.
- **Gate:** `pytest`

---

## Fase 5 — Web

### T14 [P] — Cliente HTTP de escrita
- **O quê:** `createSquadTeam`, `updateSquadTeam`, `deleteSquadTeam`, os três equivalentes de expert,
  `listSquadExperts`, `listSquadRecipes`.
- **Onde:** `apps/web/src/features/aira-squad/lib/ai-squad-engine.ts`
- **Depende de:** T12
- **Reusa:** `authHeaders:301-305` e o padrão de `listSquadTeams:517-518`
- **Pronto quando:** erro da API vira erro tipado que a UI consegue exibir (não string solta).
- **Testes:** vitest do cliente, incluindo 409 e 422.
- **Gate:** `cd apps/web && pnpm test`

### T15 — `useSquadCatalog` com `refetch` e experts próprios
- **O quê:** expõe `refetch`; passa a usar `GET /squad/experts` em vez de derivar experts do detalhe
  dos times. Mantém DR-13/SQTR-25: falha **nunca** cai em mock.
- **Onde:** `apps/web/src/features/aira-squad/lib/use-squad-catalog.ts:69-77`
- **Depende de:** T14
- **Pronto quando:** expert sem time aparece na biblioteca.
- **Testes:** vitest do hook (sucesso, erro, refetch).
- **Gate:** `cd apps/web && pnpm test`

### T16 — `ExpertFormDialog`: persona obrigatória (SQCP-10/F2)
- **O quê:** textarea de persona **obrigatório** (é o prompt do agente), com texto de ajuda dizendo o
  que ele é. Remove `UnsavedChangesNotice:105`. Submit bloqueado sem persona.
- **Onde:** `apps/web/src/features/aira-squad/library/ExpertFormDialog.tsx`
- **Depende de:** T14
- **Reusa:** microcopy conforme a skill `aira-ux-writing` (sentence case)
- **Pronto quando:** criar sem persona é impossível pela UI e o 422 da API também é exibido.
- **Testes:** vitest de componente (validação + erro da API).
- **Gate:** `cd apps/web && pnpm test`

### T17 — `SquadFormDialog`: receita e papel por membro (A1/RD-3) ⚠️
- **O quê:** seletor de receita; cada membro marcado ganha um select de papel restrito aos `roles`
  da receita. Trocar a receita com membros marcados **reconcilia** (limpa os papéis e pede de novo),
  não falha no submit. Remove `UnsavedChangesNotice:114`.
- **Onde:** `apps/web/src/features/aira-squad/library/SquadFormDialog.tsx` (hoje o membro é só
  checkbox, `:143-181`)
- **Depende de:** T15
- **Pronto quando:** é impossível submeter uma combinação que o backend rejeitaria por binding.
- **Testes:** vitest de componente, com ênfase na troca de receita com membros já marcados.
- **Gate:** `cd apps/web && pnpm test`
- **Nota:** maior mudança de UI da spec e onde é mais fácil produzir estado inválido.

### T18 — `LibraryView`: handlers de verdade (SQCP-19/21/22)
- **O quê:** remove a cópia em `useState` e os 2 `useEffect` (`:96-105`); os 4 handlers (`:134`,
  `:193`, `:226`, `:241`) passam a chamar a API com estado de envio, erro visível e `refetch`. Falha
  **não** avança a tela como se tivesse salvo.
- **Onde:** `apps/web/src/features/aira-squad/LibraryView.tsx`
- **Depende de:** T16, T17
- **Pronto quando:** nenhuma escrita fica só em memória.
- **Testes:** vitest da view (sucesso e falha de cada operação).
- **Gate:** `cd apps/web && pnpm test && pnpm typecheck`

### T19 — Remover o `UnsavedChangesNotice` (SQCP-20)
- **O quê:** o componente sai de `LibraryNotices.tsx:14-20` junto com os comentários que o
  justificavam. **`MockDataNotice` permanece** — Atividades e Personas seguem mock (DR-5).
- **Onde:** `apps/web/src/features/aira-squad/library/LibraryNotices.tsx`
- **Depende de:** T18
- **Pronto quando:** nenhuma referência ao componente sobra no repo.
- **Testes:** vitest existente segue verde.
- **Gate:** `cd apps/web && pnpm test`

---

## Fase 6 — Verificação

### T22 — Ligar o motor ao catálogo do banco (SQCP-08/C3) ⚠️ *(task acrescentada durante a execução)*
- **O quê:** os caminhos de **execução** (`routes/squad.py:32-34`, `routes/work.py:77-107`,
  `routes/health.py:51`) leem `state.registry` — o snapshot montado UMA vez no boot a partir do
  disco. Enquanto for assim, um time criado pela API aparece na biblioteca e **não roda**. Passam a
  resolver time/receita pelo mesmo holder versionado das rotas de catálogo (T08).
- **Onde:** `src/adapters/http/routes/{squad,work,health}.py`, e o que for necessário em
  `src/dependencies.py`
- **Depende de:** T08
- **Cuidado:** só a resolução de **time e receita** muda de fonte. Knowledge cards, templates
  visuais e primitivas continuam vindo do disco (DR-2) — o motor depende deles e trocá-los está
  fora de escopo. Verifique cada call-site de `build_content_source()` antes de mexer.
- **Pronto quando:** time criado via API é executável sem restart; nada mais muda de fonte.
- **Testes:** cobertos pela T20 (que é o teste ponta-a-ponta desta mudança).
- **Gate:** `pytest -m pg`
- **Por que não estava no plano:** eu escrevi T20 como verificação presumindo que o wiring sairia
  de T05 ou T08. T05 entregou o `ContentSource` composto e T08 o holder — mas ambas se limitaram,
  corretamente, à leitura de catálogo. Sem esta task, T20 falharia e o motivo seria falta de
  implementação, não bug.

### T23 — Triagem e dispatcher enxergam o catálogo do banco (SQCP-05/SQCP-08) ⚠️ *(acrescentada durante a execução)*
- **O quê:** `analyze.py:46` passa `state.content` — o `FilesystemContentSource` — para `run_triage`,
  que faz `load_team_catalog(root)` e lê `teams/INDEX.md` **do disco**. O mesmo vale para
  `build_dispatcher_binders` e `start_dispatch_session`, que montam a topologia do grafo
  (`handoff_<team>` por time) a partir do corpus. Efeito: um time criado na biblioteca **é
  executável** (T22) mas a **triagem nunca o sugere** e ele não tem nó de handoff. Passam a usar o
  `CompositeContentSource` (T05), cujo `load_team_catalog` já vem do banco por DD-6.
- **Onde:** `src/adapters/http/routes/analyze.py`, `src/main.py` (o `AppState.content`),
  `src/dependencies.py` (`build_dispatcher_binders`, `start_dispatch_session`)
- **Depende de:** T22
- **Não muda:** `lint_report` continua no disco — o `crew lint` audita arquivo e frontmatter, que o
  banco não tem. Esse call-site é legitimamente de corpus.
- **Pronto quando:** time criado via API aparece no prompt de triagem e tem nó de handoff.
- **Testes:** integração `pg` — time criado via `POST /squad/teams` entra no catálogo que a triagem
  recebe, sem restart.
- **Gate:** `pytest -m pg`
- **Por que não estava no plano:** ao escrever SQCP-05 e SQCP-08 eu tratei "o motor" como um
  consumidor só. São dois caminhos distintos — execução (`select-squad`/`plan`, fechado pela T22) e
  **triagem/dispatcher**, que lê o catálogo por outra porta. A T22 preservou este call-site porque
  eu mandei preservá-lo; o gap é do plano.

### T20 — Integração: time criado pela API **executa** (RD-2/R2/critério 2) ⚠️
- **O quê:** teste que cria um time via `POST /squad/teams`, confirma que ele aparece no `Registry`
  **sem restart** e roda `analyze` → `plan` até o primeiro artefato.
- **Onde:** `apps/api-ai-squad/tests/integration/`
- **Depende de:** T12, T22
- **Pronto quando:** passa com Postgres real e LLM stub.
- **Gate:** `pytest -m pg`
- **Nota:** é o teste que fecha a colisão C3. Sem ele, a falha só aparece em produção, tarde.

### T21 — UAT guiada
- **O quê:** roteiro dos 9 critérios de aceite da spec, com ênfase nos que teste automatizado não
  cobre: visibilidade entre **duas tasks** (critério 1) e o time criado rodando com LLM real.
- **Depende de:** T20, T19
- **Pronto quando:** o usuário confirma cada item ou registra desvio.
- **Nota:** exige VPN + credenciais de LLM — **não roda no ambiente do agente** (mesmo bloqueio das
  specs irmãs).

---

## Ordem e paralelismo

```
T01 → T02 → T03 ─┬→ T04 → T05 ─┐
                 │              ├→ T08 → T09
                 │      T06 ────┘
                 │       
                 ├→ T07 (seed)
                 ├→ T13 (leadId)
                 └→ T10 → T11 → T12 ─┬→ T14 [P] → T16 [P] ─┐
                                     │         ↘ T15 → T17 ─┼→ T18 → T19
                                     └→ T20 ────────────────┴→ T21
```

- `[P]` real: **T03**/**T06** (T06 não depende de banco) e **T14**/**T16** após T12.
- **Aviso do repo** (memória `feedback_parallel_agents_git_stash`): sub-agentes em paralelo no mesmo
  working dir podem se sobrescrever via `git stash`. Revisar `git diff` de todos os arquivos antes
  de commitar cada fase `[P]`.

## Rastreabilidade

| Requisito | Tasks |
|---|---|
| SQCP-01/02/03 | T01, T02, T03 |
| SQCP-04 (seed) / R5 | T07 |
| SQCP-05 (corpus só p/ recipes etc.) | T05 |
| SQCP-06 (shape) / SQCP-08 (motor) | T05, T20 |
| SQCP-07 (frescor entre tasks) | T08, T21 |
| SQCP-09 (endpoints) | T12 |
| SQCP-10 (persona) | T11, T16 |
| SQCP-11/12/13 (receita e papéis) | T11, T17 |
| SQCP-14 (leadId) | T13 |
| SQCP-15 (auditoria) | T10, T12 |
| SQCP-16/17 (soft delete) | T01, T10 |
| SQCP-18 (expert em uso) | T11, T12 |
| SQCP-19/21/22 (handlers) | T18 |
| SQCP-20 (aviso) | T19 |
| SQCP-23 (tolerância) / RD-1 | T06 |
