# Fluxos ponta-a-ponta — backend

Cinco fluxos críticos do MVP documentados em sequência (FE → HTTP → backend → resposta → FE). Cada fluxo referencia as rotas do `routes-map.md` e os schemas do `schemas.md`.

> 🔁 **Nota 2026-04-24:** o §2 (chat contextual) é o **único fluxo com integração real em produção** — `new-ux-ui/backend/` (`:5802`) já tem `POST /workspaces/{id}/messages/stream` funcional. Os demais fluxos (§1 espaço+upload+RAG, §3 personas, §4 quali, §5 members) operam em mocks no FE e dependem de implementação conforme `plans/01-10`. Para implementação detalhada de cada pipeline, ver os planos correspondentes.

---

## 1. Criar espaço + upload de fontes + RAG local

**Telas:** `WorkspacesView` → `CreateWorkspaceModal` → `WorkspaceView` → `KnowledgePanel`.

**Regras:** RN-E01 a RN-E07 (MVP).

| # | Passo | Frontend | HTTP | Backend |
|---|---|---|---|---|
| 1 | Clica "Criar espaço" | `WorkspacesView` abre `CreateWorkspaceModal` | — | — |
| 2 | Preenche nome (opcional), challenge, description, icon, color, custom_instructions | `CreateWorkspaceModal` grava local | — | — |
| 3 | Clica "Criar" | `workspaceService.createWorkspace(input)` | `POST /workspaces` com `CreateWorkspaceInput`; `scope` default `"own"` (Admin MJV pode enviar `"space_mjv"` + `mjv_variant`) | Cria linha em `workspaces`, valida slots de visibilidade por role, retorna `Workspace` |
| 4 | Modal fecha, navega para `/workspaces/{id}` | `WorkspaceView` monta, chama `getWorkspaceWithArtifacts(id)` | `GET /workspaces/{id}`; `GET /workspaces/{id}/sources` | Retorna workspace + sources (lista vazia na primeira vez) |
| 5 | Abre `KnowledgePanel`, arrasta PDF | `use-knowledge-uploads` cria upload row (status `pending`) | `POST /workspaces/{id}/sources` multipart | Backend: (a) grava binário no storage, (b) cria `Source` com `ingest_status: "pending"`, (c) enfileira job de ingestão, (d) responde `Source` |
| 6 | UI mostra barra de progresso por arquivo (error-feedback-audit §6) | `UploadRowsList` renderiza `ingest_status` | `GET /workspaces/{id}/sources/{sourceId}` (polling de 2s) ou SSE `/workspaces/{id}/sources/events` (preferido) | Retorna status: `pending` → `indexed` ou `failed` com `ingest_error` |
| 7 | Ingestão: chunk + embedding + grava vetores | — | — | Job: extrai texto (PDF/DOC/…), particiona em chunks, gera embeddings (provider definido em [`plano-estrategico-backend.md §10 (§1)`](plano-estrategico-backend.md)), grava em `source_chunks(workspace_id, source_id, chunk_index, content, embedding)` e atualiza `ingest_status` |
| 8 | Usuário vê lista atualizada | `SourceProjectGroup` re-renderiza | (o último `GET` do passo 6 devolve `indexed`) | — |
| 9 | Falha de ingestão | Toast `retry` (componente `useMutation`) | `POST /workspaces/{id}/sources/{sourceId}/reingest` | Enfileira de novo; responde `Source` |

**Notas:**

- O FE aceita tipos variados (PDF, DOC/DOCX, XLS/XLSX/CSV, imagens, MD) — RN-E04. Backend deve suportar pelo menos PDF no MVP e retornar `415` em formatos fora do conjunto aceito.
- `rag_status` do workspace é derivado: `empty` se `sources=[]`, `has_sources` se há pelo menos 1 indexado, `has_artifacts` se há artefatos sintetizados (resultados de quali anexados, etc.).
- Artefatos "originais" do Space MJV carregam `origin: "mjv_original"` e **não podem ser removidos** por customer-* (RN-E07). O backend deve validar isso em `DELETE /workspaces/{id}/sources/{sourceId}` e retornar `403` quando `role != "mjv-admin"` e `origin == "mjv_original"`.

