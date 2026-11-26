# Persistir o squad autorado — Tarefas

**Design**: `.specs/features/studio-persistir-squad-autorado/design.md`
**Status**: **Done** — T0–T14 em `feat/studio-persistir-squad-autorado`. Portões e provas em `validacao.md`.
⚠ A UAT no navegador NÃO foi executada (sem AWS/VPN); o que foi feito no lugar está na `validacao.md`.

---

## Comandos de portão

| Portão | Comando | Onde |
| --- | --- | --- |
| `back-rapido` | `pnpm --filter api-ai-squad test` | roda `ruff check src` e **aborta se reprovar** (`scripts/test.mjs:21-27`), depois `pytest tests -q` |
| `back-pg` | `AWS_SECRET_ARN= AWS_SECRET_NAME= AI_SQUAD_TEST_DB=postgresql://… .venv/bin/pytest -m pg` | fora do gate default; a fixture `prepared_db` recria os schemas por Alembic e **falha** se a URL apontar para RDS (`conftest.py:20-24`) |
| `web` | `pnpm --filter web typecheck && pnpm --filter web test` | o CI do front não roda suíte — o portão é manual |

⚠ O gate do web **já oscila em `develop`**. T0 existe para separar falha nova de falha
herdada; sem ela, qualquer vermelho vira discussão sem prova.

---

## Execution Plan

### Fase 0 — Baseline (obrigatória, antes de tudo)

```
T0
```

### Fase 1 — Schema (sequencial)

```
T0 → T1 → T2 → T3 → T4
```

### Fase 2 — Escritor (sequencial; é extração, não reescrita)

```
T4 → T5 → T6
```

### Fase 3 — Rotas

```
        ┌→ T8 ─┐
T6 → T7 ┤      ├→ T9
        └──────┘
```

### Fase 4 — Front (T10 e T11 em paralelo)

```
     ┌→ T10 ─┐
T9 ──┤       ├→ T12 → T13
     └→ T11 ─┘
```

### Fase 5 — Fechamento

```
T13 → T14
```

---

## Task Breakdown

### T0: Medir a baseline dos três portões ✅

**What**: registrar, em worktree limpo, a saída de `back-rapido`, `web typecheck` e
`web test`, para comparar depois por `comm`.
**Where**: `.specs/features/studio-persistir-squad-autorado/baseline.md` (novo)
**Depends on**: nenhuma
**Reuses**: —
**Requirement**: — (higiene de verificação)

**Done when**:
- [ ] Contagem de testes e lista de arquivos falhando registrada para os três portões
- [ ] Anotado se `-m pg` está disponível nesta máquina (Postgres local de teste)

**Tests**: none
**Gate**: —

---

### T1: `tenant_id`/`created_by`, slug por tenant e cadeia de objetivo na metadata ✅

**What**: refletir no ORM as colunas e constraints novas — é a metadata que o
`alembic/env.py` compara para gerar/validar a migration.
**Where**: `apps/api-ai-squad/src/ai_crew/models.py`, `src/ai_crew/entities.py`
**Depends on**: T0
**Reuses**: `_um_rascunho` (`models.py:112-119`) como molde do índice parcial; `_ponteiro` (`:122`)
**Requirement**: STUDIO-01, STUDIO-02, STUDIO-05, STUDIO-06

**Done when**:
- [ ] `squad`, `expert`, `method`, `dossier` têm `tenant_id UUID NULL` e `created_by TEXT NULL`
- [ ] `uq_<ent>_slug` substituída por dois índices parciais (`WHERE tenant_id IS NULL` /
      `WHERE tenant_id IS NOT NULL`), via helper `_slug_por_tenant`
- [ ] `squad_version`: `+objective_goal`, `+objective_decision`, `+objective_truth`,
      `+context_strategic`; `source_path` anulável; CHECK de `origin` inclui `'panel'`
- [ ] `SquadOrigin` inclui `"panel"`; `SquadDoc` ganha os quatro campos como `Optional[str] = None`
- [ ] `ruff check src` limpo

