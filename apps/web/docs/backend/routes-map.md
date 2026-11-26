# Mapa de rotas — backend

Derivado do frontend (`new-ux-ui/src/**`), dos mocks e das regras de negócio do `Aira_2.0_MVP_reviewed.md`. Cada rota tem um status:

- ✅ **impl** — já existe em backend consumível (`new-ux-ui/backend/` em `:5802`, ou `aira-personas-back-main/` em `:5801`) e pode ser reusada/estendida.
- 🟨 **partial** — existe em forma próxima, mas precisa de ajuste (escopo, payload, multi-tenant).
- 🆕 **new** — precisa ser criada.

> 🔁 **Nota 2026-04-24:** este mapa é uma **API-spec enxuta** derivada do FE. Para profundidade semântica (ranges de chars, validadores psicométricos, frameworks acadêmicos subjacentes, ordem dos campos nos prompts), ver [`engenharia-reversa-backend.md`](engenharia-reversa-backend.md). Para plano de implementação com stack e fases, ver [`plano-estrategico-backend.md`](plano-estrategico-backend.md) e `plans/*.md`. As rotas aqui marcadas como 🆕 estão decompostas em `plans/01-10` com esforço estimado e critérios de aceite.
>
> **Backend `new-ux-ui/backend/` (`:5802`) já existente e consumido pelo FE via `chat-service.ts`:** rotas `workspaces`, `messages` (SSE), `sources`, `focus`, `creations`, `qualis` (list shallow), `insights`, `jobs`, `templates`, `health`. Marcar essas rotas como ✅ onde aplicável, e 🟨 onde o FE precisa de campos adicionais.

Convenções:

- Prefixo padrão sugerido: `/api/v1/*`. O legacy usa `/api/*` sem versionamento.
- Todas as respostas em JSON, UTF-8. Upload/Download usa multipart/form-data e `application/pdf` respectivamente.
- Erros padronizados: `{ "detail": "mensagem" }` com status HTTP apropriado (`api-client.ts` já trata qualquer 4xx/5xx como `Error(\`Backend {status}: {text}\`)`).
- Multi-tenant: todas as rotas (exceto `/auth/*` e `/health`) assumem `Authorization: Bearer {jwt}` com `tenant_id` derivado do token. Isolamento rígido (RN-A04 do MVP).

---

## 1. Auth (`/auth/*`)

Hoje: `providers/AuthProvider.tsx` usa `MOCK_USER` hard-coded e `login()` só simula latência. Nada toca HTTP.

| # | Método | Rota | Body / Query | Resposta | Status |
|---|---|---|---|---|---|
| 1.1 | POST | `/auth/login` | `{ email, password }` | `{ access_token, user: User, expires_at }` | 🆕 |
| 1.2 | POST | `/auth/sso/callback` | `{ provider, code }` | idem `/login` | 🆕 (MVP: US-002 Should) |
| 1.3 | POST | `/auth/logout` | — | `204` | 🆕 |
| 1.4 | POST | `/auth/forgot-password` | `{ email }` | `204` (não revelar existência) | 🆕 |
| 1.5 | POST | `/auth/reset-password` | `{ token, new_password }` | `204` | 🆕 |
| 1.6 | POST | `/auth/change-password` | `{ current_password, new_password }` | `204` | 🆕 (consumido por `settings/ChangePasswordModal`) |
| 1.7 | GET | `/auth/me` | — | `User` (inclui `role`, `tenant_id`, `avatar_url`) | 🆕 |

**Erros esperados:** 401 credenciais inválidas, 403 conta bloqueada, 429 rate limit, 422 senha fraca.

**Schema `User`** — ver `schemas.md §1`. Deve ser compatível com `src/providers/AuthProvider.tsx:3` (`{ full_name, email, role, avatar_url, avatarInitials }`).

---

## 2. Workspaces (`/workspaces/*`)

Hoje: `workspace-service.ts` persiste em `localStorage("aira_workspaces")` com seed de 6 spaces. Nada toca HTTP. O tipo `Workspace` já tem campos de backend (`focus_quali_id`, `created_at`, `updated_at`).

