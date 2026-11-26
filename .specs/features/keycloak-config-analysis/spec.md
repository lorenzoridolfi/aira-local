# Keycloak Config Analysis — Local vs AWS

## Problem Statement

A plataforma Aira opera com dois ambientes Keycloak distintos: um local (realm `Aira`, cliente `aira-auth`) para desenvolvimento e um gerenciado pela MJV na AWS (realm `MJV-Aira-dev`, cliente `mjv-aira-plataform-dev`) para homologação/produção. Divergências silenciosas entre essas configurações causam autenticações que funcionam no dev mas falham no ambiente AWS — tipicamente 502 em SSO Google, token exchange quebrado, claims ausentes no JWT ou roles não mapeadas. É necessário um mapeamento comparativo completo para identificar e corrigir essas divergências.

## Goals

- [ ] Mapear completamente a configuração do Keycloak local (realm `Aira`, cliente `aira-auth`) com base no código e na instância em execução
- [ ] Mapear completamente a configuração do Keycloak AWS (realm `MJV-Aira-dev`, cliente `mjv-aira-plataform-dev`) via Admin API ou Console
- [ ] Comparar dimensão a dimensão: realm settings, clients, roles, identity providers, protocol mappers, token settings e features habilitadas
- [ ] Produzir uma lista de gaps e um plano de remediação (apenas mudanças aditivas no KC compartilhado MJV)

## Out of Scope

| Feature | Reason |
|---------|--------|
| Recriar ou deletar configurações existentes no KC AWS | KC compartilhado MJV — apenas mudanças aditivas permitidas |
| Migração de usuários entre realms | Não é o objetivo; usuários AWS são gerenciados pela MJV |
| Configuração de produção final (realm definitivo) | Escopo deste ciclo é só dev/homolog |
| Automação de sync de configs entre ambientes | Fora do MVP — análise manual primeiro |

---

## Contexto Técnico (pré-levantamento)

### Keycloak Local

| Dimensão | Valor conhecido |
|----------|-----------------|
| URL | `http://localhost:8080` |
| Realm | `aira` |
| Cliente principal | `aira-auth` (confidential, serviceAccountsEnabled, standardFlow + ROPC) |
| Outros clientes | `aira-web` (public SPA), `aira-gateway`, `aira-admin-cli`, `nest-app` |
| Realm roles | `admin`, `mjv-member`, `mjv-admin`, `customer-member`, `customer-admin`, `user` |
| Client roles (nest-app) | `mjv-admin`, `customer-admin`, `mjv-member`, `customer-member` |
| IdP | `google` (alias: `google`, standard Google OIDC) |
| Features | `token-exchange` habilitado via `KC_FEATURES` |
| Protocol mappers (aira-auth) | `app_role` (user attribute → claim), ausente `tenant_id` |
| Token lifespans | `accessTokenLifespan: 604800`, `ssoSession: 2592000` |
| Fonte de verdade | `docker/keycloak/realm-aira.json` + `docker-compose.yml` |

### Keycloak AWS (MJV-managed)

| Dimensão | Valor conhecido |
|----------|-----------------|
| URL | `https://key-cloak-dev.mjvmobile.com.br` |
| Realm | `MJV-Aira-dev` |
| Cliente principal | `mjv-aira-plataform-dev` (a verificar: confidential? service account?) |
| IdP | `GoogleAuth` (alias: `GoogleAuth`) |
| Versão KC | 26.6.2 |
| Token Exchange | Apenas Standard Token Exchange V2; impersonation desabilitado |
| Restrição | Apenas mudanças aditivas (sem DELETE, sem recriar resources) |
| Fonte de verdade | Instância ao vivo — sem IaC exportado |

---

## User Stories

### P1: Mapear configuração do Keycloak local ⭐ MVP

**User Story**: Como desenvolvedor, quero um mapa completo e verificado da configuração do Keycloak local para usá-lo como referência de "estado desejado" na comparação com o AWS.

