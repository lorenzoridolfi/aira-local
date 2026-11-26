# Persistir o squad autorado — Design

**Spec**: `.specs/features/studio-persistir-squad-autorado/spec.md`
**Contexto**: `.specs/features/studio-persistir-squad-autorado/context.md` (D-1 a D-8 são lei)
**Status**: Draft

---

## Architecture Overview

Um clique em `Sugerir squad` vira duas chamadas em sequência (D-4). O processo (papéis e
fases) é calculado **localmente** pelo stub que já existe; só o elenco vem da LLM (D-2).
A ordem é obrigatória, não preferência: `squad_expert` tem FK composta para `squad_role`
(INV-05), então não existe assento antes do papel estar gravado.

```mermaid
sequenceDiagram
    participant U as mjv-admin
    participant P as PlanContent
    participant S as proporDoAcervo (stub local)
    participant A as studio-api.ts
    participant R as routes/studio.py
    participant W as ai_crew/writer.py
    participant L as LLM

    U->>P: clica "Sugerir squad"
    P->>S: propõe processo + entregável (papéis, fases)
    S-->>P: SquadProposal (elenco do stub, descartado)
    P->>A: PUT /squad/studio/squads/{slug}
    A->>R: squad + papéis + fases + objetivo
    R->>W: gravar_squad(doc, tenant_id, created_by)
    W-->>R: {slug, version, status:"draft"}
    R-->>A: 200
    P->>A: POST /squad/studio/squads/{slug}/suggest-experts
    A->>R: (só o slug)
    R->>R: universo = experts do tenant + compartilhados
    R->>L: papéis + universo
    L-->>R: escolhas (slug + motivo)
    R->>R: descarta id fora do universo; relê nome do banco
    R-->>A: [{roleId, slug, name, motivo}]
    A-->>P: elenco
    P->>P: aplicarProposta(processo do stub + elenco da LLM)
```

**Por que o stub continua no caminho:** ele é quem produz papéis e fases
(`plan/propose.ts:232`), e D-2 os manteve locais. O que a rota substitui é só o `elenco`
da proposta. A composição final continua passando por `aplicarProposta`, que já sabe
criar agentes em rascunho e marcar o selo "proposto".

---

## Code Reuse Analysis

### O que já existe e vamos usar

| Componente | Local | Como usar |
| --- | --- | --- |
| `versioning.plan()` | `src/ai_crew/versioning.py:79` | **Puro, usar como está.** Decide criar identidade / criar rascunho / atualizar rascunho / inalterado. |
| `versioning.publish()` | `src/ai_crew/versioning.py:122` | Não usado agora (publicar está fora do escopo), mas o escritor não pode contrariá-lo. |
| `_garantir_identidade` / `_gravar_versao` / `_arestas` | `scripts/ingest_ai_crew.py:172,202,262` | **Extrair** para `src/ai_crew/writer.py` (D-5). O CLI passa a importar de lá. |
| `SquadDoc` | `src/ai_crew/entities.py:31` | O contrato do corpo do PUT. `extra="forbid"` herdado dá o 422 de campo desconhecido de graça. |
| `validators.check()` | `src/ai_crew/validators.py:126` | Ganha INV-13. |
| `routes/triage.py` inteiro | `src/routes/triage.py` | **Molde** da rota de LLM: prompt, saída estruturada, descarte de id alucinado, `medindo()` dentro do `run_in_threadpool`, `SuggestResponse` sem provider. |
| `db.write()` / `db.read()` | `src/db.py:105,95` | Sessão + transação. Não há dependency de sessão neste serviço. |
| `get_resolved_tenant_id` / `get_current_user_id` | `src/tenant.py:202,172` | `Depends` do tenant e do autor. |
| `routes/_guard.py::guard` | `src/routes/_guard.py:17` | Erro de conexão vira 503. |
| `apiFetch` | `apps/web/src/lib/api.ts` | Transporte: Bearer, CSRF, retry de 401. |
| `proporDoAcervo` | `studio/plan/propose.ts:232` | Continua produzindo processo e entregável. |
| `aplicarProposta` | `studio/plan/aplicar-proposta.ts:21` | Continua aplicando a proposta no rascunho. |
| `SquadProposal` / `ProporSquad` | `studio/plan/proposal.ts` | **Contrato não muda.** `origem` vira `"motor"`. |
| Padrão `NO_AUDIENCE` | `features/aira-squad/lib/use-squad-audience.ts:39` | O valor fora do provider. É o que faz os testes existentes seguirem com o stub. |

### Pontos de integração