| # | Método | Rota | Body / Query | Resposta | Status |
|---|---|---|---|---|---|
| 2.1 | GET | `/workspaces` | `?mine=true&kind=space_mjv\|own` (filtros do home) | `Workspace[]` | 🆕 |
| 2.2 | GET | `/workspaces/{id}` | — | `Workspace` | 🆕 |
| 2.3 | POST | `/workspaces` | `CreateWorkspaceInput` | `Workspace` | 🆕 |
| 2.4 | PATCH | `/workspaces/{id}` | `Partial<CreateWorkspaceInput>` (name, challenge, description, icon, color, custom_instructions, artifact_ids, focus_quali_id) | `Workspace` | 🆕 |
| 2.5 | DELETE | `/workspaces/{id}` | — | `204` | 🆕 |
| 2.6 | GET | `/workspaces/{id}/sources` | — | `Source[]` (arquivo anexado ao RAG local) | 🆕 |
| 2.7 | POST | `/workspaces/{id}/sources` | multipart `file` | `Source` (com `ingest_status: "pending"`) | 🆕 |
| 2.8 | GET | `/workspaces/{id}/sources/{sourceId}` | — | `Source` (inclui `ingest_status`, `chunks_count`) | 🆕 |
| 2.9 | DELETE | `/workspaces/{id}/sources/{sourceId}` | — | `204` | 🆕 |
| 2.10 | POST | `/workspaces/{id}/sources/{sourceId}/reingest` | — | `Source` | 🆕 (para retomar falhas de RAG) |

**Regras de negócio relevantes (MVP):**

- `RN-E01/02`: visibilidade por perfil. `GET /workspaces` deve retornar (Space MJV do tenant + espaços próprios do autor). Admin MJV vê cross-tenant filtrando por `tenant_id` (pós-MVP).
- `RN-E03`: todos os campos opcionais; `name` vazio vira `"Sem título"` no backend.
- `RN-E04`: `sources` aceitam múltiplos formatos (PDF + DOC/DOCX + XLS/XLSX/CSV + imagens + MD).
- `RN-E05/06`: o chat contextual (§3) consulta apenas os `sources` deste workspace e responde com `sources_used` apontando para eles.
- `RN-E07`: artefatos "originais" (anexados pelo Admin MJV) ficam bloqueados para User/Admin. Precisa de flag `origin: "mjv_original" | "user_added"` em `Source`.

**Schema `Workspace` / `Source`** — ver `schemas.md §2`.

---

## 3. Chat contextual (workspace)

Hoje: **única área com contrato HTTP concreto no frontend**. `chat-service.ts` aponta para `{backend_url}/workspaces/{id}/messages*`. `api-client.ts` lê `aira_backend_url` do `localStorage` (default `http://localhost:5802/api`).

| # | Método | Rota | Body / Query | Resposta | Status |
|---|---|---|---|---|---|
| 3.1 | GET | `/workspaces/{id}/messages` | `?conversation_id={uuid}` | `Message[]` ordenado por `created_at` | 🆕 (esperado pelo FE) |
| 3.2 | POST | `/workspaces/{id}/messages/stream` | `{ conversation_id, content, mode_preference?: "auto"\|"sources"\|"ignore" }` | `text/event-stream` | 🆕 (esperado pelo FE) |
| 3.3 | DELETE | `/workspaces/{id}/messages` | `?conversation_id={uuid}` | `204` | 🆕 (hoje `clearHistory()` é no-op; decidir se vira rota real) |

**Formato SSE** (o parser em `chat-service.ts:92-126` exige exatamente isto):

```
event: meta
data: { "user": <Message>, "sources_used": <SourceUsed[]> }

event: chunk
data: { "text": "pedaço da resposta" }

event: chunk
data: { "text": "mais um pedaço" }

event: done
data: <Message do assistant completa>
```

