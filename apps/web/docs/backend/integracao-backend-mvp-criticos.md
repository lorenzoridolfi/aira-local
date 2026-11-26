# Integração backend — RNs críticas do MVP (Chat global, citações, SSO, multi-tenant)

> **Escopo:** plano de integração backend para quatro RNs que hoje rodam 100% mockadas no frontend e bloqueiam a passagem de sandbox → piloto.
>
> **RNs cobertas:**
> - **RN-C01 / RN-C02** — Chat da Home deve consultar transversalmente todos os Espaços ativos do usuário (incluindo Spaces MJV visíveis), hoje usa `HOME_MOCK_CHAT` canned.
> - **RN-E06** — Chat contextual de Space deve exibir fontes citadas e permitir abrir o PDF/documento original; hoje só mostra nome via tooltip (não clicável) e só com mocks em Spaces MJV.
> - **RN-A01** — Login via SSO real para organizações que habilitarem (Google OAuth + SAML/OIDC); hoje o botão "Continuar com Google" apenas dispara um `toast.info`.
> - **RN-A04** — Isolamento de dados cross-tenant, com exceção do Admin MJV; hoje o banco não tem coluna de organização e qualquer usuário com qualquer `workspace_id` consulta qualquer Espaço.
>
> **Fora de escopo:** RN-A05 (slots por plano), RN-A06 (painel Admin MJV de custo/logs), RN-E01/E02/E07 (Space MJV vs Aira Insight), RN-P06/Q10 (cross-tenant na jornada de Personas/Qualis). Esses são acionados pelos mesmos alicerces de multi-tenant e devem entrar em plano complementar em ciclo futuro.
>
> **Relação com os planos existentes:** este documento **não** substitui `plano-estrategico-backend.md` (que cobre personas sintéticas, eval harness, observability). Ele é **transversal e complementar** — fecha gaps de integração operacional sem os quais os pipelines de geração de persona/síntese (Planos 01-10 do estratégico) servem dados que o produto não consegue entregar com segurança.
>
> **Pré-requisito herdado:** Decisão 1 do estratégico (provider LLM + budget). Sem ela, RN-C01/C02 e RN-E06 não saem do modo fallback.
>
> **Última atualização:** 2026-04-24.

---

## 1. Sumário executivo

Quatro regras de negócio críticas para o MVP não podem ser entregues com mocks sem falsificar o contrato com o cliente:

1. **O chat da Home é um "front hollow"** — o `HOME_MOCK_CHAT` responde a **qualquer pergunta** com o mesmo texto canned sobre jornada de manutenção automotiva. A infraestrutura real (`chat-service.ts` + `/workspaces/{id}/messages/stream` no FastAPI 5802) existe, mas responde por workspace individual — não cobre o caso "consulte todos os Espaços ativos do usuário".
2. **Citações clicáveis são meia-implementação** — o schema `SourceUsed { ref_id, kind, name, origin }` já chega no frontend via SSE, o `SourceFootprint` em `ChatMessage.tsx:94` já lista nomes em tooltip, mas **não há hyperlink para o documento original** nem endpoint para servir o PDF/arquivo. Só funciona bonito nos Spaces MJV porque lá é mock.
3. **Auth é teatro** — `AuthProvider.tsx:26-44` aceita "qualquer email/senha não vazios", retorna um `MOCK_USER` fixo, e o botão Google é um `toast.info`. Não há backend de auth em `main.py` — zero rotas `/auth/*`, zero middleware de validação, zero sessão.
4. **Multi-tenant não existe na base** — `db.py:38-50` mostra a tabela `workspaces` sem `organization_id`. Qualquer requisição com um `workspace_id` válido é atendida. Usuários de empresas diferentes poderiam ler dados uns dos outros se fizessem guess de UUID.

**Ordem de ataque imposta por dependência técnica** (RN mais ao fundo bloqueia as de cima):

```
RN-A04 (multi-tenant) ──┬──> RN-A01 (SSO real) ──> RN-C01/C02 (chat global)
                        └────────────────────────> RN-E06 (citação clicável)
```