| Sistema | Como conecta |
| --- | --- |
| api-gateway | **Nada a fazer.** `/squad/*` é proxiado íntegro com auth (`api-gateway/src/app.ts:214-220`); só `/squad/*/stream` é público (`auth.helpers.ts:146`). |
| Alembic | Uma revisão nova com `down_revision = "f6a7b8c9d0e1"` (head atual, confirmado por `grep down_revision alembic/versions/`). |
| `scripts/ingest_ai_crew.py` | Passa a importar o escritor de `src/`. **Não duplicar** — as duas cópias divergiriam na primeira mudança de schema, e é este CLI que popula o banco hoje. |
| Ledger `llm_usage` | `OP_STUDIO_EXPERTS` novo em `src/llm/usage.py:61-74`, com `correlation_id` próprio (a triagem já faz assim). |

---

## Components

### 1. Migration `ai_crew: tenant, autoria e objetivo`

- **Propósito**: abrir espaço no schema para posse, para `origin='panel'` e para a cadeia de objetivo.
- **Local**: `apps/api-ai-squad/alembic/versions/<rev>_ai_crew_tenant_e_autoria.py`
- **Faz**:
  - `squad`, `expert`, `method`, `dossier`: `+ tenant_id TEXT NULL` (indexada),
    `+ created_by TEXT NULL`

    **`Text`, não `UUID`**, e **sem FK**: é o precedente exato de `crew.sessions.tenant_id`
    (`src/models.py:120`), cujo comentário explica que `public.users` e
    `mjv_customer_assignments` são de **outro serviço** — não há FK possível. Também é o
    tipo que `get_resolved_tenant_id` devolve (`tenant.py:202-205`, `-> str`), então não
    há cast no caminho de escrita.
  - nas quatro: **drop** `uq_<ent>_slug`; **create** dois índices parciais
    (`WHERE tenant_id IS NULL` sobre `slug`; `WHERE tenant_id IS NOT NULL` sobre `(tenant_id, slug)`)
  - `squad_version`: `+ objective_goal`, `+ objective_decision`, `+ objective_truth`, `+ context_strategic` (TEXT NULL)
  - `squad_version`: `source_path` → `nullable=True`; CHECK `origin` recriado com `'panel'`
- **Dependências**: head `f6a7b8c9d0e1`
- **Cuidado**: o trigger de imutabilidade (`8b1e4c9a2d70`) é `BEFORE UPDATE OR DELETE` em
  `*_version`. `ALTER TABLE` é DDL e não dispara trigger de linha — mas o `downgrade`
  que tentasse reescrever linhas dispararia. O downgrade só desfaz DDL.

### 2. `src/ai_crew/models.py` (modificar)

- **Propósito**: espelhar a migration; é a metadata que o `alembic/env.py` compara.
- **Interfaces**: `_slug_por_tenant(tabela) -> tuple[Index, Index]`, no padrão de
  `_um_rascunho` (`models.py:112-119`) e `_ponteiro` (`:122`).
- **Reusa**: os helpers de constraint já existentes no topo do arquivo.

### 3. `src/ai_crew/entities.py` (modificar)

- `SquadOrigin` ganha `"panel"`.
- `SquadDoc` ganha `objective_goal`, `objective_decision`, `objective_truth`,
  `context_strategic` — todos `Optional[str] = None`.
- **Cuidado**: `extra="forbid"` é herdado de `_CorpusModel` (`corpus/entities.py:60`).
  Campo que o front manda e não está aqui devolve 422 — é o desejado (spec P1, critério 5).

### 4. `src/ai_crew/scoping.py` (novo)

- **Propósito**: **um** lugar que resolve slug por tenant (D-8) e recorta universo.
- **Interfaces**:
  - `universo(conn, schema, entidade, tenant_id) -> list[Row]` — do tenant + compartilhados
  - `resolver(conn, schema, entidade, slug, tenant_id) -> int | None` — id da identidade, **a do tenant vence**
  - `dono(conn, schema, entidade, ident_id) -> str | None`
- **Por que módulo próprio**: se cada rota inventar a sua resolução, é assim que o acervo
  de um cliente aparece para outro.

### 5. `src/ai_crew/writer.py` (novo — extração, não reescrita)

- **Propósito**: escrever um squad em `ai_crew` numa transação, com dono.
- **Interfaces**:
  - `gravar_squad(conn, schema, doc: SquadDoc, membros: list[ManifestMemberDoc], tenant_id, created_by) -> ResultadoGravacao`
  - `ResultadoGravacao = {slug, squad_id, version_id, version, status, acao}`
- **Reusa**: `versioning.plan()` (puro) + os corpos extraídos de `scripts/ingest_ai_crew.py`.
- **Guardas dentro da transação**:
  - INV-13 antes de cada `INSERT` de associação (o alvo é do mesmo tenant ou compartilhado)
  - `content_hash` calculado do payload canônico — é o que faz reclicar sem editar cair em `inalterado`
- **Dependências**: `scoping.py`, `versioning.py`, `validators.py`