- `event: meta` **primeiro** — o FE grava a mensagem do usuário e as fontes utilizadas.
- `event: chunk` — múltiplos, com texto incremental para streaming.
- `event: done` — último, com a mensagem final do assistant (inclui `resolved_mode`, `sources_used`, `created_at`, `id`).
- Campos extras são ignorados pelo parser; JSON malformado é descartado sem quebrar o stream.

**`mode_preference`**: `"auto"` (default: decide se usa fontes), `"sources"` (força RAG), `"ignore"` (ignora RAG, só LLM — útil para prompts genéricos). Retorno em `resolved_mode` informa o que foi usado.

**`SourceUsed`** — ver `schemas.md §3`.

---

## 4. Chat global (Home / `/chat`)

Hoje: a view `HomeView` / `ChatView` consome mocks. Não existe endpoint sendo chamado.

| # | Método | Rota | Body / Query | Resposta | Status |
|---|---|---|---|---|---|
| 4.1 | POST | `/chat/global/stream` | `{ conversation_id, content }` | SSE (idem §3) | 🆕 |
| 4.2 | GET | `/chat/global/messages` | `?conversation_id={uuid}` | `Message[]` | 🆕 |

Mesmo contrato SSE do §3. Diferença: o backend deve consultar **todos** os workspaces visíveis ao usuário (RN-C01, RN-C02); `sources_used.ref_id` aponta para o documento dentro do workspace e carrega também o `workspace_id` implicitamente no `kind` ou em campo extra.

---

## 5. Grupos de personas (`/persona-groups/*`, `/personas/*`)

Hoje: `MOCK_PERSONA_GROUPS` em `mocks/persona-groups-mock-data.ts`, `MOCK_USERS` em `mocks/users-mock-data.ts`. O backend legacy (`aira-personas-back-main`) gera personas mas **não tem o conceito de grupo** — cada persona é salva flat no SQLite.

| # | Método | Rota | Body / Query | Resposta | Status |
|---|---|---|---|---|---|
| 5.1 | GET | `/persona-groups` | — | `PersonaGroup[]` (sem personas embutidas, só metadata + `persona_ids`) | 🆕 |
| 5.2 | GET | `/persona-groups/{id}` | — | `PersonaGroup` completo (com `briefing`, `attributes`, `tags`, `persona_ids`) | 🆕 |
| 5.3 | POST | `/persona-groups` | `{ label, description, participantes, briefing?, attributes?, tags? }` | `{ group_id, job_id, status: "processing" }` | 🆕 (usa `POST /personas/gerar` do legacy por baixo, estender com contexto de grupo) |
| 5.4 | GET | `/persona-groups/{id}/progress` | — | `{ phase: "attributes"\|"processing"\|"personas", progress: 0-1, eta_seconds? }` | 🆕 (SSE também é aceitável) |
| 5.5 | PATCH | `/persona-groups/{id}` | `Partial<PersonaGroup>` | `PersonaGroup` | 🆕 |
| 5.6 | DELETE | `/persona-groups/{id}` | — | `204` (remove grupo + personas) | 🆕 |
| 5.7 | POST | `/persona-groups/{id}/personas` | — (reabre wizard) | `{ job_id }` | 🆕 (adicionar mais personas, até 20 total — RN-P02) |
| 5.8 | POST | `/persona-groups/import` | multipart `file` (CSV/XLSX/JSON) | `{ group_id, personas: PersonaProfile[] }` | 🟨 (existe `POST /personas/interpretar-pesquisa` no legacy; estender) |
| 5.9 | GET | `/personas/{id}` | — | `PersonaProfile` completo | 🟨 (legacy `GET /personas/{id}` existe; schema precisa expandir — ver `schemas.md §5`) |
| 5.10 | PATCH | `/personas/{id}` | `Partial<PersonaProfile>` | `PersonaProfile` | 🆕 (legacy só salva/deleta, não edita) |
| 5.11 | DELETE | `/personas/{id}` | — | `204` | ✅ (legacy já tem) |
| 5.12 | POST | `/personas/{id}/move` | `{ target_group_id }` | `PersonaProfile` | 🆕 (drag-and-drop entre grupos em `/personas/selecao`) |