RN-A04 é **fundação estrutural**: adicionar `organization_id` depois de publicar dados reais é migração perigosa. RN-A01 sem RN-A04 entrega auth que não sabe de org. RN-C01/C02 sem A04 vaza dados. RN-E06 é menos entrelaçada mas precisa do mesmo guardrail de tenant para não servir PDF de outra org via URL adivinhada.

---

## 2. Estado atual — auditoria por RN

Tabela consolidada das 4 RNs críticas. Cada célula cita arquivos e linhas concretas para verificação.

| RN | Onde está o mock (FE) | O que o backend já faz | Gap | Impacto se não resolver |
|---|---|---|---|---|
| **RN-C01 / RN-C02** — Chat global transversal | `mock-chat-responses.ts:22-38` (`HOME_MOCK_CHAT` — texto fixo 1.5k chars, 2 fontes fixas); `ChatView.tsx:107-134` e `HomeView.tsx:93-116` chamam `streamMockText(HOME_MOCK_CHAT.text, …)` | `POST /api/workspaces/{id}/messages/stream` (SSE com eventos `meta` → `chunk` → `done`) em `routes/messages.py:22-44` + `services/chat_service.py:282-339`; RAG com canais A/B/C em `retrieval_service.py:176-298` mas **escopo = 1 workspace** | (C01) endpoint de chat global que opera sobre **conjunto** de workspaces — fan-out existe só no Canal C via `list_insights_by_tags(exclude_workspace_id=…)`. (C02) visibilidade: incluir (a) Spaces MJV visíveis + (b) próprios + (c) restritos compartilhados. Requer resolver tabela `workspaces` (ver RN-A04) | Home vira vitrine: toda pergunta colhe a mesma resposta sobre manutenção automotiva. Cliente real descobre em 30s |
| **RN-E06** — Citação clicável | `mock-chat-responses.ts:22-84` tem `SourceUsed[]` com `ref_id` inventado (`home-doc-1`, `mjv-doc-1`) que não resolve para upload real; `ChatMessage.tsx:127-155` renderiza nomes em tooltip (não é `<a>`, não abre nada) | Persiste `sources_used: SourceUsed[]` jsonb em `messages`; `workspace_sources` tem `storage_path` + `mime_type`; pasta `uploads/` existe | Backend: `GET /api/sources/{ref_id}/file` com content-type correto e guard de tenant. Para `kind: "quali"\|"radar"`, retornar **deep link** (`/quali/{id}/sintese`) em vez de arquivo bruto. Frontend: `SourceFootprint` vira `<a href>` ou `<Link to>` com ícone por `kind` | "Baseado em 3 fontes" vira promessa vazia. Cliente pergunta "onde diz isso?" e usuário não tem resposta |
| **RN-A01** — SSO corporativo | `LoginForm.tsx:186-188` botão "Continuar com Google" chama `toast.info("…ainda não está disponível.")`; `AuthProvider.tsx:26-44` aceita qualquer email+senha e retorna `MOCK_USER` hardcoded (`Ana Costa`, `role: admin`) | **Nada.** Sem `routes/auth.py`, sem middleware, sem tabela `users` | Dois fluxos paralelos, não substituição: (a) email+senha com hash argon2id e `/auth/{login,logout,me}`; (b) Google OAuth 2.0 (`/auth/oauth/google/{start,callback}`) + SAML/OIDC enterprise (`/auth/sso/{org_slug}/{start,callback}`). Tabelas novas: `users`, `organizations`, `organization_sso_config`. FE: `AuthProvider` real que lê `/auth/me`, trata 401, preserva `returnTo` | Qualquer pessoa com a URL entra como `Ana Costa admin`. Piloto sério impossível |
| **RN-A04** — Isolamento cross-tenant | `db.py` — **nenhuma tabela tem `organization_id`**. Rotas recebem `workspace_id` direto no path sem check de acesso. `workspace_service.py:12-83` tem seeds hardcoded sem filtro | **Nada.** Base estruturalmente flat | Adicionar `organization_id` em `workspaces`, `qualis`, `creations`, `workspace_sources`, `jobs`, `insights`. Adicionar `visibility` em `workspaces` (`restricted`/`org_shared`/`mjv_public`). Middleware resolve `current_user`+`current_org` da sessão e autoriza. Toda leitura filtra por `organization_id = :org` OR `visibility = 'mjv_public'` OR role MJV | Vazamento de dados entre clientes, bloqueio LGPD, piloto impossível mesmo interno |