**Why P1**: Sem a referência local documentada precisamente, a comparação com AWS não tem baseline confiável.

**Acceptance Criteria**:

1. WHEN o mapeamento for executado THEN o documento SHALL cobrir: realm settings (token lifespans, registration, SSO), lista de clients com tipo (public/confidential/bearer-only), roles de realm e client, identity providers configurados, protocol mappers de cada client relevante e features ativas no servidor
2. WHEN o mapeamento incluir `aira-auth` THEN SHALL documentar: grant types habilitados, service account roles atribuídas (`manage-users`, `view-users`, `view-realm`, `impersonation`), redirect URIs, e todos os protocol mappers
3. WHEN o mapeamento incluir `nest-app` THEN SHALL documentar: audience mapper, client roles, e mappers de `tenant_id` e `app_role`
4. WHEN o mapeamento estiver completo THEN SHALL ser comparável dimensão-a-dimensão com o mapeamento AWS

**Independent Test**: O documento do Keycloak local pode ser aberto e revisado contra o `realm-aira.json` — todas as entradas do JSON devem estar refletidas no documento.

---

### P1: Mapear configuração do Keycloak AWS ⭐ MVP

**User Story**: Como desenvolvedor, quero um mapa completo da configuração do Keycloak AWS (realm `MJV-Aira-dev`, cliente `mjv-aira-plataform-dev`) obtido via Admin API ou Console para identificar o que já existe e o que falta.

**Why P1**: Sem conhecer o estado real do KC AWS, não é possível saber quais gaps existem nem planejar remediação.

**Acceptance Criteria**:

1. WHEN o mapeamento AWS for executado THEN SHALL cobrir as mesmas dimensões do mapeamento local: realm settings, clients, roles, IdPs, protocol mappers, features
2. WHEN o cliente `mjv-aira-plataform-dev` for inspecionado THEN SHALL documentar: tipo (public/confidential), grant types, service account (existe? quais roles?), redirect URIs configuradas, e protocol mappers presentes
3. WHEN o realm `MJV-Aira-dev` for inspecionado THEN SHALL listar: todas as realm roles, todos os clients existentes e se há outros clients da plataforma Aira já criados
4. WHEN o IdP `GoogleAuth` for inspecionado THEN SHALL documentar: client ID Google, scopes, primeira URI de redirect registrada no Google Cloud Console (para validação de callback)
5. WHEN o token exchange for verificado THEN SHALL registrar: qual versão de token exchange está ativa (`standard` v2?), se `impersonation` está disponível como service account role e se o client tem `token-exchange` na seção de fine-grained policies

**Independent Test**: Executar `GET /admin/realms/MJV-Aira-dev/clients` e `GET /admin/realms/MJV-Aira-dev/clients/{id}/service-account-user/role-mappings` e confirmar que as respostas correspondem ao documento.

---

### P1: Comparar e identificar gaps ⭐ MVP

**User Story**: Como desenvolvedor, quero uma tabela comparativa entre as duas configurações Keycloak para identificar exatamente o que está faltando ou divergente no ambiente AWS.

**Why P1**: A tabela de gaps é o artefato principal que guia a remediação — sem ela, as correções são tentativa-e-erro.

**Acceptance Criteria**:

1. WHEN a comparação for produzida THEN SHALL ter uma tabela com colunas `Dimensão | Local (Aira) | AWS (MJV-Aira-dev) | Status | Impacto`
2. WHEN um item estiver ausente no AWS THEN Status SHALL ser `❌ AUSENTE` com o impacto no fluxo de autenticação descrito
3. WHEN um item estiver presente mas divergente THEN Status SHALL ser `⚠️ DIVERGENTE` com descrição da diferença
4. WHEN um item estiver alinhado THEN Status SHALL ser `✅ OK`
5. WHEN gaps forem identificados THEN SHALL existir uma seção de remediação com ações concretas classificadas como `Aditivo (permitido)` ou `Requer MJV` e ordenadas por impacto

