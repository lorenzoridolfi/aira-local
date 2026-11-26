# Endpoint paginado de Erros de sistema (monitoramento) — Specification

> Épico: Relatórios e Auditoria de Uso · Perfil: `mjv-admin` · Escopo: **Medium** (1 endpoint novo, dados 100% mockados no backend) · Feature irmã: `monitoramento-atividades-recentes`

## Problem Statement

Na tab `usage` (tela de monitoramento — `UsoGlobalView`), o feed **"Erros de sistema"** (jobs que falharam) lista erros por cliente com algumas informações. Hoje esse feed é alimentado por dados **mockados no frontend** (`MOCK_FAILING_JOBS` via `useFailingJobs`), sem nenhum endpoint de backend: o `JobsFeed` mostra um preview de 3 itens e o `FullListDrawer > JobsList` mostra a lista inteira de uma vez. Precisamos de um endpoint real e **paginado (10 em 10)** que o frontend possa consumir no lugar do mock. Como o Prisma **não possui** model de job/erro/falha, o endpoint serve dados mockados no backend por enquanto, mantendo o contrato estável para troca futura por dados reais.

## Goals

- [ ] `mjv-admin` lista os erros de sistema (jobs que falharam) via um endpoint HTTP novo no `api-app`.
- [ ] A listagem é **paginada de 10 em 10** (`page`/`limit`), retornando o envelope `{ data, total, page, limit }`.
- [ ] O contrato de resposta espelha o shape `FailingJobGlobal` já consumido pelo frontend, permitindo trocar `MOCK_FAILING_JOBS` pela API sem refatorar a UI.
- [ ] Como nenhum campo tem origem no Prisma, os itens são retornados **mockados no backend**, isolados num único ponto fácil de substituir.
- [ ] O frontend (`JobsFeed` preview + `FullListDrawer > JobsList`) passa a consumir o endpoint no lugar do mock local.

## Out of Scope

| Feature | Motivo |
|---|---|
| Criar model/tabela de jobs/erros no Prisma + persistência real de falhas | O pedido é "deixar mockado o que não há no Prisma"; a persistência real é trabalho posterior (onda própria). |
| Endpoints paginados dos outros 2 feeds (Atividades recentes / Pagamento) | "Atividades recentes" já tem spec própria (`monitoramento-atividades-recentes`); "Pagamento" (`MOCK_OVERDUE_INVOICES`) fica fora desta spec. |
| Filtros (por cliente, tipo de job, período) e ordenação configurável | Não citado; ordenação default por `failed_at` desc apenas. |
| Vincular `tenant_id`/`tenant_name` a `Tenant` real do Prisma | O mock usa ids fabricados (`tenant-itau`), não UUIDs reais; manter mockado por coerência do conjunto. |
| Detalhamento/retry do job, stack trace completo, observabilidade | Fora do escopo do feed de monitoramento. |

---

## Análise dos dados apresentados por erro

Cada "erro de sistema" hoje exibido na UI (`JobsFeed` preview + `FullListDrawer > JobsList`) carrega os campos do tipo `FailingJobGlobal` (`apps/web/src/mocks/dashboard-mock-data.ts:48-55`):

| Campo | Tipo | Exibido na UI | Origem | Observação |
|---|---|---|---|---|
| `id` | string | detalhe / key da linha | **mock** | ex.: `export-personas-2347` |
| `tenant_id` | string | detalhe | **mock** | id fabricado (`tenant-itau`), não UUID de `Tenant` |
| `tenant_name` | string | título da linha | **mock** | ex.: "Itaú" |
| `job_type` | string | subtítulo / badge | **mock** | ex.: `Export`, `Sync`, `Persona generation`, `Interview synth`, `Audit` |
| `error_message` | string | detalhe | **mock** | ex.: "Timeout connecting to LLM provider after 30s" |
| `failed_at` | string (ISO) | meta (data/hora) | **mock** | ordenação por este campo, desc |

**Mock atual:** **14 itens** (`MOCK_FAILING_JOBS`, `dashboard-mock-data.ts:129-144`). **Nenhum campo tem origem no Prisma** — não há model de job/erro (`schema.prisma`: Tenant, User, Workspace, WorkspaceMember, Upload, UploadPart, Document, Plan, MjvCustomerAssignment, EmailScenario, EmailMessage). Logo, **todos** os campos são servidos mockados no backend.