---

## 3. Arquitetura-alvo (visão consolidada)

### 3.1 Novas tabelas

```sql
CREATE TABLE organizations (
    id            TEXT PRIMARY KEY,    -- UUID
    name          TEXT NOT NULL,
    slug          TEXT NOT NULL UNIQUE, -- "mjv", "vibra", "mundo-livre"
    plan_tier     TEXT NOT NULL DEFAULT 'sandbox',
    sso_enabled   INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL
);

CREATE TABLE users (
    id              TEXT PRIMARY KEY,    -- UUID
    organization_id TEXT NOT NULL,
    email           TEXT NOT NULL UNIQUE,
    full_name       TEXT NOT NULL,
    role            TEXT NOT NULL CHECK (role IN ('customer-admin','customer-member','mjv-admin','mjv-member')),
    password_hash   TEXT,                 -- NULL se SSO-only
    avatar_url      TEXT,
    last_login_at   TEXT,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL,
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);

CREATE TABLE sessions (
    id            TEXT PRIMARY KEY,       -- session token (opaco, >=32 bytes)
    user_id       TEXT NOT NULL,
    created_at    TEXT NOT NULL,
    expires_at    TEXT NOT NULL,
    revoked_at    TEXT,
    user_agent    TEXT,
    ip_address    TEXT,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE organization_sso_config (
    organization_id TEXT PRIMARY KEY,
    provider        TEXT NOT NULL CHECK (provider IN ('google','saml','oidc')),
    google_hd       TEXT,                  -- hosted domain (ex: "mjv.com.br")
    saml_metadata   TEXT,                  -- XML serializado
    oidc_issuer     TEXT,
    oidc_client_id  TEXT,
    oidc_client_secret_enc TEXT,           -- encrypted-at-rest
    enabled         INTEGER NOT NULL DEFAULT 0,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL,
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);
```

### 3.2 Alterações em tabelas existentes

```sql
ALTER TABLE workspaces ADD COLUMN organization_id TEXT NOT NULL REFERENCES organizations(id);
ALTER TABLE workspaces ADD COLUMN visibility TEXT NOT NULL DEFAULT 'restricted'
    CHECK (visibility IN ('restricted','org_shared','mjv_public'));
ALTER TABLE workspaces ADD COLUMN created_by TEXT NOT NULL REFERENCES users(id);

ALTER TABLE qualis      ADD COLUMN organization_id TEXT NOT NULL;
ALTER TABLE creations   ADD COLUMN organization_id TEXT NOT NULL;
-- messages, workspace_sources, jobs, insights herdam via workspace_id (FK),
-- mas manter organization_id desnormalizado acelera queries de RLS.
ALTER TABLE messages         ADD COLUMN organization_id TEXT NOT NULL;
ALTER TABLE workspace_sources ADD COLUMN organization_id TEXT NOT NULL;
ALTER TABLE jobs             ADD COLUMN organization_id TEXT NOT NULL;
ALTER TABLE insights         ADD COLUMN organization_id TEXT NOT NULL;

CREATE INDEX idx_workspaces_org ON workspaces(organization_id, updated_at DESC);
CREATE INDEX idx_messages_org ON messages(organization_id, created_at DESC);
```

**Decisão de backfill:** sandbox parte de zero; não há dado de produção. Seed único cria org `mjv` e org `demo` para o Ana Costa / seeds. Migração Alembic entra porque o estratégico já elegeu Postgres + Alembic para a Fase 0 (ver `plano-estrategico-backend.md §5`).

### 3.3 Nova estrutura de rotas

```
/api/auth
  POST /login                        ← email+senha
  POST /logout
  GET  /me                           ← sessão atual, inclui org
  POST /oauth/google/start           ← retorna URL de consent
  GET  /oauth/google/callback        ← troca code por session
  POST /sso/{org_slug}/start         ← SAML AuthnRequest / OIDC auth
  POST /sso/{org_slug}/callback      ← SAML Response / OIDC callback

/api/chat
  POST /chat/global/stream           ← RN-C01/C02: chat cross-workspace
  (existente) /workspaces/{id}/messages/stream mantém para chat contextual

/api/sources
  GET  /sources/{ref_id}/file        ← RN-E06: conteúdo binário (PDF/etc)
  GET  /sources/{ref_id}/view-url    ← RN-E06: URL assinada curta, se storage remoto
```