---

## 2. Chat contextual do espaço com citações clicáveis

**Tela:** `WorkspaceView` → `ChatView` (dentro do workspace).

**Regras:** RN-E05, RN-E06. 🔁 Esta é **a única área com integração HTTP real em produção** — `chat-service.ts` aponta para `http://localhost:5802/api`, e o backend `new-ux-ui/backend/` já implementa `POST /workspaces/{id}/messages/stream` + `GET /workspaces/{id}/messages` + RAG canal A/B em `retrieval_service.py`. Ver `engenharia-reversa-backend.md §2.2` para detalhes do serviço existente.

```
User abre workspace
  │
  ├─▶ GET /workspaces/{id}/messages?conversation_id=XXX
  │      (chat-service.getChatHistory)
  │      └─▶ Message[] renderizado no histórico
  │
  User digita e envia pergunta
  │
  └─▶ POST /workspaces/{id}/messages/stream (SSE)
         body: { conversation_id, content, mode_preference }
         │
         ├─▶ event: meta
         │     data: { user: <Message>, sources_used: SourceUsed[] }
         │     FE: grava a mensagem do usuário + fontes a serem citadas
         │
         ├─▶ event: chunk (N vezes)
         │     data: { text: "pedaço" }
         │     FE: concatena em bolha de assistant
         │
         └─▶ event: done
               data: <Message final>  (com resolved_mode, id, created_at)
               FE: substitui bolha in-flight pela mensagem final
```

**Passo a passo detalhado:**

| # | Passo | Frontend | HTTP | Backend |
|---|---|---|---|---|
| 1 | Abre workspace | `use-workspace` + `use-chat` | `GET /workspaces/{id}/messages?conversation_id={uuid}` | Busca mensagens do tenant+workspace+conversation (índice composto) |
| 2 | Usuário digita e envia | `use-chat.sendMessage` | `POST /workspaces/{id}/messages/stream` | (a) Valida permissão de leitura do workspace; (b) cria `Message(user)` com `id` permanente; (c) decide `resolved_mode`: se `mode_preference == "ignore"` pula RAG; senão faz retrieval; (d) retorna `event: meta` |
| 3 | Backend faz RAG | — | (stream) | (a) Gera embedding da pergunta; (b) consulta top-K chunks em `source_chunks WHERE workspace_id=?`; (c) monta `sources_used` com `ref_id`, `kind`, `name`, `origin`; (d) emite `event: meta` |
| 4 | Backend chama LLM | — | (stream) | (a) Monta prompt: system + `custom_instructions` do workspace + chunks recuperados + histórico recente; (b) chama LLM em modo streaming; (c) emite `event: chunk` para cada token/bloco |
| 5 | Backend finaliza | — | (stream) | (a) Persiste `Message(assistant)` com `sources_used`, `resolved_mode`, `mode_preference`; (b) emite `event: done` com a mensagem completa; (c) fecha stream |
| 6 | FE renderiza citações clicáveis | `ChatBubble` + `SourceChip` | — | — |
| 7 | Usuário clica em uma fonte | `SourceItem.onClick` abre `ArtifactViewerModal` | `GET /workspaces/{id}/sources/{ref_id}` (ou `/download`) | Retorna metadados / stream do PDF |

**Erros esperados e tratamento:**