---

## User Stories

### MES-US-01 — `mjv-admin` lista erros de sistema paginados ⭐ MVP (P1)

**História:** Como `mjv-admin`, quero listar os erros de sistema (jobs que falharam) de forma paginada (10 em 10) para monitorar falhas em todos os clientes sem carregar a lista inteira de uma vez.

**Why P1:** É o núcleo do pedido — sem o endpoint paginado não há entrega.

**Acceptance Criteria:**

1. WHEN `mjv-admin` faz `GET /admin/system-errors?page=1&limit=10` THEN o sistema SHALL retornar no máximo 10 itens da primeira página, ordenados por `failed_at` desc, no envelope `{ data, total, page, limit }`.
2. WHEN o parâmetro `page` é omitido THEN o sistema SHALL assumir `page=1`.
3. WHEN o parâmetro `limit` é omitido THEN o sistema SHALL assumir `limit=10`.
4. WHEN cada item é retornado THEN ele SHALL conter os campos `id`, `tenant_id`, `tenant_name`, `job_type`, `error_message`, `failed_at` (shape compatível com `FailingJobGlobal`).
5. WHEN um usuário sem a role `mjv-admin` chama o endpoint THEN o sistema SHALL responder `403` (via `RolesGuard`).

**Independent Test:** Chamar `GET /admin/system-errors?page=2&limit=10` e verificar que retorna os itens 11–14 (com o mock de 14) e `total=14` (o front deriva `totalPages = Math.ceil(14/10) = 2`).

---

### MES-US-02 — Mock isolado no backend, fácil de substituir ⭐ MVP (P1)

**História:** Como mantenedor, quero que os dados mockados dos erros estejam num único ponto isolado no backend para trocar por Prisma quando o model de jobs existir, sem caçar mock espalhado.

**Why P1:** A decisão de produto é "shape completo mockado no backend"; sem isolamento, a futura troca por dado real vira refactor arriscado.

**Acceptance Criteria:**

1. WHEN o use-case lê os erros THEN ele SHALL obtê-los de uma **fonte única mockada** no backend (constante/módulo marcado `// @mock — substituir por Prisma quando o model de jobs/erros existir`).
2. WHEN os itens são paginados THEN a paginação SHALL ocorrer em memória sobre essa fonte, com contrato idêntico ao de uma futura implementação Prisma (mesma assinatura de repositório/porta).
3. WHEN o conjunto mock é definido THEN os 14 itens SHALL espelhar os dados de `MOCK_FAILING_JOBS` (ordenáveis por `failed_at` desc de forma estável).

**Independent Test:** Duas chamadas consecutivas à mesma página retornam exatamente os mesmos itens, na mesma ordem; o mock vive num único arquivo/constante.

---

### MES-US-03 — Frontend consome o endpoint no lugar do mock (P2)

**História:** Como frontend da tela de monitoramento, quero que o feed "Erros de sistema" (preview + drawer) consuma o endpoint real, mantendo o comportamento visual atual.

**Why P2:** Entrega a substituição efetiva do mock na UI; depende de MES-US-01. Pode ser feita em PR separado sem bloquear o backend.

**Acceptance Criteria:**

1. WHEN a tela de monitoramento carrega o feed "Erros de sistema" THEN o `useFailingJobs` (ou hook equivalente) SHALL buscar os dados do endpoint em vez de `MOCK_FAILING_JOBS`.
2. WHEN o `JobsFeed` (preview) monta THEN ele SHALL exibir os 3 itens mais recentes vindos do endpoint (`page=1&pageSize=3` ou slice da 1ª página), preservando o comportamento atual de preview.
3. WHEN o usuário abre o drawer "ver tudo" (`FullListDrawer > JobsList`) THEN a lista SHALL paginar de 10 em 10 a partir do endpoint.
4. WHEN o endpoint falha ou está carregando THEN a UI SHALL manter os estados `loading`/`error` já suportados pelo shape `{ data, loading, error }`.

**Independent Test:** Com o backend no ar, abrir a tab `usage` como `mjv-admin` e confirmar (aba Network) que o feed exibe dados vindos da rede (não do mock estático), e que o drawer pagina.