### 3.4 Middleware stack (ordem importa)

```
Request
  → CORSMiddleware
  → SessionMiddleware         (lê cookie httpOnly aira_session, resolve user+org)
  → TenantContextMiddleware   (lê X-Tenant-Id da request, valida contra JWT claims, injeta current_user/current_org/is_mjv_admin em request.state)
  → AuthzDependencies          (FastAPI `Depends`: require_user, require_admin, require_workspace_access)
  → Router
```

---

## 4. Plano de execução

### Fase A — Fundação multi-tenant (RN-A04)
**Critério de saída:** dá para criar 2 orgs, cada uma com 1 usuário, cada usuário só enxerga seus workspaces; Admin MJV enxerga os dois.

- **A1. Schema + migração** — adicionar tabelas `organizations`, `users`, `sessions`, `organization_sso_config`; adicionar `organization_id`/`visibility`/`created_by` nas existentes; seed de org `mjv` e org `demo`.
- **A2. Modelos Pydantic** — `Organization`, `User`, `SessionUser` em `backend/schemas.py`.
- **A3. Middleware `TenantContextMiddleware`** — resolve sessão → usuário → org e fixa em `request.state`.
- **A4. Dependências `require_user`, `require_workspace_access`** — FastAPI `Depends` usadas em todos os routers existentes.
- **A5. Filtro de tenant em services** — `workspace_service.list_workspaces(user)` passa a filtrar por `organization_id = user.org OR visibility='mjv_public' OR user.role='mjv-admin'`. Replicar em `quali_service`, `source_service`, etc.
- **A6. Testes de isolamento** — pytest com 2 fixtures de org, asserting 404 cross-tenant para usuário comum e 200 para MJV admin.

**Critério de saída verificável:** `pytest backend/tests/test_tenant_isolation.py` passa com pelo menos 6 cenários: user A lê ws A (ok), user A lê ws B (404), user A cria ws (stamped com A.org), MJV admin lê qualquer ws (ok), user lê ws de visibility `mjv_public` (ok), user lê ws `org_shared` de outra org (404).

### Fase B — Auth real (RN-A01)
**Critério de saída:** login email+senha funciona end-to-end; Google OAuth funciona para 1 org com hosted domain configurado; logout invalida sessão.

- **B1. Password hashing** — `argon2-cffi`; função `hash_password`/`verify_password` em `services/auth_service.py`.
- **B2. Rotas `/auth/login`, `/auth/logout`, `/auth/me`** — cookie `aira_session` httpOnly + SameSite=Lax; TTL 7 dias; refresh implícito em cada request.
- **B3. Rate limit** — `slowapi` em `/auth/login`, 10 req/min por IP. Resposta 429 com `Retry-After`.
- **B4. Google OAuth** — dependência `authlib` ou `google-auth-oauthlib`; rotas `start`/`callback`; mapping `email.domain → org` via `organization_sso_config.google_hd`; cria usuário novo automaticamente se domínio for conhecido (provisioning just-in-time).
- **B5. SAML/OIDC enterprise** — `python3-saml` ou `authlib` OIDC; sufficient para MVP se 1 org habilitar. **Não blocante se nenhuma org pedir ainda** — marcar como P1 dentro da Fase B.
- **B6. Frontend `AuthProvider` real** — `login(email, password)` chama `/auth/login`, trata 401/429/network; boot lê `/auth/me`; logout chama `/auth/logout` e limpa estado.
- **B7. Botão Google no `LoginForm`** — substitui o toast por `window.location.href = "/api/auth/oauth/google/start"`.
- **B8. Página `/login/sso/{org_slug}`** — entrada SSO enterprise; inclui na mesma tela se `org_slug` vem via query param.

**Critério de saída verificável:** Cypress/Playwright smoke: logout → login email/senha → navega → logout → Google OAuth (mockado em CI) → navega.

