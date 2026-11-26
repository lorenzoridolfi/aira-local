# Keycloak Config Analysis — Design

**Spec**: `.specs/features/keycloak-config-analysis/spec.md`
**Status**: Draft

---

## Architecture Overview

Esta feature é um **audit de configuração**, não uma feature de produto. A "arquitetura" é o pipeline de coleta → comparação → relatório.

```mermaid
flowchart LR
    subgraph LOCAL["KC Local (localhost:8080)"]
        L1[realm: aira\nclient: aira-auth]
    end

    subgraph AWS["KC AWS (key-cloak-dev.mjvmobile.com.br)"]
        A1[realm: MJV-Aira-dev\nclient: mjv-aira-plataform-dev]
    end

    subgraph SCRIPT["scripts/dev/audit-keycloak.mjs"]
        S1[Coleta KC Local\nAdmin API] --> S3[Compara\nDimensão a Dimensão]
        S2[Coleta KC AWS\nAdmin API] --> S3
        S3 --> S4[Gera Relatório\nMarkdown]
    end

    LOCAL --> S1
    AWS --> S2
    S4 --> OUT1[local-config.md]
    S4 --> OUT2[aws-config.md]
    S4 --> OUT3[gap-analysis.md]
```

**Fluxo em 3 etapas:**

1. **Coleta** — script autentica com admin-cli em cada KC e extrai a configuração via Admin REST API
2. **Comparação** — script cruza as dimensões e classifica cada item como `✅ OK`, `⚠️ DIVERGENTE` ou `❌ AUSENTE`
3. **Relatório** — três arquivos markdown gerados em `.specs/features/keycloak-config-analysis/`

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
|-----------|----------|------------|
| Admin API pattern (fetch + token) | `scripts/dev/configure-keycloak.mjs` | Copiar o padrão `getAdminToken()` + `getJson()` como base do script de audit |
| Env vars KC (URL, admin, password) | `docker-compose.yml` + `apps/api-auth/src/config/env.ts` | Mesmo conjunto de env vars; script lê do `.env` ou via process.env |
| Estrutura de roles esperadas | `scripts/dev/configure-keycloak.mjs:REALM_ROLES` | Usar como "estado desejado" na comparação |
| `realm-aira.json` | `docker/keycloak/realm-aira.json` | Fonte de verdade do KC local — confirmar que a instância ao vivo bate com o arquivo |

### Integration Points

| Sistema | Método de Integração |
|---------|----------------------|
| KC Local Admin API | `GET /admin/realms/{realm}/...` com token de `master/admin-cli` |
| KC AWS Admin API | Mesmo endpoint pattern; credenciais diferentes via env vars separadas |
| Artefatos de saída | Markdown gerado em `.specs/features/keycloak-config-analysis/` |

---

## Componentes

### `scripts/dev/audit-keycloak.mjs`

- **Propósito**: Script Node.js que autentica nos dois KC, coleta dados estruturados e gera markdown comparativo
- **Localização**: `scripts/dev/audit-keycloak.mjs`
- **Interfaces**:
  - Entrada: variáveis de ambiente (ver seção de Data Models)
  - Saída: stdout com progresso + 3 arquivos `.md` em `.specs/features/keycloak-config-analysis/`
- **Dependências**: Node 24, `fetch` nativo (sem deps externas), acesso de rede aos dois KC
- **Reutiliza**: padrão de `configure-keycloak.mjs` (token, getJson, postJson → só getJson aqui; read-only)

**Funções internas do script:**

```
collectRealmConfig(kcUrl, adminToken, realm) → RealmSnapshot
  ├── getRealm()               → realm settings (token lifespans, login options)
  ├── getClients()             → lista de clients com tipo e grant types
  ├── getClientDetails(id)     → para cada client: mappers, service account roles, redirectUris
  ├── getRealmRoles()          → todas as realm roles
  ├── getIdentityProviders()   → IdPs configurados + mappers de IdP
  └── getServerInfo()          → features ativas (token-exchange, etc.) — endpoint /

compareSnapshots(local, aws) → GapReport
  └── dimensão a dimensão → status + impacto

generateMarkdown(local, aws, gaps) → { localMd, awsMd, gapsMd }
```