**Rotas legacy que viram obsoletas com a migração** (decisão em [`plano-estrategico-backend.md §10 (§3)`](plano-estrategico-backend.md)):

- `GET /api/personas` (flat) → substituído por `GET /persona-groups` + `GET /persona-groups/{id}`.
- `POST /api/personas/gerar-preview`, `POST /api/personas/confirmar-preview`, `GET/PUT/DELETE /api/personas/preview[/{id}]` → o fluxo de preview foi integrado ao wizard `/personas/briefing` (BriefingStep + AttributesStep); não há UI consumindo esses endpoints. Manter enquanto o sunset não está marcado.

**Prompts de geração:** [`prompts.md`](prompts.md) descreve o pipeline de 5 camadas (`1 + 5·N` chamadas LLM). Deve ser replicado ou reescrito ao migrar para o backend novo, incorporando `objetivo`/`contexto_de_produto` ao contexto dos 5 prompts (gap listado em [`archive/backend-review.md`](archive/backend-review.md)).

---

## 6. Pesquisa qualitativa (`/quali-research/*`, `/quali/templates`)

Hoje: `MOCK_RESULTADOS` variados (`entrevista-*-mock-data.ts`), `MOCK_BLOCKS_BY_GROUP`, `seedGroupQuestionnaire()` em `mocks/seed-group-questionnaire.ts`. Wizard completo em `/quali/setup` → `/quali/forms` → `/quali/research` sem tocar HTTP.

| # | Método | Rota | Body / Query | Resposta | Status |
|---|---|---|---|---|---|
| 6.1 | GET | `/quali/templates` | — | `Template[]` (5 templates MVP + `"outros"`) | 🆕 |
| 6.2 | POST | `/quali/templates/{id}/seed` | `{ group_label, objetivo }` | `QuestionnaireBlock[]` (blocos + perguntas semeados) | 🆕 (substitui `seedGroupQuestionnaire` no FE quando integrado) |
| 6.3 | GET | `/quali-research` | — | `QualiSummary[]` (id, name, created_at, group_id, status) | 🆕 |
| 6.4 | GET | `/quali-research/{id}` | — | `EntrevistaResultado` completo | 🟨 (legacy tem `GET /entrevistas/{id}/resultados`; estender schema para `sintese_geral`, `blocos[].citacoes`, `sintese_perguntas`) |
| 6.5 | POST | `/quali-research` | `{ name?, group_id, persona_ids[], template, group_objectives: [{group_id, objetivo}], questionnaire_blocks?: QuestionnaireBlock[] }` | `{ quali_id, job_id, status: "processing" }` | 🟨 (legacy `POST /entrevistas/iniciar` é multipart com `arquivo`; novo aceita JSON com template/blocos em vez de arquivo) |
| 6.6 | GET | `/quali-research/{id}/progress` | — | `{ progress: 0-1, phase: "executing"\|"synthesizing_questions"\|"synthesizing_blocks"\|"synthesizing_general"\|"done" }` | 🟨 (legacy `GET /entrevistas/{id}/progresso`) |
| 6.7 | POST | `/quali-research/{id}/resynthesize` | — | `{ job_id }` | 🆕 (legacy `POST /entrevistas/{id}/sintetizar` só sintetiza; essa rota re-executa com `sintese_geral`) |
| 6.8 | GET | `/quali-research/{id}/pdf` | `?scope=full\|sample\|respostas` | `application/pdf` | 🟨 (legacy `GET /entrevistas/{id}/pdf` só full; estender com `scope`, RN-Q07) |
| 6.9 | DELETE | `/quali-research/{id}` | — | `204` | ✅ (legacy `DELETE /entrevistas/{id}`) |
| 6.10 | POST | `/quali-research/{id}/attach-to-workspace` | `{ workspace_id? \| new_workspace: CreateWorkspaceInput }` | `{ workspace_id, artifact_id }` | 🆕 (RN-Q08, "Enviar a um espaço") |