### Fase C — Chat global (RN-C01/C02)
**Critério de saída:** PromptBar da Home responde com RAG de **todos** os Spaces do usuário + Spaces MJV visíveis; citação indica de qual Space veio cada fonte.

- **C1. Nova rota `POST /api/chat/global/stream`** — input: `{ conversation_id, content }`; sem `workspace_id`.
- **C2. `retrieval_service.build_global(user, query)`** — itera workspaces acessíveis (mesma regra de isolamento do A5), chama `_collect_sources` por workspace (sem focus — Canal B apenas), agrega em um só `picked[]` com budget global (ex: 40k chars, com teto por workspace de 8k para evitar dominância).
- **C3. `SourceUsed` ganha `workspace_id` e `workspace_name`** — necessário para RN-C03 ("indicar de qual espaço e documento cada informação foi extraída"). Alteração coordenada em `backend/schemas.py` + `src/features/workspaces/types/index.ts`.
- **C4. Frontend — `ChatView` e `HomeView`** — substituir `streamMockText(HOME_MOCK_CHAT.text, …)` por `chatService.sendMessageGlobal(conversationId, content, onChunk, onMeta, signal)`. Novo método em `chat-service.ts` que fala com `/chat/global/stream`.
- **C5. Limpar mocks** — `HOME_MOCK_CHAT` e uso de `streamMockText` na Home/Chat podem ser removidos. Manter `WORKSPACE_MOCK_CHAT` e `workspaceHasMockChat` temporariamente se a demo MJV ainda precisa de respostas canned com texto curado (decisão de produto — documentar em `feature-flag` se mantido).
- **C6. Testes** — pytest: global chat de User X **nunca** inclui source de Org Y; inclui source de Space MJV visível; orçamento respeitado com 20 workspaces.

**Critério de saída verificável:** mesmo prompt enviado na Home com user A e user B (orgs diferentes) retorna conjuntos de `sources_used` disjuntos (cada um só da sua org + MJV público).

### Fase D — Citações clicáveis (RN-E06)
**Critério de saída:** clicar no nome de uma fonte em qualquer resposta do chat abre o PDF (ou deep-link para o artefato interno) em nova aba, respeitando isolamento de tenant.

- **D1. Rota `GET /api/sources/{ref_id}/file`** — localiza `workspace_sources` pelo `ref_id`, valida `require_workspace_access(source.workspace_id)`, devolve `FileResponse` com `Content-Disposition: inline; filename=...`. Suporta PDF, MD, DOCX, TXT.
- **D2. Rota `GET /api/sources/{ref_id}/view-url`** — (opcional Fase D.2 se migrar storage para S3/Blob) URL assinada de 5min. No MVP sandbox com `uploads/` local, **pular** e servir direto por D1.
- **D3. Deep-link para `kind` não-arquivo** — quando `kind='quali'` ou `kind='radar'`, retornar `{ kind, href }` via nova rota `GET /api/sources/{ref_id}/target` que devolve `{ href: "/quali/{id}/sintese" }`. Frontend usa `<Link>` interno.
- **D4. `SourceFootprint` clicável** — em `ChatMessage.tsx:127-155`, transformar cada item do tooltip em `<a href>` (kind file) ou `<Link to>` (kind quali/radar/note). Ícone por kind (`FileText`, `MessageSquareQuote`, `Radio`, `StickyNote`). Hover muda cor, click abre em nova aba (`target="_blank" rel="noopener"` para arquivos).
- **D5. Testes** — pytest: user A pede `/sources/{ref_de_B}/file` → 404 (não 403, para não vazar existência); user A pede fonte da própria org → 200 com content-type correto.

**Critério de saída verificável:** em `ChatView` e `WorkspaceView`, clicar em fonte abre conteúdo; em `__test__/chat.spec.tsx`, mock do endpoint retorna 200 e jsdom verifica `<a href>` presente.

---

## 5. Sequência e dependências

```
Semana 1-2:  A (multi-tenant)  ────────────┐
Semana 2-3:  B (auth) ───────────────────┐ │
Semana 3-4:  C (chat global) ────────┐   │ │
Semana 4:    D (citações clicáveis) ──┘   │ │
                                         │ │
                                         └─┴─> smoke E2E + deploy staging
```