### Arquivos de Saída (artefatos de análise)

- **Propósito**: Documentação permanente do estado dos dois KC em um ponto no tempo
- **Localização**: `.specs/features/keycloak-config-analysis/`
- **Arquivos**:
  - `local-config.md` — snapshot do KC local com data de coleta
  - `aws-config.md` — snapshot do KC AWS com data de coleta
  - `gap-analysis.md` — tabela comparativa + plano de remediação

### `scripts/dev/remediation/` (gerado após gap analysis)

- **Propósito**: Scripts de API calls para aplicar apenas as mudanças aditivas identificadas no KC AWS
- **Localização**: `scripts/dev/remediation/apply-kc-aws-gaps.mjs`
- **Restrição**: Apenas POST/PUT idempotentes — nunca DELETE
- **Reutiliza**: mesmo padrão `ensureXxx()` já usado em `configure-keycloak.mjs`

---

## Data Models

### Variáveis de Ambiente do Script

```
# KC Local (defaults para dev)
KC_LOCAL_URL=http://localhost:8080
KC_LOCAL_ADMIN=admin
KC_LOCAL_ADMIN_PW=admin
KC_LOCAL_REALM=aira
KC_LOCAL_CLIENT=aira-auth

# KC AWS (sem defaults — deve ser fornecido explicitamente)
KC_AWS_URL=https://key-cloak-dev.mjvmobile.com.br
KC_AWS_ADMIN=<admin-user-MJV>
KC_AWS_ADMIN_PW=<admin-pw-MJV>
KC_AWS_REALM=MJV-Aira-dev
KC_AWS_CLIENT=mjv-aira-plataform-dev
```

### RealmSnapshot (estrutura interna do script)

```js
// Estrutura coletada para cada KC
{
  collectedAt: string,          // ISO timestamp
  kcUrl: string,
  realm: string,
  realmSettings: {
    accessTokenLifespan: number,
    ssoSessionIdleTimeout: number,
    ssoSessionMaxLifespan: number,
    registrationAllowed: boolean,
    loginWithEmailAllowed: boolean,
    duplicateEmailsAllowed: boolean,
    resetPasswordAllowed: boolean,
    verifyEmail: boolean,
  },
  serverFeatures: string[],     // ['token-exchange', ...]
  clients: ClientSnapshot[],
  realmRoles: string[],
  identityProviders: IdPSnapshot[],
}

ClientSnapshot {
  clientId: string,
  name: string,
  enabled: boolean,
  publicClient: boolean,
  bearerOnly: boolean,
  standardFlowEnabled: boolean,
  directAccessGrantsEnabled: boolean,
  serviceAccountsEnabled: boolean,
  redirectUris: string[],
  protocolMappers: MapperSnapshot[],
  serviceAccountRoles: {         // só se serviceAccountsEnabled
    realmRoles: string[],
    clientRoles: Record<string, string[]>,  // { "realm-management": ["manage-users", ...] }
  },
}

MapperSnapshot {
  name: string,
  protocolMapper: string,        // ex: "oidc-usermodel-attribute-mapper"
  config: Record<string, string>,
}

IdPSnapshot {
  alias: string,
  providerId: string,
  enabled: boolean,
  config: {
    clientId: string,            // Google Client ID
    defaultScope: string,
  },
  mappers: IdPMapperSnapshot[],
}
```

### GapReport (saída da comparação)

```js
{
  summary: { ok: number, divergent: number, missing: number },
  items: GapItem[],
}

GapItem {
  dimension: string,           // ex: "Client aira-auth / serviceAccountsEnabled"
  local: string,               // valor no KC local
  aws: string,                 // valor no KC AWS
  status: "OK" | "DIVERGENT" | "MISSING",
  impact: string,              // descrição do impacto se não OK
  remediationType: "additive" | "requires-mjv" | "none",
  remediationAction?: string,  // descrição da ação corretiva
}
```

---

## Dimensões Cobertas pela Comparação

O script compara as seguintes dimensões em ordem de criticidade:

| # | Dimensão | Por que crítica |
|---|----------|-----------------|
| 1 | `KC_FEATURES: token-exchange` ativo no servidor | Sem isso, SSO Google retorna 502 — bloqueante |
| 2 | Client `{clientId}` existe e está enabled | Sem client, nenhum flow funciona |
| 3 | `serviceAccountsEnabled` no client principal | Necessário para client_credentials e token exchange |
| 4 | Service account roles: `manage-users`, `view-users`, `view-realm`, `impersonation` | Controla o que api-auth pode fazer no KC |
| 5 | Grant types: `directAccessGrantsEnabled`, `standardFlowEnabled` | Define quais flows são aceitos |
| 6 | Protocol mapper `app_role` presente no client | Claim ausente → RolesGuard falha silenciosamente |
| 7 | Protocol mapper `tenant_id` presente | Ausente → isolamento multi-tenant quebrado |
| 8 | Realm roles: `admin`, `mjv-member`, `mjv-admin`, `customer-member`, `customer-admin` | Sem roles, atribuição de permissões falha |
| 9 | IdP Google configurado com alias correto | Alias errado → SSO não encontrado |
| 10 | `redirectUris` incluem URLs da aplicação AWS | URIs ausentes → OAuth redirect inválido |
| 11 | Token lifespans (access, SSO session) | Diferenças causam sessões muito curtas em prod |
| 12 | Versão do KC (local vs AWS) | Comportamentos diferentes entre versões maiores |

---

## Estratégia de Acesso ao KC AWS

O KC AWS (`key-cloak-dev.mjvmobile.com.br`) é gerenciado pela MJV. Há dois cenários:

### Cenário A: Acesso Admin disponível (ideal)
Script roda normalmente com `KC_AWS_ADMIN` + `KC_AWS_ADMIN_PW`. Coleta automática completa.

### Cenário B: Sem credenciais admin (fallback)
Coleta manual via **KC Admin Console** (UI):
1. Acessar `https://key-cloak-dev.mjvmobile.com.br/admin` com conta fornecida pela MJV
2. Navegar pelas telas e preencher `aws-config.md` manualmente seguindo o template
3. Exportar o realm via `Realm Settings → Action → Partial export` (marcar: groups, roles, clients)

O script deve aceitar a flag `--skip-aws` para gerar apenas o `local-config.md` e deixar `aws-config.md` como template a preencher manualmente.

---

## Error Handling Strategy

| Cenário | Handling | Impacto |
|---------|----------|---------|
| KC local não está rodando | Falha imediata com mensagem clara | Rodar `docker compose up keycloak` antes |
| Credenciais KC AWS incorretas | Falha com `401` + instrução de verificar env vars | Bloqueia coleta AWS; `--skip-aws` como workaround |
| Feature `token-exchange` ausente no KC AWS | Registrada como `❌ AUSENTE` com impacto = "502 em SSO Google"; remediationType = "requires-mjv" | Não é aditivo — precisa de mudança no servidor |
| Client `mjv-aira-plataform-dev` não existe | `❌ AUSENTE` em todas as sub-dimensões do client | Gap crítico; remediação = criar client (aditivo) |
| Service account role ausente | `❌ AUSENTE` com remediação de `POST role-mappings` (aditivo) | Impacto específico por role documentado |

---

## Tech Decisions

| Decisão | Escolha | Rationale |
|---------|---------|-----------|
| Linguagem do script | Node.js ESM (`.mjs`) | Padrão do projeto; sem deps externas; Node 24 com fetch nativo |
| Output como Markdown | `.md` em `.specs/` | Versionável no git; legível sem ferramentas; permanente como documentação |
| Comparação dimension-by-dimension (não diff de JSON bruto) | Tabela curada | JSON raw KC tem muitos campos internos irrelevantes; tabela curada foca no que importa para auth |
| Sem escrita no KC AWS durante o audit | Read-only | Audit não deve ter efeito colateral; remediação é script separado |
| `--skip-aws` flag | Sim | Permite rodar audit parcial quando credenciais AWS não estão disponíveis |
| Remediation como script separado | `apply-kc-aws-gaps.mjs` | Separa o "ver o problema" do "corrigir" — execução consciente e revisada |