**Tests**: unit (`tests/test_ai_crew_versioning.py` vizinhos — modelo não tem teste próprio offline)
**Gate**: back-rapido

---

### T2: Migration Alembic ✅

**What**: uma revisão com `down_revision = "f6a7b8c9d0e1"` aplicando exatamente o que T1
declarou.
**Where**: `apps/api-ai-squad/alembic/versions/<rev>_ai_crew_tenant_e_autoria.py`
**Depends on**: T1
**Reuses**: estilo de `707c3224e148_ai_crew_schema_versionado.py`
**Requirement**: STUDIO-01, STUDIO-02, STUDIO-05, STUDIO-06

**Done when**:
- [ ] `alembic upgrade head` roda limpo em banco vazio **e** em banco já populado
- [ ] Nenhuma linha existente muda de dono: `SELECT count(*) FROM ai_crew.expert WHERE tenant_id IS NOT NULL` = 0
- [ ] `downgrade` desfaz só DDL (não reescreve linha — o trigger de imutabilidade de
      `8b1e4c9a2d70` é `BEFORE UPDATE OR DELETE` em `*_version`)
- [ ] Head única depois da revisão (`grep down_revision alembic/versions/`)

**Tests**: integration (`-m pg`)
**Gate**: back-pg

---

### T3: INV-13 — associação não cruza tenant ✅

**What**: invariante nova no validador, no formato dos 12 já existentes.
**Where**: `apps/api-ai-squad/src/ai_crew/validators.py`
**Depends on**: T2
**Reuses**: estrutura de `check()` (`validators.py:126`) e `Violation`
**Requirement**: STUDIO-03

**Done when**:
- [ ] Uma consulta por tabela de associação (`squad_expert`, `expert_method`,
      `expert_dossier`, `expert_dossier_slice`, `squad_method`, `squad_visual_artifact`)
- [ ] Alvo compartilhado (`tenant_id IS NULL`) é **sempre** válido
- [ ] Teste `-m pg` monta a violação de propósito e vê `INV-13` na lista
- [ ] `validators.check()` roda limpo no banco de dev depois da migration

**Tests**: integration (`-m pg`)
**Gate**: back-pg

---

### T4: `scoping.py` — resolução por tenant num lugar só ✅

**What**: o módulo que responde "quais entidades este tenant enxerga" e "qual id este
slug resolve", com a regra de D-8 (a do tenant vence a compartilhada).
**Where**: `apps/api-ai-squad/src/ai_crew/scoping.py` (novo)
**Depends on**: T2
**Reuses**: —
**Requirement**: STUDIO-04

**Done when**:
- [ ] `universo(conn, schema, entidade, tenant_id)` devolve do tenant + compartilhados
- [ ] `resolver(conn, schema, entidade, slug, tenant_id)` devolve o do tenant quando os
      dois existem
- [ ] `dono(conn, schema, entidade, ident_id)` devolve `None` para compartilhado
- [ ] Teste `-m pg` cobre os três casos, incluindo o desempate

**Tests**: integration (`-m pg`)
**Gate**: back-pg

---

### T5: Extrair o escritor de `scripts/` para `src/ai_crew/writer.py` ✅

**What**: mover `_garantir_identidade`, `_gravar_versao`, `_apontar_publicada`,
`_arestas` e o laço de `aplicar` para `src/`, e fazer o CLI importar de lá.
**Where**: `apps/api-ai-squad/src/ai_crew/writer.py` (novo),
`apps/api-ai-squad/scripts/ingest_ai_crew.py` (modificar)
**Depends on**: T4
**Reuses**: `versioning.plan()` (puro, não muda)
**Requirement**: STUDIO-07

**Done when**:
- [ ] `scripts/ingest_ai_crew.py` **importa** do `src/` — nenhuma função duplicada
- [ ] `tests/test_pg_ai_crew_ingest.py` e `test_pg_ai_crew_publish.py` passam sem edição
- [ ] Contagem de testes igual à baseline de T0 (nenhuma exclusão silenciosa)
- [ ] `ruff check src` limpo