**Regras de negócio (MVP):**

- RN-Q01: single-select de grupo no step Personas. A arquitetura (`GroupObjective[]`, `preSelectedGroupIds`) já suporta N grupos — o payload já aceita array, só o FE restringe a 1.
- RN-Q04 vs RN-Q04b: se `template != "outros"`, o backend pode ignorar `questionnaire_blocks` no body e derivar via `POST /quali/templates/{id}/seed`. Se `template == "outros"`, `questionnaire_blocks` é **obrigatório** (FE já envia os blocos autorais).
- RN-Q06: retorno deve ter os 3 eixos exigidos pelas abas:
  - `sintese_geral` (onepage),
  - `blocos[]` com `citacoes[]` (síntese por bloco com verbatins),
  - `sintese_perguntas[]` (síntese por pergunta),
  - `personas[].respostas[]` (transcrições).

---

## 7. Library (`/library/*`)

Hoje: mock em `mocks/library-mock-data.ts`. O schema `LibraryFile` (`features/library/types.ts`) já é compatível com Supabase (owner_id, parent_id, storage_path, thumbnail_url, is_deleted, metadata).

| # | Método | Rota | Body / Query | Resposta | Status |
|---|---|---|---|---|---|
| 7.1 | GET | `/library` | `?parent_id={uuid\|null}` | `LibraryFile[]` (filtra `is_deleted=false`) | 🆕 |
| 7.2 | POST | `/library` | multipart `file`, `parent_id?` | `LibraryFile` | 🆕 |
| 7.3 | POST | `/library/folder` | `{ name, parent_id? }` | `LibraryFile` (`type: "folder"`) | 🆕 |
| 7.4 | PATCH | `/library/{id}` | `{ name?, parent_id? }` | `LibraryFile` (rename + move) | 🆕 |
| 7.5 | DELETE | `/library/{id}` | — | `204` (soft delete: seta `is_deleted=true`) | 🆕 |
| 7.6 | GET | `/library/{id}/download` | — | stream do `storage_path` | 🆕 |

---

## 8. Members e tenant (`/members/*`, `/tenant/*`)

Hoje: `MOCK_MEMBERS` em `mocks/settings-mock-data.ts`. Slots hard-coded em `features/settings/components/MembersTab.tsx:13-14` (`MAX_ADMIN_SLOTS = 3`, `MAX_USER_SLOTS = 7`).

| # | Método | Rota | Body / Query | Resposta | Status |
|---|---|---|---|---|---|
| 8.1 | GET | `/members` | — | `Member[]` (só do tenant do caller) | 🆕 |
| 8.2 | POST | `/members/invite` | `{ email, role: "admin"\|"member" }` | `{ invite_id, status: "sent" }` | 🆕 (RN-A03, valida slots) |
| 8.3 | PATCH | `/members/{id}` | `{ role: "admin"\|"member" }` | `Member` | 🆕 (RN-A03, não pode ultrapassar `admin_max`) |
| 8.4 | DELETE | `/members/{id}` | — | `204` | 🆕 |
| 8.5 | POST | `/members/invites/{token}/accept` | `{ password, full_name }` | `{ access_token, user }` | 🆕 |
| 8.6 | GET | `/tenant/slots` | — | `{ admin_used, admin_max, user_used, user_max }` | 🆕 (substitui hard-code) |
| 8.7 | GET | `/tenant/usage` | — | `{ total_studies, total_personas, total_hours }` | 🆕 (alimenta `UsageTab`) |
| 8.8 | GET | `/tenant/executions` | — | `Execution[]` | 🆕 (alimenta `UsageTab`, histórico de execuções de pesquisa) |

**Regra de slot:** `POST /members/invite` e `PATCH /members/{id}` devem retornar **422** se excederem `admin_max`/`user_max` do plano, com `{ detail: "Sem slots de admin disponíveis (3/3)." }` — frontend já exibe `toast.error` com `err.message`.

---