- `401` expirado → FE deslogou (AuthProvider deve ter refresh token ou redirect para `/login`).
- `429` rate limit → backend responde antes de iniciar o stream; FE exibe toast com retry.
- Erro durante o stream → backend pode emitir `event: error data: {detail: "..."}`. Hoje o parser do FE **não trata** esse evento; ele só pararia ao término da leitura. Recomenda-se que o backend envie `event: done` com `content` vazio e `resolved_mode: "ignore"` + um `sources_used[]` vazio para encerrar graciosamente, ou, alternativamente, que o FE seja estendido para reconhecer `event: error` (item a marcar como pendente).
- Cancelamento: FE pode enviar `signal` via `AbortSignal` (`chat-service.ts:68`). Backend deve reconhecer client disconnect e parar a chamada ao LLM (economizar custo).

**Fallback Ollama:** `sendMessageOllama` (`chat-service.ts:134`) hoje bate em `{config.url}/api/generate` (Ollama local) quando o backend 5802 está indisponível. Esse caminho **não passa** por `/workspaces/{id}/...`. É uma válvula de escape para DEV — o backend novo deve simplesmente garantir disponibilidade para que esse fallback nunca dispare em produção.

---

## 3. Geração de personas sintéticas

**Telas:** `HomePersonasView` (`/personas`) → `CreateSntyUserModal` → `ReviewView` (`/personas/briefing`) → `UsersView` (`/personas/selecao`).

**Fases:** `attributes` → `processing` → `personas` (ReviewContext `ProjectPhase`).

| # | Passo | Frontend | HTTP | Backend |
|---|---|---|---|---|
| 1 | Home de personas | `HomePersonasView` | `GET /persona-groups` | Lista `PersonaGroup[]` do tenant + owner_id (MVP não tem cross-tenant) |
| 2 | Clica "Criar novo grupo" | `CreateSntyUserModal` abre (2 passos) | — | — |
| 3 | Preenche Nome, Perfil (textarea), slider 12–20, contexto de produto (texto livre opcional) | Modal guarda local | — | — |
| 4 | Clica "Concluir" | `navigate("/personas/briefing", { state: { descricao, objetivos, name } })` | — | — |
| 5 | `/personas/briefing` — step Briefing | `BriefingStep` consolida dados do ReviewContext | — | — |
| 6 | Avança para step Atributos | `AttributesStep` monta | `POST /persona-groups` com `{ label, description, participantes, briefing, tags? }` | Cria `PersonaGroup` com `status: "processing"`, enfileira job e retorna `{ group_id, job_id }` |
| 7 | Backend gera atributos primeiro | — | (job async) | Call 0: extrai `attributes` do briefing/objetivo (lista estruturada de `AttributeChip[]`, categoria `demographic`/`contextual`/`behavioral`). Grava em `persona_groups.attributes` |
| 8 | FE acompanha progresso | `use-persona-group-progress` | `GET /persona-groups/{id}/progress` (polling 1s **ou** SSE preferido) | `{ phase: "attributes", progress: 0.3 }` → `{ phase: "processing", progress: 0.6 }` → `{ phase: "personas", progress: 1.0 }` |
| 9 | Usuário edita atributos | `AttributeTable` + `AttributeAddPopover` | `PATCH /persona-groups/{id}` body `{ attributes }` | Atualiza `persona_groups.attributes`. Não dispara nova geração. |
| 10 | Clica "Gerar personas" | `AttributesStep` → `startProcessing(onComplete)` do ReviewContext (progresso visual local 3s) | (não dispara nova rota; passo 6 já fez a criação) | — |
| 11 | Backend executa pipeline (por persona) | — | (job async) | Para cada persona (N = `participantes`): executa 5 camadas de `camada_psicografica.py`, resultando em `PersonaProfile` completo. Total: `1 + 5·N` chamadas LLM (`docs/backend/prompts.md`). `objetivo` e `description` do grupo são injetados em **todos** os prompts (gap apontado em [`archive/backend-review.md`](archive/backend-review.md)). |
| 12 | Backend grava personas | — | — | Insere `Persona` com `cluster_id = group_id`, preenche `persona_ids` do grupo, atualiza `updated_at` |
| 13 | FE detecta `phase: "personas"` | `use-persona-group-progress` | `GET /persona-groups/{id}` (re-fetch) | Retorna grupo com `persona_ids` populados |
| 14 | Navega para `/personas/selecao` | `UsersView` monta | `GET /personas?group_id={id}` | `PersonaProfile[]` |
| 15 | Usuário edita persona individual | `UsersView` modal de edição | `PATCH /personas/{id}` | Atualiza JSON |
| 16 | Drag-and-drop entre grupos | `UsersView.handleDrop` | `POST /personas/{id}/move` `{ target_group_id }` | Atualiza FK + re-calcula `persona_ids` dos dois grupos |
| 17 | Exclui persona | `AlertDialog` de confirmação | `DELETE /personas/{id}` | Remove + atualiza grupo |