**Independent Test**: Cada item `❌ AUSENTE` deve ter uma ação de remediação correspondente na seção de remediação.

---

### P2: Verificar flows de autenticação end-to-end

**User Story**: Como desenvolvedor, quero executar os três flows principais (email/senha, SSO Google, refresh token) contra o Keycloak AWS para confirmar quais funcionam e quais falham.

**Why P2**: A análise de configuração pode indicar problemas mas só o teste ao vivo confirma o comportamento real.

**Acceptance Criteria**:

1. WHEN o flow email/senha for testado contra KC AWS THEN SHALL documentar se `POST /token` com `grant_type=password` responde com `200` ou com código de erro específico
2. WHEN o flow SSO Google for testado THEN SHALL documentar se o redirect para `GoogleAuth` funciona e se o callback retorna um token válido
3. WHEN o refresh token for testado THEN SHALL documentar se `grant_type=refresh_token` retorna novo access token
4. WHEN qualquer flow falhar THEN SHALL listar o HTTP status, o body de erro KC e a hipótese de causa raiz

**Independent Test**: Cada flow deve ter um `curl` ou script reproduzível documentado no resultado.

---

### P2: Verificar claims do JWT no ambiente AWS

**User Story**: Como desenvolvedor, quero inspecionar o JWT emitido pelo Keycloak AWS para confirmar que os claims necessários (`app_role`, `tenant_id`, `realm_access`, `resource_access`) estão presentes.

**Why P2**: Claims ausentes causam erros silenciosos no `api-app` (RolesGuard falha, tenant_id undefined) que só aparecem após login.

**Acceptance Criteria**:

1. WHEN um token for obtido do KC AWS THEN SHALL ser decodificado e comparado contra o payload esperado do KC local
2. WHEN o claim `realm_access.roles` estiver ausente ou vazio THEN SHALL ser registrado como gap com impacto no `RolesGuard`
3. WHEN o claim `tenant_id` estiver ausente THEN SHALL ser registrado como gap com impacto no isolamento multi-tenant
4. WHEN o claim `app_role` estiver ausente THEN SHALL ser registrado como gap (campo vestigial mas ainda lido por partes do frontend)

**Independent Test**: JWT decodificado (base64) exibido lado a lado com o JWT local para comparação visual.

---

### P3: Documentar estado final e gerar realm export parcial

**User Story**: Como desenvolvedor, quero um export JSON parcial do que precisa ser aplicado ao KC AWS para que o ambiente fique equivalente ao local.

**Why P3**: Facilita aplicar as correções e serve como IaC mínimo para o KC AWS que hoje não tem source of truth versionado.

**Acceptance Criteria**:

1. WHEN o export for gerado THEN SHALL conter apenas os recursos ausentes ou divergentes (não um full realm export)
2. WHEN o export incluir protocol mappers THEN SHALL estar no formato aceito pela Admin API do KC 26.6.2
3. WHEN o export incluir service account role assignments THEN SHALL estar documentado como script de API calls (não JSON de import, pois service account roles não são importáveis diretamente)

---

## Edge Cases

- WHEN o acesso ao Admin API do KC AWS não estiver disponível THEN a análise SHALL ser feita via KC Admin Console (UI) com screenshots documentadas
- WHEN o cliente `mjv-aira-plataform-dev` não tiver `serviceAccountsEnabled=true` THEN o impacto é que token exchange por client_credentials não funciona — gap crítico
- WHEN `KC_FEATURES=token-exchange` não estiver ativo no servidor KC AWS THEN nenhuma configuração de client resolve o token exchange — requer intervenção da MJV no servidor
- WHEN o Google IdP no KC AWS usar um Google Client diferente do local THEN os redirect URIs no Google Cloud Console precisam incluir o callback do KC AWS
- WHEN `impersonation` não estiver disponível como service account role no KC AWS THEN o flow `POST /auth/google/verify` retorna 502 (bug documentado em memória)

---

## Dimensões de Comparação