### 6. `src/ai_crew/validators.py` (modificar)

- **+ INV-13**: associação não cruza tenant. Uma consulta por tabela de associação, no
  formato dos 12 já lá (`Violation(codigo, linha)`).

### 7. `src/routes/studio.py` (novo)

- **Local**: `apps/api-ai-squad/src/routes/studio.py`, montado com `prefix=API_PREFIX` em `main.py`.
- **Rotas**:
  - `PUT /studio/squads/{slug}` → 200 `{slug, version, status}` · 409 slug do tenant ·
    422 corpo inválido/nome vazio · 503 banco
  - `POST /studio/squads/{slug}/suggest-experts` → 200 `{suggestions:[…]}` · 404 squad ·
    422 squad sem papéis · 502 LLM fora / nenhuma escolha válida / universo vazio · 503 banco
- **Dependências**: `Depends(get_resolved_tenant_id)`, `Depends(get_current_user_id)`
- **Schemas Pydantic inline no router** — é a convenção do serviço (`CreateSession` em
  `routes/sessions.py:74`); não há pasta `schemas/`.

### 8. `src/llm/usage.py` (modificar)

- `OP_STUDIO_EXPERTS = "studio_suggest_experts"`, acrescentado a `OPERACOES_CONHECIDAS`
  (`usage.py:74`). Sem isso a guarda de forma recusa a operação.

### 9. `studio/lib/studio-api.ts` (novo — o nome que a loja previu)

> `studio-store.tsx:5-8`: *"quando elas nascerem, `studio-api.ts` troca o reducer por
> `apiFetch` e os consumidores não mudam"*.

- **Interfaces**:
  - `salvarSquad(payload, token): Promise<SalvarSquadResposta>`
  - `sugerirExperts(slug, token): Promise<ExpertSugerido[]>`
  - `erroDoEstudio(e: unknown): string` — status → frase, como `suggestErrorMessage`
    (`lib/triage-suggest.ts:63`)
- **Reusa**: `apiFetch`, `ApiError`.

### 10. `studio/lib/studio-payload.ts` (novo)

- **Propósito**: `StudioSquad` + `StudioRecipe` → corpo do PUT. **Puro**, testável sem rede.
- **Interface**: `montarPayload(squad: StudioSquad, recipe: StudioRecipe): SquadPayload`
- **Regra**: emite **só** o que o `SquadDoc` conhece. Os campos que `studio-types.ts` já
  chama de rascunho local (`orchestratorRights`, `briefing`, `rationale`,
  `deliverableTabs`, `validationState`, `scope`, `orchestratorType`, níveis) **não saem** —
  `extra="forbid"` do outro lado transformaria cada um num 422.

### 11. `studio/plan/propor-do-motor.ts` (novo)

- **Interface**: `criarProporDoMotor(slug, token): ProporSquad`
- **Faz**: chama `proporDoAcervo` (processo + entregável) → `salvarSquad` com os papéis e
  fases dessa proposta → `sugerirExperts` → devolve a proposta com `elenco` da LLM e
  `origem: "motor"`.
- **Falha**: erro do save propaga (o autor precisa saber que não salvou). Erro da
  sugestão **não desfaz** o save — o `PlanContent` já mostra "A sugestão não veio".

### 12. `studio/lib/propor-context.ts` + `AuthoringBoundary.tsx` (novo/modificar)

Este é o ponto de maior risco da entrega, e o desenho existe para neutralizá-lo.

- **Problema**: `useAuth` (`providers/AuthProvider.tsx:408`) e `useTenant`
  (`TenantProvider.tsx:105`) **lançam** sem provider, e o `renderCompose` dos testes do
  `ComposeView` (`ComposeView.test.tsx:175-195`) não monta nenhum dos dois. Pôr um hook
  de auth dentro de `ComposeView` ou de `PlanContent` deixaria os dois arquivos de teste
  vermelhos de uma vez.
- **Solução**: a implementação real nasce na `AuthoringBoundary`, que **já** vive dentro
  dos providers (`App.tsx:170`) e **já** chama `useCanManageSquad()`. Ela publica o
  `ProporSquad` num contexto cujo **valor default é `proporDoAcervo`**.
  `useContext` com default não lança — todo teste que não monta a fronteira segue com o
  stub e permanece verde.
- **Interface**: `ProporContext = createContext<ProporSquad>(proporDoAcervo)`;
  `useProporSquad(): ProporSquad`
- **Consumo**: `PlanContent` troca o default da prop `propor` por `useProporSquad()`,
  mantendo a prop como override explícito (é assim que os testes dele já injetam).
- **Reusa**: o padrão `NO_AUDIENCE` de `lib/use-squad-audience.ts:39`.

---

## Data Models

### Corpo do `PUT /squad/studio/squads/{slug}`