**Regras de negócio:** RN-P01 (default 12, max 20), RN-P02 (máx 20 no grupo), RN-P03 (1 grupo por fluxo), RN-P04 (atributos extraídos + editáveis), RN-P05 (persona tem 5 camadas), RN-P08 (contexto via texto livre, sem upload).

**Timeout e retry:** geração pode levar **até 60s** (critério MVP). Se LLM falhar, o backend deve marcar `persona_groups.status = "failed"` com `error_detail` e o FE mostra toast + botão "Tentar novamente" (`POST /persona-groups/{id}/retry`, rota adicional sugerida).

---

## 4. Pesquisa quali (templates prontos e "Outros")

**Telas:** `HomeQualiView` (`/quali`) → `QualiResearchView` (`/quali/setup` — 3 steps) → `QualiFormsView` (`/quali/forms`) → `ResearchView` (`/quali/research`).

**Fases:** `personas` → `audience` (após definir objetivos) → `interviews` (após execução).

**Regras:** RN-Q01 a RN-Q10.

### 4a. Caminho de templates prontos

| # | Passo | Frontend | HTTP | Backend |
|---|---|---|---|---|
| 1 | `/quali` home | `HomeQualiView` | `GET /quali-research` | Lista `QualiSummary[]` (id, name, created_at, group_id, status) |
| 2 | Clica "Rodar pesquisa" | navegate `/quali/setup` — step `personas` | `GET /persona-groups` | Para popular seleção |
| 3 | Step **Personas**: seleciona 1 grupo (single-select MVP, RN-Q01) | `QualiResearchView` avança para step `template` | — | — |
| 4 | Step **Template**: escolhe 1 de 5 | `setReview({ template })` | `GET /quali/templates` (cache) | Retorna `Template[]` (MVP fechado) |
| 5 | Step **Objetivos**: preenche `objetivo` (campo livre) | `setReview({ groupObjectives: [{groupId, nome, objetivo}] })` | — | — |
| 6 | Clica "Criar questionário" | `setReview({ phase: "audience" })`, `navigate("/quali/forms")` | `POST /quali/templates/{id}/seed` body `{ group_label, objetivo }` | Gera `QuestionnaireBlock[]` (título + perguntas) adequado ao template. |
| 7 | `/quali/forms` | `QualiFormsView` + `useEnsureGroupQuestionnaire` | (a rota 6 já devolveu os blocos; FE guarda em `review.questionnaireBlocks`) | — |
| 8 | Usuário edita blocos/perguntas | Editor local | — | — |
| 9 | Clica "Executar pesquisa" | — | `POST /quali-research` body `{ name, group_id, persona_ids, template, group_objectives, questionnaire_blocks }` | Cria `QualiResearch` com `status: "processing"`, enfileira job, retorna `{ quali_id, job_id }` |
| 10 | Backend executa | — | (job async) | (a) Para cada persona em `persona_ids`, gera respostas a todas as perguntas (prompt por persona × bloco). (b) Síntese por pergunta (`sintese_perguntas`). (c) Síntese por bloco com seleção de verbatins (`blocos[].citacoes`). (d) Síntese geral (`sintese_geral`) — última etapa, depende das de bloco (ver [`plans/04-interview-synthesis-pipeline.md §Step 4`](plans/04-interview-synthesis-pipeline.md)). |
| 11 | FE acompanha | `use-quali-progress` | `GET /quali-research/{id}/progress` | `{ phase: "executing" \| "synthesizing_questions" \| "synthesizing_blocks" \| "synthesizing_general" \| "done", progress: 0–1 }` |
| 12 | Completa | `setReview({ phase: "interviews" })`, `navigate("/quali/research")` | `GET /quali-research/{id}` | `EntrevistaResultado` completo |
| 13 | Aba Síntese | `ResearchView` tab `sintese` | — | Renderiza `sintese_geral` (onepage) + `blocos[]` (accordion) + `sintese_perguntas[]` (accordion secundário) |
| 14 | Aba Dados da amostra | tab `dashboard` | — | Usa `personas[].info` + atributos do grupo para gerar charts |
| 15 | Aba Respostas individuais | tab `respostas` | — | `personas[].respostas` |
| 16 | Baixa PDF | `ResearchHeaderActions` | `GET /quali-research/{id}/pdf?scope=full\|sample\|respostas` | Stream `application/pdf` |
| 17 | Envia para espaço | `SendToWorkspaceModal` | `POST /quali-research/{id}/attach-to-workspace` body `{ workspace_id }` ou `{ new_workspace: CreateWorkspaceInput }` | Cria artefato no workspace (gera `Source` com `kind: "quali"`), devolve `{ workspace_id, artifact_id }` |