**Paralelização possível:**
- D pode começar no fim da A (usa o `require_workspace_access` mas não depende de auth real — testes podem mockar session).
- C depende de A (isolamento) e B (para identificar user e listar os workspaces certos).

**Riscos de sequência:**
- Pular A e começar por B cria débito: toda rota precisaria ser retroativamente ajustada.
- Pular A e começar por C é **inaceitável** — chat global sem filtro de tenant = vazamento imediato.

---

## 6. Contratos API (resumo de referência)

### 6.1 `POST /api/auth/login`
```json
Request:  { "email": "ana@mjv.com.br", "password": "…" }
Response 200: { "user": { "id", "email", "full_name", "role", "organization": { "id", "name", "slug" } } }
Response 401: { "error": "invalid_credentials" }
Response 429: { "error": "rate_limited", "retry_after": 30 }
Set-Cookie: aira_session=<opaque>; HttpOnly; Secure; SameSite=Lax; Max-Age=604800
```

### 6.2 `GET /api/auth/me`
```json
Response 200: { "user": { … } }
Response 401: { "error": "no_session" }
```

### 6.3 `POST /api/chat/global/stream`
```json
Request: { "conversation_id": "uuid", "content": "…" }
SSE events:
  event: meta     data: { "user": Message, "sources_used": SourceUsed[], "workspaces_queried": ["ws-1","ws-2"] }
  event: chunk    data: { "text": "…" }
  event: done     data: Message  (com sources_used enriquecido por workspace)
```

### 6.4 `GET /api/sources/{ref_id}/file`
```
Response 200: binary, Content-Type por mime_type do source
Response 404: se não existe OU pertence a outra org (não-revelante por design)
```

### 6.5 `SourceUsed` evolução
```ts
// antes
interface SourceUsed { ref_id: string; kind: SourceKind; name: string; origin: "focus"|"source"; }

// depois
interface SourceUsed {
  ref_id: string;
  kind: SourceKind;
  name: string;
  origin: "focus" | "source";
  workspace_id: string;     // NOVO — RN-C03
  workspace_name: string;   // NOVO — UX
  file_href?: string;       // NOVO — RN-E06, ex: "/api/sources/abc/file"
  deep_link?: string;       // NOVO — RN-E06, ex: "/quali/xyz/sintese"
}
```

---

## 7. Testes e observabilidade

### 7.1 Suítes mínimas de pytest (por fase)

- **Fase A:** `tests/test_tenant_isolation.py` — 6+ cenários.
- **Fase B:** `tests/test_auth_email.py`, `tests/test_auth_google_oauth.py` (mockado via `responses`), `tests/test_auth_rate_limit.py`.
- **Fase C:** `tests/test_chat_global.py` — assertions de escopo + budget; `tests/test_retrieval_build_global.py` unit.
- **Fase D:** `tests/test_sources_file_endpoint.py` — 200 same-org / 404 cross-org / content-type correto.

### 7.2 Observability mínima

- Logs estruturados (JSON) com `organization_id`, `user_id`, `workspace_id` em todo request — instrumentar via middleware.
- Tracing: se Langfuse já foi instalado (Fase 0 do estratégico), tags `session.user_id`, `session.org_id`, `retrieval.workspaces_count` para cada chat.
- Métrica de segurança: contador `auth.failures` por org; alarme se >100/hora em uma org (brute force).

### 7.3 Smoke E2E pré-merge

1. Login email+senha de user da org `demo`.
2. PromptBar na Home → resposta com pelo menos 1 `sources_used`.
3. Clicar na fonte → `<a>` abre `/api/sources/{id}/file` em nova aba → status 200.
4. Logout → `/api/auth/me` retorna 401.
5. Tentar `GET /api/workspaces/{ws-da-org-mjv}/messages` sem sessão → 401.
6. Login de MJV admin → lista de workspaces inclui demos de orgs diferentes.

---

## 8. Decisões abertas (bloqueios antes do kick-off)