## 9. Settings (perfil e modelos) (`/settings/*`)

| # | Método | Rota | Body / Query | Resposta | Status |
|---|---|---|---|---|---|
| 9.1 | GET | `/settings/profile` | — | `User` (perfil editável: full_name, avatar_url) | 🆕 |
| 9.2 | PATCH | `/settings/profile` | `{ full_name?, avatar_url? }` | `User` | 🆕 |
| 9.3 | POST | `/settings/profile/avatar` | multipart `file` | `{ avatar_url }` | 🆕 |
| 9.4 | GET | `/settings/models` | — | `AIModel[]` | 🟨 (legacy `/api/settings` faz um único `{api_key, model, base_url}`; novo precisa lista) |
| 9.5 | POST | `/settings/models` | `{ provider, name, api_key, base_url, max_tokens, enabled }` | `AIModel` | 🆕 |
| 9.6 | PATCH | `/settings/models/{id}` | `Partial<AIModel>` | `AIModel` | 🆕 |
| 9.7 | DELETE | `/settings/models/{id}` | — | `204` | 🆕 |
| 9.8 | POST | `/settings/models/{id}/test` | — | `{ ok: true }` ou `{ ok: false, detail }` | 🆕 (teste de conexão — `error-feedback-audit.md §9`) |

---

## 10. Health (`/health`)

| # | Método | Rota | Resposta | Status |
|---|---|---|---|---|
| 10.1 | GET | `/health` | `{ status: "ok", message }` | ✅ (legacy) |
| 10.2 | GET | `/ready` | idem, mas checa DB + storage + LLM provider | 🆕 |

---

## 11. Resumo por feature

| Feature | Implementadas (reusáveis) | A estender | A criar |
|---|---|---|---|
| Auth | — | — | 7 (login, sso, logout, forgot/reset, change-pw, me) |
| Workspaces + RAG | — | — | 10 (CRUD + sources) |
| Chat contextual | — | — | 3 (SSE + GET + DELETE) |
| Chat global | — | — | 2 |
| Persona groups | `DELETE /personas/{id}`, `GET /personas/{id}` (schema limitado) | Prompt pipeline, import | 11 (groups CRUD + patch persona + move + progress) |
| Quali research | `DELETE /entrevistas/{id}` | `POST /iniciar` (aceitar JSON com blocos), `GET /resultados` (schema), `GET /pdf` (scope), `GET /progresso` | 4 (templates, seed, resynthesize, attach-to-workspace) |
| Library | — | — | 6 |
| Members / Tenant | — | — | 8 (members CRUD + invite + slots/usage/executions) |
| Settings | `GET/POST /settings` (global, legacy) | — | 7 (profile CRUD + models CRUD + test) |
| Health | `GET /health` | — | 1 (`/ready`) |

**Total:** 1 rota ✅ reusável "tal como", 6 rotas 🟨 para estender, 54 rotas 🆕 novas. O backend-alvo é **claramente novo**, não uma evolução do legacy.

---

## 12. Rotas legacy que o frontend **não consome**

As rotas abaixo existem em `aira-personas-back-main/routes/*.py` mas nenhuma delas é chamada por `new-ux-ui/src/**`:

- `GET/POST /api/settings` (settings antigas do Ollama/provider único)
- `GET /api/perguntas`
- `POST /api/personas/gerar` (SSE) — será reaproveitado como motor interno do `POST /persona-groups`
- `POST /api/personas/gerar-preview`, `POST /api/personas/confirmar-preview`, `GET/PUT/DELETE /api/personas/preview[/{id}]`
- `POST /api/personas/interpretar-pesquisa`
- `POST /api/processar/arquivo`, `POST /api/processar/respostas`
- `POST /api/entrevistas/iniciar`, `GET /api/entrevistas[/{id}/...]`, `POST /api/entrevistas/{id}/sintetizar`

**Decisão pendente** sobre sunset/reaproveitamento: [`plano-estrategico-backend.md §10 (§3)`](plano-estrategico-backend.md).