### 4b. Caminho "Outros"

Diferença sobre o 4a:

- **Passo 5** (step Objetivos): FE exibe **campo Objetivo + editor de blocos/perguntas inline** (`QuestionnaireTabContent`). `setReview({ questionnaireBlocks })` já é chamado antes do próximo step (RN-Q04b).
- **Passo 6:** FE **não** chama `POST /quali/templates/{id}/seed`. Em vez disso, `setReview({ phase: "audience" })` e navega para `/quali/forms` com blocos já preenchidos.
- **Passo 7:** `useEnsureGroupQuestionnaire` detecta que `questionnaireBlocks` não está vazio e preserva (RN-Q05).
- **Passo 9:** FE envia `questionnaire_blocks` autorais no body de `POST /quali-research` (obrigatório neste caminho).
- **Passo 10 em diante:** idêntico ao 4a.

**Invariantes do backend:**

- Quando `template == "outros"`, `questionnaire_blocks` é obrigatório e deve ter ao menos 1 bloco com ao menos 1 pergunta.
- Quando `template != "outros"`, `questionnaire_blocks` é opcional (backend pode regenerar via seed); se enviado, backend prefere o payload.

---

## 5. Convite de membro + slots

**Tela:** `SettingsView` → aba `Membros` → `MembersTab` → `InviteMemberDialog`.

**Regras:** RN-A03, RN-A05. Slots: `MAX_ADMIN_SLOTS = 3`, `MAX_USER_SLOTS = 7` (`MembersTab.tsx:13-14`) — MVP hard-coded, mas backend deve fornecer via `GET /tenant/slots`.