**Tests**: integration (`-m pg`) — os testes existentes são a prova da extração
**Gate**: back-pg

---

### T6: `gravar_squad` — escrita com dono e guardas ✅

**What**: a função que a rota chama: uma transação que grava identidade, versão, papéis,
fases e elenco, carimbando `tenant_id`/`created_by`/`origin='panel'`.
**Where**: `apps/api-ai-squad/src/ai_crew/writer.py`
**Depends on**: T5
**Reuses**: `versioning.plan()`, `scoping.resolver`, guarda de INV-13 de T3
**Requirement**: STUDIO-07, STUDIO-03

**Done when**:
- [ ] Criar → `version=1`, `status='draft'`, `origin='panel'`
- [ ] Regravar sem editar → `inalterado` (o `content_hash` do payload canônico decide)
- [ ] Regravar editado → **reescreve o rascunho no lugar** (INV-08), não cria `version=2`
- [ ] Com publicada corrente → cria `version=N+1` `draft`
- [ ] Papéis e fases da versão tocada são apagados antes de reinseridos
- [ ] Assento apontando expert de outro tenant → transação inteira volta atrás
- [ ] Slug já usado **no mesmo tenant** → erro distinguível (vira 409 em T7)

**Tests**: integration (`-m pg`)
**Gate**: back-pg

---

### T7: `PUT /squad/studio/squads/{slug}` ✅

**What**: a primeira rota de escrita de corpus do serviço.
**Where**: `apps/api-ai-squad/src/routes/studio.py` (novo), `src/main.py` (modificar)
**Depends on**: T6
**Reuses**: `Depends(get_resolved_tenant_id)` / `get_current_user_id` (`tenant.py:202,172`);
`routes/_guard.py::guard`; schema Pydantic inline (convenção de `routes/sessions.py:74`)
**Requirement**: STUDIO-08

**Done when**:
- [ ] Registrada em `main.py` com `prefix=API_PREFIX` (path externo `/squad/studio/...`)
- [ ] `tenant_id`, `created_by`, `origin` e `source_path` vêm do **servidor**, nunca do corpo
- [ ] Campo desconhecido no corpo → 422 (`extra="forbid"`)
- [ ] `name` vazio → 422 · slug do tenant repetido → 409 · banco fora → 503
- [ ] Sem `x-user-sub` → 401 (a dependency resolve antes da validação do corpo)
- [ ] Teste de rota offline (`TestClient`) + teste `-m pg` do caminho feliz

**Tests**: unit + integration
**Gate**: back-pg

---

### T8: `OP_STUDIO_EXPERTS` no ledger [P] ✅

**What**: registrar a operação nova para a coleta de consumo aceitá-la.
**Where**: `apps/api-ai-squad/src/llm/usage.py`
**Depends on**: T6
**Reuses**: `OP_TRIAGE` como molde (`usage.py:68`)
**Requirement**: STUDIO-11

**Done when**:
- [ ] `OP_STUDIO_EXPERTS = "studio_suggest_experts"` declarado
- [ ] Acrescentado a `OPERACOES_CONHECIDAS` (`usage.py:74`) — sem isso a guarda de forma recusa

**Tests**: unit
**Gate**: back-rapido

---

### T9: `POST /squad/studio/squads/{slug}/suggest-experts` ✅

**What**: a rota que pede à LLM quem senta em cada papel, entre os experts que o tenant
enxerga.
**Where**: `apps/api-ai-squad/src/routes/studio.py`
**Depends on**: T7, T8
**Reuses**: **`src/routes/triage.py` como molde inteiro** — prompt, `provider.structured`,
`medindo()` **dentro** do callable do `run_in_threadpool`, descarte de id alucinado
**Requirement**: STUDIO-10, STUDIO-11