---

## Edge Cases

- WHEN `page` excede o número de páginas (ex.: `page=99`) THEN o sistema SHALL retornar `data: []` com `total` correto (sem erro).
- WHEN `page` ou `limit` são inválidos (≤0, não numéricos) THEN o sistema SHALL responder `422 VALIDATION_ERROR` (convenção Zod do projeto).
- WHEN `limit` é maior que o teto (>100) THEN o sistema SHALL rejeitar (`422`) para evitar payloads gigantes — mesmo teto da feature irmã.
- WHEN ausência de `page`/`limit` THEN o sistema SHALL aplicar defaults (`page=1`, `limit=10`).
- WHEN a fonte mock estiver vazia (futura tabela vazia) THEN o sistema SHALL retornar `data: []`, `total: 0`.

---

## Decisões de contrato (de context.md)

- **Rota:** `GET /admin/system-errors` (`@Controller` + `@UseGuards(RolesGuard)` + `@Roles('mjv-admin')`).
- **Query params:** `page` (default 1), `limit` (default 10, teto 100). **Espelha o código shippado do audit-events** (`page`/`limit`, não `pageSize`).
- **Resposta:**
  ```jsonc
  {
    "data": [ /* FailingJobGlobal[] */ ],
    "total": 14,
    "page": 1,
    "limit": 10
  }
  ```
  `totalPages` é derivado no frontend (`Math.ceil(total/limit)`), igual ao audit-events.
- **Origem dos dados:** 100% mockado no backend (sem model Prisma), constante isolada marcada `// @mock`, paginação em memória, ordenação por `failed_at` desc.

---

## Requirement Traceability

| ID | Requisito | Story | Phase | Status |
|---|---|---|---|---|
| MES-01 | Endpoint `GET /admin/system-errors` paginado (10/página) com envelope `{data,total,page,limit}` | MES-US-01 | Execute (T4,T6,T7) | ✅ Verified |
| MES-02 | Defaults de paginação (page=1, limit=10) e ordenação por `failed_at` desc | MES-US-01 | Execute (T3,T5) | ✅ Verified |
| MES-03 | Item no shape `FailingJobGlobal` (id, tenant_id, tenant_name, job_type, error_message, failed_at) | MES-US-01 | Execute (T1) | ✅ Verified |
| MES-04 | Acesso restrito a `mjv-admin` (403 caso contrário) | MES-US-01 | Execute (T6,T7) | ✅ Verified |
| MES-05 | Dados servidos mockados no backend (sem model Prisma), isolados num ponto único | MES-US-02 | Execute (T2,T3) | ✅ Verified |
| MES-06 | Paginação em memória + contrato estável para futura troca por Prisma | MES-US-02 | Execute (T2,T3,T4) | ✅ Verified |
| MES-07 | Tratamento de page fora de faixa, params inválidos (422) e lista vazia | Edge Cases | Execute (T5,T6,T7) | ✅ Verified |
| MES-08 | Frontend consome o endpoint no lugar de `MOCK_FAILING_JOBS` (preview + drawer paginado) | MES-US-03 | Execute (T8) | ✅ Verified |
| MES-09 | Modal "ver todos" (`FullListDrawer > SystemErrorsList`) pagina 10-em-10: busca página 1 ao abrir + "Carregar mais" acumulativo, contador "X de Y" (espelha FPV-09) | MES-US-03 | Execute | ✅ Verified |

**ID format:** `MES-[NUMBER]`
**Status values:** Pending → In Design → In Tasks → Implementing → Verified
**Coverage:** 9 total. **Todos Verified ✅** (backend + frontend; drawer paginado via `useSystemErrorsPaginated`).

---

## Success Criteria

- [ ] `GET /admin/system-errors?page=1&limit=10` retorna 10 itens + `{ total, page, limit }` corretos para `mjv-admin`.
- [ ] `page=2` retorna o restante (itens 11–14) e `total=14` com o mock atual de 14.
- [ ] Não-`mjv-admin` recebe `403`; params inválidos recebem `422`.
- [ ] O mock do backend está isolado num único arquivo/constante marcado para substituição por Prisma.
- [ ] (P2) A tab `usage` exibe o feed "Erros de sistema" (preview + drawer) alimentado pela rede, sem regressão visual.