| # | Passo | Frontend | HTTP | Backend |
|---|---|---|---|---|
| 1 | Abre `/settings` aba `Membros` | `MembersTab` | `GET /members` + `GET /tenant/slots` | Lista membros do tenant + slots consumidos/máximos |
| 2 | Exibe contadores `Crown 2/3` e `User 3/7` | `MembersTab` renderiza contadores | — | — |
| 3 | Clica "Convidar" | `InviteMemberDialog` abre | — | — |
| 4 | Digita email + seleciona role (`admin` ou `member`) | Validação local de regex de email + checa se role tem slot disponível | — | — |
| 5 | Clica "Enviar convite" | `invite.mutate({ e, r })` via `useMutation` | `POST /members/invite` body `{ email, role }` | (a) Valida tenant_id do caller = admin; (b) valida slots: se `role=="admin"` e `admin_used >= admin_max`, responde `422 {detail: "Sem slots de admin disponíveis (3/3)."}`; idem para `member`; (c) se ok, cria `Invite(token)`, envia email com link `/invite/{token}/accept`, responde `{invite_id, status: "sent"}` |
| 6 | FE mostra toast sucesso (`COPY.success.invited`) | — | — | — |
| 7 | Convidado abre link | Página `/invite/{token}/accept` (nova tela no FE) | `GET /invite/{token}` (opcional, valida token antes do form) | Retorna `{email, role, tenant_name}` |
| 8 | Convidado preenche nome + senha | — | `POST /members/invites/{token}/accept` body `{ password, full_name }` | (a) Cria `User` no tenant; (b) incrementa slot correspondente; (c) responde `{access_token, user}` |
| 9 | Caller (admin) altera role de membro | `MembersTab.handleToggleRole(id)` | `PATCH /members/{id}` body `{ role }` | Valida slot de destino. Se "promover member → admin" e `admin_used >= admin_max`, responde `422`. Se ok, atualiza e retorna `Member`. |
| 10 | Caller remove membro | `MembersTab.handleRemove(id)` | `DELETE /members/{id}` | Valida: caller é admin; caller não pode remover a si mesmo (FE já bloqueia); decrementa slot |

**Erros importantes:**

- `422 Sem slots de admin disponíveis (3/3).` — FE já exibe `err.message` em toast (`useMutation` padrão). Mensagem em PT-BR (UX writing do produto).
- `409 Membro já existe.` — se email já é `User` ou `Invite` pendente no mesmo tenant.
- `403 Somente admins podem convidar.` — se caller não tem `role="admin"`.
- `410 Convite expirado.` — em `POST /members/invites/{token}/accept` se `expires_at < now`.

**Recomendação de TTL do invite:** 7 dias. `GET /invite/{token}` devolve 410 após expiração. Admin pode reenviar via `POST /members/invite` com o mesmo email (gera novo token e invalida anteriores).

**Pós-MVP 1.0:** Admin MJV (cross-tenant). Ver RN-A04 — exceção para Admin MJV que enxerga todos os tenants com filtro. Não incluso nos passos acima.

---

## 6. Estado real vs. fluxo descrito

Resumo do que está *ao vivo* versus o que depende do backend novo:

| Fluxo | Hoje no FE | Requer backend |
|---|---|---|
| §1 Espaço + RAG | localStorage `aira_workspaces`; upload apenas visual | Tudo (CRUD + sources + indexação) |
| §2 Chat contextual | 🔁 **Integração viva** com `new-ux-ui/backend/` em `:5802` (SSE + RAG canal A/B implementados) | Estender para citação clicável (RN-E06) e chat global cross-space (RN-C01/02); ver `integracao-backend-mvp-criticos.md` |
| §3 Personas | Wizard + mocks; `ReviewContext` persiste em `sessionStorage` | Grupos, pipeline de geração (reusa `camada_psicografica` do legacy) |
| §4 Quali | Wizard + mocks (`MOCK_RESULTADOS`); `useEnsureGroupQuestionnaire` semeia blocos localmente | Tudo (templates, seed, execução, síntese, PDF, attach-to-workspace) |
| §5 Convite | `MembersTab` muta lista local, abre `InviteMemberDialog`, sem rede | Tudo (members + slots + invites) |

🔁 **Reconciliação 2026-04-24:** o backend `new-ux-ui/backend/` já cobre ~15% do escopo (chat+RAG+metadados shallow). O restante (~85%) está detalhado em `plans/01-10`, com priorização P0→P2 em `plano-estrategico-backend.md §3`.