### D1 — Mecanismo de sessão: JWT vs cookie opaco
- **Sugestão:** **cookie opaco (`sessions` table)** para Fase B. Revogação instantânea, nada em JS, XSS-hostile por design.
- **Contraponto:** JWT simplifica escala horizontal — não relevante no MVP (1 processo FastAPI). Reavaliar quando for cluster.

### D2 — Storage de uploads: local `uploads/` vs S3/Blob
- **Sugestão para Fase D:** manter `uploads/` local enquanto backend rodar em 1 máquina. Migrar quando (a) piloto multi-região ou (b) backup/retenção virar requisito. O design dos endpoints (`view-url` assinado opcional) já antecipa a troca sem breaking change para o frontend.

### D3 — Provisioning de usuário via SSO: JIT (just-in-time) vs invite-only
- **Sugestão:** **JIT com allowlist de hosted domain** para Google; **invite-only** para SAML enterprise. Alinha com RN-A03 (Admin gerencia usuários dentro de slots — JIT de domínio conhecido respeita o slot porque o Admin habilitou o domínio). Precisa de validação com produto.

### D4 — Refactor de mocks: remover ou manter atrás de feature flag
- **Sugestão:** manter `WORKSPACE_MOCK_CHAT` (demos Jornada CX/Colab) atrás de flag `aira_demo_mocks_enabled` (localStorage ou env). Remover `HOME_MOCK_CHAT` depois que C5 rodar em staging por 1 semana sem incidente.

---

## 9. Skills e agentes úteis para execução

| Etapa | Skill sugerido |
|---|---|
| Spec detalhada por fase antes de codar | `superpowers:brainstorming` → `superpowers:writing-plans` |
| TDD endpoint por endpoint | `superpowers:test-driven-development` |
| Debug de SAML/OIDC (protocolo opaco) | `superpowers:systematic-debugging` |
| Revisão de código de auth/sessão | `feature-dev:code-reviewer` (auth é alto-risco) |
| Execução paralelizada de A+D (quando possível) | `superpowers:dispatching-parallel-agents` |
| Verificação antes de merge | `superpowers:verification-before-completion` |
| UX writing de erros (401, 429, SSO fail) | `aira-ux-writing` |

---

## 10. Referências cruzadas

- **Contratos atuais do backend:** [`engenharia-reversa-backend.md`](engenharia-reversa-backend.md) §2.2, §3.
- **Plano estratégico maior (personas/eval):** [`plano-estrategico-backend.md`](plano-estrategico-backend.md).
- **Roadmap de requisitos não cobertos aqui:** [`../audits/roadmap-v2.md`](../audits/roadmap-v2.md) — RN-A05, RN-A06, RN-P06, RN-Q10, RN-E01/E02/E07/E08.
- **Fonte das RNs:** [`../review/Aira_2.0_MVP_reviewed.md`](../review/Aira_2.0_MVP_reviewed.md) tabelas "RN-C" e "RN-A" e "RN-E".
- **Arquivos de frontend citados:**
  - `new-ux-ui/src/features/workspaces/mock-chat-responses.ts`
  - `new-ux-ui/src/features/chat/ChatView.tsx:107-134`
  - `new-ux-ui/src/features/home/HomeView.tsx:93-116`
  - `new-ux-ui/src/features/workspaces/components/ChatMessage.tsx:94-157`
  - `new-ux-ui/src/features/auth/components/LoginForm.tsx:181-192`
  - `new-ux-ui/src/providers/AuthProvider.tsx:26-44`
  - `new-ux-ui/src/features/workspaces/services/chat-service.ts`
- **Arquivos de backend citados:**
  - `new-ux-ui/backend/main.py`
  - `new-ux-ui/backend/db.py`
  - `new-ux-ui/backend/schemas.py`
  - `new-ux-ui/backend/routes/messages.py`
  - `new-ux-ui/backend/services/chat_service.py`
  - `new-ux-ui/backend/services/retrieval_service.py`

---

*Documento de integração — produzido em 2026-04-23 a partir do audit da branch `routes-refactor-audit`. Cobre os 4 bloqueios de MVP que nenhum mock resolve sem falsificar contrato com o primeiro cliente. Não substitui a spec detalhada de cada fase — orienta sequência, contratos e critérios de saída.*