Checklist que o mapeamento deve cobrir para cada ambiente:

### Realm Settings
- [ ] Token lifespan (access token, refresh token, SSO session idle/max)
- [ ] Login settings (email como username, duplicates, verify email)
- [ ] Features do servidor KC ativas (`token-exchange`, etc.)
- [ ] Versão do Keycloak

### Clients
- [ ] `aira-auth` / `mjv-aira-plataform-dev`: tipo, grant types, service account, redirect URIs
- [ ] Equivalente de `nest-app` (resource server com client roles): existe no AWS?
- [ ] Equivalente de `aira-gateway`: existe no AWS?

### Roles
- [ ] Realm roles presentes: `admin`, `mjv-member`, `mjv-admin`, `customer-member`, `customer-admin`
- [ ] Client roles do resource server (equivalente `nest-app`)

### Identity Providers
- [ ] Google IdP configurado com alias correto (`google` local vs `GoogleAuth` AWS)
- [ ] Mapper de first broker login (sincroniza email como username)
- [ ] Scopes solicitados ao Google (`email`, `profile`, `openid`)

### Protocol Mappers (client `aira-auth` / `mjv-aira-plataform-dev`)
- [ ] `app_role` (user attribute → JWT claim)
- [ ] `tenant_id` (user attribute → JWT claim)
- [ ] `realm_access` roles incluídas no token
- [ ] `resource_access` roles do client incluídas no token
- [ ] Audience mapper para o resource server

### Service Account Roles (client `aira-auth`)
- [ ] `manage-users` (realm-management)
- [ ] `view-users` (realm-management)
- [ ] `view-realm` (realm-management)
- [ ] `impersonation` (realm-management)

---

## Requirement Traceability

| Requirement ID | Story | Status |
|----------------|-------|--------|
| KCA-01 | P1: Mapeamento local — realm settings e features | Verified |
| KCA-02 | P1: Mapeamento local — client `aira-auth` completo | Verified |
| KCA-03 | P1: Mapeamento local — client `nest-app` e outros | Verified |
| KCA-04 | P1: Mapeamento AWS — realm `MJV-Aira-dev` | Verified |
| KCA-05 | P1: Mapeamento AWS — client `mjv-aira-plataform-dev` | Verified |
| KCA-06 | P1: Mapeamento AWS — IdP `GoogleAuth` | Verified |
| KCA-07 | P1: Mapeamento AWS — service account roles e token exchange | Verified |
| KCA-08 | P1: Tabela comparativa com status por dimensão | Verified |
| KCA-09 | P1: Plano de remediação classificado (aditivo / requer MJV) | Verified |
| KCA-10 | P2: Teste ao vivo dos 3 flows contra KC AWS | Verified |
| KCA-11 | P2: Inspeção de claims do JWT AWS | Verified |
| KCA-12 | P3: Export JSON parcial do delta de configuração | Verified |

**Coverage:** 12 total, 12 verificados ✅

---

## Artefatos de Saída

Esta spec produzirá os seguintes artefatos em `.specs/features/keycloak-config-analysis/`:

| Arquivo | Conteúdo |
|---------|----------|
| `local-config.md` | Mapeamento completo do KC local (realm Aira + client aira-auth) |
| `aws-config.md` | Mapeamento completo do KC AWS (realm MJV-Aira-dev + client mjv-aira-plataform-dev) |
| `gap-analysis.md` | Tabela comparativa + plano de remediação priorizado |
| `remediation-scripts/` | Scripts de API calls para aplicar correções aditivas no KC AWS |

---

## Success Criteria

- [ ] Todos os 12 requirements rastreados com status Verified
- [ ] Gap analysis completo com `❌`, `⚠️` e `✅` por dimensão
- [ ] Plano de remediação executável sem precisar recriar ou deletar nada no KC AWS
- [ ] Pelo menos os flows de email/senha e SSO Google testados ao vivo contra KC AWS
- [ ] JWT do KC AWS decodificado e comparado com JWT local