**Done when**:
- [ ] Universo = `scoping.universo("expert", tenant_id)` — do tenant + compartilhados
- [ ] Universo vazio → 502 **antes** de chamar a LLM
- [ ] Squad sem papéis → 422 (não existe assento sem papel, INV-05)
- [ ] Slug fora do universo é **descartado**; `name`/`slug` da resposta lidos do banco
- [ ] Nenhuma escolha válida ou LLM fora → 502, sem elenco assumido
- [ ] `correlation_id` próprio por chamada; `medindo(bloco="studio_experts")`
- [ ] Resposta **não** contém provider/modelo/endpoint — cobrir em `test_nao_vaza_llm.py`

**Tests**: unit (provider stub) + integration
**Gate**: back-pg

---

### T10: `studio-payload.ts` — StudioSquad → corpo do PUT [P] ✅

**What**: função pura que monta o corpo, emitindo só o que o `SquadDoc` conhece.
**Where**: `apps/web/src/features/aira-squad/studio/lib/studio-payload.ts` (+ teste ao lado)
**Depends on**: T9
**Reuses**: tipos de `studio/lib/studio-types.ts`
**Requirement**: STUDIO-09

**Done when**:
- [ ] Emite identidade, contexto, cadeia de objetivo, papéis, fases e membros
- [ ] **Não** emite `orchestratorRights`, `briefing`, `rationale`, `deliverableTabs`,
      `validationState`, `scope`, `orchestratorType`, níveis de raciocínio — cada um
      viraria 422 do outro lado
- [ ] Teste prova a ausência desses campos (é a regressão que o `extra="forbid"` pune)
- [ ] Sem `null` inesperado: `apps/web` **não** tem `strictNullChecks`

**Tests**: unit
**Gate**: web

---

### T11: `studio-api.ts` — o cliente que a loja previu [P] ✅

**What**: `salvarSquad`, `sugerirExperts` e o tradutor de erro → frase.
**Where**: `apps/web/src/features/aira-squad/studio/lib/studio-api.ts` (+ teste ao lado)
**Depends on**: T9
**Reuses**: `apiFetch`/`ApiError` (`lib/api.ts`); `suggestErrorMessage` como molde
(`features/aira-squad/lib/triage-suggest.ts:63`)
**Requirement**: STUDIO-09, STUDIO-12

**Done when**:
- [ ] Usa `apiFetch` (nunca `fetch` cru — perderia Bearer, CSRF e retry de 401)
- [ ] 409, 422, 502, 503 e 401 viram frases distintas em pt-BR
- [ ] Nenhum tipo do cliente declara campo de provider/modelo (⚠ do `triage-suggest.ts:25`)

**Tests**: unit
**Gate**: web

---

### T12: `propor-do-motor.ts` — a implementação real de `ProporSquad` ✅

**What**: stub para processo → salva → sugere elenco → devolve a proposta com
`origem: "motor"`.
**Where**: `apps/web/src/features/aira-squad/studio/plan/propor-do-motor.ts` (+ teste)
**Depends on**: T10, T11
**Reuses**: `proporDoAcervo` (`plan/propose.ts:232`), contrato `ProporSquad` (`plan/proposal.ts:64`)
**Requirement**: STUDIO-12

**Done when**:
- [ ] Ordem respeitada: papéis gravados **antes** de pedir experts (INV-05)
- [ ] Falha do save propaga; falha da sugestão **não** desfaz o save
- [ ] `SquadProposal` devolvido é válido para `aplicarProposta` sem mudar o contrato
- [ ] `origem` = `"motor"`

**Tests**: unit
**Gate**: web

---

### T13: Ligar sem quebrar os testes existentes ✅

**What**: publicar a implementação real pela `AuthoringBoundary` e consumi-la no
`PlanContent`, com `proporDoAcervo` como valor default do contexto.
**Where**: `studio/lib/propor-context.ts` (novo), `studio/AuthoringBoundary.tsx`,
`studio/plan/PlanContent.tsx`
**Depends on**: T12
**Reuses**: padrão `NO_AUDIENCE` (`features/aira-squad/lib/use-squad-audience.ts:39`)
**Requirement**: STUDIO-09, STUDIO-12