```typescript
interface SquadPayload {
  name: string                    // obrigatório — squad em branco (name "") dá 422
  description: string
  language: string                // "pt-BR"
  orchestrator_title: string
  context: string
  context_strategic: string | null
  objective_goal: string | null
  objective_decision: string | null   // a resposta do modal
  objective_truth: string | null
  posture: string[]
  quality_gate_enabled: boolean
  synthesizer: string | null      // slug de expert
  recipe_origin: string | null    // slug da receita local, rastreio (não é FK)
  backbone: string
  roles: { role_id, archetype, hint, min_count, max_count, ordinal }[]
  phases: { phase_id, name, primitive, participants, tasks, rounds,
            slots, artifact, variant, gate, hitl, ordinal }[]
  members: { role, agent, dossier, ordinal }[]
}
```

`origin`, `tenant_id`, `created_by` e `source_path` **não vêm do corpo** — o servidor os
carimba (`'panel'`, token, token, `null`). Aceitar `tenant_id` do cliente seria o mesmo
defeito do incidente da persona no tenant `0000`.

### Resposta do `POST .../suggest-experts`

```typescript
interface ExpertSugerido {
  roleId: string
  slug: string     // do banco
  name: string     // do banco, nunca do texto do modelo
  motivo: string   // única string da LLM
}
```

⚠ Nenhum campo de provider, modelo ou endpoint. `test_nao_vaza_llm.py` é o guarda.

---

## Error Handling Strategy

| Cenário | Tratamento | O que o autor vê |
| --- | --- | --- |
| Slug já usado no tenant | 409 do `PUT` | "Já existe um squad com este identificador." |
| Nome vazio | 422 | "Dê um nome ao squad antes de pedir sugestão." |
| Squad sem papéis | 422 do `suggest` | "Escolha um processo antes de pedir a mesa." |
| LLM fora / nenhuma escolha válida | 502 | "A sugestão não veio" (toast que já existe) — **o squad já está salvo** |
| Sem expert no universo | 502 **antes** de chamar a LLM | idem |
| Banco fora | 503 via `_guard` | "Não foi possível salvar agora." |
| Sessão expirada | 401 → `apiFetch` tenta refresh; persistindo, propaga | "Sua sessão expirou." |
| INV-13 violada | rollback da transação inteira | erro genérico; o detalhe fica no log |

---

## Tech Decisions

| Decisão | Escolha | Racional |
| --- | --- | --- |
| Onde nasce o `ProporSquad` real | `AuthoringBoundary` + contexto com default | Único ponto que já está dentro dos providers; default não-lançante deixa `ComposeView.test.tsx` e `PlanContent.test.tsx` intactos |
| Unicidade de slug | dois índices parciais por tabela | `UNIQUE (tenant_id, slug)` aceitaria dois compartilhados iguais (NULL distinto de NULL); `NULLS NOT DISTINCT` exige PG 15+ e a versão do RDS de dev **não foi verificada** |
| Onde mora o escritor | `src/ai_crew/writer.py`, CLI importa de lá | `scripts/` não está no `pythonpath` (`pytest.ini`: `pythonpath = src alembic`); duplicar faria divergir |
| Posse na identidade, não na versão | `tenant_id` em `squad`/`expert`/`method`/`dossier` | Posse não muda entre versões — mesmo argumento de `visual_artifact.category` (`models.py:220-224`) |
| Cadeia de objetivo | 4 colunas TEXT, não JSONB | Casa com a tabela, que é plana; consulta melhor (D-6) |
| Duas rotas | `PUT` + `POST` | 502 da LLM não pode custar o trabalho digitado (D-4) |
| Schemas Pydantic | inline no router | Convenção do serviço; não há `schemas/` |

---

## Riscos

| Risco | Mitigação |
| --- | --- |
| **Quebrar `ComposeView.test.tsx` (1700+ linhas)** | Contexto com default `proporDoAcervo`; nenhum hook de auth entra em `ComposeView` ou `PlanContent` |
| Mock parcial de `AuthProvider` | Não vamos mockar: o desenho evita a dependência. Se alguma tarefa precisar, o mock tem de exportar **todos** os símbolos que a árvore consome |
| Extração do escritor quebrar o ingestor | O CLI passa a importar; `tests/test_pg_ai_crew_ingest.py` e `test_pg_ai_crew_publish.py` provam que não regrediu |
| Migration em banco já populado | Todas as colunas nascem `NULL`; nenhum backfill; critério de sucesso verifica `count(*) WHERE tenant_id IS NOT NULL = 0` |
| Gate do web já oscila em `develop` | Baseline medida em worktree limpo **antes** de começar, e comparada por `comm` |
| `ruff` aborta o gate do backend | `scripts/test.mjs:21-27` roda `ruff check src` e aborta — rodar antes de declarar pronto |