**Done when**:
- [ ] `createContext<ProporSquad>(proporDoAcervo)` — **valor default, não `undefined`**:
      `useContext` com default não lança, e é isso que mantém `ComposeView.test.tsx`
      (1700+ linhas, sem `AuthProvider` no `renderCompose`) e `PlanContent.test.tsx` verdes
- [ ] Nenhum hook de auth entra em `ComposeView` nem em `PlanContent`
- [ ] `AuthoringBoundary` monta o provider só para quem pode autorar (já faz isso)
- [ ] A prop `propor` do `PlanContent` continua existindo como override dos testes
- [ ] **Zero edição em `ComposeView.test.tsx` e `PlanContent.test.tsx`** — se alguma
      precisar mudar, o desenho falhou e a tarefa para para reavaliação
- [ ] ⚠ CRITÉRIO CORRIGIDO (ver adendo do `baseline.md`): a comparação é feita com os
      arquivos RODADOS ISOLADOS (`pnpm --filter web test -- --run <arquivo>`), onde o
      resultado é determinístico. A suíte completa oscila entre 3 e 15 falhas no MESMO
      commit e não serve para contar regressão — serve só para ver se um arquivo novo
      entrou na lista dos instáveis.

**Tests**: unit
**Gate**: web

---

### T14: Fechamento — portões e UAT ✅

**What**: rodar os três portões, comparar com T0 por `comm`, e percorrer o fluxo na tela.
**Where**: —
**Depends on**: T13
**Reuses**: —
**Requirement**: todos

**Done when**:
- [ ] `back-rapido` verde (inclui `ruff check src`, que aborta o gate)
- [ ] `back-pg` cobre gravação e posse (critérios da spec)
- [ ] `web typecheck` e `web test` **sem regressão** contra T0, comparado por `comm`
- [ ] UAT: criar squad → responder a decisão → `Montar do zero` → preencher →
      `Sugerir squad` → F5 → o squad ainda está no banco com a decisão digitada
- [ ] `SELECT s.slug, s.tenant_id, v.version, v.status, v.origin, v.objective_decision
      FROM ai_crew.squad s JOIN ai_crew.squad_version v ON v.squad_id = s.id;` confere
- [ ] Saída dos comandos colada na entrega (exigência da skill `aira-front`)
- [ ] **Nada commitado** — diff e saída mostrados, mensagem de commit proposta

**Tests**: e2e manual
**Gate**: back-rapido + back-pg + web

---

## Adiado (fora do MVP)

| ID | O que | Por quê |
| --- | --- | --- |
| STUDIO-13 | `GET /squad/studio/squads` + semeadura da loja pelo banco | P3 da spec. Exige mexer em `studio-fixture.ts`/`studio-store.tsx`, que é semeadura síncrona por montagem do provider — maior risco de regressão da feature. Até lá, "persistido" se prova pelo banco e pela própria rota. |
| — | Publicar (`draft` → `published`) pelo painel | `versioning.publish` e `validators.publish_gate` existem e não têm chamador. Entrega seguinte. |
| — | Projeção `ai_crew` → `crew.crew_*` (fazer o squad **rodar**) | D-1. Esbarra na semântica de espelho do `ingest_crew_data.py`. |

---

## Rastreabilidade

| Requisito | Tarefas |
| --- | --- |
| STUDIO-01 | T1, T2 |
| STUDIO-02 | T1, T2 |
| STUDIO-03 | T3, T6 |
| STUDIO-04 | T4 |
| STUDIO-05 | T1, T2 |
| STUDIO-06 | T1, T2 |
| STUDIO-07 | T5, T6 |
| STUDIO-08 | T7 |
| STUDIO-09 | T10, T11, T13 |
| STUDIO-10 | T9 |
| STUDIO-11 | T8, T9 |
| STUDIO-12 | T11, T12, T13 |
| STUDIO-13 | adiado |

**Cobertura:** 12 de 13 requisitos mapeados; STUDIO-13 adiado conscientemente.
